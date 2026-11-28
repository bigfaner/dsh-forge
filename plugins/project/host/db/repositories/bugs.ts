// BugsRepo——project_bugs / bug_revisions 行级读写门（plugin-project 1.9；修正面 v2 扩展）。
// 裸 SQL 白名单位；弱引用列（source_task_id / recurrence_of / container_slug / duplicate_of）
// 零 FK，行级归属键 project_key NOT NULL（I5 派生失败拒写在 DDL 层兜底）。
import type Database from '@dsh-forge/lib-db'
import type { ProjectDbTables } from '../migrations.js'
import type { BugCloseKind, BugRow, BugStatus } from '../row-types.js'

interface BugDbRow {
  id: string
  project_key: string
  summary: string
  bug_desc: string
  trigger_desc: string
  expected: string
  actual: string
  suspected: string | null
  error_type: string | null
  bug_status: string
  commit_hash: string | null
  worktree: string | null
  branch: string | null
  unresolved_reason: string | null
  fix_approach: string | null
  close_kind: string | null
  close_reason: string | null
  duplicate_of: string | null
  source_task_id: string | null
  recurrence_of: string | null
  container_slug: string | null
  report_session_id: string | null
  fix_session_id: string | null
  fixer: string | null
  reporter: string
  created_at: string
  updated_at: string
}

function toStatus(s: string): BugStatus {
  if (s !== 'open' && s !== 'fixed' && s !== 'unresolved' && s !== 'closed') throw new Error(`bug_status 越界: ${s}`)
  return s
}

function toCloseKind(s: string | null): BugCloseKind | null {
  switch (s) {
    case 'not-a-bug':
    case 'duplicate':
    case 'wont-fix':
      return s
    case null:
      return null
    default:
      throw new Error(`close_kind 越界: ${s}`)
  }
}

function toRow(r: BugDbRow): BugRow {
  return {
    id: r.id,
    projectKey: r.project_key,
    summary: r.summary,
    bugDesc: r.bug_desc,
    triggerDesc: r.trigger_desc,
    expected: r.expected,
    actual: r.actual,
    suspected: r.suspected,
    errorType: r.error_type,
    bugStatus: toStatus(r.bug_status),
    commitHash: r.commit_hash,
    worktree: r.worktree,
    branch: r.branch,
    unresolvedReason: r.unresolved_reason,
    fixApproach: r.fix_approach,
    closeKind: toCloseKind(r.close_kind),
    closeReason: r.close_reason,
    duplicateOf: r.duplicate_of,
    sourceTaskId: r.source_task_id,
    recurrenceOf: r.recurrence_of,
    containerSlug: r.container_slug,
    reportSessionId: r.report_session_id,
    fixSessionId: r.fix_session_id,
    fixer: r.fixer,
    reporter: r.reporter,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

const COLUMNS = `id, project_key, summary, bug_desc, trigger_desc, expected, actual, suspected, error_type, bug_status, commit_hash, worktree, branch, unresolved_reason, fix_approach, close_kind, close_reason, duplicate_of, source_task_id, recurrence_of, container_slug, report_session_id, fix_session_id, fixer, reporter, created_at, updated_at`

export interface BugResolvePatch {
  bugStatus: BugStatus
  commitHash?: string
  worktree?: string
  branch?: string
  fixApproach?: string
  unresolvedReason?: string
  closeKind?: BugCloseKind
  closeReason?: string
  duplicateOf?: string
  fixer?: string
  fixSessionId?: string
  updatedAt: string
}

/** updateIfOpen 入参（open 态认知更新——修正面 v2）：缺席字段保持原值。 */
export interface BugUpdatePatch {
  summary?: string
  bugDesc?: string
  triggerDesc?: string
  expected?: string
  actual?: string
  suspected?: string | null
  errorType?: string | null
  recurrenceOf?: string | null
  updatedAt: string
}

/** insertRevision 入参（bug_revisions 留痕行——修正/终态动作各写一行） */
export interface BugRevisionInsert {
  bugId: string
  revisedAt: string
  revisionSeq: number
  fieldsChangedJson: string
  note: string
  sessionId?: string
}

/** listRevisions 行（bug_revisions 全量留痕读面） */
export interface BugRevisionRow {
  bugId: string
  revisedAt: string
  revisionSeq: number
  fieldsChangedJson: string
  note: string
  sessionId: string | null
}

interface RevisionDbRow {
  bug_id: string
  revised_at: string
  revision_seq: number
  fields_changed_json: string
  note: string
  session_id: string | null
}

function toRevisionRow(r: RevisionDbRow): BugRevisionRow {
  return {
    bugId: r.bug_id,
    revisedAt: r.revised_at,
    revisionSeq: r.revision_seq,
    fieldsChangedJson: r.fields_changed_json,
    note: r.note,
    sessionId: r.session_id,
  }
}

export class BugsRepo {
  readonly #db: Database.Database
  readonly #tables: ProjectDbTables

  constructor(db: Database.Database, tables: ProjectDbTables) {
    this.#db = db
    this.#tables = tables
  }

  /**
   * 同事务执行（update_bug recurrence_of 关系字段——环检测预检读面与写入面同事务，并发写
   * 隔离；db.transaction 既有机械，projects/workspaces repo 同款先例）。
   */
  runInTransaction<T>(fn: () => T): T {
    return this.#db.transaction(fn)()
  }

  insert(row: BugRow): void {
    this.#db
      .prepare(
        `INSERT INTO ${this.#tables.bugs} (${COLUMNS})
         VALUES (@id, @projectKey, @summary, @bugDesc, @triggerDesc, @expected, @actual, @suspected, @errorType, @bugStatus, @commitHash, @worktree, @branch, @unresolvedReason, @fixApproach, @closeKind, @closeReason, @duplicateOf, @sourceTaskId, @recurrenceOf, @containerSlug, @reportSessionId, @fixSessionId, @fixer, @reporter, @createdAt, @updatedAt)`,
      )
      .run({
        ...row,
        closeKind: row.closeKind ?? null,
        closeReason: row.closeReason ?? null,
        duplicateOf: row.duplicateOf ?? null,
      })
  }

  get(id: string): BugRow | undefined {
    const r = this.#db
      .prepare<[string], BugDbRow>(`SELECT ${COLUMNS} FROM ${this.#tables.bugs} WHERE id = ?`)
      .get(id)
    return r ? toRow(r) : undefined
  }

  /** 弱引用格式层校验消费面：recurrence_of 前驱在场性（悬空拒写在域服务，此处行级读门）。 */
  exists(id: string): boolean {
    return this.get(id) !== undefined
  }

  listByStatus(status: BugStatus): BugRow[] {
    return (
      this.#db
        .prepare<[string], BugDbRow>(
          `SELECT ${COLUMNS} FROM ${this.#tables.bugs} WHERE bug_status = ? ORDER BY created_at ASC, id ASC`,
        )
        .all(status) ?? []
    ).map(toRow)
  }

  listByProject(projectKey: string): BugRow[] {
    return (
      this.#db
        .prepare<[string], BugDbRow>(
          `SELECT ${COLUMNS} FROM ${this.#tables.bugs} WHERE project_key = ? ORDER BY created_at ASC, id ASC`,
        )
        .all(projectKey) ?? []
    ).map(toRow)
  }

  resolve(id: string, patch: BugResolvePatch): void {
    this.#db
      .prepare(
        `UPDATE ${this.#tables.bugs}
         SET bug_status = @bugStatus,
             commit_hash = COALESCE(@commitHash, commit_hash),
             fix_approach = COALESCE(@fixApproach, fix_approach),
             unresolved_reason = COALESCE(@unresolvedReason, unresolved_reason),
             fixer = COALESCE(@fixer, fixer),
             updated_at = @updatedAt
         WHERE id = @id`,
      )
      .run({
        id,
        bugStatus: patch.bugStatus,
        commitHash: patch.commitHash ?? null,
        fixApproach: patch.fixApproach ?? null,
        unresolvedReason: patch.unresolvedReason ?? null,
        fixer: patch.fixer ?? null,
        updatedAt: patch.updatedAt,
      })
  }

  /**
   * open 态守卫回填（plugin-project 1.11 归拢——并发窗口收口）：`WHERE id = ? AND bug_status = 'open'`
   * 单语句守卫，零行更新（终态竞争）返回 false，域服务据此拒 ERR_BUG_ALREADY_RESOLVED——
   * 证据/身份 await 窗口的并发防护由数据库层承担（core 同事务复检口径的 repo 等价面）。
   */
  resolveIfOpen(id: string, patch: BugResolvePatch): boolean {
    return (
      this.#db
        .prepare(
          `UPDATE ${this.#tables.bugs}
           SET bug_status = @bugStatus,
               commit_hash = COALESCE(@commitHash, commit_hash),
               worktree = COALESCE(@worktree, worktree),
               branch = COALESCE(@branch, branch),
               fix_approach = COALESCE(@fixApproach, fix_approach),
               unresolved_reason = COALESCE(@unresolvedReason, unresolved_reason),
               close_kind = COALESCE(@closeKind, close_kind),
               close_reason = COALESCE(@closeReason, close_reason),
               duplicate_of = COALESCE(@duplicateOf, duplicate_of),
               fixer = COALESCE(@fixer, fixer),
               fix_session_id = COALESCE(@fixSessionId, fix_session_id),
               updated_at = @updatedAt
           WHERE id = @id AND bug_status = 'open'`,
        )
        .run({
          id,
          bugStatus: patch.bugStatus,
          commitHash: patch.commitHash ?? null,
          worktree: patch.worktree ?? null,
          branch: patch.branch ?? null,
          fixApproach: patch.fixApproach ?? null,
          unresolvedReason: patch.unresolvedReason ?? null,
          closeKind: patch.closeKind ?? null,
          closeReason: patch.closeReason ?? null,
          duplicateOf: patch.duplicateOf ?? null,
          fixer: patch.fixer ?? null,
          fixSessionId: patch.fixSessionId ?? null,
          updatedAt: patch.updatedAt,
        }).changes > 0
    )
  }

  /**
   * open 态守卫修正（修正面 v2）：`WHERE id = ? AND bug_status = 'open'` 单语句守卫——
   * 零行更新（终态竞争）返回 false；缺席字段保持原值（suspected/errorType/recurrenceOf
   * 显式 null = 置空，undefined = 保持）。
   */
  updateIfOpen(id: string, patch: BugUpdatePatch): boolean {
    return (
      this.#db
        .prepare(
          `UPDATE ${this.#tables.bugs}
           SET summary = COALESCE(@summary, summary),
               bug_desc = COALESCE(@bugDesc, bug_desc),
               trigger_desc = COALESCE(@triggerDesc, trigger_desc),
               expected = COALESCE(@expected, expected),
               actual = COALESCE(@actual, actual),
               suspected = CASE WHEN @hasSuspected = 1 THEN @suspected ELSE suspected END,
               error_type = CASE WHEN @hasErrorType = 1 THEN @errorType ELSE error_type END,
               recurrence_of = CASE WHEN @hasRecurrenceOf = 1 THEN @recurrenceOf ELSE recurrence_of END,
               updated_at = @updatedAt
           WHERE id = @id AND bug_status = 'open'`,
        )
        .run({
          id,
          summary: patch.summary ?? null,
          bugDesc: patch.bugDesc ?? null,
          triggerDesc: patch.triggerDesc ?? null,
          expected: patch.expected ?? null,
          actual: patch.actual ?? null,
          hasSuspected: patch.suspected === undefined ? 0 : 1,
          suspected: patch.suspected ?? null,
          hasErrorType: patch.errorType === undefined ? 0 : 1,
          errorType: patch.errorType ?? null,
          hasRecurrenceOf: patch.recurrenceOf === undefined ? 0 : 1,
          recurrenceOf: patch.recurrenceOf ?? null,
          updatedAt: patch.updatedAt,
        }).changes > 0
    )
  }

  /** 修正留痕写入（bug_revisions；PK (bug_id, revision_seq)——同 bug 内递增序号由调用方定）。 */
  insertRevision(row: BugRevisionInsert): void {
    this.#db
      .prepare(
        `INSERT INTO ${this.#tables.bugRevisions} (bug_id, revised_at, revision_seq, fields_changed_json, note, session_id)
         VALUES (@bugId, @revisedAt, @revisionSeq, @fieldsChangedJson, @note, @sessionId)`,
      )
      .run({ sessionId: null, ...row })
  }

  /** 修正留痕读面（单 bug 全量，序号升序）。 */
  listRevisions(bugId: string): BugRevisionRow[] {
    return (
      this.#db
        .prepare<[string], RevisionDbRow>(
          `SELECT bug_id, revised_at, revision_seq, fields_changed_json, note, session_id
           FROM ${this.#tables.bugRevisions} WHERE bug_id = ? ORDER BY revision_seq ASC`,
        )
        .all(bugId) ?? []
    ).map(toRevisionRow)
  }

  /** 聚合：四态计数（project_key 可选圈定）。 */
  countsByStatus(projectKey?: string): Record<BugStatus, number> {
    const rows = (
      projectKey
        ? this.#db
            .prepare<[string], { s: string; n: number }>(
              `SELECT bug_status AS s, COUNT(*) AS n FROM ${this.#tables.bugs} WHERE project_key = ? GROUP BY bug_status`,
            )
            .all(projectKey)
        : this.#db
            .prepare<[], { s: string; n: number }>(
              `SELECT bug_status AS s, COUNT(*) AS n FROM ${this.#tables.bugs} GROUP BY bug_status`,
            )
            .all()
    ) ?? []
    const out: Record<BugStatus, number> = { open: 0, fixed: 0, unresolved: 0, closed: 0 }
    for (const r of rows) out[toStatus(r.s)] = r.n
    return out
  }
}
