// @dsh-forge/task-loop bundle 配置——原 scripts/{bundle-host,bundle-client}.mjs 收敛
// （m2c γ；共享脚本 = 根 scripts/plugin-bundle.mjs，判据 = dist 逐字节等价）。
//
// host：@dsh-forge/lib-* 内联；官方机械 @deepseek-ai/* 内联（inline-official 位），唯
// cordis ∪ dsh-typert-protocol ∪ dsh-session ∪ dsh-tools 豁免外置（同 project 型；
// dsh-session：会话事件词汇表 KNOWN_SESSION_EVENT_TYPES 须与宿主日志观察者同一实例——
// 内联第二副本使 forge/progress 注册落插件私有 Set，宿主拒读整本日志，
// dsh-tools：位置敏感自引用（import.meta.url），内联后模块加载即抛错整插件无法装载
// 且内联第二副本分裂官方单例语义）；
// 装饰器降级（decorators 位，ts 取材铁律见共享脚本头注释）。
//
// rrule 外置（bug 1c57e11c）：@deepseek-ai/dsh-util-time 写 `import rrulePackage from 'rrule'`
// 再解构；esbuild 内联 rrule 时其 CJS 产物带 __esModule 标记，__toESM 不再设 default，
// 解构即抛。内联件的 CJS 依赖外置走 Node 原生互操作（Node 为 CJS 补 default）。
// dsh-util-time 是 dsh-subagent 的 peer、随其内联进本包，rrule 因此成为本包运行期依赖。
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { exportsDistPaths } from '../../../scripts/plugin-bundle.mjs'

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))

const INLINE_OFFICIAL_FILTER = /^@deepseek-ai\//
const INLINE_EXEMPT =
  /^@deepseek-ai\/(?:cordis|dsh-typert-protocol|dsh-session|dsh-tools)(?:\/|$)/
const HOST_RUNTIME_EXTERNAL = ['@deepseek-ai/*', 'rrule']
if (!INLINE_OFFICIAL_FILTER.test('@deepseek-ai/dsh-client-connection')) {
  throw new Error(
    'bundle.config: INLINE_OFFICIAL_FILTER 漂移——check-package-json 联动锚失真',
  )
}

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

const clientExport = pkg.exports?.['./client']
if (
  typeof clientExport?.types !== 'string' ||
  !clientExport.types.startsWith('./dist/client/')
) {
  throw new Error(
    'bundle.config: exports["./client"].types 未指向 dist/client 类型面——exports 面漂移',
  )
}
const clientSrcEntry = resolve(
  pkgDir,
  clientExport.types
    .replace(/^\.\//, '')
    .replace(/^dist\/client\//, '')
    .replace(/\.d\.ts$/, '.ts'),
)

const PLATFORM_MODULES = [
  'react',
  'react/jsx-runtime',
  '@deepseek-ai/dsh-client-ui-primitives',
]

export default {
  id: pkg.name,
  host: {
    entries: ENTRY_POINTS,
    external: HOST_RUNTIME_EXTERNAL,
    plugins: ['decorators', 'inline-official', 'md-inline'],
    pluginsConfig: { inlineOfficial: { exempt: INLINE_EXEMPT } },
    keep: HOST_RUNTIME_ENTRIES.map((rel) => resolve(pkgDir, rel)),
    audit: { requireDist: true, exportsPrefixes: ['./dist/host'] },
    residualExtern: { allow: INLINE_EXEMPT },
  },
  client: {
    entries: [clientSrcEntry],
    external: PLATFORM_MODULES,
    plugins: ['css-inline'],
    prune: true,
    pruneCss: true,
    rmClientCss: true,
    cssAssert: 'if-ui-css',
    audit: { requireDist: true },
  },
  // prepack 离手门（原 scripts/self-containment.mjs CLI——基础分支 + --tarball 一站式审计）。
  selfCheck: { audit: { requireDist: true }, tarball: true },
}
