// project.db migrations DDL 步骤拆分（makeProjectMigrations 私有步骤——依赖单向：
// migrations → 本件；前缀与表名模板经显式传参，禁字面量散落）。
// v1（新线 version 1 一步建名，21+ 列终态承袭）与 v2（bug_revisions 留痕表 +
// project_bugs 表重建——SQLite 不支持 ALTER CHECK，走「建新表—拷—改名」）。
import type { Migration } from '@dsh-forge/lib-db'
import type { ProjectDbTables } from './migrations.js'

/** v1 DDL：projects 实体表 + project↔workspaces 关系表 + project_bugs（前缀参数化模板）。 */
export function makeProjectMigrationsV1(
  prefix: string,
  t: ProjectDbTables,
): Migration {
  return {
    version: 1,
    statements: [
      `CREATE TABLE ${t.projects} (
    id                   TEXT PRIMARY KEY,
    project_key          TEXT NOT NULL UNIQUE,
    title                TEXT NOT NULL,
    forge_dir            TEXT NOT NULL,
    forge_dir_external   INTEGER NOT NULL DEFAULT 0 CHECK (forge_dir_external IN (0, 1)),
    worktree_dir         TEXT NOT NULL DEFAULT '',
    sort_order           INTEGER DEFAULT NULL,
    archived             INTEGER NOT NULL DEFAULT 0,
    created_at           TEXT NOT NULL,
    updated_at           TEXT NOT NULL
)`,
      `CREATE TABLE ${t.workspaces} (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id           TEXT NOT NULL REFERENCES ${t.projects}(id) ON DELETE CASCADE,
    workspace_id         TEXT NOT NULL,
    ws_path              TEXT NOT NULL,
    member_role          TEXT NOT NULL CHECK (member_role IN ('main', 'worktree')),
    bound_at             TEXT NOT NULL,
    created_at           TEXT NOT NULL,
    UNIQUE (project_id, member_role, ws_path),
    UNIQUE (ws_path)
)`,
      `CREATE UNIQUE INDEX idx_${prefix}_workspaces_main ON ${t.workspaces}(project_id) WHERE member_role = 'main'`,
      `CREATE INDEX idx_${prefix}_workspaces_ws ON ${t.workspaces}(workspace_id, project_id)`,
      `CREATE TABLE ${t.bugs} (
    id                 TEXT PRIMARY KEY,
    project_key        TEXT NOT NULL,
    summary            TEXT NOT NULL,
    bug_desc           TEXT NOT NULL,
    trigger_desc       TEXT NOT NULL,
    expected           TEXT NOT NULL,
    actual             TEXT NOT NULL,
    suspected          TEXT,
    error_type         TEXT,
    bug_status         TEXT NOT NULL DEFAULT 'open'
                       CHECK (bug_status IN ('open', 'fixed', 'unresolved')),
    commit_hash        TEXT,
    worktree           TEXT,
    branch             TEXT,
    unresolved_reason  TEXT,
    fix_approach       TEXT,
    source_task_id     TEXT,
    recurrence_of      TEXT,
    container_slug     TEXT,
    report_session_id  TEXT,
    fix_session_id     TEXT,
    fixer              TEXT,
    reporter           TEXT NOT NULL,
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL
)`,
      `CREATE INDEX idx_${prefix}_bugs_status ON ${t.bugs}(bug_status, created_at)`,
    ],
  }
}

/**
 * v2 DDL：bug_revisions 留痕表 + project_bugs 表重建（close_kind / close_reason /
 * duplicate_of 三列 + bug_status CHECK 扩 closed）+ idx_bugs_status 随表重建。
 */
export function makeProjectMigrationsV2(
  prefix: string,
  t: ProjectDbTables,
): Migration {
  return {
    version: 2,
    statements: [
      // bug_revisions 留痕表（修正/终态动作各写一行；主行存最新值——spec §3.1 留痕面）
      `CREATE TABLE ${t.bugRevisions} (
    bug_id               TEXT NOT NULL,
    revised_at           TEXT NOT NULL,
    revision_seq         INTEGER NOT NULL,
    fields_changed_json  TEXT NOT NULL,
    note                 TEXT NOT NULL,
    session_id           TEXT,
    PRIMARY KEY (bug_id, revision_seq)
)`,
      // project_bugs 表重建（CHECK 扩 closed 需重建表——SQLite 不支持 ALTER CHECK）：
      // 新形建临时名 → 全列搬数（既有 22 列原值，新三列 NULL）→ DROP 旧表 → RENAME 回正名
      // → idx_bugs_status 随表重建（DROP TABLE 连带索引消失）。
      `CREATE TABLE ${t.bugs}_v2 (
    id                 TEXT PRIMARY KEY,
    project_key        TEXT NOT NULL,
    summary            TEXT NOT NULL,
    bug_desc           TEXT NOT NULL,
    trigger_desc       TEXT NOT NULL,
    expected           TEXT NOT NULL,
    actual             TEXT NOT NULL,
    suspected          TEXT,
    error_type         TEXT,
    bug_status         TEXT NOT NULL DEFAULT 'open'
                       CHECK (bug_status IN ('open', 'fixed', 'unresolved', 'closed')),
    commit_hash        TEXT,
    worktree           TEXT,
    branch             TEXT,
    unresolved_reason  TEXT,
    fix_approach       TEXT,
    close_kind         TEXT CHECK (close_kind IN ('not-a-bug', 'duplicate', 'wont-fix')),
    close_reason       TEXT,
    duplicate_of       TEXT,
    source_task_id     TEXT,
    recurrence_of      TEXT,
    container_slug     TEXT,
    report_session_id  TEXT,
    fix_session_id     TEXT,
    fixer              TEXT,
    reporter           TEXT NOT NULL,
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL
)`,
      `INSERT INTO ${t.bugs}_v2 (
    id, project_key, summary, bug_desc, trigger_desc, expected, actual, suspected, error_type,
    bug_status, commit_hash, worktree, branch, unresolved_reason, fix_approach,
    close_kind, close_reason, duplicate_of,
    source_task_id, recurrence_of, container_slug, report_session_id, fix_session_id, fixer,
    reporter, created_at, updated_at
) SELECT
    id, project_key, summary, bug_desc, trigger_desc, expected, actual, suspected, error_type,
    bug_status, commit_hash, worktree, branch, unresolved_reason, fix_approach,
    NULL, NULL, NULL,
    source_task_id, recurrence_of, container_slug, report_session_id, fix_session_id, fixer,
    reporter, created_at, updated_at
  FROM ${t.bugs}`,
      `DROP TABLE ${t.bugs}`,
      `ALTER TABLE ${t.bugs}_v2 RENAME TO ${t.bugs}`,
      `CREATE INDEX idx_${prefix}_bugs_status ON ${t.bugs}(bug_status, created_at)`,
    ],
  }
}
