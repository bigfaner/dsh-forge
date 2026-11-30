// exit_spec tool（spec-review-and-design 5.1）——退出协作状态的用户显式出口：
// 只有可选入参 user_granted（声明式豁免——用户已在消息中明确要求退出时跳过确认弹框，
// 与官方 dsh-plan-mode exit_plan_mode 同型）。「是否处于协作状态」一律经 effectiveState
// 叠加读判定（挂起意图优先，否则投影折叠态——与装配提示词段同一读法，不得自造第二份）。
// 未声明时经调用时点现查的最小 ask 供给缝（askOf——SpecAskFace 每次执行现取，AGENTS 1.6
// 检测永不缓存）发起确认；askOf 缺席 / 现查抛错 = fail-loud 拒绝（ERR_SPEC_CONFIRM_UNAVAILABLE——官方
// 「通道缺席即抛错」同型）。退出写入经 recordSpecIntent（挂起/立即写入时点单源）。
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导，返回值由 output.schema 推导；成功支顶层 additionalProperties:false。
import { defineTool, type InferValue } from "@deepseek-ai/dsh-tools";
import {
  callToolFace,
  formatFailure,
  formatOk,
  isForgeToolFailure,
} from "@dsh-forge/lib-api/tools/format";
import { optionalBoolean, requireArgsObject } from "@dsh-forge/lib-api/tools/args";
import { effectiveState } from "../collab/effective-state.js";
import { recordSpecExit, type SpecIntentDeps } from "../collab/pending.js";
import type { ForgeSpecState } from "../collab/projection.js";
import type { SpecAskFace } from "../faces.js";
import type { DiagLevel } from "@dsh-forge/lib-diag";
import { withFailureVariantSpec, type SpecToolDefinition, type SpecToolExecFace } from "./faces.js";

const TOOL = "exit_spec";

/** 确认问询 id（answers 回读键） */
const CONFIRM_QUESTION_ID = "forge-exit-spec-confirm";

/** 同意退出选项 label（selected 命中键） */
const AGREE_LABEL = "退出协作状态";

/** 失败码：会话上下文缺席（工具执行点无 agent.session——独立码，非投影未就绪同码） */
const ERR_SPEC_SESSION_ABSENT = "ERR_SPEC_SESSION_ABSENT";

/** 失败码字面量（spec 工具表；typed 注册面接线由装配任务收口——本面先以 fail-loud 文本承载） */
const ERR_NOT_ACTIVE = "ERR_SPEC_EXIT_NOT_ACTIVE";
const ERR_DECLINED = "ERR_SPEC_EXIT_DECLINED";
const ERR_CONFIRM_UNAVAILABLE = "ERR_SPEC_CONFIRM_UNAVAILABLE";

/** 输出 schema（作者方言——defineTool 唯一真源；顶层严格） */
const EXIT_SPEC_OUTPUT_SCHEMA = withFailureVariantSpec({
  type: "object",
  additionalProperties: false,
  properties: {
    ok: { type: "boolean", required: true, description: "Always true on the success branch." },
    active: { type: "boolean", required: true, description: "Collab state after the call: false once exited." },
    exited: { type: "boolean", required: true, description: "true when an exit was recorded (or already pending); false when the user cancelled." },
  },
} as const);

type ExitSpecValue = InferValue<typeof EXIT_SPEC_OUTPUT_SCHEMA>;

/** 取消判别（官方 ASK_CANCELLED 码 / AbortError 名——子串匹配，结构化最小面无类型缝） */
function isAskCancelled(cause: unknown): boolean {
  // 官方判别面（dsh-plan-mode exit_plan_mode:339 同径）：唯一取消码 = UserQuestionError
  // 的 code === "ASK_CANCELLED"（结构最小面按 code 属性判别，不绑官方类）。中止
  // （ASK_ABORTED——回合中止 / provider teardown）按官方 keep its own failure：不吞、上抛。
  const code = (cause as { code?: unknown } | undefined)?.code;
  if (typeof code === "string" && /ASK_CANCELLED/i.test(code)) return true;
  // 旧径兜底：错误文本命中取消码（历史替身形态——无 code 属性的 Error）
  const text = cause instanceof Error ? `${cause.name} ${cause.message}` : String(cause);
  return /ASK_CANCELLED/i.test(text);
}

/** 确认应答回读（answers 内本问询条目的 selected——单选收束） */
function selectedLabelsOf(answer: unknown): readonly string[] {
  const item = (answer as { answers?: readonly { id?: unknown; selected?: unknown }[] } | undefined)?.answers?.find(
    (entry) => entry?.id === CONFIRM_QUESTION_ID,
  );
  return Array.isArray(item?.selected) ? item.selected.filter((s): s is string => typeof s === "string") : [];
}

/** exit_spec 依赖切片（装配方注入——投影读缝 + 写入时点单源 + 可选提问通道） */
export interface ExitSpecDeps {
  /** 会话日志折叠态读缝（投影句柄 stateOf——与装配同一读法） */
  readonly loggedOf: (session: object) => ForgeSpecState;
  /** 挂起/立即写入时点单源（sink + agents 回合边界 + 单槽 pending） */
  readonly intent: SpecIntentDeps;
  /**
   * userQuestions.ask 现查供给缝（可选——每次 execute 调用时点现取，AGENTS 1.6 检测永不
   * 缓存；缺席 / 现查抛错 = 确认通道不可用，fail-loud 拒绝）。
   */
  readonly askOf?: () => SpecAskFace | undefined;
  /** 诊断发射缝（concludeTurn 缺席等降级路径 warn 留痕——AGENTS §7 可观测性；缺席 = 静默） */
  readonly diag?: (line: string, level?: DiagLevel) => void;
}

/** tool 定义工厂（exit_spec——仅协作状态下使用的显式退出出口） */
export function createExitSpecTool(deps: ExitSpecDeps): SpecToolDefinition {
  // 官方 ToolDefinition 的 parameters 字段类型为宽 Record（结构子面）——收窄投影回本插件的
  // SpecToolDefinition 消费面（编译产物运行期已过 assertObjectJsonSchema，见 schema 契约测试）。
  return defineTool({
    name: TOOL,
    description:
      "Leave the forge spec collaboration state. Only usable while the collaboration state is active; without user_granted the tool asks the user for confirmation before exiting.",
    parameters: {
      user_granted: {
        type: "boolean",
        description:
          "Set true only when the user explicitly asked, in their message, to leave the forge spec collaboration state. Omit to let the tool ask the user for confirmation.",
      },
    },
    output: {
      schema: EXIT_SPEC_OUTPUT_SCHEMA,
      render(_args, value) {
        if (isForgeToolFailure(value)) return [...formatFailure(value)];
        const v = value as { ok: boolean; active: boolean; exited: boolean };
        return v.exited
          ? [...formatOk("left the forge spec collaboration state", ["active: false", "exited: true"])]
          : [...formatOk("user dismissed the confirmation; collab state stays active", ["active: true", "exited: false"])];
      },
    },
    async execute(args: unknown, exec: SpecToolExecFace): Promise<ExitSpecValue> {
      return (await callToolFace(async () => {
        const a = requireArgsObject(args, TOOL);
        const userGranted = optionalBoolean(a, "user_granted", TOOL);
        const session = exec.agent?.session;
        if (session === undefined) {
          throw new Error(`${ERR_SPEC_SESSION_ABSENT}: 会话上下文缺席——${TOOL} 仅在会话内可用（exec.agent.session 缺席）`);
        }
        // 叠加读单源：挂起意图优先，否则投影折叠态（与装配提示词段同一读法）
        const state = effectiveState(deps.intent.pending.get(session) ?? null, deps.loggedOf(session));
        if (!state.active) {
          // 未协作态不弹确认：槽内已有挂起的退出 = 「不重复写」，输出 exited: true
          const pendingExit = deps.intent.pending.get(session);
          if (pendingExit !== undefined && pendingExit.active === false) {
            return { ok: true, active: false, exited: true };
          }
          throw new Error(
            `${ERR_NOT_ACTIVE}: 当前不在协作状态，无需退出。需先进入协作状态，进入方式：调用 enter_spec（可带 spec slug）。`,
          );
        }
        if (userGranted !== true) {
          let ask: SpecAskFace | undefined;
          try {
            ask = deps.askOf?.();
          } catch {
            ask = undefined; // 通道现查抛错视同缺席（fail-soft，走 ERR_SPEC_CONFIRM_UNAVAILABLE）
          }
          if (ask === undefined) {
            throw new Error(
              `${ERR_CONFIRM_UNAVAILABLE}: 确认通道不可用——请用户在消息中明确下令退出协作状态后重试（届时可声明 user_granted）。`,
            );
          }
          let answer: unknown;
          try {
            answer = await ask.ask({
              questions: [
                {
                  id: CONFIRM_QUESTION_ID,
                  header: "退出协作状态",
                  question: "确认退出协作状态？退出后回到常驻提示词。",
                  options: [
                    { label: AGREE_LABEL, description: "写入退出事件，回到常驻提示词。" },
                    { label: "继续协作", description: "保持协作状态，不写入任何事件。" },
                  ],
                },
              ],
              agent: exec.agent,
            });
          } catch (cause) {
            // 用户取消（关闭面板）= exec.concludeTurn() 结束回合交还用户，不写入事件（官方 exit_plan_mode 同型）
            if (isAskCancelled(cause)) {
              const conclude = (exec as { concludeTurn?: () => void }).concludeTurn;
              if (typeof conclude === "function") {
                conclude.call(exec);
              } else {
                // 官方 exit_plan_mode concludeTurn 面（结束回合交还用户）——缺席时
                // 不静默吞：经诊断面 warn 留痕（AGENTS §7 fail-soft 必留痕）
                deps.diag?.(
                  `[spec] exit_spec 取消判别命中但 exec.concludeTurn 缺席——回合未收束，确认面板已取消（零事件写入）`,
                  "warn",
                );
              }
              return { ok: true, active: true, exited: false };
            }
            throw new Error(`${ERR_CONFIRM_UNAVAILABLE}: 确认通道故障——${cause instanceof Error ? cause.message : String(cause)}`);
          }
          const labels = selectedLabelsOf(answer);
          const agreed = labels.includes(AGREE_LABEL);
          const feedback = (answer as { answers?: readonly { id?: unknown; custom?: unknown }[] } | undefined)
            ?.answers?.find((entry) => entry?.id === CONFIRM_QUESTION_ID)?.custom;
          if (!agreed) {
            const note = typeof feedback === "string" && feedback !== "" ? `；反馈：${feedback}` : ""
            throw new Error(`${ERR_DECLINED}: 用户未同意退出协作状态${note}。`);
          }
        }
        // 退出写入单点：active=false 载荷构造收敛在协作状态模块 recordSpecExit（5.5 结构约束）
        recordSpecExit(deps.intent, session);
        return { ok: true, active: false, exited: true };
      })) as ExitSpecValue;
    },
  }) as unknown as SpecToolDefinition;
}
