// transition_spec 非协作路径零差异钉（roadmap-prompt-and-review-hint §二 五、范围）：
// 会话不处于协作状态且未声明 user_granted 时——不发起任何提问、流转成功、回执文本钉住
// 字面量「Spec <slug>：从「A」流转到「B」」、成功输出的键集合恰为 spec（零 next 键）。
// 另钉会话上下文缺席分支：拒绝，码为 ERR_SPEC_SESSION_ABSENT（照 exit_spec，单点复用）。
// 单元级：specs 服务与协作缝全部以进程内替身注入，替身仅在测试侧组合根装配。
import { describe, expect, it } from 'vitest'
import { needsDesignStage } from '@dsh-forge/lib-api/delivery-tiers'
import { createTransitionSpecTool } from '../../host/tools/transition-spec.js'
import type { SpecRow, SpecStatus } from '../../host/db/row-types.js'
import {
  initForgeSpecState,
  type ForgeSpecState,
} from '../../host/collab/projection.js'
import {
  PendingSpecIntents,
  type SpecIntentDeps,
} from '../../host/collab/pending.js'
import type { SpecAskFace, SpecAskQuestion } from '../../host/faces.js'
import type { SpecToolExecFace } from '../../host/tools/faces.js'
import {
  AskCancelledStub,
  REVIEW_AUTO_ANSWER,
  TRANSITION_AGREE_LABEL,
  makeTransitionSpecFixture,
} from './exit-spec.test.js'

const CWD = 'Z:\\probe\\project'

/** 目标行替身（draft 流转到 awaiting_approval 的两端各一行） */
function rowOf(status: SpecStatus): SpecRow {
  return {
    id: 'row-1',
    slug: 'probe',
    title: '探针',
    specStatus: status,
    tiers: [],
    projectKey: 'pk',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  }
}

/** specs 服务替身：getSpec 返回 draft 行，transitionSpec 落到目标状态并记录调用 */
function makeSpecsService(to: SpecStatus) {
  const calls: { slug: string; to: SpecStatus }[] = []
  return {
    calls,
    getSpec() {
      return { spec: rowOf('draft') }
    },
    transitionSpec(i: { slug: string; to: SpecStatus }) {
      calls.push({ slug: i.slug, to: i.to })
      return rowOf(to)
    },
  }
}

/** 提问通道替身：只记录提问次数——非协作路径断言「零提问」的靶 */
function makeAskFace() {
  const asked: unknown[] = []
  const face: SpecAskFace = {
    ask: async (request: unknown) => {
      asked.push(request)
      throw new Error('非协作路径不应发起提问')
    },
  }
  return { face, asked }
}

/** 协作缝替身：投影折叠态恒为非协作（pending 单槽空 + loggedOf 返回初始态） */
function inactiveCollabDeps(ask: SpecAskFace) {
  const pending: PendingSpecIntents = {
    get: () => undefined,
  } as unknown as PendingSpecIntents
  return {
    pending,
    loggedOf: () => initForgeSpecState(),
    askOf: () => ask,
  }
}

function makeExec(): SpecToolExecFace {
  return { agent: { session: { header: { cwd: CWD } } } }
}

describe('transition_spec 非协作路径零差异', () => {
  it('未处于协作状态且未声明 user_granted：不发起任何提问，流转成功', async () => {
    const ask = makeAskFace()
    const specs = makeSpecsService('awaiting_approval')
    const tool = createTransitionSpecTool({
      specs: specs as never,
      collab: inactiveCollabDeps(ask.face),
    })

    const result = (await tool.execute(
      { slug: 'probe', to: 'awaiting_approval' },
      makeExec(),
    )) as { spec: SpecRow }

    expect(ask.asked.length).toBe(0)
    expect(specs.calls).toEqual([{ slug: 'probe', to: 'awaiting_approval' }])
    expect(result.spec.specStatus).toBe('awaiting_approval')
  })

  it('回执文本钉住字面量「Spec <slug>：从「A」流转到「B」」，且不出现 next', async () => {
    const ask = makeAskFace()
    const tool = createTransitionSpecTool({
      specs: makeSpecsService('awaiting_approval') as never,
      collab: inactiveCollabDeps(ask.face),
    })

    const result = (await tool.execute(
      { slug: 'probe', to: 'awaiting_approval' },
      makeExec(),
    )) as { spec: SpecRow }
    const [block] = tool.output.render({}, result)

    expect(block?.text).toContain(
      'Spec probe：从「草稿（draft）」流转到「待评审（awaiting_approval）」',
    )
    expect(block?.text).not.toContain('next')
  })

  it('成功输出的键集合恰为 spec + from_status（零 next 键）', async () => {
    const ask = makeAskFace()
    const tool = createTransitionSpecTool({
      specs: makeSpecsService('approved') as never,
      collab: inactiveCollabDeps(ask.face),
    })

    const result = (await tool.execute(
      { slug: 'probe', to: 'approved' },
      makeExec(),
    )) as Record<string, unknown>

    expect(Object.keys(result).sort()).toEqual(['from_status', 'spec'])
    expect(result.from_status).toBe('draft') // 流转前状态取自 getSpec 快照行
  })

  it('会话上下文缺席：拒绝，码为 ERR_SPEC_SESSION_ABSENT', async () => {
    const ask = makeAskFace()
    const specs = makeSpecsService('awaiting_approval')
    const tool = createTransitionSpecTool({
      specs: specs as never,
      collab: inactiveCollabDeps(ask.face),
    })

    const cause = await tool
      .execute(
        { slug: 'probe', to: 'awaiting_approval' },
        {} as SpecToolExecFace,
      )
      .catch((e: unknown) => e)

    expect(cause).toBeInstanceOf(Error)
    expect((cause as Error).message).toContain('ERR_SPEC_SESSION_ABSENT')
    expect(ask.asked.length).toBe(0)
    expect(specs.calls).toEqual([]) // 拒绝前置——零流转副作用
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 阶段问题的发起条件（roadmap-prompt-and-review-hint §二）：先流转确认、后阶段问题，
// 两次先后独立；声明 user_granted 只跳过第一次。断言提问调用次数与内容——由题干常量
// （stage-questions 单点导出）区分是哪一次提问。
// ─────────────────────────────────────────────────────────────────────────────

import {
  DESIGN_PROCEED_QUESTION_ID,
  REVIEW_DISPATCH_QUESTION_ID,
  REVIEW_DIMENSIONS_QUESTION_ID,
  DESIGN_PROCEED_OPTIONS,
  REVIEW_DISPATCH_OPTIONS,
  fillSpecTitle,
  DESIGN_PROCEED_QUESTION_TEMPLATE,
  REVIEW_DISPATCH_QUESTION_TEMPLATE,
  stageHintOf,
} from '../../host/collab/stage-questions.js'
import type { TransitionSpecCollabDeps } from '../../host/tools/transition-spec.js'

/** 送审阶段问题自动应答（范围 auto——确认同意后第二次提问的回放项；文案为现行题面第一项） */
const REVIEW_AUTO_ANSWER = {
  answers: [
    {
      id: REVIEW_DISPATCH_QUESTION_ID,
      selected: [REVIEW_DISPATCH_OPTIONS.AUTO],
    },
  ],
}

/** 批准阶段问题自动应答（范围 auto——确认同意后第二次提问的回放项） */
const DESIGN_AUTO_ANSWER = {
  answers: [
    { id: DESIGN_PROCEED_QUESTION_ID, selected: [DESIGN_PROCEED_OPTIONS.AUTO] },
  ],
}

/** 用户原话夹具（应答归属表各行的同一句，断言「原话原样回传」）。 */
const USER_TEXT = '重点看并发安全'

/** 流转确认同意应答（协作态未声明 user_granted 时的第一次提问回放项）。 */
const CONFIRM_AGREED = {
  answers: [
    { id: 'forge-transition-spec-confirm', selected: [TRANSITION_AGREE_LABEL] },
  ],
}

describe('transition_spec 阶段问题的发起条件', () => {
  it('送审流转：流转确认同意后发起阶段问题（是否派专家评审），next 为指令对象（action=dispatch-review-auto）', async () => {
    const f = makeTransitionSpecFixture({
      from: 'draft',
      answers: [
        {
          answers: [
            {
              id: 'forge-transition-spec-confirm',
              selected: [TRANSITION_AGREE_LABEL],
            },
          ],
        },
        REVIEW_AUTO_ANSWER,
      ],
    })
    const result = (await f.run({
      slug: 'probe',
      to: 'awaiting_approval',
    })) as { next: unknown }

    expect(f.askCalls).toHaveLength(2) // 第一次流转确认 + 第二次阶段问题
    // 题干常量区分：第二次提问 = 送审阶段问题（是否派专家评审）
    expect(f.askCalls[1]?.questions[0]?.id).toBe(REVIEW_DISPATCH_QUESTION_ID)
    expect(f.askCalls[1]?.questions[0]?.question).toBe(
      fillSpecTitle(REVIEW_DISPATCH_QUESTION_TEMPLATE, 'probe'),
    )
    expect(result.next).toEqual({
      action: 'dispatch-review-auto',
      hint: stageHintOf('dispatch-review-auto'),
    })
    expect(f.specs.calls).toHaveLength(1)
  })

  it('批准流转：流转确认同意后发起阶段问题（是否做设计），next 为指令对象（action=design-auto）', async () => {
    const f = makeTransitionSpecFixture({
      from: 'awaiting_approval',
      answers: [
        {
          answers: [
            {
              id: 'forge-transition-spec-confirm',
              selected: [TRANSITION_AGREE_LABEL],
            },
          ],
        },
        DESIGN_AUTO_ANSWER,
      ],
    })
    const result = (await f.run({ slug: 'probe', to: 'approved' })) as {
      next: unknown
    }

    expect(f.askCalls).toHaveLength(2)
    // 题干常量区分：第二次提问 = 批准阶段问题（是否做设计）
    expect(f.askCalls[1]?.questions[0]?.id).toBe(DESIGN_PROCEED_QUESTION_ID)
    expect(f.askCalls[1]?.questions[0]?.question).toBe(
      fillSpecTitle(DESIGN_PROCEED_QUESTION_TEMPLATE, 'probe'),
    )
    expect(result.next).toEqual({
      action: 'design-auto',
      hint: stageHintOf('design-auto'),
    })
    expect(f.specs.calls).toEqual([{ slug: 'probe', to: 'approved' }])
  })

  it('声明 user_granted：跳过流转确认（零确认弹框），但目标状态带阶段问题时仍发起阶段问题', async () => {
    const f = makeTransitionSpecFixture({
      from: 'awaiting_approval',
      answers: [DESIGN_AUTO_ANSWER],
    })
    const result = (await f.run({
      slug: 'probe',
      to: 'approved',
      user_granted: true,
    })) as { next: unknown }

    expect(f.askCalls).toHaveLength(1) // 仅阶段问题，无流转确认
    expect(f.askCalls[0]?.questions[0]?.id).toBe(DESIGN_PROCEED_QUESTION_ID)
    expect(f.askCalls[0]?.questions[0]?.question).toBe(
      fillSpecTitle(DESIGN_PROCEED_QUESTION_TEMPLATE, 'probe'),
    )
    expect(result.next).toEqual({
      action: 'design-auto',
      hint: stageHintOf('design-auto'),
    })
    expect(f.specs.calls).toEqual([{ slug: 'probe', to: 'approved' }])
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 流转确认分支（roadmap-prompt-and-review-hint §二——并入 exit-spec.test.ts 的表驱动
// 确认夹具）：协作态且未声明 user_granted 时发起流转确认（文案写明起点→目标，断言落在
// ask 调用入参上）；拒绝 = ERR_SPEC_TRANSITION_DECLINED；取消 = concludeTurn 结束回合
// 交还用户、不流转（concludeTurn 缺席时经诊断缝 warn 留痕）。
// ─────────────────────────────────────────────────────────────────────────────

/** 确认分支表驱动行 */
interface ConfirmRow {
  name: string
  args: Record<string, unknown>
  /** ask 预置应答队列（缺省 = 确认同意 + 送审 auto） */
  answers?: readonly unknown[]
  askRejects?: unknown
  withConcludeTurn?: boolean
  expectAsk: number
  /** 期望拒绝的错误码（设置 = 该行断言 rejects.toThrow） */
  error?: string
  /** true = 期望 concludeTurn 收束回合（取消分支） */
  expectConclude?: boolean
  /** true = 期望流转落库（transitionSpec 被调用） */
  expectTransition?: boolean
  /** true = 期望诊断缝 warn 留痕（取消命中但 concludeTurn 缺席） */
  expectDiagWarn?: boolean
}

const CONFIRM_CASES: ConfirmRow[] = [
  {
    name: 'AC1 协作态 + 未声明 user_granted: 先流转确认再阶段问题，同意后流转且 next 携带裁决',
    args: { slug: 'probe', to: 'awaiting_approval' },
    answers: [
      {
        answers: [
          {
            id: 'forge-transition-spec-confirm',
            selected: [TRANSITION_AGREE_LABEL],
          },
        ],
      },
      REVIEW_AUTO_ANSWER,
    ],
    expectAsk: 2,
    expectTransition: true,
  },
  {
    name: 'AC1 声明 user_granted: true 跳过流转确认（零确认弹框），阶段问题照常发起',
    args: { slug: 'probe', to: 'awaiting_approval', user_granted: true },
    answers: [REVIEW_AUTO_ANSWER],
    expectAsk: 1,
    expectTransition: true,
  },
  {
    name: 'AC2 确认被拒绝（留在当前状态）: 拒绝且码为 ERR_SPEC_TRANSITION_DECLINED，零流转',
    args: { slug: 'probe', to: 'awaiting_approval' },
    answers: [
      {
        answers: [
          { id: 'forge-transition-spec-confirm', selected: ['留在当前状态'] },
        ],
      },
    ],
    expectAsk: 1,
    error: 'ERR_SPEC_TRANSITION_DECLINED',
    expectTransition: false,
  },
  {
    name: 'AC3 确认被取消: concludeTurn() 结束回合交还用户，不流转',
    args: { slug: 'probe', to: 'awaiting_approval' },
    askRejects: new AskCancelledStub(),
    expectAsk: 1,
    expectConclude: true,
    expectTransition: false,
  },
  {
    name: 'AC3 取消 + exec.concludeTurn 缺席: 判别仍命中、零流转，经诊断缝 warn 留痕',
    args: { slug: 'probe', to: 'awaiting_approval' },
    askRejects: new AskCancelledStub(),
    withConcludeTurn: false,
    expectAsk: 1,
    expectTransition: false,
    expectDiagWarn: true,
  },
]

describe('transition_spec 流转确认（表驱动）', () => {
  for (const row of CONFIRM_CASES) {
    it(row.name, async () => {
      const f = makeTransitionSpecFixture({
        answers: row.answers,
        askRejects: row.askRejects,
        withConcludeTurn: row.withConcludeTurn,
      })
      if (row.error !== undefined) {
        await expect(f.run(row.args)).rejects.toThrow(row.error)
      } else {
        await expect(f.run(row.args)).resolves.toBeDefined()
      }
      expect(f.askCalls).toHaveLength(row.expectAsk)
      expect(f.specs.calls).toHaveLength(row.expectTransition === true ? 1 : 0)
      expect(f.concludeTurnCalls).toHaveLength(
        row.expectConclude === true ? 1 : 0,
      )
      expect(f.diagCalls).toHaveLength(row.expectDiagWarn === true ? 1 : 0)
      if (row.expectDiagWarn === true)
        expect(f.diagCalls[0]?.level).toBe('warn')
    })
  }

  describe('确认未决（跳过 / 只打字）按未决处理，不按拒绝', () => {
    const CONFIRM_ID = 'forge-transition-spec-confirm'
    /** 协作态不变 + spec 不流转 */
    const expectNotTransitioned = async (
      f: ReturnType<typeof makeTransitionSpecFixture>,
    ) => {
      const result = (await f.run({
        slug: 'probe',
        to: 'awaiting_approval',
      })) as StageOutcome
      expect(f.askCalls).toHaveLength(1)
      expect(f.specs.calls).toEqual([])
      expect(result.spec.specStatus).toBe('draft')
      expect(result.next).toBeNull()
      return result
    }

    it('AC1 确认被跳过: spec 不流转，不报 ERR_SPEC_TRANSITION_DECLINED，收束回合', async () => {
      const f = makeTransitionSpecFixture({
        from: 'draft',
        answers: [{ answers: [{ id: CONFIRM_ID, selected: [] }] }],
      })
      const result = await expectNotTransitioned(f)
      expect(result.notice).toContain('未流转')
      expect(f.concludeTurnCalls).toHaveLength(1)
    })

    it('AC2/AC3 确认只有文字: spec 不流转（不发阶段问题），用户原话回传在 notice 中，不收束回合', async () => {
      const f = makeTransitionSpecFixture({
        from: 'draft',
        answers: [
          { answers: [{ id: CONFIRM_ID, selected: [], custom: USER_TEXT }] },
        ],
      })
      const result = await expectNotTransitioned(f)
      expect(result.notice).toContain(USER_TEXT)
      expect(f.concludeTurnCalls).toHaveLength(0)
    })
  })

  it('AC1 确认问询载荷：文案写明起点状态与目标状态（断言落在 ask 调用入参上）', async () => {
    const f = makeTransitionSpecFixture({
      from: 'draft',
      answers: [
        {
          answers: [
            {
              id: 'forge-transition-spec-confirm',
              selected: [TRANSITION_AGREE_LABEL],
            },
          ],
        },
        REVIEW_AUTO_ANSWER,
      ],
    })
    await f.run({ slug: 'probe', to: 'awaiting_approval' })
    expect(f.askCalls).toHaveLength(2)
    const confirm = f.askCalls[0]
    // 断言落在 ask 调用入参上：问询正文写明「从 <起点> 流转到 <目标>」
    expect(confirm.questions[0]?.question).toContain(
      '从 draft 流转到 awaiting_approval',
    )
    expect(confirm.questions[0]?.options.map((o) => o.label)).toContain(
      TRANSITION_AGREE_LABEL,
    )
    // 提问通道经 exec.agent 携带（活根定向——官方 ask 契约）
    expect(confirm.agent).toBeDefined()
  })

  it('AC3 取消路径回读不变行：输出为流转前快照（next: null）且零流转副作用', async () => {
    const f = makeTransitionSpecFixture({ askRejects: new AskCancelledStub() })
    const result = (await f.run({
      slug: 'probe',
      to: 'awaiting_approval',
    })) as { spec: SpecRow; next: unknown }
    expect(result.next).toBeNull()
    expect(result.spec.specStatus).toBe('draft') // 流转前快照，未落目标状态
    expect(f.specs.calls).toEqual([])
    expect(f.concludeTurnCalls).toHaveLength(1)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 阶段问题作答 → next 的映射（roadmap-prompt-and-review-hint §二 题表——3.2）：
// 经 2.5 常量模块取值（stage-questions 单点映射），在 transition_spec 工具面上表驱动钉住
// 送审四行 → next.review 与批准四行 → next.design；另钉 tier 文案变体——spec 的 tierNeedsDesignStage
// 为假（tiers 不含 ui / public-api / internal-api 任一）时，批准推荐项文案为「做设计，只出设计正文」。
// ─────────────────────────────────────────────────────────────────────────────

/** 送审表驱动行：第一问 selected（+ 可选的维度第二问回放 / 自由输入 custom）→ 期望 next.review */
const REVIEW_MAPPING_ROWS: readonly {
  name: string
  selected: readonly string[]
  followUp?: { selected: readonly string[] }
  custom?: string
  expected: {
    action: 'dispatch-review-auto' | 'dispatch-review-focused' | 'no-review'
    extra?: { review: { dimensions: readonly string[] } }
  }
}[] = [
  {
    name: '推荐：dispatch-review-auto',
    selected: [REVIEW_DISPATCH_OPTIONS.AUTO],
    expected: { action: 'dispatch-review-auto' },
  },
  {
    name: '指定维度：追问多选，dimensions 落所勾选项的取值数组',
    selected: [REVIEW_DISPATCH_OPTIONS.SPECIFY],
    followUp: { selected: ['架构与设计', '可测试性'] },
    expected: {
      action: 'dispatch-review-focused',
      extra: {
        review: { dimensions: ['architecture-and-design', 'testability'] },
      },
    },
  },
  {
    name: '不派：no-review',
    selected: [REVIEW_DISPATCH_OPTIONS.DECLINE],
    expected: { action: 'no-review' },
  },
]

/** 阶段问询结果读取面：流转前快照行 + next + notice。 */
interface StageOutcome {
  spec: SpecRow
  next: unknown
  notice?: string
}

describe('transition_spec 阶段问询未作答（bug 14031719 + spec-stage-handoff 应答归属表）', () => {
  const UNANSWERED = {
    answers: [{ id: REVIEW_DISPATCH_QUESTION_ID, selected: [] }],
  } // 官方「跳过」应答形状
  const TEXT_ONLY = {
    answers: [
      { id: REVIEW_DISPATCH_QUESTION_ID, selected: [], custom: USER_TEXT },
    ],
  } // 官方单选打字应答形状

  it('draft→awaiting_approval（user_granted）阶段问询被跳过：不流转，next=null，收束回合，notice 指明去弹框单选', async () => {
    const f = makeTransitionSpecFixture({
      from: 'draft',
      answers: [UNANSWERED],
    })
    const result = (await f.run({
      slug: 'probe',
      to: 'awaiting_approval',
      user_granted: true,
    })) as StageOutcome
    expect(result.next).toBeNull()
    expect(result.spec.specStatus).toBe('draft')
    expect(result.notice).toContain('单选')
    expect(f.specs.calls).toEqual([])
    expect(f.concludeTurnCalls).toHaveLength(1)
    const [block] = f.tool.output.render({}, result)
    expect(block?.text).toContain(
      'Spec probe 未流转：停在「草稿（draft）」，未到「待评审（awaiting_approval）」',
    )
    expect(block?.text).not.toContain('流转到')
  })

  it('awaiting_approval→approved 阶段问询被跳过：同样不流转不报错', async () => {
    const f = makeTransitionSpecFixture({
      from: 'awaiting_approval',
      answers: [
        CONFIRM_AGREED,
        { answers: [{ id: DESIGN_PROCEED_QUESTION_ID, selected: [] }] },
      ],
    })
    const result = (await f.run({
      slug: 'probe',
      to: 'approved',
    })) as StageOutcome
    expect(result.next).toBeNull()
    expect(f.specs.calls).toEqual([])
    expect(f.concludeTurnCalls).toHaveLength(1)
  })

  it('单选题只有文字（送审）：spec 不流转，不追问第二题', async () => {
    const f = makeTransitionSpecFixture({ from: 'draft', answers: [TEXT_ONLY] })
    const result = (await f.run({
      slug: 'probe',
      to: 'awaiting_approval',
      user_granted: true,
    })) as StageOutcome

    expect(f.specs.calls).toEqual([])
    expect(result.spec.specStatus).toBe('draft')
    expect(result.next).toBeNull()
    expect(f.askCalls).toHaveLength(1)
  })

  it('单选题只有文字（送审）：用户原话回传在工具返回的 notice 中，回执文本含原话', async () => {
    const f = makeTransitionSpecFixture({ from: 'draft', answers: [TEXT_ONLY] })
    const result = (await f.run({
      slug: 'probe',
      to: 'awaiting_approval',
      user_granted: true,
    })) as StageOutcome

    expect(result.notice).toContain(USER_TEXT)
    const [block] = f.tool.output.render({}, result)
    expect(block?.text).toContain('未流转')
    expect(block?.text).toContain(USER_TEXT)
  })

  it('单选题只有文字（批准）：spec 不流转，原话进 notice', async () => {
    const f = makeTransitionSpecFixture({
      from: 'awaiting_approval',
      answers: [
        CONFIRM_AGREED,
        {
          answers: [
            { id: DESIGN_PROCEED_QUESTION_ID, selected: [], custom: USER_TEXT },
          ],
        },
      ],
    })
    const result = (await f.run({
      slug: 'probe',
      to: 'approved',
    })) as StageOutcome

    expect(f.specs.calls).toEqual([])
    expect(result.next).toBeNull()
    expect(result.notice).toContain(USER_TEXT)
  })

  it('只打字的未作答不收束回合：原话须经工具返回交给模型，由模型回应用户', async () => {
    const f = makeTransitionSpecFixture({ from: 'draft', answers: [TEXT_ONLY] })
    await f.run({ slug: 'probe', to: 'awaiting_approval', user_granted: true })
    expect(f.concludeTurnCalls).toEqual([])
  })
})

/** 多选题（重点评审哪些方面）应答：第一问选「我来指定」+ 第二问按形状作答 */
function reviewWithDimensionsAnswer(dimensionsAnswer: {
  selected?: string[]
  custom?: string
}): readonly unknown[] {
  return [
    CONFIRM_AGREED,
    {
      answers: [
        {
          id: REVIEW_DISPATCH_QUESTION_ID,
          selected: [REVIEW_DISPATCH_OPTIONS.SPECIFY],
        },
      ],
    },
    { answers: [{ id: REVIEW_DIMENSIONS_QUESTION_ID, ...dimensionsAnswer }] },
  ]
}

describe('transition_spec 多选阶段问询的应答归属', () => {
  it('只打字没勾选：spec 照常流转', async () => {
    const f = makeTransitionSpecFixture({
      from: 'draft',
      answers: reviewWithDimensionsAnswer({ selected: [], custom: USER_TEXT }),
    })
    const result = (await f.run({
      slug: 'probe',
      to: 'awaiting_approval',
    })) as StageOutcome

    expect(f.specs.calls).toEqual([{ slug: 'probe', to: 'awaiting_approval' }])
    expect(result.spec.specStatus).toBe('awaiting_approval')
  })

  it('只打字没勾选：原话进 next 的 note，不落方面枚举，无 extra', async () => {
    const f = makeTransitionSpecFixture({
      from: 'draft',
      answers: reviewWithDimensionsAnswer({ selected: [], custom: USER_TEXT }),
    })
    const result = (await f.run({
      slug: 'probe',
      to: 'awaiting_approval',
    })) as StageOutcome

    expect(result.next).toEqual({
      action: 'dispatch-review-focused',
      hint: stageHintOf('dispatch-review-focused'),
      note: USER_TEXT,
    })
    expect(Object.keys(result.next as object).sort()).toEqual([
      'action',
      'hint',
      'note',
    ])
  })

  it('勾选加打字：勾选的方面进 next 的 extra，原话进 next 的 note', async () => {
    const f = makeTransitionSpecFixture({
      from: 'draft',
      answers: reviewWithDimensionsAnswer({
        selected: ['架构与设计', '可测试性'],
        custom: USER_TEXT,
      }),
    })
    const result = (await f.run({
      slug: 'probe',
      to: 'awaiting_approval',
    })) as StageOutcome

    const dimensions = ['architecture-and-design', 'testability']
    expect(result.next).toEqual({
      action: 'dispatch-review-focused',
      hint: stageHintOf('dispatch-review-focused'),
      extra: { review: { dimensions } },
      note: USER_TEXT,
    })
    expect(f.specs.calls).toEqual([{ slug: 'probe', to: 'awaiting_approval' }])
  })

  it('既没勾选也没文字：spec 不流转，收束回合', async () => {
    const f = makeTransitionSpecFixture({
      from: 'draft',
      answers: reviewWithDimensionsAnswer({ selected: [] }),
    })
    const result = (await f.run({
      slug: 'probe',
      to: 'awaiting_approval',
    })) as StageOutcome

    expect(f.specs.calls).toEqual([])
    expect(result.spec.specStatus).toBe('draft')
    expect(result.next).toBeNull()
    expect(f.concludeTurnCalls).toHaveLength(1)
  })
})

describe('transition_spec 送审作答 → next.action 映射（表驱动，三行）', () => {
  for (const row of REVIEW_MAPPING_ROWS) {
    it(row.name, async () => {
      const answers: unknown[] = [
        {
          answers: [
            {
              id: 'forge-transition-spec-confirm',
              selected: [TRANSITION_AGREE_LABEL],
            },
          ],
        },
        {
          answers: [
            {
              id: REVIEW_DISPATCH_QUESTION_ID,
              selected: row.selected,
              ...(row.custom !== undefined ? { custom: row.custom } : {}),
            },
          ],
        },
      ]
      if (row.followUp !== undefined) {
        answers.push({
          answers: [
            {
              id: REVIEW_DIMENSIONS_QUESTION_ID,
              selected: row.followUp.selected,
            },
          ],
        })
      }
      const f = makeTransitionSpecFixture({ from: 'draft', answers })
      const result = (await f.run({
        slug: 'probe',
        to: 'awaiting_approval',
      })) as { next: unknown }

      const next = result.next as { action: string; hint: string }
      expect(next).toMatchObject(row.expected)
      expect(next.hint).toBe(stageHintOf(next.action))
      expect(f.specs.calls).toEqual([
        { slug: 'probe', to: 'awaiting_approval' },
      ]) // 映射不阻流转
    })
  }
})

/** 批准表驱动行：问 selected（+ 可选自由输入 custom）→ 期望 next.design */
const DESIGN_MAPPING_ROWS: readonly {
  name: string
  selected: readonly string[]
  custom?: string
  expected: { action: 'design-auto' | 'design-doc-only' | 'no-design' }
}[] = [
  {
    name: '推荐：design-auto',
    selected: [DESIGN_PROCEED_OPTIONS.AUTO],
    expected: { action: 'design-auto' },
  },
  {
    name: '只做部分：design-doc-only',
    selected: [DESIGN_PROCEED_OPTIONS.DOC_ONLY],
    expected: { action: 'design-doc-only' },
  },
  {
    name: '不做设计：no-design，hint 逐字固定',
    selected: [DESIGN_PROCEED_OPTIONS.DECLINE],
    expected: { action: 'no-design' },
  },
]

describe('transition_spec 批准作答 → next.action 映射（表驱动，三行）', () => {
  for (const row of DESIGN_MAPPING_ROWS) {
    it(row.name, async () => {
      const f = makeTransitionSpecFixture({
        from: 'awaiting_approval',
        answers: [
          {
            answers: [
              {
                id: 'forge-transition-spec-confirm',
                selected: [TRANSITION_AGREE_LABEL],
              },
            ],
          },
          {
            answers: [
              {
                id: DESIGN_PROCEED_QUESTION_ID,
                selected: row.selected,
                ...(row.custom !== undefined ? { custom: row.custom } : {}),
              },
            ],
          },
        ],
      })
      const result = (await f.run({ slug: 'probe', to: 'approved' })) as {
        next: unknown
      }

      const next = result.next as { action: string; hint: string }
      expect(next).toMatchObject(row.expected)
      expect(next.hint).toBe(stageHintOf(next.action))
      if (row.expected.action === 'no-design')
        expect(next.hint).toBe(
          '不做设计；等用户下一步指令，不自行开始拆解任务。',
        )
      expect(f.specs.calls).toEqual([{ slug: 'probe', to: 'approved' }]) // 映射不阻流转
    })
  }
})

// ── tier 文案变体（3.2）：推荐项文案由 specInfoOf 的 tierNeedsDesignStage（lib needsDesignStage
// 语义：tiers 含 ui / public-api / internal-api 任一）决定，取值映射不变 ──

/**
 * tier 变体局部夹具：与共享夹具 makeTransitionSpecFixture 同构，但支持注入 specInfoOf
 * （共享夹具不含该缝，且不在本任务改动范围内——替身仅在测试侧组合根装配）。
 */
function makeTierStageFixture(
  opts: {
    specInfo?: { title: string; tierNeedsDesignStage: boolean }
    answers?: readonly unknown[]
  } = {},
) {
  const askCalls: { questions: readonly SpecAskQuestion[] }[] = []
  const answerQueue = [...(opts.answers ?? [])]
  const calls: { slug: string; to: SpecStatus }[] = []
  const collab: TransitionSpecCollabDeps = {
    pending: { get: () => undefined } as unknown as PendingSpecIntents,
    loggedOf: () => ({ active: true, slug: 'probe' }),
    askOf: () =>
      ({
        ask: async (request: { questions: readonly SpecAskQuestion[] }) => {
          askCalls.push({ questions: request.questions })
          const answer = answerQueue.shift()
          if (answer === undefined)
            throw new Error(
              `ask 桩无预置应答（第 ${String(askCalls.length)} 次提问）`,
            )
          return answer
        },
      }) satisfies SpecAskFace,
    ...(opts.specInfo !== undefined ? { specInfoOf: () => opts.specInfo } : {}),
  }
  const specs = {
    calls,
    getSpec() {
      return { spec: rowOf('awaiting_approval') }
    },
    transitionSpec(i: { slug: string; to: SpecStatus }) {
      calls.push({ slug: i.slug, to: i.to })
      return rowOf(i.to)
    },
  }
  const tool = createTransitionSpecTool({ specs: specs as never, collab })
  const exec = {
    agent: { session: { header: { cwd: CWD } } },
  } as unknown as SpecToolExecFace
  return {
    tool,
    askCalls,
    run: (args: unknown) => tool.execute(args, exec) as Promise<unknown>,
  }
}

function designStageAnswers(
  firstSelected: readonly string[],
  custom?: string,
): readonly unknown[] {
  return [
    {
      answers: [
        {
          id: 'forge-transition-spec-confirm',
          selected: [TRANSITION_AGREE_LABEL],
        },
      ],
    },
    {
      answers: [
        {
          id: DESIGN_PROCEED_QUESTION_ID,
          selected: firstSelected,
          ...(custom !== undefined ? { custom } : {}),
        },
      ],
    },
  ]
}

describe('transition_spec 批准阶段问题的 tier 无关性（文案恒定，取值映射不随 tier 变化）', () => {
  it('tierNeedsDesignStage 为真（含 ui / public-api / internal-api 任一）：推荐项文案为固定第一项，取值 proceed=true scope=auto', async () => {
    const f = makeTierStageFixture({
      specInfo: { title: '探针', tierNeedsDesignStage: true },
      answers: designStageAnswers([DESIGN_PROCEED_OPTIONS.AUTO]),
    })
    const result = (await f.run({ slug: 'probe', to: 'approved' })) as {
      next: unknown
    }

    expect(f.askCalls[1]?.questions[0]?.options.map((o) => o.label)).toEqual([
      DESIGN_PROCEED_OPTIONS.AUTO,
      DESIGN_PROCEED_OPTIONS.DOC_ONLY,
      DESIGN_PROCEED_OPTIONS.DECLINE,
    ])
    expect(result.next).toEqual({
      action: 'design-auto',
      hint: stageHintOf('design-auto'),
    })
  })

  it('tierNeedsDesignStage 为假：题面与取值同上', async () => {
    const f = makeTierStageFixture({
      specInfo: { title: '探针', tierNeedsDesignStage: false },
      answers: designStageAnswers([DESIGN_PROCEED_OPTIONS.AUTO]),
    })
    const result = (await f.run({ slug: 'probe', to: 'approved' })) as {
      next: unknown
    }

    expect(f.askCalls[1]?.questions[0]?.options.map((o) => o.label)).toEqual([
      DESIGN_PROCEED_OPTIONS.AUTO,
      DESIGN_PROCEED_OPTIONS.DOC_ONLY,
      DESIGN_PROCEED_OPTIONS.DECLINE,
    ])
    expect(result.next).toEqual({
      action: 'design-auto',
      hint: stageHintOf('design-auto'),
    })
  })

  it('specInfoOf 缺席：题面与取值同上，题干标题回退锚 slug', async () => {
    const f = makeTierStageFixture({
      answers: designStageAnswers([DESIGN_PROCEED_OPTIONS.AUTO]),
    })
    const result = (await f.run({ slug: 'probe', to: 'approved' })) as {
      next: unknown
    }

    expect(f.askCalls[1]?.questions[0]?.question).toBe(
      fillSpecTitle(DESIGN_PROCEED_QUESTION_TEMPLATE, 'probe'),
    )
    expect(result.next).toEqual({
      action: 'design-auto',
      hint: stageHintOf('design-auto'),
    })
  })
})

// ── 设计阶段档位分叉（交付档位统一 §3）：tierNeedsDesignStage = lib needsDesignStage(tiers)，
// tiers 含 ui / public-api / internal-api 任一即成立；分叉归一后判定（存量旧值经 needsDesignStage
// 内部 normalizeTiers 换算）。设计阶段问询在分叉成立时触发。──

describe('transition_spec 批准阶段的档位分叉（needsDesignStage 换算归一后判定）', () => {
  const DESIGN_TIERS = ['ui', 'public-api', 'internal-api'] as const

  for (const tier of DESIGN_TIERS) {
    it(`tiers 含 ${tier}：分叉成立，设计阶段问询触发（确认后第二问为批准问）`, async () => {
      const f = makeTierStageFixture({
        specInfo: {
          title: '探针',
          tierNeedsDesignStage: needsDesignStage([tier]),
        },
        answers: designStageAnswers([DESIGN_PROCEED_OPTIONS.AUTO]),
      })
      const result = (await f.run({ slug: 'probe', to: 'approved' })) as {
        next: unknown
      }

      expect(needsDesignStage([tier])).toBe(true)
      expect(f.askCalls).toHaveLength(2) // 流转确认 + 设计阶段问询
      expect(f.askCalls[1]?.questions[0]?.id).toBe(DESIGN_PROCEED_QUESTION_ID)
      expect(result.next).toEqual({
        action: 'design-auto',
        hint: stageHintOf('design-auto'),
      })
    })
  }

  it('存量旧值换算归一后判定：api → internal-api 分叉成立，pure-logic → function 不成立', () => {
    expect(needsDesignStage(['api'])).toBe(true)
    expect(needsDesignStage(['desktop'])).toBe(true)
    expect(needsDesignStage(['pure-logic'])).toBe(false)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 收口（3.3）：驳回（awaiting_approval → draft）与退回（awaiting_acceptance → in_progress）
// 不带阶段问题——流转确认照常发起，阶段问题零发起，输出 next 为 null；阶段问题（第二次
// 提问）被取消时与第一次取消同处理——concludeTurn 结束回合交还用户，不流转；输出 schema
// 成功支显式声明可为 null 的 next 字段（nullable 写法照 enter_spec 的 slug 先例）。
// ─────────────────────────────────────────────────────────────────────────────

/** 无阶段问题边表驱动行：流转确认应答 + 期望目标状态 */
const NON_STAGE_EDGES: readonly {
  name: string
  from: SpecStatus
  to: SpecStatus
}[] = [
  {
    name: '驳回（awaiting_approval → draft）',
    from: 'awaiting_approval',
    to: 'draft',
  },
  {
    name: '退回（awaiting_acceptance → in_progress）',
    from: 'awaiting_acceptance',
    to: 'in_progress',
  },
]

describe('transition_spec 驳回与退回流转不发起阶段问题', () => {
  for (const row of NON_STAGE_EDGES) {
    it(`${row.name}：仅流转确认一次提问，流转成功且 next 为 null`, async () => {
      const f = makeTransitionSpecFixture({
        from: row.from,
        answers: [
          {
            answers: [
              {
                id: 'forge-transition-spec-confirm',
                selected: [TRANSITION_AGREE_LABEL],
              },
            ],
          },
        ],
      })
      const result = (await f.run({ slug: 'probe', to: row.to })) as {
        spec: SpecRow
        next: unknown
      }

      expect(f.askCalls).toHaveLength(1) // 仅流转确认，零阶段问题
      expect(f.specs.calls).toEqual([{ slug: 'probe', to: row.to }])
      expect(result.next).toBeNull()
      expect(result.spec.specStatus).toBe(row.to)
    })

    it(`${row.name}：声明 user_granted 零提问，next 仍为 null`, async () => {
      const f = makeTransitionSpecFixture({ from: row.from })
      const result = (await f.run({
        slug: 'probe',
        to: row.to,
        user_granted: true,
      })) as { next: unknown }

      expect(f.askCalls).toHaveLength(0)
      expect(f.specs.calls).toEqual([{ slug: 'probe', to: row.to }])
      expect(result.next).toBeNull()
    })
  }
})

/**
 * 第二次提问取消的局部夹具：与共享夹具同构，但取消按提问序号命中（第 rejectAt 次 ask
 * 抛 AskCancelledStub，之前的次序按 answers 队列回放）——共享夹具的 askRejects 是全量
 * 拒绝，命中不了「第二次才取消」的时序；替身仅在测试侧组合根装配。
 */
function makeStageCancelFixture(opts: {
  from: SpecStatus
  rejectAt: number
  answers?: readonly unknown[]
}) {
  const askCalls: { questions: readonly SpecAskQuestion[] }[] = []
  const concludeTurnCalls: number[] = []
  const answerQueue = [...(opts.answers ?? [])]
  const collab: TransitionSpecCollabDeps = {
    pending: { get: () => undefined } as unknown as PendingSpecIntents,
    loggedOf: () => ({ active: true, slug: 'probe' }),
    askOf: () =>
      ({
        ask: async (request: { questions: readonly SpecAskQuestion[] }) => {
          askCalls.push({ questions: request.questions })
          if (askCalls.length === opts.rejectAt) throw new AskCancelledStub()
          const answer = answerQueue.shift()
          if (answer === undefined)
            throw new Error(
              `ask 桩无预置应答（第 ${String(askCalls.length)} 次提问）`,
            )
          return answer
        },
      }) satisfies SpecAskFace,
  }
  const specs = {
    calls: [] as { slug: string; to: SpecStatus }[],
    getSpec() {
      return { spec: rowOf(opts.from) }
    },
    transitionSpec(i: { slug: string; to: SpecStatus }) {
      specs.calls.push({ slug: i.slug, to: i.to })
      return rowOf(i.to)
    },
  }
  const tool = createTransitionSpecTool({ specs: specs as never, collab })
  const exec = {
    agent: { session: { header: { cwd: CWD } } },
    concludeTurn: () => concludeTurnCalls.push(1),
  } as unknown as SpecToolExecFace
  return {
    tool,
    specs,
    askCalls,
    concludeTurnCalls,
    run: (args: unknown) => tool.execute(args, exec) as Promise<unknown>,
  }
}

describe('transition_spec 阶段问题被取消：结束回合并交还用户，不流转', () => {
  it('第二次提问（送审阶段问题）取消：与第一次取消同处理——concludeTurn 收束、零流转、next 为 null', async () => {
    const f = makeStageCancelFixture({
      from: 'draft',
      rejectAt: 2,
      answers: [
        {
          answers: [
            {
              id: 'forge-transition-spec-confirm',
              selected: [TRANSITION_AGREE_LABEL],
            },
          ],
        },
      ],
    })
    const result = (await f.run({
      slug: 'probe',
      to: 'awaiting_approval',
    })) as { spec: SpecRow; next: unknown }

    expect(f.askCalls).toHaveLength(2) // 确认成功 + 阶段问题取消
    expect(f.concludeTurnCalls).toHaveLength(1)
    expect(f.specs.calls).toEqual([]) // 零流转副作用
    expect(result.next).toBeNull()
    expect(result.spec.specStatus).toBe('draft') // 回读流转前快照
  })

  it('第二次提问（批准阶段问题）取消：concludeTurn 收束、零流转', async () => {
    const f = makeStageCancelFixture({
      from: 'awaiting_approval',
      rejectAt: 2,
      answers: [
        {
          answers: [
            {
              id: 'forge-transition-spec-confirm',
              selected: [TRANSITION_AGREE_LABEL],
            },
          ],
        },
      ],
    })
    const result = (await f.run({ slug: 'probe', to: 'approved' })) as {
      next: unknown
    }

    expect(f.concludeTurnCalls).toHaveLength(1)
    expect(f.specs.calls).toEqual([])
    expect(result.next).toBeNull()
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 定义机械与 next 的形态（AGENTS §1.10 + spec-stage-handoff 方案二）：工具经 defineTool
// 定义；成功支顶层严格、嵌套开放；next 的参数位 extra 按 action 族分型（评审类带
// review.dimensions、设计类带 design.scope，用 oneOf 表达），用户原话 note 位于 extra
// 之外；schema 过官方方言校验器，并由同一 schema 派生 StageNext 类型（编译期钉：
// 下方 extra 家族错配的 @ts-expect-error 必须保持成立）。
// ─────────────────────────────────────────────────────────────────────────────

import {
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
  validateJsonSchemaValue,
  type InferValue,
  type JsonSchemaNode,
} from '@deepseek-ai/dsh-tools'
import {
  REVIEW_DIMENSIONS,
  STAGE_ACTIONS,
  STAGE_NEXT_SPEC,
  designNextFromChoice,
  reviewNextFromChoice,
  reviewNextFromDimensionLabels,
  type StageNext,
} from '../../host/collab/stage-questions.js'

/** next 的一族（评审族 / 设计族）：action 枚举 + 固定形状的 extra + 与 extra 并列的 note。 */
interface NextFamily {
  readonly additionalProperties: boolean
  readonly properties: {
    readonly action: { readonly enum: readonly string[] }
    readonly extra: {
      readonly type: string
      readonly properties: Record<
        string,
        {
          readonly type: string
          readonly additionalProperties: boolean
          readonly properties: Record<
            string,
            {
              readonly type: string
              readonly enum?: readonly string[]
              readonly items?: { readonly enum?: readonly string[] }
            }
          >
        }
      >
    }
    readonly note: { readonly type: string }
  }
}

/** 成功支里的 next 两族（按序：评审族、设计族）。 */
function nextFamiliesOf(
  tool: ReturnType<typeof createTransitionSpecTool>,
): readonly [NextFamily, NextFamily] {
  const schema = tool.output.schema as {
    oneOf: readonly [
      {
        readonly additionalProperties: boolean
        readonly properties: Record<string, unknown>
      },
      unknown,
    ]
  }
  const success = schema.oneOf[0]
  expect(success.additionalProperties).toBe(false)
  expect(Object.keys(success.properties).sort()).toEqual([
    'from_status',
    'next',
    'notice',
    'spec',
    'unreached_target',
  ])
  const [review, design] = (
    success.properties.next as {
      oneOf: readonly [NextFamily, NextFamily, { readonly type: string }]
    }
  ).oneOf
  return [review, design]
}
describe('transition_spec 经 defineTool 定义（AGENTS §1.10）', () => {
  it('入参根为官方编译形态，输出 schema 过官方方言校验器', () => {
    const tool = createTransitionSpecTool({
      specs: makeSpecsService('draft') as never,
    })
    expect(tool.parameters.type).toBe('object')
    expect('additionalProperties' in tool.parameters).toBe(false)
    expect(() => assertObjectJsonSchema(tool.parameters)).not.toThrow()
    expect(() =>
      assertSupportedJsonSchema(tool.output.schema as JsonSchemaNode),
    ).not.toThrow()
  })

  it('违规入参经 defineTool 前置校验先拒（ToolArgsError），执行体不触达', async () => {
    const ask = makeAskFace()
    const specs = makeSpecsService('approved')
    const tool = createTransitionSpecTool({
      specs: specs as never,
      collab: inactiveCollabDeps(ask.face),
    })

    const cause = await tool
      .execute({ slug: 123, to: 'approved' }, {} as SpecToolExecFace)
      .catch((e: unknown) => e)

    expect(cause).toBeInstanceOf(Error)
    expect((cause as Error).name).toBe('ToolArgsError')
    expect(specs.calls).toEqual([])
  })

  it('成功支顶层不开放多余键，嵌套 object 节点一律开放', () => {
    const tool = createTransitionSpecTool({
      specs: makeSpecsService('draft') as never,
    })
    // 嵌套 object 节点（next 两族 + extra + 其内层）必须 additionalProperties: true
    const [review, design] = nextFamiliesOf(tool)
    for (const family of [review, design]) {
      expect(family.additionalProperties).toBe(true)
      expect(family.properties.extra.type).toBe('object')
      // extra 内层（review / design）同为开放 object 节点
      for (const inner of Object.values(family.properties.extra.properties)) {
        expect(inner.type).toBe('object')
        expect(inner.additionalProperties).toBe(true)
      }
    }
  })
})

describe('transition_spec 的 next：extra 按 action 族分型（oneOf），note 在 extra 之外', () => {
  it('next 为「评审族 | 设计族 | null」三支，两族的 action 枚举互斥且合起来恰为六个封闭值', () => {
    const tool = createTransitionSpecTool({
      specs: makeSpecsService('draft') as never,
    })
    const [review, design] = nextFamiliesOf(tool)
    const schema = tool.output.schema as {
      oneOf: readonly [
        { properties: { next: { oneOf: readonly unknown[] } } },
        unknown,
      ]
    }

    expect(schema.oneOf[0].properties.next.oneOf).toHaveLength(3) // 评审族 | 设计族 | null
    expect([...review.properties.action.enum].sort()).toEqual([
      'dispatch-review-auto',
      'dispatch-review-focused',
      'no-review',
    ])
    expect([...design.properties.action.enum].sort()).toEqual([
      'design-auto',
      'design-doc-only',
      'no-design',
    ])
    expect(
      [
        ...review.properties.action.enum,
        ...design.properties.action.enum,
      ].sort(),
    ).toEqual([...STAGE_ACTIONS].sort())
  })

  it('评审族的 extra 带 review.dimensions（取值为四个固定方面），设计族的 extra 带 design.scope', () => {
    const tool = createTransitionSpecTool({
      specs: makeSpecsService('draft') as never,
    })
    const [review, design] = nextFamiliesOf(tool)

    expect(Object.keys(review.properties.extra.properties)).toEqual(['review'])
    const dimensions =
      review.properties.extra.properties.review?.properties.dimensions
    expect(dimensions?.type).toBe('array') // 枚举落在数组元素上
    expect([...(dimensions?.items?.enum ?? [])].sort()).toEqual(
      REVIEW_DIMENSIONS.map((entry) => entry.value).sort(),
    )
    expect(Object.keys(design.properties.extra.properties)).toEqual(['design'])
    expect(
      design.properties.extra.properties.design?.properties.scope?.type,
    ).toBe('string')
    expect([
      ...(design.properties.extra.properties.design?.properties.scope?.enum ??
        []),
    ]).toEqual(['auto', 'doc-only'])
  })

  it('note 与 extra 并列声明在 next 层，extra 内没有 note', () => {
    const tool = createTransitionSpecTool({
      specs: makeSpecsService('draft') as never,
    })
    for (const family of nextFamiliesOf(tool)) {
      expect(Object.keys(family.properties).sort()).toEqual([
        'action',
        'extra',
        'hint',
        'note',
      ])
      expect(family.properties.note.type).toBe('string')
      expect('note' in family.properties.extra.properties).toBe(false)
      for (const inner of Object.values(family.properties.extra.properties)) {
        expect('note' in inner.properties).toBe(false)
      }
    }
  })

  it('StageNext 由同一 schema 派生：extra 的家族与 action 绑定（错配是编译错误）', () => {
    const focused: StageNext = {
      action: 'dispatch-review-focused',
      hint: '派评审',
      extra: { review: { dimensions: ['architecture-and-design'] } },
      note: '用户原话',
    }
    const design: StageNext = {
      action: 'design-auto',
      hint: '做设计',
      extra: { design: { scope: 'auto' } },
    }
    // 同一 schema 的派生类型：构造函数产出直接可赋值
    const produced: readonly StageNext[] = [
      reviewNextFromChoice('不派评审，等我自己审阅'),
      designNextFromChoice('不做设计'),
    ]
    expect([
      focused.action,
      design.action,
      ...produced.map((n) => n.action),
    ]).toHaveLength(4)

    // 嵌套对象按规则开放（不剥键），所以「note 不在 extra 内」只钉在 schema 形状上（见上）；
    // 家族绑定则由判别联合在编译期拦截：
    // @ts-expect-error 设计类 action 不能携带评审族的 extra
    const wrongFamily: StageNext = {
      action: 'design-auto',
      hint: '做设计',
      extra: { review: { dimensions: ['testability'] } },
    }

    expect(wrongFamily.action).toBe('design-auto')

    // schema 即类型真源：由 STAGE_NEXT_SPEC 推导出的值类型与 StageNext 同一
    const sameType: InferValue<typeof STAGE_NEXT_SPEC> = focused
    const sameTypeBack: StageNext = sameType
    expect(sameTypeBack.action).toBe('dispatch-review-focused')
  })

  it('构造出的 next 与工具真实返回值过官方校验器零违规；家族错配的 extra 被拒', async () => {
    const tool = createTransitionSpecTool({
      specs: makeSpecsService('draft') as never,
    })
    const schema = tool.output.schema as JsonSchemaNode
    const hint = stageHintOf('dispatch-review-focused')
    const valid: readonly unknown[] = [
      {
        spec: { slug: 'probe' },
        next: {
          action: 'design-auto',
          hint,
          extra: { design: { scope: 'doc-only' } },
          note: '原话',
        },
      },
      { spec: { slug: 'probe' }, next: null },
      { spec: { slug: 'probe' }, next: null, notice: '未流转' },
      { spec: { slug: 'probe' } },
      {
        spec: { slug: 'probe' },
        next: reviewNextFromDimensionLabels(['架构与设计']),
      },
      {
        spec: { slug: 'probe' },
        next: reviewNextFromChoice('不派评审，等我自己审阅'),
      },
    ]
    for (const value of valid)
      expect(validateJsonSchemaValue(schema, value)).toEqual([])

    const mismatch = {
      spec: {},
      next: {
        action: 'design-auto',
        hint,
        extra: { review: { dimensions: ['testability'] } },
      },
    }
    expect(validateJsonSchemaValue(schema, mismatch).join('\n')).toMatch(
      /must match exactly one oneOf branch/,
    )
    // 顶层不开放多余键：多出一个 rogue 键 = 成功支与失败支都不匹配，整体被拒
    const extraKey = { spec: {}, next: null, rogue: 1 }
    expect(validateJsonSchemaValue(schema, extraKey).join('\n')).toMatch(
      /must match exactly one oneOf branch \(matched 0\)/,
    )
    // 对照：去掉 rogue 键即零违规
    expect(validateJsonSchemaValue(schema, { spec: {}, next: null })).toEqual(
      [],
    )
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 回执文本（bug 6996ce2e）：模型不感知弹框提问过程，全靠工具返回识别用户决定——
// 有 next 时首行明示「用户已在问询弹框中做出决定」，给 hint 原文与按动作展开的要点，
// 不附 JSON 序列化文本。
// ─────────────────────────────────────────────────────────────────────────────

describe('transition_spec 回执文本明示用户的弹框决定（bug 6996ce2e）', () => {
  const DECISION_HEAD = '用户已在问询弹框中做出决定：'
  const textOf = (
    f: ReturnType<typeof makeTransitionSpecFixture>,
    args: Record<string, unknown>,
  ) => f.run(args).then((r) => f.tool.output.render({}, r)[0]?.text ?? '')

  it('送审勾选方面：首行明示弹框决定，列用户勾选的方面（中文文案）与备注，无 JSON', async () => {
    const f = makeTransitionSpecFixture({
      from: 'draft',
      answers: reviewWithDimensionsAnswer({
        selected: ['架构与设计', '可测试性'],
        custom: USER_TEXT,
      }),
    })
    const text = await textOf(f, { slug: 'probe', to: 'awaiting_approval' })

    expect(text).toContain(
      'Spec probe：从「草稿（draft）」流转到「待评审（awaiting_approval）」',
    )
    expect(text).toContain(
      `${DECISION_HEAD}\n- 指令：${stageHintOf('dispatch-review-focused')}`,
    )
    expect(text).toContain('- 重点评审方面：架构与设计、可测试性')
    expect(text).toContain(`- 备注：${USER_TEXT}`)
    expect(text).not.toContain('architecture-and-design')
    expect(text).not.toContain('{"')
  })

  it('送审只打字（无勾选）：hint 原文 + 备注', async () => {
    const f = makeTransitionSpecFixture({
      from: 'draft',
      answers: reviewWithDimensionsAnswer({ selected: [], custom: USER_TEXT }),
    })
    const text = await textOf(f, { slug: 'probe', to: 'awaiting_approval' })

    expect(text).toContain(
      `${DECISION_HEAD}\n- 指令：${stageHintOf('dispatch-review-focused')}`,
    )
    expect(text).toContain(`- 备注：${USER_TEXT}`)
    expect(text).not.toContain('重点评审方面：')
  })

  it('送审 auto：hint 原文 + 「评审方面按 spec 内容确定」', async () => {
    const f = makeTransitionSpecFixture({
      from: 'draft',
      answers: [REVIEW_AUTO_ANSWER],
    })
    const text = await textOf(f, {
      slug: 'probe',
      to: 'awaiting_approval',
      user_granted: true,
    })

    expect(text).toContain(
      `${DECISION_HEAD}\n- 指令：${stageHintOf('dispatch-review-auto')}`,
    )
    expect(text).toContain('- 评审方面按 spec 内容确定')
    expect(text).not.toContain('备注')
    expect(text).not.toContain('{"')
  })

  it('不派评审：hint 原文 + 「不派评审，等用户审阅」', async () => {
    const f = makeTransitionSpecFixture({
      from: 'draft',
      answers: [
        {
          answers: [
            {
              id: REVIEW_DISPATCH_QUESTION_ID,
              selected: [REVIEW_DISPATCH_OPTIONS.DECLINE],
            },
          ],
        },
      ],
    })
    const text = await textOf(f, {
      slug: 'probe',
      to: 'awaiting_approval',
      user_granted: true,
    })

    expect(text).toContain(
      `${DECISION_HEAD}\n- 指令：${stageHintOf('no-review')}`,
    )
    expect(text).toContain('- 不派评审，等用户审阅')
    expect(text).not.toContain('{"')
  })

  it('批准 auto：hint 原文 + 设计范围「按 spec 内容确定」', async () => {
    const f = makeTransitionSpecFixture({
      from: 'awaiting_approval',
      answers: [DESIGN_AUTO_ANSWER],
    })
    const text = await textOf(f, {
      slug: 'probe',
      to: 'approved',
      user_granted: true,
    })

    expect(text).toContain(
      'Spec probe：从「待评审（awaiting_approval）」流转到「已批准（approved）」',
    )
    expect(text).toContain(
      `${DECISION_HEAD}\n- 指令：${stageHintOf('design-auto')}`,
    )
    expect(text).toContain('- 设计范围：按 spec 内容确定')
    expect(text).not.toContain('{"')
  })

  it('批准 doc-only：设计范围「只出设计文档」', async () => {
    const f = makeTransitionSpecFixture({
      from: 'awaiting_approval',
      answers: [
        {
          answers: [
            {
              id: DESIGN_PROCEED_QUESTION_ID,
              selected: [DESIGN_PROCEED_OPTIONS.DOC_ONLY],
            },
          ],
        },
      ],
    })
    const text = await textOf(f, {
      slug: 'probe',
      to: 'approved',
      user_granted: true,
    })

    expect(text).toContain(
      `${DECISION_HEAD}\n- 指令：${stageHintOf('design-doc-only')}`,
    )
    expect(text).toContain('- 设计范围：只出设计文档')
    expect(text).not.toContain('{"')
  })

  it('不做设计：只给 hint 原文', async () => {
    const f = makeTransitionSpecFixture({
      from: 'awaiting_approval',
      answers: [
        {
          answers: [
            {
              id: DESIGN_PROCEED_QUESTION_ID,
              selected: [DESIGN_PROCEED_OPTIONS.DECLINE],
            },
          ],
        },
      ],
    })
    const text = await textOf(f, {
      slug: 'probe',
      to: 'approved',
      user_granted: true,
    })

    expect(text).toContain(
      `${DECISION_HEAD}\n- 指令：${stageHintOf('no-design')}`,
    )
    expect(text).not.toContain('设计范围')
    expect(text).not.toContain('{"')
  })

  it('notice 分支（未决）不出现「已做出决定」', async () => {
    const f = makeTransitionSpecFixture({
      from: 'draft',
      answers: [
        { answers: [{ id: REVIEW_DISPATCH_QUESTION_ID, selected: [] }] },
      ],
    })
    const text = await textOf(f, {
      slug: 'probe',
      to: 'awaiting_approval',
      user_granted: true,
    })

    expect(text).not.toContain(DECISION_HEAD)
    expect(text).toContain('未流转')
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 成功流转后的自动锚定（bug fe72ceb9 修复面 2）：user_granted=true 或问询弹框确认同意
// 的流转成功后，会话经 recordSpecIntent（回合边界意图写入单源，与 enter_spec 同径）锚到
// 该 spec（forge/spec 意图 { active: true, slug }）；未授权且未经弹框同意 = 不锚定；
// 已锚到同一 slug = 不重复写。
// ─────────────────────────────────────────────────────────────────────────────

/** 自动锚定夹具：intent 写入缝替身（sink 收集 append 载荷；agentsOf 缺席 = 立即落日志）。 */
function makeAnchorFixture(opts: { logged?: ForgeSpecState } = {}) {
  const session: object = { header: { cwd: CWD } }
  const appended: ForgeSpecState[] = []
  const pending = new PendingSpecIntents()
  const intent: SpecIntentDeps = {
    sink: {
      append: (_session, _type, data) => {
        appended.push(data)
      },
    },
    pending,
  }
  const askCalls: { questions: readonly SpecAskQuestion[] }[] = []
  const answerQueue: unknown[] = [CONFIRM_AGREED, REVIEW_AUTO_ANSWER]
  const collab: TransitionSpecCollabDeps = {
    pending,
    intent,
    loggedOf: () => opts.logged ?? initForgeSpecState(),
    askOf: () =>
      ({
        ask: async (request: { questions: readonly SpecAskQuestion[] }) => {
          askCalls.push({ questions: request.questions })
          const answer = answerQueue.shift()
          if (answer === undefined)
            throw new Error(
              `ask 桩无预置应答（第 ${String(askCalls.length)} 次提问）`,
            )
          return answer
        },
      }) satisfies SpecAskFace,
  }
  const specs = makeSpecsService('awaiting_approval')
  const tool = createTransitionSpecTool({ specs: specs as never, collab })
  const exec = {
    agent: { session },
  } as unknown as SpecToolExecFace
  return {
    session,
    pending,
    appended,
    run: (args: unknown) => tool.execute(args, exec) as Promise<unknown>,
  }
}

describe('transition_spec 成功流转后的自动锚定（bug fe72ceb9）', () => {
  it('user_granted=true 且流转成功：经 recordSpecIntent 写入意图 { active: true, slug }（applies=now）', async () => {
    const f = makeAnchorFixture({ logged: initForgeSpecState() })
    await f.run({ slug: 'probe', to: 'approved', user_granted: true })

    expect(f.appended).toEqual([{ active: true, slug: 'probe', stage: null }])
    expect(f.pending.get(f.session)).toBeUndefined() // 立即落日志，槽已清
  })

  it('问询弹框确认同意的流转：等同 user_granted，同样锚定（未锚定会话 → slug 非空意图）', async () => {
    const f = makeAnchorFixture({ logged: { active: true, slug: null } })
    await f.run({ slug: 'probe', to: 'awaiting_approval' })

    expect(f.appended).toEqual([{ active: true, slug: 'probe', stage: null }])
  })

  it('未授权且未声明 user_granted（非协作态直通）：不锚定', async () => {
    const f = makeAnchorFixture({ logged: initForgeSpecState() })
    await f.run({ slug: 'probe', to: 'approved' })

    expect(f.appended).toEqual([])
  })

  it('已锚到同一 slug：流转成功但不重复写锚事件', async () => {
    const f = makeAnchorFixture({ logged: { active: true, slug: 'probe' } })
    await f.run({ slug: 'probe', to: 'approved', user_granted: true })

    expect(f.appended).toEqual([])
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 废弃（discarded）工具面（spec-discard-and-delete）：to 枚举随值域扩展自动含 discarded；
// human-only 软门 = 确认弹框 + user_granted 声明（服务层不加硬门）；流转结果文案
// 「已废弃（discarded）」（标签单源 SPEC_STAGE_LABELS）。
// ─────────────────────────────────────────────────────────────────────────────

describe('transition_spec 废弃（discarded）工具面（spec-discard-and-delete）', () => {
  const CONFIRM_ID = 'forge-transition-spec-confirm'
  const DECLINE_LABEL = '留在当前状态'

  it('to 枚举含 discarded：合法边描述写明废弃与恢复两类边', () => {
    const ask = makeAskFace()
    const tool = createTransitionSpecTool({
      specs: makeSpecsService('draft') as never,
      collab: inactiveCollabDeps(ask.face),
    })
    const toDesc = tool.parameters.properties.to?.description ?? ''

    expect(toDesc).toContain('discarded')
    expect(toDesc).toContain('draft→discarded')
    expect(toDesc).toContain('discarded→draft')
    // 理由必填文案补上废弃与恢复两类边（纯文案）
    expect(tool.description).toContain(
      'discard (any non-terminal status → discarded)',
    )
    expect(tool.description).toContain('restore (discarded → draft)')
  })

  it('驳回边（awaiting_approval → draft）标注为仅响应用户显式指令，无「评审发现问题即驳回」表述', () => {
    const ask = makeAskFace()
    const tool = createTransitionSpecTool({
      specs: makeSpecsService('draft') as never,
      collab: inactiveCollabDeps(ask.face),
    })

    // 边表派生的合法边列表保留该边与备注必填标注（状态机边表不改）
    const toDesc = tool.parameters.properties.to?.description ?? ''
    expect(toDesc).toContain('awaiting_approval→draft (note required)')
    // 工具描述：该边标注为仅响应用户显式指令
    expect(tool.description).toContain(
      'The awaiting_approval → draft edge is also human-only — take it only on an explicit user instruction',
    )
    const noteDesc = tool.parameters.properties.note?.description ?? ''
    expect(noteDesc).toContain(
      'awaiting_approval → draft edge (explicit user instruction only)',
    )
    // 「评审发现问题即驳回」一类表述不回潮
    expect(tool.description).not.toMatch(/rejection|review found/)
    expect(noteDesc).not.toMatch(/rejection/)
  })

  it('协作态未声明 user_granted：先经确认弹框，用户未同意 → 不流转（零流转副作用）', async () => {
    const f = makeTransitionSpecFixture({
      from: 'draft',
      answers: [{ answers: [{ id: CONFIRM_ID, selected: [DECLINE_LABEL] }] }],
    })
    await expect(
      f.run({ slug: 'probe', to: 'discarded', note: '不再推进' }),
    ).rejects.toThrow('ERR_SPEC_TRANSITION_DECLINED')

    expect(f.askCalls).toHaveLength(1)
    expect(f.specs.calls).toEqual([])
  })

  it('协作态未声明 user_granted、用户未作答：不流转，notice 回传（未决不按拒绝）', async () => {
    const f = makeTransitionSpecFixture({
      from: 'draft',
      answers: [{ answers: [{ id: CONFIRM_ID, selected: [] }] }],
    })
    const result = (await f.run({
      slug: 'probe',
      to: 'discarded',
      note: '不再推进',
    })) as { spec: SpecRow; notice?: string }

    expect(f.specs.calls).toEqual([])
    expect(result.spec.specStatus).toBe('draft')
    expect(result.notice).toContain('未流转')
  })

  it('声明 user_granted=true：跳过确认弹框，直接流转到 discarded', async () => {
    const f = makeTransitionSpecFixture({ from: 'draft' })
    const result = (await f.run({
      slug: 'probe',
      to: 'discarded',
      note: '不再推进',
      user_granted: true,
    })) as { spec: SpecRow }

    expect(f.askCalls).toHaveLength(0)
    expect(f.specs.calls).toEqual([{ slug: 'probe', to: 'discarded' }])
    expect(result.spec.specStatus).toBe('discarded')
  })

  it('流转结果文案：discarded 显示「已废弃（discarded）」', async () => {
    const ask = makeAskFace()
    const tool = createTransitionSpecTool({
      specs: makeSpecsService('discarded') as never,
      collab: inactiveCollabDeps(ask.face),
    })
    const result = (await tool.execute(
      { slug: 'probe', to: 'discarded' },
      makeExec(),
    )) as { spec: SpecRow }
    const [block] = tool.output.render({}, result)

    expect(block?.text).toContain(
      'Spec probe：从「草稿（draft）」流转到「已废弃（discarded）」',
    )
  })

  // 恢复边（discarded → draft）：同样走 human-only 软门——未声明 user_granted 时先经
  // 确认弹框；确认弹框取消（关闭面板）= concludeTurn 结束回合交还用户、零流转
  // （取消与拒绝分开断言——拒绝码 ERR_SPEC_TRANSITION_DECLINED，取消为收束回合）。

  it('恢复（discarded→draft）未声明 user_granted：先经确认弹框，用户未同意 → 不流转（零流转副作用）', async () => {
    const f = makeTransitionSpecFixture({
      from: 'discarded',
      answers: [{ answers: [{ id: CONFIRM_ID, selected: [DECLINE_LABEL] }] }],
    })
    await expect(
      f.run({ slug: 'probe', to: 'draft', note: '重新推进' }),
    ).rejects.toThrow('ERR_SPEC_TRANSITION_DECLINED')

    expect(f.askCalls).toHaveLength(1)
    expect(f.specs.calls).toEqual([])
  })

  it('废弃（→discarded）确认弹框取消: concludeTurn() 结束回合交还用户，不流转', async () => {
    const f = makeTransitionSpecFixture({
      from: 'draft',
      askRejects: new AskCancelledStub(),
    })
    const result = (await f.run({
      slug: 'probe',
      to: 'discarded',
      note: '不再推进',
    })) as { spec: SpecRow; next: unknown }

    expect(f.askCalls).toHaveLength(1)
    expect(f.concludeTurnCalls).toHaveLength(1)
    expect(f.specs.calls).toEqual([]) // 零流转副作用
    expect(result.next).toBeNull()
    expect(result.spec.specStatus).toBe('draft') // 回读流转前快照
  })

  it('恢复（discarded→draft）确认弹框取消: concludeTurn() 结束回合交还用户，不流转', async () => {
    const f = makeTransitionSpecFixture({
      from: 'discarded',
      askRejects: new AskCancelledStub(),
    })
    const result = (await f.run({
      slug: 'probe',
      to: 'draft',
      note: '重新推进',
    })) as { spec: SpecRow; next: unknown }

    expect(f.askCalls).toHaveLength(1)
    expect(f.concludeTurnCalls).toHaveLength(1)
    expect(f.specs.calls).toEqual([]) // 零流转副作用
    expect(result.next).toBeNull()
    expect(result.spec.specStatus).toBe('discarded') // 回读流转前快照
  })
})
