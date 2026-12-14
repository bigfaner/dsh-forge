// schema lineage（plugin-task-loop 1.6 起）：版本线锚（schema_meta 单版本单事务落地）+
// DDL 快照与 entities.md 单源对读——六表列名/序从 entities.md §3 SQL 块逐表解析，
// 与迁移语句终态逐表逐序比对（列名/约束/索引/触发器全名与 entities 逐字一致；
// v2 重建步以 task_tasks_new 建表后 RENAME——比对前按换名映射归位终态名）。
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { openDatabase } from '@dsh-forge/lib-db'
import { openDomainDb } from '../../host/db/connection.js'
import {
  TASK_LOOP_DB_SCHEMA_DOMAIN,
  TASK_LOOP_DB_SCHEMA_VERSION,
  TASK_LOOP_MIGRATIONS,
  taskTableNames,
} from '../../host/db/migrations/version-1.js'

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
// entities.md 正本在检出根 .forge/docs/proposals/plugin-task-loop/——worktree 形态在检出根
// .forge 之下，逐级上溯定位（fix 6af5e91e 工作区约定：路径真值以实盘为准）。
function findUp(start: string, rel: string): string {
  let dir = start
  for (;;) {
    const candidate = resolve(dir, rel)
    if (existsSync(candidate)) return candidate
    const parent = dirname(dir)
    if (parent === dir)
      throw new Error(`findUp: ${rel} not found from ${start}`)
    dir = parent
  }
}
const ENTITIES_MD = findUp(
  pkgDir,
  join('.forge', 'docs', 'proposals', 'plugin-task-loop', 'entities.md'),
)

/** entities.md / 迁移语句同构解析：取全部 ```sql 围栏中的 CREATE TABLE 块列名序列。 */
function tableColumnsOf(sqlFences: readonly string[]): Map<string, string[]> {
  const result = new Map<string, string[]>()
  for (const fence of sqlFences) {
    const m = fence.match(/^CREATE TABLE (\S+) \(/)
    if (!m) continue
    const columns: string[] = []
    for (const line of fence.split('\n')) {
      const cm = line.match(/^ {4}([A-Za-z_][A-Za-z0-9_]*)(\s|$)/)
      if (cm && !['CONSTRAINT', 'PRIMARY', 'UNIQUE'].includes(cm[1]!))
        columns.push(cm[1]!)
    }
    result.set(m[1]!, columns)
  }
  return result
}

function sqlFencesOf(text: string): string[] {
  return [...text.matchAll(/```sql\n([\s\S]*?)```/g)].map((m) => m[1]!)
}

// 迁移终态语句集（v1 基座 + v2 重建全量；v2 建表名 _new → RENAME 归位终态名后比对）
const RENAMES: Record<string, string> = { task_tasks_new: 'task_tasks' }
const migrationSql = TASK_LOOP_MIGRATIONS.flatMap((m) =>
  m.statements.map((s) => (typeof s === 'string' ? s : s.sql)),
)
const v1Sql = TASK_LOOP_MIGRATIONS[0]!.statements.map((s) =>
  typeof s === 'string' ? s : s.sql,
)

describe('版本线锚', () => {
  it('版本上限 = 4；迁移序列恰四版（v1 基座 + v2 重建 + v3 expert 列 + v4 tiers 列改名）', () => {
    expect(TASK_LOOP_DB_SCHEMA_VERSION).toBe(4)
    expect(TASK_LOOP_MIGRATIONS).toHaveLength(4)
    expect(TASK_LOOP_MIGRATIONS.map((m) => m.version)).toEqual([1, 2, 3, 4])
  })

  it('开库后 schema_meta 版本线 = [1, 2, 3, 4]（v1 单事务落地 + v2 表结构重建 + v3 expert 列 + v4 tiers 列改名）', () => {
    const domain = openDomainDb('.', { file: ':memory:' })
    try {
      const row = domain.db
        .prepare<[], { v: number }>(`SELECT MAX(version) AS v FROM schema_meta`)
        .get()
      expect(row?.v).toBe(4)
      const applied = domain.db
        .prepare<
          [],
          { version: number }
        >(`SELECT version FROM schema_meta ORDER BY version`)
        .all()
      expect(applied.map((r) => r.version)).toEqual([1, 2, 3, 4])
    } finally {
      domain.db.close()
    }
  })

  it('开库幂等：二次打开不重复迁移（版本门直接可用）', () => {
    const home = mkdtempSync(join(tmpdir(), 'task-loop-db-idem-'))
    const file = resolve(home, 'forge', 'db', 'task-loop', 'task-loop.db')
    const d1 = openDomainDb(file)
    d1.db.close()
    const d2 = openDomainDb(file)
    try {
      const rows = d2.db
        .prepare<
          [],
          { version: number }
        >(`SELECT version FROM schema_meta ORDER BY version`)
        .all()
      expect(rows.map((r) => r.version)).toEqual([1, 2, 3, 4])
    } finally {
      d2.db.close()
    }
  })
})

describe('v3 专家指派列锚（task-loop-expert-carried-tasks）', () => {
  it('task_tasks 终态：18 列（v2 17 列 + expert）、expert 可空且存量行为 NULL', () => {
    const domain = openDomainDb('.', { file: ':memory:' })
    try {
      const columns = domain.db.pragma(`table_info('task_tasks')`) as Array<{
        name: string
        notnull: number
      }>
      expect(columns).toHaveLength(18)
      const names = columns.map((c) => c.name)
      expect(names).toContain('expert')
      expect(names.indexOf('expert')).toBeGreaterThan(
        names.indexOf('complexity'),
      ) // v3 加性尾列
    } finally {
      domain.db.close()
    }
  })

  it('v3 既有行 expert 为 NULL；v3 后新写入行携带 expert', () => {
    const home = mkdtempSync(join(tmpdir(), 'task-loop-db-v3-expert-'))
    const file = resolve(home, 'forge', 'db', 'task-loop', 'task-loop.db')
    const d1 = openDomainDb(file)
    d1.db
      .prepare(
        `INSERT INTO task_tasks (id, slug, local_id, title, task_type, project_key, created_at, updated_at)
         VALUES ('t-legacy', 'alpha', '1', '存量卡', 'coding-feature', 'k', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      )
      .run()
    d1.db.close()
    const d2 = openDomainDb(file)
    try {
      const legacy = d2.db
        .prepare(`SELECT expert FROM task_tasks WHERE id = 't-legacy'`)
        .get() as { expert: string | null }
      expect(legacy.expert).toBeNull()
      d2.db
        .prepare(
          `INSERT INTO task_tasks (id, slug, local_id, title, task_type, expert, project_key, created_at, updated_at)
           VALUES ('t-new', 'alpha', '2', '新卡', '', 'ui-craftsman', 'k', '2026-01-02T00:00:00.000Z', '2026-01-02T00:00:00.000Z')`,
        )
        .run()
      const fresh = d2.db
        .prepare(`SELECT expert FROM task_tasks WHERE id = 't-new'`)
        .get() as { expert: string }
      expect(fresh.expert).toBe('ui-craftsman')
    } finally {
      d2.db.close()
    }
  })
})

describe('v2 表结构终态锚（v4 改名后终态）', () => {
  it('task_tasks 终态：18 列、三退役列不在场、档位列以 tiers 在场且 facets 不在场（v3 加性 expert 列另锚）', () => {
    const domain = openDomainDb('.', { file: ':memory:' })
    try {
      const columns = domain.db.pragma(`table_info('task_tasks')`) as Array<{
        name: string
      }>
      const names = columns.map((c) => c.name)
      for (const retired of [
        'estimated_time',
        'breaking',
        'coverage_threshold',
      ]) {
        expect(names, `${retired} 应已退役`).not.toContain(retired)
      }
      expect(names).toContain('tiers')
      expect(names).not.toContain('facets')
      expect(names).not.toContain('estimated_time')
    } finally {
      domain.db.close()
    }
  })

  it('v2 既有行数据守恒：其余列不变 + facets 为 NULL（存量卡 = 未声明）', () => {
    const home = mkdtempSync(join(tmpdir(), 'task-loop-db-v2-rows-'))
    const file = resolve(home, 'forge', 'db', 'task-loop', 'task-loop.db')
    const d1 = openDomainDb(file)
    d1.db
      .prepare(
        `INSERT INTO task_tasks (id, slug, local_id, title, task_type, brief, priority, scope_json, context_json, fix_of_task_id, complexity, project_key, created_at, updated_at)
         VALUES ('t-legacy', 'alpha', '1.1', '存量卡', 'coding-feature', '简报', 'P1', '{}', '{}', NULL, 'high', 'k', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      )
      .run()
    d1.db.close()
    // 重开触发 v1 → v2 迁移（自引用 FK + 子表行在场升级不报外键错误）
    const d2 = openDomainDb(file)
    try {
      const row = d2.db
        .prepare<
          [],
          {
            id: string
            slug: string
            local_id: string
            title: string
            task_type: string
            task_status: string
            brief: string
            priority: string
            complexity: string
            tiers: string | null
          }
        >(`SELECT * FROM task_tasks WHERE id = 't-legacy'`)
        .get()
      expect(row).toMatchObject({
        id: 't-legacy',
        slug: 'alpha',
        local_id: '1.1',
        title: '存量卡',
        task_type: 'coding-feature',
        task_status: 'pending',
        brief: '简报',
        priority: 'P1',
        complexity: 'high',
        tiers: null,
      })
    } finally {
      d2.db.close()
    }
  })

  it('v2 带 fix 链行的库升级：自引用 FK 行在场不报外键错误，fix_of_task_id 原值守恒', () => {
    const home = mkdtempSync(join(tmpdir(), 'task-loop-db-v2-fix-chain-'))
    const file = resolve(home, 'forge', 'db', 'task-loop', 'task-loop.db')
    // 先以 v1 版本线建库落行（v1 基座 + schemaVersion=1），重开才真正走 v1 → v3 升级
    const d1 = openDatabase(file, {
      migrations: TASK_LOOP_MIGRATIONS.filter((m) => m.version === 1),
      schemaVersion: 1,
      domain: TASK_LOOP_DB_SCHEMA_DOMAIN,
    })
    const insert = d1.prepare(
      `INSERT INTO task_tasks (id, slug, local_id, title, task_type, fix_of_task_id, project_key, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'coding-feature', ?, 'k', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    )
    insert.run('t-root', 'alpha', '1', '链首', null)
    insert.run('t-fix', 'alpha', '1-fix-1', '修复', 't-root')
    insert.run('t-fix-2', 'alpha', '1-fix-2', '再修', 't-fix')
    d1.close()
    // 新表 task_tasks_new 自引用 FK 指向旧表 task_tasks——旧表 DROP 时新表 fix 链行即悬空父，
    // defer_foreign_keys 计数只增不减，COMMIT 报外键错误（真机 1962 行库 423 条 fix 链复现）
    const d2 = openDomainDb('.', { file })
    try {
      const rows = d2.db
        .prepare<
          [],
          { id: string; fix_of_task_id: string | null }
        >(`SELECT id, fix_of_task_id FROM task_tasks ORDER BY id`)
        .all()
      expect(rows).toEqual([
        { id: 't-fix', fix_of_task_id: 't-root' },
        { id: 't-fix-2', fix_of_task_id: 't-fix' },
        { id: 't-root', fix_of_task_id: null },
      ])
      expect(d2.db.pragma('foreign_key_check')).toEqual([])
    } finally {
      d2.db.close()
    }
  })

  it('v2 带子表行的库升级：settlements/edges/tsl/records 行随迁守恒', () => {
    const home = mkdtempSync(join(tmpdir(), 'task-loop-db-v2-children-'))
    const file = resolve(home, 'forge', 'db', 'task-loop', 'task-loop.db')
    const d1 = openDomainDb(file)
    d1.db
      .prepare(
        `INSERT INTO task_tasks (id, slug, local_id, title, task_type, project_key, created_at, updated_at)
         VALUES ('t-1', 'alpha', '1', 'T', 'coding-feature', 'k', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      )
      .run()
    d1.db
      .prepare(
        `INSERT INTO task_settlements (id, task_id, seq, fix_root_id, result, ac_results_json, commit_hash, evidence_json, created_at)
         VALUES ('s-1', 't-1', 1, NULL, 'success', '[]', 'c1', '{}', '2026-01-02T00:00:00.000Z')`,
      )
      .run()
    d1.db
      .prepare(
        `INSERT INTO task_edges (task_id, prerequisite_id, origin, created_at, updated_at)
               VALUES ('t-1', 't-1', 'manual', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      )
      .run()
    d1.db
      .prepare(
        `INSERT INTO task_session_links (id, task_id, session_id, created_at, updated_at)
               VALUES ('sl-1', 't-1', 'sess-1', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      )
      .run()
    d1.db
      .prepare(
        `INSERT INTO task_records (id, task_id, verb, loop_sourced, actor, created_at, updated_at)
               VALUES ('r-1', 't-1', 'add', 0, 'plugin-tool', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      )
      .run()
    d1.db.close()
    const d2 = openDomainDb(file)
    try {
      const q = d2.db.prepare.bind(d2.db)
      expect(
        q(
          `SELECT COUNT(*) AS c FROM task_settlements WHERE id = 's-1' AND task_id = 't-1' AND result = 'success'`,
        ).get(),
      ).toMatchObject({ c: 1 })
      expect(
        q(
          `SELECT COUNT(*) AS c FROM task_edges WHERE task_id = 't-1' AND prerequisite_id = 't-1'`,
        ).get(),
      ).toMatchObject({ c: 1 })
      expect(
        q(
          `SELECT COUNT(*) AS c FROM task_session_links WHERE id = 'sl-1'`,
        ).get(),
      ).toMatchObject({ c: 1 })
      expect(
        q(
          `SELECT COUNT(*) AS c FROM task_records WHERE id = 'r-1' AND verb = 'add'`,
        ).get(),
      ).toMatchObject({ c: 1 })
    } finally {
      d2.db.close()
    }
  })

  it('v2 后约束/索引原样在场：uq 表级唯一 + 两棵索引 + 子表唯一索引与触发器', () => {
    const domain = openDomainDb('.', { file: ':memory:' })
    try {
      const objects = domain.db
        .prepare(
          `SELECT name, type FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name`,
        )
        .all() as Array<{
        name: string
        type: string
      }>
      const names = new Set(objects.map((o) => o.name))
      for (const name of [
        'idx_task_tasks_container',
        'idx_task_tasks_fix',
        'uq_task_settle_seq',
        'idx_task_edges_prerequisite',
        'idx_task_tsl_session',
        'idx_task_records_task',
        'idx_task_records_session',
        'trg_task_settlements_no_update',
        'trg_task_settlements_no_delete',
        'trg_task_records_no_update',
        'trg_task_records_no_delete',
      ]) {
        expect(names.has(name), `${name} 缺席`).toBe(true)
      }
      // 暂存表零残留
      expect([...names].some((n) => n.includes('_v1_tmp'))).toBe(false)
      // 自引用 FK 在场（fix_of_task_id → task_tasks.id）
      const fks = domain.db.pragma(`foreign_key_list('task_tasks')`) as Array<{
        table: string
        from: string
        to: string
      }>
      expect(
        fks.some(
          (f) =>
            f.table === 'task_tasks' &&
            f.from === 'fix_of_task_id' &&
            f.to === 'id',
        ),
      ).toBe(true)
    } finally {
      domain.db.close()
    }
  })
})

describe('DDL 与 entities.md 单源对读', () => {
  const entities = readFileSync(ENTITIES_MD, 'utf8')
  const entitiesColumns = tableColumnsOf(sqlFencesOf(entities))
  const migrationColumnsRaw = tableColumnsOf(migrationSql)
  // v2 重建换名归位：task_tasks_new → task_tasks（终态名单源对读）
  const migrationColumns = new Map<string, string[]>()
  for (const [name, cols] of migrationColumnsRaw) {
    migrationColumns.set(RENAMES[name] ?? name, cols)
  }
  const tables = taskTableNames()

  it('六表列名/序逐表逐序一致（列名与 entities 逐字一致）', () => {
    for (const [table, key] of [
      ['task_tasks', 'tasks'],
      ['task_settlements', 'settlements'],
      ['task_checkpoints', 'checkpoints'],
      ['task_edges', 'edges'],
      ['task_session_links', 'sessionLinks'],
      ['task_records', 'records'],
    ] as const) {
      expect(tables[key]).toBe(table)
      const fromEntities = entitiesColumns.get(table)
      expect(
        fromEntities,
        `${table} 在 entities.md §3 无 CREATE TABLE 块`,
      ).toBeDefined()
      expect(migrationColumns.get(table), `${table} 列名/序漂移`).toEqual(
        fromEntities,
      )
    }
  })

  it('列数锚：17/9/11/5/5/13（entities.md 字段级设计节口径）', () => {
    expect(entitiesColumns.get('task_tasks')).toHaveLength(17)
    expect(entitiesColumns.get('task_settlements')).toHaveLength(9)
    expect(entitiesColumns.get('task_checkpoints')).toHaveLength(11)
    expect(entitiesColumns.get('task_edges')).toHaveLength(5)
    expect(entitiesColumns.get('task_session_links')).toHaveLength(5)
    expect(entitiesColumns.get('task_records')).toHaveLength(13)
  })

  it('索引/触发器/表级 UNIQUE 全名（task_ 前缀）双侧在场', () => {
    const entitiesAll = sqlFencesOf(entities).join('\n')
    const migrationAll = migrationSql.join('\n')
    for (const name of [
      'uq_task_tasks_project_slug_local',
      'idx_task_tasks_container',
      'idx_task_tasks_fix',
      'uq_task_settle_seq',
      'uq_task_cp_milestone',
      'idx_task_cp_container',
      'idx_task_edges_prerequisite',
      'uq_task_tsl_task_session',
      'idx_task_tsl_session',
      'idx_task_records_task',
      'idx_task_records_session',
      'trg_task_settlements_no_update',
      'trg_task_settlements_no_delete',
      'trg_task_checkpoints_no_update',
      'trg_task_checkpoints_no_delete',
      'trg_task_records_no_update',
      'trg_task_records_no_delete',
    ]) {
      expect(entitiesAll, `${name} entities.md 缺席`).toContain(name)
      expect(migrationAll, `${name} 迁移 DDL 缺席`).toContain(name)
    }
  })

  it('CHECK 约束全名（ck_task_* 前缀）双侧在场', () => {
    const entitiesAll = sqlFencesOf(entities).join('\n')
    const migrationAll = migrationSql.join('\n')
    for (const name of [
      'ck_task_tasks_status',
      'ck_task_tasks_priority',
      'ck_task_tasks_complexity',
      'ck_task_settle_result',
      'ck_task_cp_mark',
      'ck_task_edges_origin',
      'ck_task_records_loop',
      'ck_task_records_actor',
    ]) {
      expect(entitiesAll).toContain(name)
      expect(migrationAll).toContain(name)
    }
  })

  it('退役三列在迁移 DDL 终态建表语句缺席', () => {
    const finalDdl = migrationSql
      .filter((s) =>
        /^CREATE TABLE (task_tasks_new|task_settlements|task_edges|task_session_links|task_records) \(/.test(
          s,
        ),
      )
      .join('\n')
    for (const retired of [
      'estimated_time',
      'breaking',
      'coverage_threshold',
    ]) {
      expect(finalDdl, `${retired} 不应在 v2 终态建表语句在场`).not.toContain(
        retired,
      )
    }
  })
})

describe('DDL 快照锚（防抖动）', () => {
  it('迁移语句集快照（v1 基座 + v2 重建）', () => {
    expect(v1Sql, 'v1 语句集').toMatchSnapshot()
    expect(migrationSql, '迁移终态语句集').toMatchSnapshot()
  })
})
