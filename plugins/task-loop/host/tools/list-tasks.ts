// listTasks tool（plugin-task-loop 1.11——packages/plugin-forge/src/tools/list-tasks.ts
// 直迁 + slug 化改造；2 阶段查询收口：入参只留 slug/search/status（原 statusFilter 更名，
// 八态词表进 schema enum），sort 退役——恒按活跃优先（域动词 sort 形状不变，工具层恒传
// active）。定位 = 域动词薄封装：listTasks（list.ts，search/statusFilter/slug 透传），
// 本文件只做 snake_case 入参收窄 + TaskCard 文本投影（前置摘要投影为 localId 数组——照旧）。
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导，返回值由 output.schema（ValueSchemaSpec 方言）推导；成功支
// 顶层 additionalProperties:false，失败支经 lib-api tool-failure-spec 单源包裹。入参根
// 开放（作者方言隐式）：未知键由注册缝丢弃层过滤（spec 裁决），执行体不消费。
import {
  defineTool,
  type InferArgs,
  type InferValue,
} from '@deepseek-ai/dsh-tools'
import {
  formatFailure,
  isForgeToolFailure,
} from '@dsh-forge/lib-api/tools/format'
import { withFailureVariantSpec } from '@dsh-forge/lib-api/tools/tool-failure-spec'
import { TASK_STATUSES } from '@dsh-forge/lib-api/labels'
import { listTasks } from '../domain/tasks/list.js'
import type { TaskCard, TasksVerbDeps } from '../domain/tasks/types.js'
import { optionalString } from './args.js'
import type { TaskToolDefinitionFace, TaskToolExecFace } from './faces.js'

const TOOL = 'list_tasks'

/** 输出 schema（作者方言——defineTool 唯一真源；顶层严格，cards 行对象开放） */
const LIST_TASKS_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    cards: {
      type: 'array',
      required: true,
      items: { type: 'object', additionalProperties: true },
      description: 'Matching task cards, active tasks first.',
    },
  },
} as const)

type ListTasksValue = InferValue<typeof LIST_TASKS_OUTPUT_SPEC>

/** 入参 schema（作者方言——提取常量供 InferArgs 推导执行体入参类型，值与内联字面量逐字相同） */
const LIST_TASKS_PARAMETERS = {
  slug: {
    type: 'string',
    description:
      'Optional container scope (feature directory name or proposal slug); omitted = whole project.',
  },
  search: {
    type: 'string',
    description:
      'Free-text filter, matched server-side against bilingual (zh/en) label constants.',
  },
  status: {
    type: 'array',
    items: { type: 'string', enum: TASK_STATUSES },
    description: 'Status chips filter; empty or omitted = all.',
  },
} as const

type ListTasksArgs = InferArgs<typeof LIST_TASKS_PARAMETERS>

/** TaskCard[] → 模型可见文本（✓ 首行计数 + 逐卡键值行——前置投影 localId 数组，照旧） */
function renderListResult(
  _args: ListTasksArgs,
  value: ListTasksValue,
): readonly { readonly type: 'text'; readonly text: string }[] {
  if (isForgeToolFailure(value)) return [...formatFailure(value)]
  // Root cause: execute 返回值须与声明 output schema（{cards: [...]}, type: "object"）一致，
  // 裸数组会被 host schema 校验以 "value must be an object" 拒绝。
  const cards = (
    value as {
      cards: {
        slug: string
        localId: string
        taskStatus: string
        priority?: string
        title: string
        sessionCount: number
        prerequisites: { localId: string }[]
        sourceTask?: { slug: string; localId: string }
      }[]
    }
  ).cards
  const lines =
    cards.length === 0
      ? ['(no matching tasks)']
      : cards.map((c) => {
          const bits = [
            `- ${c.slug}/${c.localId} [${c.taskStatus}]${c.priority !== undefined ? ` (${c.priority})` : ''} ${c.title}`,
          ]
          bits.push(
            `  prerequisites: ${c.prerequisites.length === 0 ? '(none)' : c.prerequisites.map((p) => p.localId).join(', ')}`,
          )
          bits.push(`  sessions: ${c.sessionCount}`)
          if (c.sourceTask !== undefined)
            bits.push(
              `  fix from: ${c.sourceTask.slug}/${c.sourceTask.localId}`,
            )
          return bits.join('\n')
        })
  return [
    {
      type: 'text',
      text: [`✓ ${cards.length} task(s) matched`, ...lines].join('\n'),
    },
  ]
}

/** tool 定义工厂（deps 注入 verbDeps——域读动词薄封装） */
export function createListTasksTool(deps: {
  readonly verbDeps: TasksVerbDeps
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string
}): TaskToolDefinitionFace {
  return defineTool({
    name: TOOL,
    description:
      'List task cards (lightweight: natural key, title, status, priority, prerequisite local ids, session count, fix-source tag — no task descriptions or acceptance criteria). Cards come back in a fixed order with active tasks first. Optional filters narrow the set: a container scope via slug, free-text search, and status chips; omitting all of them lists the whole project.',
    parameters: LIST_TASKS_PARAMETERS,
    output: {
      schema: LIST_TASKS_OUTPUT_SPEC,
      render(_args, value) {
        return [...renderListResult(_args, value)]
      },
    },
    async execute(
      args: ListTasksArgs,
      exec: TaskToolExecFace,
    ): Promise<ListTasksValue> {
      // 空串视为缺省（方言外语义，optionalString 单源）；status 词表由 schema enum 前置校验
      const slug = optionalString(args, 'slug', TOOL)
      const search = optionalString(args, 'search', TOOL)
      const statusFilter = args.status
      const cards = await listTasks(deps.verbDeps, {
        projectKey: deps.resolveProjectKey(exec),
        ...(slug !== undefined ? { slug } : {}),
        ...(search !== undefined ? { search } : {}),
        ...(statusFilter !== undefined ? { statusFilter } : {}),
        sort: 'active',
      })
      type TaskCardJson = {
        taskId: string
        slug: string
        localId: string
        title: string
        taskType: string
        expert?: string
        taskStatus: TaskCard['taskStatus']
        priority?: TaskCard['priority']
        estimatedTime?: string
        actualDurationMs?: number
        sessionCount: number
        sourceTask?: { slug: string; localId: string }
        containerSlug: string
        prerequisites: {
          slug: string
          localId: string
          taskStatus: TaskCard['taskStatus']
          origin?: TaskCard['prerequisites'][number]['origin']
        }[]
      }
      return {
        cards: cards.map((c) => c as TaskCardJson),
      } as ListTasksValue
    },
  }) as TaskToolDefinitionFace
}
