// @dsh-forge/markdown-kit bundle 配置 —— 原 scripts/{bundle-host,bundle-client}.mjs 收敛
// （m2c γ·3.2；共享脚本 = 根 scripts/plugin-bundle.mjs，判据 = dist 逐字节等价）。
//
// host：@deepseek-ai/* 官方单例外置（bug 5bc6d3c9——dsh-tools 内联后 createRequire
// 位置敏感自引用悬空；官方单例解析路径由宿主提供，与 plugins/spec 同形态）；vendor 引擎
// 零运行时依赖 + 构建期全 bundling，三引擎全闭包内联（bug d00302ef）；createRequire 兜底
// banner（内联 CJS vendor 对 node 内建的运行期 require）；
// pdfjs fake worker 第二入口随包（postBuild 钩子）+ ui 半（dist/ui）相对引用闭包达的
// dist/host 模块保留不被裁剪（keep 闭包推导）。
// client：mermaid 内联（classic script 语境无解析径）；裸名 require 面专用扫描守卫。
import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  BUILD_TIME_EXTERNALS,
  exportsDistPaths,
  walkJs,
} from '../../../scripts/plugin-bundle.mjs'

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))

const distToSrc = (rel) =>
  rel
    .replace(/^\.\//, '')
    .replace(/^dist\//, '')
    .replace(/\.js$/, '.ts')
const HOST_RUNTIME_ENTRIES = exportsDistPaths(pkg).filter(
  (rel) => rel.startsWith('./dist/host/') && rel.endsWith('.js'),
)
if (HOST_RUNTIME_ENTRIES.length === 0) {
  throw new Error(
    'bundle.config: package.json exports 无 dist/host 运行期入口——exports 面漂移',
  )
}
const ENTRY_POINTS = HOST_RUNTIME_ENTRIES.map((rel) =>
  resolve(pkgDir, distToSrc(rel)),
)

// pdfjs fake worker（Node 无 worker 路径）运行期按模块 URL 相对解析 pdf.worker.mjs——
// 必须以第二入口同目录随包（pdf 引擎 ERR_CONVERT_ENGINE 判例）。
const PDF_WORKER_ENTRY = resolve(
  pkgDir,
  'node_modules',
  'pdfjs-dist',
  'legacy',
  'build',
  'pdf.worker.mjs',
)
if (!existsSync(PDF_WORKER_ENTRY)) {
  throw new Error(
    'bundle.config: pdfjs-dist legacy worker 缺席——devDependencies 漂移',
  )
}

// pdf.worker 独立 build（独立 outbase 命名；零共享 chunk，拆分 build 无重复打包代价）。
async function postBuild({ pluginDir: dir, esbuild }) {
  await esbuild.build({
    entryPoints: [{ in: PDF_WORKER_ENTRY, out: 'pdf.worker' }],
    outdir: resolve(dir, 'dist/host'),
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    allowOverwrite: true,
    minify: false,
    sourcemap: false,
    legalComments: 'none',
    logLevel: 'warning',
  })
  // esbuild 对 esm 产物按 entry out 追加 .js——fake worker 运行期按 import.meta.url 相对
  // 解析 "pdf.worker.mjs"（pdfjs 固定文件名），统一归位 .mjs。
  const workerJs = resolve(dir, 'dist/host/pdf.worker.js')
  const workerMjs = resolve(dir, 'dist/host/pdf.worker.mjs')
  if (existsSync(workerJs)) {
    rmSync(workerMjs, { force: true })
    renameSync(workerJs, workerMjs)
  }
  if (!existsSync(workerMjs)) {
    console.error(
      '[bundle-host] 离手门失败：pdf.worker.mjs 未随包产出（fake worker 装载必断）',
    )
    process.exit(1)
  }
}

// 裁剪保留面 = exports 运行期入口集 ∪ pdf.worker（运行期相对解析）∪ ui 半相对引用
// 闭包达的 dist/host 模块（ui 门控面 import '../host/validate/*'——./web 出口运行期依赖）。
const KEEP = new Set([
  ...HOST_RUNTIME_ENTRIES.map((rel) => resolve(pkgDir, rel)),
  resolve(pkgDir, 'dist/host/pdf.worker.mjs'),
])
const SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*|\brequire\(\s*|\bimport\(\s*)["']([^"']+)["']/g
{
  const queue = [...walkJs(resolve(pkgDir, 'dist/ui'))]
  while (queue.length > 0) {
    const file = queue.pop()
    for (const match of readFileSync(file, 'utf8').matchAll(SPECIFIER)) {
      const spec = match[1]
      if (!spec.startsWith('.')) continue
      const base = resolve(dirname(file), spec)
      for (const candidate of [
        base,
        `${base}.js`,
        `${base}.mjs`,
        join(base, 'index.js'),
      ]) {
        if (
          candidate.startsWith(resolve(pkgDir, 'dist/host')) &&
          /\.(js|mjs)$/.test(candidate) &&
          existsSync(candidate) &&
          !KEEP.has(candidate)
        ) {
          KEEP.add(candidate)
          queue.push(candidate)
        }
      }
    }
  }
}

const clientExport = pkg.exports?.['./client']
if (
  typeof clientExport?.types !== 'string' ||
  !clientExport.types.startsWith('./dist/')
) {
  throw new Error(
    'bundle.config: exports["./client"].types 未指向 dist 类型面——exports 面漂移',
  )
}
const clientSrcEntry = resolve(
  pkgDir,
  clientExport.types
    .replace(/^\.\//, '')
    .replace(/^dist\//, '')
    .replace(/\.d\.ts$/, '.ts'),
)

const PLATFORM_MODULES = ['react', 'react/jsx-runtime']

// dist/client.js 裸名说明符扫描用专用 require 面断言替代通用启发式：内联 vendor 体
// （lodash/mermaid/d3）带 guarded require("util")、__name(fn,"x") 等形态，通用说明符
// 正则在此假阳；真实外置面 = esbuild 只对 PLATFORM_MODULES 发顶层 require("...")。
async function clientGuards({ pluginDir: dir }) {
  const clientJs = readFileSync(resolve(dir, 'dist/client.js'), 'utf8')
  const REQUIRE_FACE = /(?:^|[^\w.$])require\(\s*["']([^"']+)["']\s*\)/g
  const bareRequires = new Set()
  for (const match of clientJs.matchAll(REQUIRE_FACE)) {
    const spec = match[1]
    if (!PLATFORM_MODULES.includes(spec)) bareRequires.add(spec)
  }
  if (bareRequires.size > 0) {
    console.error(
      `[bundle-client] 离手门失败：client bundle 越出平台基线外置表 ${[...bareRequires].join(', ')}`,
    )
    process.exit(1)
  }
  if (
    /^import[\s("']/m.test(clientJs) ||
    /^export\b/m.test(clientJs) ||
    clientJs.includes('import.meta')
  ) {
    console.error(
      '[bundle-client] 离手门失败：产物带顶层 ESM 语句/import.meta——classic script 语法不兼容',
    )
    process.exit(1)
  }
  if (!clientJs.startsWith('window.__ModuleLoader__.load({')) {
    console.error('[bundle-client] 离手门失败：产物头非自注册注册头')
    process.exit(1)
  }
}

export default {
  id: pkg.name,
  host: {
    entries: ENTRY_POINTS,
    external: ['@deepseek-ai/*'],
    banner:
      "import { createRequire as __createRequire } from 'node:module';\nif (typeof require === 'undefined') { var require = __createRequire(import.meta.url); }",
    keep: [...KEEP],
    postBuild,
    audit: {
      requireDist: true,
      exportsPrefixes: ['./dist/host'],
      buildTimeExternals: BUILD_TIME_EXTERNALS,
      stripBlockComments: true,
      plausibleSpecifier: true,
      nodeBuiltins: true,
    },
  },
  client: {
    entries: [clientSrcEntry],
    external: PLATFORM_MODULES,
    guards: clientGuards,
    audit: {
      requireDist: true,
      exportsPrefixes: ['./dist/client.js'],
      buildTimeExternals: BUILD_TIME_EXTERNALS,
      stripBlockComments: true,
      plausibleSpecifier: true,
      nodeBuiltins: true,
    },
  },
  // prepack 离手门（原 scripts/self-containment.mjs CLI——说明符级证伪三件 + 构建期
  // 外置声明面 + bundled 内联闭包审计合并一张违规清单）。
  selfCheck: {
    audit: {
      requireDist: true,
      buildTimeExternals: BUILD_TIME_EXTERNALS,
      stripBlockComments: true,
      plausibleSpecifier: true,
      nodeBuiltins: true,
    },
    bundledClosure: true,
  },
}
