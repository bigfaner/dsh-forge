// 协作状态投影（spec-review-and-design「复用核销·会话投影」）：
// 官方 @deepseek-ai/dsh-session-projection 的 sessionProjections 服务为投影正门，
// 官方 plan 模式 planProjectionDefinition 为形态先例——本模块只产出该定义：
// 键 forgeSpec、stateVersion 3、summary: false（不进 Session summary）。
// 折叠接收两类会话事件（spec-stage-handoff §四）：
//   - forge/spec（本插件写入）：载荷为完整变更后协作状态 { active, slug, stage }，
//     stage 为落盘时点快照（可缺省——旧日志写入方不写该键，折叠落 null），只覆盖
//     active、slug、stage，交接标记集合不变；
//   - forge/spec-handoff（task-loop 写入，契约取自 @dsh-forge/lib-api）：载荷 { slug }，
//     把 slug 并入交接标记集合并把 active 置为 false。
// 投影状态与客户端视图分开：状态含交接标记集合（host 侧读），客户端视图只有
// { active, slug, stage }——集合不下发。
//
// 折叠函数保持纯函数并单独导出，供不经注册机械直接单测。
// 本包不依赖 @deepseek-ai/dsh-session-projection：注册缝以最小结构接口
// （SessionProjectionsFace，签名镜像官方 register 契约——返回 Promise-like 句柄，
// 须 await 后才能取 stateOf）注入，正式装配由 host/index.ts 接线。
import { z } from 'zod'
import { SPEC_HANDOFF_EVENT_TYPE } from '@dsh-forge/lib-api/dto/forge'
import type { SpecHandoffEventPayload } from '@dsh-forge/lib-api/dto/forge'
import { KNOWN_SESSION_EVENT_TYPES } from '@deepseek-ai/dsh-session'
import type { SpecStatus } from '../domain/status-machines.js'

/** 投影键（官方 ProjectionDefinition.key）。 */
export const FORGE_SPEC_PROJECTION_KEY = 'forgeSpec' as const

/** 会话日志事件类型（协作状态变更）。 */
export const FORGE_SPEC_EVENT_TYPE = 'forge/spec' as const

/** 投影状态结构版本：改字段或折叠语义必升版本（官方持久化缓存失效判据）。 */
export const FORGE_SPEC_STATE_VERSION = 3

/**
 * 投影状态：锚落到哪个 spec + 本会话的交接标记（已交接给任务循环的 slug）。
 * stage 是最近一次 forge/spec 事件的落盘时点快照，只作重算触发器——视图仍按
 * slug 现查 spec 表（缺键 = 旧 checkpoint / 交接折叠态）。
 * handoffs 在集合为空时省略（键缺席）：日志里没有交接事件的会话，折叠结果
 * 与加集合之前逐字段相同。
 */
export interface ForgeSpecState {
  readonly active: boolean
  readonly slug: string | null
  readonly stage?: string | null
  readonly handoffs?: readonly string[]
}

/** forge/spec 事件载荷：完整变更后协作状态（stage 可缺省——旧写入方形状）。 */
interface ForgeSpecEventPayload {
  readonly active: boolean
  readonly slug: string | null
  readonly stage?: string | null
}

/** 无锚约束（单向）：slug 为 null 则 stage 必须为 null（缺省/undefined 同为无值）。 */
const noStageWithoutAnchor = (data: {
  slug: string | null
  stage?: string | null
}): boolean => data.slug !== null || data.stage == null

/** forge/spec 事件载荷 schema：strict——多带任何未知字段即拒绝；缺 stage 视同 null。 */
const forgeSpecPayloadSchema = z
  .object({
    active: z.boolean(),
    slug: z.string().nullable(),
    stage: z.string().nullish(),
  })
  .strict()
  .refine(noStageWithoutAnchor, {
    error: 'slug 为 null 时 stage 必须为 null',
  })

/** 交接事件载荷：schema 与 lib-api 的 SpecHandoffEventPayload 同形。 */
const specHandoffPayloadSchema = z
  .object({
    slug: z.string().min(1),
  })
  .strict()

/** 投影状态 schema（官方持久化缓存校验用）：载荷字段 + 可选交接标记集合。 */
const forgeSpecStateSchema = z
  .object({
    active: z.boolean(),
    slug: z.string().nullable(),
    stage: z.string().nullish(),
    handoffs: z.array(z.string()).optional(),
  })
  .strict()
  .refine(noStageWithoutAnchor, {
    error: 'slug 为 null 时 stage 必须为 null',
  })

/** 客户端视图：协作状态 + 当前锚的中文阶段名。交接标记集合不在此面。 */
export interface ForgeSpecView {
  readonly active: boolean
  readonly slug: string | null
  readonly stage: string | null
}

/** 客户端视图 schema。 */
const forgeSpecViewSchema = z
  .object({
    active: z.boolean(),
    slug: z.string().nullable(),
    stage: z.string().nullable(),
  })
  .strict()

/** 官方 SessionEvent 消费切片（type + data，官方 plan 模式折叠同径）。 */
export interface ForgeSpecEventSlice {
  readonly type: string
  readonly data: SessionEvent['data'] | undefined
}

/**
 * 阶段查询缝：按 slug 同步现查 spec 表取中文阶段名（spec-stage-handoff §四——
 * 投影折叠与视图均为同步纯函数、无读缝，阶段只能在视图闭包里经本缝现查）。
 * 无锚 / 查不到 / 缝缺席 = null。
 */
export type SpecStageLookup = (slug: string) => string | null

/** Spec 七态的中文阶段名（prompt-sections §六阶段标题同源——状态钮与视图共用）。 */
export const SPEC_STAGE_LABELS: Readonly<Record<SpecStatus, string>> = {
  draft: '草稿',
  awaiting_approval: '待评审',
  approved: '已批准',
  in_progress: '实现中',
  awaiting_acceptance: '待验收',
  completed: '已完成',
  discarded: '已废弃',
}

/** 交接标记集合读值（键缺席视同空集合）。 */
export function handoffsOf(state: ForgeSpecState): readonly string[] {
  return state.handoffs ?? []
}

/** forge/spec 事件：覆盖 active、slug、stage，交接标记集合原样带过去。 */
function applyCollabEvent(
  state: ForgeSpecState,
  data: SessionEvent['data'] | undefined,
): ForgeSpecState {
  const payload = forgeSpecPayloadSchema.safeParse(data)
  if (!payload.success) return state
  const { handoffs } = state
  const next = { ...payload.data, stage: payload.data.stage ?? null }
  return handoffs === undefined ? next : { ...next, handoffs }
}

/** 交接事件：slug 并入集合（去重），active 置 false，锚不变。 */
function applyHandoffEvent(
  state: ForgeSpecState,
  data: SessionEvent['data'] | undefined,
): ForgeSpecState {
  const payload = specHandoffPayloadSchema.safeParse(data)
  if (!payload.success) return state
  const handoffs = handoffsOf(state)
  const known = handoffs.includes(payload.data.slug)
  if (known && !state.active) return state
  return {
    active: false,
    slug: state.slug,
    stage: state.stage ?? null,
    handoffs: known ? handoffs : [...handoffs, payload.data.slug],
  }
}

/**
 * 纯折叠：上一状态 + 一条会话事件 → 下一状态。
 * 官方约定：非本域事件必须原样返回同引用（Object.is 门——零下游工作）；
 * 载荷不合法视同非本域事件（防御读取，不抛）。
 */
export function applyForgeSpecEvent(
  state: ForgeSpecState,
  event: ForgeSpecEventSlice,
): ForgeSpecState {
  switch (event.type) {
    case FORGE_SPEC_EVENT_TYPE:
      return applyCollabEvent(state, event.data)
    case SPEC_HANDOFF_EVENT_TYPE:
      return applyHandoffEvent(state, event.data)
    default:
      return state
  }
}

/** 空日志初始状态。 */
export function initForgeSpecState(): ForgeSpecState {
  return { active: false, slug: null, stage: null }
}

/**
 * 投影定义工厂（官方 ProjectionDefinition 同形——init/apply 签名兼容官方
 * `(header, inheritedEventCount)` / `(state, event)` 契约）。
 * wire 客户端视图 { active, slug, stage }，summary: false。
 *
 * 新鲜度：官方注册表只在折叠状态变化（Object.is）时重算并重发视图，读路径
 * （snapshot / restore / hydrate / checkpoint）各次现算。spec 阶段流转不写会话事件、
 * 投影状态不变——状态钮上的阶段名在下一次本域事件或下一次快照读之前停在旧值。
 */
export function createForgeSpecProjectionDefinition(stageOf?: SpecStageLookup) {
  const view = (state: ForgeSpecState): ForgeSpecView => ({
    active: state.active,
    slug: state.slug,
    stage: state.slug !== null ? (stageOf?.(state.slug) ?? null) : null,
  })
  return {
    key: FORGE_SPEC_PROJECTION_KEY,
    stateVersion: FORGE_SPEC_STATE_VERSION,
    stateSchema: forgeSpecStateSchema,
    init: initForgeSpecState,
    apply: applyForgeSpecEvent,
    wire: {
      viewSchema: forgeSpecViewSchema,
      view,
      summary: false,
    },
  }
}

/** 无阶段查询缝的投影定义（stage 恒 null）；正式装配经 registerForgeSpecProjection 注入查询缝。 */
export const forgeSpecProjectionDefinition =
  createForgeSpecProjectionDefinition()

export type ForgeSpecProjectionDefinition = ReturnType<
  typeof createForgeSpecProjectionDefinition
>

/** 官方 sessionProjections 消费切片：register(definition) → Promise-like 句柄。 */
export interface SessionProjectionsFace {
  register(
    definition: ForgeSpecProjectionDefinition,
  ): PromiseLike<ForgeSpecProjectionHandle>
}

/** 注册句柄消费切片：await 后按会话读投影状态（官方 handle.stateOf）。 */
export interface ForgeSpecProjectionHandle {
  stateOf(session: Session | undefined): ForgeSpecState
}

/**
 * 经官方 sessionProjections 缝注册投影定义。
 * register 返回 Promise-like 句柄——必须 await 后才能取 stateOf；本函数以
 * await 收口该时序，调用方拿到的一定是就绪句柄。
 */
export async function registerForgeSpecProjection(
  sessionProjections: SessionProjectionsFace,
  stageOf?: SpecStageLookup,
): Promise<ForgeSpecProjectionHandle> {
  return await sessionProjections.register(
    createForgeSpecProjectionDefinition(stageOf),
  )
}

// ─────────────────────────── 官方会话事件类型（task-loop forge/progress 先例同型） ───────────────────────────

// ① merge-extensible：键合并进官方 SessionEventMap——宿主 append 调用点与客户端事件窄读
// 即得类型。仅类型面（import type 随编译擦除，运行期零 import）。
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import type { SessionEventMap } from '@deepseek-ai/dsh-session/types'

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** spec 协作状态变更（本插件写入；非模型面：不在 SurfaceEventType 集内，零回合唤醒）。 */
    'forge/spec': ForgeSpecEventPayload
    /** spec → 任务循环交接（task-loop 写入，载荷契约取自 @dsh-forge/lib-api）。 */
    'forge/spec-handoff': SpecHandoffEventPayload
  }
}

/** 表键身份锚（编译期断言：合并失败 = never 显形即编译错） */
export type ForgeSpecEventKeyAssertion = Extract<
  keyof SessionEventMap,
  typeof FORGE_SPEC_EVENT_TYPE
>
export type SpecHandoffEventKeyAssertion = Extract<
  keyof SessionEventMap,
  typeof SPEC_HANDOFF_EVENT_TYPE
>

/**
 * 读侧词汇注册：持久化读路径对「构建未知且无 ignorable 标记」的事件类型拒绝解读整本
 * 日志，而 session.append 的信封无 ignorable 设置口——激活即向官方导出的词汇表登记
 * 本构建理解的两类事件。幂等（Set.add）。
 */
export function registerSpecEventVocabulary(): void {
  // 上游类型刻意 ReadonlySet，运行时实为可变 Set——插件注册即就地追加，按真实形状断言。
  for (const type of [FORGE_SPEC_EVENT_TYPE, SPEC_HANDOFF_EVENT_TYPE])
    (KNOWN_SESSION_EVENT_TYPES as Set<string>).add(type)
}
