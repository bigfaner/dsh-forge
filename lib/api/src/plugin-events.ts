// 插件间事件契约单源（design §2）。两插件（spec / task-loop）零 import，
// 协作只经本文件声明的类型化事件；插件源码不出现事件名字面量，消费一律经常量。
// emit / on 以最小能力面接口注入（与 cordis ctx.emit / ctx.on 同形）：
// 生产装配传 ctx 本体，测试在测试侧组合根传替身。
import { isDeliveryTier, type DeliveryTier } from './delivery-tiers.js'
import type { DiagEventPayload } from './diag.js'

export const SPEC_TIERS_QUERY_EVENT = 'forge/spec-tiers-query' as const

export interface SpecTiersQueryPayload {
  readonly projectKey: string
  readonly slug: string
}

export interface SpecTiersQueryResult {
  readonly tiers: readonly DeliveryTier[]
}

/**
 * 最小发射面：经 cordis serial 异步串行派发、await 取首个非空应答。
 * 官方语义核销（@deepseek-ai/cordis 4.1.0 lib/types/events.d.ts）：emit 同步派发且返回
 * void（:44），取不到监听方应答；serial 异步派发、返回首个非空返回值（:54）——spec 与
 * M1 spec 均定 serial，故本面允许同步值或 Promise<unknown>（bug e7a96eb6：此前按同步
 * emit 直读返回值当应答，真实 cordis 上恒 undefined）。
 */
export interface PluginEventEmit {
  (event: string, payload: unknown): unknown | Promise<unknown>
}

/** 最小挂接面：挂一个监听器，返回注销器（cordis on 同形） */
export interface PluginEventOn {
  (event: string, handler: (payload: unknown) => unknown): () => void
}

/** 应答良构：tiers 是数组且每个元素都在档位词表内；劣形一律视为降级 */
function isSpecTiersQueryResult(value: unknown): value is SpecTiersQueryResult {
  if (typeof value !== 'object' || value === null) return false
  const tiers = (value as { tiers?: unknown }).tiers
  return (
    Array.isArray(tiers) &&
    tiers.every((tier) => typeof tier === 'string' && isDeliveryTier(tier))
  )
}

/**
 * 调用方：现发不缓存（dsh 一切皆插件、可中途装卸，检测永不缓存——AGENTS §1.6）。
 * 返回 undefined = 无监听方 / 监听方抛错或 reject / 劣形应答；诊断留痕归调用方（cause 三分：
 * absent / error / malformed 在返回值上不可分辨，需分辨时调用方自己包 emit 计数）。
 * 异步 serial 面：await 发射结果（含 Promise 兑现/拒绝）后再做良构判定。
 */
export async function emitSpecTiersQuery(
  emit: PluginEventEmit,
  payload: SpecTiersQueryPayload,
): Promise<SpecTiersQueryResult | undefined> {
  try {
    const response: unknown = await emit(SPEC_TIERS_QUERY_EVENT, payload)
    return isSpecTiersQueryResult(response) ? response : undefined
  } catch {
    return undefined
  }
}

/** 提供方：类型化挂接，返回注销器（转发 cordis on 的 disposer） */
export function onSpecTiersQuery(
  on: PluginEventOn,
  handler: (payload: SpecTiersQueryPayload) => SpecTiersQueryResult,
): () => void {
  return on(SPEC_TIERS_QUERY_EVENT, (payload) =>
    handler(payload as SpecTiersQueryPayload),
  )
}

// ─────────────────────────── M1 六事件契约（plugin-interaction-contract §1.1 事件契约表） ───────────────────────────

/** 诊断发射面（最小能力面——生产装配传 emitDiag 适配闭包，测试传替身） */
export interface DiagSink {
  (payload: DiagEventPayload): void
}

/** Spec 状态机值域（六态——spec 域 status-machines/entities §3 ck_spec_specs_status 快照镜像） */
export type SpecStatus =
  | 'draft'
  | 'awaiting_approval'
  | 'approved'
  | 'in_progress'
  | 'awaiting_acceptance'
  | 'completed'

// ── 只告知（emit 分发）：forge/loop-started、forge/task-settled（task-loop→spec）、forge/spec-transitioned（spec→forge）

export const FORGE_LOOP_STARTED = 'forge/loop-started' as const

export interface LoopStartedPayload {
  readonly projectKey: string
  readonly containerSlug: string
  readonly sessionId: string
}

export const FORGE_TASK_SETTLED = 'forge/task-settled' as const

export interface TaskSettledPayload {
  readonly projectKey: string
  readonly containerSlug: string
  readonly taskLocalId: string
  readonly result: 'success'
}

export const FORGE_SPEC_TRANSITIONED = 'forge/spec-transitioned' as const

export interface SpecTransitionedPayload {
  readonly projectKey: string
  readonly specSlug: string
  readonly from: string
  readonly to: string
}

// ── 要数据（serial 分发）：三个查询事件

export const FORGE_TASK_SETTLEMENTS_QUERY =
  'forge/task-settlements-query' as const

/** task-loop matchAcSettlements 聚合行（与 spec 侧 AcMatchRow 同形——契约单源） */
export interface AcMatchRow {
  readonly criterion: string
  readonly met: boolean
  readonly evidence?: string
  readonly taskRefs?: readonly string[]
  readonly unmatched?: boolean
}

/** AC 结算聚合（matches 与 criteria 等长同序——spec → task-loop 回查） */
export interface TaskSettlementsAggregate {
  readonly matches: readonly AcMatchRow[]
  readonly unmatched: readonly string[]
}

export interface TaskSettlementsQueryInput {
  readonly projectKey: string
  readonly criteria: readonly string[]
  readonly containerSlugs?: readonly string[]
}

export const FORGE_SPEC_LIST_QUERY = 'forge/spec-list-query' as const

export interface SpecListQueryInput {
  readonly cwd: string
  readonly statusFilter?: readonly SpecStatus[]
}

/** spec 清单行（每行带 status，调用方据以区分状态） */
export interface SpecListRow {
  readonly slug: string
  readonly status: SpecStatus
}

export const FORGE_SPEC_ANCHOR_QUERY = 'forge/spec-anchor-query' as const

export interface SpecAnchorQueryInput {
  readonly cwd: string
  readonly slug: string
}

/** 锚快照（形态沿用 spec 域 getSpecAnchor 现形——roadmap/milestone 锚） */
export interface SpecAnchorSnapshot {
  readonly specStatus: SpecStatus
  readonly milestone: {
    readonly title: string
    readonly seq: number
    readonly roadmapTitle: string
  } | null
  readonly enteredAt: string
}

// ── cordis Events 接口扩展（官方机械：@deepseek-ai/cordis lib/types/events.d.ts——
//    Events 值域 = 监听器签名；emit 同步派发返回 void（:44），serial 取首个非空应答（:54））

declare module '@deepseek-ai/cordis' {
  interface Events {
    'forge/loop-started': (payload: LoopStartedPayload) => void
    'forge/task-settled': (payload: TaskSettledPayload) => void
    'forge/spec-transitioned': (payload: SpecTransitionedPayload) => void
    'forge/task-settlements-query': (
      input: TaskSettlementsQueryInput,
    ) => Promise<TaskSettlementsAggregate>
    'forge/spec-list-query': (
      input: SpecListQueryInput,
    ) => Promise<readonly SpecListRow[]>
    'forge/spec-anchor-query': (
      input: SpecAnchorQueryInput,
    ) => Promise<SpecAnchorSnapshot>
  }
}

// ── 三个告知事件：发射（emit 同步派发返回 void）与类型化挂接（退订器透传）

export function emitForgeLoopStarted(
  emit: PluginEventEmit,
  payload: LoopStartedPayload,
): void {
  emit(FORGE_LOOP_STARTED, payload)
}

export function emitForgeTaskSettled(
  emit: PluginEventEmit,
  payload: TaskSettledPayload,
): void {
  emit(FORGE_TASK_SETTLED, payload)
}

export function emitForgeSpecTransitioned(
  emit: PluginEventEmit,
  payload: SpecTransitionedPayload,
): void {
  emit(FORGE_SPEC_TRANSITIONED, payload)
}

export function onForgeLoopStarted(
  on: PluginEventOn,
  listener: (payload: LoopStartedPayload) => void | Promise<void>,
): () => void {
  return on(FORGE_LOOP_STARTED, (payload) =>
    listener(payload as LoopStartedPayload),
  )
}

export function onForgeTaskSettled(
  on: PluginEventOn,
  listener: (payload: TaskSettledPayload) => void | Promise<void>,
): () => void {
  return on(FORGE_TASK_SETTLED, (payload) =>
    listener(payload as TaskSettledPayload),
  )
}

export function onForgeSpecTransitioned(
  on: PluginEventOn,
  listener: (payload: SpecTransitionedPayload) => void | Promise<void>,
): () => void {
  return on(FORGE_SPEC_TRANSITIONED, (payload) =>
    listener(payload as SpecTransitionedPayload),
  )
}

// ── 三个 serial 查询事件：提供方类型化挂接（与告知事件 onForge* 同形——串行查询的
//    消费方判定走 lib-call，不靠文本子串）。载荷入参类型化；返回值 unknown 透传——
//    各提供方回传自己的域聚合（task-loop AcSettlementsAggregate 的 taskRefs 为
//    TaskRef 对象、spec 锚快照可 undefined），线形态以发射侧契约类型为准，挂接面
//    不二次约束域形态（fix-4）。 ──

export function onForgeTaskSettlementsQuery(
  on: PluginEventOn,
  handler: (payload: TaskSettlementsQueryInput) => unknown,
): () => void {
  return on(FORGE_TASK_SETTLEMENTS_QUERY, (payload) =>
    handler(payload as TaskSettlementsQueryInput),
  )
}

export function onForgeSpecListQuery(
  on: PluginEventOn,
  handler: (payload: SpecListQueryInput) => unknown,
): () => void {
  return on(FORGE_SPEC_LIST_QUERY, (payload) =>
    handler(payload as SpecListQueryInput),
  )
}

export function onForgeSpecAnchorQuery(
  on: PluginEventOn,
  handler: (payload: SpecAnchorQueryInput) => unknown,
): () => void {
  return on(FORGE_SPEC_ANCHOR_QUERY, (payload) =>
    handler(payload as SpecAnchorQueryInput),
  )
}

// ── 三个 serial 查询事件：统一 `T | undefined` 降级口径——
//    undefined = 无监听方（cordis serial 返回 undefined）/ 监听方抛错或 reject（捕获后经可选 diag 留 warn）；
//    `[]` 是合法空答复（serial 分发中非 null/false/undefined，会终止分发），与 undefined 严格区分。

async function querySerial<T>(
  emit: PluginEventEmit,
  event: string,
  input: unknown,
  diag?: DiagSink,
): Promise<T | undefined> {
  try {
    const response: unknown = await emit(event, input)
    return response as T | undefined
  } catch (cause) {
    diag?.({
      level: 'warn',
      process: 'main',
      event,
      message: `serial 查询降级（无监听方口径）：${cause instanceof Error ? cause.message : String(cause)}`,
    })
    return undefined
  }
}

export function queryForgeTaskSettlements(
  emit: PluginEventEmit,
  input: TaskSettlementsQueryInput,
  diag?: DiagSink,
): Promise<TaskSettlementsAggregate | undefined> {
  return querySerial<TaskSettlementsAggregate>(
    emit,
    FORGE_TASK_SETTLEMENTS_QUERY,
    input,
    diag,
  )
}

export function queryForgeSpecList(
  emit: PluginEventEmit,
  input: SpecListQueryInput,
  diag?: DiagSink,
): Promise<readonly SpecListRow[] | undefined> {
  return querySerial<readonly SpecListRow[]>(
    emit,
    FORGE_SPEC_LIST_QUERY,
    input,
    diag,
  )
}

export function queryForgeSpecAnchor(
  emit: PluginEventEmit,
  input: SpecAnchorQueryInput,
  diag?: DiagSink,
): Promise<SpecAnchorSnapshot | undefined> {
  return querySerial<SpecAnchorSnapshot>(
    emit,
    FORGE_SPEC_ANCHOR_QUERY,
    input,
    diag,
  )
}
