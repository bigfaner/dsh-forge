// worktree 注册行塌缩迁移（knowledge-worktree-multi-checkout §2，与 runSeedMigration
// 并排挂在开库装配期——不走 schema 版本门，标记行入 seed_migration 同表）：
// 判别（事务外，git IO）→ 单一事务落库（注册行与域行删除 + 标记行）。
// · 判别不依赖 project 端口（开库装配期应答方未必就绪）：git 可用时经
//   resolveMainCheckoutRoot 判非首条目；git 不可用/目录不可达时 canonicalWsPath 回退
//   词法上 MARKER_PATTERN 兜底；全局库行（scope='global'）排除在判别之外。
// · 幂等：标记行（source = 'worktree-row-collapse:v1'）在场即整体跳过。
import type Database from '@dsh-forge/lib-db'
import { MARKER_PATTERN } from '@dsh-forge/lib-path'
import {
  resolveMainCheckoutRoot,
  spawnGitWorktreePorcelain,
  type GitPorcelainRunner,
} from '@dsh-forge/lib-path/project-root'
import { canonicalWsPath, deleteRegistryRowCascade } from './registry.js'
import { withImmediateTransaction } from './concurrency.js'
import {
  KNOWLEDGE_MIGRATE_EVENT,
  emitStorageDiag,
  storageDiag,
  type DiagEmitter,
} from './diag.js'

/** seed_migration 标记行 source（与种子迁移同表不同键） */
export const WORKTREE_ROW_COLLAPSE_SOURCE = 'worktree-row-collapse:v1'

/** 迁移入参（gitRunner = git porcelain 探针缝——生产缺省 spawn 探针，测试注入桩） */
export interface WorktreeRowCollapseOptions {
  readonly emit?: DiagEmitter
  readonly gitRunner?: GitPorcelainRunner
}

/** 迁移终态 */
export interface WorktreeRowCollapseResult {
  /** done = 本轮已判别落库（removedRows 可为 0）；skipped-done = 标记行在场（幂等跳过） */
  readonly status: 'done' | 'skipped-done'
  readonly removedRows: number
}

/** 分隔符/尾分隔符归一（registry findWorktreeRow 同形——canonical 键双分隔符并防） */
function normPath(p: string): string {
  return p.replace(/[\\/]+$/, '').replace(/[\\/]+/g, '\\')
}

/**
 * 单行判别：git 可用 → 行在其仓 worktree 清单内且非首条目（主检出恒首条目）→ 待删；
 * 清单不含该行 → 非本仓 worktree 检出根，保留。git fail-soft / 目录不可达 →
 * canonicalWsPath 词法回退，命中 MARKER_PATTERN 兜底判删。
 */
function judgeRow(
  wsPath: string,
  gitRunner: GitPorcelainRunner,
): { doomed: boolean; fellBack: boolean } {
  const key = canonicalWsPath(wsPath)
  const probe = resolveMainCheckoutRoot(wsPath, gitRunner)
  if (probe.entries !== undefined) {
    const keyNorm = normPath(key)
    const inList = probe.entries.some((e) => normPath(e.path) === keyNorm)
    const isMain = normPath(probe.entries[0]!.path) === keyNorm
    return { doomed: inList && !isMain, fellBack: false }
  }
  return { doomed: MARKER_PATTERN.test(key), fellBack: true }
}

/** 非全局注册行（判别面——全局库行永不塌缩） */
function listProjectRows(
  db: Database.Database,
): { ws_path: string; scope: string }[] {
  return db
    .prepare<
      unknown[],
      { ws_path: string; scope: string }
    >(`SELECT ws_path, scope FROM knowledge_registry WHERE scope <> 'global'`)
    .all()
}

/**
 * worktree 注册行塌缩迁移入口（startSelfHostedStorage 开库后消费）：标记行在场即跳过；
 * 否则事务外判别全部非全局注册行，单一事务内逐行级联删除（注册行 + 域行，复用
 * registry.remove 语句体）并落标记行——中途失败整体回滚，下次启动重试。
 */
export function runWorktreeRowCollapseMigration(
  db: Database.Database,
  opts: WorktreeRowCollapseOptions = {},
): WorktreeRowCollapseResult {
  const done = db
    .prepare<
      unknown[],
      { n: number }
    >(`SELECT COUNT(*) AS n FROM seed_migration WHERE source = ?`)
    .get(WORKTREE_ROW_COLLAPSE_SOURCE)
  if (done !== undefined && done.n > 0) {
    return { status: 'skipped-done', removedRows: 0 }
  }

  const gitRunner: GitPorcelainRunner =
    opts.gitRunner ?? spawnGitWorktreePorcelain
  const doomed: string[] = []
  let fellBack = 0
  for (const row of listProjectRows(db)) {
    const verdict = judgeRow(row.ws_path, gitRunner)
    if (verdict.fellBack) fellBack += 1
    if (verdict.doomed) doomed.push(canonicalWsPath(row.ws_path))
  }

  const removedRows = withImmediateTransaction(db, () => {
    let removed = 0
    for (const key of doomed) {
      if (deleteRegistryRowCascade(db, key)) removed += 1
    }
    db.prepare(
      `INSERT INTO seed_migration (source, migrated_at, registry_rows, recall_rows)
       VALUES (?, ?, ?, 0)
       ON CONFLICT(source) DO UPDATE SET migrated_at = excluded.migrated_at, registry_rows = excluded.registry_rows`,
    ).run(WORKTREE_ROW_COLLAPSE_SOURCE, new Date().toISOString(), removed)
    return removed
  })

  if (fellBack > 0) {
    emitStorageDiag(
      opts.emit,
      storageDiag(
        'warn',
        KNOWLEDGE_MIGRATE_EVENT,
        `worktree 行塌缩：${fellBack} 行 git 探针不可用，MARKER_PATTERN 词法兜底判别`,
      ),
    )
  }
  emitStorageDiag(
    opts.emit,
    storageDiag(
      'info',
      KNOWLEDGE_MIGRATE_EVENT,
      `worktree 行塌缩完成：判删 ${doomed.length} 行、实际删除 ${removedRows} 行`,
    ),
  )
  return { status: 'done', removedRows }
}
