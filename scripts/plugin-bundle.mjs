// plugin-bundle.mjs —— 七份 bundle-host / 九份 bundle-client 的共享构建脚本（收敛实现）。
//
// 子命令：host | client | self-check | clean
// 插件目录定位：约定 cwd 为插件目录直接调用，或显式传相对路径：
//   node ../../scripts/plugin-bundle.mjs host            # cwd = plugins/<pkg>（package.json build 链形态）
//   node scripts/plugin-bundle.mjs host plugins/<pkg>    # 显式相对路径
//
// 配置源 = <插件>/scripts/bundle.config.mjs（default export，JS 可写逻辑），字段：
//   {
//     id: "@dsh-forge/<pkg>",
//     host?: {
//       entries: string[],                     // TS 源入口（绝对路径，配置经 exportsDistPaths 推导）
//       external: string[],                    // esbuild external 表
//       plugins?: ("decorators"|"inline-official")[] | object[],  // 内置插件位按名引用，或配置自带 esbuild 插件对象
//       pluginsConfig?: { inlineOfficial?: { exempt?: RegExp } },
//       banner?: string,                       // host banner（markdown-kit createRequire 兜底形态）
//       keep: string[],                        // 裁剪后保留的 dist 相对路径（exports 入口 + 随包附件）
//       preBuild? / postBuild?: (ctx) => void, // 构建前后钩子（markdown-kit pdf.worker 同包产出等插件侧逻辑）
//       outdir?: "dist/host",
//       audit?: object,                        // 离手门 auditDist 选项（缺省不跑审计——input-history/super-composer 形态）
//       residualExtern?: { allow: RegExp },    // dist/host @deepseek-ai 残留 import 收敛断言（knowledge/project/task-loop）
//     },
//     client?: {                               // 同构：单入口 → outfile
//       entries: string[], external: string[],
//       plugins?: ("css-inline")[] | object[],
//       banner?: string,                       // 缺省 = 官方 clientBundle 形态（含 @dsh-forge-generation 注释）
//       outfile?: "dist/client.js",
//       prune?: boolean, pruneCss?: boolean,   // dist/client 中间产物裁剪（.js/.js.map[/.css]）
//       rmClientCss?: boolean,                 // dist/client.css 副产物退役
//       applyGuard?: boolean,                  // vm 复放 __ModuleLoader__ 截获 factory 返回值的产物形状守卫
//       cssAssert?: true | "if-ui-css",        // css 内联断言（"if-ui-css" = ui 半有 css 源时才断言）
//       guards?: (ctx) => void,                // 追加产物守卫（markdown-kit 裸名 require 面扫描等）
//       audit?: object,
//     },
//   }
//
// 【typescript 取材铁律】装饰器降级（"decorators" 位）用的 typescript 从**被构建插件
// package.json 位** createRequire 解析（现为 6.0.3，来自 @deepseek-ai/dsh-typert-generator
// 依赖链；根 typescript 7.0.2 无全量 API 形状，降级即坏）。esbuild 同径（探针发现①，
// 见 .forge/probes/m2c-bundle-probe/README.md——bare import 按脚本文件位置解析）。
// esbuild 探针已证脚本位置不进产物——收敛判据 = dist 逐字节等价。
// Run-once only；run-once, no watch（AGENTS §2）；子进程零 cmd 壳（本脚本无子进程调用）。
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import vm from "node:vm";
import { decoratorDownlevel } from "./plugin-bundle/plugins/decorator-downlevel.mjs";
import { cssInline } from "./plugin-bundle/plugins/css-inline.mjs";
import { cordisExempt, CORDIS_EXEMPT } from "./plugin-bundle/plugins/cordis-exempt.mjs";

const USAGE = `usage: node plugin-bundle.mjs <host|client|self-check|clean> [插件目录相对路径]
  省略插件目录时以 cwd 为插件目录。`;

const COMMANDS = ["host", "client", "self-check", "clean"];

function fail(msg) {
  console.error(`[plugin-bundle] ${msg}`);
  process.exit(1);
}

function parseArgv(argv) {
  const [cmd, ...rest] = argv;
  const dirArgs = rest.filter((a) => !a.startsWith("-"));
  if (!COMMANDS.includes(cmd) || dirArgs.length > 1) {
    console.error(USAGE);
    process.exit(2);
  }
  return { cmd, pluginDir: resolve(dirArgs[0] ?? process.cwd()) };
}

function loadConfig(pluginDir) {
  const configPath = join(pluginDir, "scripts", "bundle.config.mjs");
  const pkgPath = join(pluginDir, "package.json");
  if (!existsSync(configPath)) fail(`配置缺席：${configPath}`);
  if (!existsSync(pkgPath)) fail(`package.json 缺席：${pkgPath}`);
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  return { configPath, pkg };
}

async function importConfig(configPath) {
  const mod = await import(pathToFileURL(configPath).href);
  const config = mod.default;
  if (!config || typeof config !== "object" || typeof config.id !== "string") {
    fail(`配置形状非法（缺 default export 或 id）：${configPath}`);
  }
  return config;
}

// 从被构建插件 package.json 位解析（位置敏感取材铁律，见头注释）。
function resolvePluginPositionedModules(pluginDir) {
  const requirePkg = createRequire(join(pluginDir, "package.json"));
  const esbuildEntry = requirePkg.resolve("esbuild");
  const esbuild = createRequire(esbuildEntry)("esbuild");
  return { requirePkg, esbuildEntry, esbuild };
}

// 内置插件位按名引用；配置也可直接给 esbuild 插件对象（插件侧条件逻辑在配置里表达）。
function resolvePlugins(section, { config, pluginDir, requirePkg }) {
  const names = section.plugins ?? [];
  const exempt = section.pluginsConfig?.inlineOfficial?.exempt;
  return names
    .map((p) => {
      if (typeof p !== "string") return p;
      if (p === "decorators") {
        const tsEntry = requirePkg.resolve("typescript");
        const ts = createRequire(tsEntry)("typescript");
        return decoratorDownlevel({ ts });
      }
      if (p === "inline-official") return cordisExempt({ pkgDir: pluginDir, exempt: exempt ?? CORDIS_EXEMPT });
      if (p === "css-inline") return cssInline({ pluginId: config.id });
      fail(`未知内置插件位：${p}`);
    })
    .flat();
}

const DEFAULT_CLIENT_BANNER = (id, version) =>
  `window.__ModuleLoader__.load({ id: ${JSON.stringify(id)}, factory: (require) => {\nvar module = { exports: {} }; var exports = module.exports;\n/* @dsh-forge-generation:${id}@${version}*/`;

// 离手门：auditDist 从插件 scripts/self-containment.mjs 取（迁移期该断言面仍在插件侧，
// 收敛归后续任务）——自含性是产物性质，不是构建时点性质（bug eed9583b 判例）。
async function runAudit(pluginDir, options, tag) {
  const { auditDist } = await import(pathToFileURL(join(pluginDir, "scripts", "self-containment.mjs")).href);
  const violations = auditDist(pluginDir, options);
  if (violations.length > 0) {
    console.error(`${tag} 离手门失败：dist 自含审计 ${violations.length} 处违规`);
    for (const v of violations) console.error(`  - ${v}`);
    process.exit(1);
  }
}

const pruneJs = (dir, keep) => {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = resolve(dir, name.name);
    if (name.isDirectory()) pruneJs(p, keep);
    else if ((name.name.endsWith(".js") || name.name.endsWith(".js.map")) && !keep.has(p)) rmSync(p);
  }
};

const pruneClient = (dir, pruneCss) => {
  const exts = pruneCss ? [".js", ".css", ".js.map"] : [".js", ".js.map"];
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = resolve(dir, name.name);
    if (name.isDirectory()) pruneClient(p, pruneCss);
    else if (exts.some((e) => name.name.endsWith(e))) rmSync(p);
  }
};

// dist/host 外部 @deepseek-ai import 面收敛断言（bug c48f2b6b 防复发联动门）——仅豁免面
// （cordis peer / project·task-loop 型 dsh-typert-protocol）允许残留。
function residualExternScan(pluginDir, allow) {
  const EXTERNAL_SPEC = /(?:from\s*|import\s*\(\s*|require\s*\(\s*)["'](@deepseek-ai\/[^"']+)["']/g;
  const residualSpecs = new Set();
  const scan = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = resolve(dir, e.name);
      if (e.isDirectory()) scan(p);
      else if (e.name.endsWith(".js")) {
        for (const g of readFileSync(p, "utf8").matchAll(EXTERNAL_SPEC)) residualSpecs.add(g[1]);
      }
    }
  };
  scan(join(pluginDir, "dist/host"));
  const nonPeer = [...residualSpecs].filter((s) => !allow.test(s));
  if (nonPeer.length > 0) {
    console.error(`[plugin-bundle host] 离手门失败：dist/host 外部 @deepseek-ai import 面越出豁免表，残留 ${nonPeer.length} 处`);
    for (const s of nonPeer.sort()) console.error(`  - ${s}`);
    process.exit(1);
  }
}

// 产物形状守卫（bug 95c1fed6 / cdd5b0f8 判例——占位产物无 apply → 宿主 materialize 后
// `invalid plugin … received object` 装载失败）：client.js 必须为 cordis 插件形状
// （module.exports 本体或其 default 为含 apply 方法的对象）。vm 沙箱复放官方
// __ModuleLoader__ 装载序列截获 factory 返回值。
function applyGuard(pluginDir) {
  const clientJs = readFileSync(join(pluginDir, "dist/client.js"), "utf8");
  let materialized;
  vm.runInNewContext(
    clientJs,
    {
      window: {
        __ModuleLoader__: {
          load: ({ factory }) => {
            materialized = factory(() => {
              throw new Error(`plugin-bundle: bundle 内 require 外置模块（守卫沙箱不解析）`);
            });
          },
        },
      },
    },
    { timeout: 2000 },
  );
  const pluginFace = materialized?.default ?? materialized;
  if (typeof pluginFace?.apply !== "function") {
    console.error("[plugin-bundle client] 产物形状守卫失败：client bundle 无 apply 装配面（占位产物禁离手）");
    process.exit(1);
  }
}

const dirHasCss = (dir) => {
  if (!existsSync(dir)) return false;
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = resolve(dir, name.name);
    if (name.isDirectory()) {
      if (dirHasCss(p)) return true;
    } else if (name.name.endsWith(".css")) return true;
  }
  return false;
};

// css 内联断言（disc-1/a3a9c2f1 判例）：client.js 必含样式注入面、独立 css 副产物退役。
function cssAssert(pluginDir, mode, root) {
  const enabled = mode === true || (mode === "if-ui-css" && dirHasCss(join(pluginDir, root)));
  if (!enabled) return;
  const clientJs = readFileSync(join(pluginDir, "dist/client.js"), "utf8");
  if (!clientJs.includes('createElement("style")') || !clientJs.includes("data-plugin")) {
    console.error("[plugin-bundle client] 离手门失败：client bundle 缺样式注入面（css 内联未生效）");
    process.exit(1);
  }
}

async function runHost({ pluginDir, pkg, config, requirePkg, esbuild }) {
  const host = config.host;
  if (!host) fail(`配置缺 host 段：${config.id}`);
  const ctx = { pluginDir, pkg, config, requirePkg, esbuild };
  const plugins = resolvePlugins(host, ctx);
  if (host.preBuild) await host.preBuild(ctx);
  await esbuild.build({
    entryPoints: host.entries,
    outdir: join(pluginDir, host.outdir ?? "dist/host"),
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node20",
    external: host.external ?? [],
    ...(plugins.length > 0 ? { plugins } : {}),
    ...(host.banner ? { banner: { js: host.banner } } : {}),
    allowOverwrite: true,
    minify: false,
    sourcemap: false,
    legalComments: "none",
    logLevel: "warning",
  });
  if (host.postBuild) await host.postBuild(ctx);
  // 中间产物裁剪：KEEP = keep 清单（exports 运行期入口集 + 随包附件）——其余 tsc 中间
  // 残留 .js/.js.map 全部删除；.d.ts 类型面保留（exports types 解析链）。
  const keep = new Set((host.keep ?? []).map((p) => resolve(pluginDir, p)));
  pruneJs(join(pluginDir, host.outdir ?? "dist/host"), keep);
  if (host.audit) await runAudit(pluginDir, host.audit, "[plugin-bundle host]");
  if (host.residualExtern) residualExternScan(pluginDir, host.residualExtern.allow);
  console.log(`[plugin-bundle host] ${config.id} 构建完成（${host.entries.length} 入口 + dist/host 裁剪${host.audit ? " + 离手门通过" : ""}）`);
}

async function runClient({ pluginDir, pkg, config, requirePkg, esbuild }) {
  const client = config.client;
  if (!client) fail(`配置缺 client 段：${config.id}`);
  const ctx = { pluginDir, pkg, config, requirePkg, esbuild };
  const plugins = resolvePlugins(client, ctx);
  if (client.preBuild) await client.preBuild(ctx);
  await esbuild.build({
    entryPoints: client.entries,
    outfile: join(pluginDir, client.outfile ?? "dist/client.js"),
    bundle: true,
    format: "cjs",
    platform: "browser",
    target: "es2022",
    // jsx automatic（react-jsx 正门——esbuild 只向上搜 tsconfig.json 命中宿主面配置
    // （无 jsx 键）→ 经典变换漏出 `React.createElement` 裸全局（project 真机判例 fix-13）。
    jsx: "automatic",
    external: client.external ?? [],
    ...(plugins.length > 0 ? { plugins } : {}),
    banner: { js: client.banner ?? DEFAULT_CLIENT_BANNER(config.id, pkg.version) },
    footer: { js: `return module.exports; } });` },
    minify: false,
    sourcemap: false,
    legalComments: "none",
    logLevel: "warning",
  });
  if (client.prune) pruneClient(join(pluginDir, "dist/client"), client.pruneCss === true);
  if (client.rmClientCss) rmSync(join(pluginDir, "dist/client.css"), { force: true });
  if (client.applyGuard) applyGuard(pluginDir);
  if (client.cssAssert) cssAssert(pluginDir, client.cssAssert, client.cssAssertRoot ?? "ui");
  if (client.guards) await client.guards(ctx);
  if (client.audit) await runAudit(pluginDir, client.audit, "[plugin-bundle client]");
  console.log(`[plugin-bundle client] ${config.id} 构建完成（自注册装载头${client.audit ? " + 离手门通过" : ""}）`);
}

const main = async () => {
  const { cmd, pluginDir } = parseArgv(process.argv.slice(2));
  const { configPath, pkg } = loadConfig(pluginDir);
  const config = await importConfig(configPath);
  if (config.id !== pkg.name) fail(`配置 id (${config.id}) 与 package.json name (${pkg.name}) 不一致`);
  const positioned = resolvePluginPositionedModules(pluginDir);
  if (cmd === "host") await runHost({ pluginDir, pkg, config, ...positioned });
  else if (cmd === "client") await runClient({ pluginDir, pkg, config, ...positioned });
  else {
    // 骨架分派：self-check / clean 的执行实现由后续任务按 spec §3.2 补全。
    fail(`子命令 ${cmd} 为骨架形态，执行实现未接线（后续任务）——本次不执行任何动作`);
  }
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
