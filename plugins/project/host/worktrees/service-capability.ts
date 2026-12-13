// worktree 服务能力面装配（createWorktreeRpcService 私有步骤——依赖单向：
// service/runtime → 本件；deps 显式传参）。
// bug 779422b0：能力缺席退路此前零日志静默（ext() 硬编码 resolveProject 恒 null）——
// desktop 单装态 chip 全零注入无法归因。fail-loud 留痕一次（warn 级，去重不刷屏）。
import { type GitWorktreeExtensionPoints } from './extension-points.js'
import type {
  GitWorktreeServiceFace,
  WorkspaceRegistryFace,
  WorktreeServiceDeps,
} from './service.js'

/** worktree 存放目录段（Port 投影/兜底扩展点/host 常驻装配三面单源——禁字面量散落；
 * service.ts 转出保持导出签名不变） */
export const WORKTREE_DIR_RELATIVE = '.forge/worktrees'

/** 能力面协作切片（ext / 能力在场判读 / workspaceRegistry 惰性解析） */
export interface WorktreeCapabilityFaces {
  /** 扩展点解析（能力缺席 = 独立模式默认扩展点——resolveProject 恒 null） */
  ext(): GitWorktreeExtensionPoints
  /** gitWorktree 能力服务在场判读（负结果缓存/解析缓存共同判据） */
  resolveGitWorktree(): GitWorktreeServiceFace | undefined
  /** workspaceRegistry 惰性解析（缺席 = 旧替身/降级面） */
  resolveWorkspaceRegistry(): WorkspaceRegistryFace
}

export function createCapabilityFaces(
  deps: WorktreeServiceDeps,
  warn: (message: string) => void,
): WorktreeCapabilityFaces {
  const resolveGitWorktree = (): GitWorktreeServiceFace | undefined =>
    typeof deps.gitWorktree === 'function'
      ? deps.gitWorktree()
      : deps.gitWorktree
  const resolveWorkspaceRegistry = (): WorkspaceRegistryFace =>
    typeof deps.workspaceRegistry === 'function'
      ? deps.workspaceRegistry()
      : deps.workspaceRegistry
  let capabilityAbsentWarned = false
  const ext = (): GitWorktreeExtensionPoints => {
    const capability = resolveGitWorktree()
    if (capability === undefined) {
      if (!capabilityAbsentWarned) {
        capabilityAbsentWarned = true
        warn(
          '[git-worktree] gitWorktree 能力服务未解析（插件未装载/git 在场探测未收口/provide 缺席）——worktree RPC 恒独立模式（resolveProject 恒 null，chip 零注入）',
        )
      }
      return {
        resolveProject: async () => null,
        getWorktreeDir: (root) => `${root}/${WORKTREE_DIR_RELATIVE}`,
      }
    }
    return capability.getExtensionPoints()
  }
  return { ext, resolveGitWorktree, resolveWorkspaceRegistry }
}
