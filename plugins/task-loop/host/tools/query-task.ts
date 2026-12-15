// queryTask tool（plugin-task-loop 1.11——packages/plugin-forge/src/tools/query-task.ts
// 直迁 + 容器语义 slug 化改造；2 阶段查询收口：入参只留 slug/local_id，include 四布尔
// 退役——前置、后继、时间线、会话四节恒返回（域动词 include 形状不变，工具层恒开）；
// 时间线渲染最近 50 行并附总行数提示，截断只在渲染层、域动词仍返回完整时间线）。
// 定位 = 域动词薄封装：读动词 queryTask（query.ts），本文件只做 snake_case 入参解析 +
// 快照文本投影。
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导，返回值由 output.schema（ValueSchemaSpec 方言）推导；成功支
// 顶层 additionalProperties:false，嵌套快照对象开放；失败支经 lib-api tool-failure-spec
// 单源包裹（typed 域错误 → 失败 DTO）。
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
import { queryTask } from '../domain/tasks/query.js'
import type { TasksVerbDeps } from '../domain/tasks/types.js'
import { requiredString } from './args.js'
import type { TaskToolDefinitionFace, TaskToolExecFace } from './faces.js'

const TOOL = 'query_task'

/** 时间线渲染截断上限（只作用于渲染层；域动词返回完整时间线——spec 查询节） */
const RECORD_RENDER_LIMIT = 50

/** 输出 schema（作者方言——defineTool 唯一真源；顶层严格，嵌套快照/行对象开放） */
const QUERY_TASK_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: {
    task: {
      type: 'object',
      additionalProperties: true,
      required: true,
      properties: {
        tiers: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Delivery tiers declared at card creation (ui / public-api / internal-api / function / chore / docs); key absent when undeclared (legacy card). Drives the settlement evidence gate.',
        },
      },
      description:
        'Current task snapshot (carries the declared delivery tiers).',
    },
    container: {
      type: 'object',
      additionalProperties: true,
      required: true,
      description: 'Owning container (slug).',
    },
    prerequisites: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
      required: true,
      description:
        'Prerequisite task summaries, each with its edge origin (always present).',
    },
    waitingOnMe: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
      required: true,
      description:
        'Successor task summaries waiting on this one (always present).',
    },
    records: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
      required: true,
      description:
        'Full execution timeline entries; rendering truncates to the most recent slice (always present).',
    },
    sessions: {
      type: 'array',
      items: { type: 'object', additionalProperties: true },
      required: true,
      description: 'Attached sessions, link/record typed (always present).',
    },
    latestSettlement: {
      type: 'object',
      additionalProperties: true,
      description:
        'Latest settlement of the task when it has settlement history (seq/result/acResults/createdAt).',
    },
  },
} as const)

type QueryTaskToolValue = InferValue<typeof QUERY_TASK_OUTPUT_SPEC>

/** 入参 schema（作者方言——提取常量供 InferArgs 推导执行体入参类型，值与内联字面量逐字相同） */
const QUERY_TASK_PARAMETERS = {
  slug: {
    type: 'string',
    required: true,
    description:
      'Container slug of the task (feature directory name or proposal slug).',
  },
  local_id: {
    type: 'string',
    required: true,
    description: 'Local id of the task.',
  },
} as const

type QueryTaskArgs = InferArgs<typeof QUERY_TASK_PARAMETERS>

/** render 读数视图（推断开放行对象与域 interface 无公共可比形——同形匿名视图收口） */
type QueryTaskResultView = {
  task: {
    taskType: string
    priority?: string
    complexity: string
    tiers?: string[]
    brief?: string
    acceptanceCriteria?: string[]
    slug: string
    localId: string
    taskStatus: string
    title: string
  }
  container: { slug: string }
  latestSettlement?: {
    seq: number
    result: string
    createdAt: string
    acResults: { met: boolean; criterion: string; evidence?: string }[]
  }
  prerequisites?: {
    slug: string
    localId: string
    taskStatus: string
    origin?: string
  }[]
  waitingOnMe?: { slug: string; localId: string; taskStatus: string }[]
  records?: {
    verb: string
    note?: string
    fromStatus?: string
    toStatus?: string
    actor: string
    sessionId?: string
    digest?: string
  }[]
  sessions?: { sessionId: string; source: string }[]
}

/** record 时间线行（verb/from→to/note/payload/digest——照旧语义投影） */
function recordLine(
  note: string | undefined,
  verb: string,
  from: string | undefined,
  to: string | undefined,
  actor: string,
  sessionId: string | undefined,
  digest: string | undefined,
): string {
  const transition =
    from !== undefined || to !== undefined ? ` ${from ?? ''}→${to ?? ''}` : ''
  const detail =
    note !== undefined
      ? ` — ${note}`
      : digest !== undefined
        ? ` — digest ${digest}`
        : ''
  return `  - ${verb}${transition} (${actor}${sessionId !== undefined ? `, session ${sessionId}` : ''})${detail}`
}

/** QueryTaskResult → 模型可见文本（✓ 首行 + 快照键值行 + 四节恒投影；截断只在渲染层） */
function renderQueryResult(
  _args: QueryTaskArgs,
  value: QueryTaskToolValue,
): readonly { readonly type: 'text'; readonly text: string }[] {
  if (isForgeToolFailure(value)) return [...formatFailure(value)]
  const v = value as QueryTaskResultView
  const t = v.task
  const entries = [
    `- type: ${t.taskType}${t.priority !== undefined ? `, priority ${t.priority}` : ''}, complexity ${t.complexity}`,
    `- container: ${v.container.slug}`,
    `- tiers: ${t.tiers !== undefined && t.tiers.length > 0 ? t.tiers.join(', ') : '(undeclared)'}`,
    ...(t.brief !== undefined ? [`- brief: ${t.brief}`] : []),
    ...(t.acceptanceCriteria !== undefined && t.acceptanceCriteria.length > 0
      ? [
          `- acceptanceCriteria (${t.acceptanceCriteria.length}):`,
          ...t.acceptanceCriteria.map((ac, i) => `  - [AC-${i + 1}] ${ac}`),
        ]
      : ['- acceptanceCriteria: 0 items']),
  ]
  if (v.latestSettlement !== undefined) {
    entries.push(
      `- latestSettlement: seq ${v.latestSettlement.seq} result=${v.latestSettlement.result} at ${v.latestSettlement.createdAt}`,
    )
    entries.push(
      ...v.latestSettlement.acResults.map(
        (ac, i) =>
          `  - [AC-${i + 1}] ${ac.met ? 'PASS' : 'FAIL'} ${ac.criterion}${ac.evidence !== undefined ? ` — ${ac.evidence}` : ''}`,
      ),
    )
  }
  if (v.prerequisites !== undefined) {
    entries.push(
      v.prerequisites.length === 0
        ? 'prerequisites: (none)'
        : `prerequisites: ${v.prerequisites.map((p) => `${p.slug}/${p.localId} [${p.taskStatus}] (${p.origin})`).join(', ')}`,
    )
  }
  if (v.waitingOnMe !== undefined) {
    entries.push(
      v.waitingOnMe.length === 0
        ? 'waiting on me: (none)'
        : `waiting on me: ${v.waitingOnMe.map((p) => `${p.slug}/${p.localId} [${p.taskStatus}]`).join(', ')}`,
    )
  }
  if (v.records !== undefined) {
    const truncated = v.records.length > RECORD_RENDER_LIMIT
    entries.push(
      truncated
        ? `records (last ${RECORD_RENDER_LIMIT} of ${v.records.length} total):`
        : `records (${v.records.length}):`,
    )
    entries.push(
      ...(truncated ? v.records.slice(-RECORD_RENDER_LIMIT) : v.records).map(
        (r) =>
          recordLine(
            r.note,
            r.verb,
            r.fromStatus,
            r.toStatus,
            r.actor,
            r.sessionId,
            r.digest,
          ),
      ),
    )
  }
  if (v.sessions !== undefined) {
    entries.push(
      v.sessions.length === 0
        ? 'sessions: (none)'
        : `sessions: ${v.sessions.map((s) => `${s.sessionId} (${s.source})`).join(', ')}`,
    )
  }
  return [
    {
      type: 'text',
      text: [
        `✓ ${t.slug}/${t.localId} [${t.taskStatus}] ${t.title}`,
        ...entries,
      ].join('\n'),
    },
  ]
}

/** tool 定义工厂（deps 注入 verbDeps——域读动词薄封装） */
export function createQueryTaskTool(deps: {
  readonly verbDeps: TasksVerbDeps
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string
}): TaskToolDefinitionFace {
  return defineTool({
    name: TOOL,
    description:
      'Query one task by its container slug and local id. Always returns the current snapshot (including the declared delivery tiers) plus four fixed sections: prerequisites (each with its edge origin), successor tasks waiting on this one, the execution timeline (recent slice with a total count hint when truncated), and attached sessions (dispatch vs execution). Use it to check readiness or diagnose blockers before submitting or spawning fix tasks.',
    parameters: QUERY_TASK_PARAMETERS,
    output: {
      schema: QUERY_TASK_OUTPUT_SPEC,
      render(_args, value) {
        return [...renderQueryResult(_args, value)]
      },
    },
    async execute(
      args: QueryTaskArgs,
      exec: TaskToolExecFace,
    ): Promise<QueryTaskToolValue> {
      return (await callToolFace(async () => {
        // 必填非空（方言外语义——schema 保证在场与 string 类型，非空不可表达）
        const slug = requiredString(args, 'slug', TOOL)
        const localId = requiredString(args, 'local_id', TOOL)
        return queryTask(deps.verbDeps, {
          projectKey: deps.resolveProjectKey(exec),
          taskRef: { slug, localId },
          include: {
            prerequisites: true,
            waitingOnMe: true,
            records: true,
            sessions: true,
          },
        })
      })) as QueryTaskToolValue
    },
  }) as TaskToolDefinitionFace
}
