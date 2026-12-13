// 1.45 随 dock tab 族注册面自 apps/web 平移本包（装配缝归插件域，AGENTS §1.3）。
// 会话动作纯函数族 + 打开新会话编排器 + Bug 快速路径自 apps/web 壳侧 plugin.ts 平移
// （fix-13 A4——dock tab 族注册面消费；壳侧消费面改经包窄子路径 client-ui/session-actions）。
// 服务面取法（M11 官方服务取法改造——镜像退役）：官方服务一律 type-only import 官方包取
// 真实类型（ISessions/IWorkspaces/UiWorkspace/Context），必需服务走静态 inject + ctx.<service>，
// 可降级服务 ctx.get 现查 + 消费点在场检查；零本地镜像零 reflect.get。
import { activeSessionIdOf } from '@dsh-forge/lib-ui/active-session'
import type { Context } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { SessionTarget } from '@deepseek-ai/dsh-api-session-controller/client'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type {
  IConversation,
  InsertReferenceRequest,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { UiWorkspace } from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { ClientRemote } from '@deepseek-ai/dsh-api-remotes/client'
import type { IWorkspaces } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { absentPresetSelectFailure, sessionsOf } from './open-session.js'
import { bugReferenceInsertOf } from './bug-refs/bug-source.js'
import { FORGE_BUG_SOURCE_NAME } from './official-seams.js'
import {
  createOpenSessionOrchestrator,
  openSessionPlatformFrom,
  insertReferenceAtTail,
  type OpenSessionOrchestrator,
  type ReferenceInsertServices,
} from './open-session.js'

/**
 * dsh 工作区 UI 服务（官方 UiWorkspace 消费面——fix-11 会话行打开正径 = openSession；
 * fix-42 项目行尾「新会话」钮 = startSession；m3.1 D6 openSession 增地址形态入参
 * （官方 SessionTarget——子会话经 {parentSessionId, childSessionId, mode} 打开）。
 */

/** 官方品牌 id 边界转换（官方 SessionId 为 compile-time brand——运行期零变化） */
const sessionIdOf = (id: string): SessionId => id as SessionId

// sessions 官方现查转出口（open-session.ts 单源——overview-dock-face 消费面保持窄子路径）
export { sessionsOf }

/**
 * 会话行父会话判读（纯函数——m3.1 D6 ⟞ 开面）：账本快照窄读 byId[sessionId].parentId
 * （快照异常 = undefined 走平开）。子会话在场 = 地址形态打开（官方 openChild
 * 同径），顶层会话 = 平开（e2e 合成执行会话等非子会话径）。
 */
export function sessionParentIdOf(
  list: ISessions['list'],
  sessionId: string,
): string | undefined {
  try {
    return list.getSnapshot().byId[sessionIdOf(sessionId)]?.parentId
  } catch {
    return undefined
  }
}

/** ⟞ 打开目标推导（纯函数）：父会话在场 = 地址形态；缺席 = 平开会话 id（官方 SessionTarget） */
export function workerOpenTarget(
  parentId: string | undefined,
  childSessionId: string,
): Parameters<UiWorkspace['openSession']>[0] {
  return parentId === undefined
    ? (childSessionId as SessionTarget)
    : ({
        parentSessionId: parentId,
        childSessionId,
        mode: 'unknown',
      } as SessionTarget)
}

/**
 * 账本行在场判定（纯函数——D6 修复面）：byId[sessionId] 行是否存在。行在场 → parentId
 * 判读一次即定（有无都定——顶层/子会话均不重拉）；行缺席（in-process worker 的 added
 * 广播未达/丢失——真实派发径的常见态）→ 需 refresh 全量基线后重判读。快照异常 = false。
 */
export function sessionRowInLedger(
  list: ISessions['list'],
  sessionId: string,
): boolean {
  try {
    return list.getSnapshot().byId[sessionIdOf(sessionId)] !== undefined
  } catch {
    return false
  }
}

/**
 * 账本父反查子会话（纯函数——⟞ 进行中 worker 兜底面）：byId 扫描 row.parentId ===
 * parentSessionId 的子行。taskKey 在场时优先按 displayTitle 前缀 `${taskKey} · ` 命中
 * 目标任务的子行（spawn 标签 = `${taskKey} · ${任务名}` 落账本 displayTitle——同父多
 * worker 判别单源）。带键无命中（标签漂移/旧数据/执行中 worker 账本行未落持久化）=
 * undefined——不回退兄弟子行（宁可行非交互不空跳）。无键（循环级近似）回退 updatedAt
 * 择新。零命中/快照异常 = undefined（调用面 no-op fail-soft）。
 */
export function workerChildSessionOf(
  list: ISessions['list'],
  parentSessionId: string,
  taskKey?: string,
): string | undefined {
  let byId: ReturnType<ISessions['list']['getSnapshot']>['byId']
  try {
    byId = list.getSnapshot().byId
  } catch {
    return undefined
  }
  const keyPrefix = taskKey === undefined ? undefined : `${taskKey} · `
  let bestId: string | undefined
  let bestUpdatedAt: number | undefined
  let keyedId: string | undefined
  for (const [sessionId, row] of Object.entries(byId)) {
    if (row.parentId !== parentSessionId) continue
    if (
      bestId === undefined ||
      row.updatedAt > (bestUpdatedAt ?? Number.NEGATIVE_INFINITY)
    ) {
      bestId = sessionId
      bestUpdatedAt = row.updatedAt
    }
    if (keyPrefix !== undefined && keyedId === undefined) {
      if (row.displayTitle.startsWith(keyPrefix)) keyedId = sessionId
    }
  }
  return taskKey === undefined ? bestId : keyedId
}

/**
 * 父反查 worker 子会话解析（纯异步面——⟞ 兜底径）：首扫账本；miss（in-process worker 的
 * added 广播未达——D6 修复面同款场景）→ refresh 全量基线一次后重扫（宿主 session.list
 * 读盘上报持久子会话行）；仍 miss / refresh 失败 = undefined fail-soft。
 */
export async function resolveWorkerChildSession(
  services: Pick<ISessions, 'list' | 'refresh'>,
  parentSessionId: string,
  taskKey?: string,
): Promise<string | undefined> {
  const first = workerChildSessionOf(services.list, parentSessionId, taskKey)
  if (first !== undefined) return first
  try {
    await services.refresh()
  } catch {
    return undefined
  }
  return workerChildSessionOf(services.list, parentSessionId, taskKey)
}

/**
 * 会话名解析（纯函数——task-ui-info-density-blitz S1 通道）：账本快照窄读
 * byId[sessionId].displayTitle。命中（非空串）= 返回标题；行缺席/快照异常/空串 =
 * undefined（调用方回退显示 sessionId——fail-soft）。
 */
export function sessionTitleOf(
  list: ISessions['list'],
  sessionId: string,
): string | undefined {
  try {
    const title = list.getSnapshot().byId[sessionIdOf(sessionId)]?.displayTitle
    return title !== '' ? title : undefined
  } catch {
    return undefined
  }
}

/**
 * 会话名解析器组装（S1 通道——shell.overlay inject face 递达 ShellHost → 任务弹窗组件
 * 的闭包面）：账本快照源（sessions.list）单源，缺省 undefined 回退归调用方。
 */
export function makeSessionTitleResolver(
  sessions: Pick<ISessions, 'list'>,
): (sessionId: string) => string | undefined {
  return (sessionId: string): string | undefined =>
    sessionTitleOf(sessions.list, sessionId)
}

/**
 * 打开会话（判读式统一径——D6 修复面）：显式父（库侧权威——任务挂接双源卡的 link 派发
 * 会话 = worker 的 durable 父）仅在账本缺行时直接 SubagentAddress 形态打开；账本行在场 =
 * 宿主持久化父子关系为权威，按行自身 parentId 判读。无显式父 → 账本 parentId 判读 →
 * 子会话 = 官方地址形态（openChild 同径），顶层 = 平开。账本缺行 → refresh 全量基线后
 * 重判读一次；refresh 失败/仍缺行 = 平开。行在场路径零异步。官方面异常 fail-soft 不外溢。
 * 悬浮面板 ⟞ 与任务详情执行会话 pill 两消费面共用。
 */
export function openSessionWithLedgerAddress(
  services: {
    readonly sessions: Pick<ISessions, 'list' | 'refresh'>
    readonly uiWorkspace: Pick<UiWorkspace, 'openSession'>
  },
  sessionId: string,
  parentSessionId?: string,
): void {
  const openWith = (parentId: string | undefined): void => {
    try {
      services.uiWorkspace.openSession(workerOpenTarget(parentId, sessionId))
    } catch {
      // fail-soft：无会话面（会话卸载瞬态）——点击不外溢
    }
  }
  if (
    parentSessionId !== undefined &&
    !sessionRowInLedger(services.sessions.list, sessionId)
  ) {
    openWith(parentSessionId)
    return
  }
  const parentId = sessionParentIdOf(services.sessions.list, sessionId)
  if (
    parentId !== undefined ||
    sessionRowInLedger(services.sessions.list, sessionId)
  ) {
    openWith(parentId)
    return
  }
  const refresh = services.sessions.refresh
  if (typeof refresh !== 'function') {
    openWith(undefined)
    return
  }
  void Promise.resolve(refresh.call(services.sessions))
    .catch(() => undefined)
    .then(() => {
      openWith(sessionParentIdOf(services.sessions.list, sessionId))
    })
}

/**
 * 会话改名官方面组装（D45——官方 RenameSession 适配同径）：`sessions.using` 借用
 * 会话作用域引用 → `reference.binding.session.rename(title)`（RemoteResult 信封——
 * !ok 抛 `error.message`）。using 缺席（上游面漂移）= 返回 undefined → 面板改名菜单项
 * 不呈现。binding.session.rename 缺席（会话未就绪/面漂移）= 调用期拒绝 → 改名模态
 * 呈现错误。
 */
export function makeSessionRenameFace(
  sessions: Pick<ISessions, 'using'>,
): ((sessionId: string, title: string) => Promise<void>) | undefined {
  if (typeof sessions.using !== 'function') return undefined
  return async (sessionId: string, title: string): Promise<void> => {
    const result = await sessions
      .using(
        sessionIdOf(sessionId),
        { source: 'workspaceOperation' },
        (reference) => reference.binding.session.rename(title),
      )
      .catch((cause: unknown) => {
        throw cause instanceof Error ? cause : new Error(String(cause))
      })
    if (!result.ok) {
      throw new Error(result.error.message || '会话改名被拒绝')
    }
  }
}

/**
 * 会话行动作注入面（D45——sidebar.workspaces 洞位 inject face 的会话行动作段）：逐位
 * 探测官方面在场性，缺席（上游面漂移）= 键缺席 → 面板对应动作钮/菜单项不呈现。归档
 * 拒绝（运行中会话 workspace/session-active）原样上抛给面板（停止并归档确认流消费）。
 */
export function sessionActionFaceOf(services: {
  readonly uiWorkspace: UiWorkspace
  readonly sessions: Pick<ISessions, 'using'>
}): {
  archiveSession?: (
    sessionId: string,
    options?: { readonly stopActivity?: boolean },
  ) => Promise<void>
  unarchiveSession?: (sessionId: string) => Promise<void>
  pinSession?: (sessionId: string) => Promise<void>
  unpinSession?: (sessionId: string) => Promise<void>
  forkSession?: (sessionId: string) => Promise<unknown>
  renameSession?: (sessionId: string, title: string) => Promise<void>
} {
  const face: {
    archiveSession?: (
      sessionId: string,
      options?: { readonly stopActivity?: boolean },
    ) => Promise<void>
    unarchiveSession?: (sessionId: string) => Promise<void>
    pinSession?: (sessionId: string) => Promise<void>
    unpinSession?: (sessionId: string) => Promise<void>
    forkSession?: (sessionId: string) => Promise<unknown>
    renameSession?: (sessionId: string, title: string) => Promise<void>
  } = {}
  const { uiWorkspace, sessions } = services
  if (typeof uiWorkspace.archiveSession === 'function') {
    face.archiveSession = (sessionId, options) =>
      uiWorkspace.archiveSession(sessionIdOf(sessionId), options)
  }
  if (typeof uiWorkspace.unarchiveSession === 'function') {
    face.unarchiveSession = (sessionId) =>
      uiWorkspace.unarchiveSession(sessionIdOf(sessionId))
  }
  if (typeof uiWorkspace.pinSession === 'function') {
    face.pinSession = (sessionId) =>
      uiWorkspace.pinSession(sessionIdOf(sessionId))
  }
  if (typeof uiWorkspace.unpinSession === 'function') {
    face.unpinSession = (sessionId) =>
      uiWorkspace.unpinSession(sessionIdOf(sessionId))
  }
  if (typeof uiWorkspace.forkSession === 'function') {
    face.forkSession = (sessionId) =>
      uiWorkspace.forkSession(sessionIdOf(sessionId))
  }
  const renameSession = makeSessionRenameFace(sessions)
  if (renameSession !== undefined) face.renameSession = renameSession
  return face
}

/**
 * 文档地址 → chip 标题（末段文件名——`dsh-resource://dswf-doc/<id>/<docRel>` 末段；
 * 与 dock-tabs.tsx 地址编解码同源格式，plugin.test 字面量 pin 两侧一致）。
 */
export function docTabTitle(address: string): string {
  const lastSlash = address.lastIndexOf('/')
  return lastSlash === -1 || lastSlash === address.length - 1
    ? address
    : address.slice(lastSlash + 1)
}

/**
 * 打开新会话编排器组装（4.6 Integration #5 消费面）：openSessionPlatformFrom 真实服务
 * 适配——conversation / ctx.remote.agentPresets **调用期惰性解析**（不进 inject 数组：
 * 服务缺席 = 各阶段 fail-soft 降级——create/draft 阶段错误上报，不炸壳）。
 * uiWorkspace.openWorkspace 经消费点在场检查（reuse-or-create blank + beforeOpen 回传
 * sessionId）。
 */
export function buildOpenSessionOrchestrator(
  clientCtx: Context,
  uiWorkspace: UiWorkspace,
  sessions: ISessions,
  workspaces?: IWorkspaces,
): OpenSessionOrchestrator {
  /** conversation 服务现查（可降级——未 inject 服务经 ctx.get 读，缺席 = undefined） */
  const conversationSvc = (): IConversation | undefined =>
    clientCtx.get('conversation')
  /** remote.agentPresets 现查（可降级——ctx.get('remote') 缺席 = undefined fail-soft） */
  const agentPresetsSvc = (): ClientRemote['agentPresets'] | undefined =>
    clientCtx.get('remote')?.agentPresets
  const services = {
    uiWorkspace: {
      openWorkspace: (workspaceId, beforeOpen) => {
        if (typeof uiWorkspace.openWorkspace !== 'function') {
          return Promise.reject(
            new Error('uiWorkspace.openWorkspace 缺席（上游面漂移）'),
          )
        }
        return uiWorkspace.openWorkspace(workspaceId, beforeOpen)
      },
      openSession: (sessionId) => {
        uiWorkspace.openSession(sessionId)
      },
    },
    agentPresets: {
      select: (sessionId, presetId) => {
        const select = agentPresetsSvc()?.select
        if (select === undefined) {
          return Promise.resolve(
            absentPresetSelectFailure('ctx.remote.agentPresets.select 缺席'),
          )
        }
        return select(sessionId, presetId)
      },
    },
    sessions: {
      binding: (sessionId) => sessions.binding(sessionId),
    },
    conversation: {
      input: {
        for: (actx: Context) => {
          const resolved = conversationSvc()?.input.for(actx)
          if (resolved === undefined) {
            throw new Error('conversation.input.for 缺席（会话输入缝未就绪）')
          }
          return resolved
        },
      },
    },
    // 基线在场门数据源（open-session.ts waitForWorkspacePresent）
    ...(workspaces !== undefined
      ? { workspaces: { list: workspaces.list } }
      : {}),
  } satisfies Parameters<typeof openSessionPlatformFrom>[0]
  return createOpenSessionOrchestrator(openSessionPlatformFrom(services))
}

/** Bug 快速路径输入（1.4——Bug 子 tab 行「添加到会话」；summary = chip label 主键） */
export interface BugQuickAddInput {
  readonly bugId: string
  readonly summary: string
}

/** Bug 快速路径动作面（概览 dock tab 注入面——Bug 子 tab 行按钮消费） */
export type BugQuickAddFn = (
  bug: BugQuickAddInput,
  workspaceId: string | null,
) => Promise<void>

/**
 * Bug 引用插入服务切片组装（scoped 事件发射三件套——sessions.binding / conversation.input.for /
 * actx.bail；1.4 快速路径与 chip 重建缝共用：conversation 服务调用期惰性解析，bail 面
 * 缺席 = undefined 返回 → 判未应用走各自兜底）。
 */
function bugReferenceServicesOf(
  clientCtx: Context,
  sessions: ISessions,
): ReferenceInsertServices {
  return {
    sessions: {
      binding: (sessionId) => sessions.binding(sessionId),
    },
    conversation: {
      input: {
        for: (actx: Context) => {
          const resolved = clientCtx.get('conversation')?.input.for(actx)
          if (resolved === undefined) {
            throw new Error('conversation.input.for 缺席（会话输入缝未就绪）')
          }
          return resolved
        },
      },
    },
    // scoped 事件发射（官方 cordis bail——actx 作主语；官方 input-trigger execute 同径；
    // bail 面缺席 = undefined 返回 → 判未应用走兜底）
    bail: (actx, name, payload) =>
      typeof actx.bail === 'function' ? actx.bail(name, payload) : undefined,
  }
}

/**
 * Bug 快速路径组装（composer-bug-reference 1.4）：有活跃会话（账本快照 current 锚）→
 * 官方 scoped 事件 `slash/input-insert-reference`（span-CAS 基于 InputState.draftRev +
 * 草稿末尾——insertReferenceAtTail 单源）插入 T1 同构原子引用并还焦 composer；插入未获
 * 应用（缝缺席/相位守卫拒——韧性兜底同 open-session 兜底裁决刻度）或无活跃会话 → 既有
 * open-session 编排器开新会话，首条草稿预填该引用剪贴板投影（@[摘要](bug:<bugId>)）。
 * conversation 服务调用期惰性解析（buildOpenSessionOrchestrator 同配方）；workspaceId
 * 缺席 = 无锚不编排（点击 fail-soft 不外溢）。
 */
export function buildBugQuickAdder(
  clientCtx: Context,
  sessions: ISessions,
  orchestrator: OpenSessionOrchestrator,
  /** 插入时快照落缓存（dock 递达的 BugCard 全字段经此喂给 source；缺席 = 不落） */
  noteInserted?: (bug: BugQuickAddInput) => void,
): BugQuickAddFn {
  const services = bugReferenceServicesOf(clientCtx, sessions)
  return async (bug, workspaceId) => {
    // 外部插入径快照：dock 递达的是完整 BugCard（BugQuickAddInput 的结构超集——
    // 运行期全字段原样透传），不经 onPick 也能让 serialize 命中全卡
    noteInserted?.(bug)
    // chip 构造单一事实源（T1 bugReferenceInsertOf——@ 菜单 pick 产物同构）
    const reference: InsertReferenceRequest['reference'] = bugReferenceInsertOf(
      bug,
      FORGE_BUG_SOURCE_NAME,
    )
    const active = activeSessionIdOf(sessions.list)
    if (
      active !== undefined &&
      insertReferenceAtTail(services, active, reference)
    )
      return
    if (workspaceId === null) return
    await orchestrator.openSessionWithPreset({
      workspaceId,
      prefill: reference.clipboardText,
    })
  }
}
