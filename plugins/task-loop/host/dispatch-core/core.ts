// dispatch-core · 派发核心（可拆卸壳分层——implementation-blueprint §3「dispatchCore」：
// dispatch_task 工具单体 execute 裂变的共享面）。主链 = claim → 组装 → spawn → 事件发射
// guard 机械 + spawn 契约 + 结算核；后台径 = jobs 包装的结算后置交付）。
//
// 增补：主链裂分为三段可组合阶段面——claimForDispatch /
// spawnClaimed / settleClaimed（implementation-blueprint §3 runRound 伪码「dispatchCore.claim /
// dispatchCore.spawn」的消费形状）。动因：循环驱动器要在 claim 与 spawn 之间插入领取通知、
// 在 spawn 与结算之间登记 in-flight（SpawnWorkerHandle 直持不经 jobs——decisions #14）——
// 单体主链无这些交错点。dispatchCore 本体 = 三段的顺序组合（工具壳外部行为零变化）；循环
// 驱动器（loop）逐段消费同一实现——guard 机械/组装/结算核单一来源零漂移（依赖方向
// 硬约束不变：核心面零 import 工具壳；循环面与工具壳同位于核之上）。
//
// 可拆卸壳设计（decisions #10/#18）：identity {sessionId, loopSourced} 与 guardKey 参数化——
// 工具壳填 exec 会话 id（guardKey = sessionId，行为与分层前逐字节等价）；循环驱动器填主会话
// 真实 id + loopSourced=true（claim 记录循环来源标记——S3 已落地：标记列 loop_sourced 随
// claim 写入）+ LoopInstanceId。adopt 定向领取同属 S3 落地面（忽略 links，循环逐个恢复
// earliest interrupted 的径）。
//
// 依赖方向硬约束：工具壳 → 核心面单向；核心面零 import 工具壳（tools/**）——文件边界即
// 工具壳下线边界。核心面对插件内共享基础设施的合法依赖：contracts / events/sink（事件发射
// 面——非工具壳）/ faces（结构化最小面类型——非工具壳）/ domain/tasks（任务域服务类型）。
import type {
  ForgePluginEvent,
  TaskProgressPhase,
  TriageDecidedPayload,
  TriageOutcomePayload,
} from '@dsh-forge/lib-api/dto/forge'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { emitToolError } from '../events/sink.js'
import type { ForgeEventSink } from '../events/sink.js'
import type {
  DispatchJobOutcome,
  DispatchJobsFace,
  ForgeDiagEmitFace,
  WorkerRouteProfile,
} from '../faces.js'
import { emitForgeDiag } from '../faces.js'
import type {
  ContainerRef,
  TaskCard,
  TaskRef,
  TaskSnapshot,
  TestBaselineBrief,
} from '../domain/tasks/types.js'
import type { TasksService } from '../domain/tasks/service.js'
import {
  deriveWorkerToolFilter,
  reconcileWorkerReasoning,
  registeredToolNamesOf,
  rememberWorkerSourceTask,
} from './assemble.js'
import {
  bumpSpawnFailures,
  clearSpawnFailures,
  HALTED_REASON,
  spawnFailureStuck,
} from './guard.js'
import { recurrenceEscalationGuard } from './claim.js'
import type {
  ModelingReportPresentFace,
  SameSeamRecurrenceFace,
} from './claim.js'
import {
  exclusiveScopedRejection,
  externalExclusivityGuard,
  hasExclusiveLoopSources,
} from './exclusivity.js'
import { poolOf, type PoolSnapshot } from './pool.js'
import type { DispatchCoreFailure, DispatchTaskResult } from './result.js'
import { disposeQuietly, settleWorkerRun } from './settle.js'
import type {
  HeadCommitResolver,
  SettleCheckpointsFace,
  SettleReportRecoveryDeps,
  SettleSettlementsFace,
} from './settle.js'
import type { CommitLandingVerifier } from './settle.js'
import { assertSpecGatesMet } from '../domain/tasks/spec-gate.js'
import type { SpecStatus } from '@dsh-forge/lib-api/plugin-events'
import type {
  SpawnWorker,
  SpawnWorkerHandle,
  WorkerTurnEndReason,
} from './spawn.js'

// ─────────────────────────── 核心面入参/依赖（参数化点） ───────────────────────────

/**
 * 派发核心入参（implementation-blueprint §3 DispatchCoreArgs——身份/guardKey 参数化点）。
 * 两消费者：工具壳（exec 会话 id + 工具参数直映射）与循环驱动器（主会话 id + loopSourced
 * + LoopInstanceId——三段阶段面接线）。
 */
export interface DispatchCoreArgs {
  /** 身份（两消费者均传真实会话 id；loopSourced = 循环来源标记——claim 记录 loop_sourced 持久
   * 痕迹的 S3 落地面：工具壳不携带（缺省无标记），循环驱动器恒 true） */
  readonly identity: {
    readonly sessionId: string
    readonly loopSourced: boolean
  }
  /** guard 键（工具壳 = 会话 id；循环 = LoopInstanceId——decisions #18 参数槽） */
  readonly guardKey: string
  /** 项目 id（claim/taskStats/queryTask/listTasks 路由键——壳侧 cwd 绑定解析产物 = projectKey） */
  readonly projectId: string
  /** 任务源限定认领（slug 容器限定盲选 + 无任务事件归属；缺席 = 全库就绪盲选） */
  readonly source?: ContainerRef
  /** adopt 定向领取（S3——循环恢复径：接管既有 in_progress/interrupted，忽略 session links；
   * 工具壳不携带——dispatch_task schema 零变化，循环驱动器传 listTasks 中断序首项） */
  readonly adopt?: TaskRef
  /**
   * e2e 红灯基线清单（改进7——循环入场基线门产出；透传 claimTask → dispatchPrompt
   * E2E_BASELINE_RED 行递达 worker。缺席 = 机制关闭，行为零变化）。
   */
  readonly e2eBaselineRedCases?: readonly string[]
  /**
   * 测试基线文档简报载荷（循环驱动器 claim 时对容器
   * 测试基线文档做存在性检查（docsRoot 锚定，stat/IO 故障与缺席同形 fail-soft）后的两形态
   * 合成结果；透传 claimTask → dispatchPrompt TEST_BASELINE 行递达 worker。本面零 IO 只
   * 透传（同 e2eBaselineRedCases 先例分工）。缺席 = 机制关闭，行为零变化。
   */
  readonly testBaseline?: TestBaselineBrief
  /**
   * 效度比对检出根（disc 效度戳——claim 透传 claimTask.checkoutRoot：worker/循环检出
   * worktree = 当前效度域取数锚。缺席 = 机制惰性不判，行为零变化）。
   */
  readonly checkoutRoot?: string
  /** 后台派发（工具壳 run_in_background 参数直映射——jobs 包装结算后置；循环不携带） */
  readonly runInBackground?: boolean
}

/** 派发核心 deps（任务域服务 + spawn 真绑定——结构兼容，装配零适配直传） */
export interface DispatchCoreDeps {
  /** 任务域服务（host/domain/tasks/service.ts 单一来源） */
  readonly tasks: TasksService
  /** 事件发射面（可选——缺席 = 零事件降级；单测桩免配） */
  readonly events?: ForgeEventSink
  /** 模型推理档位目录解析（可选——目录不可知 = 不判；组装面兼容收口消费） */
  readonly resolveModelReasoning?: (
    provider: string,
    model: string,
  ) => Promise<readonly string[] | undefined>
  /** dsh jobs 注册表收窄面（可选——缺席 = runInBackground 拒绝并提示，前台路径零变化） */
  readonly jobs?: DispatchJobsFace
  /** in-process driver spawn 真绑定（缺席 = 装配 bug：执行 fail-loud 拒） */
  readonly spawn: SpawnWorker
  /** 提交落点核验器（可选——缺席回落 gitCommitLanding 真核验；循环装配注入，单测桩） */
  readonly commitLanding?: CommitLandingVerifier
  /**
   * checkpoints 域服务结算侧消费面（可选——机械④ review-wave-N 修正波标记；装配断链
   * 修复经 loop.core 随驱动器 deps 透传结算核。缺席 = 机制惰性不判，行为零变化）
   */
  readonly checkpoints?: SettleCheckpointsFace
  /** 容器分支 HEAD 解析器（可选——机械④标记 base_commit_hash；缺席回落 gitHeadCommit 真解析） */
  readonly resolveHeadCommit?: HeadCommitResolver
  /**
   * 派发路由档位解析面（模块④——可选；按任务 expert 列现查 experts 服务产出
   * WorkerRouteProfile：expert = 档案命中（tools → allow 并集面、agentOptions → 路由）、
   * generic = 键缺席/档案缺席或禁用/experts 服务缺席兜底档（agentOptions 父继承）。缺席 =
   * 装配降级（generic 兜底档直落）。档案键坏 = 实现侧 fail-loud 抛错原样外抛（claim 期已
   * 同径 fail-loud）。消费点现查——检测结果永不缓存（AGENTS 1.6，faces.resolveWorkerProfile
   * 单源配方）。
   */
  readonly resolveWorkerProfile?: (
    expertKey?: string,
  ) => Promise<WorkerRouteProfile | undefined>
  /**
   * project bugs 服务在场现查缝（模块④ bug 三动词跨域条件段——调用期求值，检测结果禁止
   * 缓存；true = recordBug/resolveBug/getBug 并入 worker allow 管线必备）。缺席 = 三动词
   * 剔除 + diag warn 留痕。bugs 面取法改 project-ports 查询事件（serial 异步）——
   * 可同步可异步（消费点 await 后再判定，globalToolNames 同款 union 档）。
   */
  readonly bugsPresent?: () => boolean | Promise<boolean>
  /** 结算行读缝（v1 列面——submit 全语义载荷归 task_settlements 行；透传 settleWorkerRun） */
  readonly settlements?: SettleSettlementsFace
  /** 诊断发射缝（结算核 fail-soft 告警走 diag 面；透传 settleWorkerRun） */
  readonly diag?: ForgeDiagEmitFace
  /**
   * 全局工具注册名读取面（根因层 改接并集面——可选）：
   * 跨 preset 并集探针（contracts createUnionToolNamesProbe——global 视图 ∪ 逐 preset
   * acquireScope 租约内 scope 视图；无参 schemas 是 global 单层投影，官方工具全随
   * preset 装 preset scope 层，单层只剩子域名）。可同步可异步（acquireScope 是 async）。
   * worker toolFilter 求交基准 = 本面优先——parent 会话视图是作用域收窄面（专家委派
   * 会话 restrict 后仅剩档案工具域），对其求交会把管线必备静默剔除/守卫假阳性炸 spawn。
   * 缺席 = 回落 parent 探针（含金丝雀子域判定——单测/旧装配形态兼容）；global 读取失败
   * （undefined）同回落。
   */
  readonly globalToolNames?: () =>
    | readonly string[]
    | undefined
    | Promise<readonly string[] | undefined>
  /**
   * 台账 recurrence 候选只读检索面（同缝拦截——可选，跨容器
   * 口径归域层；缺席/异常 = 守卫降级放行，行为零变化）。结构兼容域层 注入形。
   */
  readonly findRecurrenceCandidates?: SameSeamRecurrenceFace
  /**
   * 卷宗建模报告在场探测面（「待建模」解除判据——注入可替换，缺席 = 报告不在场；
   * 旁挂回收落卷后守卫现算即放行）
   */
  readonly modelingReportPresent?: ModelingReportPresentFace
  /**
   * spec 状态现查缝（缺口三 跨 spec 硬前置门——claim 前核验任务 context
   * spec_gate 声明；缺席 = 门降级不判行为零变化）。production = forge/spec-anchor-query
   * serial 现查（cwd 经 resolveWsPath 解析，AGENTS 1.6 现查不缓存）。
   */
  readonly specStatusOf?: (
    projectKey: string,
    specSlug: string,
  ) => Promise<SpecStatus | undefined>
  /**
   * AC7 结算旁挂回收缝（success 结算后置钩子：运行时任务
   * 目录顶层 .md 报告复制进 specs 卷宗 issues/<localId>/（.forge/specs/<slug>/——
   * proposals 旧轨已退役）；resolveDir 闭包注入，fail-soft。
   * 缺席 = 机制惰性不判，行为零变化）
   */
  readonly reportRecovery?: SettleReportRecoveryDeps
}

/** 派发核心 per-call 执行上下文（工具壳 exec 面提取产物——核心面零触达 ToolExecFace） */
export interface DispatchCoreExec {
  /** tool-error 归属共享槽（壳失败回调读——claim 前 = source 对/_pool；claim 后 = 任务容器；
   * 核心面自持写入，壳零感知内部序） */
  readonly attribution: { slug?: string }
  /** worker spawn parent（exec.agent 透传——官方 Agent；驱动面派生 lineage/depth；缺席 = 装配异常） */
  readonly parent: Agent | undefined
  /** 取消信号（exec.signal 透传；undefined = 核心新建兜底——驱动面要求必填） */
  readonly signal: AbortSignal | undefined
  /** tool-error 留档动词名（工具壳 = 'dispatch_task'；循环 = 'run-dag-tasks'） */
  readonly verb: string
}

/** dispatchTask 事件载荷面（emit 局部闭包的类型索引——contracts ForgePluginEvent 判别联合的本动词子集；
 * triage 两台账事件入映射——循环驱动器发射点 typed 复用同一 emit 面） */
interface DispatchEventPayloads {
  'task-claimed': { taskKey: string; taskType: string; dispatchDigest: string }
  'task-spawned': {
    taskKey: string
    workerSessionId: string
    toolFilter: readonly string[]
    model: string
  }
  'task-progress': { taskKey: string; phase: TaskProgressPhase; ts: number }
  'task-worker-done': {
    taskKey: string
    workerSessionId: string
    outcome: 'success' | 'blocked'
    durationMs: number
  }
  'no-ready-task': { contextSlug?: string }
  'triage-decided': TriageDecidedPayload
  'triage-outcome': TriageOutcomePayload
}

// ─────────────────────────── 阶段面共享（作用域 + 闭包——三段与主链单一实现） ───────────────────────────

/** halted 结果形状（guard 粘住——DispatchTaskResult 同名分支的结构子集） */
export interface HaltedOutcome {
  readonly kind: 'halted'
  readonly reason: string
}

/**
 * 阶段作用域（三段阶段面的共享键组——主链 = args 投影；循环每轮组装一次逐段透传同一值：
 * sessionId = 主会话真实 id（事件信封/tool-error 归属）、guardKey = LoopInstanceId（防线
 * 粘性载体）、source = 任务源（池快照口径 + no-task 事件归属））。
 */
export interface DispatchChainScope {
  readonly sessionId: string
  readonly projectId: string
  readonly guardKey: string
  readonly source?: ContainerRef
}

/** DispatchCoreArgs → 阶段作用域（主链组合的投影点） */
function scopeOfArgs(args: DispatchCoreArgs): DispatchChainScope {
  return {
    sessionId: args.identity.sessionId,
    projectId: args.projectId,
    guardKey: args.guardKey,
    ...(args.source !== undefined ? { source: args.source } : {}),
  }
}

/** 阶段共享闭包（emit/poolRead/spawnFailed——主链与三段阶段面同源，零漂移） */
interface ChainClosures {
  readonly emit: <K extends keyof DispatchEventPayloads>(
    type: K,
    slug: string,
    payload: DispatchEventPayloads[K],
  ) => void
  readonly poolRead: () => Promise<PoolSnapshot>
  /**
   * spawn 失败防线：guard 计数 +1（guardKey 键）→ ≥3 halted 粘住 + tool-error 留档；否则
   * ERR_SPAWN_FAILED 失败 DTO（人话 + 指引）。guard:false = 仅组同形 DTO（循环结算失败
   * 径专用——worker 异常终止属执行受阻非 spawn 机制故障，bounded 重试阶梯归循环自有计数，
   * 不进防线不发射 tool-error；缺省 guard 计数 = 工具壳行为零变化）。
   */
  readonly spawnFailed: (
    slug: string,
    taskKey: string,
    cause: Error,
    options?: {
      readonly guard?: boolean
      readonly noSettlement?: boolean
      /** worker 回合终止事实（无结算失败径透传；缺席 = 键不携带） */
      readonly stopReason?: string
      readonly turnEndReason?: WorkerTurnEndReason
    },
  ) => DispatchCoreFailure | HaltedOutcome
}

/** 池快照现读闭包（口径分流：scoped 调用 = slug 容器四计数，
 * no-task 判词与快照消费同口径；非 scoped = 全池，缺省行为零变化） */
function poolReadOf(
  deps: DispatchCoreDeps,
  scope: DispatchChainScope,
): () => Promise<PoolSnapshot> {
  return async () =>
    poolOf(
      await deps.tasks.taskStats({
        projectKey: scope.projectId,
        ...(scope.source !== undefined ? { slug: scope.source.slug } : {}),
      }),
    )
}

/** 归属槽初始化（claim 前 = source 对/_pool——幂等重复写无害） */
function initAttribution(exec: DispatchCoreExec, source?: ContainerRef): void {
  exec.attribution.slug = source?.slug ?? '_pool'
}

/** 阶段共享闭包组装（sessionId = scope.sessionId——事件信封与 tool-error 归属键） */
function chainClosuresOf(
  deps: DispatchCoreDeps,
  exec: DispatchCoreExec,
  scope: DispatchChainScope,
): ChainClosures {
  const emit = <K extends keyof DispatchEventPayloads>(
    type: K,
    slug: string,
    payload: DispatchEventPayloads[K],
  ): void => {
    if (deps.events === undefined) return
    deps.events.emit({
      ts: Date.now(),
      sessionId: scope.sessionId,
      slug,
      type,
      payload,
    } as ForgePluginEvent)
  }
  const failureDto = (
    taskKey: string,
    message: string,
    category?: 'ended-without-settlement',
    facts?: {
      readonly stopReason?: string
      readonly turnEndReason?: WorkerTurnEndReason
    },
  ): DispatchCoreFailure => ({
    ok: false,
    code: 'ERR_SPAWN_FAILED',
    ...(category !== undefined ? { category } : {}),
    ...(facts?.stopReason !== undefined
      ? { stopReason: facts.stopReason }
      : {}),
    ...(facts?.turnEndReason !== undefined
      ? { turnEndReason: facts.turnEndReason }
      : {}),
    message,
    violations: [
      `retry: call dispatch_task again to re-enter ${taskKey} (in_progress idempotent re-claim, briefing re-synthesized)`,
      'or move the task manually via the human transition channel if the environment is broken',
    ],
  })
  return {
    emit,
    poolRead: poolReadOf(deps, scope),
    spawnFailed: (slug, taskKey, cause, options) => {
      const detail = cause.message
      // 分桶：跑完未结算（协议违约）不得冠 spawn-failed 类别词——曾缺陷教训：正常收官被读成 spawn 阶段崩溃。
      // 正常收官被读成 spawn 阶段崩溃。
      const noSettlement = options?.noSettlement === true
      const facts = {
        ...(options?.stopReason !== undefined
          ? { stopReason: options.stopReason }
          : {}),
        ...(options?.turnEndReason !== undefined
          ? { turnEndReason: options.turnEndReason }
          : {}),
      }
      const message = noSettlement
        ? `worker finished without submitTask for ${taskKey} (ended-without-settlement — protocol violation, not a spawn failure): ${detail}`
        : `worker spawn failed for ${taskKey}: ${detail}`
      if (options?.guard === false) {
        return failureDto(
          taskKey,
          message,
          noSettlement ? 'ended-without-settlement' : undefined,
          facts,
        )
      }
      const { stuck } = bumpSpawnFailures(scope.guardKey, taskKey, cause)
      emitToolError(deps.events, scope.sessionId, slug, exec.verb, {
        ok: false,
        code: 'ERR_SPAWN_FAILED',
        message,
        violations: [],
      })
      if (stuck) return { kind: 'halted', reason: HALTED_REASON }
      return failureDto(
        taskKey,
        message,
        noSettlement ? 'ended-without-settlement' : undefined,
        facts,
      )
    },
  }
}

// ─────────────────────────── 后继任务活性判定 ───────────────────────────

/**
 * 活的后继任务判定（blocked 静默边界——循环 driver blocked 结算径消费）：后继 = sourceTask
 * 挂接该任务的派生 fix/继任卡；活 = pending/in_progress/interrupted（interrupted 在场 = 上轮
 * stop 真化的 fix 待 adopt 恢复——计入活后继，源任务不误入无进展硬停/triage 重复建 fix），
 * 或 blocked 且其自有后继递归存在活者。
 * rejected/skipped/completed = 断链（不展开）。容器内单次 listTasks 现读 + 内存遍历（visited
 * 防环——fix 链深 ≤6 结构性有界，visited 仅防御性兜底）。返回首个活后继卡（ref 键载体）；
 * 无活后继 = undefined（调用方退化为现状问询径）。
 */
export async function findLiveSuccessor(
  tasks: TasksService,
  projectId: string,
  source: ContainerRef,
  task: TaskRef,
): Promise<TaskCard | undefined> {
  const cards = await tasks.listTasks({
    projectKey: projectId,
    slug: source.slug,
  })
  const successorsOf = (ref: TaskRef): TaskCard[] =>
    cards.filter(
      (card) =>
        card.sourceTask !== undefined &&
        card.sourceTask.slug === ref.slug &&
        card.sourceTask.localId === ref.localId,
    )
  const seen = new Set([`${task.slug}/${task.localId}`])
  const stack = [...successorsOf(task)]
  while (stack.length > 0) {
    const card = stack.pop() as TaskCard
    const key = `${card.slug}/${card.localId}`
    if (seen.has(key)) continue
    seen.add(key)
    if (
      card.taskStatus === 'pending' ||
      card.taskStatus === 'in_progress' ||
      card.taskStatus === 'interrupted'
    )
      return card
    if (card.taskStatus === 'blocked')
      stack.push(...successorsOf({ slug: card.slug, localId: card.localId }))
  }
  return undefined
}

// ─────────────────────────── 阶段一：claim（守卫 + 领取 + 事件） ───────────────────────────

/** claim 阶段产出（claimed——组装/spawn/结算所需全量：任务行 + 简报指纹 + 重入标识 + 全文） */
export interface ClaimedDispatch {
  readonly kind: 'claimed'
  readonly task: TaskSnapshot
  /** claim 简报指纹（task_records.claim 行双记同值） */
  readonly digest: string
  /** in_progress 幂等重入 = true */
  readonly reclaimed: boolean
  /** 派发简报全文（人格段 + 三标签块——worker 首条用户消息，零进调用方上下文） */
  readonly dispatchPrompt: string
  /** worker agent 级 persona（claim 合成——S2a 组成矩阵；spawn 链透传落子会话 system 面） */
  readonly persona: string
  /** claim 链解析出的执行专家键（loop-card-task-context——驱动器 forge/progress 发射点填充；缺席 = 未用类型） */
  readonly expertKey?: string
}

/** claim 阶段返回（claimed / no-task 附池快照 / halted 入口粘住 / escalation-required 同缝拦截） */
export type ClaimStageResult =
  | ClaimedDispatch
  | { readonly kind: 'no-task'; readonly pool: PoolSnapshot }
  | HaltedOutcome
  | {
      /** 同缝拦截软拒绝（任务已领置 in_progress——消费方转 escalation 处置不留孤儿） */
      readonly kind: 'escalation-required'
      readonly task: TaskSnapshot
      readonly failure: DispatchCoreFailure
      /** 命中家族链（bug_id 时间序）与同缝计数（escalation 载荷证据指针） */
      readonly chain: readonly string[]
      readonly count: number
    }

/**
 * 阶段一·claim（主链第 1 步的共享面）：归属槽初始化 → halted 入口粘住检查（粘住键不再
 * claim：防再领任务弃置 in_progress）→ claimTask（守卫 + 就绪选择 + 幂等重入 + dispatchPrompt
 * 合成 + S3 adopt/loopSourced 透传）→ no-task 出口（池快照 + no-ready-task 事件）→
 * task-claimed 事件。组装/spawn 属阶段二（spawnClaimed）——循环在两段之间插入领取通知。
 */
export async function claimForDispatch(
  deps: DispatchCoreDeps,
  exec: DispatchCoreExec,
  args: DispatchCoreArgs,
): Promise<ClaimStageResult> {
  const scope = scopeOfArgs(args)
  initAttribution(exec, args.source)
  const { emit, poolRead } = chainClosuresOf(deps, exec, scope)

  // 循环独占守卫（外部消费者专用——循环自身 loopSourced claim 豁免，decisions #18 身份
  // 参数化的豁免键）：① 显式 slug 径 = claim 前即拒（源本身独占，与池态无关——不触池不领
  // 任务）；② 盲选径 = 守卫回调随 claimTask 进核（目标解析命中活循环任务源行即抛，单事务
  // 回滚零状态残留）。抛错跨面传导：本面零捕获 → 工具壳 callToolFace 按 code 转失败 DTO。
  const external = args.identity.loopSourced !== true
  if (external && args.source !== undefined) {
    const rejection = exclusiveScopedRejection(args.source)
    if (rejection !== undefined) throw rejection
  }
  const exclusivityGuard =
    external && hasExclusiveLoopSources()
      ? externalExclusivityGuard()
      : undefined

  // 跨 spec 硬前置门（缺口三——claimTask 目标解析后事务前异步现查；抛错 = claim 整体
  // 拒绝零状态残留，任务保持 pending）：context spec_gate 声明逐条核验。缝缺席 = 门
  // 降级不判（行为零变化——AGENTS §7 降级留痕由 spec-gate 核内 warn 承担）。
  const specGate =
    deps.specStatusOf === undefined
      ? undefined
      : async (target: {
          readonly slug: string
          readonly localId: string
          readonly context: Readonly<Record<string, string>>
        }): Promise<void> => {
          await assertSpecGatesMet(
            target.context,
            (specSlug) => deps.specStatusOf!(scope.projectId, specSlug),
            deps.diag === undefined
              ? undefined
              : (payload) => emitForgeDiag(deps.diag, payload),
          )
        }

  // halted 粘住（入口检查——粘住键不再 claim：防再领任务弃置 in_progress）
  if (spawnFailureStuck(args.guardKey)) {
    return { kind: 'halted', reason: HALTED_REASON }
  }

  // claimTask（域层 API）：守卫 + 就绪选择 + 幂等重入 + dispatchPrompt 合成
  // （slug 在场 = 任务源限定盲选；缺席 = 全库——缺省行为零变化。
  // S3 落地：identity.loopSourced → claim 记录循环来源标记；adopt → 定向领取（忽略
  // links——工具壳两参数均不携带，schema 与外部语义零变化）。exclusivityGuard →
  // 循环独占守卫（仅外部 claim 携带——盲选径拒绝面）。）
  const claimed = await deps.tasks.claimTask({
    projectKey: scope.projectId,
    sessionId: scope.sessionId,
    ...(args.source !== undefined ? { source: args.source } : {}),
    ...(args.adopt !== undefined ? { adopt: args.adopt } : {}),
    ...(args.identity.loopSourced ? { loopSourced: true } : {}),
    ...(args.e2eBaselineRedCases !== undefined
      ? { e2eBaselineRedCases: args.e2eBaselineRedCases }
      : {}),
    ...(args.testBaseline !== undefined
      ? { testBaseline: args.testBaseline }
      : {}),
    ...(args.checkoutRoot !== undefined
      ? { checkoutRoot: args.checkoutRoot }
      : {}),
    ...(exclusivityGuard !== undefined ? { exclusivityGuard } : {}),
    ...(specGate !== undefined ? { specGate } : {}),
  })
  const task = claimed.task
  if (task === null) {
    // Z1 出口：no-ready-task 事件（slug 任务源归属——载荷 contextSlug = 容器 slug；
    // 缺席回落 _pool 兜底）+ 池快照现读（scoped = 容器口径）
    const pool = await poolRead()
    emit(
      'no-ready-task',
      scope.source?.slug ?? '_pool',
      scope.source !== undefined ? { contextSlug: scope.source.slug } : {},
    )
    return { kind: 'no-task', pool }
  }
  // 同缝拦截守卫（claim/dispatch 守卫软拒绝：claim 后 spawn
  // 前的派发前置现算。拒绝 = 派发不发生，claim 事件不发射；任务留 in_progress 交消费方
  // 处置——循环驱动器转 escalation 挂起，工具壳走幂等重入径）
  const escalation = await recurrenceEscalationGuard({
    projectId: scope.projectId,
    task,
    findRecurrenceCandidates: deps.findRecurrenceCandidates,
    modelingReportPresent: deps.modelingReportPresent,
    diag: deps.diag, // 降级径留痕（AGENTS §7——face 缺席/台账读故障 emit）
  })
  if (escalation !== undefined) {
    return {
      kind: 'escalation-required',
      task,
      failure: escalation.failure,
      chain: escalation.chain,
      count: escalation.count,
    }
  }
  const taskKey = `${task.slug}/${task.localId}`
  exec.attribution.slug = task.slug
  emit('task-claimed', task.slug, {
    taskKey,
    taskType: task.expert ?? task.taskType, // 类型标签位口径——有 expert 取 expert 键
    dispatchDigest: claimed.digest, // 双记：task_records.claim 行同值
  })
  return {
    kind: 'claimed',
    task,
    digest: claimed.digest,
    reclaimed: claimed.reclaimed,
    dispatchPrompt: claimed.dispatchPrompt,
    persona: claimed.persona,
    ...(claimed.expertKey !== undefined
      ? { expertKey: claimed.expertKey }
      : {}),
  }
}

/**
 * 子会话 restrict 未知名清单解析（第一半——指向性报错）：上游 restrict 的
 * unknown loud 校验报文形如 `tools.restrict names unknown global tools "a", "b"; known
 * global tools: ...`（dsh-tools lib/index.js restrict 拆一切窗口）。命中即摘出引号名表
 * （= allow 里不在子会话可限制集内的名字）；非 restrict 报错 无名可摘 = undefined。
 */
function unknownToolNamesFromRestrictError(
  message: string,
): readonly string[] | undefined {
  if (
    !message.includes('tools.restrict()') ||
    !message.includes('unknown global tool')
  )
    return undefined
  const listed = message.slice(0, message.indexOf('; known global tools'))
  const names = [...listed.matchAll(/"([^"]+)"/g)].map((m) => m[1]!)
  return names.length > 0 ? names : undefined
}

/**
 * restrict 作用域缺工具的指向性报错包装（第一半）：spawn 抛 unknown 时在
 * 原始报错后追加——当前会话子会话工具作用域缺哪些工具名（restrict 报文可解析 = 精确
 * 名表；否则回落 allow 全表）+ 一句可行动提示。非 restrict 类错误原样返回零变化。
 */
function enrichRestrictScopeFailure(
  cause: Error,
  allow: readonly string[] | undefined,
): Error {
  const message = cause.message
  const missing =
    unknownToolNamesFromRestrictError(message) ??
    (message.includes('tools.restrict()') ? allow : undefined)
  if (missing === undefined || missing.length === 0) return cause
  const hint =
    `worker tool filter allow contains ${missing.length} tool name(s) not available in this session's ` +
    `subagent tool scope: [${missing.join(', ')}] — these tools are not restrictable in the current session's ` +
    `subagent scope (the session's tool scope lacks them). Action: re-dispatch from a session whose tool ` +
    `scope includes them (e.g. the main session), or narrow the worker tool filter to the session's ` +
    `restrictable tool set.`
  return new Error(`${message} ${hint}`)
}

/**
 * spawn 未启动认领退回（第二半）：spawnClaimed 失败径（worker 未真正启动）
 * 把认领退回 pending 可重领。releaseClaim 缺席/抛错 = fail-soft（退回失败不遮蔽原失败
 * DTO——防线照常计数，任务留 in_progress 走幂等重入旧径）。
 */
async function releaseClaimQuietly(
  deps: DispatchCoreDeps,
  scope: DispatchChainScope,
  task: { readonly slug: string; readonly localId: string },
  cause: Error,
): Promise<void> {
  const detail = cause.message
  try {
    await deps.tasks.releaseClaim({
      projectKey: scope.projectId,
      sessionId: scope.sessionId,
      taskRef: { slug: task.slug, localId: task.localId },
      reason: `worker spawn failed (worker never started): ${detail.slice(0, 200)}`,
    })
  } catch {
    // 退回失败 fail-soft（旧 stub 域写故障——不遮蔽 spawn 失败主因）
  }
}

// ─────────────────────────── 阶段二：spawn（组装 + spawn + 事件） ───────────────────────────

/** spawn 阶段返回（ok = 句柄直持——发布即回，result 阻塞至终态；失败 = 防线 DTO 或 halted） */
export type SpawnStageResult =
  | {
      readonly ok: true
      readonly handle: SpawnWorkerHandle
      readonly spawnStartedAt: number
    }
  | {
      readonly ok: false
      readonly failure: DispatchCoreFailure | HaltedOutcome
    }

/**
 * 阶段二·spawn（主链第 2~3 步的共享面）：组装（taskType + 路由档位 → 收窄矩阵 → toolFilter；
 * 路由 agentOptions → 兼容收口——组装面异常向上抛与主链同径）→ driver in-process spawn
 * （阻塞；start 拒绝 = 基建故障 → 防线计数）→ task-spawned 事件。循环消费形状：spawn 即回
 * （毫秒级）——句柄直持登记 in-flight 后再 await 结算（阶段三）。options.signal = 覆盖信号
 * （主链后台径传 job 专属 controller.signal；缺席 = exec.signal ?? 新建兜底——前台径 SC-C
 * 行为零变化）。
 */
export async function spawnClaimed(
  deps: DispatchCoreDeps,
  exec: DispatchCoreExec,
  claimed: ClaimedDispatch,
  options: {
    readonly scope: DispatchChainScope
    readonly signal?: AbortSignal
    readonly workspaceCwd?: string
  },
): Promise<SpawnStageResult> {
  const task = claimed.task
  const taskKey = `${task.slug}/${task.localId}`
  const { emit, spawnFailed } = chainClosuresOf(deps, exec, options.scope)

  // 组装：taskType + 路由档位 → 收窄矩阵 → toolFilter；路由 agentOptions → 兼容收口；
  // taskType+complexity → worker persona（S2 分层承载——不进 dispatchPrompt）。
  // 模块④路由：resolveWorkerProfile 每次派发现查 experts（AGENTS 1.6 永不缓存），缺席 =
  // generic 兜底档直落。组装守卫与投影缝抛错折入 spawnFailed 防线 DTO，
  // 不穿透调用方裸炸循环孤儿化 claim。
  let toolFilter: ReturnType<typeof deriveWorkerToolFilter>
  let agentOptions: Awaited<ReturnType<typeof reconcileWorkerReasoning>>
  try {
    const route = (await deps.resolveWorkerProfile?.(claimed.expertKey)) ?? {
      kind: 'generic' as const,
    }
    // toolFilter 与真机注册面求交：求交基准 = 跨 preset 并集探针优先
    // （deps.globalToolNames 异步取数），缺席/读取失败回落 parent 探针（含金丝雀子域判定）。
    // 档案 allow 携带平台禁用 shell 名时按平台确定性兜底（win32 → pwsh 其余 → bash）。
    const registered =
      (await deps.globalToolNames?.()) ?? registeredToolNamesOf(exec.parent)
    // bug 三动词跨域条件段：deps.bugsPresent 在场现查（查询缝——可异步，await 后再判定；
    // 结果以同步闭包回传 deriveWorkerToolFilter 现查选项——单次派发内单点求值，不跨段缓存）。
    const bugsPresent = (await deps.bugsPresent?.()) === true
    toolFilter = deriveWorkerToolFilter(route, registered, process.platform, {
      ...(deps.bugsPresent !== undefined
        ? { bugsPresent: () => bugsPresent }
        : {}),
      ...(deps.diag !== undefined ? { diag: deps.diag } : {}),
      projectId: options.scope.projectId,
    })
    // persona 由 claim 阶段合成（S2a 组成矩阵）——此处仅透传
    agentOptions = await reconcileWorkerReasoning(
      route.agentOptions,
      deps.resolveModelReasoning,
    )
  } catch (cause) {
    await releaseClaimQuietly(
      deps,
      options.scope,
      task,
      cause instanceof Error ? cause : new Error(String(cause)),
    )
    return {
      ok: false,
      failure: spawnFailed(
        task.slug,
        taskKey,
        cause instanceof Error ? cause : new Error(String(cause)),
      ),
    }
  }

  // driver in-process spawn（阻塞）——start 拒绝 = 基建故障（防线计数）
  const spawnStartedAt = Date.now()
  let handle: SpawnWorkerHandle
  try {
    handle = await deps.spawn({
      prompt: claimed.dispatchPrompt, // 全文直达 worker——零进本会话上下文
      parent: exec.parent,
      signal: options.signal ?? exec.signal ?? new AbortController().signal,
      toolFilter,
      ...(agentOptions !== undefined ? { agentOptions } : {}),
      persona: claimed.persona, // 人格面（agent 级，claim 合成）——与 prompt 任务面分层承载（S2）
      label: `${taskKey} · ${task.title}`,
      // cwd 钉定（曾缺陷）：loopSourced 径携带发起循环检出——spawn 实现侧机械核销
      ...(options.workspaceCwd !== undefined
        ? { workspaceCwd: options.workspaceCwd }
        : {}),
    })
  } catch (cause) {
    // 两半：restrict unknown → 指向性报错（缺名清单 + 行动提示）；
    // worker 未真正启动 → 认领退回可重领（既有幂等重入径的 halt 后悬死修正——
    // worker 已启动后的失败归阶段三 settle 径，不经此处）。
    const enriched = enrichRestrictScopeFailure(
      cause instanceof Error ? cause : new Error(String(cause)),
      toolFilter.allow,
    )
    await releaseClaimQuietly(deps, options.scope, task, enriched)
    return { ok: false, failure: spawnFailed(task.slug, taskKey, enriched) }
  }
  // 来源任务登记（fix-bug——recordBug 的 source_task_id 派发上下文注入源；结算核注销）
  rememberWorkerSourceTask(handle.workerSessionId, task.taskId)
  // spawn 审计（执行会话事实诞生即入库——verb='spawn'，session_id = worker 子会话；
  // UI ⟞ 打开链的库侧单源，进行中任务不再依赖账本父反查启发式）。fail-soft：审计行
  // 缺席仅损失库侧精确解析（UI 兜底径仍在），不阻派发主链。
  try {
    await deps.tasks.recordSpawn({
      projectKey: options.scope.projectId,
      taskId: task.taskId,
      sessionId: handle.workerSessionId,
    })
  } catch {
    // fail-soft（同上——库写失败不外溢）
  }
  emit('task-spawned', task.slug, {
    taskKey,
    workerSessionId: handle.workerSessionId,
    toolFilter: toolFilter.deny,
    model: agentOptions?.model ?? 'inherit', // 未配置 = 父会话继承（无显式值可记）
  })
  return { ok: true, handle, spawnStartedAt }
}

// ─────────────────────────── 阶段三：settle（结算 + 防线清零 + 事件） ───────────────────────────

/** settle 阶段入参（claimed + 句柄 + 防线键 + 循环停止信号/自有阶梯开关——两可选位循环专用） */
export interface SettleStageInput {
  readonly scope: DispatchChainScope
  readonly claimed: ClaimedDispatch
  readonly handle: SpawnWorkerHandle
  /** spawn 起点（durationMs 基准——spawnClaimed 产物透传） */
  readonly spawnStartedAt: number
  /**
   * 循环停止信号（abort = 主动终态：结算失败按 killed 分类返回，零 bump 零
   * tool-error；停止叙事与 in-flight 真化 interrupted 归循环 stop 面。工具壳不携带——
   * 前台取消行为零变化）。
   */
  readonly killSignal?: AbortSignal
  /**
   * false = 结算失败不进防线计数、不发射 tool-error（循环径——worker 异常终止属执行
   * 受阻非 spawn 机制故障，bounded 重试阶梯归循环自有计数；缺省 true = 工具壳行为零变化。
   * 结算成功径恒清零防线 streak——两形态一致）。
   */
  readonly guardOnFailure?: boolean
  /**
   * 容器检出路径（cwd 钉定收口——循环径透传 LoopRecord.worktree）：success 结算核验
   * 提交落点；缺席（工具壳）= 不核验，行为零变化。
   */
  readonly worktreeCwd?: string
  /**
   * 本项目文档根绝对路径（<工作区根>/.forge/docs——循环径透传 LoopRecord.docsRoot）：纯文档
   * 跨分支特例的归属判据锚（resolve 绝对路径核验包含，他项目 .forge/docs 不命中）；缺席 =
   * 回落 '.forge/docs/' 前缀判据（fail-soft——工具壳行为零变化）。
   */
  readonly docsRoot?: string
  /**
   * 本轮 claim 简报红灯清单（改进7——欠账卡文案与简报行真实存在性一致的判据）：
   * 在场且非空 = 欠账卡指示「比对 E2E_BASELINE_RED 行」；缺席/空 = 兜底文案。
   */
  readonly e2eBaselineRedCases?: readonly string[]
}

/** settle 阶段返回（DispatchTaskResult 的 spawned/失败/halted 三分支 + killed——killed 仅
 * killSignal 在场可达，主链无 killSignal 恒不出现；landing-rejected 仅落点核验失败可达——
 * 显式处置判词交循环挂起升级，零防线计数） */
export type SettleStageResult =
  | DispatchTaskResult
  | { readonly kind: 'killed' }
  | { readonly kind: 'landing-rejected'; readonly reason: string }

/**
 * 阶段三·settle（主链前台第 4~5 步的共享面）：结算核（await handle.result → dispose →
 * queryTask 只读结算读 → settled/failed 判定）→ 成功：防线清零 + worker-done 事件 +
 * spawned 分支；失败：killSignal.aborted → killed（停止径零 bump）；guardOnFailure=false →
 * 同形 DTO 零 bump（循环自有阶梯）；否则防线计数 + tool-error 留档（≥3 粘住由下一次
 * claim 入口检查兑现）。
 */
export async function settleClaimed(
  deps: DispatchCoreDeps,
  exec: DispatchCoreExec,
  input: SettleStageInput,
): Promise<SettleStageResult> {
  const { scope, claimed, handle, spawnStartedAt } = input
  const task = claimed.task
  const taskKey = `${task.slug}/${task.localId}`
  const { emit, spawnFailed } = chainClosuresOf(deps, exec, scope)

  const settlement = await settleWorkerRun(deps, {
    projectId: scope.projectId,
    task,
    digest: claimed.digest,
    handle,
    spawnStartedAt,
    ...(scope.source !== undefined ? { poolSource: scope.source } : {}),
    ...(input.worktreeCwd !== undefined
      ? { worktreeCwd: input.worktreeCwd }
      : {}),
    ...(input.docsRoot !== undefined ? { docsRoot: input.docsRoot } : {}),
    ...(input.e2eBaselineRedCases !== undefined
      ? { e2eBaselineRedCases: input.e2eBaselineRedCases }
      : {}),
    ...(deps.reportRecovery !== undefined
      ? { reportRecovery: deps.reportRecovery }
      : {}),
  })
  if (settlement.case === 'settled') {
    // 成功即清零 + worker-done 事件 + spawned 分支（池快照附载）
    clearSpawnFailures(scope.guardKey)
    emit('task-worker-done', task.slug, {
      taskKey,
      workerSessionId: handle.workerSessionId,
      outcome: settlement.result.outcome,
      durationMs: settlement.durationMs,
    })
    return { kind: 'spawned', ...settlement.result }
  }
  // 循环停止径（abort 中止——kill taxonomy：不进防线计数不发射 tool-error）
  if (input.killSignal?.aborted === true) {
    return { kind: 'killed' }
  }
  // 落点核验失败径（显式处置判词：任务已在结算核真化 interrupted，循环挂起升级）
  if (settlement.case === 'landing-rejected') {
    return { kind: 'landing-rejected', reason: settlement.cause.message }
  }
  const failure = spawnFailed(task.slug, taskKey, settlement.cause, {
    ...(input.guardOnFailure === false ? { guard: false } : {}),
    ...(settlement.case === 'failed' && settlement.noSettlement === true
      ? { noSettlement: true }
      : {}),
    // 回合终止事实透传（无结算失败径；run 拒绝径字段缺席 = 键不携带）
    ...(settlement.case === 'failed' && settlement.stopReason !== undefined
      ? { stopReason: settlement.stopReason }
      : {}),
    ...(settlement.case === 'failed' && settlement.turnEndReason !== undefined
      ? { turnEndReason: settlement.turnEndReason }
      : {}),
  })
  return failure
}

/** 后台 job 共享闭包输入（job run/done 两段与进度投影的取数面——dispatchInBackground 组装） */
interface BackgroundJobContext {
  readonly deps: DispatchCoreDeps
  readonly exec: DispatchCoreExec
  readonly scope: DispatchChainScope
  readonly claim: ClaimedDispatch
  readonly handle: SpawnWorkerHandle
  readonly spawnStartedAt: number
  readonly controller: AbortController
  readonly emit: ChainClosures['emit']
  readonly progress: (phase: TaskProgressPhase, line: string) => void
}

/** 后台 job done continuation——结算块经 JobOutcome.result 交付（job_output 终读）。 */
async function backgroundJobOutcome(
  ctx: BackgroundJobContext,
): Promise<DispatchJobOutcome> {
  const { deps, exec, scope, claim, handle, controller, emit, progress } = ctx
  const task = claim.task
  const taskKey = `${task.slug}/${task.localId}`
  const settlement = await settleWorkerRun(deps, {
    projectId: scope.projectId,
    task,
    digest: claim.digest,
    handle,
    spawnStartedAt: ctx.spawnStartedAt,
    ...(scope.source !== undefined ? { poolSource: scope.source } : {}),
    onReading: () =>
      progress('settled:reading', 'worker ended — reading settlement'),
  })
  if (settlement.case === 'settled') {
    clearSpawnFailures(scope.guardKey) // 成功结算即清零（结算序 streak）
    progress(
      settlement.result.outcome === 'success' ? 'done:success' : 'done:blocked',
      `settlement ready — collect via job_output (${taskKey})`,
    )
    emit('task-worker-done', task.slug, {
      taskKey,
      workerSessionId: handle.workerSessionId,
      outcome: settlement.result.outcome,
      durationMs: settlement.durationMs,
    })
    return {
      status: 'completed',
      result: JSON.stringify({ kind: 'spawned', ...settlement.result }),
    }
  }
  // kill taxonomy（F6——§4.2 ⑤）：abort 中止 → killed 不进 halt 计数（AggregateError 归 failed）；
  // kill 时结算读不发生——任务留 in_progress 走幂等重入径
  if (
    controller.signal.aborted &&
    !(settlement.cause instanceof AggregateError)
  ) {
    return { status: 'killed' }
  }
  // 失败回灌（§4.2 ④）：guard 计数按结算序回灌（「连续」= streak）+ tool-error 留档；
  // ≥3 粘住由下一次派发的同步入口检查兑现
  const { message, stuck } = bumpSpawnFailures(
    scope.guardKey,
    taskKey,
    settlement.cause,
  )
  emitToolError(deps.events, scope.sessionId, task.slug, exec.verb, {
    ok: false,
    code: 'ERR_SPAWN_FAILED',
    message,
    violations: [],
  })
  return {
    status: 'failed',
    detail: stuck ? `${message} — ${HALTED_REASON}` : message,
  }
}

/** 后台径装配（job 注册 + run 闭包进度投影 + jobs.start 故障防线）→ dispatched 回执 */
async function dispatchInBackground(
  deps: DispatchCoreDeps,
  exec: DispatchCoreExec,
  scope: DispatchChainScope,
  claim: ClaimedDispatch,
  handle: SpawnWorkerHandle,
  spawnStartedAt: number,
  background: {
    readonly jobs: DispatchJobsFace
    readonly controller: AbortController
  },
): Promise<DispatchTaskResult> {
  const { jobs, controller } = background
  const task = claim.task
  const taskKey = `${task.slug}/${task.localId}`
  const { emit, poolRead, spawnFailed } = chainClosuresOf(deps, exec, scope)
  const pool = await poolRead()
  let jobId: string
  try {
    jobId = jobs.start({
      kind: 'forge-dispatch',
      label: `${taskKey} · ${task.title}`,
      owner: SessionId(scope.sessionId), // owner Agent 销毁自动取消其 job（F7）
      run: (job) => {
        // 进度投影（§4.3——数据同源双写：append 进 jobs 面板 live 流 + task-progress 事件
        // 经总线落 <slug>/dispatch.jsonl；模型消费读结构性滤除 log 块）。claimed/spawned
        // 为 job 启动前已过里程碑（后台径进度窗口自 job 启动始）。
        const progress = (phase: TaskProgressPhase, line: string): void => {
          job.append(line, { channel: 'log' })
          emit('task-progress', task.slug, { taskKey, phase, ts: Date.now() })
        }
        progress(
          'claimed',
          `claimed ${taskKey} (${task.expert ?? task.taskType})`,
        )
        progress('spawned', `spawned worker ${handle.workerSessionId}`)
        progress(
          'running',
          'worker executing — settlement deferred to job_output',
        )
        return {
          // kill → abort → 驱动器取消 worker 剩余回合工作（§4.1——spawn 即绑定本 controller）
          cancel: (reason?: string) => {
            controller.abort(reason ?? `background dispatch ${taskKey} killed`)
          },
          done: backgroundJobOutcome({
            deps,
            exec,
            scope,
            claim,
            handle,
            spawnStartedAt,
            controller,
            emit,
            progress,
          }),
        }
      },
    })
  } catch (cause) {
    // jobs.start 同步段故障（同防线）：句柄收尾 + 计数 + DTO——job 未注册无回执可交付
    // （任务留 in_progress 幂等重入）
    await disposeQuietly(handle)
    return spawnFailed(
      task.slug,
      taskKey,
      cause instanceof Error ? cause : new Error(String(cause)),
    )
  }
  return {
    kind: 'dispatched',
    taskRef: { slug: task.slug, localId: task.localId },
    title: task.title,
    type: task.expert ?? task.taskType,
    workerSessionId: handle.workerSessionId,
    jobId,
    ...(claim.reclaimed ? { reEntered: true } : {}),
    pool,
  }
}

// ─────────────────────────── 主链（claim → 组装 → spawn → 事件发射 → 结算） ───────────────────────────

/**
 * 派发核心主链（原 dispatch_task 工具单体 execute 的共享面裂变——外部行为零变更）：
 * halted 入口检查（guard）→ run_in_background 降级守卫 → 阶段一 claim → 阶段二 spawn →
 * 事件发射（claimed/spawned/progress/worker-done）→ 后台径 job 包装结算后置交付 前台径
 * 阶段三 settle → 返回五态结果。三段阶段面 = 本函数各步的同一实现（循环驱动器逐段消费）。
 * 增补：池快照口径分流（scoped 调用 = slug 容器四计数，非 scoped = 全池）+
 * dispatched 回执幂等重入标识（claim reclaimed → reEntered——防 scoped 循环重复 spawn）。
 */
export async function dispatchCore(
  deps: DispatchCoreDeps,
  exec: DispatchCoreExec,
  args: DispatchCoreArgs,
): Promise<DispatchTaskResult> {
  const scope = scopeOfArgs(args)
  const sessionId = scope.sessionId

  // 归属随流程推进（claim 前 = source 对容器语境/_pool 兜底；claim 后 = 任务容器）——
  // 共享槽写入，工具壳失败回调（emitToolError）消费
  initAttribution(exec, args.source)

  // halted 粘住（入口检查——粘住键不再 claim：防再领任务弃置 in_progress）
  if (spawnFailureStuck(args.guardKey)) {
    return { kind: 'halted', reason: HALTED_REASON }
  }
  // run_in_background 降级守卫（async-dispatch §7——jobs 面可选，缺席 = 后台调用
  // 拒绝并提示，events 同型可选降级模式）：拒绝在 claim 前落面——零任务
  // 被领置 in_progress；不入 spawnFailed 防线计数（装配降级非 spawn 失败，halt
  // 粘住语义不适用）。code 沿用 ERR_SPAWN_FAILED（闭合 ERROR_CODES 联合内本动词
  // 的「本次派发未发生」承载码），message/violations 承载精确原因与指引。
  if (args.runInBackground === true && deps.jobs === undefined) {
    const failure: DispatchCoreFailure = {
      ok: false,
      code: 'ERR_SPAWN_FAILED',
      message:
        'run_in_background is unavailable: the dsh jobs service is not part of this host assembly (background dispatch degraded off)',
      violations: [
        'retry: call dispatch_task without run_in_background — foreground dispatch blocks until the worker settles and returns the settlement inline',
        'or enable the jobs service in the host assembly to unlock background dispatch',
      ],
    }
    emitToolError(
      deps.events,
      sessionId,
      scope.source?.slug ?? '_pool',
      exec.verb,
      failure,
    )
    return failure
  }

  // 1. 阶段一：claimTask（域层 API）——守卫 + 就绪选择 + 幂等重入 + dispatchPrompt 合成
  // （S3 落地：identity.loopSourced → claim 记录循环来源标记；adopt → 定向领取）
  const claim = await claimForDispatch(deps, exec, args)
  if (claim.kind === 'escalation-required') {
    // 同缝拦截（工具壳径——失败 DTO 留档 + tool-error 归属；任务留 in_progress 幂等
    // 重入：报告落卷后重派即放行，与 spawnFailed 同形零防线计数）
    emitToolError(
      deps.events,
      sessionId,
      claim.task.slug,
      exec.verb,
      claim.failure,
    )
    return claim.failure
  }
  if (claim.kind !== 'claimed') {
    return claim // no-task（池快照附载）| halted（入口粘住）
  }

  // 2~3. 阶段二：组装 + spawn——后台径 spawn 即绑定 job 专属 AbortController（§4.1 F6 适配
  // 工具调用返回后 exec.signal 失效，job 存活期内必须自有信号；job_kill → cancel →
  // abort → 驱动器取消 worker 剩余回合工作），前台径 exec.signal 原样零变化（SC-C 前台
  // 逐字节等价）
  const background =
    args.runInBackground === true && deps.jobs !== undefined
      ? { jobs: deps.jobs, controller: new AbortController() }
      : undefined
  const spawned = await spawnClaimed(deps, exec, claim, {
    scope,
    ...(background !== undefined
      ? { signal: background.controller.signal }
      : {}),
  })
  if (!spawned.ok) {
    return spawned.failure
  }
  const { handle, spawnStartedAt } = spawned

  // ── 后台径（async-dispatch §4.1）：job 异步段见 dispatchInBackground
  if (background !== undefined) {
    return dispatchInBackground(
      deps,
      exec,
      scope,
      claim,
      handle,
      spawnStartedAt,
      background,
    )
  }

  // 4~5. 前台径（SC-C 逐字节等价）：阶段三结算核（worker 执行阻塞至终态 → 结算读）。
  // 工具壳无 killSignal——killed 分支结构性不可达，防御性归 halted。
  const settled = await settleClaimed(deps, exec, {
    scope,
    claimed: claim,
    handle,
    spawnStartedAt,
  })
  if ('ok' in settled) return settled // 失败 DTO（防线计数 + tool-error 留档已在阶段三落面）
  if (settled.kind === 'killed')
    return { kind: 'halted', reason: HALTED_REASON } // 不可达防御
  if (settled.kind === 'landing-rejected')
    return { kind: 'halted', reason: settled.reason } // 不可达防御（工具壳零 worktreeCwd——核验不触发）
  return settled // spawned | halted
}
