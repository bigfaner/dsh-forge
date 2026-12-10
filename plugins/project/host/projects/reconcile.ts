// reconcile 启动对账（plugin-project 1.10，design-key-flows §3 矩阵）：
// 逐行对账三对象——project_projects 实体行 / project_workspaces 关系行 / registry 行。
// 处置面：relink（ws_path 找回单向修引用）/ 删行（registry 找不回——与事件侧同终态，留痕整行）/
// 孤儿降级保留（不自动清理——孤儿工作区只提示不删）。三层防御：单项降级 → 整体降级 → 记账失败吞掉，
// 永不抛断启动；全程异常经 emitDiag。
import { existsSync } from 'node:fs'
import type { ReconcileReport } from '@dsh-forge/lib-api/dto/project'
import type { DiagEventPayload } from '@dsh-forge/lib-diag'
import {
  parseWorktreePorcelain,
  spawnGitWorktreePorcelain,
} from '@dsh-forge/lib-path/project-root'
import type { ProjectsRepo, WorkspacesRepo } from '../db/repositories/index.js'
import { diag } from './errors.js'
import type { ProjectRegistryPort } from './registry-adapter.js'
import type { WorkspaceRow } from '../db/row-types.js'

type DiagPayload = Omit<DiagEventPayload, 'process'>

export interface ReconcileDeps {
  readonly projects: ProjectsRepo
  readonly workspaces: WorkspacesRepo
  readonly registry: ProjectRegistryPort
  /** 盘上在场探测缝（缺省 = existsSync；测试注入桩） */
  readonly pathPresent?: (path: string) => boolean
  /**
   * git porcelain 缝（knowledge-worktree-multi-checkout §8.8 补存量径——形制同 pathPresent
   * 替身点）：入参 = 项目 main 行 ws_path，返回该仓在场 worktree 根目录清单（含主检出自身，
   * 跳过归消费面）。缺省 = `git worktree list --porcelain` 真探针 + parseWorktreePorcelain
   * 解析单源；测试注入桩。
   */
  readonly gitWorktreeList?: (mainWsPath: string) => readonly string[]
  readonly onDiag?: ((payload: DiagPayload) => void) | undefined
}

const defaultGitWorktreeList = (mainWsPath: string): readonly string[] =>
  parseWorktreePorcelain(spawnGitWorktreePorcelain(mainWsPath)).map(
    (entry) => entry.path,
  )

const normKey = (p: string): string => p.replaceAll('/', '\\').toLowerCase()

/** 单行对账（关系行 × registry × 盘上）——抛错 = 单项降级（由逐项循环承接）。 */
async function reconcileRow(
  deps: ReconcileDeps,
  row: WorkspaceRow,
  projectTitle: string,
  report: ReconcileReport,
): Promise<void> {
  const { registry, workspaces } = deps
  const pathPresent = deps.pathPresent ?? ((p: string) => existsSync(p))
  if (row.memberRole === 'worktree') {
    // worktree 行收敛（spec sidebar-official-followups §2.4，与事件侧同终态）：
    // registry 缺席 = worktree 记录指向已不存在的官方 workspace（官方删除后）——
    // 目录已删 → 标记 cleaned（删成员行，与事件侧「成员行删净」同终态，info 留痕；
    // 重入幂等：行已删，下次对账零动作）；目录在场 → 行保留 = 「目录残留」标记
    // （warn 留痕，重入可再收敛）。registry 命中 → 行保留 degraded（禁删禁自动重挂）；
    // 盘上目录消失 → 行保留 + warn（封存判定承接会话面，关系表不清理）。
    const entry = await registry.get(row.workspaceId)
    if (entry === undefined) {
      if (!pathPresent(row.wsPath)) {
        workspaces.deleteByWsPath(row.wsPath)
        diag(deps.onDiag, {
          level: 'info',
          event: 'project-reconcile-worktree-cleaned',
          message: `worktree 记录指向的官方 workspace 已删且目录已删——标记 cleaned（成员行移出管理，幂等）：${row.wsPath}`,
          projectId: row.projectId,
          cwd: row.wsPath,
        })
        return
      }
      diag(deps.onDiag, {
        level: 'warn',
        event: 'project-reconcile-degraded',
        message: `worktree 记录指向的官方 workspace 已删而目录残留——行保留「目录残留」标记（重入可再收敛）：${row.wsPath}`,
        projectId: row.projectId,
        cwd: row.wsPath,
      })
      return
    }
    if (!pathPresent(row.wsPath)) {
      diag(deps.onDiag, {
        level: 'warn',
        event: 'project-reconcile-degraded',
        message: `worktree 行盘上目录消失——行保留不清理：${row.wsPath}`,
        projectId: row.projectId,
        cwd: row.wsPath,
      })
    }
    return
  }
  // main 行：registry 命中且 path 一致 → 通过
  const entry = await registry.get(row.workspaceId)
  if (entry !== undefined && entry.wsPath === row.wsPath) {
    if (!pathPresent(row.wsPath)) {
      diag(deps.onDiag, {
        level: 'warn',
        event: 'project-reconcile-degraded',
        message: `main 行 ws_path 目录消失——记账提示不删（孤儿工作区同语义）：${row.wsPath}`,
        projectId: row.projectId,
        cwd: row.wsPath,
      })
    }
    return
  }
  // workspace_id 悬空：ws_path 找回 → relink（UPDATE workspace_id，单向修应用侧）
  const found = await registry.resolveByPath(row.wsPath)
  if (found !== undefined) {
    if (row.id !== null)
      workspaces.updateWorkspaceRef(row.id, found.workspaceId)
    report.repaired.push({
      projectId: row.projectId,
      workspaceId: found.workspaceId,
      action: 'relinked',
    })
    return
  }
  // 找不回 → 删行（对账反转 B9——与事件侧同终态，不再 registry.create 重建）：删 main 关系行
  // + projects 实体行，emitDiag 留痕整行，官方侧零写入；失败经单项降级承接（下次启动重试）。
  workspaces.deleteByWsPath(row.wsPath)
  deps.projects.delete(row.projectId)
  diag(deps.onDiag, {
    level: 'warn',
    event: 'project-reconcile-deleted',
    message: `对账删行：registry 找不回（悬空引用且 ws_path 未命中）——projects 行与 main 关系行删除：${row.wsPath}（${projectTitle}）`,
    projectId: row.projectId,
    cwd: row.wsPath,
  })
}

/**
 * 补存量 worktree 行（knowledge-worktree-multi-checkout §8.8）：项目 main 行在场且目录
 * 可达时，按 `git worktree list` 清单给缺席的 worktree 成员行补行——先于逐行对账
 * （否则当轮补出的行会被 worktree 分支处置）。幂等靠 findByWsPath 跳过 + 表 UNIQUE(ws_path)；
 * workspace_id 沿用 ensureWorkspace（registry.create find-or-create）懒物化，失败 fail-soft
 * 行仍落（workspace_id 置空，后续对账 relink 径自愈）。git 失败单项降级不抛断启动。
 */
async function backfillWorktreeRows(
  deps: ReconcileDeps,
  projectId: string,
  mainRow: WorkspaceRow,
): Promise<void> {
  const gitWorktreeList = deps.gitWorktreeList ?? defaultGitWorktreeList
  let entries: readonly string[]
  try {
    entries = gitWorktreeList(mainRow.wsPath)
  } catch (cause) {
    throw new Error(
      `git worktree list 失败（补存量单项降级）：${mainRow.wsPath}：${String(cause)}`,
    )
  }
  const mainKey = normKey(mainRow.wsPath)
  for (const wtPath of entries) {
    const wsPath = wtPath.trim()
    if (wsPath === '' || normKey(wsPath) === mainKey) continue
    // 幂等跳过：行已在场（精确匹配 findByWsPath——与 mainPathOf 同一精确串口径）
    if (deps.workspaces.findByWsPath(wsPath) !== undefined) continue
    // workspace_id 沿用 ensureWorkspace 懒物化；失败 fail-soft 行仍落（置空占位）
    let workspaceId = ''
    try {
      workspaceId = (await deps.registry.create(wsPath)).workspaceId
    } catch (cause) {
      diag(deps.onDiag, {
        level: 'warn',
        event: 'project-reconcile-item-degraded',
        message: `补存量 worktree 行的 ensureWorkspace 失败（fail-soft 行仍落，workspace_id 置空待 relink 自愈）：${wsPath}：${String(cause)}`,
        projectId,
        cwd: wsPath,
      })
    }
    const now = new Date().toISOString()
    deps.workspaces.insert({
      id: null,
      projectId,
      workspaceId,
      wsPath,
      memberRole: 'worktree',
      boundAt: now,
      createdAt: now,
    })
  }
}

/**
 * 启动对账：两表全量（含归档）逐行 + registry 孤儿扫描；三层防御永不抛断启动。
 * 孤儿（registry 有实体而两表无行）只提示不删。补存量 worktree 行 pass 先于逐行对账。
 */
export async function reconcileAtStartup(
  deps: ReconcileDeps,
): Promise<ReconcileReport> {
  const report: ReconcileReport = { repaired: [], orphans: [] }
  try {
    const known = new Set<string>()
    const pathPresent = deps.pathPresent ?? ((p: string) => existsSync(p))
    for (const project of deps.projects.list({ includeArchived: true })) {
      // 补存量 pass（先于逐行对账）：main 行在场且目录可达才触发；git 失败单项降级
      const mainRow = deps.workspaces.getMain(project.id)
      if (mainRow !== undefined && pathPresent(mainRow.wsPath)) {
        try {
          await backfillWorktreeRows(deps, project.id, mainRow)
        } catch (cause) {
          diag(deps.onDiag, {
            level: 'warn',
            event: 'project-reconcile-item-degraded',
            message: `补存量 worktree 行单项降级（不抛断启动）：${String(cause)}`,
            projectId: project.id,
          })
        }
      }
      for (const row of deps.workspaces.listByProject(project.id)) {
        known.add(normKey(row.wsPath))
        try {
          await reconcileRow(deps, row, project.title, report)
        } catch (cause) {
          // 单项降级：该行放弃，其余行继续
          diag(deps.onDiag, {
            level: 'warn',
            event: 'project-reconcile-item-degraded',
            message: `对账单项降级（${row.memberRole} ${row.wsPath}）：${String(cause)}`,
            projectId: project.id,
          })
        }
      }
    }
    // registry 有实体而两表无行 → 孤儿工作区只提示不删
    for (const entry of await deps.registry.list()) {
      if (!known.has(normKey(entry.wsPath))) {
        report.orphans.push({
          workspaceId: entry.workspaceId,
          wsPath: entry.wsPath,
        })
      }
    }
  } catch (cause) {
    // 整体降级：对账失败不抛断启动
    diag(deps.onDiag, {
      level: 'error',
      event: 'project-reconcile-degraded',
      message: `启动对账整体降级（记账留痕，启动继续）：${String(cause)}`,
    })
  }
  return report
}
