// freshness.mjs — freshness 自动编译门 + 代际双校验（forge-aggregate-bundle 1.7，自
// deep-build.mjs 退役迁入——freshness 门归属 bundle 打包链，圆桌裁定迁移与删除同提交）。
//
// 门禁语义（R4 用户裁定承袭：不信任任何在盘 dist）：
//   ① freshness 门：先按根 tsconfig references 序逐件 `pnpm -C lib/<x> build` 编译 lib 基座
//      （插件只消费 lib dist、插件 tsconfig 不 reference lib 工程——新检出 lib dist 缺席
//      即败），再按依赖拓扑序逐件 `pnpm -C plugins/<x> build` 自动编译五件 + forge
//      本体（run-once，tsc 增量承担幂等；AGGREGATE_BUILD_SKIP_REBUILD=1 时跳过自动编译
//      步——仅开发迭代形态，代际双校验仍在，在盘 dist 陈旧照样 fail）；
//   ② 代际双校验：产物代际标记（dist/client.js `@dsh-forge-generation:pkg@ver`）==
//      源 package.json version——陈旧即 fail（反例实证：project 源 0.26.4 vs dist
//      0.26.3；自动编译根治 + 代际校验防中途改源）。
// 消费面：scripts/package-release.mjs assembleRelease 入口前置（runFreshnessGate——
// patch 直写化后 aggregate-assets.mjs 已退役，本门为 freshness 语义唯一宿主）。
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { COMPOSED_MEMBERS } from '../../../scripts/plugin-bundle.mjs'
import { hideConsoleOfDescendants } from '../../../scripts/lib/windows-hide-console.mjs'

export const SKIP_REBUILD_ENV = 'AGGREGATE_BUILD_SKIP_REBUILD'

/** 成员包目录（repoRoot/plugins/<bare>） */
export function memberDir(repoRoot, member) {
  return join(repoRoot, 'plugins', member.replace('@dsh-forge/', ''))
}

/** 成员 manifest 读取 */
export function readManifest(dir) {
  return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
}

/**
 * 五件依赖拓扑序（deep-build 同构算法：dependencies 中引用兄弟成员者排在被依赖件之后；
 * 依赖环即 fail）。
 */
export function topoOrder(repoRoot, members = COMPOSED_MEMBERS) {
  const depsOf = new Map(
    members.map((m) => [
      m,
      Object.keys(
        readManifest(memberDir(repoRoot, m)).dependencies ?? {},
      ).filter((d) => members.includes(d)),
    ]),
  )
  const ordered = []
  const placed = new Set()
  const visit = (m, seen) => {
    if (placed.has(m)) return
    if (seen.has(m)) throw new Error(`依赖环：${[...seen, m].join(' → ')}`)
    seen.add(m)
    for (const d of depsOf.get(m)) visit(d, seen)
    seen.delete(m)
    placed.add(m)
    ordered.push(m)
  }
  for (const m of members) visit(m, new Set())
  return ordered
}

/**
 * 代际双校验：dist/client.js 代际标记 == 源 package.json version + dist/host/index.js
 * 在场。陈旧/漂移即 throw（返回违规消息清单的形态留给测试逐条断言——throw 承载 fail-loud）。
 * @param {string} label
 * @param {string} dir
 * @returns {string[]}
 */
export function generationViolations(label, dir) {
  const violations = []
  const manifest = readManifest(dir)
  const clientPath = join(dir, 'dist/client.js')
  if (!existsSync(clientPath)) {
    violations.push(
      `${label} 代际校验失败：dist/client.js 缺席（build 链漂移）`,
    )
    return violations
  }
  const marker = `/* @dsh-forge-generation:${manifest.name}@${manifest.version}*/`
  const clientText = readFileSync(clientPath, 'utf8')
  if (!clientText.includes(marker)) {
    violations.push(
      `${label} 代际校验失败：dist/client.js 代际标记 ≠ 源 package.json version ${manifest.version}` +
        `（陈旧反例实证：源 ${manifest.version} vs dist 在盘标记漂移）——freshness 门 fail`,
    )
  }
  if (!existsSync(join(dir, 'dist/host/index.js')))
    violations.push(`${label} 代际校验失败：dist/host/index.js 缺席`)
  return violations
}

/**
 * lib 基座目录清单：根 tsconfig.json references 中的 lib/* 条目（沿根声明序——即依赖序）。
 * 插件经 exports 消费 lib 的 dist 产物，而插件自身 tsconfig 不 reference lib 工程，
 * 插件目录内 `tsc -b` 不会代为编译——新检出（lib dist 缺席）必须先编译基座。
 * @param {string} repoRoot
 * @returns {[string, string][]} [label, dir]
 */
export function libBaseDirs(repoRoot) {
  const tsconfigPath = join(repoRoot, 'tsconfig.json')
  if (!existsSync(tsconfigPath)) return []
  const references =
    JSON.parse(readFileSync(tsconfigPath, 'utf8')).references ?? []
  return references
    .map((r) => r.path)
    .filter((p) => typeof p === 'string' && /^lib[\\/][^\\/]+$/.test(p))
    .map((p) => [`lib/${p.slice(4)}`, join(repoRoot, p)])
}

/**
 * freshness 门主体：lib 基座（根 tsconfig 序）→ 五件拓扑序 + forge 本体逐件自动编译
 * （run-once，禁 watch——AGENTS §2），随后代际双校验。违规聚合后一次性 fail-loud。
 * 返回代际校验件数（供调用方日志）。
 * @param {{ repoRoot?: string, forgeDir?: string, members?: string[], log?: (m: string) => void }} [opts]
 * @returns {number}
 */
export function runFreshnessGate({
  repoRoot,
  forgeDir,
  members = COMPOSED_MEMBERS,
  log = (m) => console.log(`[freshness] ${m}`),
} = {}) {
  if (forgeDir === undefined)
    throw new Error('runFreshnessGate：forgeDir 缺参（forge 包目录）')
  const order = topoOrder(repoRoot, members)
  const dirs = [
    ...order.map((m) => [m, memberDir(repoRoot, m)]),
    ['@dsh-forge/forge', forgeDir],
  ]
  const skipRebuild = process.env[SKIP_REBUILD_ENV] === '1'
  if (!skipRebuild) {
    for (const [label, dir] of [...libBaseDirs(repoRoot), ...dirs]) {
      log(
        `freshness 门：pnpm -C ${relative(repoRoot, dir) || '.'} build（run-once）…`,
      )
      // env 带预载标志：pnpm 起的各包 build 脚本壳不带 windowsHide，外层选项传不到孙进程——
      // 经 NODE_OPTIONS 让全部 node 后代默认隐藏子进程窗口（判例：逐包构建每包弹一个 cmd 窗口）
      const r = spawnSync('pnpm', ['-C', dir, 'build'], {
        cwd: repoRoot,
        stdio: 'inherit',
        shell: true,
        windowsHide: true,
        env: hideConsoleOfDescendants(),
      })
      if (r.status !== 0)
        throw new Error(
          `${label} 自动编译失败（exit ${r.status}）——freshness 门中止`,
        )
    }
  } else {
    log(`${SKIP_REBUILD_ENV}=1——跳过自动编译步（代际双校验仍强制）`)
  }
  const violations = dirs.flatMap(([label, dir]) =>
    generationViolations(label, dir),
  )
  if (violations.length > 0) {
    console.error(`[freshness] 代际双校验 ${violations.length} 处违规：`)
    for (const v of violations) console.error(`  - ${v}`)
    throw new Error('freshness 门 fail（代际双校验违规）')
  }
  for (const [label, dir] of dirs)
    log(`代际双校验通过：${label}@${readManifest(dir).version}`)
  return dirs.length
}
