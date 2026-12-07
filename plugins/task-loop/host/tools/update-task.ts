// update_task tool（task-tools-card-query Goal #3——入参面收口 15 → 12：estimated_time /
// coverage_threshold / depends_on_append 退役；depends_on 改为 {add, remove} 增量调整；
// tiers 可改、取值校验同建卡；返回前置节带边来源 origin）。定位 = 域动词薄封装：updateTask
// （update.ts，dependsOn 整体置换 + 存活边保留原 origin），本文件做 snake_case 入参收窄 +
// depends_on 增量语义（读当前前置边 → 算增删后终集 → 传整体置换）+ 更新后快照文本投影。
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导（嵌套对象节点显式开放；tiers「至少 1 项」为方言外约束，留在
// 执行点显式拒绝），返回值由 output.schema 推导；成功支顶层 additionalProperties:false
// （快照全键显式声明），失败支经 lib-api tool-failure-spec 单源包裹（typed 域错误 → 失败 DTO）。
import {
  defineTool,
  type InferArgs,
  type InferValue,
} from '@deepseek-ai/dsh-tools'
import {
  callToolFace,
  formatFailure,
  isForgeToolFailure,
} from '@dsh-forge/lib-api/tools/format'
import { withFailureVariantSpec } from '@dsh-forge/lib-api/tools/tool-failure-spec'
import { DELIVERY_TIERS } from '@dsh-forge/lib-api/delivery-tiers'
import { updateTask, type UpdateTaskInput } from '../domain/tasks/update.js'
import { queryTask, type QueryTaskResult } from '../domain/tasks/query.js'
import type { TaskSnapshot, TasksVerbDeps } from '../domain/tasks/types.js'
import { expertFieldError, EXPERT_KEY_PATTERN } from './add-tasks.js'
import { parseContextEntries } from './add-tasks.js'
import type { PluginEventEmit } from '@dsh-forge/lib-api/plugin-events'
import { requiredString, optionalString, optionalStringArray } from './args.js'
import { type TaskToolDefinitionFace, type TaskToolExecFace } from './faces.js'

const TOOL = 'update_task'

const PRIORITIES = ['P0', 'P1', 'P2'] as const
const COMPLEXITIES = ['low', 'medium', 'high'] as const

/** 输出 schema（作者方言——defineTool 唯一真源；顶层严格，快照可选键照实声明，嵌套开放） */
const UPDATE_TASK_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    taskId: { type: 'string', required: true },
    slug: { type: 'string', required: true },
    localId: { type: 'string', required: true },
    title: { type: 'string', required: true },
    taskType: { type: 'string', required: true },
    expert: { type: 'string' },
    taskStatus: { type: 'string', required: true },
    brief: { type: 'string' },
    priority: { type: 'string' },
    estimatedTime: { type: 'string' },
    scope: { type: 'object', additionalProperties: true },
    context: { type: 'object', additionalProperties: true },
    acceptanceCriteria: { type: 'array', items: { type: 'string' } },
    fixOfTaskId: { type: 'string' },
    hasFixChainEdge: { type: 'boolean' },
    tiers: { type: 'array', items: { type: 'string' } },
    breaking: { type: 'boolean', required: true },
    coverageThreshold: { type: 'number' },
    complexity: { type: 'string', required: true },
    createdAt: { type: 'string', required: true },
    updatedAt: {
      type: 'string',
      required: true,
      description: 'Last write timestamp (bumped by this update).',
    },
    prerequisites: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
      required: true,
      description:
        'Prerequisite summaries after the update — each edge carries its origin (manual / fix-chain).',
    },
  },
} as const)

type UpdateTaskToolValue = InferValue<typeof UPDATE_TASK_OUTPUT_SPEC>

/** 入参 schema（作者方言——提取常量供 InferArgs 推导执行体入参类型，值与内联字面量逐字相同） */
const UPDATE_TASK_PARAMETERS = {
  slug: {
    type: 'string',
    required: true,
    description:
      'Container slug of the task being updated (feature directory name or proposal slug).',
  },
  local_id: {
    type: 'string',
    required: true,
    description: 'Local id of the task being updated.',
  },
  title: { type: 'string', description: 'New short title.' },
  expert: {
    type: 'string',
    description:
      'New assigned expert key (form ^[a-z][a-z0-9-]*$). With the experts service present the key must exist and be enabled — violations list the currently available keys; with the service absent only the key form is checked. Same validation rules as at card creation.',
  },
  priority: {
    type: 'string',
    enum: PRIORITIES,
    description: 'New priority — claim order weight.',
  },
  complexity: {
    type: 'string',
    enum: COMPLEXITIES,
    description: 'New complexity — persona detail level for the worker brief.',
  },
  brief: {
    type: 'string',
    description: 'New content payload (hard rules, reference list, free text).',
  },
  acceptance_criteria: {
    type: 'array',
    items: { type: 'string' },
    description:
      'Replacement acceptance criteria checklist; required non-empty.',
  },
  scope: {
    type: 'object',
    additionalProperties: true,
    description:
      'Files this task will create/modify/delete, each a path relative to the project root (forward slashes); overwritten as a whole; keys optional.',
    properties: {
      created: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Paths the task will create, relative to the project root.',
      },
      modified: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Paths the task will modify, relative to the project root.',
      },
      removed: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Paths the task will delete, relative to the project root.',
      },
    },
  },
  tiers: {
    type: 'array',
    items: { type: 'string', enum: DELIVERY_TIERS },
    description:
      'Replacement delivery-tiers declaration (overwritten as a whole); same closed vocabulary (ui / public-api / internal-api / function / chore / docs) and non-empty rules as at card creation; multiple tiers take the strictest interpretation. At least one item.',
  },
  context: {
    type: 'array',
    items: { type: 'string' },
    description:
      'Replacement KEY=VALUE entries (overwritten as a whole; duplicate keys rejected).',
  },
  depends_on: {
    type: 'object',
    additionalProperties: true,
    description:
      'Incremental prerequisite adjustment (works on every prerequisite edge regardless of origin, fix-chain waiting edges included). At least one key non-empty; the same id in both keys is rejected; cycles after the change reject the call with edges untouched.',
    properties: {
      add: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Prerequisite local ids to append (same container); naming an already-prerequisite id is an idempotent no-op.',
      },
      remove: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Prerequisite local ids to drop; naming a task that is not currently a prerequisite is rejected (the error names it).',
      },
    },
  },
} as const

type UpdateTaskArgs = InferArgs<typeof UPDATE_TASK_PARAMETERS>

/** tool 返回 = 更新后快照 + 前置节（每条边带 origin——manual / fix-chain） */
export interface UpdateTaskToolResult
  extends Omit<TaskSnapshot, 'scope' | 'context'> {
  readonly scope?: TaskSnapshot['scope']
  readonly context?: TaskSnapshot['context']
  readonly prerequisites: NonNullable<QueryTaskResult['prerequisites']>
}

/** 更新后快照 → 模型可见文本（✓ 首行 + 更新字段可见键值行 + 前置节带 origin） */
function renderUpdateResult(
  _args: unknown,
  value: UpdateTaskToolValue,
): readonly { readonly type: 'text'; readonly text: string }[] {
  if (isForgeToolFailure(value)) return [...formatFailure(value)]
  const v = value as unknown as UpdateTaskToolResult
  const entries = [
    `- taskId: ${v.taskId}`,
    `- type: ${v.taskType}${v.priority !== undefined ? `, priority ${v.priority}` : ''}, complexity ${v.complexity}`,
    ...(v.tiers !== undefined ? [`- tiers: ${v.tiers.join(', ')}`] : []),
    ...(v.brief !== undefined ? [`- brief: ${v.brief}`] : []),
    ...(v.acceptanceCriteria !== undefined
      ? [`- acceptanceCriteria: ${v.acceptanceCriteria.length} items`]
      : []),
    ...(v.context !== undefined
      ? [`- context: ${Object.keys(v.context).length} entries`]
      : []),
    `- prerequisites: ${v.prerequisites.length === 0 ? '(none)' : v.prerequisites.map((p) => `${p!.slug}/${p!.localId} [${p!.taskStatus}] (${p!.origin})`).join(', ')}`,
    `- updatedAt: ${v.updatedAt}`,
  ]
  return [
    {
      type: 'text',
      text: [
        `✓ Task ${v.slug}/${v.localId} updated — [${v.taskStatus}] ${v.title}`,
        ...entries,
      ].join('\n'),
    },
  ]
}

/** depends_on 增量参数解析（工具层单点——形制校验 + 与当前前置边求差得整体置换终集） */
function parseDependsOnAdjustment(
  raw: unknown,
  tool: string,
  currentPrerequisiteIds: ReadonlySet<string>,
): {
  readonly final: readonly string[]
  readonly messages: readonly string[]
} {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error(
      `${tool}: depends_on adjusts prerequisites incrementally — give { add: [ids], remove: [ids] } ` +
        `(same name as add_tasks depends_on but different shape: add_tasks declares the set wholesale)`,
    )
  }
  const d = raw as Record<string, unknown>
  const unknownKeys = Object.keys(d).filter(
    (k) => k !== 'add' && k !== 'remove',
  )
  if (unknownKeys.length > 0) {
    throw new Error(
      `${tool}: depends_on accepts only add / remove keys, got ${unknownKeys.join(', ')}`,
    )
  }
  const readList = (key: 'add' | 'remove'): readonly string[] | undefined => {
    const v = d[key]
    if (v === undefined) return undefined
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) {
      throw new Error(
        `${tool}: depends_on.${key} must be a list of prerequisite local ids`,
      )
    }
    return v as string[]
  }
  const add = readList('add')
  const remove = readList('remove')
  const addGiven = add !== undefined && add.length > 0
  const removeGiven = remove !== undefined && remove.length > 0
  if (!addGiven && !removeGiven) {
    throw new Error(
      `${tool}: depends_on needs at least one non-empty key — give add (prerequisites to append), ` +
        `remove (prerequisites to drop), or both (add and remove together rework the whole manual set)`,
    )
  }
  const overlap = (add ?? []).filter((id) => (remove ?? []).includes(id))
  if (overlap.length > 0) {
    throw new Error(
      `${tool}: ${overlap.join(', ')} appear(s) in both depends_on.add and depends_on.remove — ` +
        `one id, one intent; keep it in add to keep the edge, in remove to drop it`,
    )
  }
  const stale = (remove ?? []).filter((id) => !currentPrerequisiteIds.has(id))
  if (stale.length > 0) {
    throw new Error(
      `${tool}: depends_on.remove names ${stale.join(', ')} which (is/are) not currently a prerequisite of this task — ` +
        `read the prerequisites section first; only existing prerequisite edges can be removed`,
    )
  }
  const final = [...currentPrerequisiteIds].filter(
    (id) => !(remove ?? []).includes(id),
  )
  for (const id of add ?? []) {
    if (!final.includes(id)) final.push(id) // 已是前置 → 幂等不重复
  }
  return { final, messages: [] }
}

/** tool 定义工厂（deps 注入 verbDeps——域写动词薄封装 + 前置边读经 queryTask；
 *  expertQueryEmitOf = 专家查询发射缝现查——expert 校验同建卡口径，池未装载只校验键格式） */
export function createUpdateTaskTool(deps: {
  readonly verbDeps: TasksVerbDeps
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string
  readonly expertQueryEmitOf?: () => PluginEventEmit | undefined
}): TaskToolDefinitionFace {
  return defineTool({
    name: TOOL,
    description:
      "Update an existing task (located by its container slug + local_id): partial semantics — given fields are rewritten, absent fields stay untouched. Rewritable: title, expert (the assigned expert key — same validation as at card creation), priority, complexity, brief, acceptance_criteria (replaced wholesale), scope (replaced wholesale, keys created/modified/removed), tiers (replaced wholesale — same closed vocabulary and non-empty rules as at card creation), context (KEY=VALUE entries, replaced wholesale, keys unique). depends_on adjusts prerequisites incrementally and works on every prerequisite edge regardless of origin (fix-chain waiting edges included): add appends prerequisites (naming an already-prerequisite id is an idempotent no-op), remove drops them (naming a task that is not currently a prerequisite is rejected and the error names it). Rules: at least one key non-empty; the same id in both keys is rejected; prerequisites must live in the same container (dangling references are rejected and the error names them); a cycle after the change rejects the call and leaves all edges untouched (the error lists the cycle path); when a blocked task's remaining prerequisites are all satisfied after a removal it automatically returns to pending. Removing a fix-chain waiting edge only changes scheduling — the fix relation itself stays and the task still settles as a fix task; correcting a wrong fix relation is not possible here: reject the old fix task and rebuild it with the correct fix_of via add_tasks. add_tasks declares the same-named depends_on wholesale as a set of prerequisite ids while update_task adjusts it with add/remove — same name, different shape. A status gate applies: only pending, blocked and suspended tasks accept updates — read the updated snapshot back.",
    parameters: UPDATE_TASK_PARAMETERS,
    output: {
      schema: UPDATE_TASK_OUTPUT_SPEC,
      render(_args, value) {
        return [...renderUpdateResult(_args, value)]
      },
    },
    async execute(
      args: UpdateTaskArgs,
      exec: TaskToolExecFace,
    ): Promise<UpdateTaskToolValue> {
      return (await callToolFace(async () => {
        // 必填非空（方言外语义——schema 保证在场与 string 类型）；priority/complexity 词表
        // 由 schema enum 前置校验承担（ToolArgsError），执行体不再收窄
        const slug = requiredString(args, 'slug', TOOL)
        const localId = requiredString(args, 'local_id', TOOL)
        const projectKey = deps.resolveProjectKey(exec)
        const taskRef = { slug, localId }
        const input: UpdateTaskInput = {
          projectKey,
          taskRef,
          // 空串视为缺省（方言外语义，optionalString 单源）
          ...(optionalString(args, 'title', TOOL) !== undefined
            ? { title: optionalString(args, 'title', TOOL) }
            : {}),
          ...(args.priority !== undefined ? { priority: args.priority } : {}),
          ...(args.complexity !== undefined
            ? { complexity: args.complexity }
            : {}),
          ...(optionalString(args, 'brief', TOOL) !== undefined
            ? { brief: optionalString(args, 'brief', TOOL) }
            : {}),
          // 元素非空（方言外语义，optionalStringArray 单源）
          ...(optionalStringArray(args, 'acceptance_criteria', TOOL) !==
          undefined
            ? {
                acceptanceCriteria: optionalStringArray(
                  args,
                  'acceptance_criteria',
                  TOOL,
                )!,
              }
            : {}),
          ...(args.scope !== undefined
            ? { scope: args.scope as UpdateTaskInput['scope'] }
            : {}),
          ...(args.context !== undefined
            ? { context: parseContextEntries(args.context, TOOL) }
            : {}),
        }
        // expert 校验同建卡（工具层单点——键形制必查；专家服务在场时键须存在且启用，
        // 违例错误文本列出当前可用专家键；服务缺席只校验键格式——AGENTS 1.6 现查）
        let expert: string | undefined
        if (args.expert !== undefined) {
          if (!EXPERT_KEY_PATTERN.test(args.expert)) {
            throw new Error(
              `${TOOL}: expert must be an expert key matching ^[a-z][a-z0-9-]*$ (available keys via list_experts)`,
            )
          }
          const err = await expertFieldError(
            args.expert,
            deps.expertQueryEmitOf?.(),
          )
          if (err !== undefined) {
            throw new Error(`${TOOL}: ${err.message} (fix: ${err.fixHint})`)
          }
          expert = args.expert
        }
        // 「至少 1 项」为方言外约束（minItems 在作者方言不存在），留在执行点显式拒绝——
        // spec 已裁决；词表由 schema enum 前置校验承担（ToolArgsError）
        let tiers: readonly string[] | undefined
        if (args.tiers !== undefined) {
          if (args.tiers.length === 0) {
            throw new Error(
              `${TOOL}: tiers must be a non-empty list of values from the delivery tiers vocabulary (same rules as at card creation)`,
            )
          }
          tiers = args.tiers
        }
        // depends_on 增量语义：读当前前置边 → 校验 → 求增删后终集 → 域动词整体置换
        let dependsOn: readonly string[] | undefined
        if (args.depends_on !== undefined) {
          const before = await queryTask(deps.verbDeps, {
            projectKey,
            taskRef,
            include: { prerequisites: true },
          })
          const currentIds = new Set(
            (before.prerequisites ?? []).map((p) => p.localId),
          )
          dependsOn = parseDependsOnAdjustment(
            args.depends_on,
            TOOL,
            currentIds,
          ).final
        }
        const snapshot = await updateTask(deps.verbDeps, {
          ...input,
          ...(expert !== undefined ? { expert } : {}),
          ...(tiers !== undefined ? { tiers } : {}),
          ...(dependsOn !== undefined ? { dependsOn } : {}),
        })
        // 前置节带 origin（更新后重读——queryTask 前置 SQL 恒选 origin）
        const after = await queryTask(deps.verbDeps, {
          projectKey,
          taskRef,
          include: { prerequisites: true },
        })
        return { ...snapshot, prerequisites: after.prerequisites ?? [] }
      })) as UpdateTaskToolValue
    },
  })
}
