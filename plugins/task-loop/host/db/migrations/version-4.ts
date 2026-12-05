// task-loop.db v4（delivery-tiers-unification §4「列改名迁移」）——task_tasks 档位列改名
// facets → tiers + 存量取值一次性换算落库：
// ① RENAME COLUMN（SQLite ≥3.25 原生列改名——FK/索引/约束随表原样保留，零重建；
//   v2 整表重建配方不必要：本版无列删除/约束收紧，仅列名与取值域变化）。
// ② 存量取值换算（spec「存量取值映射」逐值 CASE，与 @dsh-forge/lib-api/delivery-tiers
//   legacyTierToDeliveryTier 同表）：换算 + 保序去重（首现序保留——同映射值仅最小序存活）
//   + 词表外值丢弃 + 空数组归 NULL（与 NULL 同为「未声明」）；NULL / 非法 JSON /
//   非数组负载保持「未声明」（NULL），畸形负载先归 NULL 再换算——读面降级口径同源。
// ③ 六值封闭守恒门（v2 守护行配方——CHECK 越界值触发语句级 ABORT → 整体回滚）：
//   迁移后 tiers 列内取值全部在 DELIVERY_TIERS 六值内，越界即迁移失败零半态。
// 历史 evidence_json 里的 facets 键不改写：本版不触 task_settlements（读面原样容忍，
// FACETS_KEY shared/contract-constants.ts 单源保留）。
import type { Migration } from "@dsh-forge/lib-db";

/** 单值映射表达式模板（{a} = json_each 行别名；存量 15 值 + 六新值直通；未登记值 → NULL = 丢弃，normalizeTiers 同口径）。 */
const TIER_MAP_CASE = (a: string): string => `CASE ${a}.value
      WHEN 'ui' THEN 'ui'
      WHEN 'desktop' THEN 'ui'
      WHEN 'mobile-app' THEN 'ui'
      WHEN 'tui' THEN 'ui'
      WHEN 'browser-extension' THEN 'ui'
      WHEN 'web-server' THEN 'public-api'
      WHEN 'cli' THEN 'public-api'
      WHEN 'api' THEN 'internal-api'
      WHEN 'mq' THEN 'internal-api'
      WHEN 'cron' THEN 'internal-api'
      WHEN 'db-migration' THEN 'internal-api'
      WHEN 'library' THEN 'function'
      WHEN 'sdk' THEN 'function'
      WHEN 'pure-logic' THEN 'function'
      WHEN 'docs' THEN 'docs'
      WHEN 'public-api' THEN 'public-api'
      WHEN 'internal-api' THEN 'internal-api'
      WHEN 'function' THEN 'function'
      WHEN 'chore' THEN 'chore'
      ELSE NULL END`;

/** v4 迁移（version 4——三版迁移聚合导出见 version-1；实际版本上限 TASK_LOOP_DB_SCHEMA_VERSION = 4）。 */
export const TASK_LOOP_MIGRATIONS_V4: readonly Migration[] = [
  {
    version: 4,
    statements: [
      // ── ① 档位列改名（FK/索引/触发器随表原样保留）──
      `ALTER TABLE task_tasks RENAME COLUMN facets TO tiers`,
      // ── ②' 畸形负载先归「未声明」（NULL）——换算只在合法 JSON 数组上进行 ──
      `UPDATE task_tasks SET tiers = NULL
WHERE tiers IS NOT NULL AND (json_valid(tiers) = 0 OR json_type(tiers) != 'array')`,
      // ── ② 逐行换算 + 保序去重 + [] 归空：
      //    换算子查询按 json_each 序（key = 数组下标文本）遍历，同映射值仅最小序存活
      //    （首现保序去重）；全部值被丢弃（含原空数组）→ COUNT(*) = 0 → NULL（归空）。
      `UPDATE task_tasks SET tiers = (
  SELECT CASE WHEN COUNT(*) = 0 THEN NULL ELSE json_group_array(m.tier) END
  FROM (
    SELECT ${TIER_MAP_CASE("e")} AS tier, CAST(e.key AS INTEGER) AS ord
    FROM json_each(task_tasks.tiers) AS e
  ) AS m
  WHERE m.tier IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM (
        SELECT ${TIER_MAP_CASE("e2")} AS tier2, CAST(e2.key AS INTEGER) AS ord2
        FROM json_each(task_tasks.tiers) AS e2
      ) AS d
      WHERE d.ord2 < m.ord AND d.tier2 = m.tier
    )
  ORDER BY m.ord
)
WHERE tiers IS NOT NULL`,
      // ── ③ 六值封闭守恒门：换算后仍有词表外取值 → 守护行落 priority CHECK 越界值
      //    → ABORT → 整体回滚（v2 守护行配方）；通过即删守护行零残留。
      `INSERT INTO task_tasks (id, slug, local_id, title, task_type, priority, project_key, created_at, updated_at)
SELECT 'task-loop-migration-conservation-guard', '', '', '',
  CASE WHEN NOT EXISTS (
    SELECT 1
    FROM (SELECT tiers FROM task_tasks WHERE tiers IS NOT NULL) t, json_each(t.tiers) j
    WHERE j.value NOT IN ('ui', 'public-api', 'internal-api', 'function', 'chore', 'docs')
  ) THEN 'coding-feature' ELSE 'guard-abort' END,
  CASE WHEN NOT EXISTS (
    SELECT 1
    FROM (SELECT tiers FROM task_tasks WHERE tiers IS NOT NULL) t, json_each(t.tiers) j
    WHERE j.value NOT IN ('ui', 'public-api', 'internal-api', 'function', 'chore', 'docs')
  ) THEN 'P0' ELSE 'guard-abort' END,
  '', '', ''`,
      `DELETE FROM task_tasks WHERE id = 'task-loop-migration-conservation-guard'`,
    ],
  },
];
