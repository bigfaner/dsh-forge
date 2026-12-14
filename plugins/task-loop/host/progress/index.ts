// 1.17 循环进度流内交错（decisions #34——'forge/progress' 会话事件形态；proposal
// run-tasks-host-command）：循环进度以会话事件append进 owner 会话日志，客户端经
// uiConversation.events.register 匹配渲染 DisclosureRow 同族折叠行——seq 时序天然交错。
//
// 三缝核实结论（上游 0.2.0-rc.2 源码取证，执行记录同步）：
//   ① merge-extensible：@deepseek-ai/dsh-session lib/types/types.d.ts L250「The
//      merge-extensible, append-only source of truth」+ L433「SessionEventType =
//      keyof SessionEventMap, plugin-merged extensions included」——declare-module
//      合并插件事件类型 'forge/progress' 即得 append 类型位；
//   ② append 权限链：agents 注册表（ctx.get('agents') 官方类型化现查——AGENTS 1.12）
//      → agent.session（@deepseek-ai/dsh-agent lib/types/runtime-types.d.ts L143
//      「readonly session: Session」）→ Session.append（dsh-session index.d.ts L246
//      「append<T extends SessionEventType>(type, data)」公开方法）。鸭子消费零上游
//      运行时 import（faces.ts 同纪律）；会话无活根 / append 面缺席 = fail-soft 跳过
//      （R4 叙述通道同径——进度非循环正确性依赖）；
//   ③ 非模型面：SurfaceEventType = 固定五元集（types.d.ts L441 'system/message' |
//      'developer/message' | 'user/message' | 'assistant/message' | 'tool/result'）——
//      'forge/progress' 不在其列 → isSurfaceEligibleType 恒 false → deriveEventMessage
//      恒 null → 不进模型上下文、零回合唤醒不可能（#28 红线保持）；SurfaceIntent 仅
//      SurfaceEventType 必填（append 签名条件元组），本类型无 marker 义务；
//      @messageProjection（surface.d.ts L25）仅约束「改写既有消息内容」的插件事件——
//      本事件纯新增节点，零声明义务；typert types.ts:518 的 declare module 为上游
//      事件族自家增广，插件侧仅需本文件合并，无上游同步义务。
//
// 数据形状（AC：任务键/动词结果/状态/计数/时间戳）——纯 JSON（Session.append 契约
// 「MUST be JSON-serializable」）。纪律：既有 notice 双通道零回归（notice = 模型面
// user/message 照旧）；渲染端无机制词（#24 同源）。
import { KNOWN_SESSION_EVENT_TYPES, SessionId } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { JsonValue } from '../domain/tasks/json-decode.js'
import {
  FORGE_PROGRESS_EVENT_TYPE,
  type ForgeProgressCounts,
  type ForgeProgressEventData,
} from '@dsh-forge/lib-api/plugin-events'
import { FORGE_SCHEDULE_EVENT_TYPE } from '@dsh-forge/lib-api/dto/forge'
import { emitForgeDiag } from '../faces.js'
import type { AgentLookupFace, ForgeDiagEmitFace } from '../faces.js'

// 事件名与线载荷类型单源在 lib-api（M3 事件类型化）——本文件对包内既有消费面
// （driver/injection/测试）保持同名再导出，包内零自定义常量。
export {
  FORGE_PROGRESS_EVENT_TYPE,
  type ForgeProgressCounts,
  type ForgeProgressEventData,
}

/**
 * 场景码键单源常量对象（loop-event-delivery 事件清单——22 常规 + 1.16 池级族 1 +
 * bug 3bd8b829 领取确认 1 + triage-progress-row 处置族 1 + T3 同缝拦截挂起 1 + 越径结算 1 +
 * bug 6d98a275 孤儿回收 1 + loop-phase-gate 门持有 1 + S2b 暂停在飞任务挂起 1
 * = 30 值）：编码 = `{major}/{minor}`
 * 纯英文 + 中划线，major = 场景族分组 / minor = 组内细分。载荷 scenario 字段值域、
 * 路由消费与 GUI 场景章映射的单一来源（驱动器发射点全部经本表取值，零散落字面量；
 * FORGE_PROGRESS_SCENARIOS 数组与 ForgeProgressScenario 类型均由本对象派生）。
 */
export const FORGE_PROGRESS_SCENARIO = {
  // 启动族（①-③）
  startupFromScratch: 'startup/from-scratch',
  startupResumeStopped: 'startup/resume-stopped',
  startupResumeInflight: 'startup/resume-inflight',
  // 领取族（④⑤ + spawn 确认——bug 3bd8b829：spawn 成功回填后补发，载荷带 workerSessionId）
  claimNew: 'claim/new',
  claimSpawned: 'claim/spawned',
  claimInterrupted: 'claim/interrupted',
  // 任务族（⑥）
  taskComplete: 'task/complete',
  // 越径结算族（驱动器不在场的直接结算——submitTask 落账后终态事件补发，两消费面翻旧执行行）
  settleOutOfBand: 'settle/out-of-band',
  // 阻塞族（⑦⑧⑧b⑨⑩）
  blockedWithFix: 'blocked/with-fix',
  blockedAutoFixed: 'blocked/auto-fixed',
  blockedSplit: 'blocked/split',
  blockedWaitExternal: 'blocked/wait-external',
  blockedAskUser: 'blocked/ask-user',
  // 重试族（⑪⑫）
  retrySpawnFailed: 'retry/spawn-failed',
  retryWorkerAborted: 'retry/worker-aborted',
  // 循环族（⑬⑭⑮⑯⑰ + bug 6d98a275 孤儿回收）
  loopHalt: 'loop/halt',
  loopBlockedPool: 'loop/blocked-pool',
  loopTimeout: 'loop/timeout',
  loopFinishAll: 'loop/finish-all',
  loopStopped: 'loop/stopped',
  loopOrphanReconciled: 'loop/orphan-reconciled',
  // 阶段门持有族（loop-phase-gate CE-1——验证卡被实现链阶段门持有的等待轮）
  loopGateHeld: 'loop/gate-held',
  // 处置族（triage-progress-row——blocked 任务的处置分析：running/终态两用）
  loopTriage: 'loop/triage',
  // 静默挂起族（⑱-㉑ + T3 同缝拦截挂起）
  suspendSpawnRateLimited: 'suspend/spawn-rate-limited',
  suspendWorkerRateLimited: 'suspend/worker-rate-limited',
  suspendAbortOverLimit: 'suspend/abort-over-limit',
  suspendNoSettlement: 'suspend/no-settlement',
  suspendLandingRejected: 'suspend/landing-rejected',
  suspendRecurrenceEscalation: 'suspend/recurrence-escalation',
  // S2b 暂停在飞任务挂起（transition_task 在飞径——driver.pause 写点；现有挂起场景码皆异常挂起，不复用）
  suspendTaskPaused: 'suspend/task-paused',
  // 池级族（1.16 用户裁决②——统计条「待执行」计数承载：池级事件 + counts，无任务键）
  poolPending: 'pool/pending',
} as const

/** 场景码值域单源常量表（键 = 语义名、值 = scenario 字符串——字面量仅在本对象定义处） */
export const FORGE_PROGRESS_SCENARIOS: readonly ForgeProgressScenario[] =
  Object.values(FORGE_PROGRESS_SCENARIO)

/** 场景码值域类型（= FORGE_PROGRESS_SCENARIO 值并集） */
export type ForgeProgressScenario =
  (typeof FORGE_PROGRESS_SCENARIO)[keyof typeof FORGE_PROGRESS_SCENARIO]

const SCENARIO_SET: ReadonlySet<string> = new Set(FORGE_PROGRESS_SCENARIOS)

/**
 * 'forge/progress' 事件载荷守卫（形状防御——他形不猜；新字段缺省容忍）。
 * 载荷类型单源在 lib-api ForgeProgressEventData；scenario 词表窄收经本域
 * FORGE_PROGRESS_SCENARIOS 单源。
 */
export function isForgeProgressData(
  value: ForgeProgressEventData | JsonValue | undefined,
): value is ForgeProgressEventData {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false
  const raw = value
  if (typeof raw['sourceSlug'] !== 'string' || raw['sourceSlug'] === '')
    return false
  if (
    raw['verb'] !== 'claim' &&
    raw['verb'] !== 'claim-resume' &&
    raw['verb'] !== 'settle' &&
    raw['verb'] !== 'stop' &&
    raw['verb'] !== 'suspend' &&
    raw['verb'] !== 'startup' &&
    raw['verb'] !== 'retry' &&
    raw['verb'] !== 'halt' &&
    raw['verb'] !== 'timeout' &&
    raw['verb'] !== 'finish-all' &&
    raw['verb'] !== 'loop' &&
    raw['verb'] !== 'triage'
  )
    return false
  if (
    raw['status'] !== 'running' &&
    raw['status'] !== 'completed' &&
    raw['status'] !== 'blocked' &&
    raw['status'] !== 'interrupted'
  )
    return false
  if (raw['taskKey'] !== undefined && typeof raw['taskKey'] !== 'string')
    return false
  if (raw['taskTitle'] !== undefined && typeof raw['taskTitle'] !== 'string')
    return false
  if (raw['expertKey'] !== undefined && typeof raw['expertKey'] !== 'string')
    return false
  if (
    raw['workerSessionId'] !== undefined &&
    typeof raw['workerSessionId'] !== 'string'
  )
    return false
  if (
    raw['attempt'] !== undefined &&
    (typeof raw['attempt'] !== 'number' ||
      !Number.isInteger(raw['attempt']) ||
      raw['attempt'] < 1)
  )
    return false
  const scenario = raw['scenario']
  if (
    scenario !== undefined &&
    (typeof scenario !== 'string' || !SCENARIO_SET.has(scenario))
  )
    return false
  if (raw['note'] !== undefined && typeof raw['note'] !== 'string') return false
  if (typeof raw['at'] !== 'number' || !Number.isFinite(raw['at'])) return false
  return true
}

/** 循环进度 append 面（驱动器依赖——宿主会话 append 的收窄消费面） */
export interface ProgressAppendFace {
  /** 向 owner 会话 append 一枚 'forge/progress' 事件（同步 fire-and-forget，fail-soft） */
  append(ownerSessionId: string, data: ForgeProgressEventData): void
}

// ─────────────────── 越径结算显示同步面（submitTask 终态事件补发——驱动器不在场径） ───────────────────

/** 结算任务回查收窄面（core queryTask 结构子集——记录链 + 任务题） */
export interface SubmitSettleQueryFace {
  queryTask(q: {
    projectId: string
    taskRef: { slug: string; localId: string }
    include?: { records?: boolean }
  }): Promise<{
    task: { title: string }
    records?: readonly { verb: string; sessionId?: string }[]
  }>
}

/** 循环登记表收窄面（bySlug 单法——同源占用判读；容器 = slug 本身，kind 判别词退役） */
export interface SubmitSettleRegistryRecord {
  readonly source: { readonly slug: string }
}

export interface SubmitSettleRegistryFace {
  bySlug(slug: string): SubmitSettleRegistryRecord | undefined
}

export interface SubmitSettleDisplayInput {
  projectId: string
  slug: string
  localId: string
  /** submitTask 结算出口（success→completed / blocked→blocked） */
  result: 'completed' | 'blocked'
}

/**
 * 建越径结算显示同步面：submitTask 落账后，若任务源本进程**无活循环**（驱动器已死——
 * ⑤ 结算步的 settle 进度事件无人发射），向最新 claim 会话补发一条 settle 终态事件
 * （scenario=settle/out-of-band），组卡/悬浮面板翻旧 claim「执行中」行——池态与事件流
 * 分裂收口（判例：1.9 worker 挺过宿主重启、submit 直接落账 completed，面板执行中永驻）。
 * 门①任务源有活循环 = 驱动器自有结算事件零补发（防双发）；门②claim 记录/领取会话缺席
 * = 零补发（非循环来源任务本无执行行）。纯显示同步 fail-soft：任何故障零外抛
 * （池态真源在 core submitTask，显示损失不外溢）。
 */
export function createSubmitSettleDisplay(deps: {
  registry: SubmitSettleRegistryFace
  tasks: SubmitSettleQueryFace
  progressAppend?: ProgressAppendFace
}): (input: SubmitSettleDisplayInput) => Promise<void> {
  return async (input) => {
    try {
      // 门①：任务源有活循环 = 驱动器自有 ⑤ 结算事件——零补发（防双发）
      const active = deps.registry.bySlug(input.slug)
      if (active !== undefined) return
      if (deps.progressAppend === undefined) return
      const snap = await deps.tasks.queryTask({
        projectId: input.projectId,
        taskRef: { slug: input.slug, localId: input.localId },
        include: { records: true },
      })
      // 门②：最新 claim 行的领取会话（循环径 = owner 主会话）缺席 = 零补发
      const claimSession = snap.records
        ?.filter((record) => record.verb === 'claim')
        .at(-1)?.sessionId
      if (claimSession === undefined || claimSession === '') return
      deps.progressAppend.append(claimSession, {
        sourceSlug: input.slug,
        verb: 'settle',
        status: input.result,
        scenario: FORGE_PROGRESS_SCENARIO.settleOutOfBand,
        taskKey: `${input.slug}/${input.localId}`,
        taskTitle: snap.task.title,
        note: '循环外直接结算（驱动器不在场）——终态事件补发同步进度卡',
        at: Date.now(),
      })
    } catch {
      // fail-soft：纯显示同步，故障零外抛（不阻结算返回面）
    }
  }
}

/**
 * agents 注册表惰性取面（AGENTS 1.6——每个消费点调用期求值）。装配期把注册表捕成常量，
 * 会把装配时序上的缺席固化为永久缺席：宿主先装载插件、后启动 agents 服务时，进度面与
 * 叙述通道终身 no-op 且零信号（bug d77b961f——DSH Desktop 宿主判例）。
 */
export type AgentLookupThunk = () => AgentLookupFace | undefined

/** 注册表面归一：对象直接用、惰性面现查；非函数 get = 缺席 */
export function resolveAgentLookup(
  agents: AgentLookupFace | AgentLookupThunk | undefined,
): AgentLookupFace | undefined {
  const resolved =
    typeof agents === 'function' ? agents() : (agents ?? undefined)
  return resolved !== undefined && typeof resolved.get === 'function'
    ? resolved
    : undefined
}

/** 跳过告警节流（同一原因 60 秒内只留一条——进度事件高频，逐条告警会刷屏） */
const SKIP_WARN_INTERVAL_MS = 60_000
const skipWarnedAt = new Map<string, number>()

function warnProgressSkipped(
  diag: ForgeDiagEmitFace | undefined,
  reason: string,
  ownerSessionId: string,
  detail: string,
): void {
  const key = `${reason}:${ownerSessionId}`
  const now = Date.now()
  const last = skipWarnedAt.get(key)
  if (last !== undefined && now - last < SKIP_WARN_INTERVAL_MS) return
  skipWarnedAt.set(key, now)
  emitForgeDiag(diag, {
    level: 'warn',
    event: 'forge-progress',
    message: `forge progress skipped (${reason}; ${ownerSessionId}): ${detail}`,
    sessionId: ownerSessionId,
  })
}

/**
 * 适配层：agents 注册表 → 进度 append 面（第二缝唯一落点）。链 = 注册表现查（对象或
 * 惰性面）→ agents.get(id) → agent.session.append('forge/progress', data)。链上每一环
 * 缺席都 fail-soft 跳过（进度零循环正确性依赖），但逐环留 warn 诊断指明缺的是哪一环
 * ——可观测性面自身不得静默失效（AGENTS §7）。
 */
export function adaptSessionProgressAppend(
  agents: AgentLookupFace | AgentLookupThunk | undefined,
  diag?: ForgeDiagEmitFace,
): ProgressAppendFace | undefined {
  if (agents === undefined) return undefined
  if (typeof agents !== 'function' && typeof agents.get !== 'function') {
    return undefined
  }
  return {
    append(ownerSessionId: string, data: ForgeProgressEventData): void {
      const registry = resolveAgentLookup(agents)
      if (registry === undefined) {
        warnProgressSkipped(
          diag,
          'agents-absent',
          ownerSessionId,
          'agents 注册表不在场或劣形（get 非函数）',
        )
        return
      }
      let agent: Agent | undefined
      try {
        agent = registry.get(SessionId(ownerSessionId))
      } catch (cause) {
        warnProgressSkipped(
          diag,
          'agents-get-threw',
          ownerSessionId,
          cause instanceof Error ? cause.message : String(cause),
        )
        return // 无活根（会话已关闭/删除）——跳过
      }
      const session = agent?.session
      const append = session?.append
      if (typeof append !== 'function') {
        warnProgressSkipped(
          diag,
          agent === undefined || agent === null
            ? 'no-live-root'
            : 'append-absent',
          ownerSessionId,
          agent === undefined || agent === null
            ? 'agents.get 未返回该会话的 agent（无活根）'
            : 'agent.session.append 不是函数（面漂移）',
        )
        return // append 面缺席（面漂移/窄面测试）——跳过
      }
      try {
        append.call(session, FORGE_PROGRESS_EVENT_TYPE, data)
      } catch (cause) {
        emitForgeDiag(diag, {
          level: 'warn',
          event: 'forge-progress',
          message: `forge progress append failed (${ownerSessionId}): ${cause instanceof Error ? cause.message : String(cause)}`,
          sessionId: ownerSessionId,
        })
      }
    },
  }
}

// ─────────────────────────── spec → 任务循环交接事件（写入方已迁 spec 侧——plugin-interaction-contract M1） ───────────────────────────
//
// appendSpecHandoffEvent 与写入方词汇表登记已删除（spec 改动范围表裁决）：交接事件
// forge/spec-handoff 改由 spec 在 approved → in_progress 实际发生时写入（会话 id 取自
// forge/loop-started 载荷）；spec 的读侧词汇登记保留，本插件不再写该事件。

/** 会话写面（官方 Session 子面：append + 出生头——编排事件写入等非 handoff 消费方共用） */
export interface HandoffSessionFace {
  readonly id: string
  readonly header?: { readonly origin?: string }
  append?(type: string, data: SessionEvent['data']): void
}

// ① merge-extensible（dsh-session types.d.ts L250/L433 同源语义）：键合并进官方
// SessionEventMap——宿主 append 调用点与客户端事件窄读即得类型。仅类型面（编译期合并
// + import type 随编译擦除——运行期零 import；projection/dispatch-loop.ts declare-module
// 同款型法：顶部 import type 为增广在本包程序内的解析锚）。
import type { SessionEventMap } from '@deepseek-ai/dsh-session/types'

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** forge 循环进度（1.17——非模型面：不在 SurfaceEventType 集内，零回合唤醒）。 */
    'forge/progress': import('./index.js').ForgeProgressEventData
  }
}

/** 表键身份锚（编译期断言：合并失败 = never 显形即编译错——dispatch-loop 同款） */
export type ForgeProgressEventKeyAssertion = Extract<
  keyof SessionEventMap,
  typeof FORGE_PROGRESS_EVENT_TYPE
>

/** 词汇表登记的 forge 会话事件类型（'forge/progress' + 'forge/schedule'——写入方
 *  forge/spec-handoff 登记已迁 spec 侧，plugin-interaction-contract M1） */
const FORGE_KNOWN_SESSION_EVENT_TYPES: readonly string[] = [
  FORGE_PROGRESS_EVENT_TYPE,
  FORGE_SCHEDULE_EVENT_TYPE,
]

// ② 读侧词汇注册（#35 定罪修复——2026-10-11 真机）：持久化读路径对「构建未知且无
// ignorable 标记」的事件类型拒绝解读整本日志（known-event-types.ts:10-14 + 存量校验
// `validateStoredEvents`），而 session.append 的信封构造（dsh-session index.ts:744-750）
// 无 ignorable 设置口 → append 落盘的事件无标记 → owner 会话日志被毒化（历史加载失败）。
// 修复=激活时向官方导出的词汇表运行时注册（公开导出 Set 的追加，零 dsh 源码修改）：
// 本构建确实理解该类型（宿主 append、客户端节点渲染双侧在位），注册即把事实告知词汇表。
// 副作用自愈：已毒化的存量日志在注册后的构建中恢复可观测（类型已知 → 不再拒读）。
// 非模型面边界不因注册改变（MESSAGE_PROJECTION_EVENT_TYPES 不含本类型）。
export function registerProgressEventVocabulary(): void {
  // 运行期依赖（boundaries 白名单成员——#35）：激活即同步注册。幂等（Set.add）。
  // 上游类型刻意 ReadonlySet（first-party 目录禁手编纪律），运行时实为可变 Set——
  // 插件注册是就地追加语义，定点按真实形状断言。
  for (const type of FORGE_KNOWN_SESSION_EVENT_TYPES)
    (KNOWN_SESSION_EVENT_TYPES as Set<string>).add(type)
}
