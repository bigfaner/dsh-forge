// spec-reviewer 档案工具面与判定/输出格式契约 pin：
// 只读查询面（query_spec / query_task / forge_resolve_path 在场）+ Goal 复核提交面（review_goal——
// spec 状态机对接：passed → awaiting_confirmation，failed + gap_note → in_progress）、
// 其余写面工具零在场、自行核验与结论清单格式明文。
// 工具面按有效名单核对（用户裁决 2026-12-06）：档案 tools ∪ 专家内置查询集——查询类工具
// 不再逐份写进档案，单一正本 = lib-api EXPERT_BUILTIN_QUERY_TOOLS。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { EXPERT_BUILTIN_QUERY_TOOLS } from '@dsh-forge/lib-api/expert-squad'

const md = readFileSync(
  fileURLToPath(new URL('../../experts/spec-reviewer.md', import.meta.url)),
  'utf8',
)
const toolsLine = md.split('\n').find((l) => l.startsWith('tools:')) ?? ''
const archiveTools = toolsLine
  .replace(/^tools:\s*\[?|\]?\s*$/g, '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
const effectiveTools = [
  ...new Set([...archiveTools, ...EXPERT_BUILTIN_QUERY_TOOLS]),
]

describe('spec-reviewer 档案工具面 pin', () => {
  it('有效名单含只读查询 query_spec / query_task 与目录解析 forge_resolve_path', () => {
    expect(effectiveTools).toContain('query_spec')
    expect(effectiveTools).toContain('query_task')
    expect(effectiveTools).toContain('forge_resolve_path')
  })

  it('tools 含 Goal 复核提交面 review_goal（spec 状态机对接）', () => {
    expect(toolsLine).toContain('review_goal')
    expect(md).toContain('review_goal')
    expect(md).toContain('gap_note')
  })

  it('明文：Goal 确认自动（retro-done 后）、spec 验收仍由人决定', () => {
    expect(md).toContain('retro-done 后自动确认')
    expect(md).toContain('spec 验收仍由人决定')
    expect(md).not.toContain('human-only 边')
  })

  it('有效名单除 review_goal 外保持无写面工具', () => {
    const writeFace = new Set([
      'write',
      'edit',
      'todo_write',
      'submit_task',
      'update_task',
      'transition_task',
      'add_tasks',
      'dispatch_task',
      'record_bug',
      'resolve_bug',
    ])
    const hits = effectiveTools.filter((n) => writeFace.has(n))
    expect(hits, `写面工具混入：${hits.join(', ')}`).toEqual([])
  })
})

describe('spec-reviewer 档案判定与输出格式明文 pin', () => {
  it('明文：逐条按原始证据与代码自行核验，不以 worker 结算自述为据', () => {
    expect(md).toContain('不以 worker 结算自述为据')
  })

  it('明文：判未达成必给复现或指认方式', () => {
    expect(md).toContain('判未达成必给复现或指认方式')
  })

  it('含结论清单输出格式：任务号、判据、met、证据锚点、吸收的结算项原文', () => {
    for (const token of [
      '任务号',
      '判据',
      'met',
      '证据锚点',
      '吸收的结算项原文',
    ]) {
      expect(md).toContain(token)
    }
  })

  it('明文：spec AC 经 query_spec 现查，与主会话简报清单不一致以 spec 域现值为准', () => {
    expect(md).toContain('query_spec')
    expect(md).toContain('spec 域现值为准')
  })

  it('明文：动态任务偏离核对以规格正本和 AC 为基准逐个判定', () => {
    expect(md).toContain('以规格正本和 AC（经 query_spec 现查）为基准逐个判定')
  })

  it('明文：每条偏离判定附代码位置或提交证据', () => {
    expect(md).toContain('每条判定附代码位置或提交证据')
  })

  it('明文：判偏离即把所属 Goal 经 review_goal 判 failed', () => {
    expect(md).toContain('判偏离即把所属 Goal 经 review_goal 判 failed')
  })

  it('明文：所属 Goal 沿源任务链取源任务所属的 Goal，溯不到源时在结论里指定', () => {
    expect(md).toContain(
      '所属 Goal 沿源任务链取源任务所属的 Goal；溯不到源时在结论里指定',
    )
  })

  it('明文：形制标记只作标记，不作职责判读', () => {
    expect(md).toContain('形制标记只作标记')
    expect(md).toContain(
      '任务号的 fix-<n> / disc-<n> 形制只作标记，不作职责判读——偏离判定一律以任务说明与证据为据',
    )
  })
})
