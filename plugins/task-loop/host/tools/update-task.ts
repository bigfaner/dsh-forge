// update_task tool（task-tools-card-query Goal #3——入参面收口 15 → 12：estimated_time /
// coverage_threshold / depends_on_append 退役；depends_on 改为 {add, remove} 增量调整；
// facets 可改、取值校验同建卡；返回前置节带边来源 origin）。定位 = 域动词薄封装：updateTask
// （update.ts，dependsOn 整体置换 + 存活边保留原 origin），本文件做 snake_case 入参收窄 +
// depends_on 增量语义（读当前前置边 → 算增删后终集 → 传整体置换）+ 更新后快照文本投影。
import { TASK_FACET_ENUM } from "../../shared/contract-constants.js";
import { updateTask, type UpdateTaskInput } from "../domain/tasks/update.js";
import { queryTask, type QueryTaskResult } from "../domain/tasks/query.js";
import type { TaskSnapshot, TasksVerbDeps } from "../domain/tasks/types.js";
import { expertFieldError, EXPERT_KEY_PATTERN } from "./add-tasks.js";
import { parseContextEntries } from "./add-tasks.js";
import type { ExpertsServiceFace } from "../faces.js";
import { optionalEnum, optionalString, optionalStringArray, requireArgsObject, requiredString } from "./args.js";
import { type TaskToolDefinition, type TaskToolExecFace, type TaskToolParametersSchema } from "./faces.js";

const TOOL = "update_task";

const PRIORITIES = ["P0", "P1", "P2"] as const;
const COMPLEXITIES = ["low", "medium", "high"] as const;

const UPDATE_TASK_PARAMETERS: TaskToolParametersSchema = {
  type: "object",
  properties: {
    slug: { type: "string", description: "Container slug of the task being updated (feature directory name or proposal slug)." },
    local_id: { type: "string", description: "Local id of the task being updated." },
    title: { type: "string", description: "New short title." },
    expert: { type: "string", description: "New assigned expert key (form ^[a-z][a-z0-9-]*$). With the experts service present the key must exist and be enabled — violations list the currently available keys; with the service absent only the key form is checked. Same validation rules as at card creation." },
    priority: { type: "string", enum: ["P0", "P1", "P2"], description: "New priority — claim order weight." },
    complexity: { type: "string", enum: ["low", "medium", "high"], description: "New complexity — persona detail level for the worker brief." },
    brief: { type: "string", description: "New content payload (hard rules, reference list, free text)." },
    acceptance_criteria: { type: "array", items: { type: "string" }, description: "Replacement acceptance criteria checklist (overwritten as a whole)." },
    scope: {
      type: "object",
      description: "Files this task will create/modify/delete, each a path relative to the project root (forward slashes); overwritten as a whole; keys optional.",
      properties: {
        created: { type: "array", items: { type: "string" }, description: "Paths the task will create, relative to the project root." },
        modified: { type: "array", items: { type: "string" }, description: "Paths the task will modify, relative to the project root." },
        removed: { type: "array", items: { type: "string" }, description: "Paths the task will delete, relative to the project root." },
      },
    },
    facets: { type: "array", minItems: 1, items: { type: "string", enum: TASK_FACET_ENUM }, description: "Replacement runtime-assembly facets declaration (overwritten as a whole); same closed vocabulary and non-empty rules as at card creation; multiple facets take the strictest interpretation." },
    context: { type: "array", items: { type: "string" }, description: "Replacement KEY=VALUE entries (overwritten as a whole; duplicate keys rejected)." },
    depends_on: {
      type: "object",
      description: "Incremental prerequisite adjustment (works on every prerequisite edge regardless of origin, fix-chain waiting edges included). At least one key non-empty; the same id in both keys is rejected; cycles after the change reject the call with edges untouched.",
      properties: {
        add: { type: "array", items: { type: "string" }, description: "Prerequisite local ids to append (same container); naming an already-prerequisite id is an idempotent no-op." },
        remove: { type: "array", items: { type: "string" }, description: "Prerequisite local ids to drop; naming a task that is not currently a prerequisite is rejected (the error names it)." },
      },
    },
  },
  required: ["slug", "local_id"],
};

/** tool 返回 = 更新后快照 + 前置节（每条边带 origin——manual / fix-chain） */
export interface UpdateTaskToolResult extends Omit<TaskSnapshot, "scope" | "context"> {
  readonly scope?: TaskSnapshot["scope"];
  readonly context?: TaskSnapshot["context"];
  readonly prerequisites: NonNullable<QueryTaskResult["prerequisites"]>;
}

/** 更新后快照 → 模型可见文本（✓ 首行 + 更新字段可见键值行 + 前置节带 origin） */
function renderUpdateResult(_args: unknown, value: unknown): readonly { readonly type: "text"; readonly text: string }[] {
  const v = value as UpdateTaskToolResult;
  const entries = [
    `- taskId: ${v.taskId}`,
    `- type: ${v.taskType}${v.priority !== undefined ? `, priority ${v.priority}` : ""}, complexity ${v.complexity}`,
    ...(v.facets !== undefined ? [`- facets: ${v.facets.join(", ")}`] : []),
    ...(v.brief !== undefined ? [`- brief: ${v.brief}`] : []),
    ...(v.acceptanceCriteria !== undefined ? [`- acceptanceCriteria: ${v.acceptanceCriteria.length} items`] : []),
    ...(v.context !== undefined ? [`- context: ${Object.keys(v.context).length} entries`] : []),
    `- prerequisites: ${v.prerequisites.length === 0 ? "(none)" : v.prerequisites.map((p) => `${p!.slug}/${p!.localId} [${p!.taskStatus}] (${p!.origin})`).join(", ")}`,
    `- updatedAt: ${v.updatedAt}`,
  ];
  return [{ type: "text", text: [`✓ Task ${v.slug}/${v.localId} updated — [${v.taskStatus}] ${v.title}`, ...entries].join("\n") }];
}

/** depends_on 增量参数解析（工具层单点——形制校验 + 与当前前置边求差得整体置换终集） */
function parseDependsOnAdjustment(raw: unknown, tool: string, currentPrerequisiteIds: ReadonlySet<string>): {
  readonly final: readonly string[];
  readonly messages: readonly string[];
} {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error(
      `${tool}: depends_on adjusts prerequisites incrementally — give { add: [ids], remove: [ids] } ` +
        `(same name as add_tasks depends_on but different shape: add_tasks declares the set wholesale)`,
    );
  }
  const d = raw as Record<string, unknown>;
  const unknownKeys = Object.keys(d).filter((k) => k !== "add" && k !== "remove");
  if (unknownKeys.length > 0) {
    throw new Error(`${tool}: depends_on accepts only add / remove keys, got ${unknownKeys.join(", ")}`);
  }
  const readList = (key: "add" | "remove"): readonly string[] | undefined => {
    const v = d[key];
    if (v === undefined) return undefined;
    if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) {
      throw new Error(`${tool}: depends_on.${key} must be a list of prerequisite local ids`);
    }
    return v as string[];
  };
  const add = readList("add");
  const remove = readList("remove");
  const addGiven = add !== undefined && add.length > 0;
  const removeGiven = remove !== undefined && remove.length > 0;
  if (!addGiven && !removeGiven) {
    throw new Error(
      `${tool}: depends_on needs at least one non-empty key — give add (prerequisites to append), ` +
        `remove (prerequisites to drop), or both (add and remove together rework the whole manual set)`,
    );
  }
  const overlap = (add ?? []).filter((id) => (remove ?? []).includes(id));
  if (overlap.length > 0) {
    throw new Error(
      `${tool}: ${overlap.join(", ")} appear(s) in both depends_on.add and depends_on.remove — ` +
        `one id, one intent; keep it in add to keep the edge, in remove to drop it`,
    );
  }
  const stale = (remove ?? []).filter((id) => !currentPrerequisiteIds.has(id));
  if (stale.length > 0) {
    throw new Error(
      `${tool}: depends_on.remove names ${stale.join(", ")} which (is/are) not currently a prerequisite of this task — ` +
        `read the prerequisites section first; only existing prerequisite edges can be removed`,
    );
  }
  const final = [...currentPrerequisiteIds].filter((id) => !(remove ?? []).includes(id));
  for (const id of add ?? []) {
    if (!final.includes(id)) final.push(id); // 已是前置 → 幂等不重复
  }
  return { final, messages: [] };
}

/** tool 定义工厂（deps 注入 verbDeps——域写动词薄封装 + 前置边读经 queryTask；
 *  expertsOf = 专家服务现查缝——expert 校验同建卡口径，缺席只校验键格式） */
export function createUpdateTaskTool(deps: {
  readonly verbDeps: TasksVerbDeps;
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string;
  readonly expertsOf?: () => ExpertsServiceFace | undefined;
}): TaskToolDefinition {
  return {
    name: TOOL,
    description:
      "Update an existing task (located by its container slug + local_id): partial semantics — given fields are rewritten, absent fields stay untouched. Rewritable: title, expert (the assigned expert key — same validation as at card creation), priority, complexity, brief, acceptance_criteria (replaced wholesale), scope (replaced wholesale, keys created/modified/removed), facets (replaced wholesale — same closed vocabulary and non-empty rules as at card creation), context (KEY=VALUE entries, replaced wholesale, keys unique). depends_on adjusts prerequisites incrementally and works on every prerequisite edge regardless of origin (fix-chain waiting edges included): add appends prerequisites (naming an already-prerequisite id is an idempotent no-op), remove drops them (naming a task that is not currently a prerequisite is rejected and the error names it). Rules: at least one key non-empty; the same id in both keys is rejected; prerequisites must live in the same container (dangling references are rejected and the error names them); a cycle after the change rejects the call and leaves all edges untouched (the error lists the cycle path); when a blocked task's remaining prerequisites are all satisfied after a removal it automatically returns to pending. Removing a fix-chain waiting edge only changes scheduling — the fix relation itself stays and the task still settles as a fix task; correcting a wrong fix relation is not possible here: reject the old fix task and rebuild it with the correct fix_of via add_tasks. add_tasks declares the same-named depends_on wholesale as a set of prerequisite ids while update_task adjusts it with add/remove — same name, different shape. A status gate applies: only pending, blocked and suspended tasks accept updates — read the updated snapshot back.",
    parameters: UPDATE_TASK_PARAMETERS,
    output: {
      schema: {
        type: "object",
        properties: {
          taskId: { type: "string" },
          slug: { type: "string" },
          localId: { type: "string" },
          title: { type: "string" },
          taskType: { type: "string" },
          taskStatus: { type: "string" },
          updatedAt: { type: "string", description: "Last write timestamp (bumped by this update)." },
          prerequisites: {
            type: "array",
            items: { type: "object" },
            description: "Prerequisite summaries after the update — each edge carries its origin (manual / fix-chain).",
          },
        },
        required: ["taskId", "slug", "localId", "title", "taskType", "taskStatus", "updatedAt", "prerequisites"],
      },
      render: renderUpdateResult,
    },
    async execute(args: unknown, exec: TaskToolExecFace): Promise<UpdateTaskToolResult> {
      const a = requireArgsObject(args, TOOL) as Record<string, unknown>;
      const slug = requiredString(a, "slug", TOOL);
      const localId = requiredString(a, "local_id", TOOL);
      const projectKey = deps.resolveProjectKey(exec);
      const taskRef = { slug, localId };
      const input: UpdateTaskInput = {
        projectKey,
        taskRef,
        ...(optionalString(a, "title", TOOL) !== undefined ? { title: optionalString(a, "title", TOOL) } : {}),
        ...(optionalEnum(a, "priority", PRIORITIES, TOOL) !== undefined ? { priority: optionalEnum(a, "priority", PRIORITIES, TOOL) } : {}),
        ...(optionalEnum(a, "complexity", COMPLEXITIES, TOOL) !== undefined ? { complexity: optionalEnum(a, "complexity", COMPLEXITIES, TOOL) } : {}),
        ...(optionalString(a, "brief", TOOL) !== undefined ? { brief: optionalString(a, "brief", TOOL) } : {}),
        ...(optionalStringArray(a, "acceptance_criteria", TOOL) !== undefined ? { acceptanceCriteria: optionalStringArray(a, "acceptance_criteria", TOOL) } : {}),
        ...(a.scope !== undefined ? { scope: a.scope as UpdateTaskInput["scope"] } : {}),
        ...(a.context !== undefined ? { context: parseContextEntries(a.context, TOOL) } : {}),
      };
      // expert 校验同建卡（工具层单点——键形制必查；专家服务在场时键须存在且启用，
      // 违例错误文本列出当前可用专家键；服务缺席只校验键格式——AGENTS 1.6 现查）
      let expert: string | undefined;
      if (a.expert !== undefined) {
        if (typeof a.expert !== "string" || !EXPERT_KEY_PATTERN.test(a.expert)) {
          throw new Error(`${TOOL}: expert must be an expert key matching ^[a-z][a-z0-9-]*$ (available keys via list_experts)`);
        }
        const err = expertFieldError(a.expert, deps.expertsOf?.());
        if (err !== undefined) {
          throw new Error(`${TOOL}: ${err.message} (fix: ${err.fixHint})`);
        }
        expert = a.expert;
      }
      // facets 取值校验同建卡（工具层单点——非空 + 封闭词表）
      let facets: readonly string[] | undefined;
      if (a.facets !== undefined) {
        if (!Array.isArray(a.facets) || a.facets.length === 0 || a.facets.some((x) => typeof x !== "string")) {
          throw new Error(`${TOOL}: facets must be a non-empty list of values from the facets vocabulary (same rules as at card creation)`);
        }
        const unknown = (a.facets as string[]).filter((f) => !TASK_FACET_ENUM.includes(f));
        if (unknown.length > 0) {
          throw new Error(`${TOOL}: facets outside the vocabulary: ${unknown.join(", ")} — the facets vocabulary is a closed enum (see the add_tasks facets note)`);
        }
        facets = a.facets as string[];
      }
      // depends_on 增量语义：读当前前置边 → 校验 → 求增删后终集 → 域动词整体置换
      let dependsOn: readonly string[] | undefined;
      if (a.depends_on !== undefined) {
        const before = await queryTask(deps.verbDeps, {
          projectKey,
          taskRef,
          include: { prerequisites: true },
        });
        const currentIds = new Set((before.prerequisites ?? []).map((p) => p.localId));
        dependsOn = parseDependsOnAdjustment(a.depends_on, TOOL, currentIds).final;
      }
      const snapshot = await updateTask(deps.verbDeps, {
        ...input,
        ...(expert !== undefined ? { expert } : {}),
        ...(facets !== undefined ? { facets } : {}),
        ...(dependsOn !== undefined ? { dependsOn } : {}),
      });
      // 前置节带 origin（更新后重读——queryTask 前置 SQL 恒选 origin）
      const after = await queryTask(deps.verbDeps, {
        projectKey,
        taskRef,
        include: { prerequisites: true },
      });
      return { ...snapshot, prerequisites: after.prerequisites ?? [] };
    },
  };
}
