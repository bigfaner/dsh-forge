// 单测 —— plugins/spec/host/collab/sections.ts（forge:spec 协作总纲段渲染，prompt-sections 第六节）。
// 断言一律落在渲染函数返回值上；空串判据（非协作态为空串）天然可红。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { detectResidualPlaceholder } from '@dsh-forge/lib-api/tools/prompt-placeholder'
import {
  SPEC_SECTION_NAME,
  SPEC_STATE_SECTION_NAME,
  makeSpecCollabSection,
  renderSpecCollabSection,
} from '../../host/collab/sections.js'
import type { ForgeSpecState } from '../../host/collab/projection.js'
import { PendingSpecIntents } from '../../host/collab/pending.js'
import type { SpecStatus } from '../../host/domain/status-machines.js'
import { specTiersDescription } from '../../host/domain/specs/service.js'
import { sessionOf, sectionTextOf } from '../support/index.js'

const INACTIVE: ForgeSpecState = { active: false, slug: null }
const ACTIVE_NO_ANCHOR: ForgeSpecState = { active: true, slug: null }
const ACTIVE_ANCHOR: ForgeSpecState = { active: true, slug: 'spec-review' }

/** 六阶段：无锚 + 五个 spec 状态。 */
const SIX_STAGES: ReadonlyArray<
  readonly [ForgeSpecState, SpecStatus | undefined, string]
> = [
  [ACTIVE_NO_ANCHOR, undefined, '无锚'],
  [ACTIVE_ANCHOR, 'draft', 'draft'],
  [ACTIVE_ANCHOR, 'awaiting_approval', 'awaiting_approval'],
  [ACTIVE_ANCHOR, 'approved', 'approved'],
  [ACTIVE_ANCHOR, 'in_progress', 'in_progress'],
  [ACTIVE_ANCHOR, 'completed', 'completed'],
]

/** 去掉段首行后的正文。 */
const bodyOf = (text: string): string => text.slice(text.indexOf('\n') + 1)

/** LF 归一读文件（md-inline 构建期内联同构口径），相对插件根。 */
const HERE = join(import.meta.dirname, '..', '..')
const readLf = (rel: string): string =>
  readFileSync(join(HERE, rel), 'utf8').replace(/\r\n?/g, '\n')

describe('renderSpecCollabSection（纯渲染：生效状态 → 协作总纲段文本）', () => {
  it('非协作态 → 空串（锚有无均空）', () => {
    expect(renderSpecCollabSection(INACTIVE)).toBe('')
  })

  it('段首行：无锚为「【Spec 状态】当前无锚」', () => {
    const [head] = renderSpecCollabSection(ACTIVE_NO_ANCHOR).split('\n')
    expect(head).toBe('【Spec 状态】当前无锚')
  })

  it('段首行：有锚为「【Spec 状态】当前锚 <slug>」，不随 spec 状态变化', () => {
    for (const [state, , label] of SIX_STAGES.slice(1)) {
      const [head] = renderSpecCollabSection(state).split('\n')
      expect(head, label).toBe('【Spec 状态】当前锚 spec-review')
    }
  })

  it('六阶段渲染除段首行外逐字相等（总纲是不含阶段参数的常量文本）', () => {
    const bodies = SIX_STAGES.map(
      ([state, , label]) =>
        [bodyOf(renderSpecCollabSection(state)), label] as const,
    )
    const [first, ...rest] = bodies
    expect(first?.[0]).not.toBe('')
    for (const [body, label] of rest) {
      expect(body, label).toBe(first?.[0])
    }
  })

  it('段首行不含 spec 状态（状态信息不进总纲段）', () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR)
    expect(text).not.toContain('awaiting_approval')
    expect(text).not.toContain('已失效')
  })

  /**
   * 协作总纲四条——期望文件 fixtures/prompts/spec-collab.expect.md（与 prompts/spec-collab.md
   * 同文，占位符 <交付档位说明> 保留；比对前以 domain 单源派生值替换）。
   */
  const EXPECT_BODY = readLf(
    'tests/fixtures/prompts/spec-collab.expect.md',
  ).trimEnd()
  const expectedBody = (): string =>
    EXPECT_BODY.replace('<交付档位说明>', specTiersDescription())

  it('协作总纲正文逐字等于期望文件（占位符 <交付档位说明> 经 domain 单源替换）', () => {
    expect(bodyOf(renderSpecCollabSection(ACTIVE_ANCHOR))).toBe(expectedBody())
  })

  it('md 正本与期望文件同文（构建期内联产物 === md）', async () => {
    const { SPEC_COLLAB_MD } = await import('../../host/prompt/prompts.js')
    expect(SPEC_COLLAB_MD.trim()).toBe(EXPECT_BODY)
  })

  it('「事实自己查，决策才问人」一条不再出现（已抽到 forge:tenets）', () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR)
    expect(text).not.toContain('事实自己查')
    expect(text).not.toContain('决策才问人')
  })

  it('交付档位含义由 lib 单源派生（六档含义行整体注入，不手抄）', () => {
    const body = bodyOf(renderSpecCollabSection(ACTIVE_ANCHOR))
    expect(body).toContain(specTiersDescription())
    for (const tier of [
      'ui',
      'public-api',
      'internal-api',
      'function',
      'chore',
      'docs',
    ]) {
      expect(body).toContain(`  - ${tier}：交付物是`)
    }
    expect(body).toContain('原型走查')
    expect(body).not.toContain('pure-logic')
    expect(body).not.toContain('api（契约文档')
  })

  it('总纲渲染结果零未登记尖括号（detectResidualPlaceholder 扫描——残留即失败）', () => {
    const body = bodyOf(renderSpecCollabSection(ACTIVE_ANCHOR))
    expect(detectResidualPlaceholder(body)).toBeUndefined()
  })

  /** grilling 技能内部步骤词汇——总纲只留一句原则指向技能，不复述步骤。 */
  const FORBIDDEN_TOKENS = [
    '建设计树',
    '分轮访谈',
    '终局确认',
    '一致性检查',
  ] as const

  it('总纲不含 grilling 步骤词汇（方法归技能，避免两份漂移）', () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR)
    for (const token of FORBIDDEN_TOKENS) {
      expect(text, `总纲命中禁词「${token}」`).not.toContain(token)
    }
  })

  it('评审/设计征询条目已退役（roadmap-prompt-and-review-hint 4.1）', () => {
    const text = renderSpecCollabSection(ACTIVE_ANCHOR)
    expect(text).not.toContain('ask_user_question')
    expect(text).not.toContain('是否派专家评审与是否做设计')
  })
})

describe('段名（prompt-sections 第一节：forge:spec 与 forge:spec-state）', () => {
  it('协作总纲段名 = forge:spec；旧段名不再使用', () => {
    expect(SPEC_SECTION_NAME).toBe('forge:spec')
    expect(SPEC_STATE_SECTION_NAME).toBe('forge:spec-state')
    expect([SPEC_SECTION_NAME, SPEC_STATE_SECTION_NAME]).not.toContain(
      'forge:spec-collab',
    )
    expect([SPEC_SECTION_NAME, SPEC_STATE_SECTION_NAME]).not.toContain(
      'forge:spec-stage',
    )
  })
})

describe('makeSpecCollabSection（text(context) 求值体——经 effectiveState 叠加读）', () => {
  function buildSection(overrides?: {
    logged?: ForgeSpecState
    pending?: ForgeSpecState
  }) {
    const pending = new PendingSpecIntents()
    const session = sessionOf()
    if (overrides?.pending !== undefined)
      pending.set(session, overrides.pending)
    const section = makeSpecCollabSection({
      pending,
      stateOf: () => overrides?.logged ?? INACTIVE,
      querySpec: () => 'draft',
      queryAnchor: () => undefined,
    })
    const text = sectionTextOf(section, { agent: { id: 's1', session } })
    return { text, section }
  }

  it('段名 = forge:spec，text 为函数形态', () => {
    const { section } = buildSection()
    expect(section.name).toBe('forge:spec')
    expect(typeof section.text).toBe('function')
  })

  it('日志折叠态非协作 → 空串', () => {
    expect(buildSection({ logged: INACTIVE }).text).toBe('')
  })

  it('挂起中的进入使段即刻非空（挂起意图优先于日志折叠态）', () => {
    expect(
      buildSection({ logged: INACTIVE, pending: ACTIVE_ANCHOR }).text,
    ).not.toBe('')
  })

  it('挂起中的退出使段即刻为空（日志仍协作也空）', () => {
    expect(
      buildSection({ logged: ACTIVE_ANCHOR, pending: INACTIVE }).text,
    ).toBe('')
  })

  it('求值体：有锚时段首行带锚 slug', () => {
    const [head] = buildSection({ logged: ACTIVE_ANCHOR }).text.split('\n')
    expect(head).toBe('【Spec 状态】当前锚 spec-review')
  })
})
