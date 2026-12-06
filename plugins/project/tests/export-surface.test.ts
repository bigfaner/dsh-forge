// 主出口符号集快照（插件去 core 服务键委托 spec §3.3——出口符号集不变）：
// 基线 = 本 spec 开工前提交 ba66cbb7 的 plugins/project/host/index.ts（package.json
// 主出口 exports["."] 指向其编译产物）。快照从该提交源码文本的显式具名导出
// （export 声明与 re-export 块）提取固化；测试断言当前源码导出符号集与快照逐项相同。
// client-ui 系子路径经 export * 转发、天然不稳定，不入快照。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const entryPath = join(import.meta.dirname, '..', 'host', 'index.ts')

/** ba66cbb7 时点 host/index.ts 的显式具名导出符号集（含 type-only；default 单列）。 */
const SNAPSHOT: readonly string[] = [
  'BugsResidentDeps',
  'ProjectHostConfig',
  'assembleProjectHostSide',
  'type ProjectHostSideAssembly',
  'type ProjectHostSideDeps',
  'createWorktreeIdentity',
  'type ForgeProjectsIdentityFace',
  'type WorktreeIdentityAssembly',
  'type WorktreeIdentityOverrides',
  'type WorktreeProjectResolution',
  'registerWorktreeChannels',
  'type WorktreeChannelRegistrar',
  'type WorktreeRpcEnvelope',
  'WORKTREE_RPC_METHODS',
  'invalidateResolveCaches',
  'type WorktreeRpcService',
  'default',
]

/** 从源码文本提取显式具名导出符号集（export interface/type 声明 + export 块 + re-export 块 + default）。 */
function exportedSymbolsOf(src: string): string[] {
  const symbols = new Set<string>()
  const lines = src.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    let m =
      /^export\s+(?:declare\s+)?(?:interface|type|class|const|let|var|function|enum)\s+([A-Za-z_$][\w$]*)/.exec(
        line,
      )
    if (m) {
      symbols.add(m[1]!)
      continue
    }
    // export { a, type B, ... } [from "..."]（单行或多行块——收集到闭合 };）
    if (/^export\s*\{/.test(line)) {
      let block = line.replace(/^export\s*/, '')
      while (!block.includes('}') && i + 1 < lines.length)
        block += ` ${lines[++i]}`
      const inner = block.slice(block.indexOf('{') + 1, block.indexOf('}'))
      for (const part of inner.split(',')) {
        const name = part.trim()
        if (name === '') continue
        symbols.add(name.replace(/\s+as\s+[\w$]+$/, ''))
      }
      continue
    }
    if (/^export\s+default\b/.test(line)) symbols.add('default')
  }
  return [...symbols].sort()
}

describe('@dsh-forge/project 主出口符号集快照（exports["."] → host/index.ts）', () => {
  it('当前源码导出符号集与 ba66cbb7 基线快照逐项相同', () => {
    const current = exportedSymbolsOf(readFileSync(entryPath, 'utf8'))
    expect(current).toEqual([...SNAPSHOT].sort())
  })
})
