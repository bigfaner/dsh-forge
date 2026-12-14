// dispatch-core · spawn 契约（S1a 可拆卸壳分层——implementation-blueprint §3「spawn 契约」）。
// worker spawn 请求/句柄/绑定类型的结构化最小面：核心面、工具壳、in-process driver 真绑定
// 三方共享。真绑定 = spawn/in-process-driver.ts（装配注入 deps.spawn；单测注入桩）。
import type { ReasoningEffortLevel } from '@dsh-forge/lib-api/dto/forge'
import type { Agent } from '@deepseek-ai/dsh-agent'

/** worker spawn 请求（dispatchPrompt 全文 = worker 首条用户消息——零进本会话上下文） */
export interface SpawnWorkerRequest {
  /** 派发简报全文（人格段 + 三标签块——worker 角色唯一来源） */
  readonly prompt: string
  /** 派发 agent（exec.agent 透传——官方 Agent；驱动面派生 lineage/depth；缺席 = 装配异常） */
  readonly parent: Agent | undefined
  /** 取消信号（exec.signal 透传；缺省 = 新建——驱动面要求必填） */
  readonly signal: AbortSignal
  /**
   * 工具收窄面（expert-squad-forge 1.4 放宽——官方完整 ToolRestriction 的结构镜像：
   * @deepseek-ai/dsh-tools lib/types/index.d.ts:508 ToolRestriction {allow?, deny?}，
   * 语义 = allow（keep-only，仅保留名单）→ deny（remove，再移除名单）同体叠加；
   * 本插件 boundaries 白名单禁新增 @deepseek-ai import，故结构化声明 + 锚注释对齐。
   * allow = 路由档位宽度 ∪ 管线必备用具集（assemble.ts 单源派生）；deny = 既有矩阵收窄面。
   */
  readonly toolFilter: {
    readonly allow?: readonly string[]
    readonly deny?: readonly string[]
  }
  /** 默认 LLM（路由档位已配置才携带；缺省 = 回退父会话继承；effort 缺席 = default 档/兼容剥离） */
  readonly agentOptions?: {
    readonly provider: string
    readonly model: string
    readonly reasoningEffort?: ReasoningEffortLevel
  }
  /** 子会话标签（任务键 · 任务名——worker 子会话标题；用户裁决 2026-10-10：编号+名称） */
  readonly label?: string
  /**
   * worker persona（S2 分层承载——composePersona 产出，经上游
   * SubagentStartRequest.persona 落子会话 scoped 'deployment:persona-prefix' 段遮蔽部署
   * 人格；缺席 = 不携带键回退父会话人格。不进 dispatchPrompt——任务面/人格面分层保持）
   */
  readonly persona?: string
  /**
   * worker 会话 cwd 钉定检出（1.14 判例修复——worker 会话未钉定 worktree、提交落 main）：
   * loopSourced 派发携带发起循环的检出路径（LoopRecord.worktree），spawn 实现侧机械核销
   * 「worker 会话工作目录 = 发起循环的检出」——不依赖 spawn 时点环境 cwd。缺席（工具壳
   * 非 loopSourced 径）= 不携带键，行为零变化。
   */
  readonly workspaceCwd?: string
}

/**
 * worker 回合终止原因事实（bug d5c4a1fa 根治——子会话末条 turn/end reason 的结构化投影）：
 * 官方背书按 error.code 路由（Stable machine-routable failure class——never by parsing
 * message）。回合中途被限流打死时限流原文只在子会话 turn/end 事件里，output 文本判别必落空。
 * 结构化最小面（boundaries 白名单禁新增 @deepseek-ai import——不直接引用 SessionEvent 形）。
 */
export interface WorkerTurnEndReason {
  /** turn/end reason.kind（completed/aborted/blocked/error/max-tokens/…——merge-extensible） */
  readonly kind: string
  /** LlmFailure.code（稳定机读码，如 RATE_LIMIT——在场 = kind 为 error 的结构化失败） */
  readonly errorCode?: string
  /** LlmFailure.message（人话原文——判词与挂起原因的承载） */
  readonly errorMessage?: string
}

/** spawn 句柄（两段：start 发布即回——task-spawned 事件先于 worker 执行；result 阻塞至终态） */
export interface SpawnWorkerHandle {
  /** worker 子会话 id（对账锚——追溯三键闭环） */
  readonly workerSessionId: string
  /**
   * 终态（stopReason 非必要——结算以任务终态为准）；拒绝 = 基建故障（spawn 失败径）。
   * turnEndReason 缺席（键不携带）= 会话事件面不可读或无 turn/end——下游按无码处理，
   * 文本启发式兜底不变（bug d5c4a1fa fail-soft）。
   */
  readonly result: Promise<{
    readonly stopReason: string
    readonly output: string
    readonly turnEndReason?: WorkerTurnEndReason
  }>
  /** 收尾（幂等——取消剩余工作 + 静默） */
  dispose(): Promise<void>
}

/** spawn 面（真绑定 = spawn/in-process-driver.ts；单测注入桩） */
export type SpawnWorker = (
  request: SpawnWorkerRequest,
) => Promise<SpawnWorkerHandle>
