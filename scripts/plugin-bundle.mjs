// plugin-bundle.mjs —— 七份 bundle-host / 九份 bundle-client 的共享构建脚本（收敛骨架）。
//
// 子命令：host | client | self-check | clean
// 插件目录定位：约定 cwd 为插件目录直接调用，或显式传相对路径：
//   node ../../scripts/plugin-bundle.mjs host            # cwd = plugins/<pkg>
//   node scripts/plugin-bundle.mjs host plugins/<pkg>    # 显式相对路径
//
// 配置源 = <插件>/scripts/bundle.config.mjs（default export，JS 可写逻辑），字段定稿：
//   {
//     id: "@dsh-forge/<pkg>",                  // 插件 id（client banner / css 归属标记）
//     host: {
//       entries: string[],                     // TS 源入口（相对插件目录）
//       external: string[],                    // esbuild external 表（@deepseek-ai/*、真实外部依赖等）
//       keep: string[],                        // 裁剪后保留的 dist 相对路径（exports 入口 + 随包附件，如 pdf.worker.mjs）
//       plugins: string[],                     // 内置插件位按名引用："decorators" | "inline-official"（可选）
//       pluginsConfig?: {                      // 插件位参数（可选）
//         inlineOfficial?: { exempt?: RegExp } // 豁免正则：缺省仅 cordis；project/task-loop 型加 dsh-typert-protocol
//       },
//       outdir?: "dist/host",                  // 默认 dist/host
//     },
//     client: {                                // 同构：单入口 → outfile
//       entries: string[],                     // TS 源入口（相对插件目录，单入口）
//       external: string[],                    // 平台基线（react/jsx-runtime/primitives）∪ external ∪ inject 并集
//       plugins: string[],                     // 内置插件位按名引用："css-inline"（可选）
//       banner?: string,                       // 注册头（缺省 = 官方 clientBundle 形态，按 id/version 生成）
//       outfile?: string,                      // 默认 dist/client.js
//     },
//     selfCheck?: { … },                       // self-check 检查项配置（后续任务补全语义）
//     clean?: { keep?: string[] },             // clean 保留面（后续任务补全语义）
//   }
//
// 【骨架阶段】self-check / clean 仅完成子命令分派与配置读取校验，实现由后续任务补；
// host / client 同为骨架——不执行构建，防止误用（各插件原 bundle 脚本尚未接线，外部
// 行为零变更）。
//
// esbuild / typescript 取材铁律（探针发现①，见 .forge/probes/m2c-bundle-probe/README.md）：
// bare import 按脚本文件位置解析——本脚本位于仓库根 scripts/，直接 import 会命中根
// node_modules。esbuild 与装饰器降级用的 typescript 一律从**被构建插件 package.json 位**
// createRequire 解析（typescript 现为 6.0.3，来自 typert-generator 依赖链；根 typescript
// 7.0.2 无全量 API 形状，降级即坏）。esbuild 探针已证脚本位置不进产物——收敛判据 =
// 逐字节等价。
// Run-once only；run-once, no watch（AGENTS §2）。
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const USAGE = `usage: node plugin-bundle.mjs <host|client|self-check|clean> [插件目录相对路径]
  省略插件目录时以 cwd 为插件目录。`;

const COMMANDS = ["host", "client", "self-check", "clean"];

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
  if (!existsSync(configPath)) {
    console.error(`[plugin-bundle] 配置缺席：${configPath}`);
    process.exit(1);
  }
  if (!existsSync(pkgPath)) {
    console.error(`[plugin-bundle] package.json 缺席：${pkgPath}`);
    process.exit(1);
  }
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  return { configPath, pkg };
}

async function importConfig(configPath) {
  const mod = await import(pathToFileURL(configPath).href);
  const config = mod.default;
  if (!config || typeof config !== "object" || typeof config.id !== "string") {
    console.error(`[plugin-bundle] 配置形状非法（缺 default export 或 id）：${configPath}`);
    process.exit(1);
  }
  return config;
}

// 从被构建插件 package.json 位解析（位置敏感取材铁律，见头注释）。骨架阶段仅校验
// 可解析性——host/client 执行实现（后续任务）将以同一 require 实例取 esbuild/typescript。
function resolvePluginPositionedModules(pluginDir) {
  const requirePkg = createRequire(join(pluginDir, "package.json"));
  const esbuildEntry = requirePkg.resolve("esbuild");
  return { requirePkg, esbuildEntry };
}

const main = async () => {
  const { cmd, pluginDir } = parseArgv(process.argv.slice(2));
  const { configPath, pkg } = loadConfig(pluginDir);
  const config = await importConfig(configPath);
  if (config.id !== pkg.name) {
    console.error(`[plugin-bundle] 配置 id (${config.id}) 与 package.json name (${pkg.name}) 不一致`);
    process.exit(1);
  }
  const { esbuildEntry } = resolvePluginPositionedModules(pluginDir);
  console.log(`[plugin-bundle] ${cmd} @ ${pluginDir}`);
  console.log(`[plugin-bundle] 配置读取通过：id=${config.id} host=${config.host ? "yes" : "no"} client=${config.client ? "yes" : "no"}`);
  console.log(`[plugin-bundle] 插件位 esbuild 解析（插件 package.json 侧）：${esbuildEntry}`);
  // 骨架分派：host / client / self-check / clean 的执行实现由后续任务按 spec §3.2
  // 补全（本任务红线：不改任何插件的构建行为与产物）。
  console.error(`[plugin-bundle] 子命令 ${cmd} 为骨架形态，执行实现未接线（后续任务）——本次不执行任何构建动作。`);
  process.exit(3);
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
