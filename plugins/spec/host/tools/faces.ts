// spec host tools 结构化最小面（plugin-spec 1.4 → M10 官方取法收口：工具定义与执行
// 上下文一律消费官方 @deepseek-ai/dsh-tools 类型（ToolRunContext/ToolDefinition——AGENTS
// §1.12 官方服务按官方类型消费），本文件仅保留会话 cwd 归属路由两个助手。
// SpecToolSessionContext 是会话归属键路由的插件内契约（非官方镜像），保留。
import { ProjectKeyDerivationError } from '@dsh-forge/lib-path'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'

/** 会话上下文（tool 执行点可解析的会话身份——spec 只消费 cwd 归属键路由） */
export interface SpecToolSessionContext {
  /** 会话工作区根（官方 session.header.cwd）；非 agent 调用 = undefined */
  readonly cwd: string | undefined
}

/** exec → 会话上下文（无 agent / 无 session → cwd undefined——服务层派生失败 typed 拒绝） */
export function sessionContextOf(exec: ToolRunContext): SpecToolSessionContext {
  const session = exec.agent?.session
  if (session === undefined) return { cwd: undefined }
  return { cwd: session.header?.cwd }
}

/**
 * 会话 → cwd 归属路由（22 tool 共用路由口）：cwd 缺席 = typed 拒绝
 *（ProjectKeyDerivationError——与服务层派生门同码 ERR_PROJECT_KEY_DERIVATION，tool 面提前拦截同因）。
 */
export function requireSessionCwd(exec: ToolRunContext): string {
  const { cwd } = sessionContextOf(exec)
  if (cwd === undefined || cwd === '') {
    throw new ProjectKeyDerivationError()
  }
  return cwd
}
