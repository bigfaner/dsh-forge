// 单测 —— plugins/spec/host/collab/sections.ts 负向断言（spec-review-and-design 3.7）：
// forge:spec-state 段在无锚（起步）与 awaiting_approval / approved 三态下都不含有
// 采访步骤——采访归 grilling 技能。断言一律落在渲染函数返回值与 text(context) 求值体上：
// grilling 采访步骤的特征措辞（Need Gate、分轮访谈等）零出现。
import { describe, expect, it } from 'vitest'
import {
  SPEC_SECTION_NAME,
  SPEC_STATE_SECTION_NAME,
  makeSpecStageSection,
  renderSpecCollabSection,
  renderSpecStageSection,
} from '../../host/collab/sections.js'
import { PendingSpecIntents } from '../../host/collab/pending.js'
import {
  initForgeSpecState,
  type ForgeSpecState,
} from '../../host/collab/projection.js'
import type { SpecStatus } from '../../host/domain/status-machines.js'
import type { SpecAnchorSnapshot } from '../../host/domain/specs/service.js'
import { registerSpecPromptSections } from '../../host/index.js'
import {
  sectionTextOf,
  sessionOf,
  type CapturedSection,
} from '../support/index.js'

const ACTIVE_NO_ANCHOR: ForgeSpecState = { active: true, slug: null }
const ACTIVE_ANCHOR: ForgeSpecState = { active: true, slug: 'spec-review' }

/** grilling 采访步骤特征措辞（skills/grilling/SKILL.md 流程词汇——阶段段禁现）。 */
const INTERVIEW_TOKENS = [
  'Need Gate',
  '分轮访谈',
  '建设计树',
  '终局确认',
  'Challenge Override',
  '推荐答案置首',
  '每轮只问',
] as const
// 「Q1」采访题号词已从禁词表移除——协作总纲判别流程图正本图节点 id 即 Q1/Q5/Q2/Q3，
// 字面「Q1」不再能区分采访措辞与图节点（fix-of delivery-tiers-unification/disc-2）。

/** 状态段头原料夹具（挂链 Spec）——有锚三态共用。 */
const anchorOf = (specStatus: SpecStatus): SpecAnchorSnapshot => ({
  specStatus,
  milestone: { title: '登录改造', seq: 2, roadmapTitle: '账号体系' },
  enteredAt: '2026-11-20T09:30:00.000Z',
})

/** 渲染三态表：无锚起步 + 有锚 awaiting_approval / approved（段头 + 规则）。 */
const RENDER_STATES: ReadonlyArray<
  readonly [ForgeSpecState, SpecAnchorSnapshot | undefined, string]
> = [
  [ACTIVE_NO_ANCHOR, undefined, '无锚起步'],
  [ACTIVE_ANCHOR, anchorOf('awaiting_approval'), 'awaiting_approval'],
  [ACTIVE_ANCHOR, anchorOf('approved'), 'approved'],
]

describe('forge:spec-state 段不含采访步骤（3.7 负向断言）', () => {
  it('纯渲染：三态返回值均非空且零采访措辞', () => {
    for (const [state, anchor, label] of RENDER_STATES) {
      const text = renderSpecStageSection(state, anchor)
      expect(text, label).not.toBe('')
      for (const token of INTERVIEW_TOKENS) {
        expect(text, `${label} 态命中采访措辞「${token}」`).not.toContain(token)
      }
    }
  })

  it('text(context) 求值体：非协作态零注入；协作态注入零采访措辞（经 effectiveState 叠加读）', () => {
    const pending = new PendingSpecIntents()
    const session = sessionOf()
    const section = makeSpecStageSection({
      pending,
      stateOf: () => initForgeSpecState(),
      querySpec: (slug) =>
        slug === 'spec-review' ? 'awaiting_approval' : undefined,
      queryAnchor: (slug) =>
        slug === 'spec-review' ? anchorOf('awaiting_approval') : undefined,
    })
    expect(typeof section.text).toBe('function')
    // 非协作态（投影初始态、零挂起）→ 空串
    expect(sectionTextOf(section, { agent: { id: 's1' } })).toBe('')
    // 挂起中的无锚进入 → 注入起步规则，仍零采访措辞
    pending.set(session, ACTIVE_NO_ANCHOR)
    const text = sectionTextOf(section, { agent: { id: 's1', session } })
    expect(text).toContain('当前未关联 spec')
    for (const token of INTERVIEW_TOKENS) {
      expect(text, `求值体命中采访措辞「${token}」`).not.toContain(token)
    }
  })

  it('forge:spec 段同理零采访措辞（同缝复核）', () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR)
    expect(text).not.toBe('')
    for (const token of INTERVIEW_TOKENS) {
      expect(text, `collab 段命中采访措辞「${token}」`).not.toContain(token)
    }
  })

  it('注册形态：collab + stage 两新段经 systemPrompt.section 注册（text 函数形态），disposer 全撤', () => {
    const sections: CapturedSection[] = []
    const face = {
      section(section: CapturedSection) {
        sections.push(section)
        return () => {
          const i = sections.indexOf(section)
          if (i >= 0) sections.splice(i, 1)
        }
      },
    }
    const dispose = registerSpecPromptSections(
      { systemPrompt: face },
      {},
      {
        pending: new PendingSpecIntents(),
        stateOf: () => initForgeSpecState(),
        querySpec: () => undefined,
        queryAnchor: () => undefined,
      },
    )
    const names = sections.map((s) => s.name)
    expect(names).toContain(SPEC_SECTION_NAME)
    expect(names).toContain(SPEC_STATE_SECTION_NAME)
    // 旧段名不再注册
    expect(names).not.toContain('forge:spec-collab')
    expect(names).not.toContain('forge:spec-stage')
    expect(sections.find((s) => s.name === SPEC_SECTION_NAME)?.order).toBe(580)
    expect(
      sections.find((s) => s.name === SPEC_STATE_SECTION_NAME)?.order,
    ).toBe(590)
    for (const name of [SPEC_SECTION_NAME, SPEC_STATE_SECTION_NAME]) {
      expect(typeof sections.find((s) => s.name === name)!.text).toBe(
        'function',
      )
    }
    dispose()
    expect(sections).toHaveLength(0)
  })
})
