// typert 微工作区的 @deepseek-ai/* paths 收敛（generate-typert 共享段）。
//
// 为什么需要：pnpm 对同包不同 peer 组合会装多个内容相同的物理副本；解析若分叉到两份
// 副本，同一 `declare module` 增强块被双载 → analyzer TypertLookupMap key duplicate
// （实判例：直接依赖 dsh-session；传递依赖 dsh-agent）。
//
// 做法两点：
//   1. 取材面 = 从本包直接依赖出发的可达闭包（广度优先），每个包名取首见副本——即
//      直接依赖实际解析到的那份。只收直接依赖会漏掉经类型图入图的传递包。
//   2. 映射按收敛副本的 package.json exports 逐条指到真实 types 文件。paths 替换是
//      纯路径拼接、不走目标目录的 exports：子路径说明符（`pkg/types`）只映射成
//      `<dir>/*` 会拼出不存在的路径而落空，回落 node_modules 就近解析再次分叉
//      （实判例：dsh-agent/types）。无 exports 的包保留「精确 + 通配」兜底。
//
// 协议包 @deepseek-ai/dsh-typert-protocol 不在此收敛——生成取材恒指 staging 的本地
// 协议壳，由调用方单独映射。
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'

const OFFICIAL_SCOPE = '@deepseek-ai'
const PROTOCOL_PACKAGE = `${OFFICIAL_SCOPE}/dsh-typert-protocol`

/**
 * @param {{ pkgDir: string, stagingRoot: string }} opts
 *   pkgDir      插件包目录（其 node_modules 为遍历起点）
 *   stagingRoot 微工作区根（paths 目标的相对基准）
 * @returns {Record<string, string[]>} 可直接展开进 compilerOptions.paths 的映射
 */
export function collectOfficialPaths({ pkgDir, stagingRoot }) {
  const paths = {}
  const seenByScope = new Map() // scope 目录 → Set(已入队包真实目录)
  const queue = []
  const enqueueScope = (scopeDir) => {
    if (!existsSync(scopeDir)) return
    for (const entry of readdirSync(scopeDir, { withFileTypes: true })) {
      const link = join(scopeDir, entry.name)
      if (!existsSync(link)) continue // 悬空链接（他平台可选依赖）不可解析，跳过
      const real = realpathSync(link)
      const seen = seenByScope.get(scopeDir) ?? new Set()
      if (seen.has(real)) continue
      seen.add(real)
      seenByScope.set(scopeDir, seen)
      queue.push({ name: `${basename(scopeDir)}/${entry.name}`, real })
    }
  }
  // 起点：本包直接依赖所在的各 scope 目录
  const localModules = join(pkgDir, 'node_modules')
  for (const entry of readdirSync(localModules, { withFileTypes: true })) {
    if (entry.name.startsWith('@')) enqueueScope(join(localModules, entry.name))
  }
  // 广度优先：每到一个包，登记其可达的 @deepseek-ai 兄弟链接并继续下探。兄弟链接
  // 有两处落点：包自身 node_modules（常规）与 pnpm 容器目录 node_modules（.pnpm/<id>/
  // node_modules/@deepseek-ai/* 与包平级）。
  for (let i = 0; i < queue.length; i++) {
    const { name, real } = queue[i]
    if (name.startsWith(`${OFFICIAL_SCOPE}/`)) {
      if (name === PROTOCOL_PACKAGE) continue
      if (name in paths) continue
      addPackagePaths(paths, name, real)
    }
    const container = dirname(dirname(real))
    if (basename(container) === 'node_modules')
      enqueueScope(join(container, OFFICIAL_SCOPE))
    enqueueScope(join(real, 'node_modules', OFFICIAL_SCOPE))
  }
  return paths

  function addPackagePaths(paths, name, real) {
    const fwd = (p) => relative(stagingRoot, p).replaceAll('\\', '/')
    let exports
    try {
      exports = JSON.parse(
        readFileSync(join(real, 'package.json'), 'utf8'),
      ).exports
    } catch {
      exports = undefined
    }
    const entries = Object.entries(exports ?? {})
    if (entries.length === 0) {
      paths[name] = [fwd(real)]
      paths[`${name}/*`] = [`${fwd(real)}/*`]
      return
    }
    let mapped = 0
    for (const [subpath, target] of entries) {
      if (subpath.includes('*') || subpath === './package.json') continue
      const types = typeof target === 'string' ? target : target?.types
      if (typeof types !== 'string') continue
      paths[subpath === '.' ? name : `${name}${subpath.slice(1)}`] = [
        fwd(join(real, types)),
      ]
      mapped++
    }
    if (mapped === 0) paths[name] = [fwd(real)]
  }
}
