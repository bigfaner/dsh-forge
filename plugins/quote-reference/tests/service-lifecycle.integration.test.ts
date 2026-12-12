import { Context } from '@deepseek-ai/cordis'
import type {
  AgentContext,
  ISessions,
  SessionBinding,
  SessionEventSource,
  SessionEventWindow,
  SessionFace,
  SessionSnapshot,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type {
  ConversationController,
  IConversation,
  InputState,
  InsertReferenceRequest,
  SessionInput,
  SessionInputResolver,
  SubmitOutcome,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {
  InputTriggerSource,
  InputTriggerServiceContract,
} from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import { SLASH_INPUT_INSERT_REFERENCE_EVENT } from '@dsh-forge/lib-ui/plugin-events'
import { describe, expect, it } from 'vitest'
import quoteReferenceClient, {
  wireQuoteReferenceServices,
} from '../src/client/index.js'
import {
  createQuoteReferenceSource,
  quoteReferenceInsertOf,
} from '../src/client/quote-source.js'
import { insertReferenceAtTail } from '../src/client/selection-menu.js'

const FIBER_STATE_PENDING = 0
const FIBER_STATE_ACTIVE = 2

type SessionIdOf = SessionBinding['sessionId']

const sessionIdOf = (id: string): SessionIdOf => id as SessionIdOf

const unused = (): never => {
  throw new Error('test fixture: 官方面成员未被 quote-reference 消费')
}

function bindingCtxOf(): AgentContext {
  return new Context().extend() as AgentContext
}

function emptySessions(): ISessions {
  return {
    list: {
      getSnapshot: () => ({
        ids: [],
        byId: {},
        phase: 'ready',
        projectionsBySession: {},
      }),
      subscribe: () => () => undefined,
    },
    retain: unused,
    using: unused,
    retainInfo: unused,
    searchResultLimit: 20,
    create: unused,
    subagentAddress: () => undefined,
    refreshProjections: unused,
    refresh: unused,
    search: unused,
    fork: unused,
    scope: () => undefined,
    scopeOf: () => undefined,
    sessionOf: () => undefined,
    binding: () => undefined,
  }
}

function sessionsWithBindingOf(
  bindings: ReadonlyMap<string, AgentContext>,
): ISessions {
  return {
    ...emptySessions(),
    binding: (sessionId) => {
      const actx = bindings.get(String(sessionId))
      if (actx === undefined) return undefined
      return {
        sessionId: sessionIdOf(String(sessionId)),
        session: sessionFaceOf(String(sessionId)),
        eventSource: eventSourceOf(),
        ctx: actx,
      }
    },
  }
}

function sessionFaceOf(id: string): SessionFace {
  const snapshot: SessionSnapshot = {
    sessionId: sessionIdOf(id),
    pendingSubmissions: [],
    running: false,
    subagent: null,
    removed: false,
    openState: 'open',
    openError: null,
    hasMore: false,
    historyWasPartial: false,
    loadingOlder: false,
    historyLoadStatus: 'idle',
    promptError: null,
    blank: false,
    lastAgentError: null,
    promptAttempted: false,
    awaitingFirstTurn: false,
  }
  return {
    sessionId: sessionIdOf(id),
    projections: { faceOf: unused },
    beginSubmission: unused,
    prompt: unused,
    readAttachment: unused,
    updateQueue: unused,
    cancel: unused,
    rename: unused,
    loadOlder: unused,
    consumeOlder: () => false,
    loadThrough: unused,
    command: unused,
    getSnapshot: () => snapshot,
    subscribe: () => () => undefined,
  }
}

function eventSourceOf(): SessionEventSource {
  return {
    getSnapshot: (): SessionEventWindow => ({
      entries: [],
      hasMore: false,
      revision: 1,
      change: { kind: 'replace', entries: [] },
    }),
    subscribe: () => () => undefined,
  }
}

function sessionInputOf(draft: string, draftRev: number): SessionInput {
  const state: InputState = {
    draft,
    attachmentIds: [],
    draftRev,
    phase: 'plain',
    occurrences: [],
    queue: [],
  }
  return {
    beginCommand: () => false,
    insertReference: () => false,
    insertQuote: () => false,
    setDraft: () => undefined,
    addAttachments: () => false,
    removeAttachment: () => false,
    pruneAttachments: () => undefined,
    submit: () => undefined,
    notify: () => undefined,
    focus: () => undefined,
    state: {
      getSnapshot: () => state,
      subscribe: () => () => undefined,
      update: unused,
      set: unused,
    },
  }
}

function sendSessionRecording(
  sends: { text: string }[],
): ConversationController['sendSession'] {
  const outcome: SubmitOutcome = { kind: 'success' }
  return async (_session, text, _attachmentIds, _mode) => {
    sends.push({ text })
    return outcome
  }
}

function conversationFixtureOf(
  input: SessionInputResolver,
  sendSession: ConversationController['sendSession'],
): IConversation & { sendSession: ConversationController['sendSession'] } {
  return {
    input,
    blocks: {
      set: () => undefined,
      storeFor: () => ({
        getSnapshot: () => undefined,
        subscribe: () => () => undefined,
        update: unused,
        set: unused,
      }),
      forget: () => undefined,
    },
    send: unused,
    updateQueue: unused,
    cancel: unused,
    loadOlder: unused,
    sendSession,
  }
}

function inputTriggersFixtureOf(
  registered: InputTriggerSource[],
): InputTriggerServiceContract {
  return {
    registerSource: (source) => {
      registered.push(source)
      return () => {
        const index = registered.indexOf(source)
        if (index >= 0) registered.splice(index, 1)
      }
    },
    sessionOf: unused,
  }
}

describe('quoteReferenceClient 静态 inject 装载语义（真实 cordis Context）', () => {
  it('default 导出即插件本体：静态 inject 声明 sessions、apply 为组合入口', () => {
    expect(quoteReferenceClient.inject).toEqual(['sessions'])
    expect(quoteReferenceClient.apply).toBeTypeOf('function')
  })

  it('sessions 未提供 = PENDING 挂起不激活；provide 后自动激活并装配（conversation wrap + inputTriggers 注册），卸载注销', async () => {
    const ctx = new Context()
    const registered: InputTriggerSource[] = []
    const sends: { text: string }[] = []
    const conversation = conversationFixtureOf(
      { for: () => sessionInputOf('', 0), requestDraftInitialization: unused },
      sendSessionRecording(sends),
    )
    ctx.provide('conversation', conversation)
    ctx.provide('inputTriggers', inputTriggersFixtureOf(registered))
    const originalSend = conversation.sendSession
    const fiber = ctx.plugin(quoteReferenceClient)
    expect(fiber.state).toBe(FIBER_STATE_PENDING)
    const sessions = emptySessions()
    ctx.provide('sessions', sessions)
    await fiber
    expect(fiber.state).toBe(FIBER_STATE_ACTIVE)
    expect(ctx.get('sessions', false)).toBe(sessions)
    expect(conversation.sendSession).not.toBe(originalSend)
    expect(registered.map((source) => source.name)).toEqual(['quote'])
    await fiber.dispose()
    expect(registered).toEqual([])
  })
})

describe('可降级服务 ctx.get 类型化取法（真实 cordis Context）', () => {
  it('conversation 在场：sendSession 方法 wrap 归一化相邻 quote 块空行，无 quote 块文本原样透传', async () => {
    const ctx = new Context()
    const sends: { text: string }[] = []
    const conversation = conversationFixtureOf(
      { for: () => sessionInputOf('', 0), requestDraftInitialization: unused },
      sendSessionRecording(sends),
    )
    ctx.provide('conversation', conversation)
    const originalSend = conversation.sendSession
    wireQuoteReferenceServices(ctx, createQuoteReferenceSource())
    expect(conversation.sendSession).not.toBe(originalSend)
    await conversation.sendSession(
      sessionFaceOf('s-1'),
      '前文\n\n<quote id="quote:q-1">\n全文\n</quote>\n\n\n\n后文',
      [],
      'queue',
    )
    expect(sends.map((send) => send.text)).toEqual([
      '前文\n\n<quote id="quote:q-1">\n全文\n</quote>\n\n后文',
    ])
    await conversation.sendSession(
      sessionFaceOf('s-1'),
      '普通文本\n\n无引用块',
      [],
      'queue',
    )
    expect(sends[1]?.text).toBe('普通文本\n\n无引用块')
  })

  it('inputTriggers 在场：quoteSource 经 ctx.get 注册进名册（registerSource 收到 quote 源）', () => {
    const ctx = new Context()
    const registered: InputTriggerSource[] = []
    const inputTriggers = inputTriggersFixtureOf(registered)
    ctx.provide('inputTriggers', inputTriggers)
    expect(ctx.get('inputTriggers', false)).toBe(inputTriggers)
    wireQuoteReferenceServices(ctx, createQuoteReferenceSource())
    expect(registered).toHaveLength(1)
    expect(registered[0]?.name).toBe('quote')
    expect(registered[0]?.trigger).toBe('@')
  })

  it('conversation 在场：引用插入消费点经 ctx.get(conversation).input.for(actx) 取输入面并经官方 scoped bail 事件写入引用', () => {
    const ctx = new Context()
    const received: InsertReferenceRequest[] = []
    const actx = bindingCtxOf()
    actx.on(SLASH_INPUT_INSERT_REFERENCE_EVENT, (request) => {
      received.push(request)
      return true
    })
    ctx.provide('sessions', sessionsWithBindingOf(new Map([['s-1', actx]])))
    const conversation = conversationFixtureOf(
      {
        for: (scoped) => sessionInputOf('/fix ', scoped === actx ? 3 : 0),
        requestDraftInitialization: unused,
      },
      sendSessionRecording([]),
    )
    ctx.provide('conversation', conversation)
    const reference = quoteReferenceInsertOf({ id: 'q-1', summary: '摘要' })
    const applied = insertReferenceAtTail(
      {
        sessions: { binding: (sessionId) => ctx.sessions.binding(sessionId) },
        conversation: {
          input: {
            for: (bindingCtx) =>
              ctx.get('conversation', false)?.input.for(bindingCtx),
          },
        },
      },
      's-1',
      reference,
    )
    expect(applied).toBe(true)
    expect(received).toEqual([
      {
        reference,
        span: { start: 5, end: 5, draftRev: 3 },
      },
    ])
  })
})
