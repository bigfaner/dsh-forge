// retro-reviewer 档案归因词表 pin：
// 四类上游成因词表（拆解缺口 / 方案缺陷 / 环境问题 / 评审新发现）在场、
// 五个退役措辞按子串断言不存在、词表统一落到信条段、
// 「信息不足」语义的替代表达（上下文缺失或拆解缺口）在场。
// 工具面按有效名单核对（用户裁决 2026-12-06）：档案 tools ∪ 专家内置查询集——所见即所得，
// 查询类工具不再逐份写进档案，单一正本 = lib-api EXPERT_BUILTIN_QUERY_TOOLS。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { EXPERT_BUILTIN_QUERY_TOOLS } from '@dsh-forge/lib-api/expert-squad'

const md = readFileSync(
  fileURLToPath(new URL('../../experts/retro-reviewer.md', import.meta.url)),
  'utf8',
)
const creed = md.split(/^## 信条$/m)[1] ?? ''
const retired = [
  '信息不足',
  '三归因',
  '三类归因',
  '方案/信息/环境',
  '信息或环境',
]
const toolsLine =
  md.split(/\r?\n/).find((line) => line.startsWith('tools:')) ?? ''
const archiveTools = toolsLine
  .replace(/^tools:\s*\[?|\]?\s*$/g, '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
const effectiveTools = [
  ...new Set([...archiveTools, ...EXPERT_BUILTIN_QUERY_TOOLS]),
]

describe('retro-reviewer 档案归因词表 pin', () => {
  it('四类上游成因词表逐词在场：拆解缺口 / 方案缺陷 / 环境问题 / 评审新发现', () => {
    for (const token of ['拆解缺口', '方案缺陷', '环境问题', '评审新发现']) {
      expect(md).toContain(token)
    }
  })

  it('五个退役措辞按子串断言不存在（含「信息不足」的其它表述一并拦截）', () => {
    for (const token of retired) {
      expect(md.includes(token), `退役措辞仍在场：${token}`).toBe(false)
    }
    expect(
      md.includes('上下文信息不足'),
      '退役措辞变体仍在场：上下文信息不足',
    ).toBe(false)
  })

  it('「信息不足」语义的替代表达在场（上下文缺失或拆解缺口）', () => {
    expect(md.includes('上下文缺失') || md.includes('拆解缺口')).toBe(true)
  })

  it('职责点名的取证工具均在有效名单内（档案 ∪ 内置查询集；复盘可独立取证，bug 7dd9ad50）', () => {
    expect(archiveTools.length).toBeGreaterThan(0)
    for (const tool of [
      'list_tasks',
      'query_task',
      'query_spec',
      'query_impl_checkpoints',
      'forge_resolve_path',
      'list_bugs',
      'get_bug',
      'pwsh',
      'knowledge_search',
    ]) {
      expect(effectiveTools, `职责点名的工具未授权：${tool}`).toContain(tool)
    }
  })

  it('信条段切片含「评审新发现」且不含退役措辞——词表统一落到信条段', () => {
    expect(creed).toContain('评审新发现')
    for (const token of retired) {
      expect(creed.includes(token), `信条段退役措辞仍在场：${token}`).toBe(
        false,
      )
    }
    expect(creed.includes('上下文信息不足')).toBe(false)
  })
})
