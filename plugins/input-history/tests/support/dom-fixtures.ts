import { Context } from '@deepseek-ai/cordis'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {
  AgentContext,
  ISessions,
  SessionBinding,
  SessionEventLikeEntry,
  SessionEventSource,
  SessionEventWindow,
  SessionFace,
  SessionListState,
  SessionSnapshot,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type {
  IConversation,
  SessionInput,
  SessionInputResolver,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {
  InputTriggerController,
  InputTriggerServiceContract,
} from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import type { MenuState } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import type {
  ForgeComposerDomKeyEvent,
  ForgeComposerDomNode,
  ForgeComposerEventTarget,
  ForgeComposerMenuDocument,
} from '../../src/client/composer-keys.js'

type SessionIdOf = SessionBinding['sessionId']

const sessionIdOf = (id: string): SessionIdOf => id as SessionIdOf

const unused = (): never => {
  throw new Error('test fixture: 官方面成员未被 input-history 消费')
}

interface LexicalEditorMarker {}

interface LexicalEditableNode extends ForgeComposerDomNode {
  readonly __lexicalEditor: LexicalEditorMarker
}

const lexicalEditableNode: LexicalEditableNode = {
  __lexicalEditor: {},
  closest: () => null,
}

export function editableTarget(): ForgeComposerDomNode {
  const node: LexicalEditableNode = {
    __lexicalEditor: {},
    closest: (selectors: string) =>
      selectors === '[contenteditable="true"]' ? lexicalEditableNode : null,
  }
  return node
}

export function plainTarget(): ForgeComposerDomNode {
  return { closest: () => null }
}

export interface FakeComposerDoc
  extends ForgeComposerEventTarget,
    ForgeComposerMenuDocument {
  dispatch(key: string, target: ForgeComposerDomNode): { prevented: boolean }
}

export function fakeDoc(): FakeComposerDoc {
  let listener: ((event: ForgeComposerDomKeyEvent) => void) | undefined
  const target: ForgeComposerEventTarget = {
    addEventListener: (_type, l) => {
      listener = l
    },
    removeEventListener: () => {
      listener = undefined
    },
  }
  return Object.assign(target, {
    dispatch(
      key: string,
      eventTarget: ForgeComposerDomNode,
    ): {
      prevented: boolean
    } {
      const event = { prevented: false }
      listener?.({
        key,
        target: eventTarget,
        preventDefault: () => {
          event.prevented = true
        },
        stopImmediatePropagation: () => {},
      })
      return event
    },
    querySelectorAll: () => undefined,
  })
}

export function emptyContext(): ClientContext {
  return new Context()
}

export function setComposerDocument(doc: FakeComposerDoc | undefined): void {
  ;(
    globalThis as {
      document?: ForgeComposerMenuDocument & ForgeComposerEventTarget
    }
  ).document = doc
}

type SessionUserMessageEvent = Extract<
  Extract<SessionEventLikeEntry, { type: 'event' }>['event'],
  { type: 'user/message' }
>

type SessionTurnStartEvent = Extract<
  Extract<SessionEventLikeEntry, { type: 'event' }>['event'],
  { type: 'turn/start' }
>

export interface FixtureMessage {
  readonly seq: number
  readonly text: string
}

export function userMessageEvent({
  seq,
  text,
}: FixtureMessage): SessionEventLikeEntry {
  const event: SessionUserMessageEvent = {
    type: 'user/message',
    seq: seq as SessionUserMessageEvent['seq'],
    time: 0,
    surfaceOp: 'append',
    data: {
      id: `seq-${seq}` as SessionUserMessageEvent['data']['id'],
      content: [{ type: 'text', text }],
      source: { kind: 'user' },
      role: 'user',
    },
  }
  return { type: 'event', event }
}

export function turnStartEvent(
  seq: number,
  turn: number,
): SessionEventLikeEntry {
  const event: SessionTurnStartEvent = {
    type: 'turn/start',
    seq: seq as SessionTurnStartEvent['seq'],
    time: 0,
    data: { turn },
  }
  return { type: 'event', event }
}

export class FixtureEventSource implements SessionEventSource {
  readonly releaseCount = { count: 0 }
  private readonly listeners = new Set<() => void>()
  constructor(private readonly window: readonly SessionEventLikeEntry[]) {}
  getSnapshot(): SessionEventWindow {
    const entries = this.window
    return {
      entries,
      hasMore: false,
      revision: 1,
      change: { kind: 'replace', entries },
    }
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
      this.releaseCount.count += 1
    }
  }
  publish(): void {
    for (const listener of this.listeners) listener()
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

function sessionInputOf(
  drafts: Map<string, string>,
  key: string,
): SessionInput {
  return {
    beginCommand: () => false,
    insertReference: () => false,
    insertQuote: () => false,
    setDraft: (text: string) => {
      drafts.set(key, text)
    },
    addAttachments: () => false,
    removeAttachment: () => false,
    pruneAttachments: () => undefined,
    submit: () => undefined,
    notify: () => undefined,
    focus: () => undefined,
    state: {
      getSnapshot: () => ({
        draft: drafts.get(key) ?? '',
        attachmentIds: [],
        draftRev: 0,
        phase: 'plain',
        occurrences: [],
        queue: [],
      }),
      subscribe: () => () => undefined,
      update: unused,
      set: unused,
    },
  }
}

export function conversationOf(
  drafts: Map<string, string>,
  scopeIdByCtx: Map<AgentContext, string>,
): IConversation {
  const input: SessionInputResolver = {
    for: (actx) => sessionInputOf(drafts, scopeIdByCtx.get(actx) ?? ''),
    requestDraftInitialization: unused,
  }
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
  }
}

interface TriggerSessionFixture {
  readonly menu: { getSnapshot(): MenuState }
  readonly launcher: InputTriggerController['launcher']
}

interface InputTriggersFixture {
  registerSource: InputTriggerServiceContract['registerSource']
  sessionOf(actx: ClientContext): TriggerSessionFixture
}

export const closedMenuState: MenuState = {
  open: false,
  hit: null,
  generation: 0,
  groups: [],
  highlight: null,
}

export const openMenuState: MenuState = {
  open: true,
  hit: null,
  generation: 1,
  groups: [],
  highlight: null,
}

function triggerSessionOf(
  launcherSnapshot: string | null,
  menuState: MenuState,
): TriggerSessionFixture {
  return {
    menu: { getSnapshot: () => menuState },
    launcher: {
      getSnapshot: () => launcherSnapshot,
      subscribe: () => () => undefined,
      update: unused,
      set: unused,
    },
  }
}

export function menuTriggersFixtureOf(
  menuState: () => MenuState,
  launcherSnapshot: () => string | null,
): InputTriggersFixture {
  return {
    registerSource: () => () => undefined,
    sessionOf: () => triggerSessionOf(launcherSnapshot(), menuState()),
  }
}

export interface GuardContextOptions {
  readonly launcherSnapshot?: string | null
  readonly menuOpen?: boolean
  readonly sessionOfThrows?: boolean
}

export function guardContext(options: GuardContextOptions = {}): ClientContext {
  const ctx = new Context()
  const scopeCtx = ctx.extend() as AgentContext
  const scopeIdByCtx = new Map<AgentContext, string>([[scopeCtx, 's1']])
  const sessions: ISessions = {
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
    binding: () => ({
      sessionId: sessionIdOf('s1'),
      session: sessionFaceOf('s1'),
      eventSource: new FixtureEventSource([]),
      ctx: scopeCtx,
    }),
  }
  const inputTriggers: InputTriggersFixture = {
    registerSource: () => () => undefined,
    sessionOf:
      options.sessionOfThrows === true
        ? () => {
            throw new Error('slash.sessionOf requires a retained Session scope')
          }
        : (actx) =>
            triggerSessionOf(
              scopeIdByCtx.get(actx) === 's1'
                ? (options.launcherSnapshot ?? null)
                : null,
              (options.menuOpen ?? false) ? openMenuState : closedMenuState,
            ),
  }
  ctx.provide('sessions', sessions)
  ctx.provide('inputTriggers', inputTriggers)
  return ctx
}

export function emptySessions(): ISessions {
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

export interface InputHistoryWorldOptions {
  readonly withConversation?: boolean
  readonly withTriggers?: boolean
}

export interface InputHistoryWorld {
  readonly ctx: ClientContext
  readonly doc: FakeComposerDoc
  readonly drafts: Map<string, string>
  readonly listListeners: (() => void)[]
  setBinding(
    id: string,
    messages: readonly FixtureMessage[],
  ): FixtureEventSource
  setRetained(id: string, mainView: number): void
  notifyList(): void
}

export function inputHistoryWorld(
  options: InputHistoryWorldOptions = {},
): InputHistoryWorld {
  const ctx = new Context()
  const doc = fakeDoc()
  const drafts = new Map<string, string>()
  const listListeners: (() => void)[] = []
  const bindings = new Map<
    string,
    { binding: SessionBinding; source: FixtureEventSource }
  >()
  const scopeIdByCtx = new Map<AgentContext, string>()
  const byId: SessionListState['byId'] = {}

  const setBinding = (
    id: string,
    messages: readonly FixtureMessage[],
  ): FixtureEventSource => {
    const source = new FixtureEventSource(messages.map(userMessageEvent))
    let scopeCtx = [...scopeIdByCtx.entries()].find(
      ([, scopeId]) => scopeId === id,
    )?.[0]
    if (scopeCtx === undefined) {
      scopeCtx = ctx.extend() as AgentContext
      scopeIdByCtx.set(scopeCtx, id)
    }
    bindings.set(id, {
      binding: {
        sessionId: sessionIdOf(id),
        session: sessionFaceOf(id),
        eventSource: source,
        ctx: scopeCtx,
      },
      source,
    })
    return source
  }

  const setRetained = (id: string, mainView: number): void => {
    byId[sessionIdOf(id)] = {
      id: sessionIdOf(id),
      displayTitle: id,
      running: false,
      retainedBy: { mainView },
      blank: false,
      updatedAt: 0,
    }
  }

  const sessions: ISessions = {
    list: {
      getSnapshot: () => ({
        ids: [...bindings.keys()].map(sessionIdOf),
        byId,
        phase: 'ready',
        projectionsBySession: {},
      }),
      subscribe: (listener: () => void) => {
        listListeners.push(listener)
        return () => {
          const index = listListeners.indexOf(listener)
          if (index >= 0) listListeners.splice(index, 1)
        }
      },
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
    binding: (id) => bindings.get(String(id))?.binding,
  }
  ctx.provide('sessions', sessions)
  if (options.withConversation !== false)
    ctx.provide('conversation', conversationOf(drafts, scopeIdByCtx))
  if (options.withTriggers !== false)
    ctx.provide('inputTriggers', {
      registerSource: () => () => undefined,
      sessionOf: (actx) =>
        triggerSessionOf(
          scopeIdByCtx.get(actx) === 'menu-open' ? 'command' : null,
          scopeIdByCtx.get(actx) === 'menu-open'
            ? openMenuState
            : closedMenuState,
        ),
    } satisfies InputTriggersFixture)

  setComposerDocument(doc)

  return {
    ctx,
    doc,
    drafts,
    listListeners,
    setBinding,
    setRetained,
    notifyList: () => {
      for (const listener of listListeners.slice()) listener()
    },
  }
}

export function fixtureBinding(
  eventSource: SessionEventSource,
): SessionBinding {
  return {
    sessionId: sessionIdOf('s1'),
    session: sessionFaceOf('s1'),
    eventSource,
    ctx: new Context().extend() as AgentContext,
  }
}
