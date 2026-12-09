// spec.db migrations v3 测试（spec-discard-and-delete，TDD 域逻辑先行）——
// design/architecture.md §2 七步配方对读：七态 CHECK 放行/拒收、v2 库升级搬行守恒与
// 状态值逐行不变、spec_goals.goal_status 回搬保真、discarded 可写 + 枚举外被拒、
// transitions/reviews 行数与触发器原样、迁移原子性（中断零半态）。
// v2 库模拟 = lib/db openDatabase 挂 v1+v2 序列（版本门 2）→ 插存量行 →
// 换 openSpecDb（完整 v1+v2+v3 链）重开触发 v3 迁移——与真实升级路径同径。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase } from '@dsh-forge/lib-db'
import {
  SPEC_DB_SCHEMA_VERSION,
  SPEC_MIGRATION_CHAIN,
  openSpecDb,
  specDbFileName,
} from '../../host/db/connection.js'
import { SPEC_MIGRATIONS } from '../../host/db/migrations/version-1.js'
import { SPEC_MIGRATIONS_V2 } from '../../host/db/migrations/version-2.js'
import { SPEC_MIGRATIONS_V3 } from '../../host/db/migrations/version-3.js'

const homes: string[] = []

afterEach(() => {
  for (const home of homes.splice(0))
    rmSync(home, { recursive: true, force: true })
})

/** 建一个停在 v2 版本线的文件库（真实升级路径前置态）。 */
function v2Db(): { home: string } {
  const home = mkdtempSync(join(tmpdir(), 'spec-db-v3-'))
  homes.push(home)
  const db = openDatabase(specDbFileName(home), {
    migrations: [...SPEC_MIGRATIONS, ...SPEC_MIGRATIONS_V2],
    schemaVersion: 2,
    domain: 'spec',
  })
  db.close()
  return { home }
}

/** 在 v2 库插一户完整数据：spec 行 + goal（含非默认 goal_status）+ ac + doc + 台账行。 */
function seedV2Fixture(db: ReturnType<typeof openDatabase>): void {
  db.prepare(
    `INSERT INTO spec_specs (id, slug, title, spec_status, tiers_json, project_key, milestone_id, created_at, updated_at)
     VALUES ('sp-1', 'demo', '标题', 'in_progress', '[1,2]', 'Z-p@a', NULL, 'c1', 'u1'),
            ('sp-2', 'done', '完结', 'completed', '[]', 'Z-p@a', 'ms-1', 'c2', 'u2')`,
  ).run()
  db.prepare(
    `INSERT INTO spec_goals (id, spec_id, sort_key, title, brief, created_at, updated_at, goal_status)
     VALUES ('g-1', 'sp-1', 1, 'g', 'b', 'c1', 'u1', 'in_progress'),
            ('g-2', 'sp-2', 1, 'g2', NULL, 'c2', 'u2', 'completed')`,
  ).run()
  db.prepare(
    `INSERT INTO spec_acs (id, goal_id, sort_key, criterion, created_at, updated_at)
     VALUES ('a-1', 'g-1', 1, '判据', 'c1', 'u1')`,
  ).run()
  db.prepare(
    `INSERT INTO spec_docs (spec_id, rel_path, created_at, updated_at)
     VALUES ('sp-1', '.forge/specs/demo/SPEC.md', 'c1', 'u1')`,
  ).run()
  db.prepare(
    `INSERT INTO spec_transitions (id, entity_kind, entity_id, from_status, to_status, note, actor, created_at)
     VALUES ('tr-1', 'spec', 'sp-1', 'draft', 'in_progress', NULL, 'ui', 'c1')`,
  ).run()
  db.prepare(
    `INSERT INTO spec_reviews (id, entity_kind, entity_id, verdict, content, gap_note, actor, created_at)
     VALUES ('rv-1', 'spec', 'sp-1', 'passed', '报告', NULL, 'plugin-tool', 'c1')`,
  ).run()
}

describe('lineage（v3 七态重建线）', () => {
  it('v3 = 单迁移、版本 3；迁移链 = v1+v2+v3；版本上限 = 3', () => {
    expect(SPEC_MIGRATIONS_V3).toHaveLength(1)
    expect(SPEC_MIGRATIONS_V3[0]!.version).toBe(3)
    expect(SPEC_MIGRATION_CHAIN.map((m) => m.version)).toEqual([1, 2, 3])
    expect(SPEC_DB_SCHEMA_VERSION).toBe(3)
  })

  it('全新库：schema_meta spec 域落 version 1+2+3；八域表 + 双暂存表零残留', () => {
    const home = mkdtempSync(join(tmpdir(), 'spec-db-v3-fresh-'))
    homes.push(home)
    const domain = openSpecDb(home)
    try {
      const versions = (
        domain.db
          .prepare(
            `SELECT version FROM schema_meta WHERE domain = 'spec' ORDER BY version`,
          )
          .all() as Array<{ version: number }>
      ).map((r) => r.version)
      expect(versions).toEqual([1, 2, 3])
      const tables = (
        domain.db
          .prepare(
            `SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`,
          )
          .all() as Array<{ name: string }>
      )
        .map((r) => r.name)
        .filter((n) => n.startsWith('spec_'))
      expect(tables).toEqual([
        'spec_acs',
        'spec_docs',
        'spec_goals',
        'spec_milestones',
        'spec_reviews',
        'spec_roadmaps',
        'spec_specs',
        'spec_transitions',
      ])
    } finally {
      domain.db.close()
    }
  })
})

describe('七态 CHECK（ck_spec_specs_status 含 discarded）', () => {
  it('全新库：discarded 可写；六旧值仍放行；枚举外被拒', () => {
    const home = mkdtempSync(join(tmpdir(), 'spec-db-v3-check-'))
    homes.push(home)
    const domain = openSpecDb(home)
    try {
      const insert = domain.db.prepare(
        `INSERT INTO spec_specs (id, slug, title, spec_status, tiers_json, project_key, created_at, updated_at)
         VALUES (@id, @slug, @title, @spec_status, '[]', 'p', 'x', 'x')`,
      )
      const base = { slug: 's', title: 't', spec_status: 'draft' }
      const row = (
        id: string,
        spec_status: string,
      ): Record<string, string> => ({
        id,
        slug: `s-${id}`,
        title: 't',
        spec_status,
      })
      for (const status of [
        'draft',
        'awaiting_approval',
        'approved',
        'in_progress',
        'awaiting_acceptance',
        'completed',
        'discarded',
      ]) {
        insert.run({ ...base, ...row(status, status) }) // 七态逐一放行
      }
      expect(
        () => insert.run(row('x-1', 'under-review')), // v1 旧值仍拒
      ).toThrowError(/CHECK/)
      expect(
        () => insert.run(row('x-2', 'guard-abort')), // 枚举外新值拒
      ).toThrowError(/CHECK/)
    } finally {
      domain.db.close()
    }
  })
})

describe('v2 库升级（v1→v2→v3 迁移链）', () => {
  it('既有行数守恒、状态值逐行不变；goals.goal_status / acs / docs / 台账 / 复核全保真', () => {
    const { home } = v2Db()
    const seed = openDatabase(specDbFileName(home), {
      migrations: [...SPEC_MIGRATIONS, ...SPEC_MIGRATIONS_V2],
      schemaVersion: 2,
      domain: 'spec',
    })
    seedV2Fixture(seed)
    seed.close()

    const domain = openSpecDb(home)
    try {
      // specs：行数守恒（2/2）+ 状态值逐行不变（恒等搬行零映射）
      expect(
        domain.db
          .prepare(
            `SELECT id, slug, title, spec_status, tiers_json, project_key, milestone_id, created_at, updated_at
             FROM spec_specs ORDER BY id`,
          )
          .all(),
      ).toEqual([
        {
          id: 'sp-1',
          slug: 'demo',
          title: '标题',
          spec_status: 'in_progress',
          tiers_json: '[1,2]',
          project_key: 'Z-p@a',
          milestone_id: null,
          created_at: 'c1',
          updated_at: 'u1',
        },
        {
          id: 'sp-2',
          slug: 'done',
          title: '完结',
          spec_status: 'completed',
          tiers_json: '[]',
          project_key: 'Z-p@a',
          milestone_id: 'ms-1',
          created_at: 'c2',
          updated_at: 'u2',
        },
      ])
      // goals：goal_status 回搬保真（非默认值不丢——v3 配方最大差异点）
      expect(
        domain.db
          .prepare(`SELECT id, goal_status, brief FROM spec_goals ORDER BY id`)
          .all(),
      ).toEqual([
        { id: 'g-1', goal_status: 'in_progress', brief: 'b' },
        { id: 'g-2', goal_status: 'completed', brief: null },
      ])
      // acs / docs 零损
      expect(
        domain.db.prepare(`SELECT id, goal_id, criterion FROM spec_acs`).all(),
      ).toEqual([{ id: 'a-1', goal_id: 'g-1', criterion: '判据' }])
      expect(
        domain.db.prepare(`SELECT spec_id, rel_path FROM spec_docs`).all(),
      ).toEqual([{ spec_id: 'sp-1', rel_path: '.forge/specs/demo/SPEC.md' }])
      // transitions / reviews 全程不动：行原样保留
      expect(domain.db.prepare(`SELECT * FROM spec_transitions`).all()).toEqual(
        [
          {
            id: 'tr-1',
            entity_kind: 'spec',
            entity_id: 'sp-1',
            from_status: 'draft',
            to_status: 'in_progress',
            note: null,
            actor: 'ui',
            created_at: 'c1',
          },
        ],
      )
      expect(
        domain.db.prepare(`SELECT id, verdict FROM spec_reviews`).all(),
      ).toEqual([{ id: 'rv-1', verdict: 'passed' }])
      // 迁移零残留：_new / _tmp 半态表不存在
      const residue = domain.db
        .prepare(
          `SELECT name FROM sqlite_master WHERE type='table' AND (name LIKE '%_new' OR name LIKE '%_tmp')`,
        )
        .all()
      expect(residue).toEqual([])
      // 升级后写面：discarded 可写，枚举外被 CHECK 拒绝
      domain.db
        .prepare(
          `INSERT INTO spec_specs (id, slug, title, spec_status, tiers_json, project_key, created_at, updated_at)
           VALUES ('sp-3', 'gone', '废弃', 'discarded', '[]', 'Z-p@a', 'c3', 'u3')`,
        )
        .run()
      expect(() =>
        domain.db
          .prepare(
            `UPDATE spec_specs SET spec_status = 'archived' WHERE id = 'sp-3'`,
          )
          .run(),
      ).toThrowError(/CHECK/)
    } finally {
      domain.db.close()
    }
  })

  it('升级后 transitions / reviews 的 no_delete 触发器原样在场（行保留是机械保证）', () => {
    const { home } = v2Db()
    const seed = openDatabase(specDbFileName(home), {
      migrations: [...SPEC_MIGRATIONS, ...SPEC_MIGRATIONS_V2],
      schemaVersion: 2,
      domain: 'spec',
    })
    seedV2Fixture(seed)
    seed.close()

    const domain = openSpecDb(home)
    try {
      expect(() =>
        domain.db
          .prepare(`DELETE FROM spec_transitions WHERE id = 'tr-1'`)
          .run(),
      ).toThrowError(/append-only/)
      expect(() =>
        domain.db.prepare(`DELETE FROM spec_reviews WHERE id = 'rv-1'`).run(),
      ).toThrowError(/append-only/)
    } finally {
      domain.db.close()
    }
  })

  it('四个索引/唯一索引按 v2 终形重建', () => {
    const { home } = v2Db()
    const domain = openSpecDb(home)
    try {
      const idx = new Map(
        (
          domain.db
            .prepare(
              `SELECT name, sql FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%'`,
            )
            .all() as Array<{ name: string; sql: string }>
        ).map((r) => [r.name, r.sql]),
      )
      expect(idx.get('idx_spec_specs_listing')).toContain(
        'project_key, spec_status, created_at',
      )
      expect(idx.get('idx_spec_specs_milestone')).toContain(
        'milestone_id, spec_status',
      )
      expect(idx.get('idx_spec_specs_milestone')).toContain(
        'WHERE milestone_id IS NOT NULL',
      )
      const uniques = new Set(
        (
          domain.db
            .prepare(
              `SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'uq_%'`,
            )
            .all() as Array<{ name: string }>
        ).map((r) => r.name),
      )
      expect(uniques.has('uq_spec_goals_order')).toBe(true)
      expect(uniques.has('uq_spec_acs_order')).toBe(true)
    } finally {
      domain.db.close()
    }
  })
})

describe('迁移原子性（v3 中断零半态）', () => {
  it('v3 迁移中途失败 → 整体回滚：版本线停 2、v2 行零损、v3 半态表零残留', () => {
    const { home } = v2Db()
    const seed = openDatabase(specDbFileName(home), {
      migrations: [...SPEC_MIGRATIONS, ...SPEC_MIGRATIONS_V2],
      schemaVersion: 2,
      domain: 'spec',
    })
    seedV2Fixture(seed)
    seed.close()

    // 破损 v3 = 正本语句全量 + 尾部注入必败语句（模拟迁移中断）——lib/db 单事务包裹，
    // 任一语句失败整体回滚（defer_foreign_keys + transaction 由机制层承担）。
    const broken = {
      version: 3,
      statements: [
        ...SPEC_MIGRATIONS_V3[0]!.statements,
        `SELECT * FROM no_such_table_xyz`,
      ],
    }
    expect(() =>
      openDatabase(specDbFileName(home), {
        migrations: [...SPEC_MIGRATIONS, ...SPEC_MIGRATIONS_V2, broken],
        schemaVersion: 3,
        domain: 'spec',
      }),
    ).toThrowError()

    // 回滚后重开（v2 链可开 = 版本线未抬升）：行零损 + 无 v3 半态表
    const back = openDatabase(specDbFileName(home), {
      migrations: [...SPEC_MIGRATIONS, ...SPEC_MIGRATIONS_V2],
      schemaVersion: 2,
      domain: 'spec',
    })
    try {
      expect(
        back.prepare(`SELECT COUNT(*) AS n FROM spec_specs`).get(),
      ).toEqual({ n: 2 })
      expect(
        back.prepare(`SELECT COUNT(*) AS n FROM spec_goals`).get(),
      ).toEqual({ n: 2 })
      expect(
        back
          .prepare(`SELECT goal_status FROM spec_goals WHERE id = 'g-1'`)
          .get(),
      ).toEqual({ goal_status: 'in_progress' })
      const v3Tables = (
        back
          .prepare(
            `SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'spec_%'`,
          )
          .all() as Array<{ name: string }>
      )
        .map((r) => r.name)
        .filter((n) =>
          [
            'spec_specs_new',
            'spec_goals_v2_tmp',
            'spec_acs_v2_tmp',
            'spec_docs_v2_tmp',
          ].includes(n),
        )
      expect(v3Tables).toEqual([])
    } finally {
      back.close()
    }
  })
})
