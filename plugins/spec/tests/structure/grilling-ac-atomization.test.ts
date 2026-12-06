// grilling AC 原子化结构 pin（ac-projection-alignment-and-review t16，spec §2.6 机检门）：
// Step 4 只写怎么写——章节与成文门槛指向 Spec 状态段成文规则（契约单源在 draft 阶段规则）；
// 写法段三处在位——原子化写法、「能否只达成一半」一致性自检项、
// 复合判据与拆分后原子判据对照示例。skill 注册面在位由 tool-token-snapshot.test.ts 承担。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const skillPath = join(
  import.meta.dirname,
  '..',
  '..',
  'skills',
  'grilling',
  'SKILL.md',
)
const src = readFileSync(skillPath, 'utf8')

function step4Section(text: string): string {
  const start = text.indexOf('### Step 4')
  expect(start, 'SKILL.md Step 4 在位').toBeGreaterThanOrEqual(0)
  const next = text.indexOf('\n### Step ', start + 1)
  return text.slice(start, next === -1 ? text.length : next)
}

describe('grilling AC 原子化结构 pin（spec §2.6）', () => {
  const step4 = step4Section(src)

  it('章节与成文门槛指向 Spec 状态段成文规则（技能不复述契约，tiers 含义归总纲）', () => {
    expect(step4).toContain(
      '章节与成文门槛（缺一不成文的清单）见 Spec 状态段成文规则，此处只写怎么写',
    )
    expect(src).not.toContain('ui = 原型走查')
  })

  it('交付档位定档口径为六值词表，四值旧表述零残留（delivery-tiers-unification）', () => {
    expect(src).toContain(
      '对照 Spec 状态段总纲的六个交付档位（ui / public-api / internal-api / function / chore / docs）定档',
    )
    expect(src).not.toContain('tiers 四值')
    expect(src).not.toContain('ui | api | pure-logic | docs')
    for (const tier of ['public-api', 'internal-api', 'function', 'chore']) {
      expect(src).toContain(tier)
    }
  })

  it('成文规则写明判据建议写明验证方式（即判据所属档位）', () => {
    expect(step4).toContain('每条判据建议写明验证方式')
    expect(step4).toContain('拆解逐任务定档时取自判据写明的验证方式')
  })

  it('写法要点在位：用户旅程以已确认的用例图（mermaid）开头', () => {
    expect(step4).toContain('以已与用户逐项确认的用例图（mermaid）开头')
    expect(step4).toContain('file 粒度触点清单 + 复用核销结论')
  })

  it('原子化写法在位：一条判据只承诺一件事、可独立判定、能指认证据，不用连接词并句', () => {
    expect(step4).toContain('AC 判据逐条原子化')
    expect(step4).toContain('只承诺一件事')
    expect(step4).toContain('可独立判定达成与否')
    expect(step4).toContain('能指认证据')
    expect(step4).toContain('不用连接词')
    expect(step4).toContain('一格一 AC')
  })

  it('用户旅程章节以已确认的用例图（mermaid）开头', () => {
    expect(step4).toContain('以已与用户逐项确认的用例图（mermaid）开头')
  })

  it('一致性检查含「能否只达成一半」自检项，且挂在 Step 4 一致性检查段内', () => {
    const consistency = step4.slice(
      step4.indexOf('一致性检查'),
      step4.indexOf('对照示例'),
    )
    expect(consistency).toContain('这条判据能否只达成一半')
    expect(consistency).toContain('拆')
  })

  it('对照示例在位：复合判据（✗）与拆分后原子判据（✓）成对呈现', () => {
    expect(step4).toContain('对照示例')
    expect(step4).toContain('✗ 复合')
    expect(step4).toContain('✓ 拆分后')
  })
})
