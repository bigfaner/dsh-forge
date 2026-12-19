// knowledge 读面限定范围单测（N-6）：热度聚合按请求行集限定（entry_id IN——
// idx_krl_entry 索引驱动，不再每次全表 GROUP BY）；域树聚合走实体表窄行（零 FTS JOIN
// 零逐卡文件读）；heatByEntry 全表动词带 digest 有界缓存（召回写入即失效）。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import Database from '@dsh-forge/lib-db'
import {
  createKnowledgeRegistry,
  openKnowledgeDatabase,
} from '../../host/storage/index.js'
import { createKnowledgeService } from '../../host/service/service.js'
import { prepareHeatByEntry } from '../../host/service/internal.js'

let home: string
let service: ReturnType<typeof createKnowledgeService>
let projectId: string
let db: Database.Database

const HEAT_AGGREGATE = /SUM\(CASE WHEN feedback/

beforeAll(() => {
  home = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-scoped-'))
  const wsDir = join(home, 'ws')
  const knowledgeDir = join(wsDir, '.knowledge')
  mkdirSync(join(knowledgeDir, 'backend'), { recursive: true })
  mkdirSync(join(knowledgeDir, 'frontend'), { recursive: true })
  writeFileSync(
    join(knowledgeDir, 'backend', 'api.md'),
    '---\ntitle: API\nid: kb-api\nstatus: confirmed\nsummary: 接口规范\nkeywords: [api]\n---\n正文',
    'utf8',
  )
  writeFileSync(
    join(knowledgeDir, 'backend', 'auth.md'),
    '---\ntitle: AUTH\nid: kb-auth\nsummary: 认证规范\nkeywords: [security]\n---\n正文',
    'utf8',
  )
  writeFileSync(
    join(knowledgeDir, 'frontend', 'ui.md'),
    '---\ntitle: UI\nid: kb-ui\nsummary: 界面规范\nkeywords: [ui]\n---\n正文',
    'utf8',
  )
  projectId = 'p-scoped'
  db = openKnowledgeDatabase(join(home, 'knowledge.db'))
  createKnowledgeRegistry(db).upsert(wsDir, knowledgeDir, projectId)
  // 执行记录窗覆盖语句集装配期与调用期（语句集预构建——仅记录 prepare 会漏掉预构建
  // 语句的执行）：RecordingDb 原型先于 service 构造挂上。
  Object.setPrototypeOf(db, RecordingDb.prototype)
  service = createKnowledgeService({ db, resolveWsPath: () => undefined })
})

afterAll(() => {
  db.close()
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
})

const executedSql: string[] = []
/** 执行记录语句（prepare 时包一层 all/get 计数——预构建语句的执行同样进窗） */
class RecordingDb extends Database {
  override prepare<P, R>(sql: string): Database.Statement<P, R> {
    const stmt = super.prepare<P, R>(sql)
    const get = stmt.get.bind(stmt)
    const all = stmt.all.bind(stmt)
    return {
      source: stmt.source,
      run: stmt.run,
      get: (first, ...rest) => {
        executedSql.push(sql)
        return get(first, ...rest)
      },
      all: (first, ...rest) => {
        executedSql.push(sql)
        return all(first, ...rest)
      },
    }
  }
}

function withSqlRecording(): void {
  executedSql.length = 0
  Object.setPrototypeOf(db, RecordingDb.prototype)
}

function insertRecall(o: {
  entryId: number
  verb?: string
  feedback?: number
}): void {
  db.prepare(
    `INSERT INTO knowledge_recall_logs (
       project_id, call_id, session_id, verb, entry_id, frontmatter_id, hit_count, feedback, created_at
     ) VALUES (?, ?, 's-rec', ?, ?, ?, 1, ?, '2026-01-01T00:00:00Z')`,
  ).run(
    projectId,
    `c-${Math.random()}`,
    o.verb ?? 'read',
    o.entryId,
    `fm-${o.entryId}`,
    o.feedback ?? 0,
  )
}

function entryRid(id: string): number {
  const row = db
    .prepare(`SELECT rowid AS rid FROM knowledge_entries WHERE id = ?`)
    .get(id) as { rid: number }
  return row.rid
}

function heatSqls(): string[] {
  return executedSql.filter((sql) => HEAT_AGGREGATE.test(sql))
}

describe('knowledge 读面限定范围（N-6）', () => {
  it('browse 域树：零 FTS JOIN、零热度聚合，域计数正确', async () => {
    await service.rebuildIndex(projectId)
    withSqlRecording()
    const nodes = await service.browse({ projectId })
    expect(nodes.find((n) => n.domainPath === 'backend')).toMatchObject({
      entryCount: 2,
      unconfirmedCount: 1,
      depth: 1,
    })
    expect(nodes.find((n) => n.domainPath === 'frontend')).toMatchObject({
      entryCount: 1,
      unconfirmedCount: 1,
    })
    expect(
      executedSql.some((sql) => /FROM knowledge_fts/.test(sql)),
      '域树聚合不应 JOIN knowledge_fts',
    ).toBe(false)
    expect(heatSqls(), '域树聚合不应跑热度 SQL').toEqual([])
  })

  it('listEntries：热度按请求行集限定（entry_id IN）', async () => {
    withSqlRecording()
    const cards = await service.listEntries({ projectId })
    expect(cards).toHaveLength(3)
    const sqls = heatSqls()
    expect(sqls.length).toBeGreaterThanOrEqual(1)
    for (const sql of sqls) expect(sql).toContain('IN (')
  })

  it('search：热度按候选行集限定（entry_id IN）', async () => {
    withSqlRecording()
    const hits = await service.search({ projectId, text: 'api' })
    expect(hits.length).toBeGreaterThanOrEqual(1)
    const sqls = heatSqls()
    expect(sqls.length).toBeGreaterThanOrEqual(1)
    for (const sql of sqls) expect(sql).toContain('IN (')
  })

  it('sessionRecall：热度按会话行引用限定，值与全表一致', async () => {
    await service.search({ projectId, text: 'api', sessionId: 's1' })
    const apiRid = entryRid('kb-api')
    insertRecall({ entryId: apiRid })
    withSqlRecording()
    const groups = await service.sessionRecall({
      projectId,
      sessionId: 's1',
    })
    const sqls = heatSqls()
    expect(sqls.length).toBeGreaterThanOrEqual(1)
    for (const sql of sqls) expect(sql).toContain('IN (')
    const full = new Map(
      prepareHeatByEntry(db)
        .all()
        .map((r) => [r.entry_id, r.heat] as const),
    )
    const heats = groups.flatMap((g) => g.hits.map((hit) => hit.heat))
    for (const heat of heats) expect(full.has(heat)).toBe(true)
  })

  it('heatByEntry：digest 未变命中缓存零聚合；召回写入后失效重算', async () => {
    const apiRid = entryRid('kb-api')
    withSqlRecording()
    const m1 = await service.heatByEntry(projectId)
    expect(heatSqls().length).toBeGreaterThanOrEqual(1)
    withSqlRecording()
    const m2 = await service.heatByEntry(projectId)
    expect(heatSqls(), 'digest 未变应命中缓存').toEqual([])
    expect(m2.get(apiRid)).toBe(m1.get(apiRid))
    insertRecall({ entryId: apiRid })
    withSqlRecording()
    const m3 = await service.heatByEntry(projectId)
    expect(heatSqls().length).toBeGreaterThanOrEqual(1)
    expect(m3.get(apiRid)).toBe((m2.get(apiRid) ?? 0) + 1)
  })
})
