// 流程规则明文 pin（收口复盘沉淀的检查清单）：fix-bug 技能的「触发条件生产可达 / 夹具生产可达」；
// design-reviewer 的「验收判据所依赖的宿主行为前提核销」；architect 的「跨 Spec 规则冲突核对」
// 及其查 Spec 的工具。规则落在技能与档案里才会在动手的时点被想起，本文件钉住这些明文不被误删。
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { EXPERT_BUILTIN_QUERY_TOOLS } from '@dsh-forge/lib-api/expert-squad'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const read = (...rel: string[]) =>
  readFileSync(join(ROOT, 'plugins', 'spec', ...rel), 'utf8')

describe('fix-bug SKILL.md 流程规则 pin', () => {
  const doc = read('skills', 'fix-bug', 'SKILL.md')

  it('Step 1：触发条件生产可达是承重假设之一（查写径或生产数据，不以夹具为准）', () => {
    expect(doc).toContain('触发条件生产可达')
    expect(doc).toContain('在生产的写径下真实存在')
    expect(doc).toContain('不以测试夹具为准')
  })

  it('Step 3：夹具不得手工种入生产写不出来的状态', () => {
    expect(doc).toContain('夹具生产可达')
    expect(doc).toContain('不得手工种入生产从不写入的行或字段')
  })
})

describe('design-reviewer 档案规则 pin', () => {
  const doc = read('experts', 'design-reviewer.md')

  it('机制正确性含验收判据与守卫条款所依赖的宿主行为前提核销', () => {
    expect(doc).toContain('验收判据与守卫条款所依赖的宿主行为前提')
    expect(doc).toContain('在生产里是否可构造')
  })
})

describe('architect 档案规则 pin', () => {
  const doc = read('experts', 'architect.md')

  it('跨 Spec 规则冲突核对在职责内，且生效工具清单含查 Spec 的两件工具', () => {
    expect(doc).toContain('跨 Spec 规则冲突核对')
    expect(doc).toContain('只提冲突，不代裁决')
    // 生效工具清单 = 档案 tools 行 ∪ lib 内置查询集（9574b330：查询类工具登记时并回生效
    // 名单，档案不再逐份手写）——常量从 lib-api 导入，不在本测试字面重列。
    const toolsLine = doc.match(/^tools:\s*\[(.*)\]$/m)?.[1] ?? ''
    const profileTools = toolsLine
      .split(',')
      .map((name) => name.trim().replaceAll("'", '').replaceAll('"', ''))
      .filter(Boolean)
    const effectiveTools = new Set<string>([
      ...profileTools,
      ...EXPERT_BUILTIN_QUERY_TOOLS,
    ])
    expect(
      effectiveTools.has('list_specs'),
      `architect 生效工具清单缺 list_specs（档案行：${toolsLine}）`,
    ).toBe(true)
    expect(
      effectiveTools.has('query_spec'),
      `architect 生效工具清单缺 query_spec（档案行：${toolsLine}）`,
    ).toBe(true)
  })
})
