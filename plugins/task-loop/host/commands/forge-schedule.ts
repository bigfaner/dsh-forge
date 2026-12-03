// commands · /forge-schedule 指令（forge-schedule-command 架构设计 §2；任务 3 建链主径 +
// 任务 4 stop 分支）：指令定义（描述与 input.hint 写明用法，提示含建链与 stop 示例）、
// 给定选中的 spec 顺序后写 forge/schedule created 事件（chainId = UUID，写入经
// schedule/projection.ts 的 appendForgeScheduleEvent 单点）、回执列出编排顺序、
// 经 agent.steer 向会话排一条用户消息（循 /forge-spec handler 的 forgeSpecUserMessage
// 先例——由主会话按接力指示启动链头）。handler 不启动循环（已裁决）。
// stop 分支：经投影读缝（chainOf + 会话锚）现查当前链头与是否未结束——未结束写
// stopped 事件（reason = schedule-stopped-by-command），已写过（open=false）不重复写；
// 只写事件与回执，不触达任务循环的任何停止面；无活跃编排回执说明；投影缝缺席 error
// 回执零事件。空输入走问询建链（任务 5）：候选过滤与分组排列落 schedule/questions.ts
// （已批准 ∧ 无 retro-done；执行顺序跟随排列）。
import { FORGE_SCHEDULE_EVENT_TYPE } from "@dsh-forge/lib-api/dto/forge";
import { appendForgeScheduleEvent, type ForgeScheduleState } from "../schedule/projection.js";
import { askSpecSelection, type MultiSelectAskFace, type ScheduleQuestionsDeps } from "../schedule/questions.js";
import type { HandoffSessionFace } from "../progress/index.js";
import type { ForgeCommandDefinition, ForgeCommandInvocation, ForgeCommandResult, ForgeDiagEmitFace } from "../faces.js";
import { emitForgeDiag } from "../faces.js";

/** 指令名（无前导斜杠——官方 CommandDefinition.name 口径） */
export const FORGE_SCHEDULE_COMMAND_NAME = "forge-schedule";

/** 指令描述（发现 UI 的人类可读摘要——写明用法） */
export const FORGE_SCHEDULE_DESCRIPTION =
  "把已批准的 spec 串成自动编排链，逐个做完，节点之间不停下来等人；输入 stop 停止本会话的编排";

/** 输入提示（composer hint——含建链与 stop 的示例） */
export const FORGE_SCHEDULE_INPUT_HINT =
  "直接回车从已批准的 spec 中多选建链编排；输入 stop 停止编排。示例：/forge-schedule（建链）、/forge-schedule stop（停止编排）";

/** stop 写入的停止原因（载荷 reason 值域成员——schedule/projection.ts FORGE_SCHEDULE_STOP_REASONS 同源） */
export const FORGE_SCHEDULE_STOP_REASON_BY_COMMAND = "schedule-stopped-by-command";

/** 空输入最小占位回执（问询缝未接 = 行为零变化降级——缝接线后不再出现） */
export const EMPTY_INPUT_PLACEHOLDER_TEXT = "spec 多选问询尚未启用——请带 spec 顺序执行：/forge-schedule <slug…>";

/** stop 回执：无活跃编排（含已写过 stopped 的幂等径——同一文案说明无可停止对象） */
export const STOP_NOTHING_ACTIVE_TEXT = "当前没有可停止的编排——没有活跃编排，或编排已经停止";

/** 问询后未选择任何选项的回执（forge-schedule-command/6——未编排：不建链、不写事件） */
export const NONE_SELECTED_TEXT = "未编排——未选择任何 spec，未建链、未写任何事件";

/** stop 回执：投影缝缺席（无法读编排状态——诚实降级，零事件） */
export const STOP_SEAM_MISSING_TEXT = "编排停止失败：编排状态投影读缝缺席，无法读取当前编排（未写任何事件）";

/** 建链回执：投影注册缝缺席（无法登记/读编排状态——诚实报错，零事件；诊断 warn 随行） */
export const CHAIN_CREATION_SEAM_MISSING_TEXT =
  "编排未创建：编排状态投影注册缝缺席，无法登记编排（未写任何事件）";

/** 建链回执：提问通道缺席（多选问询无法投递——报错不静默，零事件） */
export const ASK_CHANNEL_MISSING_TEXT =
  "编排未创建：提问通道缺席，spec 多选问询无法投递（未写任何事件）";

/** 建链回执：显式 slug 输入 split 后为空（空串/纯分隔符——零事件零副作用，不建空链） */
export const EMPTY_SLUGS_REJECTION_TEXT =
  "编排未创建：未从输入解析出任何 spec slug（输入为空或只含分隔符），未写任何事件";

/** 建链回执：投影状态读取异常（fail-soft 报错——无法核实无未结束编排，宁可拒不写） */
export const CHAIN_CREATION_STATE_READ_FAILED_TEXT =
  "编排未创建：编排状态读取异常，未写任何事件（可重试 /forge-schedule）";

/** 建链拒绝回执：本会话有任务循环在跑（AC——回执说明等循环结束） */
export function loopRunningRejectionText(slug: string): string {
  return `建链被拒：本会话有任务循环在跑（容器 ${slug}）——请等待当前循环结束后再建链编排`;
}

/** 建链拒绝回执：已有未结束的编排（AC——回执说明先停止当前编排） */
export function chainOpenRejectionText(chainId: string): string {
  return `建链被拒：已有未结束的编排链（${chainId}）——请先执行 /forge-schedule stop 停止当前编排`;
}

/**
 * handler 依赖（装配方注入；链读缝等由后续任务按设计 §2 补齐）
 */
export interface ForgeScheduleDeps {
  /** 诊断发射缝（事件写入失败 warn 留痕走 diag 面） */
  readonly diag?: ForgeDiagEmitFace;
  /** 问询取数缝（forgeSpecsOf / checkpoints / resolveProjectKey——缺席 = 空输入占位降级） */
  readonly specQuestions?: ScheduleQuestionsDeps;
  /** 多选问询收束面（EscalationAskFace 同构——缺席 = 空输入占位降级） */
  readonly ask?: MultiSelectAskFace;
  /**
   * 建链时捕获 owner 会话引用（forge-schedule-command §5 读缝备选——retro-done 判定钩子
   * 的 stateOf 会话锚；host/index.ts 装配闭包承接持有。缺席 = 不捕获，钩子径零判定降级）。
   */
  readonly onChainCreated?: (session: HandoffSessionFace) => void;
  /**
   * 投影句柄读缝（stop 分支消费——现查不缓存，AGENTS 1.6；句柄未就绪/缝缺席 =
   * stop 回执报错、零事件写入）。
   */
  readonly chainOf?: () => { stateOf(session: unknown): ForgeScheduleState } | undefined;
  /**
   * 链 owner 会话锚读缝（stop 分支的 stateOf 会话参数备选——调用会话缺席时兜底；
   * 缺席 = 视同无活跃编排）。
   */
  readonly sessionAnchorOf?: () => unknown;
  /**
   * 会话活循环读缝（建链拒绝门——ownerSingleActiveRejection 同源读数；
   * ownerSessionId → 活循环视图（含挂起中），无 = undefined。缺席 = 该门关闭）。
   */
  readonly activeLoopOf?: (ownerSessionId: string) => { readonly slug: string } | undefined;
}

/** agent 结构化鸭子读（官方 Agent 子面：session / steer——零上游 import，forge-spec 同纪律） */
interface ForgeScheduleAgentDuck {
  readonly session?: HandoffSessionFace;
  readonly steer?: (message: unknown) => void;
}
/**
 * 用户消息铸造（forgeSpecUserMessage 先例同形：id 铸造 + role/content/source）。
 * source.kind='forge-schedule' 携带 chainId——消费端按编排接力语境分派；文本块在后。
 */
function forgeScheduleUserMessage(chainId: string, slugs: readonly string[]): unknown {
  const text = [
    `已创建编排链 ${chainId}，节点顺序：${slugs.join(" → ")}。`,
    "当前链头是第一个节点；本容器任务循环结束并完成收口三段后，直接派发下一节点（未拆解先拆解再派发，已拆解直接 dispatch_task）。",
  ].join("\n");
  return {
    id: crypto.randomUUID(),
    role: "user",
    content: [{ type: "text", text }],
    source: { kind: "forge-schedule", chainId, form: "notice", summary: `编排链已创建：${slugs.join(" → ")}` },
  };
}

/** 建链回执（列出编排顺序——AC 口径） */
function chainCreatedReceipt(chainId: string, slugs: readonly string[]): string {
  const lines = slugs.map((slug, index) => `${index + 1}. ${slug}`);
  return [`编排链已创建（${chainId}）`, "编排顺序：", ...lines].join("\n");
}

/**
 * 输入 → slug 顺序（空白或中文逗号分隔，保持书写序）。
 * split 后为空（trim 非空的纯分隔符输入如 `，`）= null——写前校验拒绝建空链（bug B2）。
 */
function slugsOf(rawInput: string): readonly [string, ...string[]] | null {
  const slugs = rawInput
    .split(/[\s，,]+/)
    .map((slug) => slug.trim())
    .filter((slug) => slug !== "");
  if (slugs.length === 0) return null;
  const [head, ...tail] = slugs;
  const narrowed: readonly [string, ...string[]] = [head!, ...tail];
  return narrowed;
}

/** stop 回执（链已停止——列链 id 与编排清单；文案说明任务循环不受影响） */
function chainStoppedReceipt(chainId: string, slugs: readonly string[]): string {
  return [
    `编排链已停止（${chainId}，节点 ${slugs.join(" → ")}）。`,
    "只停止了编排推进——正在运行的任务循环不受影响。",
  ].join("\n");
}

/**
 * stop 分支（只写事件与回执——不触达任务循环的任何停止面）：
 *   1. 投影读缝现查（chainOf——句柄未就绪/缝缺席 = error 回执、零事件）；
 *   2. 会话锚：调用会话（agent.session）优先，缺席兜底 deps.sessionAnchorOf——双缺席
 *      视同无活跃编排回执（stateOf 是本会话语义：无锚即无本会话编排可读）；
 *   3. stateOf 抛错 = error 回执 + warn 留痕（fail-soft 不外溢）；
 *   4. 链 open 为假（已写过 stopped / 本会话无编排）→ 无活跃编排回执，不重复写；
 *   5. 未结束 → appendForgeScheduleEvent 单点写 stopped（写入用会话锚 anchor——兜底径与 chain.ts stopChain 同形态；reason =
 *      schedule-stopped-by-command）+ 回执确认。
 */
async function runStop(
  deps: ForgeScheduleDeps,
  session: HandoffSessionFace | undefined,
): Promise<ForgeCommandResult> {
  const handle = deps.chainOf?.();
  if (deps.chainOf === undefined || handle === undefined) {
    return { kind: "error", text: STOP_SEAM_MISSING_TEXT };
  }
  const anchor = session ?? deps.sessionAnchorOf?.();
  if (anchor === undefined || anchor === null) {
    // null 锚与无锚同义（无会话身份可写）——走无活跃编排回执
    return { kind: "success", text: STOP_NOTHING_ACTIVE_TEXT };
  }
  let state: ForgeScheduleState;
  try {
    state = handle.stateOf(anchor);
  } catch (cause) {
    emitForgeDiag(deps.diag, {
      level: "warn",
      event: "forge-schedule",
      message: `stop 分支投影读取异常（fail-soft 零事件）：${cause instanceof Error ? cause.message : String(cause)}`,
      ...(session !== undefined ? { sessionId: session.id } : {}),
    });
    return { kind: "error", text: "编排停止失败：编排状态读取异常，未写任何事件（可重试 /forge-schedule stop）" };
  }
  if (!state.open || state.chainId === null) {
    return { kind: "success", text: STOP_NOTHING_ACTIVE_TEXT };
  }
  appendForgeScheduleEvent(
    anchor as HandoffSessionFace,
    { action: "stopped", chainId: state.chainId, slugs: state.slugs, reason: FORGE_SCHEDULE_STOP_REASON_BY_COMMAND },
    deps.diag,
  );
  return { kind: "success", text: chainStoppedReceipt(state.chainId, state.slugs) };
}

/**
 * 建链前置拒绝门（forge-schedule-command/7——四条拒绝径的建链侧三条；零副作用：
 * 任一命中都不写事件、不 steer、不发起问询）：
 *   1. 投影注册缝缺席（chainOf 未注入/句柄未就绪）→ error 回执 + warn 诊断（承重用例 8）；
 *   2. 本会话有任务循环在跑（activeLoopOf 现查，含挂起中）→ 拒绝回执说明等循环结束；
 *   3. 投影读出未结束编排（stateOf 现查 open 态）→ 拒绝回执说明先停止当前编排。
 * stateOf 抛错 = error 回执 + warn（无法核实无未结束编排，宁可拒不写）。
 * 会话缺席 = 门放行（后续会话身份校验径兜底报错）。
 */
function chainCreationGate(
  deps: ForgeScheduleDeps,
  session: HandoffSessionFace | undefined,
): ForgeCommandResult | undefined {
  const handle = deps.chainOf?.();
  if (deps.chainOf === undefined || handle === undefined) {
    emitForgeDiag(deps.diag, {
      level: "warn",
      event: "forge-schedule",
      message: "建链被拒：投影注册缝缺席，编排不可登记（零事件）",
      ...(session !== undefined ? { sessionId: session.id } : {}),
    });
    return { kind: "error", text: CHAIN_CREATION_SEAM_MISSING_TEXT };
  }
  if (session === undefined) return undefined;
  const active = deps.activeLoopOf?.(session.id);
  if (active !== undefined && active !== null) {
    return { kind: "error", text: loopRunningRejectionText(active.slug) };
  }
  let state: ForgeScheduleState;
  try {
    state = handle.stateOf(session);
  } catch (cause) {
    emitForgeDiag(deps.diag, {
      level: "warn",
      event: "forge-schedule",
      message: `建链被拒：编排状态读取异常（fail-soft 零事件）：${cause instanceof Error ? cause.message : String(cause)}`,
      sessionId: session.id,
    });
    return { kind: "error", text: CHAIN_CREATION_STATE_READ_FAILED_TEXT };
  }
  if (state.open && state.chainId !== null) {
    return { kind: "error", text: chainOpenRejectionText(state.chainId) };
  }
  return undefined;
}

/**
 * handler（ForgeCommandDefinition.handler 形状——UI command plane 直执行，零模型消息）：
 * - 输入 trim 后恰为 stop（大小写不敏感）→ stop 分支（runStop）；
 * - 建链径（空输入问询 / 显式 slug 顺序）先过建链前置拒绝门（chainCreationGate——
 *   投影缝缺席报错 / 循环在跑拒 / 已有未结束编排拒，零副作用）；
 * - 空输入 → 提问通道缺席报错（缝未接 = 占位降级仅剩取数缝缺席径）→ 多选问询建链；
 * - 其余输入 = 选中的 spec 顺序 → 写 created 事件 + 回执顺序 + agent.steer 排消息。
 */
export function createForgeScheduleHandler(
  deps: ForgeScheduleDeps,
): (invocation: ForgeCommandInvocation) => Promise<ForgeCommandResult> {
  return async ({ agent, rawInput }: ForgeCommandInvocation): Promise<ForgeCommandResult> => {
    const input = rawInput.trim();
    // agent 结构化鸭子读（session / steer——零上游 import）
    const duck = agent as ForgeScheduleAgentDuck | undefined;
    if (input.toLowerCase() === "stop") {
      return await runStop(deps, duck?.session);
    }
    const session = duck?.session;
    // 建链前置拒绝门（forge-schedule-command/7——任一命中零副作用）
    const gate = chainCreationGate(deps, session);
    if (gate !== undefined) return gate;
    if (input === "") {
      // 提问通道缺席 = error 回执（报错不静默，零副作用——AC 口径）
      if (deps.ask === undefined) {
        return { kind: "error", text: ASK_CHANNEL_MISSING_TEXT };
      }
      // 取数缝未接 = 行为零变化占位降级（提问通道已在上方报错）
      const questions = deps.specQuestions;
      if (questions === undefined) {
        return { kind: "success", text: EMPTY_INPUT_PLACEHOLDER_TEXT };
      }
      // 会话检出根（run-dag-tasks 先例同径：header.cwd ?? session.cwd——鸭子读零上游 import）
      const cwdDuck = duck as
        | { session?: { readonly cwd?: string; readonly header?: { readonly cwd?: string } } }
        | undefined;
      const cwd = cwdDuck?.session?.header?.cwd ?? cwdDuck?.session?.cwd;
      if (cwd === undefined) {
        return { kind: "error", text: "编排未创建：无法解析会话检出根（cwd），spec 清单不可查" };
      }
      const outcome = await askSpecSelection(questions, {
        cwd,
        ask: deps.ask.ask,
        agent: duck,
      });
      if (outcome.kind === "failed") {
        return { kind: "error", text: `编排未创建：${outcome.reason}` };
      }
      if (outcome.kind === "empty") {
        return { kind: "success", text: "当前没有可编排的 spec（已批准且未收口的清单为空）" };
      }
      if (outcome.kind === "none-selected") {
        return { kind: "success", text: NONE_SELECTED_TEXT };
      }
      if (outcome.kind === "cancelled") {
        return { kind: "success", text: "已取消——未编排" };
      }
      // agent 鸭子面在问询后校验（问询本身不需要会话写面；session 已在门前置取）
      if (session === undefined || typeof session.append !== "function") {
        return { kind: "error", text: "编排未创建：指令调用缺少会话身份，无法写入编排事件" };
      }
      if (typeof duck?.steer !== "function") {
        return { kind: "error", text: "编排未创建：agent.steer 面缺席，接力消息无法排入会话" };
      }
      const chainId = crypto.randomUUID();
      // 多选收束 selected 保证至少一项（none-selected 已在上游收口）——契约 min(1) 在场
      appendForgeScheduleEvent(session, { action: "created", chainId, slugs: outcome.slugs as readonly [string, ...string[]] }, deps.diag);
      deps.onChainCreated?.(session);
      duck.steer(forgeScheduleUserMessage(chainId, outcome.slugs));
      return { kind: "success", text: chainCreatedReceipt(chainId, outcome.slugs) };
    }
    if (session === undefined || typeof session.append !== "function") {
      return { kind: "error", text: "编排未创建：指令调用缺少会话身份，无法写入编排事件" };
    }
    if (typeof duck?.steer !== "function") {
      return { kind: "error", text: "编排未创建：agent.steer 面缺席，接力消息无法排入会话" };
    }
    const slugs = slugsOf(input);
    if (slugs === null) {
      // 写前校验（bug B2——`，` 等 trim 非空、split 后为空的输入曾写出 slugs: [] 空链）：
      // 回执报错、零事件、零副作用
      return { kind: "error", text: EMPTY_SLUGS_REJECTION_TEXT };
    }
    const chainId = crypto.randomUUID();
    // 写 created 事件（appendForgeScheduleEvent 单点——子会话跳过/抛错 warn 留痕 fail-soft）
    appendForgeScheduleEvent(session, { action: "created", chainId, slugs }, deps.diag);
    // 建链时捕获会话引用（§5 读缝备选——retro-done 判定钩子的会话锚）
    deps.onChainCreated?.(session);
    // 回执即时返回 + steer 排接力消息（排队不阻断——/forge-spec 先刻同型）。
    // Root cause: steer 曾被摘下接收者裸调，类方法内 this 为 undefined 即抛（run-dag-tasks
    // commitDispatchLine 同成因先例）——调用面恒以 agent 为其绑定 this。
    duck.steer(forgeScheduleUserMessage(chainId, slugs));
    return { kind: "success", text: chainCreatedReceipt(chainId, slugs) };
  };
}

/**
 * /forge-schedule 指令定义体（ForgeCommandDefinition 形状——描述与 input.hint 写明用法，
 * 提示含建链与 stop 的示例）。注册在 host/index.ts（ctx.commands.register 生命周期缝）。
 */
export function createForgeScheduleDefinition(deps: ForgeScheduleDeps): ForgeCommandDefinition {
  return {
    name: FORGE_SCHEDULE_COMMAND_NAME,
    description: FORGE_SCHEDULE_DESCRIPTION,
    input: { hint: FORGE_SCHEDULE_INPUT_HINT },
    handler: createForgeScheduleHandler(deps),
  };
}

/** 事件类型身份锚（编译期引用——写入类型与 lib/api 契约同源） */
export type ForgeScheduleEventTypeAssertion = typeof FORGE_SCHEDULE_EVENT_TYPE;
