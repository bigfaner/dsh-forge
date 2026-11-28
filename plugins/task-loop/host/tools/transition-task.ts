// transition_task tool（task-tools-transition）。定位 = 域动词薄封装：
// transitionTask（transition.ts，face='tool' 边矩阵先验 + reason 必带 + 审计落时间线），
// taskId 经 queryTask 按 slug + local_id 两显式参解析（pause-task 同径先例）。
// in_progress 任务（Goal #2）：合法目标仅 suspended/interrupted，经循环面执行——按容器 slug
// 定位活动循环（registry.bySlug），核对 record.inFlight 身份后接 driver.pause（typed 拒绝
// 映射：无活动循环 / 非在飞位 / 目标不符 / 归属越权）；禁止绕过循环直写状态。
import { queryTask } from "../domain/tasks/query.js";
import { transitionTask } from "../domain/tasks/transition.js";
import type { TaskSnapshot, TasksVerbDeps } from "../domain/tasks/types.js";
import type { LoopPauseResult, LoopToolDeps } from "../loop/driver-face.js";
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
        "Target status: pending, suspended, blocked, skipped, rejected, or interrupted. completed and in_progress are not valid targets — completion goes through submit_task, in-progress only through the dispatch loop's claim. interrupted is only legal for a task currently in_progress (executed through the loop face); for any other current status it is rejected. Required.",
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
        // 续跑预期如实呈报（task-tools-transition Goal #2——不做自动恢复）：interrupted 卡
        // 不随循环 resume 批量恢复（走既有 adopt 径）；suspended 卡由 resume 序批量恢复 pending。
        ...(v.taskStatus === "interrupted"
          ? ["- note: interrupted tasks are NOT auto-resumed when the loop resumes — they return via the adopt path"]
          : v.taskStatus === "suspended"
            ? ["- note: the loop is suspended (registry retained, no new claims); resume via dispatchTask re-entry restores suspended cards to pending"]
            : []),
      ].join("\n"),
    },
  ];
}

/** driver.pause typed 拒绝 → 自解释错误文案（错误信息写明原因与改法） */
function pauseRejectionMessage(slug: string, localId: string, result: Extract<LoopPauseResult, { ok: false }>): string {
  const at = `${slug}/${localId}`;
  switch (result.code) {
    case "no-active-loop":
      return `${TOOL}: the loop for ${slug} is no longer active — task ${at} was not transitioned (orphan in_progress tasks are reconciled to interrupted at the next loop start)`;
    case "forbidden":
      return `${TOOL}: the loop for ${slug} is running and only its owner session may pause it — takeover is possible only while the loop is suspended (owner: ${result.ownerSessionId})`;
    case "reason-required":
      return `${TOOL}: reason must be a non-empty string (it is recorded on the task timeline for audit)`;
    case "no-in-progress-task":
      return `${TOOL}: the loop has no in-flight task right now — task ${at} was not transitioned`;
    case "target-mismatch":
      return `${TOOL}: task ${at} is not the loop's current in-flight task — target mismatch, nothing was transitioned (orphan tasks are reconciled at loop start)`;
  }
}

/** tool 定义工厂（deps 注入 verbDeps + loop deps——非在飞径域转移动词薄封装，在飞径接循环面） */
export function createTransitionTaskTool(deps: {
  readonly verbDeps: TasksVerbDeps;
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string;
  readonly loop: LoopToolDeps;
}): TaskToolDefinition {
  return {
    name: TOOL,
    description:
      "Transition a task's status (located by its container slug + local_id): the single entry point for suspending, blocking, skipping, rejecting, or re-queueing a task. Requires reason (recorded on the task execution timeline for audit). to_status accepts pending / suspended / blocked / skipped / rejected / interrupted — completed is not a valid target (settle via submit_task) and in_progress is not a valid target (running tasks are only claimed by the dispatch loop). interrupted is only legal for a task currently in_progress. Tasks currently in_progress can only go to suspended/interrupted and are executed through the loop face (the in-flight worker is hard-interrupted first, then the status is written; a task without an active loop is rejected — orphans are reconciled at loop start). Invalid targets are rejected with the list of legal targets from the current status.",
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
      // 在飞径（task-tools-transition Goal #2）：in_progress 仅 suspended/interrupted 两个目标，
      // 经循环面执行——driver.pause 先发中断信号再真化状态；其余目标在此拒绝并指路。
      if (found.task.taskStatus === "in_progress") {
        if (toStatus !== "suspended" && toStatus !== "interrupted") {
          throw new Error(
            `${TOOL}: task ${slug}/${localId} is in_progress — its only legal targets are suspended and interrupted ` +
              `(both executed through the loop face); pending/blocked/skipped/rejected are rejected for in_progress tasks`,
          );
        }
        // 按容器 slug 定位活动循环（registry.bySlug 单源读面）
        const record = deps.loop.registry.bySlug(slug);
        if (record === undefined) {
          throw new Error(
            `${TOOL}: no active loop for container ${slug} — the in_progress task cannot be transitioned now. ` +
              `Orphan in_progress tasks are reconciled to interrupted when the loop is restarted via dispatch (start-up reconciliation)`,
          );
        }
        // 在飞身份核对：driver.pause 挂的是循环 record.inFlight 当前那张卡——指名任务必须在
        // 在飞位（taskId 相等），不等即拒绝，不挂另一张任务。
        if (record.inFlight === undefined || record.inFlight.taskId !== found.task.taskId) {
          throw new Error(
            `${TOOL}: task ${slug}/${localId} is not the current in-flight task of the active loop for ${slug} — ` +
              `the loop face only transitions the card at its in-flight position; suspending a different task is not allowed`,
          );
        }
        const result = await deps.loop.driver.pause({
          loopId: record.id,
          requesterSessionId: exec.sessionId ?? "",
          reason,
          toStatus,
          taskId: found.task.taskId,
          actor: "plugin-tool",
        });
        if (!result.ok) {
          throw new Error(pauseRejectionMessage(slug, localId, result));
        }
        // 真值回读（interruptedize fail-soft 跳过径下如实反映当前状态——返回文本不谎报）
        const after = await queryTask(deps.verbDeps, { projectKey, taskRef: { slug, localId } });
        return after.task;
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
