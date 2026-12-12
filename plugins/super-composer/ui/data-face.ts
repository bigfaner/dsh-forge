// data-face —— 替身数据面（提案 §2.4：全部操作走 ctx.conversation.input.for(actx)
// 同一 facade + 同一 session eventSource 订阅——与主 composer / 主 ChatView 同草稿机、
// 同数据渠道）。
//
// bundle 自含纪律（client-plugin 经典 script 形状，open-session.ts 先例）：本文件零官方
// 运行期 import（类型面 type-only 直连官方单源，不本地镜像官方面）：
//   - SessionInput / InputState / ReferenceInsert / TokenSpan（dsh-client-ui-conversation
//     contract/input + draft-editor）——setDraft / submit / focus / state（InputState
//     快照店：draft/draftRev/phase/occurrences/queue）
//   - slash/input-insert-* scoped bail 事件（span-CAS + 漂移症状级复核，bug 判例同径；
//     open-session.ts insertReferenceAtTail 单源镜像）
//   - InputTriggerController / MenuState（dsh-client-ui-input-trigger client）——menu
//     快照店 / track（官方 trigger 检测入口）/ arbitrate（↑↓/Enter/Esc 键盘仲裁）/
//     pick（点击落选）——替身 mention 菜单只做同壳渲染，模型全在官方 controller，
//     零自造候选源
//   - ISessions / SessionBinding / SessionEventWindow（dsh-api-session-controller
//     client）——SessionEventWindow 快照：durable user/assistant message +
//     assistant/live-chunk transient 流式增量
//   - StreamChunk / ContentBlock（dsh-llm）
//   - SnapshotStore（dsh-client-store）
//   - 活跃会话解析与尾插 span-CAS：@dsh-forge/lib-ui active-session / composer-span
//     单源（M4/M5 判例）
//
// 全缝 fail-soft：sessions/conversation 缺席或形状漂移 = 投影空态 + 操作 no-op，
// 不抛不炸（替身消失即共享无损——草稿与消息流都在宿主单点）。
import type { Context } from '@deepseek-ai/cordis'
import type { ContentBlock, StreamChunk } from '@deepseek-ai/dsh-llm'
import type {
  ISessions,
  SessionBinding,
  SessionEventWindow,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type {
  InputState,
  ReferenceInsert,
  SessionInput,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {
  InputTriggerController,
  MenuState,
} from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import type { TokenSpan } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import { activeSessionIdOf } from '@dsh-forge/lib-ui/active-session'
import { tailSpanOf } from '@dsh-forge/lib-ui/composer-span'
import type {
  MiniComposerMessage,
  MiniComposerProps,
  MiniMentionMenu,
} from './mini-composer.js'
import { splitQuoteSegments } from './mini-composer.js'
import type { Occurrence } from './official-input/contract/draft-editor.js'
// slash/input-insert-* 事件名单源（lib-ui plugin-events——M3 事件类型化；client bundle
// 期 esbuild 内联，输出面自含纪律不变——源码期零事件名字面量）。
import {
  SLASH_INPUT_INSERT_REFERENCE_EVENT,
  SLASH_INPUT_INSERT_TEXT_EVENT,
} from '@dsh-forge/lib-ui/plugin-events'

export type OccurrenceSlice = Pick<Occurrence, 'offset' | 'length'> & // legacy 投影面缺 source/ref/label/clipboardText——消费侧按字段在场性守卫
  Partial<Pick<Occurrence, 'source' | 'ref' | 'label' | 'clipboardText'>>

/** 数据面服务组装（真实 ctx 服务切片 → 窄面；任一缺席 = 对应能力空态） */
export interface DataFaceServices {
  readonly sessions?: ISessions
  readonly conversation?: {
    readonly input: {
      readonly for: (actx: Context) => SessionInput | undefined
    }
  }
  readonly bail?: Context['bail']
  readonly inputTriggers?: {
    readonly sessionOf: (actx: Context) => InputTriggerController | undefined
  }
}

// ─────────────────────────── 纯函数 ───────────────────────────

/**
 * 活跃会话标题解析（1.41 用户裁决——标题栏左侧会话标题）：
 * sessions.list 快照活跃行（activeSessionIdOf 单源现径）的 `title`（官方 rename/自动
 * title 落的 list 投影列）优先，未命名回落 `displayTitle`（官方 manager 投影的
 * 展示口径 = durable title → project basename → session id，与官方侧栏同源同值）。
 * 快照缺席/形状漂移 fail-soft 回空串。
 */
export function sessionTitleOf(list: ISessions['list'] | undefined): string {
  if (list === undefined) return ''
  try {
    const id = activeSessionIdOf(list)
    if (id === undefined) return ''
    const rows: Record<string, SessionSummary | undefined> =
      list.getSnapshot().byId
    const row = rows[id]
    if (typeof row !== 'object' || row === null) return ''
    const title = row.title
    if (typeof title === 'string' && title !== '') return title
    const displayTitle = row.displayTitle
    if (typeof displayTitle === 'string' && displayTitle !== '')
      return displayTitle
    return ''
  } catch {
    return ''
  }
}

/** PromptContentPart 文本拼合（text parts 投影；非文本 part 跳过——消息流只投文本）。 */
export function messageTextOf(content: readonly ContentBlock[]): string {
  return content
    .map((part) =>
      'text' in part && typeof part.text === 'string' ? part.text : '',
    )
    .join('')
}

/**
 * session eventSource 窗口投影（纯归约——全量重算，无内部累积状态）：
 * durable `user/message`（data = message）/ `assistant/message`（data.message）→
 * 消息行；transient `assistant/live-chunk` 按 attemptId 聚合 text-delta → 流式行
 *（id = live:<attemptId>）；transient 在场 = streaming。非消息事件跳过。
 */
export function projectEventWindow(
  window: Pick<SessionEventWindow, 'entries'>,
): {
  readonly messages: readonly MiniComposerMessage[]
  readonly streaming: boolean
} {
  const messages: MiniComposerMessage[] = []
  const live = new Map<string, { index: number; text: string }>()
  for (const entry of window.entries ?? []) {
    if (entry.type === 'transient') {
      const data = entry.event.data
      const attemptId = data?.attemptId
      const chunk: StreamChunk | undefined = data?.chunk
      const text =
        chunk !== undefined && 'text' in chunk && typeof chunk.text === 'string'
          ? chunk.text
          : undefined
      if (typeof attemptId !== 'string' || text === undefined) continue
      const known = live.get(attemptId)
      if (known === undefined) {
        live.set(attemptId, { index: messages.length, text })
        messages.push({
          id: `live:${attemptId}`,
          role: 'assistant',
          content: text,
        })
      } else {
        known.text += text
        messages[known.index] = {
          id: `live:${attemptId}`,
          role: 'assistant',
          content: known.text,
        }
      }
      continue
    }
    const event = entry.event
    if (event.type === 'user/message') {
      const message = event.data
      if (typeof message?.id !== 'string') continue
      messages.push({
        id: message.id,
        role: 'user',
        content: messageTextOf(message.content),
      })
    } else if (event.type === 'assistant/message') {
      const message = event.data?.message
      if (typeof message?.id !== 'string') continue
      messages.push({
        id: message.id,
        role: 'assistant',
        content: messageTextOf(message.content),
      })
    }
  }
  return { messages, streaming: live.size > 0 }
}

/** InputState.phase → 官方 TriggerGuard tier（claimed: '/' 抑制 '@' 活；frozen: 全停）。 */
export function trackGuardOf(
  phase: InputState['phase'],
): 'plain' | 'claimed' | 'frozen' {
  if (phase === 'submitting') return 'frozen'
  // rc.5 'sending'：消息等待 Host 接受期官方编辑器全冻结——替身 mention 同口径
  //（dep-audit §3 行为微漂移消解落点）。
  if (phase === 'sending') return 'frozen'
  if (phase === 'plain') return 'plain'
  return 'claimed'
}

/** 插入事实复核（症状级：occurrences 增长 ∨ 草稿尾接 clipboardText）。 */
export function referenceApplied(
  before: Pick<InputState, 'occurrences'>,
  after: InputState,
  clipboardText: string,
): boolean {
  if (
    after.occurrences !== undefined &&
    before.occurrences !== undefined &&
    after.occurrences.length > before.occurrences.length
  ) {
    return true
  }
  return clipboardText.length > 0 && after.draft.endsWith(clipboardText)
}

// ─────────────────────────── 数据面 ───────────────────────────

/** 替身数据面（操作 + 投影 + mention 同壳面；实例可用 dispose 摘订阅）。 */
export interface SuperComposerDataFace {
  /** 活跃会话 binding（缺席 = undefined——全部操作降空态） */
  activeBinding(): SessionBinding | undefined
  /** 草稿投影（draft + chip 计数；会话缺席 = 空态） */
  draftProjection(): { readonly draft: string; readonly chipCount: number }
  /** 官方 input state 全量快照（复制件 surrogate-composer 的 phase/queue 消费面） */
  inputState(): InputState | undefined
  /** 整体替换草稿（同一草稿机 setDraft 同径） */
  setDraft(text: string): void
  /**
   * 草稿插入原生引用 chip（官方 bail slash/input-insert-reference 径）。span 缺席 =
   * 尾插（tailSpanOf span-CAS）；显式 span = 覆盖域替换语义直达官方 shell
   *（facade.insertReference → draftEditor.insertReference(span,…) 换 chip，span 为
   * detect 坐标——重物化径在 setDraft 兜底后官方 occurrences 清零，clipboard 坐标
   * == detect 坐标，可直达。Root cause fix-28：旧径丢 span 恒尾插，删除场景幸存
   * token 明文原位保留 + 尾插复制 chip，同步回灌令 chip 越删越多）。
   */
  insertReference(reference: ReferenceInsert, span?: TokenSpan): boolean
  /**
   * chip 保持文本插入（fix-19 单写者正门：bail slash/input-insert-text + span-CAS；
   * 复制件回写与替身径文本插入共用——官方 editor 动词，chip 节点零损伤）。
   */
  insertText(text: string, span: TokenSpan): boolean
  /** 进入提交（官方发送链 submit 同径——mode 透传 busyEnter 投影，含 slash 仲裁与默认 sink） */
  submit(
    mode?: Parameters<SessionInput['submit']>[0],
    source?: Parameters<SessionInput['submit']>[1],
  ): void
  /** 消息流投影（同一 eventSource 快照——durable + 流式增量 + streaming 旗标） */
  streamProjection(): {
    readonly messages: readonly MiniComposerMessage[]
    readonly streaming: boolean
  }
  /** 活跃会话标题投影（sessions.list title/displayTitle 口径；会话缺席 = 空串） */
  titleProjection(): string
  /** mention 官方 controller（inputTriggers.sessionOf；服务/会话缺席 = undefined） */
  mention(): InputTriggerController | undefined
  /** 官方 trigger 检测入口转发（草稿/光标变更时调用——菜单开合由官方 controller 决定） */
  trackMention(draft: string, caret: number): void
  /**
   * 变更订阅（input state store + eventSource 扇出；返回退订）。
   * 单订阅者契约（评审 C2）：本面状态即单槽——二次 subscribe 会覆写 listOff 并与
   * 前一订阅共享 inputOffs（前订阅退订会连带拆掉后订阅的每会话源）。当前唯一消费方
   * = mountMiniComposer 的单一 render 扇出；新增订阅方须先经扇出聚合，不得直订。
   */
  subscribe(listener: () => void): () => void
  /** 订阅补挂重试（晚序服务就绪后调用——全源挂上 = true） */
  syncSubscriptions(listener: () => void): boolean
  /** 全量摘订阅 */
  dispose(): void
}

function faceOf(services: DataFaceServices): SessionInput | undefined {
  const binding = bindingOf(services)
  if (binding === undefined) return undefined
  try {
    return services.conversation?.input.for(binding.ctx) ?? undefined
  } catch {
    return undefined
  }
}

function bindingOf(services: DataFaceServices): SessionBinding | undefined {
  const sessions = services.sessions
  if (sessions === undefined) return undefined
  try {
    const id = activeSessionIdOf(sessions.list)
    if (id === undefined) return undefined
    return sessions.binding(id as Parameters<ISessions['binding']>[0])
  } catch {
    return undefined
  }
}

/** 历史分页排水器（单飞闩锁 + 有界上界——防重入拉页）。 */
function createHistoryDrainer(): (binding: SessionBinding) => void {
  let inFlight = false
  const MAX_PAGES = 20
  return (binding) => {
    if (inFlight) return
    const loadOlder = binding.session.loadOlder
    if (typeof loadOlder !== 'function') return
    inFlight = true
    void (async () => {
      try {
        for (let page = 0; page < MAX_PAGES; page++) {
          if (binding.eventSource.getSnapshot().hasMore !== true) return
          await loadOlder()
        }
      } catch {
        // fail-soft：loadOlder 失败（快照 openState/loadingOlder 承载）只降本面
      } finally {
        inFlight = false
      }
    })()
  }
}

/** 每会话源订阅枢纽状态（分源挂载判据 + binding 身份 + sessions.list 独立退订）。 */
interface SubscriptionHubState {
  inputOffs: Set<() => void>
  stateSubAttached: boolean
  menuSubAttached: boolean
  eventSourceSubAttached: boolean
  attachedBinding: SessionBinding | undefined
  listOff: (() => void) | undefined
}

function detachSessionSubsOf(state: SubscriptionHubState): void {
  for (const off of state.inputOffs) {
    try {
      off()
    } catch {
      // fail-soft
    }
  }
  state.inputOffs.clear()
  state.stateSubAttached = false
  state.menuSubAttached = false
  state.eventSourceSubAttached = false
}

/** input state store 订阅补挂（conversation 晚序 = 下一轮重试）。 */
function attachStateSubOf(
  services: DataFaceServices,
  state: SubscriptionHubState,
  listener: () => void,
): void {
  if (state.stateSubAttached) return
  const store = faceOf(services)?.state
  if (store?.subscribe === undefined) return
  try {
    const off = store.subscribe(listener)
    if (typeof off === 'function') state.inputOffs.add(off)
    state.stateSubAttached = true
  } catch {
    // fail-soft（下一轮重试）
  }
}

/** mention menu store 订阅补挂（sessionOf 可因会话在留态抛，服务就绪后重试可达）。 */
function attachMenuSubOf(
  services: DataFaceServices,
  state: SubscriptionHubState,
  binding: SessionBinding,
  listener: () => void,
): void {
  if (state.menuSubAttached) return
  const triggers = services.inputTriggers
  if (triggers === undefined) return
  try {
    const sessionOf = triggers.sessionOf
    const menu =
      typeof sessionOf === 'function' ? sessionOf(binding.ctx)?.menu : undefined
    if (typeof menu?.subscribe !== 'function') return
    const off = menu.subscribe(listener)
    if (typeof off === 'function') state.inputOffs.add(off)
    state.menuSubAttached = true
  } catch {
    // fail-soft（下一轮重试）
  }
}

/** eventSource 订阅补挂（binding 面漂移 = 下一轮重试）。 */
function attachEventSourceSubOf(
  state: SubscriptionHubState,
  binding: SessionBinding,
  listener: () => void,
): void {
  if (state.eventSourceSubAttached) return
  try {
    const off = binding.eventSource.subscribe(listener)
    if (typeof off === 'function') state.inputOffs.add(off)
    state.eventSourceSubAttached = true
  } catch {
    // fail-soft（下一轮重试）
  }
}

/** 每会话源订阅挂载（binding 身份切换摘旧重挂；返回 = 各源全部挂上）。 */
function attachSessionSubsOf(
  services: DataFaceServices,
  state: SubscriptionHubState,
  listener: () => void,
): boolean {
  const binding = bindingOf(services)
  if (binding === undefined) return false
  if (state.attachedBinding !== undefined && state.attachedBinding !== binding)
    detachSessionSubsOf(state)
  state.attachedBinding = binding
  attachStateSubOf(services, state, listener)
  attachMenuSubOf(services, state, binding, listener)
  attachEventSourceSubOf(state, binding, listener)
  return (
    state.stateSubAttached &&
    state.menuSubAttached &&
    state.eventSourceSubAttached
  )
}

/** sessions.list 订阅恒挂 + 每会话源补挂（会话后到——挂载时 binding 缺席也要在
 * 会话在留后扇出重渲染并补挂每会话源订阅）。 */
function onSourcesOf(
  services: DataFaceServices,
  state: SubscriptionHubState,
  listener: () => void,
  isDisposed: () => boolean,
): void {
  try {
    const list = services.sessions?.list
    if (typeof list?.subscribe === 'function') {
      const off = list.subscribe(() => {
        // 摘旧重挂不得在 sessions.list 通知循环内同步进行——循环内触发会话 scope
        // 解析/每会话 store 订阅变更会与官方 list-change applier 交织，真机实测
        // Maximum call stack 递归爆栈；出循环微任务执行，语义不变（list 扇出仍是
        // 变更后必达）。
        queueMicrotask(() => {
          // dispose 后已排队微任务仍会重挂订阅并对已 unmount root 调 listener →
          // render——微任务体首行 disposed 守卫（Root cause: 微任务延迟体与 dispose
          // 无 happens-before，出循环重挂决策必须在执行时点复核存活态）。
          if (isDisposed()) return
          attachSessionSubsOf(services, state, listener)
          listener()
        })
      })
      // list 退订走独立生命周期（不入 inputOffs——会话切换摘旧订阅时不得摘掉 list
      // 扇出源，且 detach 可发生在 list 通知回调内）
      if (typeof off === 'function') state.listOff = off
    }
  } catch {
    // fail-soft
  }
  attachSessionSubsOf(services, state, listener)
}

/** 每会话源订阅枢纽（state/menu/eventSource 分源挂载 + binding 身份切换摘旧重挂）。 */
function createSubscriptionHub(
  services: DataFaceServices,
  isDisposed: () => boolean,
): {
  attach(listener: () => void): boolean
  detachSessionSubs(): void
  forgetBinding(): void
  detachList(): void
  onSources(listener: () => void): void
} {
  const state: SubscriptionHubState = {
    inputOffs: new Set(),
    stateSubAttached: false,
    menuSubAttached: false,
    eventSourceSubAttached: false,
    attachedBinding: undefined,
    listOff: undefined,
  }
  return {
    attach: (listener) => attachSessionSubsOf(services, state, listener),
    detachSessionSubs: () => detachSessionSubsOf(state),
    forgetBinding: () => {
      state.attachedBinding = undefined
    },
    detachList: () => {
      try {
        state.listOff?.()
      } catch {
        // fail-soft
      }
      state.listOff = undefined
    },
    onSources: (listener) => onSourcesOf(services, state, listener, isDisposed),
  }
}

function draftProjectionOf(services: DataFaceServices): {
  readonly draft: string
  readonly chipCount: number
} {
  const state = readState(services)
  const draft = state?.draft ?? ''
  // chip 计数双源（复制件切换后官方 editor 不再承载替身 chips）：官方 occurrences
  // 在场取官方；替身本地 chip 的机器侧痕迹 = 草稿内引用 token（quote-reference
  // 序列化形状）计数——两源取大（同草稿机，不会双计同一 chip）。
  const tokenCount = splitQuoteSegments(draft).filter(
    (s) => s.kind === 'quote',
  ).length
  return {
    draft,
    chipCount: Math.max(state?.occurrences?.length ?? 0, tokenCount),
  }
}

function setDraftOf(services: DataFaceServices, text: string): void {
  try {
    faceOf(services)?.setDraft(text)
  } catch {
    // fail-soft
  }
}

function insertTextOf(
  services: DataFaceServices,
  text: string,
  span: TokenSpan,
): boolean {
  const bail = services.bail
  const binding = bindingOf(services)
  if (bail === undefined || binding === undefined) return false
  try {
    return (
      bail(binding.ctx, SLASH_INPUT_INSERT_TEXT_EVENT, { text, span }) === true
    )
  } catch {
    return false
  }
}

function submitOf(
  services: DataFaceServices,
  mode?: Parameters<SessionInput['submit']>[0],
  source?: Parameters<SessionInput['submit']>[1],
): void {
  try {
    faceOf(services)?.submit(mode, source)
  } catch {
    // fail-soft
  }
}

function streamProjectionOf(
  services: DataFaceServices,
  drain: (binding: SessionBinding) => void,
): {
  readonly messages: readonly MiniComposerMessage[]
  readonly streaming: boolean
} {
  const binding = bindingOf(services)
  if (binding === undefined) return { messages: [], streaming: false }
  let window: SessionEventWindow
  try {
    window = binding.eventSource.getSnapshot()
  } catch {
    return { messages: [], streaming: false }
  }
  // 窗口有界（官方 follow 开场快照截尾 maxMessages=500/turnWindow，hasMore=true =
  // 仍有更早 durable 历史）——经 binding.session.loadOlder 官方动词按页 prepend
  // 补齐（fire-and-forget，每页发布驱动既有订阅重渲染），对齐官方 ChatView 取数面。
  // session 面缺席 = 静默跳过（仅投影当前窗口）。
  if (window.hasMore === true) drain(binding)
  return projectEventWindow(window)
}

function titleProjectionOf(services: DataFaceServices): string {
  try {
    return sessionTitleOf(services.sessions?.list)
  } catch {
    return ''
  }
}

function mentionOf(
  services: DataFaceServices,
): InputTriggerController | undefined {
  const binding = bindingOf(services)
  const triggers = services.inputTriggers
  if (binding === undefined || triggers === undefined) return undefined
  try {
    const sessionOf = triggers.sessionOf
    if (typeof sessionOf !== 'function') return undefined
    return sessionOf(binding.ctx)
  } catch {
    return undefined
  }
}

function trackMentionOf(
  services: DataFaceServices,
  draft: string,
  caret: number,
): void {
  const controller = mentionOf(services)
  if (controller === undefined) return
  const state = readState(services)
  if (state === undefined) return
  try {
    controller.track(
      draft,
      caret,
      { tier: trackGuardOf(state.phase) },
      state.draftRev,
    )
  } catch {
    // fail-soft
  }
}

/** 草稿插入原生引用 chip（官方 bail slash/input-insert-reference 径——语义详见
 * SuperComposerDataFace.insertReference 契约注释）。 */
function insertReferenceOf(
  services: DataFaceServices,
  reference: ReferenceInsert,
  span?: TokenSpan,
): boolean {
  const binding = bindingOf(services)
  const face = faceOf(services)
  const bail = services.bail
  if (binding === undefined || face === undefined || bail === undefined)
    return false
  const before = readState(services)
  if (before === undefined) return false
  let applied: true | undefined
  try {
    applied = bail(binding.ctx, SLASH_INPUT_INSERT_REFERENCE_EVENT, {
      reference,
      span: span ?? tailSpanOf(before),
    })
  } catch {
    return false
  }
  if (applied !== true) {
    // 漂移症状级复核：返回值漂移但插入事实已落 = 同判成功。
    let after: InputState | undefined
    try {
      after = face.state?.getSnapshot()
    } catch {
      return false
    }
    if (
      after === undefined ||
      !referenceApplied(before, after, reference.clipboardText)
    )
      return false
  }
  // 无还焦（fix-31）：官方 facade.insertReference 契约不含 focus（ui-conversation
  // facade 逐条核销——纯插入动词，还焦是 pick 路径自己的事，index.ts 添加到对话径
  // 自带 input.focus）。替身删除径经此重物化时，还焦会在键击中把 activeElement 从
  // 替身输入面抢到官方 composer——后续 Backspace 落官方面，替身 chip 边界删除被吞。
  return true
}

/**
 * 替身数据面组装：全部操作经活跃会话 binding.ctx 寻址的官方 SessionInput facade，
 * 全部投影读同一 state 快照店与同一 eventSource。服务缺席 / 会话未在留 / 面漂移 =
 * 投影空态 + 操作 no-op（不抛）。
 */
export function createSuperComposerDataFace(
  services: DataFaceServices,
): SuperComposerDataFace {
  const drain = createHistoryDrainer()
  let disposed = false
  const hub = createSubscriptionHub(services, () => disposed)
  return {
    activeBinding: () => bindingOf(services),
    draftProjection: () => draftProjectionOf(services),
    inputState: () => readState(services),
    setDraft: (text) => setDraftOf(services, text),
    insertReference: (reference, span) =>
      insertReferenceOf(services, reference, span),
    insertText: (text, span) => insertTextOf(services, text, span),
    submit: (mode, source) => submitOf(services, mode, source),
    streamProjection: () => streamProjectionOf(services, drain),
    titleProjection: () => titleProjectionOf(services),
    mention: () => mentionOf(services),
    trackMention: (draft, caret) => trackMentionOf(services, draft, caret),
    subscribe(listener) {
      if (disposed) return () => undefined
      hub.onSources(listener)
      return () => {
        hub.detachSessionSubs()
        hub.forgetBinding()
        hub.detachList()
      }
    },
    syncSubscriptions(listener) {
      if (disposed) return true
      return hub.attach(listener)
    },
    dispose() {
      disposed = true
      hub.detachSessionSubs()
      hub.forgetBinding()
      hub.detachList()
    },
  }
}

function readState(services: DataFaceServices): InputState | undefined {
  try {
    return faceOf(services)?.state?.getSnapshot()
  } catch {
    return undefined
  }
}

// ─────────────────────────── 卡片装配适配 ───────────────────────────

/** 替身 mention 菜单同壳面 = MiniMentionMenu（mini-composer.tsx 定义——模型在官方 controller）。 */

/** 官方 controller menu 快照 → 卡片 mention 面（菜单闭 = undefined）。 */
export function mentionMenuOf(
  face: SuperComposerDataFace,
): MiniMentionMenu | undefined {
  const controller = face.mention()
  if (controller === undefined) return undefined
  let menu: MenuState
  try {
    menu = controller.menu.getSnapshot()
  } catch {
    return undefined
  }
  if (!menu.open) return undefined
  return {
    open: true,
    groups: menu.groups,
    highlight: menu.highlight,
    onArbitrate: (key) => {
      try {
        return controller.arbitrate(key, false)
      } catch {
        return 'pass'
      }
    },
    onPick: (source, index) => {
      try {
        controller.pick(source, index)
      } catch {
        // fail-soft
      }
    },
  }
}

/**
 * 数据面 → 卡片 props 装配（投影读取 + 回调走同一 facade；额外 props 覆写注入）。
 * 提醒：投影是快照——宿主在 face.subscribe 回调里 rerender 即得流式增量上屏。
 */
export function miniComposerPropsOf(
  face: SuperComposerDataFace,
  extra?: Partial<MiniComposerProps>,
): MiniComposerProps {
  const draft = face.draftProjection()
  const stream = face.streamProjection()
  return {
    title: face.titleProjection(),
    draft: draft.draft,
    chipCount: draft.chipCount,
    messages: stream.messages,
    streaming: stream.streaming,
    onDraftChange: (text, caret) => {
      face.setDraft(text)
      face.trackMention(text, caret ?? text.length)
    },
    onSend: () => {
      face.submit()
    },
    onExitFullscreen: () => undefined,
    ...extra,
  }
}
