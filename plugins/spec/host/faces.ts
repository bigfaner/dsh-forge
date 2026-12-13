// 结构化消费面（定位：业务——插件对 dsh 宿主服务的消费形状锚定；knowledge/tools 同型：
// 官方服务一律按官方类型投影消费——服务面以官方包类型的 Pick/投影收窄，零手写镜像）。
// 真实现（SystemPrompt / UserQuestionService / live Session）结构兼容，运行期由宿主装配注入。
import type { AgentRegistry } from '@deepseek-ai/dsh-agent'
import type { Context } from '@deepseek-ai/cordis'
import type { Session } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session/types'
import type { AssembleContext } from '@deepseek-ai/dsh-system-prompt'
import type { SystemPrompt } from '@deepseek-ai/dsh-system-prompt'
import type { ToolsService } from '@deepseek-ai/dsh-tools'
import type {
  AskUserQuestionItem,
  UserQuestionService,
} from '@deepseek-ai/dsh-user-questions'
import type { WorkspaceRegistry } from '@deepseek-ai/dsh-workspace'
import type {
  PluginEventEmit,
  PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import type { SessionProjectionsFace } from './collab/projection.js'

// 官方 AssembleContext 只声明 scope/signal，dsh-agent assembleContextFor 运行期携带
// agent；agent.session 经官方 Session 消费（header.origin 识别子会话装配、
// header.agentPreset + snapshotEvents 承载会话预设投影）。
export type SpecAssembleContext = Omit<AssembleContext, 'agent'> & {
  readonly agent?: {
    readonly id?: string
    readonly session?: Session
  }
}

// dsh 会话消费子面（官方 Session 消费字段子集——真实现按结构兼容注入）。
export interface SpecSessionFace {
  readonly header?: Session['header']
  snapshotEvents?(): readonly SpecSessionEventFace[]
}

// 会话事件数据面（官方载荷联合 ∪ 预设选择载荷子面；type 判别位以运行期 string 消费，
// 事件词汇表未收录键防御读取）。
export type SpecSessionEventFace = {
  readonly type: string
  readonly data: SessionEvent['data'] | SpecSessionEventDataFace | undefined
}

// 会话预设选择事件载荷子面（官方 agent-preset-registry agent-preset/selected 写入形状）。
export interface SpecSessionEventDataFace {
  readonly agentPreset?: string
}

export type SpecPromptSection = Parameters<SystemPrompt['section']>[0]

// userQuestions.ask 消费切片（官方 Pick 投影——装配方注入，每次执行现取）。
export type SpecAskFace = Pick<UserQuestionService, 'ask'>

// 问询条目（官方 AskUserQuestionItem——题干/选项/多选标记构造面）。
export type SpecAskQuestion = AskUserQuestionItem

// spec 插件 host ctx 消费面：必需服务（inject 硬声明）直取成员零缺席分支；可选面
// 经 `?` 声明并 fail-soft 消费。运行期由宿主装配注入真 Context（结构兼容投影）。
export interface SpecHostContext {
  readonly tools: Pick<ToolsService, 'register' | 'get'>
  readonly systemPrompt: Pick<SystemPrompt, 'section'>
  readonly workspaceRegistry: Pick<WorkspaceRegistry, 'list' | 'get'>
  readonly sessionProjections: SessionProjectionsFace
  readonly agents: Pick<AgentRegistry, 'turnBoundaryOf' | 'get'>
  readonly reflect?: Pick<Context, 'reflect'>['reflect']
  readonly get?: Pick<Context, 'get'>['get']
  readonly inject?: Pick<Context, 'inject'>['inject']
  readonly serial?: Pick<Context, 'serial'>['serial']
  readonly emit?: PluginEventEmit | undefined
  readonly on?: PluginEventOn | undefined
  readonly effect?: Pick<Context, 'effect'>['effect']
  readonly plugin?: Pick<Context, 'plugin'>['plugin']
}
