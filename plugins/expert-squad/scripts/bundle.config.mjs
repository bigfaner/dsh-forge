// @dsh-forge/expert-squad bundle 配置 —— 原 scripts/{bundle-host,bundle-client}.mjs 收敛
// （m2c γ·3.2；共享脚本 = 根 scripts/plugin-bundle.mjs，判据 = dist 逐字节等价）。
//
// host：exports dist/host 运行期入口镜像回 TS 源全内联（@dsh-forge/lib-api private 包
// 内联进 bundle）；官方机械（@deepseek-ai/*）与真实外部依赖（chokidar/gray-matter）外置。
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { exportsDistPaths } from '../../../scripts/plugin-bundle.mjs'

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))

// 内联入口 = package.json exports 全部 dist/host 运行期入口镜像回 TS 源（单一事实源）。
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

// client 入口 = exports["./client"].types 镜像回 TS 源（dist/client/ui/index.d.ts → ui/index.ts）。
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

// 平台基线外置表（对齐官方冻结种子表口径；react 永不内联——内联第二副本会使
// shell 渲染树 hooks 读到另一副本 dispatcher，Invalid hook call）。
const PLATFORM_MODULES = [
  'react',
  'react/jsx-runtime',
  '@deepseek-ai/dsh-client-ui-primitives',
]

export default {
  id: pkg.name,
  host: {
    entries: ENTRY_POINTS,
    external: ['@deepseek-ai/*', 'chokidar', 'gray-matter'],
    plugins: ['md-inline'],
    keep: HOST_RUNTIME_ENTRIES.map((rel) => resolve(pkgDir, rel)),
    audit: { requireDist: true, exportsPrefixes: ['./dist/host'] },
  },
  client: {
    entries: [clientSrcEntry],
    external: PLATFORM_MODULES,
    prune: true,
    pruneCss: false,
    audit: { requireDist: true },
  },
  // prepack 离手门（原 scripts/self-containment.mjs CLI——基础分支语义，无 tarball）。
  selfCheck: { audit: { requireDist: true } },
}
