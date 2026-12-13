// transition/exit 工具确认分支共享夹具：ask 队列回放、specs 服务切片替身、官方取消错误
// 同形替身与 transition_spec 组合根（替身仅在测试进程内组合根装配——AGENTS 测试边界）。
import { SessionId } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ToolDefinition, ToolRunContext } from '@deepseek-ai/dsh-tools'
import type { AskUserQuestionAnswer } from '@deepseek-ai/dsh-user-questions'
import type { DiagLevel } from '@dsh-forge/lib-diag'
import {
  PendingSpecIntents,
  type AskFailureCause,
  type SpecIntentDeps,
} from '../../host/collab/pending.js'
import type { ForgeSpecState } from '../../host/collab/projection.js'
import {
  REVIEW_DISPATCH_OPTIONS,
  REVIEW_DISPATCH_QUESTION_ID,
  type StageNext,
} from '../../host/collab/stage-questions.js'
import type { ForgeSpecsService } from '../../host/domain/specs/service.js'
import type { SpecRow, SpecStatus } from '../../host/db/row-types.js'
import type { SpecAskFace, SpecAskQuestion } from '../../host/faces.js'
import {
  createTransitionSpecTool,
  type TransitionSpecCollabDeps,
} from '../../host/tools/transition-spec.js'
import { createExecSession, toolExecFace } from './exec.js'

/** 官方取消错误形态的结构替身（UserQuestionError：code 承载 ASK_CANCELLED） */
export class AskCancelledStub extends Error {
  readonly code = 'ASK_CANCELLED'
  constructor() {
    super('ask cancelled by user')
    this.name = 'UserQuestionError'
  }
}

export const TRANSITION_AGREE_LABEL = '同意流转'

export const TRANSITION_CONFIRM_ID = 'forge-transition-spec-confirm'

/** 送审阶段问题自动应答（确认同意后第二次提问的回放项） */
export const REVIEW_AUTO_ANSWER: AskUserQuestionAnswer = {
  answers: [
    {
      id: REVIEW_DISPATCH_QUESTION_ID,
      selected: [REVIEW_DISPATCH_OPTIONS.AUTO],
    },
  ],
}

export interface AskCall {
  readonly questions: readonly SpecAskQuestion[]
  readonly agent?: Agent
}

export interface AskQueueOptions {
  readonly answers?: readonly AskUserQuestionAnswer[]
  readonly reject?: AskFailureCause
  readonly rejectAt?: number
}

export interface AskQueueFace {
  readonly face: SpecAskFace
  readonly calls: AskCall[]
}

export function makeAskQueueFace(opts: AskQueueOptions = {}): AskQueueFace {
  const calls: AskCall[] = []
  const queue = [...(opts.answers ?? [])]
  const face: SpecAskFace = {
    ask: async (request) => {
      calls.push({ questions: request.questions, agent: request.agent })
      const answer = queue.shift()
      const reject =
        opts.rejectAt === undefined
          ? opts.reject
          : calls.length === opts.rejectAt
            ? (opts.reject ?? new AskCancelledStub())
            : undefined
      if (reject !== undefined) throw reject
      if (answer === undefined)
        throw new Error(`ask 桩无预置应答（第 ${String(calls.length)} 次提问）`)
      return answer
    },
  }
  return { face, calls }
}

export function transitionRowOf(status: SpecStatus): SpecRow {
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

export interface TransitionSpecsStub {
  readonly calls: Array<{ readonly slug: string; readonly to: SpecStatus }>
  readonly specs: Pick<ForgeSpecsService, 'getSpec' | 'transitionSpec'>
}

export function makeTransitionSpecsStub(from: SpecStatus): TransitionSpecsStub {
  const calls: TransitionSpecsStub['calls'] = []
  const specs: Pick<ForgeSpecsService, 'getSpec' | 'transitionSpec'> = {
    getSpec: () => ({
      spec: transitionRowOf(from),
      goals: [],
      doc: undefined,
      transitions: [],
    }),
    transitionSpec: (i) => {
      calls.push({ slug: i.slug, to: i.to })
      return transitionRowOf(i.to)
    },
  }
  return { specs, calls }
}

export interface TransitionRunArgs {
  readonly slug: string
  readonly to: SpecStatus
  readonly note?: string
  readonly user_granted?: boolean
}

export interface TransitionSpecOutcome {
  readonly spec: SpecRow
  readonly next?: StageNext | null
  readonly notice?: string
  readonly from_status?: string
  readonly unreached_target?: SpecStatus
}

export type TransitionSpecInfoFace = NonNullable<
  TransitionSpecCollabDeps['specInfoOf']
>

export interface TransitionSpecFixture {
  readonly session: Session
  readonly tool: ToolDefinition
  readonly exec: ToolRunContext
  readonly pending: PendingSpecIntents
  readonly specs: TransitionSpecsStub
  readonly askCalls: AskCall[]
  readonly concludeTurnCalls: number[]
  readonly diagCalls: Array<{
    readonly line: string
    readonly level?: DiagLevel
  }>
  run(args: TransitionRunArgs): Promise<TransitionSpecOutcome>
}

export interface TransitionFixtureOptions {
  readonly logged?: ForgeSpecState
  readonly loggedOf?: () => ForgeSpecState
  readonly from?: SpecStatus
  readonly answers?: readonly AskUserQuestionAnswer[]
  readonly askRejects?: AskFailureCause
  readonly rejectAt?: number
  readonly askOmit?: boolean
  readonly withConcludeTurn?: boolean
  readonly specInfoOf?: TransitionSpecInfoFace
  readonly intent?: Omit<SpecIntentDeps, 'pending'>
}

export function makeTransitionSpecFixture(
  opts: TransitionFixtureOptions = {},
): TransitionSpecFixture {
  const session = createExecSession('transition-probe', {
    cwd: 'Z:\\probe\\project',
  })
  const ask = makeAskQueueFace({
    answers: opts.answers,
    reject: opts.askRejects,
    rejectAt: opts.rejectAt,
  })
  const concludeTurnCalls: number[] = []
  const diagCalls: TransitionSpecFixture['diagCalls'] = []
  const specs = makeTransitionSpecsStub(opts.from ?? 'draft')
  const pending = new PendingSpecIntents()
  const collab: TransitionSpecCollabDeps = {
    pending,
    loggedOf:
      opts.loggedOf ?? (() => opts.logged ?? { active: true, slug: 'probe' }),
    askOf:
      opts.askOmit === true
        ? () => undefined
        : (): SpecAskFace => ask.face,
    ...(opts.specInfoOf !== undefined ? { specInfoOf: opts.specInfoOf } : {}),
    ...(opts.intent !== undefined
      ? { intent: { ...opts.intent, pending } }
      : {}),
    diag: (line, level) => diagCalls.push({ line, level }),
  }
  const tool = createTransitionSpecTool({
    specs: specs.specs as ForgeSpecsService,
    collab,
  })
  const exec = toolExecFace({
    agent: { id: SessionId('transition-probe-agent'), session },
  })
  if (opts.withConcludeTurn === false)
    delete (exec as { concludeTurn?: () => void }).concludeTurn
  else
    exec.concludeTurn = () => {
      concludeTurnCalls.push(1)
    }
  return {
    session,
    tool,
    exec,
    pending,
    specs,
    askCalls: ask.calls,
    concludeTurnCalls,
    diagCalls,
    run: (args) => tool.execute(args, exec) as Promise<TransitionSpecOutcome>,
  }
}
