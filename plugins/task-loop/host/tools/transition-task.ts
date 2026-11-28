// transition_task tool（task-tools-transition Goal #1）。定位 = 域动词薄封装：
// transitionTask（transition.ts，face='tool' 边矩阵先验 + reason 必带 + 审计落时间线），
// taskId 经 queryTask 按 slug + local_id 两显式参解析（pause-task 同径先例）。
// in_progress 占位守卫：合法目标 suspended/interrupted 均须经循环面执行（Goal #2 接线），
// 本任务禁止绕过循环直写状态——在飞调用一律拒并指路循环面。
import { queryTask } from "../domain/tasks/query.js";
import { transitionTask } from "../domain/tasks/transition.js";
import type { TaskSnapshot, TasksVerbDeps } from "../domain/tasks/types.js";
import { requireArgsObject, requiredEnum, requiredString } from "./args.js";
import { TASK_TRANSITION_TARGET_ENUM, type TaskToolDefinition, type TaskToolExecFace, type TaskToolParametersSchema } from "./faces.js";

const TOOL = "transition_task";

const PARAMETERS: TaskToolParametersSchema = {
  type: "object",
  properties: {
    slug: { type: "string", description: "Container slug of the task (feature directory name or proposal slug). Required." },
    local_id: { type: "string", description: "Local id of the task within the container. Required." },
    to_status: {
      type: "string",
      enum: [...TASK_TRANSITION_TARGET_ENUM],
      description:
        "Target status: pending, suspended, blocked, skipped, or rejected. completed and in_progress are not valid targets — completion goes through submit_task, in-progress only through the dispatch loop's claim. Required.",
    },
    reason: { type: "string", description: "Why the transition happens (recorded on the task execution timeline for audit). Required." },
  },
  required: ["slug", "local_id", "to_status", "reason"],
  additionalProperties: false,
};

/** TaskSnapshot（转移后快照）→ 模型可见文本 */
function renderTransitionResult(args: unknown, value: unknown): readonly { readonly type: "text"; readonly text: string }[] {
  const v = value as TaskSnapshot;
  const a = args as { slug?: string; local_id?: string; reason?: string };
  const where = a.slug !== undefined && a.local_id !== undefined ? `${a.slug}/${a.local_id} ` : "";
  return [
    {
      type: "text",
      text: [
        `✓ task ${where}transitioned (${v.slug}) — now [${v.taskStatus}]`,
        ...(a.reason !== undefined ? [`- reason: ${a.reason}`] : []),
      ].join("\n"),
    },
  ];
}

/** tool 定义工厂（deps 注入 verbDeps——域转移动词薄封装） */
export function createTransitionTaskTool(deps: {
  readonly verbDeps: TasksVerbDeps;
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string;
}): TaskToolDefinition {
  return {
    name: TOOL,
    description:
      "Transition a task's status (located by its container slug + local_id): the single entry point for suspending, blocking, skipping, rejecting, or re-queueing a task. Requires reason (recorded on the task execution timeline for audit). to_status accepts pending / suspended / blocked / skipped / rejected — completed is not a valid target (settle via submit_task) and in_progress is not a valid target (running tasks are only claimed by the dispatch loop). Tasks currently in_progress can only go to suspended/interrupted via the loop face; calls on them are rejected here. Invalid targets are rejected with the list of legal targets from the current status.",
    parameters: PARAMETERS,
    output: {
      schema: {
        type: "object",
        properties: {
          taskId: { type: "string" },
          slug: { type: "string" },
          localId: { type: "string" },
          taskStatus: { type: "string", description: "Task status after the transition." },
        },
        required: ["taskId", "slug", "localId", "taskStatus"],
      },
      render: renderTransitionResult,
    },
    async execute(args: unknown, exec: TaskToolExecFace): Promise<TaskSnapshot> {
      const a = requireArgsObject(args, TOOL);
      const slug = requiredString(a, "slug", TOOL);
      const localId = requiredString(a, "local_id", TOOL);
      const toStatus = requiredEnum(a, "to_status", TASK_TRANSITION_TARGET_ENUM, TOOL);
      const reason = requiredString(a, "reason", TOOL);
      if (reason.trim() === "") {
        throw new Error(`${TOOL}: reason must be a non-empty string (it is recorded on the task timeline for audit)`);
      }
      const projectKey = deps.resolveProjectKey(exec);
      // slug + local_id 两显式参 → taskId（uuid 代理键）解析（queryTask 读动词单源查捞）
      const found = await queryTask(deps.verbDeps, { projectKey, taskRef: { slug, localId } });
      // in_progress 占位守卫（task-tools-transition Goal #1）：合法目标 suspended/interrupted
      // 均须经循环面执行（Goal #2 接线 driver.pause）——本工具不绕过循环直写在飞状态
      if (found.task.taskStatus === "in_progress") {
        throw new Error(
          `${TOOL}: task ${slug}/${localId} is in_progress — its only legal targets (suspended, interrupted) ` +
            `must go through the loop face (in-flight pause via driver.pause); interrupted is reachable only through the loop. ` +
            `Direct status writes bypassing the loop are not allowed`,
        );
      }
      return transitionTask(deps.verbDeps, {
          projectKey,
          taskId: found.task.taskId,
          toStatus,
          reason,
          actor: "plugin-tool",
          face: "tool",
        });
    },
  };
}
