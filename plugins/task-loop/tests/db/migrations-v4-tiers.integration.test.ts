// v4 档位列改名迁移（delivery-tiers-unification——集成层：真实 better-sqlite3 迁移链）：
// 以 v3 版本线种存量行（facets 旧词表取值 + 含 facets 键的 evidence_json 结算行），
// 重开触发 v1→v4，断言换算、保序去重、归空、NULL 保持、六值封闭与历史载荷逐字节守恒。
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openDatabase } from '@dsh-forge/lib-db'
import { openDomainDb } from '../../host/db/connection.js'
import {
  TASK_LOOP_DB_SCHEMA_DOMAIN,
  TASK_LOOP_MIGRATIONS,
} from '../../host/db/migrations/version-1.js'
describe('v4 档位列改名迁移（delivery-tiers-unification——真实 sqlite 迁移链，集成层）', () => {
  /** 以 v3 版本线建库并种存量行（facets 旧词表取值 + 含 facets 键的 evidence_json 结算行），重开触发 v4。 */
  function seedV3ThenReopen(
    seed: (db: import('@dsh-forge/lib-db').Database) => void,
  ): ReturnType<typeof openDomainDb> {
    const home = mkdtempSync(join(tmpdir(), 'task-loop-db-v4-tiers-'))
    const file = resolve(home, 'forge', 'db', 'task-loop', 'task-loop.db')
    const d1 = openDatabase(file, {
      migrations: TASK_LOOP_MIGRATIONS.filter((m) => m.version <= 3),
      schemaVersion: 3,
      domain: TASK_LOOP_DB_SCHEMA_DOMAIN,
    })
    seed(d1)
    d1.close()
    // 重开触发 v1 → v4 迁移并读终态
    return openDomainDb('.', { file })
  }

  it('存量取值换算：逐行映射 + 保序去重 + [] 归空 + NULL 保持未声明，迁移后取值全在六值内', () => {
    const domain = seedV3ThenReopen((d) => {
      const insert = d.prepare(
        `INSERT INTO task_tasks (id, slug, local_id, title, task_type, facets, project_key, created_at, updated_at)
         VALUES (?, ?, ?, 'T', 'coding-feature', ?, 'k', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      )
      insert.run('t-1', 'alpha', '1', JSON.stringify(['pure-logic']))
      insert.run('t-2', 'alpha', '2', JSON.stringify(['ui', 'desktop']))
      insert.run(
        't-3',
        'alpha',
        '3',
        JSON.stringify(['api', 'pure-logic', 'pure-logic']),
      )
      insert.run('t-4', 'alpha', '4', '[]')
      insert.run('t-5', 'alpha', '5', null)
    })
    try {
      const db = domain.db
      const rows = db
        .prepare<
          unknown[],
          { id: string; tiers: string | null }
        >(`SELECT id, tiers FROM task_tasks ORDER BY id`)
        .all()
      expect(rows).toEqual([
        { id: 't-1', tiers: JSON.stringify(['function']) },
        { id: 't-2', tiers: JSON.stringify(['ui']) }, // ui + desktop → ui（换算后去重）
        { id: 't-3', tiers: JSON.stringify(['internal-api', 'function']) }, // 保序换算 + 去重
        { id: 't-4', tiers: null }, // [] 归一为空（NULL = 未声明）
        { id: 't-5', tiers: null }, // NULL 保持「未声明」
      ])
      // 六值封闭：列内取值全部在 DELIVERY_TIERS 内
      const SIX = [
        'ui',
        'public-api',
        'internal-api',
        'function',
        'chore',
        'docs',
      ]
      for (const row of db
        .prepare<
          unknown[],
          { tiers: string | null }
        >(`SELECT tiers FROM task_tasks WHERE tiers IS NOT NULL`)
        .all()) {
        for (const v of JSON.parse(row.tiers!) as string[])
          expect(SIX).toContain(v)
      }
    } finally {
      domain.db.close()
    }
  })

  it('历史 evidence_json 内的 facets 键不被改写（逐字节不变），读面原样容忍', () => {
    const evidenceJson = JSON.stringify({
      summary: '历史结算',
      gates: { compile: true, test: true },
      fields: { facets: ['pure-logic'], testsPassed: 3 },
    })
    const domain = seedV3ThenReopen((d) => {
      d.prepare(
        `INSERT INTO task_tasks (id, slug, local_id, title, task_type, facets, project_key, created_at, updated_at)
         VALUES ('t-1', 'alpha', '1', 'T', 'coding-feature', '["pure-logic"]', 'k', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      ).run()
      d.prepare(
        `INSERT INTO task_settlements (id, task_id, seq, result, ac_results_json, commit_hash, evidence_json, created_at)
         VALUES ('s-1', 't-1', 1, 'success', '[]', 'c1', ?, '2026-01-02T00:00:00.000Z')`,
      ).run(evidenceJson)
    })
    try {
      const row = domain.db
        .prepare<
          unknown[],
          { evidence_json: string }
        >(`SELECT evidence_json FROM task_settlements WHERE id = 's-1'`)
        .get()
      expect(row?.evidence_json).toBe(evidenceJson) // 逐字节不变——迁移不触 task_settlements
      const parsed = JSON.parse(row!.evidence_json) as {
        fields?: { facets?: string[] }
      }
      expect(parsed.fields?.facets).toEqual(['pure-logic']) // 读面原样容忍（不改写不拒读，键保持 facets）
    } finally {
      domain.db.close()
    }
  })

  it('畸形 facets 负载归「未声明」（NULL），不炸迁移', () => {
    const domain = seedV3ThenReopen((d) => {
      d.prepare(
        `INSERT INTO task_tasks (id, slug, local_id, title, task_type, facets, project_key, created_at, updated_at)
         VALUES ('t-1', 'alpha', '1', 'T', 'coding-feature', '{not-json', 'k', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      ).run()
    })
    try {
      const row = domain.db
        .prepare<
          unknown[],
          { tiers: string | null }
        >(`SELECT tiers FROM task_tasks WHERE id = 't-1'`)
        .get()
      expect(row?.tiers).toBeNull()
    } finally {
      domain.db.close()
    }
  })
})
