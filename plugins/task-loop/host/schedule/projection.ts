// forge/schedule 编排状态投影（forge-schedule-command 架构设计 §1，事件契约终形见
// specs/forge-schedule-chain-edit-and-chip/design/host.md §1-§2）：
// 官方 sessionProjections 服务为投影正门——本模块只产出该定义与配套读回/写入面，
// 形态逐条循 plugins/spec/host/collab/projection.ts 先例：
// 键 forgeSchedule、stateVersion 2（state 加 done、折叠语义改版——持久缓存按官方
// 判据弃用全量重折）、summary: false（不进 Session summary）。
// 折叠只接收本域会话事件 forge/schedule（契约取自 @dsh-forge/lib-api），按 action
// 分派各自的 strict schema：
//   - created：覆盖整状态（{ chainId, slugs, done: [], open: true }）——新链压掉旧链；
//   - node-done：slug 并入 done（幂等，重复收口不重复）；
//   - updated：slugs 整体替换，done 收敛为仍在新清单内的子集；
//   - stopped：置 open=false，chainId/slugs/done 原样保留（终态保留编排清单供读回）；
//   - 非本域事件 Object.is 原样返回（官方折叠契约——零下游工作）；载荷不合法
//     （strict schema 防御读取）视同非本域事件，不抛。
// node-done / updated / stopped 三条先行公共守卫：链已结束（open=false）或
// chainId 与当前链不一致（含初始 null）→ 忽略（stopped 同样校验——历史缺口补齐）。
// 链头由 done 推导（chainHeadOf 只读状态）：head = slugs 中尚不在 done 的第一个；
// 完成标记单一事实源 = 投影 done，检查点现查回调已退役。
// 投影只折叠会话事件，不查数据库；客户端视图 = 状态原样（视图 = 状态序列化）。
//
// 折叠函数保持纯函数并单独导出，供不经注册机械直接单测。
// 本包不依赖官方投影包：注册缝以最小结构接口（SessionProjectionsFace，签名镜像
// 官方 register 契约——返回 Promise-like 句柄，须 await 后才能取 stateOf）注入，
// 正式装配由 host/index.ts 接线（缝缺席 = 注册跳过 + warn，spec 明文降级语义）。
import { z } from 'zod'
import { FORGE_SCHEDULE_EVENT_TYPE } from '@dsh-forge/lib-api/dto/forge'
import type { ForgeScheduleEventPayload } from '@dsh-forge/lib-api/dto/forge'
import { emitForgeDiag } from '../faces.js'
import type { ForgeDiagEmitFace } from '../faces.js'
import type { HandoffSessionFace } from '../progress/index.js'
import type { Session } from '@deepseek-ai/dsh-session'

/** 投影键（官方 ProjectionDefinition.key）。 */
export const FORGE_SCHEDULE_PROJECTION_KEY = 'forgeSchedule' as const

/** 投影状态结构版本：改字段或折叠语义必升版本（官方持久化缓存失效判据）。 */
export const FORGE_SCHEDULE_STATE_VERSION = 2

/** 停止原因值域（载荷契约注释同源——reason 仅 action='stopped' 携带）。 */
export const FORGE_SCHEDULE_STOP_REASONS = [
  'timeout',
  'halted',
  'restart-unresumable',
  'loop-stopped-by-user',
  'schedule-stopped-by-command',
  'chain-completed',
] as const

/**
 * 投影状态：当前链 id + 编排清单（存储序 = 编排顺序）+ 已收口节点清单（done——
 * 节点收口标记的单一事实源）+ 编排是否未结束。
 * 空日志初始态 slugs/done 为空数组——与「加集合之前逐字段相同」的键缺席纪律同形。
 */
export interface ForgeScheduleState {
  readonly chainId: string | null
  readonly slugs: readonly string[]
  readonly done: readonly string[]
  readonly open: boolean
}

// ─────────────────────────── 载荷 schema：按 action 分派（strict） ───────────────────────────

/** created：slugs 至少一项（min(1)——空清单视同非本域事件）。 */
const createdPayloadSchema = z
  .object({
    action: z.literal('created'),
    chainId: z.string().min(1),
    slugs: z.array(z.string().min(1)).min(1),
  })
  .strict()

/** node-done：单个收口节点 slug（min(1)）。 */
const nodeDonePayloadSchema = z
  .object({
    action: z.literal('node-done'),
    chainId: z.string().min(1),
    slug: z.string().min(1),
  })
  .strict()

/** updated：追加/移除后的完整清单，slugs 至少一项（min(1)）。 */
const updatedPayloadSchema = z
  .object({
    action: z.literal('updated'),
    chainId: z.string().min(1),
    slugs: z.array(z.string().min(1)).min(1),
  })
  .strict()

/** stopped：slugs 保持宽松（历史链读回兼容——现契约注释同口径）；reason 可选 min(1)。 */
const stoppedPayloadSchema = z
  .object({
    action: z.literal('stopped'),
    chainId: z.string().min(1),
    slugs: z.array(z.string().min(1)),
    reason: z.string().min(1).optional(),
  })
  .strict()

/** 投影状态 schema（官方持久化缓存校验用）。 */
export const forgeScheduleStateSchema = z
  .object({
    chainId: z.string().nullable(),
    slugs: z.array(z.string()),
    done: z.array(z.string()),
    open: z.boolean(),
  })
  .strict()

/** 客户端视图（视图 = 状态原样序列化）。 */
export interface ForgeScheduleView {
  readonly chainId: string | null
  readonly slugs: readonly string[]
  readonly done: readonly string[]
  readonly open: boolean
}

/** 客户端视图 schema。 */
export const forgeScheduleViewSchema = forgeScheduleStateSchema

export type ForgeScheduleEventData =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly ForgeScheduleEventData[]
  | { readonly [K in string]: ForgeScheduleEventData | undefined }

/** 官方 SessionEvent 消费切片（type + data，官方 plan 模式折叠同径）。 */
export interface ForgeScheduleEventSlice {
  readonly type: string
  readonly data: ForgeScheduleEventData | undefined
}

/** 空日志初始状态。 */
export function initForgeScheduleState(): ForgeScheduleState {
  return { chainId: null, slugs: [], done: [], open: false }
}

/**
 * 公共守卫（node-done / updated / stopped 三条先行）：链已结束或 chainId 与当前链
 * 不一致（含初始 chainId === null）→ 不属于当前链，忽略。
 */
function belongsToOpenChain(
  state: ForgeScheduleState,
  chainId: string,
): boolean {
  return state.open && state.chainId === chainId
}

/** created：覆盖整状态（新链压掉旧链）；载荷不合法视同非本域事件——原样返回。 */
function applyCreatedEvent(
  state: ForgeScheduleState,
  data: ForgeScheduleEventData | undefined,
): ForgeScheduleState {
  const payload = createdPayloadSchema.safeParse(data)
  if (!payload.success) return state
  return {
    chainId: payload.data.chainId,
    slugs: payload.data.slugs,
    done: [],
    open: true,
  }
}

/**
 * node-done：slug 并入 done。链外节点（不在 slugs）忽略；重复收口幂等（已含原样返回）。
 */
function applyNodeDoneEvent(
  state: ForgeScheduleState,
  data: ForgeScheduleEventData | undefined,
): ForgeScheduleState {
  const payload = nodeDonePayloadSchema.safeParse(data)
  if (!payload.success || !belongsToOpenChain(state, payload.data.chainId))
    return state
  if (!state.slugs.includes(payload.data.slug)) return state
  if (state.done.includes(payload.data.slug)) return state
  return {
    chainId: state.chainId,
    slugs: state.slugs,
    done: [...state.done, payload.data.slug],
    open: true,
  }
}

/**
 * updated：slugs 整体替换（追加/移除后的完整清单），done 收敛为仍在新清单内的子集
 * （被移除的是待执行节点不在 done 里；不在链内的 done 项丢弃）；chainId/open 不变。
 */
function applyUpdatedEvent(
  state: ForgeScheduleState,
  data: ForgeScheduleEventData | undefined,
): ForgeScheduleState {
  const payload = updatedPayloadSchema.safeParse(data)
  if (!payload.success || !belongsToOpenChain(state, payload.data.chainId))
    return state
  const slugs = payload.data.slugs
  return {
    chainId: state.chainId,
    slugs,
    done: state.done.filter((slug) => slugs.includes(slug)),
    open: true,
  }
}

/** stopped：置 open=false；chainId/slugs/done 原样保留（重复 stopped 折叠幂等）。 */
function applyStoppedEvent(
  state: ForgeScheduleState,
  data: ForgeScheduleEventData | undefined,
): ForgeScheduleState {
  const payload = stoppedPayloadSchema.safeParse(data)
  if (!payload.success || !belongsToOpenChain(state, payload.data.chainId))
    return state
  return {
    chainId: state.chainId,
    slugs: state.slugs,
    done: state.done,
    open: false,
  }
}

/**
 * 纯折叠：上一状态 + 一条会话事件 → 下一状态。
 * 官方约定：非本域事件必须原样返回同引用（Object.is 门——零下游工作）；
 * 载荷不合法视同非本域事件（防御读取，不抛）。
 */
export function applyForgeScheduleEvent(
  state: ForgeScheduleState,
  event: ForgeScheduleEventSlice,
): ForgeScheduleState {
  if (event.type !== FORGE_SCHEDULE_EVENT_TYPE) return state
  const action = readActionOf(event.data)
  switch (action) {
    case 'created':
      return applyCreatedEvent(state, event.data)
    case 'node-done':
      return applyNodeDoneEvent(state, event.data)
    case 'updated':
      return applyUpdatedEvent(state, event.data)
    case 'stopped':
      return applyStoppedEvent(state, event.data)
    default:
      return state
  }
}

function isRecordOf(
  data: ForgeScheduleEventData,
): data is Exclude<
  ForgeScheduleEventData,
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly ForgeScheduleEventData[]
> {
  return typeof data === 'object' && data !== null && !Array.isArray(data)
}

/** 事件载荷 action 判别读（防御读取——非对象/缺 action 返回 null 落 default 忽略）。 */
function readActionOf(data: ForgeScheduleEventData | undefined): string | null {
  if (data === undefined || !isRecordOf(data)) return null
  const action = data['action']
  return typeof action === 'string' ? action : null
}

/**
 * 链头读回：open 为假 = 无进行中编排（head = null）；
 * head = slugs 中尚不在 done 的第一个——完成标记单一事实源 = 投影 done；
 * 全部收口（done 覆盖 slugs）= null（编排结束推导）。
 */
export function chainHeadOf(state: ForgeScheduleState): {
  readonly head: string | null
  readonly open: boolean
} {
  if (!state.open) return { head: null, open: false }
  const head = state.slugs.find((slug) => !state.done.includes(slug)) ?? null
  return { head, open: true }
}

/** 编排是否未结束读回。 */
export function chainOpenOf(state: ForgeScheduleState): boolean {
  return state.open
}

/**
 * 投影定义工厂（官方 ProjectionDefinition 同形——init/apply 签名兼容官方
 * `(header, inheritedEventCount)` / `(state, event)` 契约）。
 * 客户端视图 = 状态原样序列化，summary: false。
 */
export function createForgeScheduleProjectionDefinition() {
  const view = (state: ForgeScheduleState): ForgeScheduleView => ({
    chainId: state.chainId,
    slugs: state.slugs,
    done: state.done,
    open: state.open,
  })
  return {
    key: FORGE_SCHEDULE_PROJECTION_KEY,
    stateVersion: FORGE_SCHEDULE_STATE_VERSION,
    stateSchema: forgeScheduleStateSchema,
    init: initForgeScheduleState,
    apply: applyForgeScheduleEvent,
    wire: {
      viewSchema: forgeScheduleViewSchema,
      view,
      summary: false as const,
    },
  }
}

export type ForgeScheduleProjectionDefinition = ReturnType<
  typeof createForgeScheduleProjectionDefinition
>

/** 官方 sessionProjections 消费切片：register(definition) → Promise-like 句柄。 */
export interface SessionProjectionsFace {
  register(
    definition: ForgeScheduleProjectionDefinition,
  ): PromiseLike<ForgeScheduleProjectionHandle>
}

/** 注册句柄消费切片：await 后按会话读投影状态（官方 handle.stateOf——会话锚为强制参数）。 */
export interface ForgeScheduleProjectionHandle {
  stateOf(session: HandoffSessionFace | Session | undefined): ForgeScheduleState
}

/**
 * 经官方 sessionProjections 缝注册投影定义。
 * register 返回 Promise-like 句柄——必须 await 后才能取 stateOf；本函数以
 * await 收口该时序，调用方拿到的一定是就绪句柄。
 */
export async function registerForgeScheduleProjection(
  sessionProjections: SessionProjectionsFace,
): Promise<ForgeScheduleProjectionHandle> {
  return await sessionProjections.register(
    createForgeScheduleProjectionDefinition(),
  )
}

/**
 * 向 owner 会话写入编排事件（appendSpecHandoffEvent 先例逐条同构）。
 * 不写的情形：会话缺席 / append 面缺席 / 子会话（header.origin = subagent）。
 * append 抛错 = warn 留痕（event 'forge-schedule'）不重试、不外抛。
 */
export function appendForgeScheduleEvent(
  session: HandoffSessionFace | undefined,
  payload: ForgeScheduleEventPayload,
  diag?: ForgeDiagEmitFace,
): void {
  if (session === undefined || typeof session.append !== 'function') return
  if (session.header?.origin === 'subagent') return
  try {
    session.append(FORGE_SCHEDULE_EVENT_TYPE, payload)
  } catch (cause) {
    emitForgeDiag(diag, {
      level: 'warn',
      event: 'forge-schedule',
      message: `编排事件写入失败（fail-soft 不阻指令）：action=${payload.action} chainId=${payload.chainId} ${cause instanceof Error ? cause.message : String(cause)}`,
      sessionId: session.id,
    })
  }
}

// ─────────────────────────── 官方会话事件类型（forge/progress 先例同型） ───────────────────────────

// ① merge-extensible：键合并进官方 SessionEventMap——宿主 append 调用点即得类型。
// 仅类型面（import type 随编译擦除，运行期零 import）。
import type { SessionEventMap } from '@deepseek-ai/dsh-session/types'

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** forge 编排状态变更（本插件写入；非模型面：不在 SurfaceEventType 集内，零回合唤醒）。 */
    'forge/schedule': ForgeScheduleEventPayload
  }
}

/** 表键身份锚（编译期断言：合并失败 = never 显形即编译错） */
export type ForgeScheduleEventKeyAssertion = Extract<
  keyof SessionEventMap,
  typeof FORGE_SCHEDULE_EVENT_TYPE
>

// ② 读侧词汇登记单点：FORGE_SCHEDULE_EVENT_TYPE 已由 progress/index.ts 的
// FORGE_KNOWN_SESSION_EVENT_TYPES 收敛登记（registerProgressEventVocabulary 幂等
// Set.add，host/index.ts 激活期调用点不变）——本侧只持编译期断言，不另设注册函数。
export type ForgeScheduleVocabularyAssertion = typeof FORGE_SCHEDULE_EVENT_TYPE
