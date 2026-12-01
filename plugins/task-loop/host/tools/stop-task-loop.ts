// stop_task_loop tool（plugin-forge src/tools/stop-task-loop.ts 直迁——proposal
// plugin-task-loop 任务 1.11；slug 化：slug 可选 = 停本会话循环——byOwner(sessionId)，
// source_kind 全退役）。语义 = 请求停止该容器/本会话的派发循环：与 /stop-dag-tasks 双入口
// 同 registry 判活（同一驱动器 stopLoop——统一结束处理单源：在途 worker 取消、孤儿任务真化
// interrupted、收口叙述 + 结束通知、终态注销）。
// 作用域裁决：运行中仅 owner 可停（隔离纪律）；挂起态（awaiting-verdict）任意会话可停——
// 支撑其它会话接管。等待处理的登记 = 确认清除：发起会话或接管集会话指向该容器即清除登记
// （不走驱动器、零消息——结果以工具响应反馈）。越权/无活循环拒绝并自解释（归属会话 + 正确入口）。
// sessionId 缺席（TaskToolExecFace 结构化子面无身份）= 自解释拒绝。
import type { TaskToolDefinitionFace, TaskToolExecFace } from "./faces.js";
import type { LoopToolDeps } from "../loop/driver-face.js";
import { emitLoopStateEvent } from "../loop/driver.js";
import { FORGE_PROGRESS_SCENARIO } from "../progress/index.js";
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导，返回值由 output.schema（ValueSchemaSpec 方言，两态 oneOf 成功支）
// 推导；成功支顶层 additionalProperties:false，失败支经 lib-api tool-failure-spec 单源包裹。
// 入参根开放（作者方言隐式）：未知键由注册缝丢弃层过滤，执行体不消费。
import { defineTool, type InferArgs, type InferValue } from "@deepseek-ai/dsh-tools";
import { formatFailure, isForgeToolFailure } from "@dsh-forge/lib-api/tools/format";
import { withFailureVariantSpec } from "@dsh-forge/lib-api/tools/tool-failure-spec";

const TOOL = "stop_task_loop";

// ─────────────────────────── 参数面（slug 可选——缺席 = 停本会话自己的活循环） ───────────────────────────

export interface StopTaskLoopToolArgs {
  /** 目标容器 slug；缺席 = byOwner(本会话)——停自己发起的活循环 */
  readonly slug?: string;
}

/** 参数防御性收窄（slug 可选非空字符串） */
export function parseStopTaskLoopArgs(args: unknown): StopTaskLoopToolArgs {
  if (typeof args !== "object" || args === null) {
    throw new Error(`${TOOL}: arguments must be an object`);
  }
  const a = args as Record<string, unknown>;
  const slug = a.slug;
  if (slug === undefined) return {};
  if (typeof slug !== "string" || slug === "") {
    throw new Error(`${TOOL}: slug must be a non-empty container slug (omit it to stop this session's own active loop)`);
  }
  return { slug };
}

// ─────────────────────────── 结果与渲染（stopped 自解释） ───────────────────────────

export type StopTaskLoopResult =
  | { readonly kind: "stopped"; readonly slug: string; readonly hadInFlight: boolean }
  /** 确认清除（等待处理登记——发起会话或接管集会话指向该容器）：登记移除，零消息 */
  | { readonly kind: "cleared"; readonly slug: string };

/** 输出 schema（作者方言——defineTool 唯一真源；两态成功支 oneOf，顶层严格） */
const STOP_OUTPUT_SPEC = withFailureVariantSpec({
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      properties: {
        kind: { type: "string", enum: ["stopped"], required: true },
        slug: { type: "string", required: true },
        hadInFlight: { type: "boolean", required: true, description: "true = the in-flight task was cancelled and marked interrupted." },
      },
    },
    {
      type: "object",
      additionalProperties: false,
      properties: {
        kind: { type: "string", enum: ["cleared"], required: true },
        slug: { type: "string", required: true },
      },
    },
  ],
} as const);

type StopTaskLoopValue = InferValue<typeof STOP_OUTPUT_SPEC>;

/** 入参 schema（作者方言——提取常量供 InferArgs 推导执行体入参类型，值与内联字面量逐字相同） */
const STOP_TASK_LOOP_PARAMETERS = {
  slug: {
    type: "string",
    description: "Container slug (the container itself) to target that container's loop; omit to stop this session's own active loop.",
  },
} as const;

type StopTaskLoopArgs = InferArgs<typeof STOP_TASK_LOOP_PARAMETERS>;

function renderStopTaskLoopResult(_args: unknown, value: StopTaskLoopValue): { readonly type: "text"; readonly text: string }[] {
  if (isForgeToolFailure(value)) return [...formatFailure(value)];
  const v = value as unknown as StopTaskLoopResult;
  if (v.kind === "cleared") {
    return [
      {
        type: "text",
        text: [
          `awaiting-handling registration cleared for ${v.slug} — handled, no further action needed`,
          "- the finished loop's registration is removed (no message was sent); restart anytime with dispatch_task(slug)",
        ].join("\n"),
      },
    ];
  }
  return [
    {
      type: "text",
      text: [
        `dispatch loop stopped for ${v.slug}`,
        v.hadInFlight
          ? "- the in-flight task was cancelled and marked interrupted (it will be recovered by a later loop run)"
          : "- no task was in flight",
        "- the loop is terminated (final state) — restart anytime with dispatch_task(slug)",
      ].join("\n"),
    },
  ];
}

// ─────────────────────────── tool 定义（判活 + 作用域裁决 + 委托 driver.stopLoop） ───────────────────────────

/** stop_task_loop 专用 deps */
export type StopTaskLoopToolDeps = {
  readonly loop: LoopToolDeps;
};

export function createStopTaskLoopTool(deps: StopTaskLoopToolDeps): TaskToolDefinitionFace {
  /** 判活 + 作用域裁决 + 委托 driver.stopLoop（defineTool 前置校验后的执行体——原返回形状单点收口） */
  const run = async (args: unknown, exec: TaskToolExecFace): Promise<StopTaskLoopResult> => {
      const parsed = parseStopTaskLoopArgs(args);
      const sessionId = exec.sessionId;
      if (sessionId === undefined || sessionId === "") {
        // 会话身份缺席 = 自解释拒绝（owner 作用域裁决全依赖 sessionId）
        throw new Error(`${TOOL}: no session identity in tool execution context — stop_task_loop requires a sessionId (ToolRunContext) to resolve loop ownership`);
      }
      const { driver, registry } = deps.loop;
      const record = parsed.slug !== undefined ? registry.bySlug(parsed.slug) : registry.byOwner(sessionId);
      // 等待处理登记 = 确认清除（登记分两册——bySlug/byOwner 只查活循环册，此处显式查册）：
      // 发起会话或接管集会话指向该容器即移除登记；不走驱动器、零消息——结果以工具响应反馈。
      // 其它会话 = 越权拒绝（自解释：归属会话 + 接管入口）。仅 slug 指名径生效。
      if (record === undefined && parsed.slug !== undefined) {
        const awaiting = registry.awaitingBySlug(parsed.slug);
        if (awaiting !== undefined) {
          const entitled = awaiting.ownerSessionId === sessionId || awaiting.takeoverSessions.has(sessionId);
          if (!entitled) {
            throw new Error(
              [
                `stop rejected: the finished loop for ${parsed.slug} is awaiting handling (owner session ${awaiting.ownerSessionId}) — only the owner session or a takeover-set member may clear the registration`,
                "- call dispatch_task(slug) first to join the takeover set (claim only — the registration stays), then clear it with stop_task_loop",
              ].join("\n"),
            );
          }
          // loop-state（确认清除时点——stop/loop/stopped/completed；零消息，结果以工具响应反馈）
          emitLoopStateEvent({
            ...(deps.loop.events !== undefined ? { events: deps.loop.events } : {}),
            ...(deps.loop.diag !== undefined ? { diag: deps.loop.diag } : {}),
            slug: parsed.slug,
            sessionId,
            ownerSessionId: awaiting.ownerSessionId,
            takeoverSessions: [...awaiting.takeoverSessions],
            state: { verb: "stop", scenario: FORGE_PROGRESS_SCENARIO.loopStopped, status: "completed" },
          });
          registry.removeAwaitingHandling(parsed.slug);
          return { kind: "cleared", slug: parsed.slug };
        }
      }
      if (record === undefined) {
        // 无活循环：自解释拒绝（含启动入口）
        throw new Error(
          "stop rejected: there is no active dispatch loop" +
            (parsed.slug !== undefined ? ` for ${parsed.slug}` : " owned by this session") +
            " — loops end on their own when the container settles; start one with dispatch_task(slug) or /run-dag-tasks <slug>",
        );
      }
      const slug = record.source.slug;
      const stopped = await driver.stopLoop({ loopId: record.id, requesterSessionId: sessionId });
      if (!stopped.ok) {
        if (stopped.code === "forbidden") {
          // 越权拒绝（运行中非 owner）：自解释——归属会话 + 作用域规则 + 可行入口
          throw new Error(
            [
              `stop rejected: the dispatch loop for ${slug} is RUNNING and owned by session ${stopped.ownerSessionId} — only the owner session may stop a running loop`,
              "- a SUSPENDED loop (awaiting verdict) may be stopped by any session — this one is running; observe it with queryTask/taskStats instead",
              "- have the owner session stop it (stop_task_loop or /stop-dag-tasks), or wait for it to settle",
            ].join("\n"),
          );
        }
        throw new Error("stop rejected: the loop already reached a final state (concurrent stop/settle) — no action taken");
      }
      return { kind: "stopped", slug, hadInFlight: stopped.hadInFlight };
  };
  return defineTool({
    name: TOOL,
    description:
      "Stop a dispatch loop: cancels the in-flight worker (the task is marked interrupted and recovered by a later loop run), runs the unified end handling and delivers the end notice. Args: give slug to target that container's loop; omit it to stop the loop owned by THIS session. Scope: a RUNNING loop may only be stopped by its owner session; a SUSPENDED loop (awaiting verdict) may be stopped by ANY session (takeover support); a FINISHED loop awaiting handling may be confirmed-cleared (registration removed, no message) by its owner session or a takeover-set member. A stop request from a non-owner on a running loop is rejected naming the owner session; with no active loop at all the call is rejected with guidance on how to start one.",
    parameters: STOP_TASK_LOOP_PARAMETERS,
    output: { schema: STOP_OUTPUT_SPEC, render: renderStopTaskLoopResult },
    async execute(args: StopTaskLoopArgs, exec: TaskToolExecFace): Promise<StopTaskLoopValue> {
      return (await run(args, exec)) as unknown as StopTaskLoopValue;
    },
  }) as unknown as TaskToolDefinitionFace;
}
