// host 装配 ctx 服务取法面（从 index.ts 装配根拆出）：workspaceRegistry 官方原语 →
// 域端口投影、gitWorktree 能力服务惰性取法、sessionPersistence root 锚定取法、
// workspace 主检出路径解析。必要依赖直取（inject 声明后 cordis 门内可达）。
import type { Context } from '@deepseek-ai/cordis'
import { WorkspaceId } from '@deepseek-ai/dsh-workspace'
import { rootCtxOf } from '@dsh-forge/lib-util'
import type { OfficialRegistryFace } from '../projects/registry-adapter.js'
import {
  GIT_WORKTREE_SERVICE,
  type GitWorktreeServiceFace,
  type SessionPersistenceFace,
  type WorkspaceRegistryFace,
} from '../worktrees/index.js'
import { isGitWorktreeServiceFace } from './worktrees-port.js'
import type { ProjectsDomainDb } from './domain-db.js'
import type { TypertAssemblyCtxFace } from './typert-remotes.js'

/** 插件 ctx 面 = 官方 Context + Typert 装配窄面交集（服务键按官方 Context 登记类型消费） */
export type ProjectPluginCtx = Context & TypertAssemblyCtxFace

/** 官方 workspaceRegistry face（projects 域 + worktrees 域双投影交集——同一官方实体） */
export type RegistryFace = OfficialRegistryFace & WorkspaceRegistryFace

/**
 * registry 缺省面 = ctx.workspaceRegistry 具名服务取法——必要依赖直取。官方原语
 * （list/get 同步、WorkspaceId 品牌 id）→ 域端口投影（string 入参经官方品牌工厂恒等过桥）。
 */
export function createDefaultRegistryFace(
  face: ProjectPluginCtx,
): RegistryFace {
  const registry = face.workspaceRegistry
  return {
    list: () => registry.list(),
    get: (id) => registry.get(WorkspaceId(id)),
    create: (path, title) => registry.create(path, title),
    delete: (id) => registry.delete(WorkspaceId(id)),
    resolveByPath: (path) => registry.resolveByPath(path),
  }
}

/** gitWorktree 能力服务惰性取法（官方 ctx.get typed 现查；缺席/劣形 = undefined fail-soft） */
export function readGitWorktreeCapability(
  ctx: ProjectPluginCtx,
): GitWorktreeServiceFace | undefined {
  try {
    const raw = ctx.get?.(GIT_WORKTREE_SERVICE)
    return isGitWorktreeServiceFace(raw) ? raw : undefined
  } catch {
    return undefined
  }
}

/** sessionPersistence root 锚定取法（符号键根 ?? face 双探针；缺席/异常 = undefined fail-soft——bug bf4f3851：ctx.root 属性取法触发 cordis 1.1.0 inject 门控） */
export function rootServiceOf(
  face: ProjectPluginCtx,
): (name: string) => SessionPersistenceFace | undefined {
  const typertRootFace = rootCtxOf(face) as {
    get?: (name: string) => SessionPersistenceFace | undefined
  }
  return (name: string): SessionPersistenceFace | undefined => {
    try {
      const value = typertRootFace.get?.(name)
      return value === undefined || value === null ? undefined : value
    } catch {
      return undefined
    }
  }
}

/**
 * workspace 主检出路径解析（三运行时事实自装配 forge-dirs-unification §2.4/§2.6）：
 * project.db main 行 ws_path 优先，缺席经官方 registry 直探兜底（fail-soft = null）。
 */
export function createWorkspacePathOf(deps: {
  readonly domainDb: ProjectsDomainDb | undefined
  readonly registryOf: () => OfficialRegistryFace | undefined
}): (projectId: string) => Promise<string | null> {
  return async (projectId: string): Promise<string | null> => {
    const main = deps.domainDb?.repos.workspaces.getMain(projectId)?.wsPath
    if (typeof main === 'string' && main !== '') return main
    try {
      const entry = await deps.registryOf()?.get(WorkspaceId(projectId))
      return typeof entry?.path === 'string' && entry.path !== ''
        ? entry.path
        : null
    } catch {
      return null
    }
  }
}
