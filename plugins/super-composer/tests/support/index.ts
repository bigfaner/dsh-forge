// super-composer 包内共享测试夹具：官方类型窄面替身 + 真实 cordis ctx 桩。
import { Context } from '@deepseek-ai/cordis'
import { Window } from 'happy-dom'
import type { ReactNode } from 'react'
import {
  type InputTriggerCandidate,
  type InputTriggerController,
  type InputTriggerServiceContract,
  type MenuState,
} from '@deepseek-ai/dsh-client-ui-input-trigger/client'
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
  SessionSummary,
} from '@deepseek-ai/dsh-api-session-controller/client'

export type SessionIdLike = Parameters<ISessions['binding']>[0]
export function sessionIdOf(id: string): SessionIdLike {
  return id as SessionIdLike
}

type DurableEventOf = Extract<SessionEventLikeEntry, { type: 'event' }>['event']
export type SessionSeqLike = DurableEventOf['seq']
export function seqOf(seq: number): SessionSeqLike {
  return seq as SessionSeqLike
}
import type {
  ISidebarRight,
  SidebarRightTarget,
} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {
  ObservableSnapshot,
  SnapshotStore,
} from '@deepseek-ai/dsh-client-store'
import type {
  InputState,
  InsertReferenceRequest,
  InsertTextRequest,
  SessionInput,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { LlmAttemptId, MessageId } from '@deepseek-ai/dsh-llm/brand'
import type { DataFaceServices } from '../../ui/data-face.js'
import type { Occurrence } from '../../ui/official-input/contract/draft-editor.js'
import type { FullscreenTracker } from '../../ui/fullscreen.js'
import type { DocumentActivityTracker } from '../../ui/document-activity.js'
import type { FactoryBridgeEntryProps } from '../../ui/factory-bridge.js'

function unimplemented(): never {
  throw new Error('测试替身未实现该方法')
}

export function storeOf<T>(initial: T): SnapshotStore<T> {
  let snapshot = initial
  const listeners = new Set<() => void>()
  const store: SnapshotStore<T> = {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    set(next) {
      snapshot = next
      for (const listener of Array.from(listeners)) listener()
    },
    update(mutator) {
      const draft = structuredClone(snapshot)
      mutator(draft)
      store.set(draft)
    },
  }
  return store
}

export function sessionListStateOf(
  byId: Record<string, SessionSummary>,
): SessionListState {
  return {
    ids: Object.keys(byId).map(sessionIdOf),
    byId,
    phase: 'ready',
    projectionsBySession: {},
  }
}

export function sessionSummaryOf(
  id: string,
  overrides: Partial<SessionSummary> = {},
): SessionSummary {
  return {
    id: sessionIdOf(id),
    displayTitle: '',
    running: false,
    retainedBy: {},
    blank: false,
    updatedAt: 0,
    ...overrides,
  }
}

export function sessionListOf(
  byId: Record<string, SessionSummary>,
): SnapshotStore<SessionListState> {
  return storeOf(sessionListStateOf(byId))
}

function sessionSnapshotOf(sessionId: string): SessionSnapshot {
  return {
    sessionId: sessionIdOf(sessionId),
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
}

export function sessionFaceOf(
  options: {
    sessionId?: string
    loadOlder?: () => Promise<void>
  } = {},
): SessionFace {
  const sessionId = options.sessionId ?? 's-1'
  const snapshot = sessionSnapshotOf(sessionId)
  return {
    sessionId: sessionIdOf(sessionId),
    getSnapshot: () => snapshot,
    subscribe: () => () => undefined,
    projections: {
      faceOf: () => unimplemented(),
    },
    beginSubmission: () => unimplemented(),
    prompt: () => unimplemented(),
    readAttachment: () => unimplemented(),
    updateQueue: () => unimplemented(),
    cancel: () => unimplemented(),
    rename: () => unimplemented(),
    loadOlder: options.loadOlder ?? (() => unimplemented()),
    consumeOlder: () => false,
    loadThrough: () => unimplemented(),
    command: () => unimplemented(),
  }
}

export function eventWindowOf(
  entries: readonly SessionEventLikeEntry[],
  hasMore = false,
): SnapshotStore<SessionEventWindow> {
  let revision = 0
  const store = storeOf<SessionEventWindow>({
    entries,
    hasMore,
    revision,
    change: { kind: 'replace', entries },
  })
  const baseSet = store.set
  store.set = (next) => {
    revision += 1
    baseSet({
      ...next,
      revision,
      change: { kind: 'replace', entries: next.entries },
    })
  }
  return store
}

export function setEventWindow(
  store: SnapshotStore<SessionEventWindow>,
  entries: readonly SessionEventLikeEntry[],
  hasMore = false,
): void {
  store.set({
    entries,
    hasMore,
    revision: 0,
    change: { kind: 'replace', entries },
  })
}

export function eventSourceOf(
  entries: readonly SessionEventLikeEntry[],
): SessionEventSource {
  const window = eventWindowOf(entries)
  return {
    getSnapshot: window.getSnapshot,
    subscribe: () => () => undefined,
  }
}

export function textBlockOf(text: string): ContentBlock {
  return { type: 'text', text }
}

export function userMessageEventOf(fields: {
  seq: number
  id: string
  text: string
  time?: number
}): SessionEventLikeEntry {
  return {
    type: 'event',
    event: {
      type: 'user/message',
      seq: seqOf(fields.seq),
      time: fields.time ?? 0,
      surfaceOp: 'append',
      data: {
        id: MessageId(fields.id),
        content: [textBlockOf(fields.text)],
        source: { kind: 'user' },
        role: 'user',
      },
    },
  }
}

export function assistantMessageEventOf(fields: {
  seq: number
  turn: number
  step: number
  id: string
  text: string
  time?: number
}): SessionEventLikeEntry {
  return {
    type: 'event',
    event: {
      type: 'assistant/message',
      seq: seqOf(fields.seq),
      time: fields.time ?? 0,
      surfaceOp: 'append',
      data: {
        turn: fields.turn,
        step: fields.step,
        stream: [],
        message: {
          id: MessageId(fields.id),
          content: [textBlockOf(fields.text)],
          source: { kind: 'model', provider: 'stub', model: 'stub' },
          role: 'assistant',
        },
      },
    },
  }
}

export function liveChunkEntryOf(fields: {
  seq: number
  attemptId: string
  turn: number
  step: number
  text: string
  time?: number
}): SessionEventLikeEntry {
  return {
    type: 'transient',
    event: {
      type: 'assistant/live-chunk',
      seq: fields.seq,
      time: fields.time ?? 0,
      data: {
        attemptId: LlmAttemptId(fields.attemptId),
        turn: fields.turn,
        step: fields.step,
        chunk: { type: 'text-delta', index: 0, text: fields.text },
      },
    },
  }
}

export function turnStartEntryOf(
  seq: number,
  turn: number,
): SessionEventLikeEntry {
  return {
    type: 'event',
    event: { type: 'turn/start', seq: seqOf(seq), time: 0, data: { turn } },
  }
}

export function bindingOf(options: {
  sessionId?: string
  actx?: Context
  eventSource?: SessionEventSource
  loadOlder?: () => Promise<void>
}): SessionBinding {
  return {
    sessionId: sessionIdOf(options.sessionId ?? 's-1'),
    session: sessionFaceOf({
      sessionId: options.sessionId,
      loadOlder: options.loadOlder,
    }),
    eventSource: options.eventSource ?? eventSourceOf([]),
    ctx: (options.actx ?? {}) as AgentContext,
  }
}

export function sessionsOf(
  options: {
    byId?: Record<string, SessionSummary>
    binding?: SessionBinding | ((id: string) => SessionBinding | undefined)
    list?: ObservableSnapshot<SessionListState>
  } = {},
): ISessions {
  const list = options.list ?? sessionListOf(options.byId ?? {})
  const bindingOption = options.binding
  const binding: (id: string) => SessionBinding | undefined =
    bindingOption === undefined
      ? () => undefined
      : typeof bindingOption === 'function'
        ? bindingOption
        : () => bindingOption
  return {
    list,
    retain: () => unimplemented(),
    using: () => unimplemented(),
    retainInfo: () => unimplemented(),
    searchResultLimit: 20,
    create: () => unimplemented(),
    subagentAddress: () => undefined,
    refreshProjections: () => unimplemented(),
    refresh: () => unimplemented(),
    search: () => unimplemented(),
    fork: () => unimplemented(),
    scope: () => undefined,
    scopeOf: () => undefined,
    sessionOf: () => unimplemented(),
    binding,
  }
}

export function inputStateOf(overrides: Partial<InputState> = {}): InputState {
  return {
    draft: '',
    attachmentIds: [],
    draftRev: 1,
    phase: 'plain',
    occurrences: [],
    queue: [],
    ...overrides,
  }
}

export function occurrenceOf(
  fields: Pick<Occurrence, 'offset' | 'length' | 'clipboardText'> &
    Partial<Occurrence>,
): Occurrence {
  return {
    occurrenceId: 0,
    source: 'quote',
    ref: `quote:${fields.clipboardText}`,
    label: fields.clipboardText,
    ...fields,
  }
}

export function sessionInputOf(
  options: {
    state?: SnapshotStore<InputState>
    setDraft?: (text: string) => void
    submit?: (
      mode?: Parameters<SessionInput['submit']>[0],
      source?: Parameters<SessionInput['submit']>[1],
    ) => void
    focus?: () => void
    insertReference?: (
      reference: {
        source: string
        ref: string
        label: string
        clipboardText: string
      },
      span: { start: number; end: number; draftRev: number },
    ) => boolean
  } = {},
): SessionInput {
  return {
    insertQuote: () => false,
    setDraft: options.setDraft ?? (() => undefined),
    addAttachments: () => false,
    removeAttachment: () => false,
    pruneAttachments: () => undefined,
    submit: options.submit ?? (() => undefined),
    notify: () => undefined,
    focus: options.focus ?? (() => undefined),
    state: options.state ?? storeOf(inputStateOf()),
    beginCommand: () => false,
    insertReference: options.insertReference ?? (() => false),
  }
}

export interface ControllerStubFace {
  readonly menu: SnapshotStore<MenuState>
  track(
    draft: string,
    caret: number,
    guard: { readonly tier: 'plain' | 'claimed' | 'frozen' },
    draftRev: number,
  ): void
  arbitrate(
    key: 'up' | 'down' | 'enter' | 'escape' | 'tab' | 'tabBack',
    composing: boolean,
  ): 'consumed' | 'pick-highlighted' | 'pass'
  pick(source: string, index: number): void
}

export function controllerOf(): InputTriggerController {
  const stub: ControllerStubFace = {
    menu: storeOf(menuStateOf({ open: false })),
    track: () => undefined,
    arbitrate: () => 'pass',
    pick: () => undefined,
  }
  return stub as InputTriggerController
}

export function menuStateOf(options: {
  open: boolean
  groups?: readonly {
    source: string
    items: readonly InputTriggerCandidate[]
  }[]
  highlight?: { source: string; index: number } | null
}): MenuState {
  return {
    open: options.open,
    hit: null,
    generation: options.open ? 1 : 0,
    groups: (options.groups ?? []).map((group) => ({
      source: group.source,
      status: 'ready' as const,
      items: group.items,
    })),
    highlight: options.highlight ?? null,
  }
}

export function triggersOf(
  sessionOf: (actx: Context) => InputTriggerController,
): InputTriggerServiceContract {
  return {
    registerSource: () => () => undefined,
    sessionOf,
  }
}

export type SidebarRightStubFace = ISidebarRight & {
  commandTarget(element?: Element | null): SidebarRightTarget | undefined
  toggleFullscreen(target: SidebarRightTarget): void
}

export function sidebarTargetOf(fields: {
  sessionId: string
  paneId: string
  host?: 'dock' | 'float'
}): SidebarRightTarget {
  return {
    sessionId: sessionIdOf(fields.sessionId),
    paneId: fields.paneId as SidebarRightTarget['paneId'],
    host: fields.host ?? 'dock',
    tabId: undefined,
    occurrence: undefined,
    navigationRevision: undefined,
  }
}

export function sidebarRightOf(
  options: {
    commandTarget?: (element?: Element | null) => SidebarRightTarget | undefined
    toggleFullscreen?: (target: SidebarRightTarget) => void
  } = {},
): SidebarRightStubFace {
  return {
    mounted: storeOf(undefined),
    openResource: () => unimplemented(),
    openTab: () => unimplemented(),
    close: () => undefined,
    hide: () => undefined,
    active: () => undefined,
    isExpanded: () => true,
    toggleExpanded: () => unimplemented(),
    focus: () => undefined,
    split: () => undefined,
    float: () => undefined,
    dock: () => undefined,
    commandTarget: options.commandTarget ?? (() => undefined),
    toggleFullscreen: options.toggleFullscreen ?? (() => undefined),
  }
}

export function trackerOf(fullscreen: boolean): FullscreenTracker {
  return {
    isFullscreen: () => fullscreen,
    subscribe: () => () => undefined,
    dispose: () => undefined,
  }
}

export function activityOf(active: boolean): DocumentActivityTracker {
  return {
    isActive: () => active,
    subscribe: () => () => undefined,
    dispose: () => undefined,
  }
}

export interface BailRecord {
  ctx: Context
  name: string
  request: InsertTextRequest | InsertReferenceRequest
}

export type BailImpl = (record: BailRecord) => true | undefined

export function bailOf(impl: BailImpl = () => undefined): Context['bail'] & {
  readonly calls: readonly BailRecord[]
  setImplementation(next: BailImpl): void
} {
  const calls: BailRecord[] = []
  let current = impl
  const bail = ((
    ctx: Context,
    name: string,
    request: InsertTextRequest | InsertReferenceRequest,
  ) => {
    const record: BailRecord = { ctx, name, request }
    calls.push(record)
    return current(record)
  }) as Context['bail']
  return Object.assign(bail, {
    calls,
    setImplementation(next: BailImpl) {
      current = next
    },
  })
}

export interface CtxSliceOptions {
  sessions?: ISessions | undefined
  conversation?: DataFaceServices['conversation'] | undefined
  inputTriggers?: DataFaceServices['inputTriggers'] | undefined
  sidebarRight?: SidebarRightStubFace | undefined
  slots?:
    | {
        register?: (
          options: { name: string; id?: string },
          component: (props: FactoryBridgeEntryProps) => ReactNode,
        ) => () => void
      }
    | undefined
}

export function testCtx(options: CtxSliceOptions = {}): {
  ctx: Context
  effects: Array<() => () => void>
} {
  const effects: Array<() => () => void> = []
  const base = new Context()
  const realGet: Context['get'] = base.get.bind(base)
  const ctx: Context = new Proxy(base, {
    get(target, prop, receiver) {
      if (prop === 'effect') {
        return (execute: () => () => void) => {
          effects.push(execute)
          return () => Promise.resolve()
        }
      }
      if (prop === 'sessions') {
        return options.sessions
      }
      if (prop === 'get') {
        return (name: string, strict?: boolean) => {
          if (name === 'conversation' && options.conversation !== undefined) {
            return options.conversation
          }
          if (name === 'inputTriggers' && options.inputTriggers !== undefined) {
            return options.inputTriggers
          }
          if (name === 'sidebarRight' && options.sidebarRight !== undefined) {
            return options.sidebarRight
          }
          if (name === 'slots' && options.slots !== undefined) {
            return options.slots
          }
          return realGet(name, strict)
        }
      }
      return Reflect.get(target, prop, receiver)
    },
  })
  return { ctx, effects }
}

export function stubCtx(): Context {
  return new Context()
}

export type HappyDocument = InstanceType<typeof Window>['document']
export function windowDocumentOf(): HappyDocument {
  return new Window().document
}

export function setGlobalDocument(
  doc: HappyDocument | Document | undefined,
): void {
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: doc,
  })
}

export class ResizeObserverStub implements ResizeObserver {
  static instances: ResizeObserverStub[] = []
  private readonly cb: ResizeObserverCallback
  constructor(cb: ResizeObserverCallback) {
    this.cb = cb
    ResizeObserverStub.instances.push(this)
  }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  fire(blockSize: number): void {
    const target = document.createElement('div')
    const size = { blockSize, inlineSize: 0 } satisfies ResizeObserverSize
    const entry: ResizeObserverEntry = {
      target,
      contentRect: target.getBoundingClientRect(),
      borderBoxSize: [size],
      contentBoxSize: [size],
      devicePixelContentBoxSize: [],
    }
    this.cb([entry], this)
  }
}

export function swapResizeObserver(): () => void {
  const holder = globalThis as { ResizeObserver?: typeof ResizeObserver }
  const original = holder.ResizeObserver
  holder.ResizeObserver = ResizeObserverStub
  return () => {
    holder.ResizeObserver = original
  }
}
