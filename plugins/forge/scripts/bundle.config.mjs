// @dsh-forge/forge bundle 配置 —— 原 scripts/{bundle-host,bundle-client}.mjs 收敛
// （m2c γ·3.2；共享脚本 = 根 scripts/plugin-bundle.mjs，判据 = dist 逐字节等价）。
//
// host external 档：@dsh-forge/* 五件**不内联**——运行期由宿主 node_modules 解析已装
// 五件（dependencies 五条相对 file: 声明为白名单承重面，self-containment allowPrivate
// 分档门核销）；官方机械（@deepseek-ai/*）外置。
// client：五件 client 并集声明聚合（单一事实源 = 五件 package.json 的 dsh.client 字段）
// + 契约 pin + apply 形状守卫（bug 95c1fed6 判例）。
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  COMPOSED_MEMBERS,
  exportsDistPaths,
} from '../../../scripts/plugin-bundle.mjs'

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

// 五件 client 并集声明聚合（五件源码零改动——本配置只读字段，不写五件）。
const memberClientFace = (member) => {
  const memberPkg = JSON.parse(
    readFileSync(join(pkgDir, 'node_modules', member, 'package.json'), 'utf8'),
  )
  return memberPkg.dsh?.client ?? {}
}
const unionOf = (field) =>
  [
    ...new Set(
      COMPOSED_MEMBERS.flatMap((m) => memberClientFace(m)[field] ?? []),
    ),
  ].sort()
const externalUnion = unionOf('external')
const injectUnion = unionOf('inject')

// 契约 pin：forge package.json 的 dsh.client 声明必须恒等于并集（五件字段漂移而
// forge 声明未跟 → 此处 loud fail，杜绝装载面静默缺声明）。
const declaredExternal = pkg.dsh?.client?.external ?? []
const declaredInject = pkg.dsh?.client?.inject ?? []
// forge 自有追加 inject：工作台服务 dsh-desktop-workbenches（官方工作台开发规范 §3.2
// 必须项——只决定模块加载顺序，不是 cordis 服务注入；聚合五件并集之外的本包追加面，
// 置于队首保证工作台服务最先加载）。inject 是加载顺序语义，不做排序归一。
const FORGE_INJECT_ADDITIONS = ['dsh-desktop-workbenches']
const expectedInject = [...FORGE_INJECT_ADDITIONS, ...injectUnion]
if (
  JSON.stringify(declaredExternal) !== JSON.stringify(externalUnion) ||
  JSON.stringify(declaredInject) !== JSON.stringify(expectedInject)
) {
  throw new Error(
    `bundle.config: dsh.client 并集契约 pin 失败——external 期望 ${JSON.stringify(externalUnion)} 实际 ${JSON.stringify(declaredExternal)}；inject 期望 ${JSON.stringify(expectedInject)} 实际 ${JSON.stringify(declaredInject)}`,
  )
}

// 平台基线外置表（对齐官方冻结种子表口径；react 永不内联——内联第二副本会使
// shell 渲染树 hooks 读到另一副本 dispatcher，Invalid hook call）∪ 五件并集
// （宿主提供件一律 external——合并体内联宿主提供件会造第二副本）。
const PLATFORM_MODULES = [
  'react',
  'react/jsx-runtime',
  '@deepseek-ai/dsh-client-ui-primitives',
]
const externalModules = [
  ...new Set([...PLATFORM_MODULES, ...externalUnion, ...declaredInject]),
]

export default {
  id: pkg.name,
  host: {
    entries: ENTRY_POINTS,
    external: [
      '@deepseek-ai/*',
      ...COMPOSED_MEMBERS,
      ...COMPOSED_MEMBERS.map((m) => `${m}/typert`),
    ],
    keep: HOST_RUNTIME_ENTRIES.map((rel) => resolve(pkgDir, rel)),
    audit: {
      requireDist: true,
      exportsPrefixes: ['./dist/host'],
      allowPrivate: COMPOSED_MEMBERS,
    },
  },
  client: {
    entries: [clientSrcEntry],
    external: externalModules,
    prune: true,
    pruneCss: true,
    rmClientCss: true,
    applyGuard: true,
    audit: { requireDist: true, allowPrivate: COMPOSED_MEMBERS },
  },
  // prepack 离手门（原 scripts/self-containment.mjs CLI——external 档 allowPrivate 白名单
  // + --tarball 一站式审计；tarball 违规计数含 dist 审计数 = 原脚本语义）。
  selfCheck: {
    audit: { requireDist: true, allowPrivate: COMPOSED_MEMBERS },
    tarball: true,
    tarballCountAdditive: true,
  },
}
