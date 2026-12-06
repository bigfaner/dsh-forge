// commands · /forge-spec 指令 handler 主体（非 exit 分支，roadmap-prompt-and-review-hint 1.1）：
// 官方 /plan handler 同型（@deepseek-ai/dsh-plan-mode lib/index.js:223-230）——先切换再 steer。
// 输入不是 exit 时：先经 collab/pending.ts 的 recordSpecIntent 记下进入（不带锚；无回合
// 立即写事件，回合中挂起单槽），再把尾随文本与附件作为用户消息经 agent.steer 排入会话；
// 排入消息的那一步，装配读挂起意图，协作段已非空。exit 分支（roadmap-prompt-and-review-hint 1.2）：
// 输入恰为 exit 时经 recordSpecExit 写入退出事件，不弹确认（提问通道缝在场也零调用——
// 指令是用户亲手开关，与官方 /plan off 同型不确认）；exit 带附件返回 error（官方 /plan off
// 带附件同型）。定义体（roadmap-prompt-and-review-hint 1.3）：createForgeSpecDefinition
// 照官方 /plan 定义体（lib/index.js:188-196）——definitionId 经 brandString(...) 铸造、
// input.hint 用法提示、input.attachments 显式为 true（否则带附件的提交在进入 handler
// 前就被注册表判错，「exit 带附件」分支永远走不到）。
// 指令自身的回执在界面直接显示，不进模型上下文；尾随文本是用户消息，不属于回执。
import { brandString } from '@deepseek-ai/dsh-brand'
import {
  recordSpecExit,
  recordSpecIntent,
  type SpecIntentDeps,
  type SpecApplies,
} from '../collab/pending.js'
import type { SpecAskFace } from '../faces.js'

/** 指令名（无前导斜杠——官方 CommandDefinition.name 口径）。 */
export const FORGE_SPEC_COMMAND_NAME = 'forge-spec'

/** definitionId 铸造值（官方 /plan 以宿主包名为源——definitionId: brandString(...) 同型）。 */
export const FORGE_SPEC_DEFINITION_ID = '@dsh-forge/spec'

/** 官方 attachment 内容块消费切片（/plan input.attachments 直排进消息 content，本层零解释）。 */
export type ForgeSpecAttachment = unknown

/**
 * dsh agent 的 steer 结构化最小面（官方 Agent.steer 消费切片——零上游 import，
 * spec host/faces.ts 同纪律）：真实现结构兼容，运行期由宿主装配注入。
 */
export interface ForgeSpecSteerAgentFace {
  /** 指令 handler 所在会话（recordSpecIntent 的会话显式入参）。 */
  readonly session: object
  /** 把用户消息排入会话（官方 steer——排队不阻断，回执即时返回）。 */
  steer(message: unknown): void
}

/** 官方 command invocation 消费切片（/plan handler 入参形状——rawInput + attachments）。 */
export interface ForgeSpecCommandInvocation {
  readonly agent: ForgeSpecSteerAgentFace
  readonly rawInput: string
  readonly attachments: readonly ForgeSpecAttachment[]
}

/** 官方 command result 消费切片（{ kind, text }——回执面）。 */
export interface ForgeSpecCommandResult {
  readonly kind: 'success' | 'error'
  readonly text: string
}

/**
 * 用户消息铸造（官方 dsh-llm createUserMessage 语义结构化最小面：id 铸造 + role/content/
 * source——task-loop faces forgeUserMessage 同纪律，零上游 import）。
 * 附件在前、文本块在后（官方 /plan 同序）；无尾随文本时不带文本块。
 */
function forgeSpecUserMessage(
  attachments: readonly ForgeSpecAttachment[],
  message: string,
): unknown {
  const content = [
    ...attachments,
    ...(message === '' ? [] : [{ type: 'text', text: message }]),
  ]
  return {
    id: crypto.randomUUID(),
    role: 'user',
    content,
    source: { kind: 'user' },
  }
}

/** 回执措辞（官方 /plan 同型双措辞——now 立即生效 / next-step 下一步起生效）。 */
function entryReceipt(applies: SpecApplies): string {
  return applies === 'now'
    ? '已进入 Spec 状态（立即生效）。带文本与附件可作为消息继续；退出请用 /forge-spec exit。'
    : '进入 Spec 状态（自下一步起生效）。带文本与附件可作为消息继续；退出请用 /forge-spec exit。'
}

/** 回执措辞（exit——官方 /plan off 同型不确认；now 立即生效 / next-step 下一步起生效）。 */
function exitReceipt(applies: SpecApplies): string {
  return applies === 'now'
    ? '已退出 Spec 状态（立即生效）。'
    : '退出 Spec 状态（自下一步起生效）。'
}

export interface ForgeSpecCommandDeps {
  /** 挂起/立即写入时点单源（collab/pending.ts——sink + agents 回合边界 + 单槽 pending）。 */
  readonly intent: SpecIntentDeps
  /**
   * 提问通道现查缝（SpecAskFace，与 exit_spec / transition_spec 同缝）。exit 分支是用户
   * 亲手开关，不弹确认——缝在场时零调用；声明在此供测试夹具真实接入替身并断言零提问。
   */
  readonly askOf?: () => SpecAskFace | undefined
}

/**
 * /forge-spec handler 工厂：exit 分支与非 exit 进入分支（官方 /plan 先 set 再 steer 同型）。
 * exit（trim 后恰为 "exit"）：带附件返回 error（零事件、零排入、零提问）；否则经
 * recordSpecExit 写退出事件（不弹确认——缝在场也零调用），回执按 applies 双措辞。
 * 非 exit：先 recordSpecIntent 记下进入（{ active: true, slug: null }，不带锚），再把
 * trimmed 尾随文本与附件作为一条用户消息经 agent.steer 排入会话。
 */
export function createForgeSpecHandler(
  deps: ForgeSpecCommandDeps,
): (invocation: ForgeSpecCommandInvocation) => ForgeSpecCommandResult {
  return ({
    agent,
    rawInput,
    attachments,
  }: ForgeSpecCommandInvocation): ForgeSpecCommandResult => {
    const message = rawInput.trim()
    if (message === 'exit') {
      if (attachments.length > 0) {
        return {
          kind: 'error',
          text: 'exit 不接受附件：请去掉附件后重发 /forge-spec exit。',
        }
      }
      const { applies } = recordSpecExit(deps.intent, agent.session)
      return { kind: 'success', text: exitReceipt(applies) }
    }
    // 先记下进入（不带锚）：无回合立即写事件，回合中挂起单槽——顺序红线，
    // 排入消息的那一步被处理后协作段必须已非空。
    const { applies } = recordSpecIntent(deps.intent, agent.session, {
      active: true,
      slug: null,
    })
    // 再排入消息：尾随文本与附件作为用户消息（官方 /plan——非空才排）。
    if (message !== '' || attachments.length > 0) {
      agent.steer(forgeSpecUserMessage(attachments, message))
    }
    return { kind: 'success', text: entryReceipt(applies) }
  }
}

/** 官方 CommandDefinition 消费切片（dsh-commands——registry.register 捕获面，结构兼容）。 */
export interface ForgeSpecCommandDefinition {
  /** definitionId（brandString 铸造——官方 /plan 同型）。 */
  readonly definitionId: string
  readonly name: typeof FORGE_SPEC_COMMAND_NAME
  readonly description: string
  /** input 面：hint 提示 + attachments 显式声明接受附件（官方 /plan 同型）。 */
  readonly input: {
    readonly hint: string
    readonly attachments: true
  }
  readonly handler: ReturnType<typeof createForgeSpecHandler>
}

/**
 * /forge-spec 指令定义体（官方 /plan lib/index.js:188-196 同型）：
 * definitionId 经 brandString 铸造；input.attachments 必须显式为 true——否则带附件的
 * 提交在进入 handler 之前就被注册表判错，「exit 带附件报错」分支永远走不到；
 * input.hint 同 /plan 的 "[off|message]" 形态给出用法提示。handler 复用既有
 * createForgeSpecHandler（1.1/1.2 交付的进入与 exit 分支本体）。
 */
export function createForgeSpecDefinition(
  deps: ForgeSpecCommandDeps,
): ForgeSpecCommandDefinition {
  return {
    definitionId: brandString(FORGE_SPEC_DEFINITION_ID),
    name: FORGE_SPEC_COMMAND_NAME,
    description: '采访需求，达成共识，形成 Spec',
    input: {
      hint: '输入你的想法，或直接回车，我会步步追问，直至达成共识、形成 Spec；输入 exit 退出',
      attachments: true,
    },
    handler: createForgeSpecHandler(deps),
  }
}
