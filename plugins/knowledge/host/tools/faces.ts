// 结构化消费面（定位：业务——插件对 dsh 宿主服务的消费面锚定）。
// 官方服务一律按官方类型消费（AGENTS 1.12）：官方服务本地镜像接口已退役，服务面以
// 官方包类型的 Pick/投影收窄；数据面（会话事件、事件载荷子面）保留消费子集并就地
// 收窄到消费字段。dshHomePath 为官方 boot provide 的根服务（app-boot 同款 declare
// module 同形扩充承担类型面；运行期 strict=false 懒查）。
import type { Context } from '@deepseek-ai/cordis'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import type { ToolsService } from '@deepseek-ai/dsh-tools'
import type { PromptSection, SystemPrompt } from '@deepseek-ai/dsh-system-prompt'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { Workspace, WorkspaceRegistry } from '@deepseek-ai/dsh-workspace'
import type { KnowledgeService } from '../service/index.js'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** 官方 boot dshHomePath 服务（app-boot provide——根路径访问器函数，缺席可降级） */
    dshHomePath?: typeof dshHomePath
  }
}

/**
 * 官方 workspaceRegistry 行消费投影（官方 Workspace 的 path/title 消费子集——id 以
 * 运行期 string 形态消费；官方行面其余字段零消费）。
 */
export type KnowledgeWorkspaceRow = Pick<Workspace, 'path' | 'title'> & {
  readonly id: string
}

/**
 * 官方 workspaceRegistry 消费投影（官方 WorkspaceRegistry 同步读位——list/get 两法
 * 消费子集；get 参数以运行期 string 形态消费）。
 */
export interface KnowledgeWorkspaceRegistryFace {
  list(): readonly KnowledgeWorkspaceRow[]
  get(id: string): KnowledgeWorkspaceRow | undefined
}

/** 会话头 cwd 消费子面（官方 SessionHeader 消费字段） */
export interface ToolSessionHeaderFace {
  readonly cwd?: string
}

/** 消息 content 块消费子面（text 块拼接归因——其余块零消费） */
export interface SessionContentBlockFace {
  readonly type?: string
  readonly text?: string
}

/** 会话事件数据消费子面（归因派生消费字段：turn 锚点 + user 消息载荷子集——防御读取面） */
export interface SessionEventDataFace {
  readonly turn?: number
  readonly source?: { readonly kind?: string }
  readonly content?: readonly SessionContentBlockFace[]
}

/**
 * 会话事件消费子面（官方 SessionEvent 消费切片：type 判别位以运行期 string 消费，
 * data 载荷 = 官方事件载荷联合 ∪ 归因派生消费子面——后者供窄面替身构造）。
 */
export type SessionEventFace = {
  readonly type: string
  readonly data: SessionEvent['data'] | SessionEventDataFace
}

/** 会话事件日志子面（官方 Session.snapshotEvents 同形——返回事件快照数组） */
export interface ToolSessionEventsFace {
  snapshotEvents(
    fromSeq?: number,
    toSeqExclusive?: number,
  ): readonly SessionEventFace[]
}

/** 会话消费子面（官方 Session 消费字段子集：id = recall_logs 分组键 + cwd + 事件读位） */
export interface ToolSessionFace {
  readonly id: string
  /** 官方 session.header.cwd 读取位（dsh-tool-fs 同型：exec.agent.session.header.cwd） */
  readonly header?: ToolSessionHeaderFace
  /** 兼容位：会话顶层 cwd（结构面允许双读，真实现只有 header.cwd） */
  readonly cwd?: string
  /**
   * 事件日志子面（可选——归因派生缝）：缺席 = 派生降级双 NULL + warn diag
   * （web/RPC 径无 session 同走双 NULL，正常降级零 warn）。
   */
  readonly events?: ToolSessionEventsFace
  /**
   * 官方 Session 同步读位直挂形态（session.snapshotEvents 方法——真机 Session 形状，
   * eventsSnapshot private 无 events 属性）。events 子面缺席时回落，两者皆缺席才降级
   * 双 NULL（sessionContextOf 唯一取数缝）。
   */
  readonly snapshotEvents?: ToolSessionEventsFace['snapshotEvents']
}

/** agent 消费子面（官方 Agent 消费字段子集：session = 其驱动的活会话） */
export interface ToolAgentFace {
  readonly session: ToolSessionFace
}

/** tool 执行上下文消费面（官方 ToolRunContext 消费子集——插件仅消费会话身份） */
export interface ToolExecFace {
  readonly agent?: ToolAgentFace
}

/** 提示词段形状（官方 PromptSection 同名消费——name/order/text 消费字段） */
export type KnowledgePromptSection = PromptSection

/** 第三方目录键声明项（plugin-forge DirKeyEntry 结构同形——消费面最小字段集） */
export interface KnowledgeDirKeyDeclaration {
  /** 目录键（插件前缀命名空间，如 knowledge.root；forge.* 保留段禁止占用） */
  readonly dirKey: string
  /** 一句话语义（forgeDirs 输出 description 同源） */
  readonly description: string
  /** 解析器（纯函数零 IO——入参为 forge 锚上下文子面） */
  resolve(ctx: { readonly forgeDir?: string }): string
  /** 声明方标识（同名互撞点名两方用） */
  readonly declaredBy?: string
}

/** 插件对宿主 ctx 的消费面（官方服务按官方类型投影消费——必需服务静态 inject 声明） */
export interface KnowledgeContextFace {
  /** dsh 官方 tool 注册面（官方 ToolsService 消费投影） */
  readonly tools: Pick<ToolsService, 'register'>
  /** dsh 官方系统提示词面（官方 SystemPrompt 消费投影） */
  readonly systemPrompt: Pick<SystemPrompt, 'section'>
  /**
   * Cordis 反射面消费投影（可选——'knowledge' 服务 provide 防御通道；provide 返回位
   * 按运行期 disposer 形态消费，抛/缺席 = 零生效 fail-soft）。可选服务消费不经反射：
   * 走 get 懒查。
   */
  readonly reflect?: {
    provide(name: string, service: KnowledgeService): () => void
  }
  /**
   * Cordis 事件发射面子面（可选结构面——真 Context 结构兼容）：storage 域埋点经装配期
   * 注入的诊断发射面（DIAG_EVENT 类型化 emit——docs/conventions/diagnostic-emit-discipline.md）。
   */
  readonly emit?: (
    event: 'diag/log',
    payload: import('@dsh-forge/lib-api/diag').DiagEventPayload,
  ) => void
  /** 官方 workspaceRegistry（inject 硬声明——直取成员零缺席分支） */
  readonly workspaceRegistry: KnowledgeWorkspaceRegistryFace
  /** 可选服务类型化懒查入口（ctx.get(name, false)——dshHomePath 消费缝） */
  readonly get?: Pick<Context, 'get'>['get']
}
