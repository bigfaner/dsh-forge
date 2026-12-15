// requeue_task tool（task-tools-requeue——bug f7843d54 候选 b）。定位：一步原子「修订并
// 重新排队」——主会话处置阻塞时，对无在飞 worker 的 in_progress（孤儿）/ interrupted
// （被打断）任务，单事务内直转 pending 并写入新简报（域动词 reviseAndRequeue——核心面
// 直转通道，不扩工具转移矩阵），替代「启停整条循环再改简报」的绕路。
// 守卫（主会话可见面）：仅当该任务无在飞 worker 时允许——经 registry.bySlug 查循环登记，
// record.inFlight 挂该卡即拒（无活循环登记同样算无在飞）；守卫闭包在转移事务内复验在飞位。
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导，返回值由 output.schema 推导（快照 schema 与 transition_task
// 共用 snapshotProperties 单源）；失败支经 lib-api tool-failure-spec 单源包裹。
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
import { TaskLockedError } from '../domain/tasks/errors.js'
import { reviseAndRequeue } from '../domain/tasks/requeue.js'
import type { TasksVerbDeps } from '../domain/tasks/types.js'
import type { LoopToolDeps } from '../loop/driver-face.js'
import { requiredString } from './args.js'
import { snapshotProperties } from './transition-task.js'
import type { TaskToolDefinitionFace, TaskToolExecFace } from './faces.js'

const TOOL = 'requeue_task'

/** 输出 schema（作者方言——与 transition_task 快照面共用 snapshotProperties 单源；顶层严格） */
const REQUEUE_TASK_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: snapshotProperties(),
} as const)

type RequeueTaskToolValue = InferValue<typeof REQUEUE_TASK_OUTPUT_SPEC>

/** 入参 schema（作者方言——提取常量供 InferArgs 推导执行体入参类型，值与内联字面量逐字相同） */
const REQUEUE_TASK_PARAMETERS = {
  slug: {
    type: 'string',
    required: true,
    description:
      'Container slug of the task (feature directory name or proposal slug). Required.',
  },
  local_id: {
    type: 'string',
    required: true,
    description: 'Local id of the task within the container. Required.',
  },
  brief: {
    type: 'string',
    required: true,
    description:
      'New brief text that replaces the current brief in the same transaction as the re-queue. Required.',
  },
  reason: {
    type: 'string',
    required: true,
    description:
      'Why the task is revised and re-queued (recorded on the task execution timeline for audit). Required.',
  },
} as const

type RequeueTaskArgs = InferArgs<typeof REQUEUE_TASK_PARAMETERS>

/** 快照（修订重排后）→ 模型可见文本（args 为推导类型——render 读入参不再擦回 unknown） */
function renderRequeueResult(
  args: RequeueTaskArgs,
  value: RequeueTaskToolValue,
): readonly { readonly type: 'text'; readonly text: string }[] {
  if (isForgeToolFailure(value)) return [...formatFailure(value)]
  const v = value as { slug: string; taskStatus: string }
  return [
    {
      type: 'text',
      text: [
        `✓ task ${args.slug}/${args.local_id} revised and re-queued (${v.slug}) — now [${v.taskStatus}] with the new brief`,
        `- reason: ${args.reason}`,
        '- note: the task is claimable again by the dispatch loop; the next claim reads the revised brief',
      ].join('\n'),
    },
  ]
}

/** tool 定义工厂（deps 注入 verbDeps + loop deps——守卫经 registry.bySlug 现查） */
export function createRequeueTaskTool(deps: {
  readonly verbDeps: TasksVerbDeps
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string
  readonly loop: LoopToolDeps
}): TaskToolDefinitionFace {
  return defineTool({
    name: TOOL,
    description:
      "Atomically revise a task's brief and re-queue it — the single entry point for re-briefing an in_progress task that has NO in-flight worker (orphan; e.g. the worker round ended without settling) or an interrupted task, without stopping/restarting the dispatch loop. The task goes straight to pending and the new brief is written in the same transaction, with an audit line; the next claim reads the revised brief. Guard: rejected when the loop registry's in-flight slot currently holds this card (no active loop registration counts as no in-flight worker; the guard is re-verified inside the transition transaction). Tasks in any other status are rejected — revise those with update_task. reason is required and recorded on the task execution timeline for audit.",
    parameters: REQUEUE_TASK_PARAMETERS,
    output: {
      schema: REQUEUE_TASK_OUTPUT_SPEC,
      render(args, value) {
        return [...renderRequeueResult(args, value)]
      },
    },
    async execute(
      args: RequeueTaskArgs,
      exec: TaskToolExecFace,
    ): Promise<RequeueTaskToolValue> {
      return (await callToolFace(async () => {
        // 必填非空（方言外语义——schema 保证在场与 string 类型，非空不可表达）
        const slug = requiredString(args, 'slug', TOOL)
        const localId = requiredString(args, 'local_id', TOOL)
        const brief = requiredString(args, 'brief', TOOL)
        const reason = requiredString(args, 'reason', TOOL)
        if (reason.trim() === '') {
          throw new Error(
            `${TOOL}: reason must be a non-empty string (it is recorded on the task timeline for audit)`,
          )
        }
        const projectKey = deps.resolveProjectKey(exec)
        // slug + local_id 两显式参 → taskId（uuid 代理键）解析（queryTask 读动词单源查捞）
        const found = await queryTask(deps.verbDeps, {
          projectKey,
          taskRef: { slug, localId },
        })
        // 无在飞守卫闭包：registry.bySlug 现查（AGENTS 1.6——检测永不缓存），record.inFlight
        // 挂该卡即拒；无活循环登记 = 无在飞（放行）。闭包交域动词在转移事务内复验。
        // 拒绝走 TaskLockedError 类型化面（ERR_TASK_LOCKED——bug 4e90284f：与同动词其它
        // 拒绝同型，经 callToolFace 统一转失败 DTO，不再裸 Error fail-loud 重抛）。
        const assertNotInFlight = (): void => {
          const record = deps.loop.registry.bySlug(slug)
          if (
            record !== undefined &&
            record.inFlight !== undefined &&
            record.inFlight.taskId === found.task.taskId
          ) {
            throw new TaskLockedError({
              projectKey,
              taskRef: { slug, localId },
              taskStatus: found.task.taskStatus,
            })
          }
        }
        return reviseAndRequeue(deps.verbDeps, {
          projectKey,
          taskRef: { slug, localId },
          brief,
          reason,
          assertNotInFlight,
        })
      })) as RequeueTaskToolValue
    },
  }) as TaskToolDefinitionFace
}
