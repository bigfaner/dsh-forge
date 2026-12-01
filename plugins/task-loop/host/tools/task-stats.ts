// taskStats tool（plugin-task-loop 1.11——packages/plugin-forge/src/tools/task-stats.ts
// 直迁 + slug 化改造：旧 source_kind/source_slug 成对 → 单参 slug（可选作用域，缺席 = 全库）。
// 定位 = 域动词薄封装：taskStats（list.ts，GUI chips 同源同口径），本文件只做入参收窄 +
// total/byStatus/unmetPending/gatedPending 读数渲染。
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导，返回值由 output.schema（ValueSchemaSpec 方言）推导；成功支
// 顶层 additionalProperties:false，失败支经 lib-api tool-failure-spec 单源包裹。
import { defineTool, type InferArgs, type InferValue } from "@deepseek-ai/dsh-tools";
import { callToolFace, formatFailure, isForgeToolFailure } from "@dsh-forge/lib-api/tools/format";
import { withFailureVariantSpec } from "@dsh-forge/lib-api/tools/tool-failure-spec";
import { taskStats, type TaskStats } from "../domain/tasks/list.js";
import type { TasksVerbDeps } from "../domain/tasks/types.js";
import { optionalString, requireArgsObject } from "./args.js";
import type { TaskToolDefinitionFace, TaskToolExecFace } from "./faces.js";

const TOOL = "task_stats";

/** 输出 schema（作者方言——defineTool 唯一真源；顶层严格，嵌套行对象开放） */
const TASK_STATS_OUTPUT_SPEC = withFailureVariantSpec({
  type: "object",
  additionalProperties: false,
  properties: {
    total: { type: "integer", required: true, description: "Total task count under the scope (whole pool when no slug given)." },
    byStatus: { type: "object", additionalProperties: true, required: true, description: "Per-status distribution across the eight task statuses (zero counts included)." },
    unmetPending: { type: "integer", required: true, description: "Pending tasks whose prerequisites are not all completed/skipped." },
    gatedPending: { type: "integer", required: true, description: "Pending tasks held by the container implementation-chain phase gate." },
  },
} as const);

type TaskStatsToolValue = InferValue<typeof TASK_STATS_OUTPUT_SPEC>;

/** 入参 schema（作者方言——提取常量供 InferArgs 推导执行体入参类型，值与内联字面量逐字相同） */
const TASK_STATS_PARAMETERS = {
  slug: {
    type: "string",
    description: "Optional container scope (feature directory name or proposal slug); omitted = whole project.",
  },
} as const;

type TaskStatsArgs = InferArgs<typeof TASK_STATS_PARAMETERS>;

/** TaskStats → 模型可见文本（✓ 首行 + total/八态/unmetPending/gatedPending 键值行——照旧） */
function renderStatsResult(_args: unknown, value: TaskStatsToolValue): readonly { readonly type: "text"; readonly text: string }[] {
  if (isForgeToolFailure(value)) return [...formatFailure(value)];
  const v = value as TaskStats;
  const byStatus = Object.entries(v.byStatus)
    .map(([status, count]) => `${status} ${count}`)
    .join(", ");
  return [
    {
      type: "text",
      text: [
        `✓ ${v.total} task(s) in scope`,
        `- total: ${v.total}`,
        `- byStatus: ${byStatus}`,
        `- unmetPending: ${v.unmetPending}`,
        `- gatedPending: ${v.gatedPending}`,
      ].join("\n"),
    },
  ];
}

/** tool 定义工厂（deps 注入 verbDeps——域读动词薄封装） */
export function createTaskStatsTool(deps: {
  readonly verbDeps: TasksVerbDeps;
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string;
}): TaskToolDefinitionFace {
  return defineTool({
    name: TOOL,
    description:
      "Read task-pool statistics: total count, distribution across the eight task statuses, and unmetPending (pending tasks whose prerequisites are not yet completed/skipped). Optionally scope to one container via slug; omitted = whole project. Same data source as the GUI status chips.",
    parameters: TASK_STATS_PARAMETERS,
    output: {
      schema: TASK_STATS_OUTPUT_SPEC,
      render(_args, value) {
        return [...renderStatsResult(_args, value)];
      },
    },
    async execute(args: TaskStatsArgs, exec: TaskToolExecFace): Promise<TaskStatsToolValue> {
      return (await callToolFace(async () => {
        const a = requireArgsObject(args, TOOL);
        const slug = optionalString(a, "slug", TOOL);
        return taskStats(deps.verbDeps, {
          projectKey: deps.resolveProjectKey(exec),
          ...(slug !== undefined ? { slug } : {}),
        });
      })) as TaskStatsToolValue;
    },
  }) as unknown as TaskToolDefinitionFace;
}
