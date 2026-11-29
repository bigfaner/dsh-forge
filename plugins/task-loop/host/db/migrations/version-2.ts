// task-loop.db v2（task-tools-card-query——表结构节）——task_tasks 重建 + facets 列：
// ① 新增可空列 facets（JSON 字符串数组；NULL = 未声明 = 本 Spec 落地前建的存量卡，迁移不回填
//   context 旧提示）；② 删除 estimated_time / breaking / coverage_threshold 三列。
// 重建步纪律（plugins/spec v2 同配方）：单事务内「子表撤入零 FK 暂存表 → 新表 → 搬行 →
// 行数守恒校验 → DROP 旧（子表先行）→ 换名 → 索引重建 → 子表按 v1 原形复建 → 回搬 → 清暂存 →
// 触发器重建」，任一步失败整体回滚零半态（lib/db applyMigration 单事务 + defer_foreign_keys
// 承担 FK 暂态悬空、COMMIT 时统一校验）。
// FK 重建配方：task_settlements / task_edges / task_session_links / task_records 四子表均
// REFERENCES task_tasks(id)，task_tasks 自引用 FK fix_of_task_id——DROP 被子表引用的父表前
// 先把子表行撤入暂存表，随父表一并 DROP，按 v1 原形复建后回搬（守恒校验门 = 守护行 CASE
// 计数不等即落 CHECK 越界值 → 语句级 ABORT → 整体回滚；校验通过即删守护行，零残留）。
// 触发器重建次序注意：append-only 触发器在回搬 + 守护行清除之后创建（no_delete 触发器
// 在场时 DELETE 守护行即 ABORT）。
// fix 链前驱值中转：新表 task_tasks_new 的自引用 FK 按名指向旧表 task_tasks——旧表 DROP 时
// 新表内 fix 链行全部悬空父，defer_foreign_keys 计数只增不减，COMMIT 报外键错误。故搬行时
// fix_of_task_id 先置 NULL，前驱值经零 FK 暂存表 task_tasks_fix_v1_tmp 中转，旧表 DROP +
// 换名（FK 回归自引用）后回填，回填行数守恒校验门同子表配方。
import type { Migration } from "@dsh-forge/lib-db";

/** v2 迁移（version 2——三版迁移聚合导出见 version-1；实际版本上限 TASK_LOOP_DB_SCHEMA_VERSION = 3）。 */
export const TASK_LOOP_MIGRATIONS_V2: readonly Migration[] = [
  {
    version: 2,
    statements: [
      // ── ① 四子表行撤入零 FK 暂存表（列集照 v1 原形，去 FK/CHECK）──
      `CREATE TABLE task_settlements_v1_tmp (
    id            TEXT PRIMARY KEY,
    task_id       TEXT NOT NULL,
    seq           INTEGER NOT NULL,
    fix_root_id   TEXT,
    result        TEXT NOT NULL,
    ac_results_json TEXT NOT NULL DEFAULT '[]',
    commit_hash   TEXT,
    evidence_json TEXT,
    created_at    TEXT NOT NULL
)`,
      `INSERT INTO task_settlements_v1_tmp (id, task_id, seq, fix_root_id, result, ac_results_json, commit_hash, evidence_json, created_at)
SELECT id, task_id, seq, fix_root_id, result, ac_results_json, commit_hash, evidence_json, created_at FROM task_settlements`,
      `CREATE TABLE task_edges_v1_tmp (
    task_id          TEXT NOT NULL,
    prerequisite_id  TEXT NOT NULL,
    origin           TEXT NOT NULL,
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL,
    PRIMARY KEY (task_id, prerequisite_id)
)`,
      `INSERT INTO task_edges_v1_tmp (task_id, prerequisite_id, origin, created_at, updated_at)
SELECT task_id, prerequisite_id, origin, created_at, updated_at FROM task_edges`,
      `CREATE TABLE task_session_links_v1_tmp (
    id          TEXT PRIMARY KEY,
    task_id     TEXT NOT NULL,
    session_id  TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
)`,
      `INSERT INTO task_session_links_v1_tmp (id, task_id, session_id, created_at, updated_at)
SELECT id, task_id, session_id, created_at, updated_at FROM task_session_links`,
      `CREATE TABLE task_records_v1_tmp (
    id                 TEXT PRIMARY KEY,
    task_id            TEXT NOT NULL,
    verb               TEXT NOT NULL,
    from_status        TEXT,
    to_status          TEXT,
    note               TEXT,
    payload_json       TEXT,
    dispatch_digest    TEXT,
    loop_sourced       INTEGER NOT NULL DEFAULT 0,
    actor              TEXT NOT NULL,
    session_id         TEXT,
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL
)`,
      `INSERT INTO task_records_v1_tmp (id, task_id, verb, from_status, to_status, note, payload_json, dispatch_digest, loop_sourced, actor, session_id, created_at, updated_at)
SELECT id, task_id, verb, from_status, to_status, note, payload_json, dispatch_digest, loop_sourced, actor, session_id, created_at, updated_at FROM task_records`,
      // ── ①' fix 链前驱值撤入零 FK 暂存表（新表自引用 FK 在旧表 DROP 期间的悬空父规避）──
      `CREATE TABLE task_tasks_fix_v1_tmp (
    id              TEXT PRIMARY KEY,
    fix_of_task_id  TEXT NOT NULL
)`,
      `INSERT INTO task_tasks_fix_v1_tmp (id, fix_of_task_id)
SELECT id, fix_of_task_id FROM task_tasks WHERE fix_of_task_id IS NOT NULL`,
      // ── ② task_tasks_new（v2 终态 17 列：去三列 + 新增 facets）──
      `CREATE TABLE task_tasks_new (
    id              TEXT PRIMARY KEY,                      -- 纯 UUID（写入点 addTask 生成；业务唯一由 uq_task_tasks_project_slug_local 承担）
    slug            TEXT NOT NULL,                         -- 容器键（通用执行容器，无容器主表）
    local_id        TEXT NOT NULL,
    title           TEXT NOT NULL,
    task_type       TEXT NOT NULL,
    task_status     TEXT NOT NULL DEFAULT 'pending'
                    CONSTRAINT ck_task_tasks_status CHECK (task_status IN
                      ('pending', 'in_progress', 'completed', 'blocked',
                       'suspended', 'interrupted', 'skipped', 'rejected')),
    brief           TEXT,                                  -- 任务简报正文内容源（worker 简报 TITLE 后裸文本段）
    ac_json         TEXT,                                  -- AC 承担面（任务定义侧清单）——task 唯一验收承接面
    priority        TEXT CONSTRAINT ck_task_tasks_priority CHECK (priority IN ('P0', 'P1', 'P2')),
    scope_json      TEXT,                                  -- 受影响文件范围（结构化对象 JSON）
    context_json    TEXT,                                  -- 附加上下文注入（KEY=VALUE JSON）
    facets          TEXT,                                  -- 强制域声明（JSON 字符串数组可空——NULL = 未声明存量卡）
    fix_of_task_id  TEXT REFERENCES task_tasks(id),        -- fix 链前驱（域内 FK 可空）——fix 判别单源
    complexity      TEXT NOT NULL DEFAULT 'medium'
                    CONSTRAINT ck_task_tasks_complexity CHECK (complexity IN ('low', 'medium', 'high')),
    project_key       TEXT NOT NULL,                       -- 行级归属键（cwd 纯函数派生，无 default）
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    CONSTRAINT uq_task_tasks_project_slug_local UNIQUE (project_key, slug, local_id)
)`,
      // ── ③ 搬行（逐列直搬——estimated_time/breaking/coverage_threshold 弃置零回填；
      //    fix_of_task_id 先置 NULL，前驱值待换名后自暂存表回填）──
      `INSERT INTO task_tasks_new (id, slug, local_id, title, task_type, task_status, brief, ac_json, priority, scope_json, context_json, facets, fix_of_task_id, complexity, project_key, created_at, updated_at)
SELECT id, slug, local_id, title, task_type, task_status, brief, ac_json, priority, scope_json, context_json, NULL, NULL, complexity, project_key, created_at, updated_at FROM task_tasks`,
      // 行数守恒校验门：计数不等 → 守护行落 priority CHECK 越界值 → ABORT → 整体回滚
      `INSERT INTO task_tasks_new (id, slug, local_id, title, task_type, priority, project_key, created_at, updated_at)
SELECT 'task-loop-migration-conservation-guard', '', '', '',
  CASE WHEN (SELECT COUNT(*) FROM task_tasks) = (SELECT COUNT(*) FROM task_tasks_new)
       THEN 'coding-feature' ELSE 'guard-abort' END,
  CASE WHEN (SELECT COUNT(*) FROM task_tasks) = (SELECT COUNT(*) FROM task_tasks_new)
       THEN 'P0' ELSE 'guard-abort' END,
  '', '', ''`,
      `DELETE FROM task_tasks_new WHERE id = 'task-loop-migration-conservation-guard'`,
      // ── ④ 撤旧（子表先行）+ 换名 + 索引重建 ──
      `DROP TABLE task_records`,
      `DROP TABLE task_session_links`,
      `DROP TABLE task_edges`,
      `DROP TABLE task_settlements`,
      `DROP TABLE task_tasks`,
      `ALTER TABLE task_tasks_new RENAME TO task_tasks`,
      `CREATE INDEX idx_task_tasks_container ON task_tasks(project_key, slug, task_status)`,
      `CREATE INDEX idx_task_tasks_fix       ON task_tasks(fix_of_task_id)`,
      // ── ④' fix 链前驱值回填（FK 已回归自引用——父行同表在场）+ 守恒门 + 清暂存 ──
      `UPDATE task_tasks SET fix_of_task_id = (SELECT f.fix_of_task_id FROM task_tasks_fix_v1_tmp f WHERE f.id = task_tasks.id)
WHERE id IN (SELECT id FROM task_tasks_fix_v1_tmp)`,
      `INSERT INTO task_tasks (id, slug, local_id, title, task_type, priority, project_key, created_at, updated_at)
SELECT 'task-loop-migration-conservation-guard', '', '', '',
  CASE WHEN (SELECT COUNT(*) FROM task_tasks_fix_v1_tmp) = (SELECT COUNT(*) FROM task_tasks WHERE fix_of_task_id IS NOT NULL)
       THEN 'coding-feature' ELSE 'guard-abort' END,
  CASE WHEN (SELECT COUNT(*) FROM task_tasks_fix_v1_tmp) = (SELECT COUNT(*) FROM task_tasks WHERE fix_of_task_id IS NOT NULL)
       THEN 'P0' ELSE 'guard-abort' END,
  '', '', ''`,
      `DELETE FROM task_tasks WHERE id = 'task-loop-migration-conservation-guard'`,
      `DROP TABLE task_tasks_fix_v1_tmp`,
      // ── ⑤ 子表按 v1 原形复建 + 索引 + 回搬 + 守恒门 + 清暂存（拓扑序）──
      `CREATE TABLE task_settlements (
    id            TEXT PRIMARY KEY,                        -- 定位键（纯 UUID）——全局单调性由 (created_at, seq) 承担，id 仅 tiebreaker
    task_id       TEXT NOT NULL REFERENCES task_tasks(id), -- 任务定位；归属/容器维度经 JOIN tasks 传导
    seq           INTEGER NOT NULL,                        -- 同 task_id 链内单调递增
    fix_root_id   TEXT,                                    -- fix 链身份列：链首结算行 id（可空 = 非 fix 链）
    result        TEXT NOT NULL CONSTRAINT ck_task_settle_result
                    CHECK (result IN ('success', 'blocked')),
    ac_results_json TEXT NOT NULL DEFAULT '[]',            -- AC 核销快照（[{criterion, met, evidence?}] 单列同位）
    commit_hash   TEXT,                                    -- fix density 口径消费列
    evidence_json TEXT,                                    -- submit 全语义载荷终态聚合（success/blocked 两形同构）
    created_at    TEXT NOT NULL                            -- 原结算时戳
)`,
      `CREATE UNIQUE INDEX uq_task_settle_seq ON task_settlements(task_id, seq)`,
      `INSERT INTO task_settlements (id, task_id, seq, fix_root_id, result, ac_results_json, commit_hash, evidence_json, created_at)
SELECT id, task_id, seq, fix_root_id, result, ac_results_json, commit_hash, evidence_json, created_at FROM task_settlements_v1_tmp`,
      `INSERT INTO task_settlements (id, task_id, seq, result, ac_results_json, created_at)
SELECT 'task-loop-migration-conservation-guard', '', 0,
  CASE WHEN (SELECT COUNT(*) FROM task_settlements_v1_tmp) = (SELECT COUNT(*) FROM task_settlements)
       THEN 'success' ELSE 'guard-abort' END,
  '[]', ''`,
      `DELETE FROM task_settlements WHERE id = 'task-loop-migration-conservation-guard'`,
      `DROP TABLE task_settlements_v1_tmp`,
      `CREATE TABLE task_edges (
    task_id          TEXT NOT NULL REFERENCES task_tasks(id),
    prerequisite_id  TEXT NOT NULL REFERENCES task_tasks(id),
    origin           TEXT NOT NULL
                     CONSTRAINT ck_task_edges_origin CHECK (origin IN ('manual', 'fix-chain', 'autoconfig')),
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL,
    PRIMARY KEY (task_id, prerequisite_id)
)`,
      `CREATE INDEX idx_task_edges_prerequisite ON task_edges(prerequisite_id)`,
      `INSERT INTO task_edges (task_id, prerequisite_id, origin, created_at, updated_at)
SELECT task_id, prerequisite_id, origin, created_at, updated_at FROM task_edges_v1_tmp`,
      `INSERT INTO task_edges (task_id, prerequisite_id, origin, created_at, updated_at)
SELECT 'task-loop-migration-conservation-guard', '',
  CASE WHEN (SELECT COUNT(*) FROM task_edges_v1_tmp) = (SELECT COUNT(*) FROM task_edges)
       THEN 'manual' ELSE 'guard-abort' END,
  '', ''`,
      `DELETE FROM task_edges WHERE task_id = 'task-loop-migration-conservation-guard'`,
      `DROP TABLE task_edges_v1_tmp`,
      `CREATE TABLE task_session_links (
    id          TEXT PRIMARY KEY,                      -- 纯 UUID（定位键）
    task_id     TEXT NOT NULL REFERENCES task_tasks(id),
    session_id  TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    CONSTRAINT uq_task_tsl_task_session UNIQUE (task_id, session_id)
)`,
      `CREATE INDEX idx_task_tsl_session ON task_session_links(session_id)`,
      `INSERT INTO task_session_links (id, task_id, session_id, created_at, updated_at)
SELECT id, task_id, session_id, created_at, updated_at FROM task_session_links_v1_tmp`,
      `INSERT INTO task_session_links (id, task_id, session_id, created_at, updated_at)
SELECT 'task-loop-migration-conservation-guard', '', '',
  CASE WHEN (SELECT COUNT(*) FROM task_session_links_v1_tmp) = (SELECT COUNT(*) FROM task_session_links)
       THEN '' ELSE NULL END,
  ''`,
      `DELETE FROM task_session_links WHERE id = 'task-loop-migration-conservation-guard'`,
      `DROP TABLE task_session_links_v1_tmp`,
      `CREATE TABLE task_records (
    id                 TEXT PRIMARY KEY,               -- 纯 UUID（定位键）
    task_id            TEXT NOT NULL REFERENCES task_tasks(id),
    verb               TEXT NOT NULL,
    from_status        TEXT,
    to_status          TEXT,
    note               TEXT,                           -- 非 submit 动词语境载荷（reason+summary 归一）
    payload_json       TEXT,                           -- 非 submit 动词的结构化载荷位
    dispatch_digest    TEXT,
    loop_sourced       INTEGER NOT NULL DEFAULT 0
                       CONSTRAINT ck_task_records_loop CHECK (loop_sourced IN (0, 1)),
    actor              TEXT NOT NULL
                       CONSTRAINT ck_task_records_actor CHECK (actor IN ('plugin-tool', 'ui', 'core')),
    session_id         TEXT,
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL
)`,
      `CREATE INDEX idx_task_records_task    ON task_records(task_id, created_at)`,
      `CREATE INDEX idx_task_records_session ON task_records(session_id)`,
      `INSERT INTO task_records (id, task_id, verb, from_status, to_status, note, payload_json, dispatch_digest, loop_sourced, actor, session_id, created_at, updated_at)
SELECT id, task_id, verb, from_status, to_status, note, payload_json, dispatch_digest, loop_sourced, actor, session_id, created_at, updated_at FROM task_records_v1_tmp`,
      `INSERT INTO task_records (id, task_id, verb, loop_sourced, actor, created_at, updated_at)
SELECT 'task-loop-migration-conservation-guard', '', 'add',
  CASE WHEN (SELECT COUNT(*) FROM task_records_v1_tmp) = (SELECT COUNT(*) FROM task_records)
       THEN 0 ELSE 2 END,
  'core', '', ''`,
      `DELETE FROM task_records WHERE id = 'task-loop-migration-conservation-guard'`,
      `DROP TABLE task_records_v1_tmp`,
      // ── ⑥ append-only 触发器重建（回搬 + 守护行清除之后）──
      `CREATE TRIGGER trg_task_settlements_no_update BEFORE UPDATE ON task_settlements
BEGIN SELECT RAISE(ABORT, 'task_settlements: append-only violation (update)'); END`,
      `CREATE TRIGGER trg_task_settlements_no_delete BEFORE DELETE ON task_settlements
BEGIN SELECT RAISE(ABORT, 'task_settlements: append-only violation (delete)'); END`,
      `CREATE TRIGGER trg_task_records_no_update BEFORE UPDATE ON task_records
BEGIN SELECT RAISE(ABORT, 'task_records: append-only violation (update)'); END`,
      `CREATE TRIGGER trg_task_records_no_delete BEFORE DELETE ON task_records
BEGIN SELECT RAISE(ABORT, 'task_records: append-only violation (delete)'); END`,
    ],
  },
];
