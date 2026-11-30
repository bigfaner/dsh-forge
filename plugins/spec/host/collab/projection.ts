// 协作状态投影（spec-review-and-design「复用核销·会话投影」）：
// 官方 @deepseek-ai/dsh-session-projection 的 sessionProjections 服务为投影正门，
// 官方 plan 模式 planProjectionDefinition 为形态先例——本模块只产出该定义：
// 键 forgeSpec、事件 forge/spec、载荷为完整变更后状态 { active, slug }、
// stateVersion 1、wire 客户端视图 { active, slug }、summary: false（不进 Session summary）。
//
// 折叠函数保持纯函数并单独导出，供不经注册机械直接单测。
// 本包不依赖 @deepseek-ai/dsh-session-projection：注册缝以最小结构接口
// （SessionProjectionsFace，签名镜像官方 register 契约——返回 Promise-like 句柄，
// 须 await 后才能取 stateOf）注入，正式装配由 host/index.ts 后续任务接线。
import { z } from "zod";

/** 投影键（官方 ProjectionDefinition.key）。 */
export const FORGE_SPEC_PROJECTION_KEY = "forgeSpec" as const;

/** 会话日志事件类型。 */
export const FORGE_SPEC_EVENT_TYPE = "forge/spec" as const;

/** 投影状态结构版本：改字段或折叠语义必升版本（官方持久化缓存失效判据）。 */
export const FORGE_SPEC_STATE_VERSION = 1;

/** 投影状态：锚落到哪个 spec。不含阶段字段——阶段每步按 slug 现查 spec 表。 */
export interface ForgeSpecState {
  readonly active: boolean;
  readonly slug: string | null;
}

/** strict——载荷多带任何字段（含阶段类字段）即在缓存校验与折叠处双双拒绝。 */
export const forgeSpecStateSchema = z
  .object({
    active: z.boolean(),
    slug: z.string().nullable(),
  })
  .strict();

/** 官方 SessionEvent 消费切片（type + data，官方 plan 模式折叠同径）。 */
export interface ForgeSpecEventSlice {
  readonly type: string;
  readonly data: unknown;
}

/**
 * 纯折叠：上一状态 + 一条会话事件 → 下一状态。
 * 官方约定：非本域事件必须原样返回同引用（Object.is 门——零下游工作）；
 * 载荷不合法视同非本域事件（防御读取，不抛）。
 */
export function applyForgeSpecEvent(state: ForgeSpecState, event: ForgeSpecEventSlice): ForgeSpecState {
  if (event.type !== FORGE_SPEC_EVENT_TYPE) return state;
  const payload = forgeSpecStateSchema.safeParse(event.data);
  if (!payload.success) return state;
  return payload.data;
}

/** 空日志初始状态。 */
export function initForgeSpecState(): ForgeSpecState {
  return { active: false, slug: null };
}

/**
 * 投影定义（官方 ProjectionDefinition 同形——init/apply 签名兼容官方
 * `(header, inheritedEventCount)` / `(state, event)` 契约）。wire 客户端视图
 * 形状 { active, slug }、summary: false（不进 Session summary）——视图即状态
 * 本身（同引用返回，官方 Object.is 发布抑制语义）。
 */
export const forgeSpecProjectionDefinition = {
  key: FORGE_SPEC_PROJECTION_KEY,
  stateVersion: FORGE_SPEC_STATE_VERSION,
  stateSchema: forgeSpecStateSchema,
  init: initForgeSpecState,
  apply: applyForgeSpecEvent,
  wire: {
    viewSchema: forgeSpecStateSchema,
    view: (state: ForgeSpecState): ForgeSpecState => state,
    summary: false,
  },
};

/** 官方 sessionProjections 消费切片：register(definition) → Promise-like 句柄。 */
export interface SessionProjectionsFace {
  register(definition: unknown): PromiseLike<ForgeSpecProjectionHandle>;
}

/** 注册句柄消费切片：await 后按会话读投影状态（官方 handle.stateOf）。 */
export interface ForgeSpecProjectionHandle {
  stateOf(session: unknown): ForgeSpecState;
}

/**
 * 经官方 sessionProjections 缝注册投影定义。
 * register 返回 Promise-like 句柄——必须 await 后才能取 stateOf；本函数以
 * await 收口该时序，调用方拿到的一定是就绪句柄。
 */
export async function registerForgeSpecProjection(sessionProjections: SessionProjectionsFace): Promise<ForgeSpecProjectionHandle> {
  return await sessionProjections.register(forgeSpecProjectionDefinition);
}
