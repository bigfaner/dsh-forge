// queryTask tool（plugin-task-loop 1.11——packages/plugin-forge/src/tools/query-task.ts
// 直迁 + 容器语义 slug 化改造；2 阶段查询收口：入参只留 slug/local_id，include 四布尔
// 退役——前置、后继、时间线、会话四节恒返回（域动词 include 形状不变，工具层恒开）；
// 时间线渲染最近 50 行并附总行数提示，截断只在渲染层、域动词仍返回完整时间线）。
// 定位 = 域动词薄封装：读动词 queryTask（query.ts），本文件只做 snake_case 入参解析 +
// 快照文本投影。
import { queryTask, type QueryTaskResult } from "../domain/tasks/query.js";
import type { TasksVerbDeps } from "../domain/tasks/types.js";
import { requireArgsObject, requiredString } from "./args.js";
import type { TaskToolDefinition, TaskToolExecFace, TaskToolParametersSchema } from "./faces.js";

const TOOL = "query_task";

/** 时间线渲染截断上限（只作用于渲染层；域动词返回完整时间线——spec 查询节） */
const RECORD_RENDER_LIMIT = 50;

const QUERY_TASK_PARAMETERS: TaskToolParametersSchema = {
  type: "object",
  properties: {
    slug: { type: "string", description: "Container slug of the task (feature directory name or proposal slug)." },
    local_id: { type: "string", description: "Local id of the task." },
  },
  required: ["slug", "local_id"],
};

/** record 时间线行（verb/from→to/note/payload/digest——照旧语义投影） */
function recordLine(note: string | undefined, verb: string, from: string | undefined, to: string | undefined, actor: string, sessionId: string | undefined, digest: string | undefined): string {
  const transition = from !== undefined || to !== undefined ? ` ${from ?? ""}→${to ?? ""}` : "";
  const detail = note !== undefined ? ` — ${note}` : digest !== undefined ? ` — digest ${digest}` : "";
  return `  - ${verb}${transition} (${actor}${sessionId !== undefined ? `, session ${sessionId}` : ""})${detail}`;
}

/** QueryTaskResult → 模型可见文本（✓ 首行 + 快照键值行 + 四节恒投影）；
 *  时间线截断只在渲染层：超上限时渲染最近 50 行并附总行数提示 */
function renderQueryResult(_args: unknown, value: unknown): readonly { readonly type: "text"; readonly text: string }[] {
  const v = value as QueryTaskResult;
  const t = v.task;
  const entries = [
    `- type: ${t.taskType}${t.priority !== undefined ? `, priority ${t.priority}` : ""}, complexity ${t.complexity}`,
    `- container: ${v.container.slug}`,
    ...(t.brief !== undefined ? [`- brief: ${t.brief}`] : []),
    ...(t.acceptanceCriteria !== undefined && t.acceptanceCriteria.length > 0
      ? [
          `- acceptanceCriteria (${t.acceptanceCriteria.length}):`,
          ...t.acceptanceCriteria.map((ac, i) => `  - [AC-${i + 1}] ${ac}`),
        ]
      : ["- acceptanceCriteria: 0 items"]),
  ];
  if (v.latestSettlement !== undefined) {
    entries.push(`- latestSettlement: seq ${v.latestSettlement.seq} result=${v.latestSettlement.result} at ${v.latestSettlement.createdAt}`);
    entries.push(
      ...v.latestSettlement.acResults.map(
        (ac, i) => `  - [AC-${i + 1}] ${ac.met ? "PASS" : "FAIL"} ${ac.criterion}${ac.evidence !== undefined ? ` — ${ac.evidence}` : ""}`,
      ),
    );
  }
  if (v.prerequisites !== undefined) {
    entries.push(
      v.prerequisites.length === 0
        ? "prerequisites: (none)"
        : `prerequisites: ${v.prerequisites.map((p) => `${p.slug}/${p.localId} [${p.taskStatus}] (${p.origin})`).join(", ")}`,
    );
  }
  if (v.waitingOnMe !== undefined) {
    entries.push(
      v.waitingOnMe.length === 0
        ? "waiting on me: (none)"
        : `waiting on me: ${v.waitingOnMe.map((p) => `${p.slug}/${p.localId} [${p.taskStatus}]`).join(", ")}`,
    );
  }
  if (v.records !== undefined) {
    const truncated = v.records.length > RECORD_RENDER_LIMIT;
    entries.push(
      truncated
        ? `records (last ${RECORD_RENDER_LIMIT} of ${v.records.length} total):`
        : `records (${v.records.length}):`,
    );
    entries.push(
      ...(truncated ? v.records.slice(-RECORD_RENDER_LIMIT) : v.records).map((r) =>
        recordLine(r.note, r.verb, r.fromStatus, r.toStatus, r.actor, r.sessionId, r.digest),
      ),
    );
  }
  if (v.sessions !== undefined) {
    entries.push(
      v.sessions.length === 0
        ? "sessions: (none)"
        : `sessions: ${v.sessions.map((s) => `${s.sessionId} (${s.source})`).join(", ")}`,
    );
  }
  return [{ type: "text", text: [`✓ ${t.slug}/${t.localId} [${t.taskStatus}] ${t.title}`, ...entries].join("\n") }];
}

/** tool 定义工厂（deps 注入 verbDeps——域读动词薄封装） */
export function createQueryTaskTool(deps: {
  readonly verbDeps: TasksVerbDeps;
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string;
}): TaskToolDefinition {
  return {
    name: TOOL,
    description:
      "Query one task by its container slug and local id. Always returns the current snapshot plus four fixed sections: prerequisites (each with its edge origin), successor tasks waiting on this one, the execution timeline (recent slice with a total count hint when truncated), and attached sessions (dispatch vs execution). Use it to check readiness or diagnose blockers before submitting or spawning fix tasks.",
    parameters: QUERY_TASK_PARAMETERS,
    output: {
      schema: {
        type: "object",
        properties: {
          task: { type: "object", description: "Current task snapshot." },
          container: { type: "object", description: "Owning container (slug)." },
          prerequisites: { type: "array", items: { type: "object" }, description: "Prerequisite task summaries, each with its edge origin (always present)." },
          waitingOnMe: { type: "array", items: { type: "object" }, description: "Successor task summaries waiting on this one (always present)." },
          records: { type: "array", items: { type: "object" }, description: "Full execution timeline entries; rendering truncates to the most recent slice (always present)." },
          sessions: { type: "array", items: { type: "object" }, description: "Attached sessions, link/record typed (always present)." },
        },
        required: ["task", "container", "prerequisites", "waitingOnMe", "records", "sessions"],
      },
      render: renderQueryResult,
    },
    async execute(args: unknown, exec: TaskToolExecFace): Promise<QueryTaskResult> {
      const a = requireArgsObject(args, TOOL);
      const slug = requiredString(a, "slug", TOOL);
      const localId = requiredString(a, "local_id", TOOL);
      return queryTask(deps.verbDeps, {
        projectKey: deps.resolveProjectKey(exec),
        taskRef: { slug, localId },
        include: { prerequisites: true, waitingOnMe: true, records: true, sessions: true },
      });
    },
  };
}
