// transition_task tool（task-tools-transition）。定位 = 域动词薄封装：
// transitionTask（transition.ts，face='tool' 边矩阵先验 + reason 必带 + 审计落时间线），
// taskId 经 queryTask 按 slug + local_id 两显式参解析（query-task 读单源查捞同径）。
// in_progress 任务（Goal #2）：合法目标仅 suspended/interrupted，经循环面执行——按容器 slug
// 定位活动循环（registry.bySlug），核对 record.inFlight 身份后接 driver.pause（typed 拒绝
// 映射：无活动循环 / 非在飞位 / 目标不符 / 归属越权）；禁止绕过循环直写状态。
// 定义机械（AGENTS §1.10）：经官方 @deepseek-ai/dsh-tools 的 defineTool 定义——入参由
// parameters 作者方言推导（to_status 词表 = 作者方言 enum），返回值由 output.schema 推导；
// 成功支顶层 additionalProperties:false（快照全键显式声明），失败支经 lib-api
// tool-failure-spec 单源包裹（typed 域错误 → 失败 DTO）。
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
import { transitionTask } from '../domain/tasks/transition.js'
import type { TasksVerbDeps } from '../domain/tasks/types.js'
import type { LoopPauseResult, LoopToolDeps } from '../loop/driver-face.js'
import { requiredString } from './args.js'
import {
  TASK_TRANSITION_TARGET_ENUM,
  type TaskToolDefinitionFace,
  type TaskToolExecFace,
} from './faces.js'

const TOOL = 'transition_task'

/** TaskSnapshot → 作者方言对象节点（openness 显式；可选键不带 required——快照可选字段照实）。
 *  requeue_task 输出面共用（快照 schema 单源，禁复制第二实现） */
export function snapshotProperties() {
  return {
    taskId: { type: 'string', required: true },
    slug: { type: 'string', required: true },
    localId: { type: 'string', required: true },
    title: { type: 'string', required: true },
    taskType: { type: 'string', required: true },
    expert: { type: 'string' },
    taskStatus: {
      type: 'string',
      required: true,
      description: 'Task status after the transition.',
    },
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
    updatedAt: { type: 'string', required: true },
  } as const
}

/** 输出 schema（作者方言——defineTool 唯一真源；顶层严格，嵌套开放） */
const TRANSITION_TASK_OUTPUT_SPEC = withFailureVariantSpec({
  type: 'object',
  additionalProperties: false,
  properties: snapshotProperties(),
} as const)

type TransitionTaskToolValue = InferValue<typeof TRANSITION_TASK_OUTPUT_SPEC>

/** 入参 schema（作者方言——提取常量供 InferArgs 推导执行体入参类型，值与内联字面量逐字相同） */
const TRANSITION_TASK_PARAMETERS = {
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
  to_status: {
    type: 'string',
    enum: TASK_TRANSITION_TARGET_ENUM,
    required: true,
    description:
      "Target status: pending, suspended, blocked, skipped, rejected, or interrupted. completed and in_progress are not valid targets — completion goes through submit_task, in-progress only through the dispatch loop's claim. interrupted is only legal for a task currently in_progress (executed through the loop face); for any other current status it is rejected. Required.",
  },
  reason: {
    type: 'string',
    required: true,
    description:
      'Why the transition happens (recorded on the task execution timeline for audit). Required.',
  },
} as const

type TransitionTaskArgs = InferArgs<typeof TRANSITION_TASK_PARAMETERS>

/** TaskSnapshot（转移后快照）→ 模型可见文本（args 为推导类型——render 读入参不再擦回 unknown） */
function renderTransitionResult(
  args: TransitionTaskArgs,
  value: TransitionTaskToolValue,
): readonly { readonly type: 'text'; readonly text: string }[] {
  if (isForgeToolFailure(value)) return [...formatFailure(value)]
  const v = value as { slug: string; taskStatus: string }
  const where = `${args.slug}/${args.local_id} `
  return [
    {
      type: 'text',
      text: [
        `✓ task ${where}transitioned (${v.slug}) — now [${v.taskStatus}]`,
        ...(args.reason !== undefined ? [`- reason: ${args.reason}`] : []),
        // 续跑预期如实呈报（task-tools-transition Goal #2——不做自动恢复）：interrupted 卡
        // 不随循环 resume 批量恢复（走既有 adopt 径）；suspended 卡由 resume 序批量恢复 pending。
        ...(v.taskStatus === 'interrupted'
          ? [
              '- note: interrupted tasks are NOT auto-resumed when the loop resumes — they return via the adopt path',
            ]
          : v.taskStatus === 'suspended'
            ? [
                '- note: the loop is suspended (registry retained, no new claims); resume via dispatchTask re-entry restores suspended cards to pending',
              ]
            : []),
      ].join('\n'),
    },
  ]
}

/** driver.pause typed 拒绝 → 自解释错误文案（错误信息写明原因与改法） */
function pauseRejectionMessage(
  slug: string,
  localId: string,
  result: Extract<LoopPauseResult, { ok: false }>,
): string {
  const at = `${slug}/${localId}`
  switch (result.code) {
    case 'no-active-loop':
      return `${TOOL}: the loop for ${slug} is no longer active — task ${at} was not transitioned (orphan in_progress tasks are reconciled to interrupted at the next loop start)`
    case 'forbidden':
      return `${TOOL}: the loop for ${slug} is running and only its owner session may pause it — takeover is possible only while the loop is suspended (owner: ${result.ownerSessionId})`
    case 'reason-required':
      return `${TOOL}: reason must be a non-empty string (it is recorded on the task timeline for audit)`
    case 'no-in-progress-task':
      return `${TOOL}: the loop has no in-flight task right now — task ${at} was not transitioned`
    case 'target-mismatch':
      return `${TOOL}: task ${at} is not the loop's current in-flight task — target mismatch, nothing was transitioned (orphan tasks are reconciled at loop start)`
  }
}

/** tool 定义工厂（deps 注入 verbDeps + loop deps——非在飞径域转移动词薄封装，在飞径接循环面） */
export function createTransitionTaskTool(deps: {
  readonly verbDeps: TasksVerbDeps
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string
  readonly loop: LoopToolDeps
}): TaskToolDefinitionFace {
  return defineTool({
    name: TOOL,
    description:
      "Transition a task's status — the single human entry point for suspending, blocking, skipping, rejecting, or re-queueing a task (located by its container slug + local_id). reason is required and is recorded on the task execution timeline for audit. A task currently in_progress can only go to suspended or interrupted, both executed through the loop face (the in-flight worker is hard-interrupted first, then the status is written; a task without an active loop is rejected — orphans are reconciled to interrupted at loop start). Completion is never a transition: settle the outcome with submit_task (settlement/gate/AC loads are not accepted here); in_progress is not a valid target either (running tasks are only claimed by the dispatch loop). Invalid targets are rejected with the list of legal targets from the current status.",
    parameters: TRANSITION_TASK_PARAMETERS,
    output: {
      schema: TRANSITION_TASK_OUTPUT_SPEC,
      render(args, value) {
        return [...renderTransitionResult(args, value)]
      },
    },
    async execute(
      args: TransitionTaskArgs,
      exec: TaskToolExecFace,
    ): Promise<TransitionTaskToolValue> {
      return (await callToolFace(async () => {
        // 必填非空（方言外语义——schema 保证在场与 string 类型）；to_status 词表由 schema
        // enum 前置校验承担（ToolArgsError），执行体不再收窄
        const slug = requiredString(args, 'slug', TOOL)
        const localId = requiredString(args, 'local_id', TOOL)
        const toStatus = args.to_status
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
        // 在飞径（task-tools-transition Goal #2）：in_progress 仅 suspended/interrupted 两个目标，
        // 经循环面执行——driver.pause 先发中断信号再真化状态；其余目标在此拒绝并指路。
        if (found.task.taskStatus === 'in_progress') {
          if (toStatus !== 'suspended' && toStatus !== 'interrupted') {
            throw new Error(
              `${TOOL}: task ${slug}/${localId} is in_progress — its only legal targets are suspended and interrupted ` +
                `(both executed through the loop face); pending/blocked/skipped/rejected are rejected for in_progress tasks`,
            )
          }
          // 按容器 slug 定位活动循环（registry.bySlug 单源读面）
          const record = deps.loop.registry.bySlug(slug)
          if (record === undefined) {
            throw new Error(
              `${TOOL}: no active loop for container ${slug} — the in_progress task cannot be transitioned now. ` +
                `Orphan in_progress tasks are reconciled to interrupted when the loop is restarted via dispatch (start-up reconciliation)`,
            )
          }
          // 在飞身份核对：driver.pause 挂的是循环 record.inFlight 当前那张卡——指名任务必须在
          // 在飞位（taskId 相等），不等即拒绝，不挂另一张任务。
          if (
            record.inFlight === undefined ||
            record.inFlight.taskId !== found.task.taskId
          ) {
            throw new Error(
              `${TOOL}: task ${slug}/${localId} is not the current in-flight task of the active loop for ${slug} — ` +
                `the loop face only transitions the card at its in-flight position; suspending a different task is not allowed`,
            )
          }
          const result = await deps.loop.driver.pause({
            loopId: record.id,
            requesterSessionId: exec.sessionId ?? '',
            reason,
            toStatus,
            taskId: found.task.taskId,
            actor: 'plugin-tool',
          })
          if (!result.ok) {
            throw new Error(pauseRejectionMessage(slug, localId, result))
          }
          // 真值回读（interruptedize fail-soft 跳过径下如实反映当前状态——返回文本不谎报）
          const after = await queryTask(deps.verbDeps, {
            projectKey,
            taskRef: { slug, localId },
          })
          return after.task
        }
        return transitionTask(deps.verbDeps, {
          projectKey,
          taskId: found.task.taskId,
          toStatus,
          reason,
          actor: 'plugin-tool',
          face: 'tool',
        })
      })) as TransitionTaskToolValue
    },
  }) as TaskToolDefinitionFace
}
