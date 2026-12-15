// 插件间事件契约单源（design §2）。两插件（spec / task-loop）零 import，
// 协作只经本文件声明的类型化事件；插件源码不出现事件名字面量，消费一律经常量。
// emit / on 以最小能力面接口注入（与 cordis ctx.emit / ctx.on 同形）：
// 生产装配传 ctx 本体，测试在测试侧组合根传替身。
import { z } from 'zod'
import { DELIVERY_TIERS, type DeliveryTier } from './delivery-tiers.js'
import type { DiagEventPayload } from './diag.js'
import type { ExpertProfile } from './expert-squad.js'
import type { TaskCard } from './dto/forge.js'
import type {
  BugsServicePort,
  DirFactsPort,
  ProjectResolutionPort,
  ProjectsServicePort,
  WorktreeServicePort,
} from './ports.js'

export const SPEC_TIERS_QUERY_EVENT = 'forge/spec-tiers-query' as const

/** 跨插件线值档（emit/on/bail 总线面载荷与应答的原始档——收窄见下方各事件专属 schema 谓词） */
const WIRE_VALUE_SCHEMA = z.unknown()
export type WireValue = z.infer<typeof WIRE_VALUE_SCHEMA>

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
 * void，取不到监听方应答；serial 异步派发、返回首个非空返回值——spec 与官方 spec 均定
 * serial，故本面允许同步值或 Promise<WireValue>（按同步 emit 直读返回值当应答会在真实
 * cordis 上恒 undefined）。
 */
export interface PluginEventEmit {
  (event: string, payload: WireValue): WireValue | Promise<WireValue>
}

/** 最小挂接面：挂一个监听器，返回注销器（cordis on 同形） */
export interface PluginEventOn {
  (event: string, handler: (payload: WireValue) => WireValue): () => void
}

// ─────────────────────────── 三件套泛型工厂（仅本文件内部使用，不导出） ───────────────────────────
//
// emit / on（告知档）/ on（查询档）/ query 四族同形实现各收敛为一处；工厂产物逐个具名导出
// （export const emitForgeXxx = ...），契约基线的接线锚按具名函数调用点采锚，调用方零改动。

/** emit 分发族：同步派发返回 void（cordis emit 同形） */
function makeEmit<P>(event: string) {
  return (emit: PluginEventEmit, payload: P): void => {
    emit(event, payload)
  }
}

/** on 告知族：监听方返回类型 `void | Promise<void>`（载荷类型化 + 转发注销器） */
function makeNotifyOn<P>(event: string) {
  return (
    on: PluginEventOn,
    listener: (payload: P) => void | Promise<void>,
  ): (() => void) => on(event, (payload) => listener(payload as P))
}

/**
 * on 查询族：监听方返回类型线值透传——各提供方回传自己的域聚合（task-loop
 * AcSettlementsAggregate 的 taskRefs 为 TaskRef 对象、spec 锚快照可 undefined），线形态
 * 以发射侧契约类型为准。R 缺省 WireValue；需要窄收的事件（onSpecTiersQuery）显式给 R。
 */
function makeQueryOn<P, R = WireValue>(event: string) {
  return (on: PluginEventOn, handler: (payload: P) => R): (() => void) =>
    on(event, (payload) => handler(payload as P))
}

/** query serial 族：统一 `T | undefined` 降级口径，事件专属良构谓词作缺省档 */
function makeQuery<I, T>(
  event: string,
  defaultPredicate: QueryAnswerPredicate,
) {
  return (
    emit: PluginEventEmit,
    input: I,
    diag?: DiagSink,
    isWellFormed: QueryAnswerPredicate = defaultPredicate,
  ): Promise<T | undefined> =>
    querySerial<T>(emit, event, input, diag, isWellFormed)
}

// 工厂覆盖不到而保留手写的函数清单（逐项，与下方实现一一对应）：
// - emitSpecTiersQuery：领域封装（发射 + 良构谓词 + 降级，非同形转发）。
// - queryForgeProjectPorts / queryForgeExpertList：无 input 入参的查询（工厂 query 形状带 input 位）。
// - onForgePluginPresenceQuery：监听方返回类型第三档 PluginPresenceAnswer | undefined（非 void | Promise<void>、非 unknown）。
// - answerForgePluginPresenceQueries / emitForgePluginPresenceQuery / forgePresenceProbeOf：在场问询领域封装（bail 同步、自证应答、ctx 探针）。
// - Events 接口的 declare module 类型级声明：类型级，不经工厂。

/** 应答良构：tiers 是数组且每个元素都在档位词表内；劣形一律视为降级 */
const SPEC_TIERS_QUERY_RESULT_SCHEMA = z.looseObject({
  tiers: z.array(z.enum(DELIVERY_TIERS)),
})

function isSpecTiersQueryResult(
  value: WireValue,
): value is SpecTiersQueryResult {
  return SPEC_TIERS_QUERY_RESULT_SCHEMA.safeParse(value).success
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
    const response: WireValue = await emit(SPEC_TIERS_QUERY_EVENT, payload)
    return isSpecTiersQueryResult(response) ? response : undefined
  } catch {
    return undefined
  }
}

/** 提供方：类型化挂接，返回注销器（转发 cordis on 的 disposer） */
export const onSpecTiersQuery = makeQueryOn<
  SpecTiersQueryPayload,
  SpecTiersQueryResult
>(SPEC_TIERS_QUERY_EVENT)

// ─────────────────────────── 六事件契约（plugin-interaction-contract §1.1 事件契约表） ───────────────────────────

/** 诊断发射面（最小能力面——生产装配传 emitDiag 适配闭包，测试传替身） */
export interface DiagSink {
  (payload: DiagEventPayload): void
}

/** Spec 状态机值域（七态——spec 域 status-machines/entities §3 ck_spec_specs_status 快照镜像） */
export type SpecStatus =
  | 'draft'
  | 'awaiting_approval'
  | 'approved'
  | 'in_progress'
  | 'awaiting_acceptance'
  | 'completed'
  | 'discarded'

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

// ── forge/retro-done（emit：task-loop→spec，Goal 自动确认——goal-auto-confirm-on-retro-done design §1）

export const FORGE_RETRO_DONE = 'forge/retro-done' as const

export interface RetroDonePayload {
  readonly projectKey: string
  readonly containerSlug: string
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
//    Events 值域 = 监听器签名；emit 同步派发返回 void，serial 取首个非空应答）

declare module '@deepseek-ai/cordis' {
  interface Events {
    /** 诊断事件域（DIAG_EVENT 单源 ./diag.js——订阅者 = forge bundle 的落盘器） */
    'diag/log': (payload: DiagEventPayload) => void
    'forge/loop-started': (payload: LoopStartedPayload) => void
    'forge/task-settled': (payload: TaskSettledPayload) => void
    'forge/spec-transitioned': (payload: SpecTransitionedPayload) => void
    'forge/retro-done': (payload: RetroDonePayload) => void
    'forge/task-settlements-query': (
      input: TaskSettlementsQueryInput,
    ) => Promise<TaskSettlementsAggregate>
    'forge/task-cards-query': (
      input: TaskCardsQueryInput,
    ) => Promise<readonly TaskCard[]>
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

// ── 三个告知事件：发射（emit 同步派发返回 void）与类型化挂接（退订器透传）——三件套泛型工厂产物

export const emitForgeLoopStarted =
  makeEmit<LoopStartedPayload>(FORGE_LOOP_STARTED)

export const emitForgeTaskSettled =
  makeEmit<TaskSettledPayload>(FORGE_TASK_SETTLED)

export const emitForgeSpecTransitioned = makeEmit<SpecTransitionedPayload>(
  FORGE_SPEC_TRANSITIONED,
)

export const onForgeLoopStarted =
  makeNotifyOn<LoopStartedPayload>(FORGE_LOOP_STARTED)

export const onForgeTaskSettled =
  makeNotifyOn<TaskSettledPayload>(FORGE_TASK_SETTLED)

export const onForgeSpecTransitioned = makeNotifyOn<SpecTransitionedPayload>(
  FORGE_SPEC_TRANSITIONED,
)

export const emitForgeRetroDone = makeEmit<RetroDonePayload>(FORGE_RETRO_DONE)

export const onForgeRetroDone = makeNotifyOn<RetroDonePayload>(FORGE_RETRO_DONE)

// ── 三个 serial 查询事件：提供方类型化挂接（工厂产物——串行查询的
//    消费方判定走 lib-call，不靠文本子串）。载荷入参类型化；返回值 unknown 透传。 ──

export const onForgeTaskSettlementsQuery =
  makeQueryOn<TaskSettlementsQueryInput>(FORGE_TASK_SETTLEMENTS_QUERY)

export const onForgeSpecListQuery = makeQueryOn<SpecListQueryInput>(
  FORGE_SPEC_LIST_QUERY,
)

export const onForgeSpecAnchorQuery = makeQueryOn<SpecAnchorQueryInput>(
  FORGE_SPEC_ANCHOR_QUERY,
)

// ── 三个 serial 查询事件：统一 `T | undefined` 降级口径——
//    undefined = 无监听方 / 监听方抛错或 reject / 显式空应答（经 diag 留一条中性 warn——
//    cordis serial 三者不可分辨，文案不写成「无监听方」）；
//    `[]` 是合法空答复（serial 分发中非 null/false/undefined，会终止分发），与 undefined 严格区分。

/**
 * 应答良构谓词（可选机制参数——事件专属谓词由接入方逐个传入）：
 * true = 应答良构原样透传；字符串 = 劣形原因（留带原因的 warn 后降级 undefined）。
 */
export type QueryAnswerPredicate = (response: WireValue) => true | string

// ── 六 serial 查询顶层形状谓词（校验口径与 isSpecTiersQueryResult 对齐；schema 收键
//    loose 档——键不剥、额外键透传；[] 是合法应答；劣形原因 = schema 自带文案经 verdictOf 留痕）

function verdictOf(schema: z.ZodType, response: WireValue): true | string {
  const parsed = schema.safeParse(response)
  return parsed.success
    ? true
    : (parsed.error.issues[0]?.message ?? '应答未过 schema 校验')
}

/** task-settlements 应答 schema：对象且 matches / unmatched 均为数组（元素形状不深挖——matches 行为聚合对象、unmatched 为判据字符串） */
const TASK_SETTLEMENTS_AGGREGATE_SCHEMA = z.looseObject(
  {
    matches: z.array(z.unknown(), 'matches 不是数组'),
    unmatched: z.array(z.unknown(), 'unmatched 不是数组'),
  },
  '应答不是对象',
)

function isTaskSettlementsAggregateAnswer(response: WireValue): true | string {
  return verdictOf(TASK_SETTLEMENTS_AGGREGATE_SCHEMA, response)
}

/** spec-list 应答 schema：行数组（[] 是合法空清单） */
const SPEC_LIST_ROWS_SCHEMA = z.array(z.looseObject({}), '应答不是行数组')

function isSpecListRowsAnswer(response: WireValue): true | string {
  return verdictOf(SPEC_LIST_ROWS_SCHEMA, response)
}

/** spec-anchor 应答 schema：对象且 specStatus / enteredAt 为字符串、milestone 为 null 或对象 */
const SPEC_ANCHOR_SNAPSHOT_SCHEMA = z.looseObject(
  {
    specStatus: z.string('specStatus 不是字符串'),
    milestone: z.union(
      [z.null(), z.looseObject({})],
      'milestone 不是 null 或对象',
    ),
    enteredAt: z.string('enteredAt 不是字符串'),
  },
  '应答不是对象',
)

function isSpecAnchorSnapshotAnswer(response: WireValue): true | string {
  return verdictOf(SPEC_ANCHOR_SNAPSHOT_SCHEMA, response)
}

/** project-ports 应答 schema：对象（五缝键均可选缺席，空键对象合法） */
const PROJECT_PORTS_SNAPSHOT_SCHEMA = z.looseObject({}, '应答不是对象')

function isProjectPortsSnapshotAnswer(response: WireValue): true | string {
  return verdictOf(PROJECT_PORTS_SNAPSHOT_SCHEMA, response)
}

/** expert-profile 应答 schema：对象且 miss 档（若在）取值在判别词表内 */
const EXPERT_PROFILE_QUERY_RESULT_SCHEMA = z.looseObject(
  {
    miss: z
      .enum(['not-found', 'disabled'], 'miss 档取值不在判别词表内')
      .optional(),
  },
  '应答不是对象',
)

function isExpertProfileQueryResultAnswer(response: WireValue): true | string {
  return verdictOf(EXPERT_PROFILE_QUERY_RESULT_SCHEMA, response)
}

/** expert-list 应答 schema：行数组（[] 是合法空清单） */
const EXPERT_LIST_ROWS_SCHEMA = z.array(z.looseObject({}), '应答不是行数组')

function isExpertListRowsAnswer(response: WireValue): true | string {
  return verdictOf(EXPERT_LIST_ROWS_SCHEMA, response)
}

/** 空应答档（cordis serial 三不可分辨档：undefined / 显式 null / 显式 false 同归降级） */
function isEmptySerialAnswer(response: WireValue): boolean {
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
  input: WireValue,
  diag?: DiagSink,
  isWellFormed?: QueryAnswerPredicate,
): Promise<T | undefined> {
  let response: WireValue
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

export const queryForgeTaskSettlements = makeQuery<
  TaskSettlementsQueryInput,
  TaskSettlementsAggregate
>(FORGE_TASK_SETTLEMENTS_QUERY, isTaskSettlementsAggregateAnswer)

export const queryForgeSpecList = makeQuery<
  SpecListQueryInput,
  readonly SpecListRow[]
>(FORGE_SPEC_LIST_QUERY, isSpecListRowsAnswer)

export const queryForgeSpecAnchor = makeQuery<
  SpecAnchorQueryInput,
  SpecAnchorSnapshot
>(FORGE_SPEC_ANCHOR_QUERY, isSpecAnchorSnapshotAnswer)

// ─────────────────────────── 删除守卫任务卡查询契约（spec-discard-and-delete） ───────────────────────────
//
// forgeTasks 具名服务键已在 plugin-interaction-contract 退役（域服务本体保留在
// services.tasks、零 provide），spec 删除守卫的取数径改走本 serial 查询事件——
// 形态对照 forge/task-settlements-query 先例，不恢复服务键。

export const FORGE_TASK_CARDS_QUERY = 'forge/task-cards-query' as const

export interface TaskCardsQueryInput {
  readonly projectKey: string
  readonly slug: string
}

/** task-cards 应答 schema：行数组（[] 是合法零卡答复；行元素为对象，不深挖——对齐顶层形状口径） */
const TASK_CARDS_ROWS_SCHEMA = z.array(z.looseObject({}), '应答不是行数组')

function isTaskCardsRowsAnswer(response: WireValue): true | string {
  return verdictOf(TASK_CARDS_ROWS_SCHEMA, response)
}

/** 提供方（task-loop）：类型化挂接，返回注销器 */
export const onForgeTaskCardsQuery = makeQueryOn<TaskCardsQueryInput>(
  FORGE_TASK_CARDS_QUERY,
)

/** 调用方（spec 删除守卫）：现发不缓存——undefined = 无监听方 / 抛错 / 劣形（fail-closed） */
export const queryForgeTaskCards = makeQuery<
  TaskCardsQueryInput,
  readonly TaskCard[]
>(FORGE_TASK_CARDS_QUERY, isTaskCardsRowsAnswer)

// ─────────────────────────── 九事件契约（plugin-interaction-contract-m2 §事件契约表 / design §1） ───────────────────────────
//
// 形态沿用既有三件套：emit 同步派发、on 类型化挂接透传退订器、查询走 querySerial
// （T | undefined 降级、[] 合法、DiagSink 留痕）。bail 新增最小同步发射面 PluginEventBail。
// 类型单源偏差注记：ForgeExpertProfile 在 plugins/task-loop（lib 不反向 import 插件包），
// 档案查询结果用 lib 单源 ExpertProfile 承载；ForgeDirEntry 在 @dsh-forge/lib-path
// （lib/path → lib/api 依赖，反向即环），目录条目在本文件声明线形态松散档。

/** 最小 bail 发射面（cordis ctx.bail 同形——同步派发取首个非空应答） */
export interface PluginEventBail {
  (event: string, payload: WireValue): WireValue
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
 * 目录键条目（进程内活引用，不可序列化、不可跨进程）。类型名不带 Wire 后缀——条目
 * 含 resolve 活函数（@dsh-forge/lib-path ForgeDirEntry 的松散档——依赖方向反不得再导出，
 * 结构与其 ForgeDirEntryLoose 校验档同形；条目本体仍由声明方按 lib-path 泛型档构造，
 * 经 cordis 同进程 emit 分发，只承载活引用结构）。
 */
export interface DirKeysEntryLocal {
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
  readonly entries: Record<string, DirKeysEntryLocal>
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
const PRESENCE_ANSWER_SCHEMA = z.looseObject({ present: z.literal(true) })

function isPresenceAnswer(value: WireValue): value is PluginPresenceAnswer {
  return PRESENCE_ANSWER_SCHEMA.safeParse(value).success
}

// ── ① 查询提供方挂接（工厂产物：载荷类型化、返回值线值透传）──

export const onForgeProjectPortsQuery = makeQueryOn<ProjectPortsQueryPayload>(
  FORGE_PROJECT_PORTS_QUERY,
)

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

// ── ②③ 专家声明广播（工厂产物）──

export const emitForgeExpertRootDeclared = makeEmit<ExpertRootDeclaredPayload>(
  FORGE_EXPERT_ROOT_DECLARED,
)

export const emitForgeExpertRootsRequest = makeEmit<ExpertRootsRequestPayload>(
  FORGE_EXPERT_ROOTS_REQUEST,
)

export const onForgeExpertRootDeclared =
  makeNotifyOn<ExpertRootDeclaredPayload>(FORGE_EXPERT_ROOT_DECLARED)

export const onForgeExpertRootsRequest =
  makeNotifyOn<ExpertRootsRequestPayload>(FORGE_EXPERT_ROOTS_REQUEST)

// ── ④⑤ 专家查询（serial）——on 为工厂产物；queryForgeExpertList 无 input 入参，保留手写 ──

export const onForgeExpertProfileQuery = makeQueryOn<ExpertProfileQueryInput>(
  FORGE_EXPERT_PROFILE_QUERY,
)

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

export const onForgeExpertListQuery = makeQueryOn<ExpertListQueryPayload>(
  FORGE_EXPERT_LIST_QUERY,
)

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

// ── ⑥⑦⑧ dirKeys 握手（工厂产物）──

const emitForgeDirKeysDeclared = makeEmit<DirKeysDeclaredPayload>(
  FORGE_DIR_KEYS_DECLARED,
)

export const emitForgeDirKeysRequest = makeEmit<DirKeysRequestPayload>(
  FORGE_DIR_KEYS_REQUEST,
)

const emitForgeDirKeysWithdrawn = makeEmit<DirKeysWithdrawnPayload>(
  FORGE_DIR_KEYS_WITHDRAWN,
)

export const onForgeDirKeysDeclared = makeNotifyOn<DirKeysDeclaredPayload>(
  FORGE_DIR_KEYS_DECLARED,
)

const onForgeDirKeysRequest = makeNotifyOn<DirKeysRequestPayload>(
  FORGE_DIR_KEYS_REQUEST,
)

export const onForgeDirKeysWithdrawn = makeNotifyOn<DirKeysWithdrawnPayload>(
  FORGE_DIR_KEYS_WITHDRAWN,
)

// ── ⑥⑦⑧ dirKeys 握手声明段单点帮助函数（四声明方同形复制收敛）──
//
// 声明方一侧的整套握手动作（启动声明广播、监听 request 补发、卸载广播撤回、缺席 warn）
// 由本函数单点组装；各声明方的措辞与诊断 event 名经诊断缝归插件侧。签名扁平：除诊断缝外
// 全为具名值参数；卸载收口由本函数内部处理（总线 effect 面在场即随 fiber 卸载级联登记，
// 返回的撤回器供 effect 缺席宿主并入自有卸载收口——撤回幂等一次，双路径登记只广播一次）。

/** 声明段诊断行（kind 判别动作位点——措辞与诊断 event 名归声明方诊断缝消费侧） */
export type DirKeysHandshakeDiagLine =
  | {
      readonly kind: 'declared'
      readonly level: 'info'
      readonly phase: string
    }
  | { readonly kind: 'emit-absent'; readonly level: 'warn' }
  | {
      readonly kind: 'declare-fail'
      readonly level: 'warn'
      readonly cause: WireValue
    }
  | { readonly kind: 'on-absent'; readonly level: 'warn' }
  | {
      readonly kind: 'withdraw-fail'
      readonly level: 'warn'
      readonly cause: WireValue
    }

export interface DirKeysHandshakeInput {
  /** 声明方插件名（DirKeysDeclaredPayload.declarer / DirKeysWithdrawnPayload.declarer） */
  readonly declarer: string
  /** 目录键条目（进程内活引用——条目本体由声明方按 lib-path 泛型档构造） */
  readonly entries: Record<string, DirKeysEntryLocal>
  /** 声明总线（cordis ctx 线值档）——emit/on/effect 三面由帮助函数按形提取，缺席逐项 warn 降级 */
  readonly bus: WireValue
  /** 诊断缝（唯一函数参数——本输入内其余参数全为具名值） */
  readonly diag: (line: DirKeysHandshakeDiagLine) => void
}

/** 声明总线成员面 carrier（emit/on 子面运行期 typeof 收窄，缺席 undefined fail-soft；提取 bind 保 this） */
interface DirKeysBusCarrier {
  readonly emit?: PluginEventEmit
  readonly on?: PluginEventOn
}

function busFaceOf<K extends keyof DirKeysBusCarrier>(
  bus: WireValue,
  key: K,
): DirKeysBusCarrier[K] | undefined {
  const face = (bus as DirKeysBusCarrier)[key]
  return typeof face === 'function'
    ? (face.bind(bus) as DirKeysBusCarrier[K])
    : undefined
}

/** 总线卸载收口面 carrier（cordis effect 同形——setup 返回撤回器，随 fiber 卸载级联登记） */
interface DirKeysBusEffectCarrier {
  readonly effect?: (this: WireValue, setup: () => () => void) => void
}

/**
 * dirKeys 握手声明段单点组装：启动广播 declared → 挂 request 补发监听 → 登记卸载撤回。
 * 全程 fail-soft：emit/on 面缺席或广播抛错 = warn 留痕零生效零抛，不阻载声明方。
 * @returns 撤回发射器（幂等一次——总线 effect 面在场时随 fiber 卸载级联登记，effect
 * 缺席宿主把它并入自有卸载收口）。
 */
export function declareDirKeysHandshake(
  input: DirKeysHandshakeInput,
): () => void {
  const { declarer, entries, bus, diag } = input
  const emit = busFaceOf(bus, 'emit')
  const on = busFaceOf(bus, 'on')
  const declare = (phase: string): void => {
    if (emit === undefined) {
      diag({ kind: 'emit-absent', level: 'warn' })
      return
    }
    try {
      emitForgeDirKeysDeclared(emit, { declarer, entries })
      diag({ kind: 'declared', level: 'info', phase })
    } catch (cause) {
      diag({ kind: 'declare-fail', level: 'warn', cause })
    }
  }
  declare('启动')
  if (on === undefined) {
    diag({ kind: 'on-absent', level: 'warn' })
  } else {
    onForgeDirKeysRequest(on, () => declare('request 补发'))
  }
  let withdrawn = false
  const withdraw = (): void => {
    if (emit === undefined || withdrawn) return
    withdrawn = true
    try {
      emitForgeDirKeysWithdrawn(emit, { declarer })
    } catch (cause) {
      diag({ kind: 'withdraw-fail', level: 'warn', cause })
    }
  }
  // 卸载收口单点：effect 面在场即随 fiber 卸载级联（返回值路径与之幂等并存）
  const effect = (bus as DirKeysBusEffectCarrier).effect
  if (typeof effect === 'function') {
    effect.call(bus, () => withdraw)
  }
  return withdraw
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
export function forgePresenceProbeOf(ctx: WireValue): () => boolean {
  const bail = (ctx as { bail?: PluginEventBail }).bail
  if (typeof bail !== 'function') return () => false
  const emit = bail.bind(ctx)
  return () =>
    emitForgePluginPresenceQuery(emit, { plugin: '@dsh-forge/forge' })
}

// ─────────────────────────── 事件类型化（plugin-interaction-contract-m3 §事件类型化） ───────────────────────────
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
