// 装载期对账纯函数（spec §2.1/§3.1）：目录探针与孤儿注册行集合差判定。
// 判定口径：官方 workspaceRegistry 行 path 与注册行键两侧均经 canonicalWsPath 归一后的
// 平键差集——不做嵌套路径豁免。一项目一行口径（knowledge-worktree-multi-checkout）：
// officialPaths 喂入侧 = 官方行经归属解析归拢后的主检出行集（喂入侧编排见 host/index.ts
// 装载期回填段——残留 worktree 注册行由此判孤儿）；orphanWsPaths 纯函数本体不动。
import { statSync } from 'node:fs'
import { canonicalWsPath } from './storage/registry.js'

/** 目录可达探针：stat 命中 = 可达。瞬时不可达时路径归一退化——调用方不以此判孤儿。 */
export function dirReachable(path: string): boolean {
  try {
    statSync(path)
    return true
  } catch {
    return false
  }
}

/**
 * 孤儿注册行判定（纯集合差）：registryKeys（knowledge_registry 行键）与 officialPaths
 * （官方 workspaceRegistry 行 path）两侧 canonicalWsPath 归一后，registry 侧不在
 * official 侧的平键集合（去重保序）。
 */
export function orphanWsPaths(
  registryKeys: readonly string[],
  officialPaths: readonly string[],
): string[] {
  const official = new Set(officialPaths.map(canonicalWsPath))
  const orphans: string[] = []
  for (const key of new Set(registryKeys.map(canonicalWsPath))) {
    if (!official.has(key)) orphans.push(key)
  }
  return orphans
}
