// 1.45 随 dock tab 族注册面自 apps/web 平移本包（装配缝归插件域，AGENTS §1.3）。
// openSessionWithPreset 组合子（定位：装配——M3 4.1：四 UF 共用的「打开新会话」平台编排单源）。
// 编排序（tech-design Interface 5 + 图 9）：平台会话编排创建/复用 blank 会话 → mode 在场则
// agentPreset.select（remote 面——`__DSH_TRANSPORT__` carrier 上的 typert remote 协议）→
// composer 预填（draft 缝）→ autosend 例外成员（诊断两路 + 派发指令——数据约束 7，例外
// 清单禁扩；预填不自动发送 = Hard Rule，autosend 缺省恒关）。
//
// OQ#1 实施期核实结论（2026-10-08，上游 0.2.0-rc.2 源码核实——两条缝俱在，兜底不启用）：
//   - 会话编排 = `uiWorkspace.openWorkspace(workspaceId, beforeOpen)`：内部 connectWorkspace
//     = reuse-or-create blank + replaceMain 同步 retain(mainView) 并呈现；beforeOpen 同步
//     回传 sessionId——零「新会话 id 不可得」缝。
//   - 预设选择 = `ctx.remote.agentPresets.select(sessionId, presetId)`（blank 会话首回合前
//     重绑，失败带原因）。
//   - composer draft 缝 = `conversation.input.for(actx).setDraft(text)`（SessionInput——
//     shell 拥有 Lexical editor，composer 未挂载亦可写）；自动发送 = 同 facade `submit()`。
//   - 「按会话 id 打开既有会话」跳转缝 = `uiWorkspace.openSession`（fix-11 起生产在用）。
// 兜底裁决（设计预留）：draft 缝缺席时 = 聚焦 + 引导粘贴；跳转缝缺席时 = toast 提示手动切换
// ——两缝核实俱在，兜底路径保留为韧性回退（focusComposer）而非产品形态。
//
// 服务面取法（M11 官方服务取法改造——镜像退役）：官方服务一律 type-only import 官方包取
// 真实类型（ISessions/IWorkspaces/UiWorkspace/ClientRemote/SessionInput），零本地镜像。
import type { Context } from '@deepseek-ai/cordis'
import type {
  ISessions,
  SessionBinding,
  SessionTarget,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type {
  IWorkspaces,
  WorkspaceView,
} from '@deepseek-ai/dsh-api-workspace-controller/client'
import type {
  InsertReferenceRequest,
  SessionInput,
  SessionInputResolver,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { UiWorkspace } from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { ClientRemote } from '@deepseek-ai/dsh-api-remotes/client'
// Type-only：拉官方 agentPresets 远端 namespace 的 TypertRemoteNamespaceMap 声明合并
// 进本程序（ctx.remote.agentPresets 类型面——零运行时边）。
import type {} from '@deepseek-ai/dsh-agent-preset-registry/remote'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace/types'

/** 官方品牌 id 边界转换（SessionId/WorkspaceId/SessionTarget 为 compile-time brand——运行期零变化） */
const sessionIdOf = (id: string): SessionId => id as SessionId
const workspaceIdOf = (id: string): WorkspaceId => id as WorkspaceId
const sessionTargetOf = (id: string): SessionTarget => id as SessionTarget

/**
 * sessions 官方服务现查（客户端 ISessions 面）：宿主 dsh-session 的 SessionStore
 * augmentation 与客户端声明在混装程序（跨域测试面）并存，具名键取法在该程序内归
 * SessionStore——客户端取法显式走字符串键重载（可降级服务，缺席 = undefined）。
 */
export function sessionsOf(ctx: Context): ISessions | undefined {
  return ctx.get('sessions' as string) as ISessions | undefined
}

import {
  tailSpanOf,
  type ComposerSpanOccurrence,
} from '@dsh-forge/lib-ui/composer-span'

// span-CAS 构造单源转出口（lib-ui composer-span——M5 落位，本包本地复本删除）
export { tailSpanOf }

/** 模式词汇（镜像 contracts MODES——双预设 id：expedition/blitz） */
export type OpenSessionMode = 'expedition' | 'blitz'

/** agentPresets/select 远端结果（官方 remote 方法返回值单源——规避跨安装副本类分叉） */
export type PresetSelectResult = Awaited<
  ReturnType<ClientRemote['agentPresets']['select']>
>

/**
 * 缺席 select 的拒绝结果（官方 RemoteError 实例按结构合成——RemoteError 无私有成员，
 * 跨安装副本同形可赋值）。
 */
export function absentPresetSelectFailure(
  message: string,
): PresetSelectResult & { readonly ok: false } {
  const error = Object.assign(new Error(message), {
    code: 'gateway/internal' as const,
    details: {},
    isDSHRemoteError: true as const,
  })
  return { ok: false as const, error }
}

/** scoped 引用插入请求（官方 InsertReferenceRequest——事件载荷单源） */
export type ReferenceInsertRequest = InsertReferenceRequest

/**
 * scoped 事件发射窄面（官方 Context.bail 消费切片——事件经官方 cordis Events 声明
 * 合并登记，事件名与载荷类型零本地窄面）。
 */
export type ScopedEventBail = (
  actx: Context,
  name: typeof SLASH_INPUT_INSERT_REFERENCE_EVENT,
  payload: InsertReferenceRequest,
) => true | undefined

/** 引用插入依赖（会话寻址 + 输入面 + scoped 事件发射——测试注入面） */
export interface ReferenceInsertServices {
  readonly sessions: Pick<ISessions, 'binding'>
  readonly conversation: {
    readonly input: Pick<SessionInputResolver, 'for'>
  }
  readonly bail: ScopedEventBail
}

/** 官方 scoped 引用插入事件名（单源在 lib-ui plugin-events；本包零自定义常量） */
import { SLASH_INPUT_INSERT_REFERENCE_EVENT } from '@dsh-forge/lib-ui/plugin-events'

/**
 * 活跃会话草稿末尾插入原子引用（纯编排——官方 scoped 事件径，不直捅 editor 内部 API）：
 * binding 解析会话作用域 actx → input.for(actx) 取 state 快照 → tail span-CAS →
 * actx.bail('slash/input-insert-reference', {reference, span})。bail 返回 true（编辑器
 * 已应用）= 聚焦归还 composer 并返回 true；bail 未回 true 时症状级复核：再取一帧快照，
 * occurrences 增长或草稿尾接 clipboardText 投影 = 已应用，同判 true，切断「插了 chip
 * 又开新会话」双效链。binding 缺席 / 面缺席或抛错 / bail 未获 true 且复核无变化 =
 * false（调用方 fail-soft 兜底）。
 */
export function referenceApplied(
  before: {
    readonly draft: string
    readonly occurrences?: readonly ComposerSpanOccurrence[]
  },
  after: {
    readonly draft: string
    readonly occurrences?: readonly ComposerSpanOccurrence[]
  },
  clipboardText: string,
): boolean {
  if (
    after.occurrences !== undefined &&
    before.occurrences !== undefined &&
    after.occurrences.length > before.occurrences.length
  )
    return true
  return clipboardText.length > 0 && after.draft.endsWith(clipboardText)
}

export function insertReferenceAtTail(
  services: ReferenceInsertServices,
  sessionId: string,
  reference: InsertReferenceRequest['reference'],
): boolean {
  const binding = services.sessions.binding(sessionIdOf(sessionId))
  if (binding === undefined) return false
  let face: SessionInput | undefined
  try {
    face = services.conversation.input.for(binding.ctx)
  } catch {
    return false
  }
  // state 窄面缺席（上游面漂移）= undefined——引用插入判不可用
  const state = face?.state?.getSnapshot()
  if (face === undefined || state === undefined) return false
  let applied: true | undefined
  try {
    applied = services.bail(binding.ctx, SLASH_INPUT_INSERT_REFERENCE_EVENT, {
      reference,
      span: tailSpanOf(state),
    })
  } catch {
    return false
  }
  if (applied !== true) {
    // 症状级复核：bail 返回值漂移但插入事实已落——再取一帧快照比对。
    let after: ReturnType<SessionInput['state']['getSnapshot']> | undefined
    try {
      after = face.state?.getSnapshot()
    } catch {
      return false
    }
    if (
      after === undefined ||
      !referenceApplied(state, after, reference.clipboardText)
    )
      return false
  }
  try {
    face.focus()
  } catch {
    // best effort（插入已落——还焦失败不回滚）
  }
  return true
}

/** openSessionWithPreset 输入 */
export interface OpenSessionWithPresetInput {
  /** 目标工作区（anchored 项目的工作区——官方 openWorkspace 语义：连接工作区并开会话） */
  readonly workspaceId: string
  /** 模式（在场 = agentPreset.select 切换；缺席 = 不切换——提案渠道无溯源沿 registry 默认） */
  readonly mode?: OpenSessionMode
  /** 预填消息体（formatPrefill / formatDiagMessage 产出；诊断/派发渠道 = 例外成员） */
  readonly prefill: string
  /** 自动发送（例外成员收口 = 诊断两路 + 派发指令——缺省恒关：预填不自动发送 Hard Rule） */
  readonly autosend?: boolean
}

/** 编排结果（阶段化失败——调用面 toast 呈现；失败不含半途撤销，会话/预设已落者保持） */
export type OpenSessionOutcome =
  | {
      readonly ok: true
      readonly sessionId: string
      readonly presetApplied: boolean
      readonly sent: boolean
    }
  | {
      readonly ok: false
      readonly stage: 'create' | 'preset' | 'draft' | 'send'
      readonly message: string
    }

/**
 * 平台动作窄面（上游 0.2.0-rc.2 核实——plugin.ts 侧经 openSessionPlatformFrom 组装）。
 * 六法与上游面一一对应：openWorkspace/openSession = uiWorkspace；selectPreset =
 * remote.agentPresets.select；setDraft/submitDraft/focusComposer = conversation.input 会话寻址。
 */
export interface OpenSessionPlatform {
  /** 连接工作区并打开其 blank 会话（reuse-or-create；beforeOpen 同步回传会话 id） */
  openWorkspace(
    workspaceId: string,
    beforeOpen?: (sessionId: string) => void,
  ): Promise<void>
  /** 按会话 id 打开既有会话（跳转缝——4.4 派发跳转消费） */
  openSession(sessionId: string): void
  /** 预设选择（blank 会话首回合前重绑——失败带原因文本） */
  selectPreset(sessionId: string, presetId: string): Promise<PresetSelectResult>
  /** composer 预填（会话作用域就绪等待内聚——false = 缝未就绪/写入失败） */
  setDraft(sessionId: string, text: string): Promise<boolean>
  /** 提交当前草稿（false = 提交面拒绝/缺席） */
  submitDraft(sessionId: string): boolean
  /** 聚焦目标会话 composer（兜底形态——best effort） */
  focusComposer(sessionId: string): void
}

/** 编排器（openSessionWithPreset + 跳转姊妹出口） */
export interface OpenSessionOrchestrator {
  openSessionWithPreset(
    input: OpenSessionWithPresetInput,
  ): Promise<OpenSessionOutcome>
  openExistingSession(sessionId: string): void
}

function failureMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function refusalOf(result: PresetSelectResult & { ok: false }): string {
  const details = result.error.details
  const reason =
    typeof details === 'object' &&
    details !== null &&
    'reason' in details &&
    typeof details.reason === 'string'
      ? details.reason
      : undefined
  return reason !== undefined && reason !== '' ? reason : result.error.message
}

/**
 * 组合子工厂（纯编排面——平台动作注入，测试 mock 编排序）。
 * 步序：创建 blank 会话（openWorkspace）→（mode 在场）agentPreset.select → composer 预填
 * （setDraft；失败 = 聚焦兜底 + 阶段化错误）→（autosend）submit。select 失败不预填（避免
 * 半编排态：模式未对齐的会话携预填易误导——调用面 toast 后可重入）。
 */
export function createOpenSessionOrchestrator(
  platform: OpenSessionPlatform,
): OpenSessionOrchestrator {
  return {
    async openSessionWithPreset(input) {
      let sessionId: string | undefined
      try {
        await platform.openWorkspace(input.workspaceId, (id) => {
          sessionId = id
        })
      } catch (error) {
        return { ok: false, stage: 'create', message: failureMessage(error) }
      }
      if (sessionId === undefined) {
        // beforeOpen 被跳过 = 导航被后续动作取代（上游语义）——按创建失败口径上报
        return {
          ok: false,
          stage: 'create',
          message: '会话编排被后续导航取代（beforeOpen 未回传）',
        }
      }
      const id: string = sessionId
      let presetApplied = false
      if (input.mode !== undefined) {
        const result = await platform.selectPreset(id, input.mode)
        if (!result.ok) {
          return {
            ok: false,
            stage: 'preset',
            message: `预设切换被拒（${input.mode}）：${refusalOf(result)}`,
          }
        }
        presetApplied = true
      }
      const drafted = await platform.setDraft(id, input.prefill)
      if (!drafted) {
        platform.focusComposer(id)
        return {
          ok: false,
          stage: 'draft',
          message: 'composer 预填失败（会话输入缝未就绪）',
        }
      }
      let sent = false
      if (input.autosend === true) {
        if (!platform.submitDraft(id)) {
          return {
            ok: false,
            stage: 'send',
            message: '自动发送失败（提交面拒绝）',
          }
        }
        sent = true
      }
      return { ok: true, sessionId: id, presetApplied, sent }
    },
    openExistingSession(sessionId) {
      // 跳转缝（不新建、不重发、不切模式——v22 派发跳转三不语义；动作面失败由上游呈现）
      platform.openSession(sessionId)
    },
  }
}

// ─────────────────────────── 平台适配层（真实服务 → 窄面） ───────────────────────────

/** 适配层组装输入（ctx 作用域递达的真实官方服务切片——官方类型单源） */
export interface OpenSessionServices {
  readonly uiWorkspace: Pick<UiWorkspace, 'openWorkspace' | 'openSession'>
  readonly agentPresets: Pick<ClientRemote['agentPresets'], 'select'>
  readonly sessions: Pick<ISessions, 'binding'>
  readonly conversation: {
    readonly input: Pick<SessionInputResolver, 'for'>
  }
  /** 官方 workspaces.list 快照店（基线在场门数据源；缺席 = 不可核验即放行） */
  readonly workspaces?: Pick<IWorkspaces, 'list'>
}

/** 等待参数（缺省 50ms 轮询 / 2s 上限——测试可注入快参） */
export interface OpenSessionWaitOptions {
  readonly pollMs?: number
  readonly timeoutMs?: number
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/**
 * 官方 workspaces.list 快照 items 窄读（基线在场门数据源）；面缺席/读取异常 = undefined
 * （不可核验）。shape 单源 = IWorkspaces['list'] 快照的 items 行集。
 */
function workspaceSnapshotItemsOf(
  list: IWorkspaces['list'],
): readonly WorkspaceView[] | undefined {
  try {
    const snap = list.getSnapshot()
    return Array.isArray(snap.items) ? snap.items : undefined
  } catch {
    return undefined
  }
}

/**
 * 有界等待目标工作区进入官方基线（基线在场门单源）：官方 connectWorkspace 只查
 * 客户端本地快照，基线流未就位时盲委派必抛 unknown workspace。快照面缺席（形状漂移/旧
 * 环境）= 不可核验即放行（fail-open 官方原流，零新等待）；上限到点仍缺席 = 放行委派
 * （真不在场由官方 createFailed 口径呈现，错误面保真）。返回值 = 是否核验到在场。
 */
export async function waitForWorkspacePresent(
  list: IWorkspaces['list'],
  workspaceId: string,
  options?: OpenSessionWaitOptions,
): Promise<boolean> {
  const pollMs = options?.pollMs ?? 50
  const timeoutMs = options?.timeoutMs ?? 2000
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const items = workspaceSnapshotItemsOf(list)
    if (items === undefined) return true
    if (
      items.some(
        (row) =>
          typeof row?.workspaceId === 'string' &&
          row.workspaceId === workspaceId,
      )
    ) {
      return true
    }
    if (Date.now() >= deadline) return false
    await wait(pollMs)
  }
}

/**
 * 真实服务 → 平台窄面适配层。setDraft/submitDraft/focusComposer 经 `conversation.input.for
 * (binding.ctx)` 会话寻址（SessionInputResolver）；openSession 同步 retain(mainView) 在
 * replaceMain 内完成，但会话作用域物化为异步 fiber——binding 缺席时轮询等待（上限内重试）。
 * openWorkspace 先过官方基线在场门（waitForWorkspacePresent）。
 */
export function openSessionPlatformFrom(
  services: OpenSessionServices,
  options?: OpenSessionWaitOptions,
): OpenSessionPlatform {
  const pollMs = options?.pollMs ?? 50
  const timeoutMs = options?.timeoutMs ?? 2000
  async function bindingWithin(
    sessionId: string,
  ): Promise<SessionBinding | undefined> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const binding = services.sessions.binding(sessionIdOf(sessionId))
      if (binding !== undefined) return binding
      if (Date.now() >= deadline) return undefined
      await wait(pollMs)
    }
  }
  async function faceOf(sessionId: string): Promise<SessionInput | undefined> {
    const binding = await bindingWithin(sessionId)
    if (binding === undefined) return undefined
    try {
      return services.conversation.input.for(binding.ctx)
    } catch {
      return undefined
    }
  }
  return {
    openWorkspace: async (workspaceId, beforeOpen) => {
      const list = services.workspaces?.list
      if (list !== undefined)
        await waitForWorkspacePresent(list, workspaceId, { pollMs, timeoutMs })
      return services.uiWorkspace.openWorkspace(
        workspaceIdOf(workspaceId),
        beforeOpen,
      )
    },
    openSession: (sessionId) => {
      services.uiWorkspace.openSession(sessionTargetOf(sessionId))
    },
    selectPreset: (sessionId, presetId) =>
      services.agentPresets.select(sessionIdOf(sessionId), presetId),
    setDraft: async (sessionId, text) => {
      const face = await faceOf(sessionId)
      if (face === undefined) return false
      try {
        face.setDraft(text)
        return true
      } catch {
        return false
      }
    },
    submitDraft: (sessionId) => {
      const binding = services.sessions.binding(sessionIdOf(sessionId))
      if (binding === undefined) return false
      try {
        services.conversation.input.for(binding.ctx).submit()
        return true
      } catch {
        return false
      }
    },
    focusComposer: (sessionId) => {
      const binding = services.sessions.binding(sessionIdOf(sessionId))
      if (binding === undefined) return
      try {
        services.conversation.input.for(binding.ctx).focus()
      } catch {
        // best effort（兜底形态——聚焦失败静默，错误口径由 setDraft 阶段承载）
      }
    },
  }
}
