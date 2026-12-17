// plugin-bundle.mjs —— 七份 bundle-host / 九份 bundle-client / 七份 self-containment /
// 七份 clean-dist 的共享构建与离手门脚本（收敛实现）。
//
// 子命令：host | client | self-check | clean
// 插件目录定位：约定 cwd 为插件目录直接调用，或显式传相对路径：
//   node ../../scripts/plugin-bundle.mjs host            # cwd = plugins/<pkg>（package.json build 链形态）
//   node ../../scripts/plugin-bundle.mjs self-check      # prepack 形态
//   node scripts/plugin-bundle.mjs host plugins/<pkg>    # 显式相对路径
//
// 配置源 = <插件>/scripts/bundle.config.mjs（default export，JS 可写逻辑），字段：
//   {
//     id: "@dsh-forge/<pkg>",
//     host?: {
//       entries: string[],                     // TS 源入口（绝对路径，配置经 exportsDistPaths 推导）
//       external: string[],                    // esbuild external 表
//       plugins?: ("decorators"|"inline-official"|"md-inline")[] | object[],  // 内置插件位按名引用，或配置自带 esbuild 插件对象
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
//     selfCheck?: {                            // prepack 离手门（原 scripts/self-containment.mjs CLI 形态）
//       audit?: object,                        // auditDist 选项（四族差异逐项显式表达，见下）
//       tarball?: boolean,                     // 支持 --tarball 一站式审计（project 族 / forge）
//       tarballCountAdditive?: boolean,        // tarball 违规计数含 dist 审计违规数（forge 原语义）
//       bundledClosure?: boolean,              // 追加 auditBundledClosure（markdown-kit 原语义）
//     },
//   }
//
// self-containment 四族检查项差异（原七份脚本收敛对照——差异全部经 bundle.config.mjs
// 显式配置表达，共享脚本零按插件名分支）：
//   - project / spec / task-loop（189 行同文）：auditDist 基础分支 + allowMissing + --tarball；
//   - expert-squad / knowledge（95 行同文）：auditDist 基础分支（无 allowMissing/tarball）；
//   - forge：+ allowPrivate 白名单（限五件名 ∧ dependencies file: 声明双条件）+ --tarball
//     （违规计数含 dist 审计数）；
//   - markdown-kit：+ 块注释剥离 / 说明符形态过滤 / node 内建裸名白名单 /
//     buildTimeExternals 构建期外置声明面 / auditBundledClosure 内联闭包。
//
// 【typescript 取材铁律】装饰器降级（"decorators" 位）用的 typescript 从**被构建插件
// package.json 位** createRequire 解析（现为 6.0.3，来自 @deepseek-ai/dsh-typert-generator
// 依赖链；根 typescript 7.0.2 无全量 API 形状，降级即坏）。esbuild 同径（探针发现①，
// 见 .forge/probes/m2c-bundle-probe/README.md——bare import 按脚本文件位置解析）。
// esbuild 探针已证脚本位置不进产物——收敛判据 = dist 逐字节等价。
// Run-once only；run-once, no watch（AGENTS §2）；子进程零 cmd 壳（tar 解包直呼，无壳）。
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs'
import { spawnSync } from 'node:child_process'
import { builtinModules } from 'node:module'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import vm from 'node:vm'
import { decoratorDownlevel } from './plugin-bundle/plugins/decorator-downlevel.mjs'
import { cssInline } from './plugin-bundle/plugins/css-inline.mjs'
import { mdInline } from './plugin-bundle/plugins/md-inline.mjs'
import {
  cordisExempt,
  CORDIS_EXEMPT,
} from './plugin-bundle/plugins/cordis-exempt.mjs'

const USAGE = `usage: node plugin-bundle.mjs <host|client|self-check|clean> [插件目录相对路径] [--tarball <tgz>]
  省略插件目录时以 cwd 为插件目录；--tarball 仅限配置 tarball: true 的插件。`

const COMMANDS = ['host', 'client', 'self-check', 'clean']

function fail(msg) {
  console.error(`[plugin-bundle] ${msg}`)
  process.exit(1)
}

function parseArgv(argv) {
  const [cmd, ...rest] = argv
  // --tarball <tgz> 通道（self-check 专用，值不计入插件目录位）。
  const tarballFlag = rest.indexOf('--tarball')
  if (
    tarballFlag !== -1 &&
    (tarballFlag === rest.length - 1 || rest[tarballFlag + 1].startsWith('-'))
  ) {
    fail(`--tarball 需要后随值（tgz 路径）`)
  }
  const filtered =
    tarballFlag !== -1
      ? [...rest.slice(0, tarballFlag), ...rest.slice(tarballFlag + 2)]
      : rest
  const dirArgs = filtered.filter((a) => !a.startsWith('-'))
  if (!COMMANDS.includes(cmd) || dirArgs.length > 1) {
    console.error(USAGE)
    process.exit(2)
  }
  return { cmd, pluginDir: resolve(dirArgs[0] ?? process.cwd()) }
}

function loadConfig(pluginDir) {
  const configPath = join(pluginDir, 'scripts', 'bundle.config.mjs')
  const pkgPath = join(pluginDir, 'package.json')
  if (!existsSync(configPath)) fail(`配置缺席：${configPath}`)
  if (!existsSync(pkgPath)) fail(`package.json 缺席：${pkgPath}`)
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
  return { configPath, pkg }
}

// 合法顶层字段集（九份 bundle.config.mjs 现有字段集核对——markdown-kit 的
// preBuild/postBuild/guards 钩子在 host/client 段内，不涉顶层）。
const CONFIG_TOP_FIELDS = new Set(['id', 'host', 'client', 'selfCheck'])

// host/client 段共同字段校验：entries 必须为非空 string 数组（缺失即落到 esbuild
// 隐晦报错——bug c146dec8 改受控失败，信息含 configPath 与字段名）。
function validateSectionEntries(sectionName, section, configPath) {
  const entries = section?.entries
  if (
    !Array.isArray(entries) ||
    entries.length === 0 ||
    !entries.every((e) => typeof e === 'string' && e.length > 0)
  ) {
    fail(
      `${configPath}: ${sectionName}.entries 必须为非空 string 数组（实为 ${entries === undefined ? '缺席' : Array.isArray(entries) ? `长度 ${entries.length} 数组` : typeof entries}）`,
    )
  }
}

async function importConfig(configPath) {
  const mod = await import(pathToFileURL(configPath).href)
  const config = mod.default
  if (!config || typeof config !== 'object') {
    fail(`配置形状非法（缺 default export）：${configPath}`)
  }
  if (typeof config.id !== 'string') {
    fail(`配置形状非法（id 非 string）：${configPath}`)
  }
  const unknown = Object.keys(config).filter((k) => !CONFIG_TOP_FIELDS.has(k))
  if (unknown.length > 0) {
    fail(
      `配置含未知顶层字段（${unknown.join(', ')}，合法字段：${[...CONFIG_TOP_FIELDS].join(', ')}）：${configPath}`,
    )
  }
  if (config.host !== undefined)
    validateSectionEntries('host', config.host, configPath)
  if (config.client !== undefined)
    validateSectionEntries('client', config.client, configPath)
  return config
}

// 从被构建插件 package.json 位解析（位置敏感取材铁律，见头注释）。
function resolvePluginPositionedModules(pluginDir) {
  const requirePkg = createRequire(join(pluginDir, 'package.json'))
  const esbuildEntry = requirePkg.resolve('esbuild')
  const esbuild = createRequire(esbuildEntry)('esbuild')
  return { requirePkg, esbuildEntry, esbuild }
}

// 内置插件位按名引用；配置也可直接给 esbuild 插件对象（插件侧条件逻辑在配置里表达）。
function resolvePlugins(section, { config, pluginDir, requirePkg }) {
  const names = section.plugins ?? []
  const exempt = section.pluginsConfig?.inlineOfficial?.exempt
  return names
    .map((p) => {
      if (typeof p !== 'string') return p
      if (p === 'decorators') {
        const tsEntry = requirePkg.resolve('typescript')
        const ts = createRequire(tsEntry)('typescript')
        return decoratorDownlevel({ ts })
      }
      if (p === 'inline-official')
        return cordisExempt({
          pkgDir: pluginDir,
          exempt: exempt ?? CORDIS_EXEMPT,
        })
      if (p === 'css-inline') return cssInline({ pluginId: config.id })
      // md 内联：只放行本插件 prompts/ 目录下的 .md（提示词正本构建期内联，边界内
      // 读取器侧 fail-loud）。
      if (p === 'md-inline')
        return mdInline({ promptsDirs: [join(pluginDir, 'prompts')] })
      fail(`未知内置插件位：${p}`)
    })
    .flat()
}

const DEFAULT_CLIENT_BANNER = (id, version) =>
  `window.__ModuleLoader__.load({ id: ${JSON.stringify(id)}, factory: (require) => {\nvar module = { exports: {} }; var exports = module.exports;\n/* @dsh-forge-generation:${id}@${version}*/`

// ===========================================================================
// 自含性审计共享面（原七份 scripts/self-containment.mjs 收敛——本节全部导出，名称
// 与原脚本一致；检查项差异经 auditDist 选项显式传入，零按插件名分支）。
// ===========================================================================

// 模块说明符面匹配（from/import/require/动态 import 后跟字面量）——注释里的包名
// 字样不是运行期引用，不算违规。同族扫描器与 vitest 守卫共用此面值。
const SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*|\brequire\(\s*|\bimport\(\s*)["']([^"']+)["']/g

const NODE_PREFIX = 'node:'
const OFFICIAL_SINGLETON = '@deepseek-ai/'
const PRIVATE_NAMESPACE = '@dsh-forge/'

// 平台外置白名单（合法外置面，audit 记忆锚）：
//   - @deepseek-ai/* 官方单例（宿主壳层提供解析路径）；
//   - react 族（client bundle 平台基线——shell 冻结种子表单例，react 永不内联）；
//   - node: 前缀内建。
const PLATFORM_BARE = /^(?:react|react-dom)(?:\/[A-Za-z0-9-]+)?$/

// 内联 react 家族识别（bug 7d5a64c9）：esbuild 非压缩产物的模块路径注释。审计只扫
// 残留说明符——react-dom 被内联后说明符消失即不可见，故按路径注释单独守卫。
// 仅匹配 react / react-dom（普通与 pnpm 两种布局），react-qr-code 等同前缀包不算。
const INLINED_PLATFORM_MODULE =
  /\/\/[^\n]*\bnode_modules\/(?:\.pnpm\/[^/\s]*\/node_modules\/)?react(?:-dom)?(?:\/|@)[^\s]*/g

/**
 * client bundle 源码中内联的 react 家族模块路径注释（去重）。
 * @param {string} source dist/client.js 全文
 * @returns {string[]} 命中的路径注释；空数组 = 零内联
 */
export function inlinedPlatformModules(source) {
  return [...new Set(source.match(INLINED_PLATFORM_MODULE) ?? [])].map((s) =>
    s.trim(),
  )
}

// node 内建裸名（零 node: 前缀旧形态）——内联 vendor 体（lodash/d3）的 guarded
// require("util") 等检测分支，Node 运行时恒可解析，合法外置。
const NODE_BUILTINS = new Set(builtinModules)

// 真实模块说明符形态过滤（bug d00302ef 假阳豁免收敛——以说明符级证伪替代整文件豁免）：
// 合法说明符只含 [A-Za-z0-9@_./:-]——字符串/模板字面量内容（","、"${url}" 等）在此
// 证伪，不是运行期引用。
const PLAUSIBLE_SPECIFIER = /^[A-Za-z0-9@_./:-]+$/

/** 剥离块注释（内联 vendor 的 JSDoc 文档字符串含 from "x" 字样——非运行期引用）。 */
function stripBlockCommentsImpl(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, ' ')
}

// 构建期外置声明面（bug d00302ef 豁免面收敛——单一事实源，bundle-host 离手门与
// prepack CLI 共用）：ui 半（./web 出口）与 ui 闭包保留的 dist/host/validate tsc
// 中间体由 apps 构建期打包器消费，mermaid 自 workspace devDependencies 解析；
// 运行期装载面（dist/host/index.js bundle + client.js）零豁免。
export const BUILD_TIME_EXTERNALS = {
  specifiers: ['mermaid'],
  prefixes: ['./dist/ui', './dist/host/validate'],
}

// external 档白名单（组合成员单源——bundle-host/bundle-client/离手门共用）：
// 限五件名 ∧ dependencies 相对 file: 声明双条件（auditDist allowPrivate 分支内联核验）。
export const COMPOSED_MEMBERS = [
  '@dsh-forge/project',
  '@dsh-forge/spec',
  '@dsh-forge/task-loop',
  '@dsh-forge/expert-squad',
  '@dsh-forge/knowledge',
]

export function walkJs(dir) {
  const out = []
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, name.name)
    if (name.isDirectory()) out.push(...walkJs(p))
    else if (name.name.endsWith('.js') && !name.name.endsWith('.d.js'))
      out.push(p)
  }
  return out
}

/** package.json exports 全部 ./dist 路径（import/default/types/require 子字段）。 */
export function exportsDistPaths(pkg) {
  const out = []
  for (const value of Object.values(pkg.exports ?? {})) {
    for (const field of ['import', 'default', 'types', 'require']) {
      const target = value?.[field]
      if (typeof target === 'string' && target.startsWith('./dist/'))
        out.push(target)
    }
  }
  return out
}

/**
 * 全量审计 dist（相对 pkgDir）。requireDist=false 时 dist 缺席返回空（纯 src 测试树
 * 跳过语义）；离手门调用恒传 true——产物缺席即违规。
 *
 * 显式选项（四族检查项差异的配置表达面，缺省值 = 基础分支语义）：
 *   - exportsPrefixes：exports 闭包完整性步的职责域（host 步只审 dist/host 面）；
 *   - allowMissing：exports 悬空豁免清单（project 族）；
 *   - allowPrivate：external 档白名单（限五件名 ∧ dependencies file: 声明双条件——forge）；
 *   - buildTimeExternals：构建期外置声明面 { specifiers, prefixes }（markdown-kit）；
 *   - stripBlockComments / plausibleSpecifier / nodeBuiltins：说明符级证伪三件
 *     （markdown-kit 内联 vendor 体形态——块注释剥离 / 形态过滤 / node 内建裸名白名单）。
 */
export function auditDist(
  pkgDir,
  {
    requireDist = false,
    exportsPrefixes = ['./dist'],
    allowMissing = [],
    allowPrivate = [],
    buildTimeExternals = null,
    stripBlockComments = false,
    plausibleSpecifier = false,
    nodeBuiltins = false,
  } = {},
) {
  const distDir = join(pkgDir, 'dist')
  const violations = []
  if (!existsSync(distDir)) {
    if (requireDist)
      violations.push(
        `dist 缺席（${distDir}）——先 pnpm -C . build 产出自含 bundle`,
      )
    return violations
  }
  const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))
  const runtimeDeps = new Set([
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.peerDependencies ?? {}),
  ])

  // 逐 bundle 文件全量扫描（fix-6：不再抽样、不再只扫「引用存在」——被引用文件
  // 存在性同样在断言面）。
  for (const file of walkJs(distDir)) {
    const raw = readFileSync(file, 'utf8')
    const source = stripBlockComments ? stripBlockCommentsImpl(raw) : raw
    for (const match of source.matchAll(SPECIFIER)) {
      const spec = match[1]
      // 说明符形态过滤：模块名不含空白/引号（且可选只含合法说明符字符——数据映射表
      // 里的字符串字面量 / 模板插值不是运行期引用）。
      if (
        /[\s"']/.test(spec) ||
        (plausibleSpecifier && !PLAUSIBLE_SPECIFIER.test(spec))
      )
        continue
      if (spec.startsWith('.')) {
        // 相对引用必须命中 dist 内存在文件（丢 chunk 结构性拦截）。
        const base = resolve(dirname(file), spec)
        const candidates = [
          base,
          `${base}.js`,
          `${base}.mjs`,
          join(base, 'index.js'),
        ]
        if (!candidates.some(existsSync)) {
          violations.push(
            `${file}: 相对引用悬空 "${spec}"（dist 内无目标文件）`,
          )
        }
      } else if (spec.startsWith(PRIVATE_NAMESPACE)) {
        if (allowPrivate.length > 0) {
          // external 档分档门：白名单（限五件名）∧ dependencies file: 声明双条件同时成立
          // 才豁免——名单外裸名 / file: 声明缺失均违规（独立安装形态断链）。
          const depName = spec.split('/').slice(0, 2).join('/')
          const depSpec = pkg.dependencies?.[depName]
          const whitelisted =
            allowPrivate.includes(depName) &&
            typeof depSpec === 'string' &&
            depSpec.startsWith('file:')
          if (!whitelisted) {
            violations.push(
              `${file}: @dsh-forge/* 模块引用 "${spec}"（不在 external 档白名单或依赖非 file: 声明——private 包不可 registry 安装，必须内联归零）`,
            )
          }
        } else {
          violations.push(
            `${file}: @dsh-forge/* 模块引用 "${spec}"（private 包不可 registry 安装——必须内联归零）`,
          )
        }
      } else if (
        spec.startsWith(NODE_PREFIX) ||
        (nodeBuiltins && NODE_BUILTINS.has(spec))
      ) {
        // node 内建合法（node: 前缀新形态；nodeBuiltins 时含零前缀旧形态）。
      } else if (spec.startsWith(OFFICIAL_SINGLETON)) {
        // 官方单例外置合法（宿主壳层提供解析路径）。
      } else if (spec.startsWith('bun:') || isAbsolute(spec)) {
        violations.push(`${file}: 非法模块说明符 "${spec}"`)
      } else if (
        buildTimeExternals !== null &&
        buildTimeExternals.specifiers.includes(spec) &&
        buildTimeExternals.prefixes.some((prefix) =>
          `./${file.slice(pkgDir.length + 1).replace(/\\/g, '/')}`.startsWith(
            prefix,
          ),
        )
      ) {
        // 声明制构建期外置面（ui 半构建期消费——apps 打包器解析，运行期不经插件 dist 装载）。
      } else if (!PLATFORM_BARE.test(spec) && !runtimeDeps.has(spec)) {
        violations.push(
          `${file}: 裸模块引用 "${spec}" 不在 dependencies/peerDependencies（独立安装形态断链）`,
        )
      }
    }
  }

  // exports 闭包完整性：exports 声明的 ./dist 路径必须存在（结构性拦 exports 可达面
  // 丢文件）。exportsPrefixes 限定本步职责域——bundle-host 时 dist/client.js 尚未产出
  // （build 链时序），host 步只审 dist/host 面；终态全量闭包由 bundle-client 离手门 +
  // prepack + vitest 守卫兜底。
  for (const rel of exportsDistPaths(pkg)) {
    if (
      exportsPrefixes.some((prefix) => rel.startsWith(prefix)) &&
      !existsSync(join(pkgDir, rel)) &&
      !allowMissing.includes(rel)
    ) {
      violations.push(
        `exports 路径悬空：${rel}（package.json exports 声明的 dist 产物缺席）`,
      )
    }
  }
  return violations
}

// ---------------------------------------------------------------------------
// tarball 自洽审计（fix-2；bug a2b6818f 家族）：离手面不止 dist import 形态——
// 包元数据依赖协议与解包树形态同样决定安装产物是否自洽（tarball 携 symlink/
// workspace 协议依赖 → 安装期 pnpm 产生指向检出树的链接，官方宿主即 EPERM）。
// ---------------------------------------------------------------------------

const DEP_PROTOCOL = /^(?:workspace|file|link):/

/** tarball 解包后的 package.json manifest 审计：零协议依赖 + 零 @dsh-forge/* 运行期声明。 */
export function auditTarballManifest(manifest) {
  const violations = []
  const runtimeDepFields = [
    ['dependencies', manifest.dependencies],
    ['peerDependencies', manifest.peerDependencies],
    ['optionalDependencies', manifest.optionalDependencies],
  ]
  for (const [field, deps] of [
    ...runtimeDepFields,
    // devDependencies 在 tarball 形态不被安装（pnpm add 零消费）——协议依赖
    // （workspace:/link:/file: 指向检出树）仍是出仓违规面；@dsh-forge/* 构建期
    // 解析面在此合法（与源包守卫口径一致，见 host/worktrees/self-containment.test.ts）。
    ['devDependencies', manifest.devDependencies],
  ]) {
    for (const [name, spec] of Object.entries(deps ?? {})) {
      if (DEP_PROTOCOL.test(spec)) {
        violations.push(
          `${field}: ${name} "${spec}"（协议依赖——安装期产生指向检出树的链接，必须实体化）`,
        )
      }
      if (name.startsWith(PRIVATE_NAMESPACE) && field !== 'devDependencies') {
        violations.push(
          `${field}: ${name}（private 包不可 registry 解析——独立安装形态断链）`,
        )
      }
    }
  }
  return violations
}

/** tarball 解包树审计：零 symlink/junction（任何 reparse 点 = 携检出树形态出仓）。 */
export function auditTarballTree(rootDir) {
  const violations = []
  const walk = (dir) => {
    if (!existsSync(dir)) return
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name)
      if (entry.isSymbolicLink()) {
        violations.push(
          `symlink: ${relative(rootDir, p).replaceAll('\\', '/')}（解包树内 reparse 点——安装产物必须实体化）`,
        )
        continue // symlink 目标不入树——不再下钻
      }
      if (entry.isDirectory()) walk(p)
    }
  }
  walk(rootDir)
  return violations
}

/**
 * tarball 一站式审计：解包 tgz → manifest 审计 + 解包树审计（临时目录，审毕即清）。
 * 返回违规清单（空 = 通过）。解包失败视为违规（不可解包即不可装）。
 */
export function auditTarballFile(tgzPath) {
  const work = mkdtempSync(join(tmpdir(), 'dshf-tarball-audit-'))
  try {
    const out = join(work, 'x')
    mkdirSync(out, { recursive: true })
    const r = spawnSync('tar', ['-xzf', tgzPath, '-C', out], {
      encoding: 'utf8',
    })
    // tar 无目标目录即建；status 非 0 = 解包失败
    if (r.status !== 0)
      return [`解包失败（exit ${r.status}）: ${String(r.stderr ?? '').trim()}`]
    const manifestPath = join(out, 'package', 'package.json')
    if (!existsSync(manifestPath))
      return ['解包产物缺 package/package.json（非标准包形态）']
    let manifest
    try {
      manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    } catch {
      return ['package.json 不可解析（非法 JSON）']
    }
    return [
      ...auditTarballManifest(manifest),
      ...auditTarballTree(join(out, 'package')),
    ]
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

/**
 * bundledDependencies 内联闭包审计（bug d211bc24 物化层换层——pnpm reused 全量复用快径下
 * file: tarball 升级装不物化新增依赖，纯传递链落 .pnpm 隐藏仓越出 generation 判定集合 →
 * 拒装；修复 = 传递链全内联进插件目录，内联闭包成为产物性质，离手门机检）：
 *   1. 每个 bundled 声明必须落 dependencies（可安装面）且 node_modules 下存在真实目录
 *      ——symlink/junction（pnpm store 链接）打包即断链，违规；
 *   2. 内联闭包完整性：bundled 树内每包（含嵌套 node_modules）manifest 可读，全部运行期
 *      .js 相对引用命中树内真实文件（丢 chunk 结构性拦截，同 dist 断言语义）；
 *   3. ESM/CJS exports 解析验证：每包入口经 exports（import/default 条目或 string 简写）
 *      或 main（缺席按 index.js 约定）解析命中真实文件。
 */
export function auditBundledClosure(pkgDir, pkg) {
  const violations = []
  const declared = new Set([
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.peerDependencies ?? {}),
  ])
  const bundledRaw = pkg.bundledDependencies ?? pkg.bundleDependencies ?? []
  const bundled = Array.isArray(bundledRaw)
    ? bundledRaw
    : Object.keys(bundledRaw)
  if (bundled.length === 0) return violations
  for (const name of bundled) {
    if (!declared.has(name)) {
      violations.push(
        `bundledDependencies 声明 "${name}" 未落 dependencies/peerDependencies（不可安装面）`,
      )
      continue
    }
    const root = join(pkgDir, 'node_modules', name)
    if (!existsSync(root)) {
      violations.push(
        `bundled 内联根缺席：${name}（${root}）——node_modules 未随包物化`,
      )
      continue
    }
    if (lstatSync(root).isSymbolicLink()) {
      violations.push(
        `bundled 内联根为链接：${name}（store/junction 链接打包即断链——必须真实目录）`,
      )
    }
    auditInlineTree(root, violations)
  }
  return violations
}

/** 单个内联包目录：manifest 可读 + 入口解析 + 自身 .js 相对引用闭合；递归嵌套 node_modules。 */
function auditInlineTree(dir, violations) {
  const manifestPath = join(dir, 'package.json')
  if (!existsSync(manifestPath)) {
    violations.push(`内联包 manifest 缺席：${dir}（闭包破损——非完整随包拷贝）`)
    return
  }
  let manifest
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch {
    violations.push(`内联包 manifest 不可解析：${manifestPath}`)
    return
  }
  resolveEntry(dir, manifest, violations)
  for (const file of walkJs(dir)) {
    const source = readFileSync(file, 'utf8')
    for (const match of source.matchAll(SPECIFIER)) {
      const spec = match[1]
      if (/[\s"']/.test(spec) || !spec.startsWith('.')) continue
      const base = resolve(dirname(file), spec)
      const candidates = [
        base,
        `${base}.js`,
        `${base}.mjs`,
        `${base}.cjs`,
        join(base, 'index.js'),
        join(base, 'index.mjs'),
      ]
      if (!candidates.some(existsSync)) {
        violations.push(`${file}: 相对引用悬空 "${spec}"（内联树内无目标文件）`)
      }
    }
  }
  const nested = join(dir, 'node_modules')
  if (existsSync(nested)) {
    for (const entry of readdirSync(nested, { withFileTypes: true })) {
      if (entry.name.startsWith('@') && entry.isDirectory()) {
        for (const child of readdirSync(join(nested, entry.name), {
          withFileTypes: true,
        })) {
          if (child.isDirectory())
            auditInlineTree(join(nested, entry.name, child.name), violations)
        }
      } else if (entry.isDirectory()) {
        auditInlineTree(join(nested, entry.name), violations)
      }
    }
  }
}

/** ESM/CJS 入口解析：exports（string 简写或 import/default 条目）优先，main 兜底，index.js 约定末位。 */
function resolveEntry(dir, manifest, violations) {
  const exp = manifest.exports
  const targets = []
  if (typeof exp === 'string') targets.push(exp)
  else if (exp && typeof exp === 'object') {
    const root = exp['.']
    if (typeof root === 'string') targets.push(root)
    else if (root && typeof root === 'object') {
      for (const field of ['import', 'default', 'require']) {
        if (typeof root[field] === 'string') targets.push(root[field])
      }
    }
  }
  if (targets.length === 0 && typeof manifest.main === 'string')
    targets.push(manifest.main)
  if (targets.length === 0) targets.push('./index.js')
  for (const rel of targets) {
    const base = resolve(dir, rel)
    const candidates = [
      base,
      `${base}.js`,
      `${base}.mjs`,
      `${base}.cjs`,
      join(base, 'index.js'),
      join(base, 'index.mjs'),
    ]
    if (candidates.some((c) => existsSync(c) && lstatSync(c).isFile())) continue
    violations.push(
      `内联包入口解析失败：${manifest.name ?? dir} — "${rel}"（${dir} 内无目标文件）`,
    )
  }
}

// ===========================================================================
// 子命令执行体
// ===========================================================================

// 离手门（host/client build 链内联步）：auditDist 共享面（自含性是产物性质，不是构建
// 时点性质——bug eed9583b 判例）。非 0 即败。
function runAudit(pluginDir, options, tag) {
  const violations = auditDist(pluginDir, options)
  if (violations.length > 0) {
    console.error(
      `${tag} 离手门失败：dist 自含审计 ${violations.length} 处违规`,
    )
    for (const v of violations) console.error(`  - ${v}`)
    process.exit(1)
  }
}

// self-check 子命令：prepack 离手门（原各插件 scripts/self-containment.mjs CLI 形态）。
// 输出文案与原脚本逐字一致（差异由 selfCheck 配置表达，零按插件名分支）。
function runSelfCheck(pluginDir, config) {
  const cfg = config.selfCheck
  if (!cfg) fail(`配置缺 selfCheck 段：${config.id}`)
  const argv = process.argv.slice(2)
  const tarballFlag = cfg.tarball === true ? argv.indexOf('--tarball') : -1
  const tarballPath = tarballFlag !== -1 ? argv[tarballFlag + 1] : undefined
  const auditOptions = { ...cfg.audit, requireDist: !tarballPath }
  let failed = false
  if (cfg.bundledClosure) {
    // bundled 内联闭包形态（markdown-kit）：dist 审计 + 内联闭包审计合并一张违规清单。
    const violations = auditDist(pluginDir, auditOptions)
    // bundledDependencies 内联闭包审计（bug d211bc24 物化层机检——零运行时依赖形态下
    // 声明集为空即零开销保留，防未来再引入 bundled 面时机检缺席）。
    violations.push(
      ...auditBundledClosure(
        pluginDir,
        JSON.parse(readFileSync(join(pluginDir, 'package.json'), 'utf8')),
      ),
    )
    if (violations.length > 0) {
      console.error(
        `[self-containment] dist 自含审计 ${violations.length} 处违规：`,
      )
      for (const v of violations) console.error(`  - ${v}`)
      process.exit(1)
    }
    console.log(
      `[self-containment] dist 全量 .js 自含审计通过（逐文件扫描 + exports 闭包 + bundled 内联闭包）`,
    )
    return
  }
  const violations = auditDist(pluginDir, auditOptions)
  if (violations.length > 0) {
    failed = true
    console.error(
      `[self-containment] dist 自含审计 ${violations.length} 处违规：`,
    )
    for (const v of violations) console.error(`  - ${v}`)
  } else if (!tarballPath) {
    console.log(
      `[self-containment] dist 全量 .js 自含审计通过（逐文件扫描 + exports 闭包）`,
    )
  }
  if (tarballPath) {
    const tgzViolations = auditTarballFile(resolve(tarballPath))
    if (tgzViolations.length > 0) {
      failed = true
      const count =
        cfg.tarballCountAdditive === true
          ? violations.length + tgzViolations.length
          : tgzViolations.length
      console.error(
        `[self-containment] tarball 自含审计 ${count} 处违规（${tarballPath}）：`,
      )
      for (const v of tgzViolations) console.error(`  - ${v}`)
    } else {
      console.log(
        `[self-containment] tarball 自含审计通过（manifest 协议面 + 解包树零 symlink）：${tarballPath}`,
      )
    }
  }
  if (failed) process.exit(1)
}

// clean 子命令：全量清 dist（纯生成物目录）——中间产物残留零容忍（plugin-project
// fix-6 判例：离手门审计的是全 dist，任何上游残留都会在 bundle-host 步骤误触发
// client 面违规；全量重出也顺带消灭 tsbuildinfo 陈旧增量语义）。与原各插件
// scripts/clean-dist.mjs 行为逐字一致（静默删除，tsc -b 只允许作为 build 链第一段）。
function runClean(pluginDir) {
  rmSync(resolve(pluginDir, 'dist'), { recursive: true, force: true })
}

const pruneJs = (dir, keep) => {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = resolve(dir, name.name)
    if (name.isDirectory()) pruneJs(p, keep)
    else if (
      (name.name.endsWith('.js') || name.name.endsWith('.js.map')) &&
      !keep.has(p)
    )
      rmSync(p)
  }
}

const pruneClient = (dir, pruneCss) => {
  const exts = pruneCss ? ['.js', '.css', '.js.map'] : ['.js', '.js.map']
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = resolve(dir, name.name)
    if (name.isDirectory()) pruneClient(p, pruneCss)
    else if (exts.some((e) => name.name.endsWith(e))) rmSync(p)
  }
}

// dist/host 外部 @deepseek-ai import 面收敛断言（bug c48f2b6b 防复发联动门）——仅豁免面
// （cordis peer / project·task-loop 型 dsh-typert-protocol ∪ dsh-session）允许残留。
function residualExternScan(pluginDir, allow) {
  const EXTERNAL_SPEC =
    /(?:from\s*|import\s*\(\s*|require\s*\(\s*)["'](@deepseek-ai\/[^"']+)["']/g
  const residualSpecs = new Set()
  const scan = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = resolve(dir, e.name)
      if (e.isDirectory()) scan(p)
      else if (e.name.endsWith('.js')) {
        for (const g of readFileSync(p, 'utf8').matchAll(EXTERNAL_SPEC))
          residualSpecs.add(g[1])
      }
    }
  }
  scan(join(pluginDir, 'dist/host'))
  const nonPeer = [...residualSpecs].filter((s) => !allow.test(s))
  if (nonPeer.length > 0) {
    console.error(
      `[plugin-bundle host] 离手门失败：dist/host 外部 @deepseek-ai import 面越出豁免表，残留 ${nonPeer.length} 处`,
    )
    for (const s of nonPeer.sort()) console.error(`  - ${s}`)
    process.exit(1)
  }
}

// 产物形状守卫（bug 95c1fed6 / cdd5b0f8 判例——占位产物无 apply → 宿主 materialize 后
// `invalid plugin … received object` 装载失败）：client.js 必须为 cordis 插件形状
// （module.exports 本体或其 default 为含 apply 方法的对象）。vm 沙箱复放官方
// __ModuleLoader__ 装载序列截获 factory 返回值。
function applyGuard(pluginDir) {
  const clientJs = readFileSync(join(pluginDir, 'dist/client.js'), 'utf8')
  let materialized
  vm.runInNewContext(
    clientJs,
    {
      window: {
        __ModuleLoader__: {
          load: ({ factory }) => {
            materialized = factory((spec) => {
              // 平台外置模块（external 表——react/react-jsx/primitives 等）由宿主装载环境
              // 提供，守卫只验插件面形状：bare 说明符给宽容桩（属性访问链容忍），相对
              // 路径 require 仍硬失败（bundle 内相对 require = 内联失守）。
              if (!spec.startsWith('.') && !spec.startsWith('/')) {
                const stub = new Proxy(function () {}, {
                  get: () => stub,
                  apply: () => stub,
                })
                return stub
              }
              throw new Error(
                `plugin-bundle: bundle 内相对 require（守卫沙箱不解析）`,
              )
            })
          },
        },
      },
    },
    { timeout: 2000 },
  )
  const pluginFace = materialized?.default ?? materialized
  if (typeof pluginFace?.apply !== 'function') {
    console.error(
      '[plugin-bundle client] 产物形状守卫失败：client bundle 无 apply 装配面（占位产物禁离手）',
    )
    process.exit(1)
  }
}

// 平台家族内联守卫（bug 7d5a64c9 判例）：react / react-dom 必须外置取宿主种子表
// 单例。内联的 react-dom@18 在 React 19 前端宿主求值期读 __SECRET_INTERNALS… 即崩
// （client bundle import failed），各 client bundle 一律硬失败。
function platformInlineGuard(pluginDir) {
  const clientJs = readFileSync(join(pluginDir, 'dist/client.js'), 'utf8')
  const hits = inlinedPlatformModules(clientJs)
  if (hits.length === 0) return
  console.error(
    `[plugin-bundle client] 离手门失败：client bundle 内联 react 家族模块（须列入 client.external 外置取宿主单例）：`,
  )
  for (const h of hits) console.error(`  - ${h}`)
  process.exit(1)
}

const dirHasCss = (dir) => {
  if (!existsSync(dir)) return false
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = resolve(dir, name.name)
    if (name.isDirectory()) {
      if (dirHasCss(p)) return true
    } else if (name.name.endsWith('.css')) return true
  }
  return false
}

// css 内联断言（disc-1/a3a9c2f1 判例）：client.js 必含样式注入面、独立 css 副产物退役。
function cssAssert(pluginDir, mode, root) {
  const enabled =
    mode === true || (mode === 'if-ui-css' && dirHasCss(join(pluginDir, root)))
  if (!enabled) return
  const clientJs = readFileSync(join(pluginDir, 'dist/client.js'), 'utf8')
  if (
    !clientJs.includes('createElement("style")') ||
    !clientJs.includes('data-plugin')
  ) {
    console.error(
      '[plugin-bundle client] 离手门失败：client bundle 缺样式注入面（css 内联未生效）',
    )
    process.exit(1)
  }
}

async function runHost({ pluginDir, pkg, config, requirePkg, esbuild }) {
  const host = config.host
  if (!host) fail(`配置缺 host 段：${config.id}`)
  const ctx = { pluginDir, pkg, config, requirePkg, esbuild }
  const plugins = resolvePlugins(host, ctx)
  if (host.preBuild) await host.preBuild(ctx)
  await esbuild.build({
    entryPoints: host.entries,
    outdir: join(pluginDir, host.outdir ?? 'dist/host'),
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    external: host.external ?? [],
    ...(plugins.length > 0 ? { plugins } : {}),
    ...(host.banner ? { banner: { js: host.banner } } : {}),
    allowOverwrite: true,
    minify: false,
    sourcemap: false,
    legalComments: 'none',
    logLevel: 'warning',
  })
  if (host.postBuild) await host.postBuild(ctx)
  // 中间产物裁剪：KEEP = keep 清单（exports 运行期入口集 + 随包附件）——其余 tsc 中间
  // 残留 .js/.js.map 全部删除；.d.ts 类型面保留（exports types 解析链）。
  const keep = new Set((host.keep ?? []).map((p) => resolve(pluginDir, p)))
  pruneJs(join(pluginDir, host.outdir ?? 'dist/host'), keep)
  if (host.audit) runAudit(pluginDir, host.audit, '[plugin-bundle host]')
  if (host.residualExtern)
    residualExternScan(pluginDir, host.residualExtern.allow)
  console.log(
    `[plugin-bundle host] ${config.id} 构建完成（${host.entries.length} 入口 + dist/host 裁剪${host.audit ? ' + 离手门通过' : ''}）`,
  )
}

async function runClient({ pluginDir, pkg, config, requirePkg, esbuild }) {
  const client = config.client
  if (!client) fail(`配置缺 client 段：${config.id}`)
  const ctx = { pluginDir, pkg, config, requirePkg, esbuild }
  const plugins = resolvePlugins(client, ctx)
  if (client.preBuild) await client.preBuild(ctx)
  await esbuild.build({
    entryPoints: client.entries,
    outfile: join(pluginDir, client.outfile ?? 'dist/client.js'),
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    target: 'es2022',
    // jsx automatic（react-jsx 正门——esbuild 只向上搜 tsconfig.json 命中宿主面配置
    // （无 jsx 键）→ 经典变换漏出 `React.createElement` 裸全局（project 真机判例 fix-13）。
    jsx: 'automatic',
    external: client.external ?? [],
    ...(plugins.length > 0 ? { plugins } : {}),
    banner: {
      js: client.banner ?? DEFAULT_CLIENT_BANNER(config.id, pkg.version),
    },
    footer: { js: `return module.exports; } });` },
    minify: false,
    sourcemap: false,
    legalComments: 'none',
    logLevel: 'warning',
  })
  if (client.prune)
    pruneClient(join(pluginDir, 'dist/client'), client.pruneCss === true)
  if (client.rmClientCss)
    rmSync(join(pluginDir, 'dist/client.css'), { force: true })
  if (client.applyGuard) applyGuard(pluginDir)
  platformInlineGuard(pluginDir)
  if (client.cssAssert)
    cssAssert(pluginDir, client.cssAssert, client.cssAssertRoot ?? 'ui')
  if (client.guards) await client.guards(ctx)
  if (client.audit) runAudit(pluginDir, client.audit, '[plugin-bundle client]')
  console.log(
    `[plugin-bundle client] ${config.id} 构建完成（自注册装载头${client.audit ? ' + 离手门通过' : ''}）`,
  )
}

const main = async () => {
  const { cmd, pluginDir } = parseArgv(process.argv.slice(2))
  const { configPath, pkg } = loadConfig(pluginDir)
  const config = await importConfig(configPath)
  if (config.id !== pkg.name)
    fail(
      `配置 id (${config.id}) 与 package.json name (${pkg.name}) 不一致：${configPath}`,
    )
  if (cmd === 'host' || cmd === 'client') {
    const positioned = resolvePluginPositionedModules(pluginDir)
    if (cmd === 'host') await runHost({ pluginDir, pkg, config, ...positioned })
    else await runClient({ pluginDir, pkg, config, ...positioned })
  } else if (cmd === 'self-check') runSelfCheck(pluginDir, config)
  else runClean(pluginDir)
}

// CLI 直呼形态才执行（import 消费形态——bundle.config.mjs / vitest 守卫测试——零副作用）。
const isCli =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
if (isCli) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
