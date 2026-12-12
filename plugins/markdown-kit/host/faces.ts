// 结构化最小面（定位：业务——markdown-kit 对 dsh 宿主服务的消费形状锚定）。
// 官方面按官方类型消费（用户裁决 2026-12-09 显式类型化纪律）：ToolDefinition /
// ToolRunContext 直采官方 @deepseek-ai/dsh-tools 导出（仅 type-only import——
// dsh-tools 为定义期 devDependency，打包外置由宿主解析，零运行时依赖），
// 插件消费子面以 Pick 窄化表达；运行期真实现（ToolsService.register）结构兼容，
// 由 profile 装配注入。
import type { ToolDefinition, ToolRunContext } from '@deepseek-ai/dsh-tools'
import type { DiagEmitFace } from './convert/diag.js'

/** dsh 官方 ContentBlock 的文本块子面（output.render 产物） */
export interface TextContentBlock {
  readonly type: 'text'
  readonly text: string
}

/** tool 执行上下文（官方 ToolRunContext 窄化——插件仅消费会话 cwd 锚） */
export type ToolExecFace = Pick<ToolRunContext, 'agent'>

/** 注册面 tool 定义（官方 ToolDefinition 直采——defineTool 产物同型） */
export type MermaidToolDefinition = ToolDefinition

/** dsh tools 服务子面（官方 ToolsService.register） */
export interface ToolRegisterFace {
  /** 注册一枚 tool；返回注销器（Cordis effect disposer 同型） */
  register(definition: MermaidToolDefinition): () => void
}

/** 插件对宿主 ctx 的结构化消费面（真 Context 结构兼容） */
export interface MermaidPluginContextFace {
  /** dsh 官方 tool 注册面 */
  tools: ToolRegisterFace
  /**
   * Cordis 事件发射面子面（可选结构面）：doc-convert 域埋点经装配期注入的类型化
   * emit（DIAG_EVENT 域——diagnostic-emit-discipline）；缺席 = console 按级兜底，禁静默。
   */
  readonly emit?: DiagEmitFace
}
