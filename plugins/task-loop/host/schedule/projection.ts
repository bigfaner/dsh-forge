// forge/schedule 编排状态投影（forge-schedule-command 架构设计 §1）：
// 官方 sessionProjections 服务为投影正门——本模块只产出该定义与配套读回/写入面，
// 形态逐条循 plugins/spec/host/collab/projection.ts 先例：
// 键 forgeSchedule、stateVersion 1、summary: false（不进 Session summary）。
// 折叠只接收本域会话事件 forge/schedule（契约取自 @dsh-forge/lib-api）：
//   - created：覆盖整状态（{ chainId, slugs, open: true }）——新链压掉旧链；
//   - stopped：置 open=false 并保留 slugs（终态保留编排清单供读回）；
//   - 非本域事件 Object.is 原样返回（官方折叠契约——零下游工作）；载荷不合法
//     （strict schema 防御读取）视同非本域事件，不抛。
// 投影只折叠会话事件，不查数据库——链头「尚无 retro-done」的判定输入由消费点注入
// 检查点现查回调（chainHeadOf 第二参）；客户端视图面本次不 wire（不进 GUI），只走
// host 侧 stateOf。
//
// 折叠函数保持纯函数并单独导出，供不经注册机械直接单测。
// 本包不依赖官方投影包：注册缝以最小结构接口（SessionProjectionsFace，签名镜像
// 官方 register 契约——返回 Promise-like 句柄，须 await 后才能取 stateOf）注入，
// 正式装配由 host/index.ts 接线（缝缺席 = 注册跳过 + warn，spec 明文降级语义）。
import { z } from "zod";
import { FORGE_SCHEDULE_EVENT_TYPE } from "@dsh-forge/lib-api/dto/forge";
import type { ForgeScheduleEventPayload } from "@dsh-forge/lib-api/dto/forge";
import { emitForgeDiag } from "../faces.js";
import type { ForgeDiagEmitFace } from "../faces.js";
import type { HandoffSessionFace } from "../progress/index.js";

/** 投影键（官方 ProjectionDefinition.key）。 */
export const FORGE_SCHEDULE_PROJECTION_KEY = "forgeSchedule" as const;

/** 投影状态结构版本：改字段或折叠语义必升版本（官方持久化缓存失效判据）。 */
export const FORGE_SCHEDULE_STATE_VERSION = 1;

/** 停止原因值域（载荷契约注释同源——reason 仅 action='stopped' 携带）。 */
export const FORGE_SCHEDULE_STOP_REASONS = [
  "timeout",
  "halted",
  "restart-unresumable",
  "loop-stopped-by-user",
  "schedule-stopped-by-command",
] as const;

/**
 * 投影状态：当前链 id + 编排清单（存储序 = 编排顺序）+ 编排是否未结束。
 * 空日志初始态 slugs 为空数组——与「加集合之前逐字段相同」的键缺席纪律同形。
 */
export interface ForgeScheduleState {
  readonly chainId: string | null;
  readonly slugs: readonly string[];
  readonly open: boolean;
}

/** forge/schedule 事件载荷 schema：strict——多带任何字段即拒绝（防御读取，不抛）。 */
const forgeSchedulePayloadSchema = z
  .object({
    action: z.enum(["created", "stopped"]),
    chainId: z.string().min(1),
    slugs: z.array(z.string().min(1)),
    reason: z.string().min(1).optional(),
  })
  .strict();

/** 投影状态 schema（官方持久化缓存校验用）。 */
export const forgeScheduleStateSchema = z
  .object({
    chainId: z.string().nullable(),
    slugs: z.array(z.string()),
    open: z.boolean(),
  })
  .strict();

/** 客户端视图（本次不进 GUI——视图 = 状态原样序列化，仅为注册契约形状完整）。 */
export interface ForgeScheduleView {
  readonly chainId: string | null;
  readonly slugs: readonly string[];
  readonly open: boolean;
}

/** 客户端视图 schema。 */
export const forgeScheduleViewSchema = forgeScheduleStateSchema;

/** 官方 SessionEvent 消费切片（type + data，官方 plan 模式折叠同径）。 */
export interface ForgeScheduleEventSlice {
  readonly type: string;
  readonly data: unknown;
}

/** 空日志初始状态。 */
export function initForgeScheduleState(): ForgeScheduleState {
  return { chainId: null, slugs: [], open: false };
}

/** created：覆盖整状态（新链压掉旧链）。 */
function applyCreatedEvent(data: unknown): ForgeScheduleState {
  const payload = forgeSchedulePayloadSchema.safeParse(data);
  if (!payload.success || payload.data.action !== "created") return initForgeScheduleState();
  return { chainId: payload.data.chainId, slugs: payload.data.slugs, open: true };
}

/** stopped：置 open=false 并保留 slugs；未结束态才翻转（重复 stopped 折叠幂等）。 */
function applyStoppedEvent(state: ForgeScheduleState, data: unknown): ForgeScheduleState {
  const payload = forgeSchedulePayloadSchema.safeParse(data);
  if (!payload.success || payload.data.action !== "stopped") return state;
  if (!state.open) return state;
  return { chainId: state.chainId, slugs: state.slugs, open: false };
}

/**
 * 纯折叠：上一状态 + 一条会话事件 → 下一状态。
 * 官方约定：非本域事件必须原样返回同引用（Object.is 门——零下游工作）；
 * 载荷不合法视同非本域事件（防御读取，不抛）。
 */
export function applyForgeScheduleEvent(state: ForgeScheduleState, event: ForgeScheduleEventSlice): ForgeScheduleState {
  if (event.type !== FORGE_SCHEDULE_EVENT_TYPE) return state;
  const payload = forgeSchedulePayloadSchema.safeParse(event.data);
  if (!payload.success) return state;
  return payload.data.action === "created" ? applyCreatedEvent(event.data) : applyStoppedEvent(state, event.data);
}

/**
 * 链头读回：open 为假 = 无进行中编排（head = null）；
 * head = slugs 中尚无完成标记的第一个——完成标记谓词（retro-done 检查点现查）由
 * 消费点注入，缺省 = 首个 slug；全部完成 = null（编排结束推导）。
 */
export function chainHeadOf(
  state: ForgeScheduleState,
  hasCompletionMark?: (slug: string) => boolean,
): { readonly head: string | null; readonly open: boolean } {
  if (!state.open) return { head: null, open: false };
  const head = state.slugs.find((slug) => !(hasCompletionMark?.(slug) ?? false)) ?? null;
  return { head, open: true };
}

/** 编排是否未结束读回。 */
export function chainOpenOf(state: ForgeScheduleState): boolean {
  return state.open;
}

/**
 * 投影定义工厂（官方 ProjectionDefinition 同形——init/apply 签名兼容官方
 * `(header, inheritedEventCount)` / `(state, event)` 契约）。
 * 客户端视图 = 状态原样序列化（本次不进 GUI），summary: false。
 */
export function createForgeScheduleProjectionDefinition() {
  const view = (state: ForgeScheduleState): ForgeScheduleView => ({
    chainId: state.chainId,
    slugs: state.slugs,
    open: state.open,
  });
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
  };
}

/** 官方 sessionProjections 消费切片：register(definition) → Promise-like 句柄。 */
export interface SessionProjectionsFace {
  register(definition: unknown): PromiseLike<ForgeScheduleProjectionHandle>;
}

/** 注册句柄消费切片：await 后按会话读投影状态（官方 handle.stateOf——会话锚为强制参数）。 */
export interface ForgeScheduleProjectionHandle {
  stateOf(session: unknown): ForgeScheduleState;
}

/**
 * 经官方 sessionProjections 缝注册投影定义。
 * register 返回 Promise-like 句柄——必须 await 后才能取 stateOf；本函数以
 * await 收口该时序，调用方拿到的一定是就绪句柄。
 */
export async function registerForgeScheduleProjection(
  sessionProjections: SessionProjectionsFace,
): Promise<ForgeScheduleProjectionHandle> {
  return await sessionProjections.register(createForgeScheduleProjectionDefinition());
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
  if (session === undefined || typeof session.append !== "function") return;
  if (session.header?.origin === "subagent") return;
  try {
    session.append(FORGE_SCHEDULE_EVENT_TYPE, payload);
  } catch (cause) {
    emitForgeDiag(diag, {
      level: "warn",
      event: "forge-schedule",
      message: `编排事件写入失败（fail-soft 不阻指令）：action=${payload.action} chainId=${payload.chainId} ${cause instanceof Error ? cause.message : String(cause)}`,
      sessionId: session.id,
    });
  }
}

// ─────────────────────────── 官方会话事件类型（forge/progress 先例同型） ───────────────────────────

// ① merge-extensible：键合并进官方 SessionEventMap——宿主 append 调用点即得类型。
// 仅类型面（import type 随编译擦除，运行期零 import）。
import type { SessionEventMap } from "@deepseek-ai/dsh-session/types";

declare module "@deepseek-ai/dsh-session/types" {
  interface SessionEventMap {
    /** forge 编排状态变更（本插件写入；非模型面：不在 SurfaceEventType 集内，零回合唤醒）。 */
    "forge/schedule": ForgeScheduleEventPayload;
  }
}

/** 表键身份锚（编译期断言：合并失败 = never 显形即编译错） */
export type ForgeScheduleEventKeyAssertion = Extract<keyof SessionEventMap, typeof FORGE_SCHEDULE_EVENT_TYPE>;

// ② 读侧词汇登记单点：FORGE_SCHEDULE_EVENT_TYPE 已由 progress/index.ts 的
// FORGE_KNOWN_SESSION_EVENT_TYPES 收敛登记（registerProgressEventVocabulary 幂等
// Set.add，host/index.ts 激活期调用点不变）——本侧只持编译期断言，不另设注册函数。
export type ForgeScheduleVocabularyAssertion = typeof FORGE_SCHEDULE_EVENT_TYPE;
