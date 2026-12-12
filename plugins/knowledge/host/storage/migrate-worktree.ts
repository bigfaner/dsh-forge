// worktree 注册行塌缩迁移（knowledge-worktree-multi-checkout §2/§3.3，与 runSeedMigration
// 并排挂在开库装配期——不走 schema 版本门，标记行入 seed_migration 同表）：
// 备份 → 判别（事务外，git IO）→ 单一事务落库（注册行与域行删除 + recall_logs 归并改写 +
// 主检出注册行 project_id 改写 + 标记行）。
// · 备份：迁移落库前先对本连接执行 PRAGMA wal_checkpoint(TRUNCATE) 把 WAL 里未
//   checkpoint 的已提交事务合回主文件，再整份复制为带时间戳的
//   <dbFile>.backup-<UTC时间戳>——迁移任何中断后人工回滚的锚；checkpoint 未完成
//   （外部连接持锁）时发 warn 并降级为「主文件 + -wal/-shm 三件套」备份；备份失败
//   即中止迁移（下次启动重试，不带病落库）。
// · 判别不依赖 project 端口（开库装配期应答方未必就绪）：git 可用时经
//   resolveMainCheckoutRoot 判非首条目；git 不可用且目录不可达时 canonicalWsPath 回退
//   词法上 MARKER_PATTERN 兜底；git 不可用而目录可达时不判删（无 git 分不清 worktree
//   与主检出，不删比误删安全）；全局库行（scope='global'）排除在判别之外。
// · 归并改写：worktree 键的 knowledge_recall_logs.project_id 改写为其主检出键
//   （历史召回记录不丢）；git 确认为主检出的注册行 project_id 改写为
//   projectKeyOf(canonical(ws_path))（lib-path resolveProjectKey 口径——先规范化再派生）。
// · 幂等：标记行（source = 'worktree-row-collapse:v1'）在场即整体跳过（零备份零写入）。
import type { SQLInputValue } from 'node:sqlite'
import { copyFileSync, existsSync, renameSync } from 'node:fs'
import type Database from '@dsh-forge/lib-db'
import { projectKeyOf, MARKER_PATTERN } from '@dsh-forge/lib-path'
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

/**
 * 注册行级联删除缝（与 registry.deleteRegistryRowCascade 同签名）——生产缺省真实
 * 语句体；测试侧组合根注入故障桩（事务回滚断言用），正式装配路径零测试切换。
 */
export type WorktreeRowRemover = (
  db: Database.Database,
  canonicalKey: string,
) => boolean

/** 迁移入参（gitRunner = git porcelain 探针缝；dbFile = 库文件路径——备份锚） */
export interface WorktreeRowCollapseOptions {
  readonly emit?: DiagEmitter
  readonly gitRunner?: GitPorcelainRunner
  /** 库文件路径（startSelfHostedStorage 传开库文件）——在场即迁移前落时间戳备份 */
  readonly dbFile?: string
  /** 注册行级联删除缝——缺省真实语句体，测试侧组合根注入故障桩 */
  readonly removeRegistryRow?: WorktreeRowRemover
}

/** 迁移终态 */
export interface WorktreeRowCollapseResult {
  /** done = 本轮已判别落库（removedRows 可为 0）；skipped-done = 标记行在场（幂等跳过） */
  readonly status: 'done' | 'skipped-done'
  readonly removedRows: number
  /** recall_logs 归并改写行数（worktree 键 → 主检出键） */
  readonly rewrittenRecallRows: number
  /** 主检出注册行 project_id 改写行数 */
  readonly rewrittenMainRows: number
}

/** 分隔符/尾分隔符归一（registry findWorktreeRow 同形——canonical 键双分隔符并防） */
function normPath(p: string): string {
  return p.replace(/[\\/]+$/, '').replace(/[\\/]+/g, '\\')
}

/** 备份文件名时间戳（UTC、不含冒号——Windows 文件名安全） */
function backupTimestamp(now: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return (
    `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}` +
    `T${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}Z`
  )
}

/** checkpoint 结果行（PRAGMA wal_checkpoint(TRUNCATE) 单行投影——只消费 busy 位） */
interface WalCheckpointRow {
  readonly busy: number
}

/**
 * WAL checkpoint TRUNCATE 尝试：TRUNCATE 模式把 WAL 中全部已提交事务合回主文件并把
 * WAL 文件截断为零——之后裸拷主文件即完整快照。返回是否完成：busy=1（其它连接的读
 * 事务挡住 checkpoint）或执行抛错（锁竞争 / IO）都视为未完成，由备份主流程发 warn
 * 并降级三件套备份。
 */
function tryCheckpointWal(db: Database.Database): boolean {
  try {
    const row = db
      .prepare<
        SQLInputValue | undefined,
        WalCheckpointRow
      >(`PRAGMA wal_checkpoint(TRUNCATE)`)
      .get()
    return row !== undefined && row.busy === 0
  } catch {
    return false
  }
}

/** 侧文件在场才拷（-wal/-shm 可能缺席——已 checkpoint 或非 WAL 形态的库） */
function copySideFileIfExists(from: string, to: string): void {
  if (existsSync(from)) copyFileSync(from, to)
}

/**
 * 迁移前库文件备份：先对本连接执行 PRAGMA wal_checkpoint(TRUNCATE) 把 WAL 里未
 * checkpoint 的已提交事务合回主文件（库开 WAL——上次会话异常退出时 WAL 带尾，
 * 裸拷主文件缺尾、恢复备份会丢行），再整份复制为 <dbFile>.backup-<时间戳>。
 * tmp 中转 + rename 收口——复制中断不残留半份备份占位名；备份失败上抛（迁移中止，
 * 下次启动重试）。
 * 降级（checkpoint 未完成，不静默继续——发 warn）：主文件 + 在场的 -wal/-shm 侧文件
 * 一并复制为三件套（<备份名>-wal / <备份名>-shm）。恢复：三件套须三文件同目录聚齐后
 * 以主文件名开库，SQLite 回放 WAL 补齐尾事务。
 */
function backupDbFile(
  db: Database.Database,
  dbFile: string,
  now: Date,
  emit: DiagEmitter | undefined,
): string {
  const backupFile = `${dbFile}.backup-${backupTimestamp(now)}`
  const tmpFile = `${backupFile}.${process.pid}.tmp`
  if (!tryCheckpointWal(db)) {
    emitStorageDiag(
      emit,
      storageDiag(
        'warn',
        KNOWLEDGE_MIGRATE_EVENT,
        `worktree 行塌缩：WAL checkpoint 未完成（外部连接持锁），备份改走主文件 + -wal/-shm 三件套`,
      ),
    )
    copySideFileIfExists(`${dbFile}-wal`, `${backupFile}-wal`)
    copySideFileIfExists(`${dbFile}-shm`, `${backupFile}-shm`)
  }
  copyFileSync(dbFile, tmpFile)
  renameSync(tmpFile, backupFile)
  return backupFile
}

/** 单行判别产出：doomed = worktree 行待删；confirmedMain = git 确认为主检出的注册行 */
interface RowVerdict {
  readonly key: string
  readonly doomed: boolean
  readonly confirmedMain: boolean
  /** git 探针成功时的所属主检出根（git 清单首条目——判别与归并共用，欠缺 = fallback 行） */
  readonly mainRoot: string | undefined
  /** git 探针失败且目录可达被保留的行（不判删——发 warn 诊断） */
  readonly keptGitUnavailable: boolean
}

/**
 * 单行判别：git 可用 → 行在其仓 worktree 清单内且非首条目（主检出恒首条目）→ 待删；
 * 清单首条目即该行 → 主检出注册行。git 探针失败时：
 * · 目录不可达（已回收的 worktree）→ canonicalWsPath 词法回退，命中 MARKER_PATTERN 兜底判删；
 * · 目录可达 → 不判删——没有 git 分不清 worktree 与主检出，不删比误删安全。迁移一次性
 *   （标记行），被保留行不会再被本迁移处理，残留的 worktree 注册行由归属解析的二级
 *   精确命中承接（有意取舍）。
 */
function judgeRow(wsPath: string, gitRunner: GitPorcelainRunner): RowVerdict {
  const key = canonicalWsPath(wsPath)
  const probe = resolveMainCheckoutRoot(wsPath, gitRunner)
  if (probe.entries !== undefined) {
    const keyNorm = normPath(key)
    const mainNorm = normPath(probe.entries[0]!.path)
    const inList = probe.entries.some((e) => normPath(e.path) === keyNorm)
    return {
      key,
      doomed: inList && keyNorm !== mainNorm,
      confirmedMain: inList && keyNorm === mainNorm,
      mainRoot: probe.entries[0]!.path,
      keptGitUnavailable: false,
    }
  }
  const dirReachable = existsSync(wsPath)
  return {
    key,
    doomed: dirReachable ? false : MARKER_PATTERN.test(key),
    confirmedMain: false,
    mainRoot: undefined,
    keptGitUnavailable: dirReachable,
  }
}

/** 非全局注册行（判别面——全局库行永不塌缩） */
function listProjectRows(
  db: Database.Database,
): { ws_path: string; scope: string }[] {
  return db
    .prepare<
      SQLInputValue | undefined,
      { ws_path: string; scope: string }
    >(`SELECT ws_path, scope FROM knowledge_registry WHERE scope <> 'global'`)
    .all()
}

/**
 * worktree 注册行塌缩迁移入口（startSelfHostedStorage 开库后消费）：标记行在场即跳过；
 * 否则先落库文件备份（dbFile 在场时），事务外判别全部非全局注册行，单一事务内——
 * ① worktree 行级联删除（注册行 + 域行，经 removeRegistryRow 缝——生产缺省 registry
 *    remove 语句体）；
 * ② 该 worktree 键的 recall_logs.project_id 归并改写为主检出键；
 * ③ git 确认为主检出的注册行 project_id 改写为 projectKeyOf(canonical(ws_path))；
 * ④ 落标记行——中途失败整体回滚，下次启动重试。
 */
export function runWorktreeRowCollapseMigration(
  db: Database.Database,
  opts: WorktreeRowCollapseOptions = {},
): WorktreeRowCollapseResult {
  const done = db
    .prepare<
      SQLInputValue | undefined,
      { n: number }
    >(`SELECT COUNT(*) AS n FROM seed_migration WHERE source = ?`)
    .get(WORKTREE_ROW_COLLAPSE_SOURCE)
  if (done !== undefined && done.n > 0) {
    return {
      status: 'skipped-done',
      removedRows: 0,
      rewrittenRecallRows: 0,
      rewrittenMainRows: 0,
    }
  }

  if (opts.dbFile !== undefined) {
    backupDbFile(db, opts.dbFile, new Date(), opts.emit)
  }

  const gitRunner: GitPorcelainRunner =
    opts.gitRunner ?? spawnGitWorktreePorcelain
  const removeRow: WorktreeRowRemover =
    opts.removeRegistryRow ?? deleteRegistryRowCascade
  const verdicts: RowVerdict[] = []
  const keptKeys: string[] = []
  for (const row of listProjectRows(db)) {
    const verdict = judgeRow(row.ws_path, gitRunner)
    if (verdict.keptGitUnavailable) keptKeys.push(verdict.key)
    verdicts.push(verdict)
  }

  const outcome = withImmediateTransaction(db, () => {
    let removed = 0
    let rewrittenRecall = 0
    let rewrittenMain = 0
    for (const verdict of verdicts) {
      if (verdict.doomed) {
        if (verdict.mainRoot !== undefined) {
          const mainKey = projectKeyOf(canonicalWsPath(verdict.mainRoot))
          const worktreeKey = projectKeyOf(verdict.key)
          rewrittenRecall += db
            .prepare(
              `UPDATE knowledge_recall_logs SET project_id = ? WHERE project_id = ?`,
            )
            .run(mainKey, worktreeKey).changes
        }
        if (removeRow(db, verdict.key)) removed += 1
      } else if (verdict.confirmedMain) {
        const mainKey = projectKeyOf(verdict.key)
        rewrittenMain += db
          .prepare(
            `UPDATE knowledge_registry SET project_id = ?
             WHERE ws_path = ? AND (project_id IS NULL OR project_id <> ?)`,
          )
          .run(mainKey, verdict.key, mainKey).changes
      }
    }
    db.prepare(
      `INSERT INTO seed_migration (source, migrated_at, registry_rows, recall_rows)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(source) DO UPDATE SET migrated_at = excluded.migrated_at, registry_rows = excluded.registry_rows, recall_rows = excluded.recall_rows`,
    ).run(
      WORKTREE_ROW_COLLAPSE_SOURCE,
      new Date().toISOString(),
      removed,
      rewrittenRecall,
    )
    return { removed, rewrittenRecall, rewrittenMain }
  })

  if (keptKeys.length > 0) {
    emitStorageDiag(
      opts.emit,
      storageDiag(
        'warn',
        KNOWLEDGE_MIGRATE_EVENT,
        `worktree 行塌缩：git 探针不可用且目录可达的 ${keptKeys.length} 行不判删（无 git 分不清 worktree 与主检出）：${keptKeys.join(', ')}`,
      ),
    )
  }
  emitStorageDiag(
    opts.emit,
    storageDiag(
      'info',
      KNOWLEDGE_MIGRATE_EVENT,
      `worktree 行塌缩完成：判删 ${outcome.removed} 行、recall_logs 归并 ${outcome.rewrittenRecall} 行、主检出 project_id 改写 ${outcome.rewrittenMain} 行`,
    ),
  )
  return {
    status: 'done',
    removedRows: outcome.removed,
    rewrittenRecallRows: outcome.rewrittenRecall,
    rewrittenMainRows: outcome.rewrittenMain,
  }
}
