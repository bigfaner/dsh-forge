// 阶段问题模板与取值映射契约（roadmap-prompt-and-review-hint §二/§三 + spec-stage-handoff 方案一）。
// 三段组合：题干常量 typeof string；执行后 ask 调用入参的题干 = fillSpecTitle(常量, 夹具
// 标题)；夹具 specTitleOf 替身返回固定标题，题干含该标题。取值映射逐选项表驱动核对。
// 题型与选项：送审单选三选项 → 选第二项追加多选（multiSelect: true）恰含四个固定方面；
// 批准单选三选项，文案恒定、不随 tier 变化。
// 应答归属表（官方弹框提交形状的依据）：单选只要有文字，selected 被清空只回 custom——算未作答；
// 多选文字与勾选并存——只打字照常流转（原话进 note，不落方面枚举），勾选加打字勾选进
// extra、原话进 note，都没有算未作答。
// 替身（fake ask face + 固定标题查询缝）仅在测试侧组合根注入。
import { describe, expect, it } from 'vitest'
import {
  DESIGN_PROCEED_OPTIONS,
  DESIGN_PROCEED_QUESTION_ID,
  DESIGN_PROCEED_QUESTION_TEMPLATE,
  REVIEW_DIMENSIONS,
  REVIEW_DIMENSIONS_QUESTION,
  REVIEW_DIMENSIONS_QUESTION_ID,
  REVIEW_DISPATCH_OPTIONS,
  REVIEW_DISPATCH_QUESTION_ID,
  REVIEW_DISPATCH_QUESTION_TEMPLATE,
  SPEC_TITLE_PLACEHOLDER,
  askDesignStageQuestion,
  askReviewStageQuestions,
  designNextFromChoice,
  fillSpecTitle,
  isStageUnanswered,
  reviewDimensionValue,
  reviewNextFromChoice,
  reviewNextFromDimensionLabels,
  stageHintOf,
  STAGE_ACTIONS,
  type StageNext,
} from '../../host/collab/stage-questions.js'
import type { SpecAskFace, SpecAskQuestion } from '../../host/faces.js'

const FIXTURE_TITLE = '登录失效修复'
const FIXTURE_SLUG = 'login-expiry-fix'

/** 题面事实（逐字文案——验收条件的字面锚，不从实现常量取）。 */
const REVIEW_DISPATCH_LABELS = [
  '派评审，评审方面按 spec 内容确定',
  '派评审，我来指定重点评审哪些方面',
  '不派评审，等我自己审阅',
] as const
const REVIEW_ASPECTS_QUESTION = '重点评审哪些方面'
const REVIEW_ASPECT_LABELS = [
  '架构与设计',
  '自洽性',
  '可测试性',
  '量级与拆批',
] as const
const DESIGN_PROCEED_LABELS = [
  '做设计，范围按 spec 内容确定',
  '做设计，只出设计文档（只写 design.md，不做线框图、原型和接口手册）',
  '不做设计',
] as const

/** 用户原话夹具（应答归属表各行的同一句，断言「原话原样」）。 */
const USER_TEXT = '重点看并发安全'

/** 夹具 spec 标题查询替身：返回固定标题（生产为程序内 spec 表现查）。 */
const specTitleOf = (slug: string): string | undefined =>
  slug === FIXTURE_SLUG ? FIXTURE_TITLE : undefined

/** 记录到的单次问询条目（题面事实：题干、题型、选项）。 */
interface AskedQuestion {
  id: string
  question: string
  multiSelect: boolean | undefined
  options: readonly { label: string }[]
}

/** fake ask face：记录每次 ask 的问询条目，按问询 id 回放预置应答（官方提交形状）。 */
function fakeAsk(
  byId: Record<string, { selected?: string[]; custom?: string }>,
): {
  ask: SpecAskFace
  requests: AskedQuestion[]
} {
  const requests: AskedQuestion[] = []
  const ask: SpecAskFace = {
    async ask(request) {
      const q = request.questions[0]!
      requests.push({
        id: q.id,
        question: q.question,
        multiSelect: q.multiSelect,
        options: q.options ?? [],
      })
      const canned = byId[q.id]
      return {
        answers: [
          {
            id: q.id,
            selected: canned?.selected ?? [],
            custom: canned?.custom,
          },
        ],
      }
    },
  }
  return { ask, requests }
}

const labelsOf = (question: AskedQuestion): readonly string[] =>
  question.options.map((o) => o.label)

describe('题干常量（结构 pin：字符串模板非函数，占位单点）', () => {
  it('三段题干常量 typeof 均为 string', () => {
    expect(typeof REVIEW_DISPATCH_QUESTION_TEMPLATE).toBe('string')
    expect(typeof REVIEW_DIMENSIONS_QUESTION).toBe('string')
    expect(typeof DESIGN_PROCEED_QUESTION_TEMPLATE).toBe('string')
  })

  it('题干含 <spec 标题> 占位（标题由程序填入，不写死）', () => {
    expect(REVIEW_DISPATCH_QUESTION_TEMPLATE).toContain(SPEC_TITLE_PLACEHOLDER)
    expect(DESIGN_PROCEED_QUESTION_TEMPLATE).toContain(SPEC_TITLE_PLACEHOLDER)
  })
})

describe('送审阶段问题（执行后 ask 入参题干 = fillSpecTitle(常量, 夹具标题)）', () => {
  const ctx = { slug: FIXTURE_SLUG }

  it('第一问题干含夹具标题且等于占位填入结果', async () => {
    const t = fakeAsk({
      [REVIEW_DISPATCH_QUESTION_ID]: {
        selected: [REVIEW_DISPATCH_OPTIONS.AUTO],
      },
    })
    await askReviewStageQuestions({ ask: t.ask, specTitleOf }, ctx)
    expect(t.requests).toHaveLength(1)
    expect(t.requests[0]!.question).toContain(FIXTURE_TITLE)
    expect(t.requests[0]!.question).toBe(
      fillSpecTitle(REVIEW_DISPATCH_QUESTION_TEMPLATE, FIXTURE_TITLE),
    )
  })

  it('第一问为单选，三个选项文案逐字固定', async () => {
    const t = fakeAsk({
      [REVIEW_DISPATCH_QUESTION_ID]: {
        selected: [REVIEW_DISPATCH_OPTIONS.DECLINE],
      },
    })
    await askReviewStageQuestions({ ask: t.ask, specTitleOf }, ctx)
    expect(t.requests).toHaveLength(1)
    expect(t.requests[0]!.multiSelect).not.toBe(true)
    expect(labelsOf(t.requests[0]!)).toEqual(REVIEW_DISPATCH_LABELS)
  })

  it('选第二项后追加一道多选题「重点评审哪些方面」，恰含四个固定方面', async () => {
    const t = fakeAsk({
      [REVIEW_DISPATCH_QUESTION_ID]: { selected: [REVIEW_DISPATCH_LABELS[1]] },
      [REVIEW_DIMENSIONS_QUESTION_ID]: { selected: ['架构与设计', '可测试性'] },
    })
    const outcome = await askReviewStageQuestions(
      { ask: t.ask, specTitleOf },
      ctx,
    )
    expect(t.requests).toHaveLength(2)
    expect(t.requests[1]!.id).toBe(REVIEW_DIMENSIONS_QUESTION_ID)
    expect(t.requests[1]!.question).toBe(REVIEW_ASPECTS_QUESTION)
    expect(t.requests[1]!.multiSelect).toBe(true)
    expect(labelsOf(t.requests[1]!)).toEqual(REVIEW_ASPECT_LABELS)
    expect(outcome).toEqual({
      action: 'dispatch-review-focused',
      hint: stageHintOf('dispatch-review-focused'),
      extra: {
        review: { dimensions: ['architecture-and-design', 'testability'] },
      },
    })
  })

  it('不选第二项时不追问多选题', async () => {
    for (const label of [
      REVIEW_DISPATCH_LABELS[0],
      REVIEW_DISPATCH_LABELS[2],
    ]) {
      const t = fakeAsk({
        [REVIEW_DISPATCH_QUESTION_ID]: { selected: [label] },
      })
      await askReviewStageQuestions({ ask: t.ask, specTitleOf }, ctx)
      expect(t.requests).toHaveLength(1)
    }
  })

  it('选项 → action 映射 auto / focused / no-review', () => {
    expect(reviewNextFromChoice(REVIEW_DISPATCH_OPTIONS.AUTO)).toEqual({
      action: 'dispatch-review-auto',
      hint: stageHintOf('dispatch-review-auto'),
    })
    expect(reviewNextFromChoice(REVIEW_DISPATCH_OPTIONS.SPECIFY)).toEqual({
      action: 'dispatch-review-focused',
      hint: stageHintOf('dispatch-review-focused'),
    })
    expect(reviewNextFromChoice(REVIEW_DISPATCH_OPTIONS.DECLINE)).toEqual({
      action: 'no-review',
      hint: stageHintOf('no-review'),
    })
  })

  it('题面只给三个可作答的单选项——不提供「其他（自由输入）」项（自由输入由官方弹框自带）', async () => {
    const t = fakeAsk({
      [REVIEW_DISPATCH_QUESTION_ID]: {
        selected: [REVIEW_DISPATCH_OPTIONS.AUTO],
      },
    })
    await askReviewStageQuestions({ ask: t.ask, specTitleOf }, ctx)
    expect(t.requests[0]!.options).toHaveLength(3)
    expect(labelsOf(t.requests[0]!)).toEqual(REVIEW_DISPATCH_LABELS)
  })

  it('specTitleOf 查不到标题时回退锚 slug', async () => {
    const t = fakeAsk({
      [REVIEW_DISPATCH_QUESTION_ID]: {
        selected: [REVIEW_DISPATCH_OPTIONS.DECLINE],
      },
    })
    await askReviewStageQuestions(
      { ask: t.ask, specTitleOf },
      { slug: 'ghost-slug' },
    )
    expect(t.requests[0]!.question).toContain('ghost-slug')
  })

  it('多选题映射：文案 → 枚举值（单点映射函数同径）', () => {
    const labels = REVIEW_DIMENSIONS.map((d) => d.label)
    expect(labels).toEqual(REVIEW_ASPECT_LABELS)
    expect(reviewNextFromDimensionLabels(labels)).toEqual({
      action: 'dispatch-review-focused',
      hint: stageHintOf('dispatch-review-focused'),
      extra: { review: { dimensions: REVIEW_DIMENSIONS.map((d) => d.value) } },
    })
    expect(reviewDimensionValue('自洽性')).toBe('self-consistency')
  })

  it('未知选项 / 未知方面 fail-loud 抛错', () => {
    expect(() => reviewNextFromChoice('自造选项')).toThrow(/自造选项/)
    expect(() => reviewDimensionValue('不存在的方面')).toThrow(
      /未知的评审方面文案/,
    )
    expect(() => reviewNextFromDimensionLabels([])).toThrow(/零命中/)
  })
})

describe('应答归属表：单选题', () => {
  const ctx = { slug: FIXTURE_SLUG, tierNeedsDesignStage: true }

  it('只有文字没有勾选（官方单选打字时 selected 被清空）：判未作答，原话随未作答结果带回，不产生 next', async () => {
    const t = fakeAsk({
      [REVIEW_DISPATCH_QUESTION_ID]: { selected: [], custom: USER_TEXT },
    })
    const outcome = await askReviewStageQuestions(
      { ask: t.ask, specTitleOf },
      ctx,
    )

    expect(isStageUnanswered(outcome)).toBe(true)
    expect(outcome).toEqual({
      unanswered: { id: REVIEW_DISPATCH_QUESTION_ID, text: USER_TEXT },
    })
    expect(t.requests).toHaveLength(1) // 未作答不追问第二题
  })

  it('既没勾选也没文字（跳过）：判未作答，无原话', async () => {
    const t = fakeAsk({ [REVIEW_DISPATCH_QUESTION_ID]: {} })
    const outcome = await askReviewStageQuestions(
      { ask: t.ask, specTitleOf },
      ctx,
    )

    expect(outcome).toEqual({ unanswered: { id: REVIEW_DISPATCH_QUESTION_ID } })
  })

  it('勾选加文字（官方单选不会产出）：fail-loud 抛错，不判未作答', async () => {
    const t = fakeAsk({
      [REVIEW_DISPATCH_QUESTION_ID]: {
        selected: [REVIEW_DISPATCH_OPTIONS.AUTO],
        custom: USER_TEXT,
      },
    })
    const cause = await askReviewStageQuestions(
      { ask: t.ask, specTitleOf },
      ctx,
    ).catch((e: Error) => e)

    expect(cause).toBeInstanceOf(Error)
    expect((cause as Error).message).toContain('勾选')
    expect(isStageUnanswered(cause)).toBe(false)
  })

  it('多命中仍是非法应答（fail-loud，与未作答区分）', async () => {
    const t = fakeAsk({
      [REVIEW_DISPATCH_QUESTION_ID]: {
        selected: [
          REVIEW_DISPATCH_OPTIONS.AUTO,
          REVIEW_DISPATCH_OPTIONS.DECLINE,
        ],
      },
    })
    const cause = await askReviewStageQuestions(
      { ask: t.ask, specTitleOf },
      ctx,
    ).catch((e: Error) => e)

    expect((cause as Error).message).toContain('应答非单选')
    expect(isStageUnanswered(cause)).toBe(false)
  })

  it('批准问只有文字：同样判未作答并带回原话', async () => {
    const typed = fakeAsk({
      [DESIGN_PROCEED_QUESTION_ID]: { selected: [], custom: USER_TEXT },
    })
    const outcome = await askDesignStageQuestion(
      { ask: typed.ask, specTitleOf },
      ctx,
    )

    expect(outcome).toEqual({
      unanswered: { id: DESIGN_PROCEED_QUESTION_ID, text: USER_TEXT },
    })
  })

  it('批准问被跳过：判未作答', async () => {
    const skipped = fakeAsk({ [DESIGN_PROCEED_QUESTION_ID]: {} })
    const outcome = await askDesignStageQuestion(
      { ask: skipped.ask, specTitleOf },
      ctx,
    )

    expect(outcome).toEqual({ unanswered: { id: DESIGN_PROCEED_QUESTION_ID } })
  })
})

describe('应答归属表：多选题（重点评审哪些方面）', () => {
  const ctx = { slug: FIXTURE_SLUG }
  const specify = {
    [REVIEW_DISPATCH_QUESTION_ID]: { selected: [REVIEW_DISPATCH_LABELS[1]] },
  }

  it('只打字没勾选：算文字提议照常流转——原话进 next 的 note，不落方面枚举', async () => {
    const t = fakeAsk({
      ...specify,
      [REVIEW_DIMENSIONS_QUESTION_ID]: { selected: [], custom: USER_TEXT },
    })
    const outcome = await askReviewStageQuestions(
      { ask: t.ask, specTitleOf },
      ctx,
    )

    expect(isStageUnanswered(outcome)).toBe(false)
    expect(outcome).toEqual({
      action: 'dispatch-review-focused',
      hint: stageHintOf('dispatch-review-focused'),
      note: USER_TEXT,
    })
    expect(Object.keys(outcome as object).sort()).toEqual([
      'action',
      'hint',
      'note',
    ]) // 无 extra 键
  })

  it('勾选加打字：勾选的方面进 next 的 extra，原话进 next 的 note', async () => {
    const t = fakeAsk({
      ...specify,
      [REVIEW_DIMENSIONS_QUESTION_ID]: {
        selected: ['架构与设计', '可测试性'],
        custom: USER_TEXT,
      },
    })
    const outcome = await askReviewStageQuestions(
      { ask: t.ask, specTitleOf },
      ctx,
    )

    const dimensions = ['architecture-and-design', 'testability']
    expect(outcome).toEqual({
      action: 'dispatch-review-focused',
      hint: stageHintOf('dispatch-review-focused'),
      extra: { review: { dimensions } },
      note: USER_TEXT,
    })
  })

  it('既没勾选也没文字（跳过）：判未作答', async () => {
    const t = fakeAsk(specify)
    const outcome = await askReviewStageQuestions(
      { ask: t.ask, specTitleOf },
      ctx,
    )

    expect(outcome).toEqual({
      unanswered: { id: REVIEW_DIMENSIONS_QUESTION_ID },
    })
  })

  it('勾选了未知方面文案：fail-loud 抛错，不流转成 next', async () => {
    const t = fakeAsk({
      ...specify,
      [REVIEW_DIMENSIONS_QUESTION_ID]: { selected: ['不存在的方面'] },
    })
    const cause = await askReviewStageQuestions(
      { ask: t.ask, specTitleOf },
      ctx,
    ).catch((e: Error) => e)

    expect((cause as Error).message).toContain('未知的评审方面文案')
    expect(isStageUnanswered(cause)).toBe(false)
  })
})

describe('批准阶段问题', () => {
  const ctx = { slug: FIXTURE_SLUG, tierNeedsDesignStage: true }

  it('题干含夹具标题且等于占位填入结果', async () => {
    const t = fakeAsk({
      [DESIGN_PROCEED_QUESTION_ID]: { selected: [DESIGN_PROCEED_OPTIONS.AUTO] },
    })
    await askDesignStageQuestion({ ask: t.ask, specTitleOf }, ctx)
    expect(t.requests).toHaveLength(1)
    expect(t.requests[0]!.question).toContain(FIXTURE_TITLE)
    expect(t.requests[0]!.question).toBe(
      fillSpecTitle(DESIGN_PROCEED_QUESTION_TEMPLATE, FIXTURE_TITLE),
    )
  })

  it('为单选，三个选项文案逐字固定', async () => {
    const t = fakeAsk({
      [DESIGN_PROCEED_QUESTION_ID]: {
        selected: [DESIGN_PROCEED_OPTIONS.DECLINE],
      },
    })
    await askDesignStageQuestion({ ask: t.ask, specTitleOf }, ctx)
    expect(t.requests[0]!.multiSelect).not.toBe(true)
    expect(labelsOf(t.requests[0]!)).toEqual(DESIGN_PROCEED_LABELS)
  })

  it('三个选项文案不随 spec 的 tier 变化（含/不含设计档两态同面）', async () => {
    const tiers = [true, false]
    for (const tierNeedsDesignStage of tiers) {
      const t = fakeAsk({
        [DESIGN_PROCEED_QUESTION_ID]: {
          selected: [DESIGN_PROCEED_OPTIONS.DECLINE],
        },
      })
      await askDesignStageQuestion(
        { ask: t.ask, specTitleOf },
        { ...ctx, tierNeedsDesignStage },
      )
      expect(labelsOf(t.requests[0]!)).toEqual(DESIGN_PROCEED_LABELS)
    }
  })

  it('选项 → action 映射 design-auto / design-doc-only / no-design', () => {
    expect(designNextFromChoice(DESIGN_PROCEED_OPTIONS.AUTO)).toEqual({
      action: 'design-auto',
      hint: stageHintOf('design-auto'),
    })
    expect(designNextFromChoice(DESIGN_PROCEED_OPTIONS.DOC_ONLY)).toEqual({
      action: 'design-doc-only',
      hint: stageHintOf('design-doc-only'),
    })
    expect(designNextFromChoice(DESIGN_PROCEED_OPTIONS.DECLINE)).toEqual({
      action: 'no-design',
      hint: '不做设计；等用户下一步指令，不自行开始拆解任务。',
    })
    expect(() => designNextFromChoice('自造选项')).toThrow(/自造选项/)
  })

  it('按题面文案作答可收束为 next（第二项 → doc-only）', async () => {
    const t = fakeAsk({
      [DESIGN_PROCEED_QUESTION_ID]: { selected: [DESIGN_PROCEED_LABELS[1]] },
    })
    expect(
      await askDesignStageQuestion({ ask: t.ask, specTitleOf }, ctx),
    ).toEqual({
      action: 'design-doc-only',
      hint: stageHintOf('design-doc-only'),
    })
  })
})

describe('next 指令对象（action 封闭枚举 + 固定 hint）', () => {
  const ALL_OPTIONS = [
    ...REVIEW_DISPATCH_LABELS,
    ...DESIGN_PROCEED_LABELS,
  ] as const

  it('action 取值限定为六个封闭枚举值', () => {
    expect([...STAGE_ACTIONS].sort()).toEqual(
      [
        'dispatch-review-auto',
        'dispatch-review-focused',
        'no-review',
        'design-auto',
        'design-doc-only',
        'no-design',
      ].sort(),
    )
  })

  it('题面每个选项恰映射到一个枚举内的 action', () => {
    const nexts: StageNext[] = [
      ...REVIEW_DISPATCH_LABELS.map((label) => reviewNextFromChoice(label)),
      ...DESIGN_PROCEED_LABELS.map((label) => designNextFromChoice(label)),
    ]
    expect(nexts).toHaveLength(ALL_OPTIONS.length)
    for (const next of nexts) {
      expect(STAGE_ACTIONS).toContain(next.action)
      expect(next.hint).toBe(stageHintOf(next.action))
    }
    // 六个选项两两不同 → 六个 action 全部被题面覆盖
    expect(new Set(nexts.map((n) => n.action)).size).toBe(6)
  })

  it('每个 action 一句固定中文 hint：六句互不相同，各自以句号收尾且不含另一句', () => {
    type StageActionAlias = Parameters<typeof stageHintOf>[0]
    const isStageAction = (value: string): value is StageActionAlias =>
      STAGE_ACTIONS.includes(value)
    const hints = STAGE_ACTIONS.filter(isStageAction).map((action) =>
      stageHintOf(action),
    )
    expect(new Set(hints).size).toBe(6)
    for (const hint of hints)
      expect(hint).toMatch(/^[\u4e00-\u9fff“”；，、 a-z]+[。]$/u)
  })

  it('不做设计的 hint 逐字固定', () => {
    expect(stageHintOf('no-design')).toBe(
      '不做设计；等用户下一步指令，不自行开始拆解任务。',
    )
  })

  it('hint 不拼接用户原话：多选只打字时 note 另放，hint 与无原话时逐字相同', async () => {
    const specify = {
      [REVIEW_DISPATCH_QUESTION_ID]: { selected: [REVIEW_DISPATCH_LABELS[1]] },
    }
    const typed = fakeAsk({
      ...specify,
      [REVIEW_DIMENSIONS_QUESTION_ID]: { selected: [], custom: USER_TEXT },
    })
    const outcome = await askReviewStageQuestions(
      { ask: typed.ask, specTitleOf },
      { slug: FIXTURE_SLUG },
    )

    expect(outcome).toEqual({
      action: 'dispatch-review-focused',
      hint: stageHintOf('dispatch-review-focused'),
      note: USER_TEXT,
    })
  })

  it('原 { review } / { design } 裁决数据形态退场：next 不含这两个键', () => {
    for (const next of [
      reviewNextFromChoice(REVIEW_DISPATCH_OPTIONS.DECLINE),
      designNextFromChoice(DESIGN_PROCEED_OPTIONS.AUTO),
    ]) {
      expect(Object.keys(next)).toEqual(['action', 'hint'])
    }
  })
})

// SpecAskQuestion 的 multiSelect 为可选布尔：缺省单选，置真即多选（官方 AskUserQuestionItem 同形）。
const multiSelectShape: SpecAskQuestion = {
  id: 'probe',
  question: 'q',
  options: [],
  multiSelect: true,
}
void multiSelectShape
