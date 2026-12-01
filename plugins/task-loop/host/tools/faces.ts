// task-loop host tools 结构化最小面（定位：业务——对 dsh tools 注册面与 tool 定义形状的
// 锚定；真实现（ToolRuntime / defineTool 产物）结构兼容——knowledge/host/tools/faces.ts
// 同构先例）。类型面（AGENTS §1.10 迁 defineTool 路线）：入参/返回类型由 defineTool 的
// schema 推导，本地 parameters/definition 手写类型退役——本面只留执行上下文子面与
// 注册面定义子面（官方 ToolDefinition 消费字段子集）。
import type { ToolDefinition } from "@deepseek-ai/dsh-tools";

/** transition_task to_status 封闭词表 enum 单源（schema 层校验面——completed 与 in_progress
 *  不在词表：完成只走 submit_task、进行中只经派发循环认领）。interrupted 仅对 in_progress
 *  任务合法（经循环面执行——task-tools-transition Goal #2；其余状态转 interrupted 被拒） */
export const TASK_TRANSITION_TARGET_ENUM = [
  "pending",
  "suspended",
  "blocked",
  "skipped",
  "rejected",
  "interrupted",
] as const;

/** tool 执行上下文（官方 ToolRunContext 子面——结构兼容；sessionId = 会话身份子面，
 *  官方 ToolRunContext 自带，循环工具（dispatch_task/stop_task_loop）以它做 owner 归属） */
export interface TaskToolExecFace {
  readonly agent?: unknown;
  /** 官方 ToolRunContext 子面——敲工具会话 id（循环 owner 锚；缺席 = 自解释拒绝） */
  readonly sessionId?: string;
}

/**
 * 注册面 tool 定义（官方 ToolDefinition 消费子面——name/description 直接取官方面；
 * parameters/output.schema 为编译后 JSON Schema（迁移完成前未迁工具仍为手写字面量），
 * render 文本块取官方 ContentBlock 的 text 子面）。defineTool 产物结构兼容（经投影收窄，
 * 见各 create*Tool 工厂）。
 */
export interface TaskToolDefinitionFace extends Pick<ToolDefinition, "name" | "description"> {
  /** 编译后参数 JSON Schema（官方 enforced subset；type 固定 object 根） */
  readonly parameters: {
    readonly type: "object";
    readonly properties: Readonly<
      Record<
        string,
        {
          readonly type: "string" | "integer" | "number" | "boolean" | "array" | "object";
          readonly items?: unknown;
          readonly properties?: Readonly<Record<string, unknown>>;
          readonly enum?: readonly string[];
          readonly minimum?: number;
          readonly maximum?: number;
          /** 数组节点最小项数（方言外约束——迁移完成后降执行点退役） */
          readonly minItems?: number;
          readonly description: string;
        }
      >
    >;
    readonly required?: readonly string[];
    /** 顶层严格（schema 外的键不识别——task-tools-redesign 阶段一收口） */
    readonly additionalProperties?: boolean;
  };
  readonly output: {
    /** 原始 JSON Schema（官方 enforced subset；registry 对成功值强制校验） */
    readonly schema: unknown;
    /** 已验证规范化值 → 模型可见内容（纯投影） */
    render(args: unknown, value: unknown): readonly { readonly type: "text"; readonly text: string }[];
  };
  execute(args: unknown, exec: TaskToolExecFace): Promise<unknown>;
}

/**
 * 会话身份注入（bug e7e6a3bc——a033636f 家族共性：官方 ToolRunContext 面字段映射不完整）：
 * 官方 ToolRunContext 会话身份只落在 agent.session.id，顶层无 sessionId 子面——循环工具
 * （dispatch_task/stop_task_loop）以 exec.sessionId 做 owner 归属即恒缺席。注册缝包装：
 * agent.session.id 在场且显式 sessionId 缺席时注入顶层子面；显式身份原值优先，无会话身份
 * 零注入（缺席自解释拒绝语义不回归）。定义其余字段原样透传（name/render 契约不漂移）。
 */
export function withSessionIdentity(definition: TaskToolDefinitionFace): TaskToolDefinitionFace {
  return {
    ...definition,
    execute: async (args: unknown, exec: TaskToolExecFace): Promise<unknown> => {
      const sessionId = (exec.agent as { session?: { id?: unknown } } | undefined)?.session?.id;
      const face =
        typeof sessionId === "string" && sessionId !== "" && (exec.sessionId === undefined || exec.sessionId === "")
          ? { ...exec, sessionId }
          : exec;
      return definition.execute(args, face);
    },
  };
}
