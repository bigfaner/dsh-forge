// 装配级接线测试（roadmap-prompt-and-review-hint §二 装配层卡）：transition_spec 不经
// registerCollabTools，其协作状态读缝（S1 effectiveState 的 pending + loggedOf）与提问
// 通道缝（askOf）必须沿 createSpecTools → SpecToolDeps → assembleSpecToolFamily →
// registerSpecToolFamily 两层透传。本文件两断言面在未接线形态下必红：
//   ① 入参全集恰为 slug、to、note、user_granted（未接线前缺 user_granted）；
//   ② 经 specCordisPlugin 全装配后，协作状态下调用 transition_spec 能发起提问
//     （未接线前 collab 缝缺席 → 非协作态直通，零提问）。
// 写法照 plugins/spec/tests/collab/assembly-single-source.test.ts：替身仅在测试进程内
// 组合根替换（tools/sessionProjections/agents/systemPrompt/reflect 结构兼容桩）。
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { AskUserQuestionAnswer } from '@deepseek-ai/dsh-user-questions'
import specPlugin from '../../host/index.js'
import type { SpecHostContext } from '../../host/faces.js'
import {
  applyForgeSpecEvent,
  initForgeSpecState,
  type ForgeSpecState,
} from '../../host/collab/projection.js'
import { FORGE_SPEC_EVENT_TYPE } from '../../host/collab/projection.js'
import { toolExecFace } from '../support/index.js'

/** 微任务排空（投影 register 异步收口） */
const flush = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve))

/** 提问通道桩：记录每次 ask 的题目，按预置应答队列回放（官方 userQuestions.ask 同语义切片） */
function makeAskFace() {
  const asked: AskUserQuestionRequest[] = []
  const answerQueue: AskUserQuestionAnswer[] = []
  const face = {
    ask: async (request: AskUserQuestionRequest) => {
      asked.push(request)
      const answer = answerQueue.shift()
      if (answer === undefined)
        throw new Error(`ask 桩无预置应答（第 ${String(asked.length)} 次提问）`)
      return answer
    },
  }
  return { face, asked, answerQueue }
}

/** 会话桩：append 即事件日志（官方 session.append 同语义切片）；cwd 指向临时目录 */
function makeSession(cwd: string): Session {
  const log: { type: string; data: ForgeSpecState }[] = []
  const session = {
    header: { cwd },
    append(type: string, data: ForgeSpecState) {
      log.push({ type, data })
    },
    log,
  }
  return session as Session
}

/** 投影句柄桩：stateOf = 按该会话日志折叠 forge/spec 事件（官方投影同语义） */
function foldedStateOf(session: Session | undefined): ForgeSpecState {
  const events = (
    session as { log?: { type: string; data: ForgeSpecState }[] | undefined }
  ).log
  return (events ?? []).reduce(
    (state, event) => applyForgeSpecEvent(state, event),
    initForgeSpecState(),
  )
}

/** 测试侧组合根：cordis ctx 桩（ctx.get 现查供给 userQuestions 提问通道替身） */
function assemblyStub(askFace: ReturnType<typeof makeAskFace>['face']) {
  const registered: ToolDefinition[] = []
  const ctx = {
    systemPrompt: {
      section: () => () => {},
    },
    tools: {
      register: (definition: ToolDefinition) => {
        registered.push(definition)
        return () => {
          const at = registered.indexOf(definition)
          if (at >= 0) registered.splice(at, 1)
        }
      },
    },
    agents: { turnBoundaryOf: () => ({ openTurnStartSeq: null }) },
    sessionProjections: {
      register: async () => ({ stateOf: foldedStateOf }),
    },
    reflect: { provide: () => () => {} },
    get: (name: string) => (name === 'userQuestions' ? askFace : undefined),
    emit: () => {},
  }
  return { ctx: ctx as SpecHostContext, registered }
}

function findTool(
  tools: readonly ToolDefinition[],
  name: string,
): ToolDefinition {
  const tool = tools.find((t) => t.name === name)
  if (tool === undefined) throw new Error(`tool not registered: ${name}`)
  return tool
}

interface AskUserQuestionRequest {
  readonly questions: readonly { readonly id: string }[]
  readonly agent?: Agent
}

const CONFIRM_AGREE_ANSWER = {
  answers: [{ id: 'forge-transition-spec-confirm', selected: ['同意流转'] }],
}
const REVIEW_AUTO_ANSWER = {
  answers: [
    {
      id: 'forge-spec-review-dispatch',
      selected: ['派评审，评审方面按 spec 内容确定'],
    },
  ],
}

describe('transition_spec 装配接线（协作状态读缝 + 提问通道缝）', () => {
  it('入参全集恰为 slug、to、note、user_granted（required 仍为 slug、to）', () => {
    const ask = makeAskFace()
    const t = assemblyStub(ask.face)
    const dispose = specPlugin(t.ctx, {
      home: join(tmpdir(), 'spec-transition-wiring'),
      dbFile: ':memory:',
      diag: () => {},
    })
    try {
      const transition = findTool(t.registered, 'transition_spec')
      expect(Object.keys(transition.parameters.properties).sort()).toEqual([
        'note',
        'slug',
        'to',
        'user_granted',
      ])
      expect(transition.parameters.required).toEqual(['slug', 'to'])
    } finally {
      dispose()
    }
  })

  it('全装配后协作状态下调用 transition_spec：先流转确认再阶段问题，流转落库且 next 携带裁决', async () => {
    const ask = makeAskFace()
    ask.answerQueue.push(CONFIRM_AGREE_ANSWER, REVIEW_AUTO_ANSWER)
    const t = assemblyStub(ask.face)
    const cwd = join(tmpdir(), 'spec-transition-wiring-project')
    const session = makeSession(cwd)
    const exec = toolExecFace({
      agent: { id: SessionId('wiring-probe-agent'), session },
    })
    const dispose = specPlugin(t.ctx, {
      home: join(tmpdir(), 'spec-transition-wiring'),
      dbFile: ':memory:',
      diag: () => {},
    })
    try {
      await flush()
      const create = findTool(t.registered, 'create_spec')
      const enter = findTool(t.registered, 'enter_spec')
      const transition = findTool(t.registered, 'transition_spec')

      // 准备：draft spec + 进入协作状态
      const created = (await create.execute(
        {
          slug: 'wiring-probe',
          title: '接线探针',
          goals: [{ title: 'g1', acs: ['ac1'] }],
        },
        exec,
      )) as { spec: { slug: string } }
      expect(created.spec.slug).toBe('wiring-probe')
      const entered = (await enter.execute({}, exec)) as {
        ok: boolean
        active: boolean
      }
      expect(entered).toMatchObject({ ok: true, active: true })

      // 送审流转：协作态 → 提问通道被使用（未接线形态：collab 缝缺席 → 零提问 → 本断言红）
      const result = (await transition.execute(
        { slug: 'wiring-probe', to: 'awaiting_approval' },
        exec,
      )) as {
        spec: { specStatus: string }
        next?: { action?: string; hint?: string } | null
      }
      expect(ask.asked.length).toBe(2) // 流转确认 + 送审阶段问题
      expect(result.spec.specStatus).toBe('awaiting_approval')
      expect(result.next?.action).toBe('dispatch-review-auto')
      expect(typeof result.next?.hint).toBe('string')
      // 自动锚定装配接线（bug fe72ceb9）：确认同意的流转成功后，collabSeams.intent
      // 经 recordSpecIntent 把 forge/spec 意图写进会话日志（未接线形态 = 零事件，本断言红）
      const anchorEvents = session.log.filter(
        (entry) =>
          entry.type === FORGE_SPEC_EVENT_TYPE &&
          entry.data.active === true &&
          entry.data.slug === 'wiring-probe',
      )
      expect(anchorEvents).toHaveLength(1)
    } finally {
      dispose()
    }
  })

  it('锚定去重连带阶段（spec-stage-in-collab-event）：已锚同 slug 而阶段已流转 → 仍写锚点意图，事件带现查阶段', async () => {
    const ask = makeAskFace()
    ask.answerQueue.push(REVIEW_AUTO_ANSWER)
    const t = assemblyStub(ask.face)
    const cwd = join(tmpdir(), 'spec-transition-wiring-project3')
    const session = makeSession(cwd)
    const exec = toolExecFace({
      agent: { id: SessionId('stage-dedupe-agent'), session },
    })
    const dispose = specPlugin(t.ctx, {
      home: join(tmpdir(), 'spec-transition-wiring'),
      dbFile: ':memory:',
      diag: () => {},
    })
    try {
      await flush()
      const create = findTool(t.registered, 'create_spec')
      const enter = findTool(t.registered, 'enter_spec')
      const transition = findTool(t.registered, 'transition_spec')
      await create.execute(
        {
          slug: 'stage-dedupe-probe',
          title: '阶段去重探针',
          goals: [{ title: 'g1', acs: ['ac1'] }],
        },
        exec,
      )
      // 进入协作状态并锚到该 spec：锚点事件带落盘时点阶段快照（draft = 草稿）
      await enter.execute({ slug: 'stage-dedupe-probe' }, exec)
      const anchorEvents = () =>
        session.log.filter(
          (entry) =>
            entry.type === FORGE_SPEC_EVENT_TYPE &&
            entry.data.active === true &&
            entry.data.slug === 'stage-dedupe-probe',
        )
      expect(anchorEvents()).toHaveLength(1)
      expect(anchorEvents()[0].data.stage).toBe('草稿')

      // 送审流转（user_granted 声明豁免流转确认）：spec 进入 awaiting_approval，
      // 已锚同 slug 但阶段快照（草稿）≠ 现查（待评审）→ 不去重，写第二条锚点意图
      const result = (await transition.execute(
        {
          slug: 'stage-dedupe-probe',
          to: 'awaiting_approval',
          user_granted: true,
        },
        exec,
      )) as { spec: { specStatus: string } }
      expect(result.spec.specStatus).toBe('awaiting_approval')
      expect(anchorEvents()).toHaveLength(2)
      expect(anchorEvents()[1].data.stage).toBe('待评审')
    } finally {
      dispose()
    }
  })

  it('非协作态调用 transition_spec：行为与修订前一致——零提问、零 next 键', async () => {
    const ask = makeAskFace()
    const t = assemblyStub(ask.face)
    const cwd = join(tmpdir(), 'spec-transition-wiring-project2')
    const session = makeSession(cwd)
    const exec = toolExecFace({
      agent: { id: SessionId('plain-probe-agent'), session },
    })
    const dispose = specPlugin(t.ctx, {
      home: join(tmpdir(), 'spec-transition-wiring'),
      dbFile: ':memory:',
      diag: () => {},
    })
    try {
      await flush()
      const create = findTool(t.registered, 'create_spec')
      const transition = findTool(t.registered, 'transition_spec')
      const created = (await create.execute(
        {
          slug: 'plain-probe',
          title: '直通探针',
          goals: [{ title: 'g1', acs: ['ac1'] }],
        },
        exec,
      )) as { spec: { slug: string } }
      expect(created.spec.slug).toBe('plain-probe')
      const result = (await transition.execute(
        { slug: 'plain-probe', to: 'awaiting_approval' },
        exec,
      )) as { spec: { specStatus: string } }
      expect(ask.asked.length).toBe(0)
      expect('next' in result).toBe(false)
      expect(result.spec.specStatus).toBe('awaiting_approval')
    } finally {
      dispose()
    }
  })
})
