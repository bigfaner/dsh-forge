// exit_spec tool 单测（spec-review-and-design 5.1–5.3）——确认分支表驱动夹具（5.1–5.4 共用）：
// 入参面（只有可选 user_granted）、协作态 + 声明 user_granted = 零弹框直接退出、
// 协作态 + 未声明 = 经提问通道发起确认（问询文案写明「退出 Spec 状态」；同意 → 写入或
// 挂起；拒绝 → ERR_SPEC_EXIT_DECLINED）。替身仅在测试进程内组合根替换（AGENTS 测试边界）。
import { describe, expect, it } from 'vitest'
import {
  createExitSpecTool,
  type ExitSpecDeps,
} from '../../host/tools/exit-spec.js'
import {
  createTransitionSpecTool,
  type TransitionSpecCollabDeps,
} from '../../host/tools/transition-spec.js'
import type { SpecRow, SpecStatus } from '../../host/db/row-types.js'
import type { SpecToolExecFace } from '../../host/tools/faces.js'
import type { ForgeSpecState } from '../../host/collab/projection.js'
import { PendingSpecIntents } from '../../host/collab/pending.js'
import type { SpecAskFace, SpecAskQuestion } from '../../host/faces.js'

const ACTIVE: ForgeSpecState = { active: true, slug: 'demo-spec' }
const IDLE: ForgeSpecState = { active: false, slug: null }
const AGREE_LABEL = '退出 Spec 状态'

/** 表驱动夹具（5.1–5.4 共用单源）：替身 sink/agents/pending/ask 全在测试进程内组装 */
export function makeExitSpecFixture(
  opts: {
    logged?: ForgeSpecState
    openTurn?: boolean
    /** ask 替身应答（selected 数组）；缺省 = 同意退出 */
    askSelected?: readonly string[]
    /** ask 替身应答的自由输入（用户只打字未点选的形状） */
    askCustom?: string
    askRejects?: unknown
    /** true = 装配方未注入提问通道（deps.askOf 缺席——5.3 通道缺席分支） */
    askOmit?: boolean
  } = {},
) {
  const session: object = {}
  const appended: { type: string; data: ForgeSpecState }[] = []
  const askCalls: { questions: readonly SpecAskQuestion[]; agent?: unknown }[] =
    []
  const concludeTurnCalls: number[] = []
  const pending = new PendingSpecIntents()
  const deps: ExitSpecDeps = {
    loggedOf: () => opts.logged ?? IDLE,
    intent: {
      sink: { append: (_session, type, data) => appended.push({ type, data }) },
      agentsOf: () => ({
        turnBoundaryOf: () => ({
          openTurnStartSeq: opts.openTurn === true ? 1 : null,
        }),
      }),
      pending,
    },
    ...(opts.askOmit === true
      ? {}
      : opts.askRejects === undefined
        ? {
            askOf: () =>
              ({
                ask: (request) => {
                  askCalls.push({
                    questions: request.questions,
                    agent: request.agent,
                  })
                  return Promise.resolve({
                    answers: [
                      {
                        id: request.questions[0]?.id,
                        selected: opts.askSelected ?? [AGREE_LABEL],
                        custom: opts.askCustom,
                      },
                    ],
                  })
                },
              }) satisfies SpecAskFace,
          }
        : {
            askOf: () =>
              ({
                ask: () => Promise.reject(opts.askRejects),
              }) satisfies SpecAskFace,
          }),
  }
  const tool = createExitSpecTool(deps)
  // exec.concludeTurn 最小面（官方 ToolRunContext 消费切片——5.3 取消分支结束回合）
  const exec: SpecToolExecFace = {
    agent: { session: session as never },
    concludeTurn: () => {
      concludeTurnCalls.push(1)
    },
  } as unknown as SpecToolExecFace
  return {
    session,
    tool,
    exec,
    pending,
    appended,
    askCalls,
    concludeTurnCalls,
    run: (args: unknown) => tool.execute(args, exec) as Promise<unknown>,
  }
}

/** 确认分支表驱动（5.1 确认行 + 5.2 同意/拒绝行共用一表） */
interface ConfirmRow {
  name: string
  args: Record<string, unknown>
  logged: ForgeSpecState
  /** ask 替身应答（selected）；缺省 = 同意退出 */
  askSelected?: readonly string[]
  openTurn?: boolean
  /** true = 预置槽内挂起的退出意图（5.4 不重复写行） */
  pendingExit?: boolean
  expectAsk: number
  expectEvent?: boolean
  expectPending?: boolean
  /** 期望拒绝的错误码（设置 = 该行断言 rejects.toThrow） */
  error?: string
  result?: Record<string, unknown>
}
const CONFIRM_CASES: ConfirmRow[] = [
  {
    name: 'AC2 协作态 + 声明 user_granted: 不弹确认、立即写退出事件，输出 active:false/exited:true',
    args: { user_granted: true },
    logged: ACTIVE,
    expectAsk: 0,
    expectEvent: true,
    expectPending: false,
    result: { ok: true, active: false, exited: true },
  },
  {
    name: 'AC2 协作态 + 声明 user_granted + 回合开启: 零弹框、挂起意图入槽（不落事件）',
    args: { user_granted: true },
    logged: ACTIVE,
    openTurn: true,
    expectAsk: 0,
    expectEvent: false,
    expectPending: true,
    result: { ok: true, active: false, exited: true },
  },
  {
    name: 'AC3 协作态 + 未声明: 经提问通道发起确认（退出语义写明），同意后写入',
    args: {},
    logged: ACTIVE,
    expectAsk: 1,
    expectEvent: true,
    expectPending: false,
    result: { ok: true, active: false, exited: true },
  },
  {
    name: 'AC3 user_granted: false 视同未声明——仍走提问通道',
    args: { user_granted: false },
    logged: ACTIVE,
    expectAsk: 1,
    expectEvent: true,
    expectPending: false,
    result: { ok: true, active: false, exited: true },
  },
  {
    name: 'AC2(5.2) 协作态 + 弹确认后同意 + 回合开启: 挂起意图入槽（不落事件）',
    args: {},
    logged: ACTIVE,
    openTurn: true,
    expectAsk: 1,
    expectEvent: false,
    expectPending: true,
    result: { ok: true, active: false, exited: true },
  },
  {
    name: 'AC3(5.2) 协作态 + 弹确认后拒绝: 拒绝且码为 ERR_SPEC_EXIT_DECLINED，零写入',
    args: {},
    logged: ACTIVE,
    askSelected: ['继续协作'],
    expectAsk: 1,
    error: 'ERR_SPEC_EXIT_DECLINED',
  },
  {
    name: 'AC1(5.4) 非协作态 + 槽内挂起的退出: 不弹确认、不写事件（不重复写），输出 exited: true',
    args: {},
    logged: IDLE,
    pendingExit: true,
    expectAsk: 0,
    expectEvent: false,
    expectPending: true,
    result: { ok: true, active: false, exited: true },
  },
  {
    name: 'AC2(5.4) 非协作态 + 槽内无挂起: 不弹确认，拒绝且码为 ERR_SPEC_EXIT_NOT_ACTIVE',
    args: {},
    logged: IDLE,
    expectAsk: 0,
    error: 'ERR_SPEC_EXIT_NOT_ACTIVE',
  },
]

describe('exit_spec（5.1 确认分支——表驱动）', () => {
  it('入参面：只有可选 user_granted 一个参数（无 required）', () => {
    const f = makeExitSpecFixture()
    expect(Object.keys(f.tool.parameters.properties)).toEqual(['user_granted'])
    expect(f.tool.parameters.required).toBeUndefined()
    expect(f.tool.name).toBe('exit_spec')
  })

  it('输出 schema：成功支顶层 additionalProperties:false，required = [ok, active, exited]', () => {
    const f = makeExitSpecFixture()
    const success = (
      f.tool.output.schema as { oneOf: [Record<string, unknown>] }
    ).oneOf[0]
    expect(success.additionalProperties).toBe(false)
    expect(success.required).toEqual(['ok', 'active', 'exited'])
    expect(Object.keys(success.properties as object)).toEqual([
      'ok',
      'active',
      'exited',
      'notice',
    ])
  })

  describe('确认未决（跳过 / 只打字）按未决处理，不按拒绝', () => {
    const USER_TEXT = '先把范围再收窄一点'
    /** 协作状态不变：零事件写入、槽内无意图 */
    const expectCollabUnchanged = (
      f: ReturnType<typeof makeExitSpecFixture>,
    ) => {
      expect(f.appended).toHaveLength(0)
      expect(f.pending.get(f.session)?.active).toBeUndefined()
    }

    it('AC1 确认被跳过: 协作状态不变，不报 ERR_SPEC_EXIT_DECLINED，收束回合', async () => {
      const f = makeExitSpecFixture({ logged: ACTIVE, askSelected: [] })
      await expect(f.run({})).resolves.toEqual({
        ok: true,
        active: true,
        exited: false,
      })
      expectCollabUnchanged(f)
      expect(f.concludeTurnCalls).toHaveLength(1)
    })

    it('AC2/AC3 确认只有文字: 协作状态不变，用户原话回传在 notice 中，不收束回合', async () => {
      const f = makeExitSpecFixture({
        logged: ACTIVE,
        askSelected: [],
        askCustom: USER_TEXT,
      })
      const result = (await f.run({})) as Record<string, unknown>
      expect(result).toEqual({
        ok: true,
        active: true,
        exited: false,
        notice: expect.stringContaining(USER_TEXT),
      })
      expectCollabUnchanged(f)
      expect(f.concludeTurnCalls).toHaveLength(0)
    })

    it('AC4 确认只有文字: 回执文本不写「用户未同意退出」，含原话', async () => {
      const f = makeExitSpecFixture({
        logged: ACTIVE,
        askSelected: [],
        askCustom: USER_TEXT,
      })
      const result = await f.run({})
      const text = f.tool.output
        .render({}, result)
        .map((b) => b?.text ?? '')
        .join('\n')
      expect(text).not.toContain('用户未同意退出')
      expect(text).not.toContain('未同意')
      expect(text).toContain(USER_TEXT)
    })

    it('明确点选「继续协作」仍是拒绝: 码为 ERR_SPEC_EXIT_DECLINED', async () => {
      const f = makeExitSpecFixture({
        logged: ACTIVE,
        askSelected: ['继续协作'],
      })
      await expect(f.run({})).rejects.toThrow('ERR_SPEC_EXIT_DECLINED')
      expectCollabUnchanged(f)
    })
  })

  for (const row of CONFIRM_CASES) {
    it(row.name, async () => {
      const f = makeExitSpecFixture({
        logged: row.logged,
        openTurn: row.openTurn,
        askSelected: row.askSelected,
      })
      if (row.pendingExit === true)
        f.pending.set(f.session, { active: false, slug: null })
      if (row.error !== undefined) {
        await expect(f.run(row.args)).rejects.toThrow(row.error)
        expect(f.askCalls).toHaveLength(row.expectAsk)
        expect(f.appended).toHaveLength(0)
        expect(f.pending.get(f.session)?.active).toBeUndefined()
        return
      }
      const result = (await f.run(row.args)) as Record<string, unknown>
      expect(result).toEqual(row.result)
      expect(f.askCalls).toHaveLength(row.expectAsk)
      expect(f.appended).toHaveLength(row.expectEvent ? 1 : 0)
      if (row.expectEvent) {
        expect(f.appended[0]).toEqual({
          type: 'forge/spec',
          data: { active: false, slug: null, stage: null },
        })
      }
      expect(f.pending.get(f.session)?.active).toBe(
        row.expectPending ? false : undefined,
      )
    })
  }

  it('AC1(5.2) 确认问询载荷：单问询、文案写明「退出 Spec 状态」、双选项含同意退出', async () => {
    const f = makeExitSpecFixture({ logged: ACTIVE })
    await f.run({})
    expect(f.askCalls).toHaveLength(1)
    const qs = f.askCalls[0].questions
    expect(qs).toHaveLength(1)
    // 断言落在 ask 调用入参上：问询正文写明「退出 Spec 状态」
    expect(qs[0].question).toContain('退出 Spec 状态')
    expect(qs[0].options.map((o) => o.label)).toContain(AGREE_LABEL)
    // 提问通道经 exec.agent 携带（活根定向——官方 ask 契约）
    expect(f.askCalls[0].agent).toBeDefined()
  })
})

describe('exit_spec（5.3 取消 / 通道缺席 / 叠加读）', () => {
  it('AC1(5.3) 弹确认后用户取消: exec.concludeTurn() 结束回合交还用户，不写入事件', async () => {
    const f = makeExitSpecFixture({
      logged: ACTIVE,
      askRejects: Object.assign(new Error('ASK_CANCELLED'), {
        name: 'AbortError',
      }),
    })
    await expect(f.run({})).resolves.toEqual({
      ok: true,
      active: true,
      exited: false,
    })
    expect(f.concludeTurnCalls).toHaveLength(1)
    expect(f.appended).toHaveLength(0)
    expect(f.pending.get(f.session)?.active).toBeUndefined()
  })

  it('AC2(5.3) 协作态 + 未声明 + 提问通道不可用: 拒绝且码为 ERR_SPEC_CONFIRM_UNAVAILABLE，回执提示请用户明确下令', async () => {
    const f = makeExitSpecFixture({ logged: ACTIVE, askOmit: true })
    await expect(f.run({})).rejects.toThrow(/ERR_SPEC_CONFIRM_UNAVAILABLE/)
    await expect(f.run({})).rejects.toThrow(/明确下令/)
    expect(f.appended).toHaveLength(0)
    expect(f.pending.get(f.session)?.active).toBeUndefined()
    expect(f.concludeTurnCalls).toHaveLength(0)
  })

  it('AC3(5.3) 叠加读·挂起意图优先: 投影为非协作态 + 槽内挂起进入 → 视为协作态，正常走确认退出', async () => {
    const f = makeExitSpecFixture({ logged: IDLE })
    f.pending.set(f.session, { active: true, slug: 'demo-spec' })
    await expect(f.run({})).resolves.toEqual({
      ok: true,
      active: false,
      exited: true,
    })
    expect(f.askCalls).toHaveLength(1)
    expect(f.appended).toEqual([
      { type: 'forge/spec', data: { active: false, slug: null, stage: null } },
    ])
  })

  it('AC3(5.3) 叠加读·否则投影: 投影协作态 + 槽内挂起退出 → 挂起退出命中（不重复写），输出 exited:true', async () => {
    const f = makeExitSpecFixture({ logged: ACTIVE })
    f.pending.set(f.session, { active: false, slug: null })
    await expect(f.run({ user_granted: false })).resolves.toEqual({
      ok: true,
      active: false,
      exited: true,
    })
    expect(f.askCalls).toHaveLength(0)
    expect(f.appended).toHaveLength(0)
  })
})

describe('exit_spec（5.4 未激活与重复退出）', () => {
  it('AC3(5.4) ERR_SPEC_EXIT_NOT_ACTIVE 回执写明需先进入协作状态，及进入方式 enter_spec', async () => {
    const f = makeExitSpecFixture({ logged: IDLE })
    let message = ''
    try {
      await f.run({})
    } catch (cause) {
      message = cause instanceof Error ? cause.message : String(cause)
    }
    expect(message).toContain('ERR_SPEC_EXIT_NOT_ACTIVE')
    expect(message).toContain('进入 Spec 状态')
    expect(message).toContain('enter_spec')
    expect(f.askCalls).toHaveLength(0)
    expect(f.appended).toHaveLength(0)
    expect(f.pending.get(f.session)?.active).toBeUndefined()
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// transition_spec 确认分支共用夹具（roadmap-prompt-and-review-hint §二——并入本文件的
// 表驱动确认机械，不另写一份）：specs 服务与协作缝全替身，ask 按预置应答队列回放，
// exec.concludeTurn 计数；替身仅在测试侧组合根装配（AGENTS 测试边界）。
// ─────────────────────────────────────────────────────────────────────────────

/** 官方取消错误形态的结构替身（UserQuestionError：code 承载 ASK_CANCELLED，同 exit-cancel-contract 契约面） */
export class AskCancelledStub extends Error {
  readonly code = 'ASK_CANCELLED'
  constructor() {
    super('ask cancelled by user')
    this.name = 'UserQuestionError'
  }
}

/** 流转确认同意选项 label（transition-spec 工具面常量的测试侧锚） */
export const TRANSITION_AGREE_LABEL = '同意流转'

/** 送审阶段问题自动应答（维度 auto——确认同意后第二次提问的回放项） */
export const REVIEW_AUTO_ANSWER = {
  answers: [
    {
      id: 'forge-spec-review-dispatch',
      selected: ['派评审，维度按 spec 内容自动确定（推荐）'],
    },
  ],
}

/** specs 服务替身：getSpec 恒返回 opts.from 状态行，transitionSpec 落到目标状态并记录调用 */
function makeTransitionSpecsStub(from: SpecStatus) {
  const calls: { slug: string; to: SpecStatus }[] = []
  const rowOf = (status: SpecStatus): SpecRow => ({
    id: 'row-1',
    slug: 'probe',
    title: '探针',
    specStatus: status,
    tiers: [],
    projectKey: 'pk',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  })
  return {
    calls,
    rowOf,
    getSpec() {
      return { spec: rowOf(from) }
    },
    transitionSpec(i: { slug: string; to: SpecStatus }) {
      calls.push({ slug: i.slug, to: i.to })
      return rowOf(i.to)
    },
  }
}

/**
 * transition_spec 确认分支夹具（表驱动单源——供 transition-spec.test.ts 的确认表使用）：
 * 协作态投影由 opts.logged 给定（缺省 ACTIVE）；ask 应答经 opts.answers 队列回放；
 * opts.askOmit = 提问通道缺席；opts.withConcludeTurn:false = exec 去掉 concludeTurn 面
 * （诊断 warn 分支的靶）。
 */
export function makeTransitionSpecFixture(
  opts: {
    logged?: ForgeSpecState
    from?: SpecStatus
    answers?: readonly unknown[]
    askRejects?: unknown
    askOmit?: boolean
    withConcludeTurn?: boolean
  } = {},
) {
  const session: object = { header: { cwd: 'Z:\\probe\\project' } }
  const askCalls: { questions: readonly SpecAskQuestion[]; agent?: unknown }[] =
    []
  const concludeTurnCalls: number[] = []
  const diagCalls: { line: string; level?: string }[] = []
  const answerQueue = [...(opts.answers ?? [])]
  const specs = makeTransitionSpecsStub(opts.from ?? 'draft')
  const pending = new PendingSpecIntents()
  const collab: TransitionSpecCollabDeps = {
    pending,
    loggedOf: () => opts.logged ?? ACTIVE,
    ...(opts.askOmit === true
      ? {}
      : {
          askOf: () =>
            ({
              ask: (request: {
                questions: readonly SpecAskQuestion[]
                agent?: unknown
              }) => {
                askCalls.push({
                  questions: request.questions,
                  agent: request.agent,
                })
                const answer = answerQueue.shift()
                if (opts.askRejects !== undefined)
                  return Promise.reject(opts.askRejects)
                if (answer === undefined)
                  throw new Error(
                    `ask 桩无预置应答（第 ${String(askCalls.length)} 次提问）`,
                  )
                return Promise.resolve(answer)
              },
            }) satisfies SpecAskFace,
        }),
    diag: (line, level) => diagCalls.push({ line, level }),
  }
  const tool = createTransitionSpecTool({ specs: specs as never, collab })
  const exec = {
    agent: { session },
    ...(opts.withConcludeTurn === false
      ? {}
      : { concludeTurn: () => concludeTurnCalls.push(1) }),
  } as unknown as SpecToolExecFace
  return {
    session,
    tool,
    exec,
    pending,
    specs,
    askCalls,
    concludeTurnCalls,
    diagCalls,
    run: (args: unknown) => tool.execute(args, exec) as Promise<unknown>,
  }
}
