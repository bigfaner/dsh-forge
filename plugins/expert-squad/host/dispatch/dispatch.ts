// dispatch/dispatch —— 通道一委派工具 delegate_expert（fix-1 agentPreset 通道重
// 设计）：组装内核（compose.ts）→ 官方 ctx.subagents.startActivation 正门
// （dsh-subagent 0.2.2-rc.1——startContinuable/ContinuableStartSpec 已移除，
// SubagentStartRequest.persona/toolFilter 字段同步移除）。专家 persona 与工具
// 白名单的注入通道 = request.agentPreset（官方正本核销：subagent README:63-65
// Child presets 段——in-process spawn 接受独立 agentPreset，无选择继承父组合；
// preset 承载 = tools + prompt sections 声明式组合，agent-preset-registry README；
// preset 行由 host/preset-rows.ts 装载期批量预注册 + 增删同步）。
//
// 结算语义：startActivation 在 provider 发布子会话（child 存在）时即 resolve，
// 工具随即返回「已派发 + childId + 追问指引」，不等待子会话 turn——成果经官方
// 子会话记录可见（delivery: "parent" = 结算通知回父会话模型面）、追问经
// dsh-tool-subagent-control send_message（回复回会话流）。白名单 fail-closed 语义
// 不在本层复刻：由 host/index.ts 的 agent/created 监听器把台账 allow 经官方
// ctx.tools.restrict 落到子 agent scope（preset 层工具对其为 inherited，可掩）。
//
// 诚实降级：presetProbe 名册（可用 preset id 集）不含本专家 preset id = 该专家
// preset 行缺席/装载失败——emitDiag warn + 请求面不携 agentPreset（回落父组合）
// + 结果面 degradedNote 明示，不阻载派发、不阻载插件。
//
// subagent/end 监听仅驱动面板状态（ExpertRunPanelState，供 fetch 路由面取数），
// 不写会话流：监听体内零 session emit、零 send、零 tool 调用。

import type {
  SubagentActivationSpec,
  SubagentRunEndInfo,
  SubagentRuntime,
} from '@deepseek-ai/dsh-subagent'
import { defineTool, type InferValue } from '@deepseek-ai/dsh-tools'
import type { ExpertsService } from '../registry.js'
import type { DiagEmit } from '../registry.js'
import { ExpertToolError, withUnknownKeyDrop } from '../tools.js'
import type {
  ExpertToolDefinition,
  TextContentBlock,
  ToolRegisterFace,
} from '../tools.js'
import { createExpertComposer } from './compose.js'

// ---------------------------------------------------------------------------
// faces（官方 ctx.subagents 结构最小面——md-mermaid faces 同法）
// ---------------------------------------------------------------------------

/** 派发 parent（官方 SubagentStartRequest.parent——exec.agent 同型）。 */
export type ParentAgent = SubagentActivationSpec['parent']

/** 停止原因子面（end 事件载荷内字段）。 */
export type SubagentStopReason = SubagentRunEndInfo['stopReason']

/** 官方 subagent 服务派发面（startActivation 正门——type-only Pick 自官方 SubagentRuntime 单源，不手抄签名）。 */
export type SubagentsStartFace = Pick<SubagentRuntime, 'startActivation'>

/** preset 在场探针面：返回可用 preset id 集（broken 行剔除）；undefined = 探针缺席（agentPresets 面不可用），无校验直派。 */
export type PresetProbe = () =>
  | readonly string[]
  | undefined
  | Promise<readonly string[] | undefined>

/** 官方 subagent 生命周期事件缝（仅消费 subagent/end）。 */
export interface SubagentEventsFace {
  /** 订阅 end 边；返回 disposer（cordis ctx.on 同型）。 */
  on(
    event: 'subagent/end',
    listener: (info: SubagentRunEndInfo) => void,
  ): () => void
}

/** 官方会话存储读缝窄面（ctx.sessions SessionStore.get——按 childId 借子会话，读事件快照取终止码）。 */
export interface ChildSessionStoreFace {
  /** 按 id 借会话；未在留/非本进程 = undefined（官方 SessionStore.get 同型窄面）。 */
  get(
    id: string,
  ): { snapshotEvents(from?: unknown): readonly unknown[] } | undefined
}

/** 委派工具的执行上下文子面（官方 ToolRunContext 消费字段子面）。 */
export interface DelegateRunContext {
  /** 发起委派的 agent（= SubagentStartRequest.parent，缺席即 fail-loud）。 */
  readonly agent?: ParentAgent
  /** 调用方取消信号（canonical 取消通道，原样透传 spec.signal）。 */
  readonly signal: AbortSignal
}

// ---------------------------------------------------------------------------
// 面板运行状态（subagent/end 监听的唯一落点——纯 UI 数据，不进会话流）
// ---------------------------------------------------------------------------

/** 一次委派的面板状态行。 */
export interface ExpertRunPanelEntry {
  readonly childId: string
  readonly expert: string
  readonly messageId: string
  /** end 边到达后记录的停止原因；在场 = 已结算。 */
  readonly stopReason?: SubagentStopReason
  /** stopReason === 'error' 时经官方会话存储缝取到的终止错误码（子会话末条 turn/end 的 reason.error.code，如 RATE_LIMIT）；不可得 = 缺席。 */
  readonly errorCode?: string
  /** 终止指引（stopReason === 'error' 时恒在场）：取到码 = 「子会话因 X 终止」+ 重派指引；取不到 = 官方折叠兜底文案。 */
  readonly errorGuidance?: string
}

/** 面板运行状态存储（dispatched 由工具写入、ended 仅由 end 监听写入）。 */
export class ExpertRunPanelState {
  private readonly runs = new Map<string, ExpertRunPanelEntry>()

  markDispatched(childId: string, expert: string, messageId: string): void {
    this.runs.set(childId, { childId, expert, messageId })
  }

  markEnded(
    childId: string,
    stopReason: SubagentStopReason,
    errorCode?: string,
  ): void {
    const hit = this.runs.get(childId)
    if (hit === undefined) return // 非本插件派发的运行——面板不管
    // 候选 b 接入点（本卡不实现）：stopReason === 'error' 且 errorCode 为限流类时，
    // 可经 startActivation 正门受限重派（30/60/120 秒退避、至多 2 次、重派去重）。
    // 前提 = 并发预算联动先落地（AGENTS §4 并行上限 3 无共享计数），否则限流尖峰下
    // 重派是负优化——见 .forge/probes/819ea945-*/modeling-report.md §3/§4。
    this.runs.set(childId, {
      ...hit,
      stopReason,
      ...(stopReason === 'error'
        ? {
            errorCode,
            errorGuidance: errorTerminationGuidance(childId, errorCode),
          }
        : {}),
    })
  }

  list(): ExpertRunPanelEntry[] {
    return [...this.runs.values()]
  }
}

/** 终止指引（候选 c 兜底文案 + 候选 a 取码透传的模型/面板可见面）。 */
export function errorTerminationGuidance(
  childId: string,
  errorCode?: string,
): string {
  return errorCode !== undefined
    ? `子会话因 ${errorCode} 终止（childId=${childId}）；建议查该子会话回合日志确认细节后经 delegate_expert 重派。`
    : `终止原因被官方折叠为 error（childId=${childId}）；建议查该子会话回合日志后重派。`
}

/**
 * 候选 a 取码：按 childId 经官方会话存储缝（ctx.sessions SessionStore.get）借子会话，
 * 读事件快照末条 turn/end 的 reason.error.code（dsh-session TurnEndReasonMap.error
 * → dsh-llm LlmFailure.code）。任一环缺席/形状漂移/抛错 = undefined（候选 c 兜底，
 * 不伪造原因）。E5 判别：近路（child agent 引用）不通——startActivation 只回
 * SubagentActivation{childId,name,messageId,result,dispose}，无 agent/session 面；
 * 绕道（会话存储缝）类型面可达，运行期在留性由结构守卫兜底。
 */
function readChildErrorCode(
  childId: string,
  sessions: ChildSessionStoreFace | undefined,
): string | undefined {
  if (sessions === undefined) return undefined
  try {
    const session = sessions.get(childId)
    if (session === undefined || typeof session.snapshotEvents !== 'function')
      return undefined
    const events = session.snapshotEvents()
    for (let i = events.length - 1; i >= 0; i--) {
      const event = events[i] as
        | {
            type?: unknown
            data?: { reason?: { kind?: unknown; error?: { code?: unknown } } }
          }
        | undefined
      if (event?.type !== 'turn/end') continue
      const reason = event.data?.reason
      if (reason?.kind !== 'error') return undefined // 末条 turn/end 非 error = 无终止码可取
      const code = reason.error?.code
      return typeof code === 'string' && code.length > 0 ? code : undefined
    }
    return undefined
  } catch {
    return undefined
  }
}

/** observeSubagentEnd 可选依赖面（取码缝 + 诊断发射面）。 */
export interface SubagentEndObservationDeps {
  /** 官方会话存储读缝（ctx.sessions）——缺席 = 取码路径未接线，恒走兜底。 */
  readonly sessions?: ChildSessionStoreFace
  /** 诊断发射面——子代理异常终止 warn（AGENTS §7 不静默）。 */
  readonly diag?: DiagEmit
}

/**
 * 订阅 subagent/end → 仅写面板状态。返回 disposer（fiber 卸载即退订）。
 * 监听体契约：不进会话流（零 session 写、零 send、零 tool 调用）；会话存储缝只读。
 * stopReason === 'error' 时经 sessions 缝取终止码（readChildErrorCode）+ diag warn
 * 留痕（带 childId 与码/原因不可得）；非 error 分支零取码零 diag。
 */
export function observeSubagentEnd(
  events: SubagentEventsFace,
  panel: ExpertRunPanelState,
  deps?: SubagentEndObservationDeps,
): () => void {
  return events.on('subagent/end', (info) => {
    if (info.stopReason !== 'error') {
      panel.markEnded(info.id, info.stopReason)
      return
    }
    const errorCode = readChildErrorCode(info.id, deps?.sessions)
    panel.markEnded(info.id, info.stopReason, errorCode)
    deps?.diag?.(
      'warn',
      'expert-squad-child-error-stop',
      errorCode !== undefined
        ? `子代理异常终止（childId=${info.id}，错误码=${errorCode}）`
        : `子代理异常终止（childId=${info.id}，原因不可得——官方折叠为 error，建议查子会话回合日志）`,
    )
  })
}

// ---------------------------------------------------------------------------
// delegate_expert 工具
// ---------------------------------------------------------------------------

export const DELEGATE_EXPERT_TOOL_NAME = 'delegate_expert' as const

/** delegate 入参 schema（作者方言——defineTool 唯一真源；task 非空串约束在执行点）。 */
const DELEGATE_PARAMETERS = {
  expert: {
    type: 'string',
    required: true,
    description: 'Expert key to delegate to (see list_experts)',
  },
  task: {
    type: 'string',
    required: true,
    description: "Full task text delivered as the child's first message",
  },
} as const

/** delegate 输出 schema（ValueSchemaSpec 方言——成功支唯一支，顶层严格；无嵌套对象）。 */
const DELEGATE_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    dispatched: { type: 'boolean', const: true, required: true },
    expert: { type: 'string', required: true },
    childId: { type: 'string', required: true },
    messageId: { type: 'string', required: true },
    degradedNote: {
      type: 'string',
      description:
        "Present only when the expert's preset row was absent and the dispatch fell back to the parent composition.",
    },
  },
} as const

export type DelegateToolResult = InferValue<typeof DELEGATE_OUTPUT_SCHEMA>

/** 追问指引（B2：工具结果携带——追问经 send_message，回复回会话流；委派后指引面：
 * 异常终止的可见落点 = 面板 run-state 读口条目 errorCode/errorGuidance）。 */
export const FOLLOW_UP_GUIDANCE =
  '已派发，成果将由子会话异步产出并出现在会话流中。' +
  '追问请继续对该专家说话或经 subagent send_message 发送（回复回会话流，continuation 同上下文）。' +
  '若子会话异常终止，expert-squad 面板 run-state 读口的对应条目会带终止原因（errorCode）与重派指引。'

/** 工厂依赖面。 */
export interface DelegateToolDeps {
  /** 取用 API（服务键 experts——禁用/不存在在此 fail-loud，AD1）。 */
  readonly registry: ExpertsService
  /** 官方 subagent 服务（startActivation 正门）。 */
  readonly subagents: SubagentsStartFace
  /** 面板运行状态（派发点写入 dispatched 行）。 */
  readonly panel: ExpertRunPanelState
  /** 派发 provider 名（in-process 才支持 agentPreset——派发面由装配钉死）。 */
  readonly provider: string
  /** preset 在场探针（可用 preset id 名册，每派发现调禁 memoize——AGENTS 1.6）；
   *  缺席 = 无校验直派（agentPreset 恒携带，官方启动时对未知 id fail-loud）。 */
  readonly presetProbe?: PresetProbe
  /** 诊断发射面（preset 缺席降级 warn——AGENTS §7 不静默）；缺席 = 降级仅结果面明示。 */
  readonly diag?: DiagEmit
}

const text = (t: string): TextContentBlock => ({ type: 'text', text: t })

/** 任务首行截短为创建标签（官方 label：短描述，持久化为子会话创建标牌）。 */
export function delegateLabel(task: string): string {
  const firstLine = task.trim().split(/\r?\n/, 1)[0] ?? ''
  return firstLine.length > 60 ? `${firstLine.slice(0, 57)}...` : firstLine
}

/**
 * 工厂：delegate_expert 工具定义（不注册——注册走 registerDelegateExpertTool）。
 * execute：组装内核取档案（禁用/不存在 fail-loud 原样上抛）→ preset 在场探针 →
 * startActivation → 接受点即结算返回 childId。
 */
export function createDelegateExpertTool(
  deps: DelegateToolDeps,
): ExpertToolDefinition {
  const compose = createExpertComposer(deps.registry)

  const tool = defineTool({
    name: DELEGATE_EXPERT_TOOL_NAME,
    description:
      "Delegate a task to a registered expert: starts a child subagent bound to the expert's preset (persona + tool whitelist composed by the expert-squad plugin) with the task as its first message. Settles at acceptance (returns childId); the child's output streams into the session afterwards. Follow-ups go through subagent send_message.",
    parameters: DELEGATE_PARAMETERS,
    output: {
      schema: DELEGATE_OUTPUT_SCHEMA,
      render: (_args, value) => {
        const note =
          value.degradedNote !== undefined
            ? `（降级：${value.degradedNote}）`
            : ''
        return [
          text(
            `已派发给 ${value.expert}（childId=${value.childId}）。${note}${FOLLOW_UP_GUIDANCE}`,
          ),
        ]
      },
    },
    async execute(args, exec?: DelegateRunContext) {
      // 方言外约束（作者方言字符串无 minLength）——执行点 fail-loud：空任务照常会派发
      // 一个空首消息的子会话，必须在触达组装/派发前拒收。
      if (args.task.length === 0) {
        throw new ExpertToolError(
          `${DELEGATE_EXPERT_TOOL_NAME}: task must be a non-empty string`,
        )
      }
      if (exec?.agent === undefined) {
        throw new ExpertToolError(
          `${DELEGATE_EXPERT_TOOL_NAME}: no calling agent context — delegation requires a parent agent`,
        )
      }
      const { expert, task } = args
      const parent = exec.agent
      const signal = exec.signal
      const request = await compose(expert, task) // 不存在/禁用 → ExpertAccessError 原样上抛（AD1）
      // preset 在场探针（每派发现调，禁 memoize）：名册不含本专家 preset id =
      // preset 行缺席/装载失败 → 诚实降级（warn + 不携 agentPreset + degradedNote）。
      let presetApplied = true
      let degradedNote: string | undefined
      const roster = await deps.presetProbe?.()
      if (roster !== undefined && !roster.includes(request.agentPreset)) {
        presetApplied = false
        degradedNote = `专家 preset「${request.agentPreset}」缺席或装载失败——本次委派未携带该专家 persona 与工具白名单（回落父组合）`
        deps.diag?.(
          'warn',
          'expert-squad-preset-absent',
          `delegate_expert 诚实降级：${degradedNote}（expert=${expert}）`,
        )
      }
      // Root cause: 官方 dsh-subagent 0.2.2-rc.1（DSH Desktop 宿主装载正本）的
      // SubagentActivationSpec 要求嵌套 request 字段——扁平 spec 使 startActivation
      // 首行 assertSubagentMaxDepth(spec.request.maxDepth) 读 undefined 即 TypeError；
      // 0.2.2-rc.5 类型面又回到扁平。双形态并载：顶层字段喂 rc.5 线宿主、嵌套 request
      // 喂 rc.1 线宿主（两线运行期均为结构读取，多余键互不干扰）。类型锚 = 本仓 rc.5
      // 声明（无 request 键），故嵌套键经一次显式断言并载。
      const activationRequest = {
        prompt: request.prompt as [TextContentBlock],
        parent,
        ...(presetApplied ? { agentPreset: request.agentPreset } : {}),
        ...(request.agentOptions !== undefined
          ? { agentOptions: request.agentOptions }
          : {}),
      }
      const spec = {
        provider: deps.provider,
        label: delegateLabel(task),
        signal,
        delivery: 'parent',
        ...activationRequest,
        request: activationRequest,
      } as SubagentActivationSpec
      const start = await deps.subagents.startActivation(spec) // 发布点即结算
      deps.panel.markDispatched(start.childId, expert, start.messageId ?? '')
      const result: DelegateToolResult = {
        dispatched: true,
        expert,
        childId: start.childId,
        messageId: start.messageId ?? '',
        ...(degradedNote !== undefined ? { degradedNote } : {}),
      }
      return result
    },
  })
  return tool
}

/** 注册 delegate_expert（官方 tools.register 正门——插件宿主半 apply 内全局调用，D1）。
 *  注册缝套未知键丢弃包装（withUnknownKeyDrop——丢弃层即注册链最外层）。 */
export function registerDelegateExpertTool(
  registryFace: ToolRegisterFace,
  deps: DelegateToolDeps,
): void {
  registryFace.register(withUnknownKeyDrop(createDelegateExpertTool(deps)))
}
