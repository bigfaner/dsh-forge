// 任务状态机——唯一目标态计算源与状态写入登记表（定向正本：
// .forge/adr/2026-12-06-task-status-edge-metadata-agent-matrix.md）。
// 三面共用 TaskStatus 八态、各有一张边表：
//   · agent 面 = 全部由程序执行的状态写入（动词、钩子、循环动作），逐边声明动作；
//   · tool 面 = transition_task 工具可达的边，边集按 task-tools-transition spec 收窄，
//     动作恒 transition_task；
//   · human 面 = 八态 − 当前态，现算，不声明动作（UI/RPC 人工转移，以及经 transitionTask
//     的程序写入通道）。
// 边表经 @dsh-forge/lib-status-machine defineStateMachine 声明（与 spec 域四台机器同载体，
// 悬空 target 构建期 fail-fast）；动作元数据经类型参数 M = TaskEdgeMeta 由本域自行扩展。
// Hard Rule：UI 菜单（taskDetail.allowedTransitions → 转移对话框选项集）与服务端校验
// （transitionTask 先验 toStatus ∈ transitionTargets(current, face)）共用本纯函数，
// 禁复制第二实现（零漂移）。定位铁律：纯函数禁 IO。
import {
  defineStateMachine,
  type StateMachineConfig,
  type TransitionMeta,
} from '@dsh-forge/lib-status-machine'
import { TASK_STATUSES, type TaskStatus } from '@dsh-forge/lib-api/labels'
import { InvalidTransitionError, type TransitionFace } from './errors.js'

export type { TransitionFace }

/**
 * 动作标识 = 入口标识（谁发起这次状态写入），闭集：域动词取函数名；工具取工具名；钩子取
 * 动作名（auto-block、auto-restore）。driver.pause 是循环驱动器对象上的方法，取「对象.方法」
 * 名——写入点在 host/loop/driver.ts 的 pause 方法体（方法体内留有含标识的注释锚）。
 */
export type TaskAction =
  | 'claimTask'
  | 'submitTask'
  | 'reconcileInterrupted'
  | 'unblockTask'
  | 'releaseClaimedTask'
  | 'reviseAndRequeue'
  | 'auto-block'
  | 'auto-restore'
  | 'driver.pause'
  | 'onRecurrenceEscalation'
  | 'restorePausedCards'
  | 'interruptedize'
  | 'rejectLanding'
  | 'reviewTaskAc'
  | 'transition_task'

/** 任务域边元数据（lib-status-machine 类型参数 M 的本域扩展——actions 挂在边上） */
export interface TaskEdgeMeta extends TransitionMeta {
  /** 走这条边的动作；无 actions 的边只表达可达性 */
  actions?: readonly TaskAction[]
}

/**
 * agent 面边表：全部程序写入。登记分两类——
 * 校验性登记（写入前经 assertActionAllowed 按「动作 + 目标」双键校验）：
 * - claimTask：pending / blocked / interrupted → in_progress
 * - submitTask：in_progress → completed / blocked；blocked → completed（裁决改判）
 * - reconcileInterrupted：in_progress → interrupted（启动对账）
 * - unblockTask：blocked → pending（不挂恢复钩子）
 * - releaseClaimedTask：in_progress → pending（spawn 未启动认领退回）
 * - reviseAndRequeue：in_progress / interrupted → pending（修订重排）
 * - auto-block：pending / suspended / interrupted → blocked（fix 链锁源；源已 blocked 时状态
 *   不变，不校验，自环不登记）
 * - auto-restore：blocked → pending（前置全满足的恢复钩子）
 * 标注性登记（经 transitionTask 按 human 面校验目标，源态由各自守卫或调用时序决定）：
 * - driver.pause / onRecurrenceEscalation：in_progress → suspended
 * - restorePausedCards：suspended → pending（resume 序）
 * - interruptedize：in_progress → interrupted（名义源态——函数自身只过滤终态）
 * - rejectLanding：completed → interrupted；reviewTaskAc：completed / skipped / rejected → interrupted
 */
const AGENT_STATES = {
  initial: 'pending',
  states: {
    pending: {
      targets: ['in_progress', 'blocked'],
      edges: {
        in_progress: { actions: ['claimTask'] },
        blocked: { actions: ['auto-block'] },
      },
    },
    in_progress: {
      targets: ['completed', 'blocked', 'interrupted', 'pending', 'suspended'],
      edges: {
        completed: { actions: ['submitTask'] },
        blocked: { actions: ['submitTask'] },
        interrupted: { actions: ['reconcileInterrupted', 'interruptedize'] },
        pending: { actions: ['releaseClaimedTask', 'reviseAndRequeue'] },
        suspended: { actions: ['driver.pause', 'onRecurrenceEscalation'] },
      },
    },
    blocked: {
      targets: ['completed', 'in_progress', 'pending'],
      edges: {
        completed: { actions: ['submitTask'] },
        in_progress: { actions: ['claimTask'] },
        pending: { actions: ['unblockTask', 'auto-restore'] },
      },
    },
    interrupted: {
      targets: ['in_progress', 'pending', 'blocked'],
      edges: {
        in_progress: { actions: ['claimTask'] },
        pending: { actions: ['reviseAndRequeue'] },
        blocked: { actions: ['auto-block'] },
      },
    },
    suspended: {
      targets: ['pending', 'blocked'],
      edges: {
        pending: { actions: ['restorePausedCards'] },
        blocked: { actions: ['auto-block'] },
      },
    },
    completed: {
      targets: ['interrupted'],
      edges: { interrupted: { actions: ['rejectLanding', 'reviewTaskAc'] } },
    },
    skipped: {
      targets: ['interrupted'],
      edges: { interrupted: { actions: ['reviewTaskAc'] } },
    },
    rejected: {
      targets: ['interrupted'],
      edges: { interrupted: { actions: ['reviewTaskAc'] } },
    },
  },
} as const satisfies StateMachineConfig<TaskStatus, TaskEdgeMeta>

const agentMachine = defineStateMachine<TaskStatus, TaskEdgeMeta>(AGENT_STATES)

/** agent 面边表只读投影（逐态 targets——由 agentMachine 派生，契约测试对读锚；禁第二实现） */
export const AGENT_TRANSITION_MATRIX: Readonly<
  Record<TaskStatus, readonly TaskStatus[]>
> = Object.freeze(
  Object.fromEntries(
    TASK_STATUSES.map((s) => [s, agentMachine.availableTransitions(s)]),
  ) as Record<TaskStatus, readonly TaskStatus[]>,
)

/**
 * 前置满足集（prerequisite ∈ {completed, skipped} ⟺ 满足；rejected 不满足——依赖路径死锁信号）。
 * 消费侧：恢复钩子全满足判据（transitionTask C3 + submitTask 同族）/ validate liveness / claim 守卫。
 */
export const SATISFYING_TASK_STATUSES: readonly TaskStatus[] = [
  'completed',
  'skipped',
]

/**
 * tool 面边表（task-tools-transition Goal #1——transition_task 的人工纠偏边集，按 spec 状态机图
 * 收窄；独立于 human（八态减自身）与 agent（全部程序写入）两面）：
 * - pending → suspended / blocked / skipped / rejected
 * - blocked → pending / skipped / rejected（刻意不提供 →suspended）
 * - suspended → pending / skipped / rejected（刻意不提供 →blocked）
 * - interrupted → pending / suspended / skipped / rejected（刻意不提供 →blocked）
 * - skipped → pending / rejected；rejected → pending
 * - in_progress → suspended / interrupted（入口标识 transition_task——实际由工具交给循环面
 *   执行、不经 face:"tool" 校验，属标注性登记）
 * - completed：无出边，也不是合法目标（完成只走 submit_task）；in_progress 不是合法目标
 * 每条边的动作恒 transition_task（host 内传 face:"tool" 的调用点只有该工具）。
 */
const TOOL_STATES = {
  initial: 'pending',
  states: {
    pending: {
      targets: ['suspended', 'blocked', 'skipped', 'rejected'],
      edges: {
        suspended: { actions: ['transition_task'] },
        blocked: { actions: ['transition_task'] },
        skipped: { actions: ['transition_task'] },
        rejected: { actions: ['transition_task'] },
      },
    },
    in_progress: {
      targets: ['suspended', 'interrupted'],
      edges: {
        suspended: { actions: ['transition_task'] },
        interrupted: { actions: ['transition_task'] },
      },
    },
    blocked: {
      targets: ['pending', 'skipped', 'rejected'],
      edges: {
        pending: { actions: ['transition_task'] },
        skipped: { actions: ['transition_task'] },
        rejected: { actions: ['transition_task'] },
      },
    },
    interrupted: {
      targets: ['pending', 'suspended', 'skipped', 'rejected'],
      edges: {
        pending: { actions: ['transition_task'] },
        suspended: { actions: ['transition_task'] },
        skipped: { actions: ['transition_task'] },
        rejected: { actions: ['transition_task'] },
      },
    },
    suspended: {
      targets: ['pending', 'skipped', 'rejected'],
      edges: {
        pending: { actions: ['transition_task'] },
        skipped: { actions: ['transition_task'] },
        rejected: { actions: ['transition_task'] },
      },
    },
    completed: { targets: [] },
    skipped: {
      targets: ['pending', 'rejected'],
      edges: {
        pending: { actions: ['transition_task'] },
        rejected: { actions: ['transition_task'] },
      },
    },
    rejected: {
      targets: ['pending'],
      edges: { pending: { actions: ['transition_task'] } },
    },
  },
} as const satisfies StateMachineConfig<TaskStatus, TaskEdgeMeta>

const toolMachine = defineStateMachine<TaskStatus, TaskEdgeMeta>(TOOL_STATES)

/** tool 面边表只读投影（逐态 targets——由 toolMachine 派生，契约测试对读锚；禁第二实现） */
export const TOOL_TRANSITION_MATRIX: Readonly<
  Record<TaskStatus, readonly TaskStatus[]>
> = Object.freeze(
  Object.fromEntries(
    TASK_STATUSES.map((s) => [s, toolMachine.availableTransitions(s)]),
  ) as Record<TaskStatus, readonly TaskStatus[]>,
)

/**
 * 目标态计算：
 * - human = 八态 − 当前态（菜单全列机械排除自身；行序 = TASK_STATUSES 序）
 * - agent / tool = 各面边表推导
 * 返回全新数组（纯函数——调用方改写不污染边表与后续计算）。
 */
export function transitionTargets(
  current: TaskStatus,
  face: TransitionFace,
): TaskStatus[] {
  // 展开复制：机器 targets 为冻结共享实例——沿用「返回全新数组，调用方改写不污染」契约
  if (face === 'agent') return [...agentMachine.availableTransitions(current)]
  if (face === 'tool') return [...toolMachine.availableTransitions(current)]
  return TASK_STATUSES.filter((s) => s !== current)
}

/**
 * 按目标的提前校验拒绝面：to ∉ transitionTargets(current, face) → ERR_INVALID_TRANSITION。
 * 消费侧：transitionTask 先验（human 面 = UI/RPC 与程序写入通道；tool 面 = transition_task
 * 非在飞径）。按「动作 + 目标」双键校验的写入点走 assertActionAllowed。
 */
export function assertTransitionAllowed(
  current: TaskStatus,
  to: TaskStatus,
  face: TransitionFace,
): void {
  const allowed = transitionTargets(current, face)
  if (!allowed.includes(to)) {
    throw new InvalidTransitionError({ current, to, face, allowed })
  }
}

/** 动作目标集：从 current 出发、actions 含该动作的 agent 面边的目标（全新数组） */
export function actionTargets(
  current: TaskStatus,
  action: TaskAction,
): TaskStatus[] {
  return agentMachine
    .availableTransitions(current)
    .filter((to) =>
      (agentMachine.edgeMeta(current, to)?.actions ?? []).includes(action),
    )
}

/**
 * 双键校验拒绝面（校验性登记的八个写入点）：边 (current → to) 存在且 actions 含 action 才放行，
 * 否则 ERR_INVALID_TRANSITION，data.allowed = 携带该动作的边的目标集。每条边只对声明了它的
 * 动作生效——并入新边不会放宽任何动词的来源态。
 */
export function assertActionAllowed(
  current: TaskStatus,
  to: TaskStatus,
  action: TaskAction,
): void {
  const allowed = actionTargets(current, action)
  if (!allowed.includes(to)) {
    throw new InvalidTransitionError({
      current,
      to,
      face: 'agent',
      allowed,
      action,
    })
  }
}

/**
 * 某状态下可执行的动作 = agent、tool 两面出边动作的并集（去重，保持边表声明序）。
 * 人工可达目标不在其列——由 transitionTargets(status, "human") 回答。
 */
export function operationsFor(status: TaskStatus): TaskAction[] {
  const out: TaskAction[] = []
  const push = (action: TaskAction): void => {
    if (!out.includes(action)) out.push(action)
  }
  for (const machine of [agentMachine, toolMachine]) {
    for (const to of machine.availableTransitions(status)) {
      for (const action of machine.edgeMeta(status, to)?.actions ?? [])
        push(action)
    }
  }
  return out
}

/**
 * 读边动作（agent / tool 面）：边不存在或未声明动作返回空数组。
 * 消费侧：契约测试逐边对读、报错提示按动作生成。
 */
export function edgeActions(
  face: 'agent' | 'tool',
  current: TaskStatus,
  to: TaskStatus,
): readonly TaskAction[] {
  const machine = face === 'agent' ? agentMachine : toolMachine
  return machine.edgeMeta(current, to)?.actions ?? []
}
