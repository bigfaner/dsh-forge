// worktree 服务行维护步骤拆分（createWorktreeRpcService 私有步骤——依赖单向：
// runtime → 本件；deps/警告出口显式传参）。关系行落删承载面留在 service.ts
// 白名单内，经 WorktreeRowWrites 显式传参注入。
import { mkdirSync, readdirSync, existsSync } from 'node:fs'
import { defaultEnsureDirAcl, worktreeNameOf } from './git-client.js'
import type { WorktreeServiceDeps, WorkspaceRegistryFace } from './service.js'

/** 关系行写缝显式传参面（service.ts 白名单内实现） */
export interface WorktreeRowWrites {
  recordWorktreeRow(
    projectRoot: string,
    worktreePath: string,
    workspaceId: string | undefined,
  ): void
  clearWorktreeRow(worktreePath: string): void
}

/** 行维护协作切片（绑定表失效锚 / 预铸 ACL / workspace 前移创建） */
export interface WorktreeRowMaintenance {
  /** 绑定表失效锚薄封装（恒不抛——刷新失败 = 表停在旧快照，下次 boot/注册自愈） */
  notifyWorktreeSetChanged(worktreePath?: string): Promise<void>
  /** 树目录预铸（先建空目录并在此刻补可继承 ACE——git worktree add 检出文件出生即继承） */
  precastDirAcl(path: string): Promise<void>
  /** 官方 workspace 前移创建（幂等 find-or-create——失败 fail-soft 不回滚 git 树） */
  ensureWorkspaceId(path: string): Promise<string | undefined>
}

export function createRowMaintenance(
  deps: WorktreeServiceDeps,
  warn: (message: string) => void,
  resolveWorkspaceRegistry: () => WorkspaceRegistryFace,
): WorktreeRowMaintenance {
  const notifyWorktreeSetChanged = async (
    worktreePath?: string,
  ): Promise<void> => {
    if (deps.onWorktreeSetChanged === undefined) return
    try {
      await deps.onWorktreeSetChanged(worktreePath)
    } catch (cause) {
      warn(
        `[git-worktree] 绑定表刷新锚失败（fail-soft——表停旧快照，下次 boot/注册自愈）：${String(cause)}`,
      )
    }
  }
  // 树目录预铸——先建空目录并在此刻补可继承 ACE（空目录上 grant 毫秒级），git worktree add
  // 检出的每个文件出生即继承；非空/已存在路径不授权（createWorktree 按 path-exists 拒）。
  const precastDirAcl = async (path: string): Promise<void> => {
    try {
      if (!existsSync(path)) mkdirSync(path, { recursive: true })
      if (readdirSync(path).length === 0) {
        await (
          deps.ensureDirAcl ??
          ((p: string) => defaultEnsureDirAcl(p, undefined, deps.debugDiag))
        )(path).catch((cause: Error) => {
          warn(
            `[git-worktree] 预铸目录 ACL 补权失败（fail-soft——沙箱拒绝时走 diagnose 技能）：${String(cause)}`,
          )
        })
      }
    } catch (cause) {
      warn(
        `[git-worktree] 预铸目录创建失败（fail-soft——git 自建目录路径不受影响）：${String(cause)}`,
      )
    }
  }
  // 官方 workspace 前移创建——幂等 find-or-create（realpath 归一，title 仅新建时生效）。
  // 失败 fail-soft 不回滚 git 树（官方 create 幂等，下次 list / find-or-create 自愈补齐）。
  const ensureWorkspaceId = async (
    path: string,
  ): Promise<string | undefined> => {
    const wsRegistry = resolveWorkspaceRegistry()
    try {
      return (await wsRegistry.create(path, worktreeNameOf(path))).id
    } catch (cause) {
      const message = `[git-worktree] 官方 workspace 前移创建失败（fail-soft——不回滚 git 树，下次 find-or-create 自愈）：${path}：${String(cause)}`
      warn(message)
      deps.createDiag?.(message)
      return undefined
    }
  }
  return { notifyWorktreeSetChanged, precastDirAcl, ensureWorkspaceId }
}
