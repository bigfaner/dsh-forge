// review_task_ac 工具（ac-projection-alignment-and-review §2.3 t9——主会话 AC 复核动词）：
// 仅主会话可用——worker 会话身份（dispatch-core workerSourceTasks 注册表，spawnClaimed
// 登记缝）调用即拒（add_task ERR_WORKER_ADDTASK_DENIED 同族双保险的 execute 面；注册面
// 由 FORGE_DENY_IN_WORKER 承载）。入参 slug/local_id/results/note；每条 results 项
// criterion + met（布尔）+ evidence（非空字符串）三者必填，缺一拒收。
// 判据校验（纯任务域，不读 spec）单源在域动词 reviewTaskAc（domain/tasks/service.ts）：
// criterion 归一化（trim + 全半角折叠，ac-match normalizeCriterion 同源）后等于该任务
// 定义判据之一或该任务任一历史结算项判据，否则拒收并列出可用定义判据。
// 本卡不写库：合法入参 = 受理回执（taskId + 逐条命中面）——落库、sources 覆盖闸、
// 回执预演归后续卡。定位 = 域动词薄封装（tools-thin-wrapper 机检适用）。
import { workerSourceTaskOf } from "../dispatch-core/assemble.js";
import type { ReviewTaskAcItem, ReviewTaskAcResult, TasksService } from "../domain/tasks/service.js";
import { requireArgsObject, requiredString } from "./args.js";
import type { TaskToolDefinition, TaskToolExecFace } from "./faces.js";

const TOOL = "review_task_ac";

/** 注册名单源常量（tools-registration 期望名单与 worker deny 名单同锚） */
export const REVIEW_TASK_AC_TOOL = TOOL;

/** results 项形状收窄（criterion/met/evidence 三者必填——缺失/劣形即拒） */
function reviewItemsOf(a: Record<string, unknown>): ReviewTaskAcItem[] {
  const raw = a["results"];
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(
      `${TOOL}: results — expected a non-empty array of {criterion, met, evidence} verdicts, ` +
        `got ${raw === undefined ? "absent" : Array.isArray(raw) ? "empty array" : typeof raw}; ` +
        `pass one verdict object per reviewed acceptance criterion`,
    );
  }
  return raw.map((item, i) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new Error(
        `${TOOL}: results[${i}] — expected an object with criterion, met and evidence, got ${typeof item}; ` +
          `pass each result as an object`,
      );
    }
    const it = item as Record<string, unknown>;
    const criterion = requiredString(it, "criterion", `${TOOL}: results[${i}]`);
    const met = it["met"];
    if (typeof met !== "boolean") {
      throw new Error(
        `${TOOL}: results[${i}].met — expected a boolean (required), got ${met === undefined ? "absent" : typeof met}; ` +
          `set met true only when you verified the criterion against the evidence`,
      );
    }
    const evidence = it["evidence"];
    if (typeof evidence !== "string" || evidence === "") {
      throw new Error(
        `${TOOL}: results[${i}].evidence — expected a non-empty string (required), ` +
          `got ${evidence === undefined ? "absent" : evidence === "" ? "empty string" : typeof evidence}; ` +
          `cite the proof you checked (test/command + result, or code anchor)`,
      );
    }
    return { criterion, met, evidence };
  });
}

/** tool 定义工厂（deps 注入任务域服务 + projectKey 解析缝——薄封装零域逻辑） */
export function createReviewTaskAcTool(deps: {
  readonly tasks: Pick<TasksService, "reviewTaskAc">;
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string;
}): TaskToolDefinition {
  return {
    name: TOOL,
    description:
      "Review a task's acceptance criteria as the main agent (main session only — worker sessions are rejected). " +
      "Verdicts are checked against the pure task domain: each result item's criterion (normalized) must equal one " +
      "of the task's definition criteria or one of its historical settlement items, otherwise the call is rejected " +
      "with the available definition criteria listed; met (boolean) and evidence (non-empty string — the proof you " +
      "checked) are both required per item. Accepted verdicts are returned with their alignment face; criterion " +
      "text is not rewritten by the tool.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        slug: { type: "string", description: "Container slug of the reviewed task." },
        local_id: { type: "string", description: "Local id of the reviewed task." },
        results: {
          type: "array",
          minItems: 1,
          description:
            "Review verdicts, one per criterion; each item {criterion, met, evidence} with all three required. " +
            "Criterion must be the definition criterion text verbatim, or the settled criterion text verbatim " +
            "(normalization tolerates full-width/half-width and outer whitespace drift only).",
          items: {
            type: "object",
            properties: {
              criterion: { type: "string", description: "Reviewed criterion text — a task definition criterion or a historical settlement item." },
              met: { type: "boolean", description: "Whether you verified this criterion against the original evidence and code." },
              evidence: { type: "string", description: "The proof you checked (test/command + result, or code anchor)." },
            },
            required: ["criterion", "met", "evidence"],
          },
        },
        note: { type: "string", description: "Optional free-form review notes." },
      },
      required: ["slug", "local_id", "results"],
    },
    output: {
      schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          taskId: { type: "string" },
          accepted: { type: "boolean", description: "Verdicts passed task-domain validation." },
          results: { type: "array", items: { type: "object" }, description: "Per-verdict alignment face (matched = definition | settlement)." },
        },
        required: ["taskId", "accepted", "results"],
      },
      render: (_args, value): readonly { readonly type: "text"; readonly text: string }[] => {
        const v = value as ReviewTaskAcResult;
        const lines = [
          `✓ review accepted — ${v.taskId}`,
          ...v.results.map(
            (r) => `- [${r.matched}] met=${String(r.met)} ${r.criterion} — ${r.evidence}`,
          ),
          ...(v.note !== undefined ? [`- note: ${v.note}`] : []),
        ];
        return [{ type: "text", text: lines.join("\n") }];
      },
    },
    async execute(args: unknown, exec: TaskToolExecFace): Promise<ReviewTaskAcResult> {
      // 主会话门（execute 面双保险——add_task ERR_WORKER_ADDTASK_DENIED 同族：任务裁决权
      // 归主会话；worker 会话 id 经 spawnClaimed 登记缝在册即拒，先于 projectKey 解析。
      // 会话身份取既有注入缝——withSessionIdentity 把官方 agent.session.id 填 exec.sessionId）
      const sessionId = exec.sessionId ?? "";
      if (sessionId !== "" && workerSourceTaskOf(sessionId) !== undefined) {
        throw new Error(
          `${TOOL}: main session only — this session is a registered worker session and may not review AC ` +
            `settlements; workers settle outcomes via submit_task and AC adjudication belongs to the main session`,
        );
      }
      const a = requireArgsObject(args, TOOL);
      const slug = requiredString(a, "slug", TOOL);
      const localId = requiredString(a, "local_id", TOOL);
      const results = reviewItemsOf(a);
      const note = a["note"];
      return deps.tasks.reviewTaskAc({
        projectKey: deps.resolveProjectKey(exec),
        taskRef: { slug, localId },
        results,
        ...(typeof note === "string" && note !== "" ? { note } : {}),
      });
    },
  };
}
