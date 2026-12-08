// @dsh-forge/project bundle 配置 —— 原 scripts/{bundle-host,bundle-client}.mjs 收敛
// （m2c γ·3.2；共享脚本 = 根 scripts/plugin-bundle.mjs，判据 = dist 逐字节等价）。
//
// host：@dsh-forge/lib-* 内联；官方机械 @deepseek-ai/* 内联（inline-official 位），唯
// cordis ∪ dsh-typert-protocol ∪ dsh-session ∪ dsh-tools 豁免外置（bug d19122cc：npm 写法 ctx.root 在官方宿主
// cordis 上被 inject 门控拦下——外置 = 运行期取宿主同源份；dsh-session：会话事件词汇表
// KNOWN_SESSION_EVENT_TYPES 须与宿主日志观察者同一实例——内联第二副本使 forge/worktree-bind
// 注册落插件私有 Set，宿主拒读整本日志，bug 6772ae40）；装饰器降级（decorators 位，
// ts 取材铁律见共享脚本头注释）。
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { exportsDistPaths } from '../../../scripts/plugin-bundle.mjs'

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))

const INLINE_OFFICIAL_FILTER = /^@deepseek-ai\//
const INLINE_EXEMPT =
  /^@deepseek-ai\/(?:cordis|dsh-typert-protocol|dsh-session|dsh-tools)(?:\/|$)/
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

// react-dom 须外置（ui/session-badge/seal-notice.tsx 经 createPortal 引入）：内联的
// react-dom@18 在 React 19 前端宿主求值期读 __SECRET_INTERNALS… 即崩（bug 7d5a64c9）。
const PLATFORM_MODULES = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  '@deepseek-ai/dsh-client-ui-primitives',
]

export default {
  id: pkg.name,
  host: {
    entries: ENTRY_POINTS,
    external: ['@deepseek-ai/*'],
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
    cssAssert: true,
    audit: { requireDist: true },
  },
  // prepack 离手门（原 scripts/self-containment.mjs CLI——基础分支 + --tarball 一站式审计）。
  selfCheck: { audit: { requireDist: true }, tarball: true },
}
