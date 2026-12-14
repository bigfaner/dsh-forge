// 结构化消费面（定位：业务——插件对 dsh 宿主服务的消费形状锚定）。
// 官方服务一律按官方类型消费（AGENTS §1.12——零结构同型镜像）：本面对官方服务的
// 消费子面 = 官方包类型的 re-export / Pick / Omit 投影（spec 插件 faces 同型先例）；
// 真实现（SystemPrompt / JobRegistry / CommandRuntime / 真 Context）结构兼容。
// 官方包依赖口径：定义期/类型期 devDependency，打包外置、由宿主运行期解析同源份。
// 域内契约类型（diag 投影、专家档、worker 路由、project 目录缝）为本插件自有契约，
// 不属官方镜像。
// 对 core 的唯一依赖 = forgeTasks 服务接口类型（contracts 单一来源），
// 零实现级 import（可独立发版前提）。参数 schema 面恒取官方 enforced subset 标量形
// （string/integer/number/boolean + 数组）——嵌套负载（gate/include/vars）在 tool 面
// 平铺为显式参数（Interface 8 snake_case + 任务定位两显式参口径的延伸）。
import { DIAG_EVENT, type DiagLevel } from '@dsh-forge/lib-api/diag'
import type { Agent, AgentRegistry } from '@deepseek-ai/dsh-agent'
import type {
  CommandDefinition,
  CommandRuntime,
} from '@deepseek-ai/dsh-commands'
import type {
  CommandInvocation,
  CommandResult,
} from '@deepseek-ai/dsh-commands'
import type { Context } from '@deepseek-ai/cordis'
import type {
  AgentPresetsFace,
  ToolsSchemasReader,
} from '@dsh-forge/lib-api/tool-projection'
import { createUserMessage, type UserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import type {
  JobHandle,
  JobHooks,
  JobOutcome,
  JobRegistry,
  JobSpec,
} from '@deepseek-ai/dsh-jobs'
import type { Session } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session/types'
import type {
  AssembleContext,
  PromptSection,
  SystemPrompt,
} from '@deepseek-ai/dsh-system-prompt'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import type { ExpertProfile } from '@dsh-forge/lib-api/expert-squad'
import {
  queryForgeExpertProfile,
  type PluginEventEmit,
} from '@dsh-forge/lib-api/plugin-events'
import type { BugsFaceCandidate } from './assembly/bugs-face.js'
import type {
  ForgeScheduleProjectionHandle,
  SessionProjectionsFace,
} from './schedule/projection.js'
import type { TaskToolDefinitionFace } from './tools/faces.js'
import { workerAgentOptionsOf } from '@dsh-forge/lib-api/subagent-assemble'
import type { NarrationChannel, NarrationSendOptions } from './notify/index.js'
import { clampLoopSummary, forgeLoopSource } from './forge-loop-source.js'
import type { ForgeLoopNarrationMeta } from './forge-loop-source.js'

// ─────────────────────────── 官方服务消费子面（官方类型投影——零手写镜像） ───────────────────────────

/** forge-dispatch 生产者 source（MessageSourceMap 声明合并——notice 归因 + 单行摘要） */
export interface ForgeDispatchMessageSource {
  readonly kind: 'forge-dispatch'
  readonly form: 'notice'
  readonly summary: string
}

declare module '@deepseek-ai/dsh-llm/message' {
  // forge notice 径 source kind 声明合并（api-handbook 4.3 同型——forge-loop-source.ts
  // 已合并 'forge-loop'，本处补 notice 径）
  interface MessageSourceMap {
    'forge-dispatch': ForgeDispatchMessageSource
  }
}

declare module '@deepseek-ai/dsh-jobs/view' {
  // forge 后台派发 job kind 声明合并（官方 JobKindMap merge-extensible——
  // 「Plugins extend this map by declaration merging」）
  interface JobKindMap {
    'forge-dispatch': 'forge-dispatch'
  }
}

/** dsh 会话事件（官方 SessionEvent——type 判别 + data 载荷） */
export type ToolSessionEventFace = SessionEvent

/** dsh 会话（官方 Session：id = claim/submit 的执行会话键） */
export type ToolSessionFace = Session

/** dsh agent（官方 Agent：session 为其驱动的活会话，status/cancel 为打断面） */
export type ToolAgentFace = Agent

/** tool 执行上下文（官方 ToolRunContext——会话身份 + 取消信号） */
export type ToolExecFace = ToolRunContext

/** dsh systemPrompt 服务消费切片（官方 SystemPrompt.section 注册正门） */
export type SystemPromptSectionFace = Pick<SystemPrompt, 'section'>

/**
 * 官方 AssembleContext（直接取官方面——dsh-agent declare-module 已把运行期 agent
 * 增广进声明面：agent.id = SessionId、agent.session 供子会话 origin 识别）。
 */
export type ForgeAssembleContext = AssembleContext

/** forge:pipeline 段形状（官方 PromptSection——name/order/text 官方函数形态 = 按装配求值） */
export type ForgePromptSection = PromptSection

// ─────────────────────────── dsh jobs 注册表消费子面（async-dispatch §7——dispatch 后台形态注入面） ───────────────────────────

/** job 终态（官方 JobOutcome：completed / killed / failed） */
export type DispatchJobOutcome = JobOutcome

/**
 * spec.run 回调的执行面（官方 JobHandle）：append 为唯一写入口——适配层单点硬编码
 * channel:'log'（F4 通道矩阵：默认通道/stdout/stderr/未知名均喂模型，唯 log 被模型
 * 消费读结构性滤除——观察者专属通道）；updateProgress 结构性不可达（F5 泄露路径裁剪）。
 */
export type DispatchJobRunHandle = JobHandle

/** producer hooks（官方 JobHooks——cancel 幂等 + done 终态承诺） */
export type DispatchJobHooks = JobHooks

/** job 声明（官方 JobSpec 的 forge 消费面——kind 经 JobKindMap 声明合并） */
export type DispatchJobSpec = JobSpec

/** jobs 面消费切片（官方 JobRegistry.start——start 即回 { jobId }） */
export type DispatchJobsFace = Pick<JobRegistry, 'start'>

// ─────────────────────────── dsh commands 注册表消费子面（S2——run-tasks-host-command 指令两枚） ───────────────────────────

/** 指令执行回执（官方 CommandResult）：UI command plane 直接渲染（零模型消息） */
export type ForgeCommandResult = CommandResult

/** 指令调用入参（官方 CommandInvocation）：敲指令会话身份 + 指令名后原文 + 取消信号 */
export type ForgeCommandInvocation = CommandInvocation

/** 指令定义（官方 CommandDefinition：name/description/input.hint/handler） */
export type ForgeCommandDefinition = CommandDefinition

/** dsh agents 注册表消费切片（官方 AgentRegistry.get——活根解析：叙述通道 + 裁决问询 agent 随载） */
export type AgentLookupFace = Pick<AgentRegistry, 'get'>

/** forge notice 生产者名（ContextProducerView.label 裸 kind 兜底渲染——decisions #28 producer 归因） */
export const FORGE_NOTICE_SOURCE_KIND = 'forge-dispatch'

/** 会话上下文（tool 执行点可解析的全部会话身份） */
export interface ToolSessionContext {
  /** dsh 会话 id（claim = 派发会话 / submit = 执行会话；无 agent 上下文 = 空串） */
  readonly sessionId: string
  /** 会话工作区根（官方 session.header.cwd）；非 agent 调用无此值 */
  readonly cwd: string | undefined
  /** 会话预设 id——**当前值**（'agent-preset/selected' 事件回放 > 出生头，上游 agentPreset
   *  投影同径——expedition/blitz 容器语境；无预设 = undefined） */
  readonly agentPreset: string | undefined
}

/** 折叠摘要钳制（≤120 字符——超界省略号截断；单点实现 = forge-loop-source clampLoopSummary） */
function clampSummary(text: string): string {
  return clampLoopSummary(text)
}

/** 叙述文本 → 官方 UserMessage 形状（createUserMessage 语义结构化最小面：id 铸造 + role/content/source）。
 * headline = 预构建场景单行摘要（可选——传入则 source.summary=headline；缺省回退整段截断，兼容不破坏）。
 * followup 径（1.18 AD-4 循环哨兵）source.kind='forge-loop'——机器发出的 user-role 消息带类型化
 * source，消费端按 kind 分派为循环叙述卡而非人工输入蓝气泡；loop 上下文挂结构化字段
 * {loopKind,runId,task,state}（runId 铸发唯一）。notice 径保持 forge-dispatch 生产者归因不变。 */
function forgeUserMessage(
  text: string,
  form: 'notice' | 'followup',
  headline?: string,
  loop?: ForgeLoopNarrationMeta,
): UserMessage {
  const summary = clampSummary(
    headline !== undefined && headline !== '' ? headline : text,
  )
  return createUserMessage({
    content: [{ type: 'text', text }],
    source:
      form === 'notice'
        ? { kind: FORGE_NOTICE_SOURCE_KIND, form: 'notice', summary }
        : forgeLoopSource({ ...loop, summary }),
  })
}

/**
 * 指令行消息（S2 producer 显式提交——/plan 先例的 forge 消费形）：known command 经上游
 * slash 仲裁路由 command plane 执行时注册表本身零转录（"the registry itself submits
 * nothing"），指令单行的转录承载 = producer 显式提交的 user 消息（1.18 AD-4——source
 * kind 'forge-loop'：机器发出的指令单行非人工输入，消费端按循环叙述面分派；经
 * agent.followup 收件开新回合——会话非 blank 化）。
 */
export function forgeCommandLineMessage(
  text: string,
  loop?: ForgeLoopNarrationMeta,
): UserMessage {
  return createUserMessage({
    content: [{ type: 'text', text }],
    source: forgeLoopSource({ ...loop, summary: clampSummary(text) }),
  })
}

/**
 * 结算文本 → 持久 user message（settlement 形态——spec §消息元数据：结算消息由只带
 * kind 改为与唤醒消息同形——source {kind:'forge-loop', task, state, summary≤120}；
 * loop 元数据缺席 = 空串/'followup' 兜底，钳制由 forgeLoopSource 铸发单点兜底）。
 */
function forgeSettleMessage(
  text: string,
  loop?: ForgeLoopNarrationMeta,
): UserMessage {
  return createUserMessage({
    content: [{ type: 'text', text }],
    source: forgeLoopSource({ ...loop, summary: clampSummary(text) }),
  })
}

/** 结算必达告警（会话失活/投递面缺席时落盘——不投死信，降级为任意会话凭 slug 认领处置） */
function warnSettleUndelivered(
  diag: ForgeDiagEmitFace | undefined,
  sessionId: string,
  text: string,
  reason: string,
): void {
  emitForgeDiag(diag, {
    level: 'warn',
    event: 'forge-narration',
    message: `结算通知未送达（会话 ${sessionId} ${reason}）——挂起/结束处置已降级为任意会话凭容器 slug 认领（dispatchTask）。原文：${text.split('\n')[0] ?? ''}`,
  })
}

/** 官方 InboxTarget 承重值（loop-event-delivery——官方 dsh-agent InboxTarget = 'next-turn' |
 * 'next-step'，真机定罪 bug 8d1a18bd：非法 target 'nextStep' 的 send 永不落 agent/inbox/spliced；
 * next-step 队列 claim 整批并取）。 */
const INBOX_TARGET_NEXT_STEP = 'next-step' as const

/**
 * 未进入态激活缝（bug 8d1a18bd 修复——叙述径与指令径 run-dag-tasks enterLiveRoot 同源）：
 * host sessionController.resolveAgent 活根解析闭包（装配期经 index.ts enterAgent 惰性
 * ctx.get 注入）。可选：缺席 = 单参形态向后兼容（registry 把手直用）。
 */
export type NarrationActivationFace = (
  ownerSessionId: string,
) => Promise<Agent | undefined>

/**
 * 适配层：agents 注册表 → 叙述 send 单出口通道（loop-event-delivery §接口收窄——旧
 * notice/followup/settle 三方法收敛消失）。全部消息统一 `agent.send(message, 'next-step',
 * wakeup)`：wakeup=false 持久留痕不唤醒驱动器（①-⑨⑪⑫ 事件径），wakeup=true 即时唤醒
 * （⑩⑬⑭⑮⑯⑰ 唤醒径 + 结算单点，路由由 narrator 按 SCENARIOS 场景表换算）；消息 source
 * kind 铸造（forge-dispatch / forge-loop）供 GUI 折叠判别——结算径与唤醒径同形
 * （spec §消息元数据：S2–S7 消息统一带 forge-loop source + task/state/summary≤120）。
 * 激活恒先行（bug 8d1a18bd——真机定罪：注册表可持陈旧把手，send 面在场而运行时内件已死，
 * 调用静默无效即零落库）：激活缝在场即每 send 调用先解析活根，激活活根为收件目标首选；
 * registry 把手仅在激活面缺席/失败/返回非活根时兜底。会话无活根（主会话已关闭/删除）或
 * send 面缺席 = 静默跳过（settle 形态加必达告警——降级为任意会话凭 slug 认领处置）；
 * narrator fail-soft 包装之外的第二道防线。
 */
/** 叙述通道的注册表取面归一：惰性面现查；对象或现查结果缺 get 函数 = 缺席 */
function resolveNarrationAgents(
  agents: AgentLookupFace | (() => AgentLookupFace | undefined),
): AgentLookupFace | undefined {
  const resolved = typeof agents === 'function' ? agents() : agents
  return resolved !== undefined && typeof resolved.get === 'function'
    ? resolved
    : undefined
}

/** 叙述收件目标（官方 Agent——send 为唯一消费成员） */
type NarrationTarget = Pick<Agent, 'send'>

export function adaptAgentNarrationChannel(
  agents: AgentLookupFace | (() => AgentLookupFace | undefined),
  activate?: NarrationActivationFace,
  diag?: ForgeDiagEmitFace,
): NarrationChannel {
  return {
    async send(
      sessionId: string,
      text: string,
      options: NarrationSendOptions = {},
    ): Promise<void> {
      const form = options.form ?? 'notice'
      let target: NarrationTarget | undefined
      let activationFailed = false
      // 注册表每个消费点现查（AGENTS 1.6）：装配期捕获会把装配时序上的缺席固化为永久缺席
      const registry = resolveNarrationAgents(agents)
      if (activate !== undefined) {
        try {
          const activated = await activate(sessionId)
          if (activated !== undefined) target = activated
          else activationFailed = true
        } catch (cause) {
          activationFailed = true
          emitForgeDiag(diag, {
            level: 'warn',
            event: 'forge-narration',
            message: `forge narration activation failed (${sessionId}): ${cause instanceof Error ? cause.message : String(cause)}`,
            sessionId,
          })
        }
      }
      if (target === undefined) {
        target =
          registry === undefined
            ? undefined
            : registry.get(SessionId(sessionId))
        // 激活失败走 registry 兜底：注册表可持陈旧把手（send 面在场而运行时内件已死，
        // 调用静默无效即零落库——bug 8d1a18bd 同源）——必达告警留痕（激活成功径零日志）。
        if (activationFailed && target !== undefined) {
          emitForgeDiag(diag, {
            level: 'warn',
            event: 'forge-narration',
            message: `激活失败走 registry 兜底（会话 ${sessionId}）——注册表把手可能陈旧，send 静默无效即零落库。`,
            sessionId,
          })
        }
      }
      if (target === undefined) {
        if (form === 'settle')
          warnSettleUndelivered(
            diag,
            sessionId,
            text,
            registry === undefined
              ? 'agents 注册表不在场'
              : '已失活/无活根或 send 面缺席',
          )
        return
      }
      const message =
        form === 'settle'
          ? forgeSettleMessage(text, options.loop)
          : forgeUserMessage(text, form, options.headline, options.loop)
      target.send(message, INBOX_TARGET_NEXT_STEP, options.wakeup === true)
    },
  }
}

// ─────────────────────────── 诊断发射面（AGENTS §7——diag/log 事件域类型化 emit 单面） ───────────────────────────

// DIAG_EVENT 单源在 @dsh-forge/lib-api（bug 5f7d7ebd——faces.ts 镜像常量已删，
// 与 core telemetry 消费同一事件域，杜绝双份字面量漂移）。

/** 诊断发射基础载荷（contracts DiagEventPayload 结构子面——process 进程位由发射缝统一补齐） */
export interface ForgeDiagBase {
  readonly level: DiagLevel
  /** 诊断事件类别（功能域前缀命名——forge-narration / job-tree / loop-start 等） */
  readonly event: string
  readonly message: string
  readonly stack?: string
  readonly projectId?: string
  readonly sessionId?: string
}

/** 诊断发射载荷（基础面 + 就地可得扩展字段——就地声明，与 lib DiagEventPayload 同口径） */
export interface ForgeDiagPayload extends ForgeDiagBase {
  readonly chainId?: string
  readonly slug?: string
  readonly phase?: string
  readonly cwd?: string
  readonly key?: string
  readonly dir?: string
  readonly containerDir?: string
}

/** 注入式诊断发射缝（装配期 createDiagEmitter 产物——ctx.emit 类型化闭包） */
export type ForgeDiagEmitFace = (payload: ForgeDiagBase) => void

/**
 * 注入式诊断缝发射（diag-face-consolidation 统一配方——宿主侧全部诊断站点单出口）：
 * 缝在场 → 透传（process='child' 由缝闭包补齐）；缝缺席或发射失败 → 按级分流 console
 * 兜底（error→console.error、其余→console.warn——core emitDiagOrFallback 同径，
 * 诊断不静默）。fire-and-forget：兜底自身永不抛（诊断面零反压业务）。
 */
export function emitForgeDiag(
  diag: ForgeDiagEmitFace | undefined,
  payload: ForgeDiagPayload,
): void {
  if (diag !== undefined) {
    try {
      diag(payload)
      return
    } catch {
      // 发射失败 → 兜底（诊断不静默）
    }
  }
  const line = `[${payload.event}] ${payload.message}`
  if (payload.level === 'error') console.error(line)
  else console.warn(line)
}

/**
 * 建装配期诊断发射缝（ctx.emit 可选面收窄；缺席 = undefined——消费侧 emitForgeDiag
 * 兜底径承担，诊断不静默）。
 */
export function createDiagEmitter(
  emit?: PluginEventEmit,
): ForgeDiagEmitFace | undefined {
  if (emit === undefined) return undefined
  return (payload) => {
    emit(DIAG_EVENT, { ...payload, process: 'child' })
  }
}

export type HostEventPayload = Parameters<PluginEventEmit>[1]
export type HostEventResult = ReturnType<PluginEventEmit>

export interface HostCtxFace {
  emit?(event: string, payload: HostEventPayload): HostEventResult
  on?(
    event: string,
    handler: (payload: HostEventPayload) => HostEventResult,
  ): () => void
  serial?(event: string, payload: HostEventPayload): HostEventResult
  readonly get?: Pick<Context, 'get'>['get']
  inject?(
    deps: readonly string[],
    cb: (scope: {
      readonly commands?: Pick<CommandRuntime, 'register'>
    }) => void,
  ): HostEventResult
  readonly tools?: {
    register(definition: TaskToolDefinitionFace): () => void
    schemas?: ToolsSchemasReader
  }
  readonly agentPresets?: AgentPresetsFace
  readonly reflect?: {
    provide?(...args: never[]): HostEventResult
    get?(name: string): HostEventResult
  }
  readonly systemPrompt?: SystemPromptSectionFace
  readonly sessionProjections?: SessionProjectionsFace
  readonly forgeBugs?: BugsFaceCandidate
  plugin?(options: {
    name: string
    apply: (scope: Context) => void
  }): HostEventResult
}

export type ProjectionSession = Parameters<
  ForgeScheduleProjectionHandle['stateOf']
>[0]

export function serialEmitFaceOf(
  ctx: HostCtxFace,
): PluginEventEmit | undefined {
  try {
    const serial = ctx.serial
    if (typeof serial === 'function') return serial.bind(ctx)
  } catch {}
  return undefined
}

export function busEmitFaceOf(ctx: HostCtxFace): PluginEventEmit | undefined {
  try {
    const emit = ctx.emit
    if (typeof emit === 'function') return emit.bind(ctx)
  } catch {}
  return undefined
}

// ─────────────────────────── 项目容器目录解析缝（S1c/S4 装配接线收口——incident-log 落盘面） ───────────────────────────

/** 项目域服务收窄面（反向解析缝消费两法：getProject 反查 ws_path + deriveTaskStoreDir 单源派生；
 *  project 目录事实能力归 project 插件（提案 §一裁决）——结构化子面消费，零类型级依赖） */
export interface ForgeProjectDirServiceFace {
  getProject(
    projectId: string,
  ): Promise<{ readonly wsPath: string; readonly forgeDir?: string } | null>
  deriveTaskStoreDir(input: {
    readonly workspaceDir: string
  }): Promise<{ readonly dir: string }>
}

/** 项目域服务收窄面（incident-log 反向解析缝消费——与 ForgeProjectDirServiceFace 同面单源） */
export type ProjectDirServiceFace = ForgeProjectDirServiceFace

/**
 * projectId → 容器库目录记忆（incident-log 的反向解析缝落点——1.11 装配接线收口）。
 * 解析链：projectId → getProject().ws_path（workspaceDir canonical path）→ deriveTaskStoreDir
 * （{tasksHome}/{flatten}@{hash8} 单源——插件不复制派生逻辑）。两跳皆异步而事件子文件夹
 * 落盘为同步径，以记忆化桥接：resolve 只读记忆（未命中触发懒解析并按 fail-soft 返回
 * undefined——该次详情行省略，后续命中），warm 供装配期逐绑定项目预热。
 *
 * 空结果策略（与 ProjectWorkspaceRoots 的缝分叉点）：项目未注册（getProject null）=
 * delete 记忆、可重试（绑定增量注册后再解析）；派生空（deriveTaskStoreDir 返回
 * dir === ''）= 解析中占位 '' 永驻——warm 的 has 短路即不再重试。
 */
export interface ProjectContainerDirs {
  /** 记忆读数（同步；未命中/解析中/解析失败 = undefined + 触发懒解析） */
  resolve(projectId: string): string | undefined
  /** 预热（fire-and-forget 逐项目解析记忆；已记忆/解析中跳过——幂等） */
  warm(projectIds: readonly string[]): void
}

/**
 * projectId → 项目工作区根（ws_path canonical）记忆（bug 8b041612 修正缝：
 * modelingReportPresent 卷宗探测的 dir 语义 = 工作区根，非容器库目录——两缝分置）。
 * 记忆化脚手架与 ProjectContainerDirs 同构（resolve 只读记忆 + warm 预热 + 解析中占位
 * ''），但空结果策略相反：本缝空（项目未注册 / ws_path 空白）= delete 记忆、下次触发
 * 可重试；ContainerDirs 派生空 = 占位永驻不重试（分叉点见其接口注释）。分叉为有意保留，
 * 两缝不预合并——第三缝出现时再抽通用工厂（空结果策略即工厂的参数化差异）。
 */
export interface ProjectWorkspaceRoots {
  /** 记忆读数（同步；未命中/解析中/解析失败 = undefined + 触发懒解析） */
  resolve(projectId: string): string | undefined
  /** 预热（fire-and-forget 逐项目解析记忆；已记忆/解析中跳过——幂等） */
  warm(projectIds: readonly string[]): void
}

// ─────────────────────────── 专家团装配面（experts 服务可选消费——AGENTS 1.6 配方） ───────────────────────────

// 随包预设专家档案目录（FORGE_EXPERTS_ROOT_DIR）随 expert-squad 收回另立子提案移出本包；
// experts 消费一律经下方可选消费配方现查（AGENTS 1.6）；随包 experts/ 的 registerRoot
// 注册行归 host/index.ts 装配面（builtin-redistribution）。

/** 本包包名（registerRoot 的 pluginName 实参——专家实例 ID 前缀 `插件名#键`，proposal
 *  expert-squad-default-routing D6 寻址契约；缺席 = expert-squad 侧回落 `plugin` 前缀，
 *  experts.<实例ID> 配置键结构性不命中）。 */
export const FORGE_PACKAGE_NAME = '@dsh-forge/task-loop' as const

/**
 * experts 服务结构最小面（expert-squad registry 收窄——本插件不依赖该包，结构兼容消费；
 * get 的 fail-loud 错误语义（expert not found / disabled: <key>）由实现侧承担，本面原样透传）。
 */
export interface ExpertsServiceFace {
  /** 按键取档案（不存在/禁用 → 实现侧 fail-loud 抛错，消息含键名）。reasoning = experts
   *  服务折叠应答档位（①条目 > ②档案 frontmatter > ③defaultAgentOptions——expert-squad
   *  buildEntry 单源；'low'|'medium'|'high'，缺省 = 不下发 effort）。
   *  返回面由 lib/api ExpertProfile 派生（expert-profile-contract-to-lib——档案形状单源，
   *  与改前手写字段清单逐字段一致：name/personaMd 必填，title/tools/model/provider/reasoning
   *  可选；不带 expertKey 注解）。 */
  get(
    key: string,
  ): Pick<ExpertProfile, 'name' | 'personaMd'> &
    Partial<
      Pick<
        ExpertProfile,
        'title' | 'tools' | 'model' | 'provider' | 'reasoning'
      >
    >
  /** 可用专家键枚举（默认只含启用项——includeDisabled 显式开启才含禁用；缺席 = 实现面
   *  未供枚举，消费方回落 fail 提示经 list_experts 自查）。 */
  list?(opts?: {
    includeDisabled?: boolean
  }): readonly { readonly name: string }[]
  /** 追加 plugin 内置层 root（只登记不重扫——生效须显式 refresh 一次；pluginName = 实例
   *  ID 前缀，FORGE_PACKAGE_NAME 单源）。 */
  registerRoot(ctx: Context, dir: string, pluginName?: string): void
  /** 整体重扫（registerRoot 后的显式生效面；结构可选——缺席 = 实现无刷新语义）。 */
  refresh?(): Promise<void>
}

/** claim 链消费的专家档案投影（ExpertEntry 收窄——persona 组装所需最小字段集；
 *  由 lib/api ExpertProfile 契约派生（expert-profile-contract-to-lib——档案形状单源），
 *  不再手写档案字段。 */
export type ForgeExpertProfile = Pick<ExpertProfile, 'name' | 'personaMd'> &
  Partial<
    Pick<ExpertProfile, 'title' | 'tools' | 'model' | 'provider' | 'reasoning'>
  > & {
    /** 取用面注解（bug 17734753）：本次解析最终生效的专家键（任务 expert 列取用）；
     *  仅 claim 结果带回消费，persona/spawn 组装面不读。 */
    readonly expertKey?: string
  }

/**
 * spawn 组装消费的档案工具/模型投影（expert-squad-forge 1.4——ForgeExpertProfile 再收窄：
 * tools → deriveWorkerToolFilter 的 allow 并集面、model → agentOptions.model 覆盖；
 * 缺席键 = 对应组装面回落现状）。
 */
export interface WorkerDispatchProfile {
  readonly tools?: readonly string[]
  readonly model?: string
  readonly provider?: string
  /** experts 服务折叠应答档位（spawn 组装 reasoning 三级合成的取数面——缺省不下发） */
  readonly reasoning?: 'low' | 'medium' | 'high'
}

/** 档案取用面：按专家键取档案（core 零 IO 纪律——IO 全在本面闭包内）。
 *  专家键只取任务 expert 列（task-loop-expert-carried-tasks Goal #2——类型映射与
 *  settings 类型键路由退役）；键缺席 = 返回 undefined（persona 仅程序段形态兼容，
 *  派发走通用 worker 档）；键在场而档案缺失/禁用 = experts.get 错误原样外抛
 *  （claim 期 fail-loud——键拼错同样阻断派发且消息含键名，任务留 pending）。
 *  命中档案时生效键以 expertKey 注解随档案带回（bug 17734753——claim 两径合一取回）。 */
export type ExpertProfileResolver = (
  expertKey?: string,
) => Promise<ForgeExpertProfile | undefined>

/** 专家不可用三态（M2 experts 事件化——查询返回形态决定，三态报错文案各自可区分） */
export type ExpertUnavailableKind = 'pool-absent' | 'not-found' | 'disabled'

/** 专家键不可用（fail-loud——claim/spawn 链把明确报错上抛，任务留 pending 可修后重派） */
export class ExpertUnavailableError extends Error {
  constructor(
    readonly kind: ExpertUnavailableKind,
    message: string,
  ) {
    super(message)
    this.name = 'ExpertUnavailableError'
  }
}

/**
 * 专家查询发射缝现查包装（forge/expert-profile-query serial——四返回形态 → 三态报错/档案：
 * 档案对象 = 投影带回；{ miss: 'not-found' } / { miss: 'disabled' } / undefined（专家池
 * 未装载）= 各自的明确报错（ExpertUnavailableError，kind 可判别）。ready 屏障语义同前。
 */
export async function queryExpertProfileOrThrow(
  emit: PluginEventEmit,
  key: string,
): Promise<ForgeExpertProfile> {
  const result = await queryForgeExpertProfile(emit, { key })
  if (result === undefined) {
    throw new ExpertUnavailableError(
      'pool-absent',
      `专家池未装载（expert-squad 未安装或档案 registry 未就绪）——expert '${key}' 无法解析`,
    )
  }
  if ('miss' in result) {
    throw new ExpertUnavailableError(
      result.miss,
      result.miss === 'not-found'
        ? `expert '${key}' 不存在——可用专家经 list_experts 工具列出后自查`
        : `expert '${key}' 已禁用——启用该专家或改派其它专家（可用键经 list_experts 列出）`,
    )
  }
  return {
    name: result.name,
    ...(result.title !== undefined ? { title: result.title } : {}),
    personaMd: result.personaMd,
    ...(result.tools !== undefined ? { tools: result.tools } : {}),
    ...(result.model !== undefined ? { model: result.model } : {}),
    ...(result.provider !== undefined ? { provider: result.provider } : {}),
    ...(result.reasoning !== undefined ? { reasoning: result.reasoning } : {}),
    // 生效键随档案带回（bug 17734753——claim 两径合一取回）
    expertKey: key,
  }
}

/** 建档案取用面（装配单例——core claim 链经依赖注入消费；专家查询发射缝缺席 = undefined 不注入） */
export function createExpertProfileResolver(deps: {
  /** forge/expert-profile-query serial 发射面（ctx.serial 最小能力面——tool-family
   *  expertQueryEmitOf 现查绑定；M2 起 experts 服务键零读取） */
  readonly emit: PluginEventEmit
  /** 装配期 refresh 完成屏障（expert-squad-forge 1.10——首调先等待本 promise 结算）。 */
  readonly ready?: Promise<void>
  /** 诊断发射缝（查询降级/报错抛出点留痕；缺席 = 零 emit） */
  readonly diag?: ForgeDiagEmitFace
}): ExpertProfileResolver {
  return async (
    expertKey?: string,
  ): Promise<ForgeExpertProfile | undefined> => {
    await deps.ready
    // 专家键只取调用方传入的任务 expert 列（缺席 = undefined，persona 仅程序段、
    // 派发走通用档——池未装载且未指定键不报错）。
    if (expertKey === undefined) return undefined
    return queryExpertProfileOrThrow(deps.emit, expertKey)
  }
}

// ─────────────────────────── 通用 worker 兜底路由档位（code-design 模块④——同结算门异路由） ───────────────────────────

/** worker agentOptions 路由级（contracts WorkerRouteLevel 同族形态——provider/model 成对 + reasoning 档位） */
export type WorkerAgentOptions = {
  readonly provider: string
  readonly model: string
  readonly reasoningEffort?: 'low' | 'medium' | 'high'
}

/** 派发路由档位（模块④）：expert = experts 在场且档案命中；generic = 缺席/未命中兜底档。
 *  同结算门异路由：settle 核不感知本档位（结构性不变量）。 */
export interface WorkerRouteProfile {
  readonly kind: 'expert' | 'generic'
  /** generic = 父会话 agentOptions 原样继承（provider/model 同源） */
  readonly agentOptions?: WorkerAgentOptions
  /** 工具宽度骨架（allow/deny 矩阵求值在 dispatch-core/assemble deriveWorkerToolFilter） */
  readonly toolFilter?: {
    readonly allow?: readonly string[]
    readonly deny: readonly string[]
  }
  /** 人格（generic = 程序段缺省档——triage 侧 GENERIC_TRIAGE_PERSONA 单源；expert 侧 persona 由既有链组装） */
  readonly persona?: string
}

/**
 * 派发路由档位解析（消费点现查单源——AGENTS 1.6：experts 在场性每次派发调用期求值，
 * 检测结果永不 memoize；expertsOf 现查缝由装配方闭包注入）。专家键只取任务 expert 列
 * （task-loop-expert-carried-tasks Goal #2——类型映射与 context.expert 路由退役）。
 * experts 在场且档案命中 → expert 档位；服务整体缺席、专家键缺席/未命中 → generic 档位 +
 * emitDiag info 留痕（不静默）；专家档案缺席（bug d14b0b6c——「expert not found: <key>」
 * 缺席族抛错）或被禁用（「expert disabled: <key>」——被指派专家禁用按通用档派发）→
 * generic 档位 + emitDiag info 留痕（fail-soft 不停环——三铁律与 experts 服务缺席同构：
 * 现查/fail-soft/emitDiag）；其余档案键坏（registry unavailable 等真实故障）→ 原样外抛
 * （fail-loud 入重试上限，既有判据保留——服务故障仍 loud 可见）。
 */
export async function resolveWorkerProfile(
  deps: {
    /** experts 现查缝：每次调用期求值返回取用面（缺席 = undefined）；禁缓存其结果 */
    readonly expertsOf: () => ExpertProfileResolver | undefined
    /** 父会话 agentOptions 现值（generic 档继承源——spawn 请求同源透传） */
    readonly parentAgentOptions: () => WorkerAgentOptions | undefined
    /** 诊断发射缝（generic 降级留痕） */
    readonly diag?: ForgeDiagEmitFace
  },
  expertKey?: string,
): Promise<WorkerRouteProfile> {
  const experts = deps.expertsOf()
  if (experts === undefined) {
    emitForgeDiag(deps.diag, {
      level: 'info',
      event: 'worker-route',
      message: `experts 服务缺席——任务走通用 worker 兜底档（agentOptions 父会话继承）`,
    })
    return { kind: 'generic', agentOptions: deps.parentAgentOptions() }
  }
  let profile: Awaited<ReturnType<ExpertProfileResolver>>
  try {
    profile = await experts(expertKey)
  } catch (cause) {
    // 档案缺席族（expert not found: <key>）与禁用族（expert disabled: <key>——被指派专家
    // 禁用按通用档派发）= generic 兜底 fail-soft 不停环（bug d14b0b6c——首行保真键名，
    // 诊断可判）；其余故障原样外抛（fail-loud 判据保留）
    const message = cause instanceof Error ? cause.message : String(cause)
    if (/^expert (?:not found|disabled):/m.test(message)) {
      emitForgeDiag(deps.diag, {
        level: 'info',
        event: 'worker-route',
        message: `专家档案${message.startsWith('expert disabled') ? '被禁用' : '缺席'}（${message.split('\n')[0]}）——走通用 worker 兜底档（fail-soft 不停环）`,
      })
      return { kind: 'generic', agentOptions: deps.parentAgentOptions() }
    }
    throw cause
  }
  if (profile === undefined) {
    emitForgeDiag(deps.diag, {
      level: 'info',
      event: 'worker-route',
      message: `experts 在场但任务无命中档案（专家键缺席或未命中）——走通用 worker 兜底档`,
    })
    return { kind: 'generic', agentOptions: deps.parentAgentOptions() }
  }
  return {
    kind: 'expert',
    // agentOptions 折叠（workerAgentOptionsOf 四级链——档案级成对整组 a599db30；不成对回落
    // 父会话继承）：bug 14984d4f 语义保留——档案 provider+model 成对在场时路由对抵达 spawn
    agentOptions:
      workerAgentOptionsOf({
        profile: {
          ...(profile.provider !== undefined
            ? { provider: profile.provider }
            : {}),
          ...(profile.model !== undefined ? { model: profile.model } : {}),
          ...(profile.reasoning !== undefined
            ? { reasoning: profile.reasoning }
            : {}),
        },
      }) ?? deps.parentAgentOptions(),
    ...(profile.tools !== undefined
      ? {
          toolFilter: {
            allow: [...profile.tools],
            deny: [],
          } satisfies WorkerRouteProfile['toolFilter'],
        }
      : {}),
  }
}
