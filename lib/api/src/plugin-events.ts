// 插件间事件契约单源（design §2）。两插件（spec / task-loop）零 import，
// 协作只经本文件声明的类型化事件；插件源码不出现事件名字面量，消费一律经常量。
// emit / on 以最小能力面接口注入（与 cordis ctx.emit / ctx.on 同形）：
// 生产装配传 ctx 本体，测试在测试侧组合根传替身。
import { isDeliveryTier, type DeliveryTier } from './delivery-tiers.js'
import type { DiagEventPayload } from './diag.js'
import type { ExpertProfile } from './expert-squad.js'
import type {
  BugsServicePort,
  DirFactsPort,
  ProjectResolutionPort,
  ProjectsServicePort,
  WorktreeServicePort,
} from './ports.js'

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
    'forge/project-ports-query': () => Promise<ProjectPortsSnapshot>
    'forge/expert-root-declared': (payload: ExpertRootDeclaredPayload) => void
    'forge/expert-roots-request': (payload: ExpertRootsRequestPayload) => void
    'forge/expert-profile-query': (
      input: ExpertProfileQueryInput,
    ) => Promise<ExpertProfileQueryResult>
    'forge/expert-list-query': (
      input: ExpertListQueryPayload,
    ) => Promise<readonly ExpertListRow[]>
    'forge/dir-keys-declared': (payload: DirKeysDeclaredPayload) => void
    'forge/dir-keys-request': (payload: DirKeysRequestPayload) => void
    'forge/dir-keys-withdrawn': (payload: DirKeysWithdrawnPayload) => void
    'forge/plugin-presence-query': (
      input: PluginPresenceQueryInput,
    ) => PluginPresenceAnswer | undefined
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
//    undefined = 无监听方 / 监听方抛错或 reject / 显式空应答（经 diag 留一条中性 warn——
//    cordis serial 三者不可分辨，文案不写成「无监听方」）；
//    `[]` 是合法空答复（serial 分发中非 null/false/undefined，会终止分发），与 undefined 严格区分。

/**
 * 应答良构谓词（可选机制参数——事件专属谓词由接入方逐个传入）：
 * true = 应答良构原样透传；字符串 = 劣形原因（留带原因的 warn 后降级 undefined）。
 */
export type QueryAnswerPredicate = (response: unknown) => true | string

// ── 六 serial 查询顶层形状谓词（bug 96f9bbc5：校验口径与 emitSpecTiersQuery 的
//    isSpecTiersQueryResult 对齐——校验深度为顶层形状，不深挖嵌套结构；清单类查询
//    [] 是合法应答。一个事件一个具名谓词，平铺 if-return，无嵌套三元。）

/** task-settlements 应答良构：对象且 matches / unmatched 均为数组（行元素不深挖） */
export function isTaskSettlementsAggregateAnswer(
  response: unknown,
): true | string {
  if (typeof response !== 'object' || response === null) return '应答不是对象'
  const shape = response as Partial<TaskSettlementsAggregate>
  if (!Array.isArray(shape.matches)) return 'matches 不是数组'
  if (!Array.isArray(shape.unmatched)) return 'unmatched 不是数组'
  return true
}

/** spec-list 应答良构：行数组（[] 是合法空清单） */
export function isSpecListRowsAnswer(response: unknown): true | string {
  if (!Array.isArray(response)) return '应答不是行数组'
  return true
}

/** spec-anchor 应答良构：对象且 specStatus / enteredAt 为字符串、milestone 为 null 或对象 */
export function isSpecAnchorSnapshotAnswer(response: unknown): true | string {
  if (typeof response !== 'object' || response === null) return '应答不是对象'
  const shape = response as Partial<SpecAnchorSnapshot>
  if (typeof shape.specStatus !== 'string') return 'specStatus 不是字符串'
  if (shape.milestone !== null && typeof shape.milestone !== 'object')
    return 'milestone 不是 null 或对象'
  if (typeof shape.enteredAt !== 'string') return 'enteredAt 不是字符串'
  return true
}

/** project-ports 应答良构：对象（五缝键均可选缺席，空键对象合法） */
export function isProjectPortsSnapshotAnswer(response: unknown): true | string {
  if (typeof response !== 'object' || response === null) return '应答不是对象'
  return true
}

/** expert-profile 应答良构：对象且 miss 档（若在）取值在判别词表内 */
export function isExpertProfileQueryResultAnswer(
  response: unknown,
): true | string {
  if (typeof response !== 'object' || response === null) return '应答不是对象'
  const miss = (response as { miss?: unknown }).miss
  if (miss !== undefined && miss !== 'not-found' && miss !== 'disabled')
    return 'miss 档取值不在判别词表内'
  return true
}

/** expert-list 应答良构：行数组（[] 是合法空清单） */
export function isExpertListRowsAnswer(response: unknown): true | string {
  if (!Array.isArray(response)) return '应答不是行数组'
  return true
}

/** 空应答档（cordis serial 三不可分辨档：undefined / 显式 null / 显式 false 同归降级） */
function isEmptySerialAnswer(response: unknown): boolean {
  return response === undefined || response === null || response === false
}

/** 空应答中性降级诊断（文案不写成「无监听方」——缺席原因不可分辨） */
function warnEmptySerialAnswer(
  diag: DiagSink | undefined,
  event: string,
): void {
  diag?.({
    level: 'warn',
    process: 'main',
    event,
    message: `serial 查询空应答，降级返回 undefined（${event}：缺席原因不可分辨）`,
  })
}

async function querySerial<T>(
  emit: PluginEventEmit,
  event: string,
  input: unknown,
  diag?: DiagSink,
  isWellFormed?: QueryAnswerPredicate,
): Promise<T | undefined> {
  let response: unknown
  try {
    response = await emit(event, input)
  } catch (cause) {
    diag?.({
      level: 'warn',
      process: 'main',
      event,
      message: `serial 查询降级（监听方抛错或 reject）：${cause instanceof Error ? cause.message : String(cause)}`,
    })
    return undefined
  }
  if (isEmptySerialAnswer(response)) {
    warnEmptySerialAnswer(diag, event)
    return undefined
  }
  if (isWellFormed) {
    const verdict = isWellFormed(response)
    if (verdict !== true) {
      diag?.({
        level: 'warn',
        process: 'main',
        event,
        message: `serial 查询应答未过良构谓词，降级返回 undefined：${verdict}`,
      })
      return undefined
    }
  }
  return response as T
}

export function queryForgeTaskSettlements(
  emit: PluginEventEmit,
  input: TaskSettlementsQueryInput,
  diag?: DiagSink,
  isWellFormed: QueryAnswerPredicate = isTaskSettlementsAggregateAnswer,
): Promise<TaskSettlementsAggregate | undefined> {
  return querySerial<TaskSettlementsAggregate>(
    emit,
    FORGE_TASK_SETTLEMENTS_QUERY,
    input,
    diag,
    isWellFormed,
  )
}

export function queryForgeSpecList(
  emit: PluginEventEmit,
  input: SpecListQueryInput,
  diag?: DiagSink,
  isWellFormed: QueryAnswerPredicate = isSpecListRowsAnswer,
): Promise<readonly SpecListRow[] | undefined> {
  return querySerial<readonly SpecListRow[]>(
    emit,
    FORGE_SPEC_LIST_QUERY,
    input,
    diag,
    isWellFormed,
  )
}

export function queryForgeSpecAnchor(
  emit: PluginEventEmit,
  input: SpecAnchorQueryInput,
  diag?: DiagSink,
  isWellFormed: QueryAnswerPredicate = isSpecAnchorSnapshotAnswer,
): Promise<SpecAnchorSnapshot | undefined> {
  return querySerial<SpecAnchorSnapshot>(
    emit,
    FORGE_SPEC_ANCHOR_QUERY,
    input,
    diag,
    isWellFormed,
  )
}

// ─────────────────────────── M2 九事件契约（plugin-interaction-contract-m2 §事件契约表 / design §1） ───────────────────────────
//
// 形态沿用 M1 三件套：emit 同步派发、on 类型化挂接透传退订器、查询走 querySerial
// （T | undefined 降级、[] 合法、DiagSink 留痕）。bail 新增最小同步发射面 PluginEventBail。
// 类型单源偏差注记：ForgeExpertProfile 在 plugins/task-loop（lib 不反向 import 插件包），
// 档案查询结果用 lib 单源 ExpertProfile 承载；ForgeDirEntry 在 @dsh-forge/lib-path
// （lib/path → lib/api 依赖，反向即环），目录条目在本文件声明线形态松散档。

/** 最小 bail 发射面（cordis ctx.bail 同形——同步派发取首个非空应答） */
export interface PluginEventBail {
  (event: string, payload: unknown): unknown
}

// ── ① forge/project-ports-query（serial：task-loop、spec 问 project，取五缝端口）──

export const FORGE_PROJECT_PORTS_QUERY = 'forge/project-ports-query' as const

/** 无入参查询载荷（cordis emit 需携载荷位——空对象，语义上不可分辨字段） */
export interface ProjectPortsQueryPayload {}

/**
 * 五缝端口快照。单键缺席 = 该缝降级（undefined）；整体 undefined = 无应答（project
 * 缺席）——两级缺席由消费方各自降级。端口类型沿用 lib-api ports 单源（端口对象经
 * 事件返回，方法调用形态不变）。
 */
export interface ProjectPortsSnapshot {
  readonly 'forge.projects'?: ProjectsServicePort
  readonly 'forge.worktrees'?: WorktreeServicePort
  readonly 'forge.projectResolution'?: ProjectResolutionPort
  readonly 'forge.bugs'?: BugsServicePort
  readonly 'forge.dirFacts'?: DirFactsPort
}

// ── ② forge/expert-root-declared（emit：声明方 → expert-squad，广播档案目录）──

export const FORGE_EXPERT_ROOT_DECLARED = 'forge/expert-root-declared' as const

export interface ExpertRootDeclaredPayload {
  readonly pluginName: string
  readonly dir: string
}

// ── ③ forge/expert-roots-request（emit：expert-squad → 声明方，启动期补发请求）──

export const FORGE_EXPERT_ROOTS_REQUEST = 'forge/expert-roots-request' as const

export interface ExpertRootsRequestPayload {}

// ── ④ forge/expert-profile-query（serial：task-loop 问 expert-squad，四种返回形态）──

export const FORGE_EXPERT_PROFILE_QUERY = 'forge/expert-profile-query' as const

export interface ExpertProfileQueryInput {
  readonly key: string
}

/** 专家键不存在 / 已禁用的判别档（正常形态直接回档案对象） */
export type ExpertProfileMiss =
  | { readonly miss: 'not-found' }
  | { readonly miss: 'disabled' }

/**
 * 档案查询结果。正常 = ExpertProfile（lib 单源——档案形状不新增第二份）；
 * miss 档 = 键不存在 / 已禁用；undefined = 无应答（专家池未装载），由
 * query 帮助函数的 `T | undefined` 口径承载。
 */
export type ExpertProfileQueryResult = ExpertProfile | ExpertProfileMiss

// ── ⑤ forge/expert-list-query（serial：task-loop 问 expert-squad，取专家清单）──

export const FORGE_EXPERT_LIST_QUERY = 'forge/expert-list-query' as const

export interface ExpertListQueryPayload {}

export interface ExpertListRow {
  readonly key: string
  readonly title: string
}

// 返回 readonly ExpertListRow[]；[] 是合法空清单（serial 分发中非 null/false/undefined，
// 终止分发），与 undefined（无应答）严格区分。

// ── ⑥⑦⑧ forge/dir-keys-{declared,request,withdrawn}（emit：dirKeys 握手三事件）──

export const FORGE_DIR_KEYS_DECLARED = 'forge/dir-keys-declared' as const
export const FORGE_DIR_KEYS_REQUEST = 'forge/dir-keys-request' as const
export const FORGE_DIR_KEYS_WITHDRAWN = 'forge/dir-keys-withdrawn' as const

/**
 * 目录条目线形态（@dsh-forge/lib-path ForgeDirEntry 的松散档——依赖方向反不得再导出，
 * 结构与其 ForgeDirEntryLoose 校验档同形；条目本体仍由声明方按 lib-path 泛型档构造，
 * 线上只承载结构）。
 */
export interface DirKeysEntryWire {
  readonly description: string
  readonly deps: readonly string[]
  readonly params?: readonly string[]
  readonly resolve: (
    deps: Record<string, string>,
    params: Record<string, string>,
  ) => string
}

export interface DirKeysDeclaredPayload {
  /** 声明方插件名 */
  readonly declarer: string
  /** 键 = 目录键，值 = 条目 */
  readonly entries: Record<string, DirKeysEntryWire>
}
export interface DirKeysRequestPayload {}
export interface DirKeysWithdrawnPayload {
  readonly declarer: string
}

// ── ⑨ forge/plugin-presence-query（bail 同步：forge ↔ 五成员双向问询）──

export const FORGE_PLUGIN_PRESENCE_QUERY =
  'forge/plugin-presence-query' as const

export interface PluginPresenceQueryInput {
  /** 被问询插件名 */
  readonly plugin: string
}

/** 在场应答。不用裸布尔：false 在 cordis 分发中不终止、与无应答不可分辨 */
export interface PluginPresenceAnswer {
  readonly present: true
}

/** 应答良构：{ present: true } 对象形态（false / 劣形 / undefined 一律视同无应答） */
function isPresenceAnswer(value: unknown): value is PluginPresenceAnswer {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { present?: unknown }).present === true
  )
}

// ── ① 查询提供方挂接（on* 与 M1 serial 同形：载荷类型化、返回值 unknown 透传）──

export function onForgeProjectPortsQuery(
  on: PluginEventOn,
  handler: (payload: ProjectPortsQueryPayload) => unknown,
): () => void {
  return on(FORGE_PROJECT_PORTS_QUERY, (payload) =>
    handler(payload as ProjectPortsQueryPayload),
  )
}

export function queryForgeProjectPorts(
  emit: PluginEventEmit,
  diag?: DiagSink,
  isWellFormed: QueryAnswerPredicate = isProjectPortsSnapshotAnswer,
): Promise<ProjectPortsSnapshot | undefined> {
  return querySerial<ProjectPortsSnapshot>(
    emit,
    FORGE_PROJECT_PORTS_QUERY,
    {},
    diag,
    isWellFormed,
  )
}

// ── ②③ 专家声明广播（emit 同步派发返回 void——与 emitForgeLoopStarted 同形）──

export function emitForgeExpertRootDeclared(
  emit: PluginEventEmit,
  payload: ExpertRootDeclaredPayload,
): void {
  emit(FORGE_EXPERT_ROOT_DECLARED, payload)
}

export function emitForgeExpertRootsRequest(
  emit: PluginEventEmit,
  payload: ExpertRootsRequestPayload,
): void {
  emit(FORGE_EXPERT_ROOTS_REQUEST, payload)
}

export function onForgeExpertRootDeclared(
  on: PluginEventOn,
  listener: (payload: ExpertRootDeclaredPayload) => void | Promise<void>,
): () => void {
  return on(FORGE_EXPERT_ROOT_DECLARED, (payload) =>
    listener(payload as ExpertRootDeclaredPayload),
  )
}

export function onForgeExpertRootsRequest(
  on: PluginEventOn,
  listener: (payload: ExpertRootsRequestPayload) => void | Promise<void>,
): () => void {
  return on(FORGE_EXPERT_ROOTS_REQUEST, (payload) =>
    listener(payload as ExpertRootsRequestPayload),
  )
}

// ── ④⑤ 专家查询（serial）──

export function onForgeExpertProfileQuery(
  on: PluginEventOn,
  handler: (payload: ExpertProfileQueryInput) => unknown,
): () => void {
  return on(FORGE_EXPERT_PROFILE_QUERY, (payload) =>
    handler(payload as ExpertProfileQueryInput),
  )
}

export function queryForgeExpertProfile(
  emit: PluginEventEmit,
  input: ExpertProfileQueryInput,
  diag?: DiagSink,
  isWellFormed: QueryAnswerPredicate = isExpertProfileQueryResultAnswer,
): Promise<ExpertProfileQueryResult | undefined> {
  return querySerial<ExpertProfileQueryResult>(
    emit,
    FORGE_EXPERT_PROFILE_QUERY,
    input,
    diag,
    isWellFormed,
  )
}

export function onForgeExpertListQuery(
  on: PluginEventOn,
  handler: (payload: ExpertListQueryPayload) => unknown,
): () => void {
  return on(FORGE_EXPERT_LIST_QUERY, (payload) =>
    handler(payload as ExpertListQueryPayload),
  )
}

export function queryForgeExpertList(
  emit: PluginEventEmit,
  diag?: DiagSink,
  isWellFormed: QueryAnswerPredicate = isExpertListRowsAnswer,
): Promise<readonly ExpertListRow[] | undefined> {
  return querySerial<readonly ExpertListRow[]>(
    emit,
    FORGE_EXPERT_LIST_QUERY,
    {},
    diag,
    isWellFormed,
  )
}

// ── ⑥⑦⑧ dirKeys 握手（emit）──

export function emitForgeDirKeysDeclared(
  emit: PluginEventEmit,
  payload: DirKeysDeclaredPayload,
): void {
  emit(FORGE_DIR_KEYS_DECLARED, payload)
}

export function emitForgeDirKeysRequest(
  emit: PluginEventEmit,
  payload: DirKeysRequestPayload,
): void {
  emit(FORGE_DIR_KEYS_REQUEST, payload)
}

export function emitForgeDirKeysWithdrawn(
  emit: PluginEventEmit,
  payload: DirKeysWithdrawnPayload,
): void {
  emit(FORGE_DIR_KEYS_WITHDRAWN, payload)
}

export function onForgeDirKeysDeclared(
  on: PluginEventOn,
  listener: (payload: DirKeysDeclaredPayload) => void | Promise<void>,
): () => void {
  return on(FORGE_DIR_KEYS_DECLARED, (payload) =>
    listener(payload as DirKeysDeclaredPayload),
  )
}

export function onForgeDirKeysRequest(
  on: PluginEventOn,
  listener: (payload: DirKeysRequestPayload) => void | Promise<void>,
): () => void {
  return on(FORGE_DIR_KEYS_REQUEST, (payload) =>
    listener(payload as DirKeysRequestPayload),
  )
}

export function onForgeDirKeysWithdrawn(
  on: PluginEventOn,
  listener: (payload: DirKeysWithdrawnPayload) => void | Promise<void>,
): () => void {
  return on(FORGE_DIR_KEYS_WITHDRAWN, (payload) =>
    listener(payload as DirKeysWithdrawnPayload),
  )
}

// ── ⑨ 在场问询（bail 同步——签名不带 Promise，互斥守卫保持同步）──

export function onForgePluginPresenceQuery(
  on: PluginEventOn,
  handler: (
    payload: PluginPresenceQueryInput,
  ) => PluginPresenceAnswer | undefined,
): () => void {
  return on(FORGE_PLUGIN_PRESENCE_QUERY, (payload) =>
    handler(payload as PluginPresenceQueryInput),
  )
}

/**
 * 挂在场问询应答监听（被问方守卫段调用——先于本件对对侧的问询，同步段不跨 await）。
 * 只在被问名字 = self 时应答 { present: true }（被点名即自证在场）；问其它插件不代答
 * ——bail 取首个非空应答，代答会把别人的在场记到应答方头上。监听随调用方 fiber 卸载
 * 级联摘除（冲突 throw 即不留下应答面）。
 */
export function answerForgePluginPresenceQueries(
  on: PluginEventOn,
  self: string,
): () => void {
  return onForgePluginPresenceQuery(on, (query) =>
    query.plugin === self ? { present: true } : undefined,
  )
}

/**
 * 同步问询。true = 应答 { present: true }；false = 无应答 / 监听方抛错 / 劣形应答
 * （等同缺席）。bail 同步派发取首个非空应答（CORDIS_FACT）——本函数同步返回，
 * 守卫段不得跨 await。
 */
export function emitForgePluginPresenceQuery(
  bail: PluginEventBail,
  input: PluginPresenceQueryInput,
): boolean {
  try {
    return isPresenceAnswer(bail(FORGE_PLUGIN_PRESENCE_QUERY, input))
  } catch {
    return false
  }
}

/**
 * 成员侧互斥判据闭包：问询 forge 是否已激活（同步 bail——签名不带 Promise，
 * assertInstallMutex 守卫段不得跨 await）。ctx.bail 缺席（非 cordis 宿主）= 恒缺席
 * 放行（等同问询无人应答）。应答方 = forge apply 守卫段挂的 onForgePluginPresenceQuery
 * 监听（按被问名字自证在场）。与 lib-util FORGE_PKG 同值单源（跨包零 import 红线——
 * 同值对账 pin 归 plugins/forge/tests/install-mutex.test.ts）。
 */
export function forgePresenceProbeOf(ctx: unknown): () => boolean {
  const bail = (ctx as { bail?: PluginEventBail }).bail
  if (typeof bail !== 'function') return () => false
  const emit = bail.bind(ctx)
  return () =>
    emitForgePluginPresenceQuery(emit, { plugin: '@dsh-forge/forge' })
}

// ─────────────────────────── M3 事件类型化（plugin-interaction-contract-m3 §事件类型化） ───────────────────────────
//
// forge/progress 是官方 SessionEventMap 合并键的会话事件（非 cordis emit 通道）：写入方
// task-loop host 经 session.append 落 owner 会话日志，读取方 task-loop ui 经客户端事件流
// match 消费。事件名与线载荷类型在此恰一处定义；plugins 目录内的写入点与读取点一律引用
// 本文件常量——包内字面量或自定义常量即红（接线锚字面量禁令，扫描面 host/shared/ui）。
// 场景码词表（FORGE_PROGRESS_SCENARIO 及其派生类型）归 task-loop 插件域，不进 lib——
// 线载荷的 scenario 字段在本文件按宽松档（string）承载，词表窄收归消费方。

/** 'forge/progress' 会话事件类型键（SessionEventMap 合并键 = 客户端 match 判别字面量，双侧同源） */
export const FORGE_PROGRESS_EVENT_TYPE = 'forge/progress' as const

/** 池计数（折叠摘要行的进度段——claim 时点快照，可选） */
export interface ForgeProgressCounts {
  readonly pending: number
  readonly running: number
  readonly done: number
}

/**
 * 'forge/progress' 事件线载荷（SessionEventMap 合并值——纯 JSON）。
 * verb = 循环动词（用户视角动作词，无机制词）；scenario = 场景码（精确场景，新消费面
 * 以此为准——verb 保留向后兼容，旧事件流可读）。scenario 值域词表归 task-loop 域
 * （ForgeProgressScenario），本文件按宽松档承载。
 */
export interface ForgeProgressEventData {
  /** 任务源标识（/run-dag-tasks 绑定语义同源值） */
  readonly sourceSlug: string
  /**
   * 循环动词：claim=领取 / claim-resume=恢复领取 / settle=结算 / stop=停止 /
   * suspend=挂起待处置 / startup=启动 / retry=自动重试 / halt=受阻终局 /
   * timeout=超时终局 / finish-all=全部完成终局 / loop=循环级状态（无专属动词族） /
   * triage=处置分析（triage-progress-row——running/终态两用，终态折入 note）
   */
  readonly verb:
    | 'claim'
    | 'claim-resume'
    | 'settle'
    | 'stop'
    | 'suspend'
    | 'startup'
    | 'retry'
    | 'halt'
    | 'timeout'
    | 'finish-all'
    | 'loop'
    | 'triage'
  /** 结果状态（running=进行中 / completed=已完成 / blocked=阻塞 / interrupted=已中断） */
  readonly status: 'running' | 'completed' | 'blocked' | 'interrupted'
  /** 任务键（`slug/localId`——领取/结算/停止的归属任务；缺席 = 循环级事件） */
  readonly taskKey?: string
  /** 任务标题（人类视角行展示——领取/结算/停止等携带任务的事件在列） */
  readonly taskTitle?: string
  /**
   * 执行专家键（loop-card-task-context——claim 链解析带回，携带任务键的事件在列；
   * 缺席 = 未用类型/程序段 persona 形态兼容，旧事件流零回归）
   */
  readonly expertKey?: string
  /** worker 子会话 id（行点击跳转锚——spawn 成功后的事件在列） */
  readonly workerSessionId?: string
  /**
   * 处置 attempt 序号（triage 处置族专用——权威源 = 驱动器处置簿 attempts；
   * 消费端读本字段渲染「第 n 次」，禁止从 note 人类文案反解。缺席 = 非 triage 族/旧载荷）
   */
  readonly attempt?: number
  /** 场景码（{major}/{minor}——值域词表归 task-loop 域 ForgeProgressScenario；缺席 = 旧载荷兼容） */
  readonly scenario?: string
  /** 叙述注记（阻塞/挂起原因摘要等——用户/agent 双端可见） */
  readonly note?: string
  /** 池计数快照（claim 时点——可选） */
  readonly counts?: ForgeProgressCounts
  /** 时间戳（epoch 毫秒——驱动器发射点打点） */
  readonly at: number
}
