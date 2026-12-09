// spec.db v3（spec-discard-and-delete）——重建 spec_specs 的 ck_spec_specs_status CHECK
// 使值域含 'discarded'（七态：六态 + discarded，discarded 排 completed 之后）。
// SQLite 不能 ALTER CHECK，复用 v2 配方（version-2.ts 文件头纪律）：
// 单事务内「新表 → 搬行 → 行数守恒校验 → DROP 旧 → 换名 → 子表回搬 → 索引重建」，
// 任一步失败整体回滚零半态（lib/db applyMigration 单事务 + defer_foreign_keys 承担 FK 暂态悬空）。
// 与 v2 的关键差异（design/architecture.md §2）：
// ① 搬行恒等 SELECT——v3 下六值全合法，零 CASE 映射；
// ② 有真 FK 的子表只有 goals / acs / docs 三张（v2 终形下 spec_transitions.entity_id 与
//    spec_reviews 均零 FK），transitions / reviews 及其 no_delete 触发器全程不动；
// ③ spec_goals_v2_tmp 须含 v2 追加的 goal_status 列——漏列即丢 Goal 状态。
// 守恒校验门实现 = 守护行（CASE 计数不等即落 CHECK 越界值 → 语句级 ABORT → 整体回滚），
// 校验通过即删守护行——校验与搬行同事务，零残留。
import type { Migration } from '@dsh-forge/lib-db'

/** v3 迁移（version 3——SPEC_DB_SCHEMA_VERSION = 3 见 version-1 版本上限）。 */
export const SPEC_MIGRATIONS_V3: readonly Migration[] = [
  {
    version: 3,
    statements: [
      // ── ① 三子表撤入零 FK 暂存表（v2 终形列集——goals 含 goal_status）──
      `CREATE TABLE spec_goals_v2_tmp (
    id          TEXT PRIMARY KEY,
    spec_id     TEXT NOT NULL,
    sort_key    INTEGER NOT NULL,
    title       TEXT NOT NULL,
    brief       TEXT,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    goal_status TEXT NOT NULL
)`,
      `INSERT INTO spec_goals_v2_tmp (id, spec_id, sort_key, title, brief, created_at, updated_at, goal_status)
SELECT id, spec_id, sort_key, title, brief, created_at, updated_at, goal_status FROM spec_goals`,
      `CREATE TABLE spec_acs_v2_tmp (
    id          TEXT PRIMARY KEY,
    goal_id     TEXT NOT NULL,
    sort_key    INTEGER NOT NULL,
    criterion   TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
)`,
      `INSERT INTO spec_acs_v2_tmp (id, goal_id, sort_key, criterion, created_at, updated_at)
SELECT id, goal_id, sort_key, criterion, created_at, updated_at FROM spec_acs`,
      `CREATE TABLE spec_docs_v2_tmp (
    spec_id     TEXT PRIMARY KEY,
    rel_path    TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
)`,
      `INSERT INTO spec_docs_v2_tmp (spec_id, rel_path, created_at, updated_at)
SELECT spec_id, rel_path, created_at, updated_at FROM spec_docs`,
      // ── ② spec_specs_new（列集与 v2 终形逐列同形，仅 CHECK 枚举追加 'discarded'）──
      `CREATE TABLE spec_specs_new (
    id           TEXT PRIMARY KEY,                    -- 纯 UUID（写入点 createSpec 生成；业务唯一由 uq_spec_specs_project_slug 承担）
    slug         TEXT NOT NULL,                       -- Spec 文档目录键（.forge/specs/{slug}/）与对外逻辑键
    title        TEXT NOT NULL,
    spec_status   TEXT NOT NULL DEFAULT 'draft'
                  CONSTRAINT ck_spec_specs_status CHECK (spec_status IN
                    ('draft', 'awaiting_approval', 'approved', 'in_progress',
                     'awaiting_acceptance', 'completed', 'discarded')),
    tiers_json   TEXT NOT NULL DEFAULT '[]'
                 CONSTRAINT ck_spec_specs_tiers CHECK (json_valid(tiers_json)),
    project_key  TEXT NOT NULL,                       -- 行级归属键（cwd 纯函数派生，无 default）
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL,
    milestone_id  TEXT,                                -- 可空 = 未挂链缺席态（逻辑关联→spec_milestones.id·零 FK·服务层守卫）
    CONSTRAINT uq_spec_specs_project_slug UNIQUE (project_key, slug)
)`,
      // ── ③ 恒等搬行（六旧值全过新 CHECK，零映射）──
      `INSERT INTO spec_specs_new (id, slug, title, spec_status, tiers_json, project_key, created_at, updated_at, milestone_id)
SELECT id, slug, title, spec_status, tiers_json, project_key, created_at, updated_at, milestone_id
FROM spec_specs`,
      // ── ④ 行数守恒校验门：计数不等 → 守护行落 CHECK 越界值 → ABORT → 整体回滚 ──
      `INSERT INTO spec_specs_new (id, slug, title, spec_status, tiers_json, project_key, created_at, updated_at)
SELECT 'spec-migration-conservation-guard', '', '',
  CASE WHEN (SELECT COUNT(*) FROM spec_specs) = (SELECT COUNT(*) FROM spec_specs_new)
       THEN 'draft' ELSE 'guard-abort' END,
  '[]', '', '', ''`,
      // ── ⑤ 撤旧（子表先行——零暂态违例计数）+ 换名 ──
      `DELETE FROM spec_specs_new WHERE id = 'spec-migration-conservation-guard'`,
      `DROP TABLE spec_docs`,
      `DROP TABLE spec_acs`,
      `DROP TABLE spec_goals`,
      `DROP TABLE spec_specs`,
      `ALTER TABLE spec_specs_new RENAME TO spec_specs`,
      // ── ⑥ 子表按 v2 终形复建 + 回搬 + 清暂存（goals → acs → docs 拓扑序）──
      `CREATE TABLE spec_goals (
    id          TEXT PRIMARY KEY,                     -- 纯 UUID
    spec_id     TEXT NOT NULL REFERENCES spec_specs(id),
    sort_key    INTEGER NOT NULL,                     -- Goal 呈现序（goal 间无依赖拓扑，纯排序）
    title       TEXT NOT NULL,
    brief       TEXT,                                 -- Goal 简报（拆解上下文承载，可空）
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    goal_status  TEXT NOT NULL DEFAULT 'pending'
                 CONSTRAINT ck_spec_goals_status CHECK (goal_status IN
                   ('pending', 'in_progress', 'auto_reviewing', 'awaiting_confirmation', 'completed'))
)`,
      `INSERT INTO spec_goals (id, spec_id, sort_key, title, brief, created_at, updated_at, goal_status)
SELECT id, spec_id, sort_key, title, brief, created_at, updated_at, goal_status FROM spec_goals_v2_tmp`,
      `DROP TABLE spec_goals_v2_tmp`,
      `CREATE TABLE spec_acs (
    id          TEXT PRIMARY KEY,                     -- 纯 UUID
    goal_id     TEXT NOT NULL REFERENCES spec_goals(id),
    sort_key    INTEGER NOT NULL,                     -- AC 呈现序
    criterion   TEXT NOT NULL,                        -- 判据原文（逐字精确——对齐键本体）
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
)`,
      `INSERT INTO spec_acs (id, goal_id, sort_key, criterion, created_at, updated_at)
SELECT id, goal_id, sort_key, criterion, created_at, updated_at FROM spec_acs_v2_tmp`,
      `DROP TABLE spec_acs_v2_tmp`,
      `CREATE TABLE spec_docs (
    spec_id     TEXT PRIMARY KEY REFERENCES spec_specs(id),   -- 1:1：登记行以 spec_id 为自然键 PK
    rel_path    TEXT NOT NULL,                          -- 相对项目根路径（createSpec 随参显式）
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
)`,
      `INSERT INTO spec_docs (spec_id, rel_path, created_at, updated_at)
SELECT spec_id, rel_path, created_at, updated_at FROM spec_docs_v2_tmp`,
      `DROP TABLE spec_docs_v2_tmp`,
      // ── ⑦ 四个索引/唯一索引按 v2 终形重建 ──
      `CREATE INDEX idx_spec_specs_listing ON spec_specs(project_key, spec_status, created_at)`,
      `CREATE INDEX idx_spec_specs_milestone ON spec_specs(milestone_id, spec_status) WHERE milestone_id IS NOT NULL`,
      `CREATE UNIQUE INDEX uq_spec_goals_order ON spec_goals(spec_id, sort_key)`,
      `CREATE UNIQUE INDEX uq_spec_acs_order ON spec_acs(goal_id, sort_key)`,
    ],
  },
]
