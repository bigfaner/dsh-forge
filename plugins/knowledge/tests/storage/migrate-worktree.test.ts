// worktree 注册行塌缩迁移集成测试（knowledge-worktree-multi-checkout §2 / 测试策略 §4）：
// 真实 sqlite（openKnowledgeDatabase 建库）+ git porcelain 桩 + config.dbFile 显式触发
// （start.test.ts 先例，零 DSH_HOME）。迁移不依赖 project 端口——被测签名无端口参数，
// 端口缺席与在场的判定面结构同型，本文件全程零端口注入即缺席形态。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type Database from '@dsh-forge/lib-db'
import { afterEach, describe, expect, it } from 'vitest'
import { projectKeyOf } from '@dsh-forge/lib-path'
import { openKnowledgeDatabase } from '../../host/storage/open.js'
import { canonicalWsPath } from '../../host/storage/registry.js'
import {
  runWorktreeRowCollapseMigration,
  WORKTREE_ROW_COLLAPSE_SOURCE,
} from '../../host/storage/migrate-worktree.js'
import { startSelfHostedStorage } from '../../host/storage/start.js'
import type { GitPorcelainRunner } from '@dsh-forge/lib-path/project-root'

const roots: string[] = []
function tmpRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'knowledge-wt-migrate-'))
  roots.push(root)
  return root
}
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true })
})

/** 夹具库形态（migrate.test.ts buildLegacyDb 同族改型——自持库直接种 worktree 行）： */
interface OwnershipRows {
  readonly main: string
  readonly worktree: string
  /** 主检出注册行 project_id 种值（undefined = 落 NULL——种子迁移/预置行形态） */
  readonly mainProjectId?: string
  /** worktree 键 recall_logs 行数 + 无关键行数（0 = 不种） */
  readonly recall?: {
    readonly worktreeKeyed: number
    readonly unrelated: number
  }
}

/**
 * 自持库种行：main 注册行 + worktree 注册行（各带一条 knowledge_domains 域行）+
 * 全局行（scope='global'）+ 索引行（knowledge_entries/versions 各一行——rebuild 缓存表
 * 形态，迁移波及面外的对照物）+ recall_logs 行（worktree 键 + 无关键）。
 * 全部走 canonical 键（与注册链口径一致）。
 */
function buildOwnershipDb(
  root: string,
  rows: OwnershipRows,
): Database.Database {
  const db = openKnowledgeDatabase(join(root, 'knowledge.db'))
  const now = '2026-01-01T00:00:00Z'
  const insert = db.prepare(
    `INSERT INTO knowledge_registry (ws_path, knowledge_dir, project_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
  )
  const insertGlobal = db.prepare(
    `INSERT INTO knowledge_registry (ws_path, knowledge_dir, scope, created_at, updated_at)
     VALUES (?, ?, 'global', ?, ?)`,
  )
  const insertDomain = db.prepare(
    `INSERT INTO knowledge_domains (ws_path, domain, updated_at) VALUES (?, ?, ?)`,
  )
  insert.run(
    canonicalWsPath(rows.main),
    join(rows.main, '.knowledge'),
    rows.mainProjectId ?? null,
    now,
    now,
  )
  insert.run(
    canonicalWsPath(rows.worktree),
    join(rows.worktree, '.knowledge'),
    null,
    now,
    now,
  )
  insertGlobal.run(join(root, 'global'), join(root, 'global'), now, now)
  insertDomain.run(canonicalWsPath(rows.main), 'guides', now)
  insertDomain.run(canonicalWsPath(rows.worktree), 'guides', now)
  db.prepare(
    `INSERT INTO knowledge_entries (id, title, title_norm, status, effective_rank, domain, updated_at)
     VALUES ('entry-1', 'A', 'a', 'confirmed', 0.4, 'guides', ?)`,
  ).run(now)
  db.prepare(
    `INSERT INTO knowledge_entry_versions (id, version_ts, file_path, content_hash, recorded_at)
     VALUES ('entry-1', ?, ?, 'h1', ?)`,
  ).run(now, join(rows.main, '.knowledge', 'guides', 'a.md'), now)
  if (rows.recall !== undefined) {
    const insertRecall = db.prepare(
      `INSERT INTO knowledge_recall_logs (project_id, call_id, session_id, verb, hit_count, created_at)
       VALUES (?, ?, 'sess', 'search', 1, ?)`,
    )
    const worktreeKey = projectKeyOf(canonicalWsPath(rows.worktree))
    for (let i = 0; i < rows.recall.worktreeKeyed; i += 1) {
      insertRecall.run(worktreeKey, `call-wt-${i}`, now)
    }
    for (let i = 0; i < rows.recall.unrelated; i += 1) {
      insertRecall.run(`unrelated-key-${i}`, `call-un-${i}`, now)
    }
  }
  return db
}

function registryPaths(db: Database.Database): string[] {
  return db
    .prepare<unknown[], { ws_path: string }>(
      `SELECT ws_path FROM knowledge_registry ORDER BY ws_path`,
    )
    .all()
    .map((r) => r.ws_path)
    .sort()
}

function domainPathsOf(db: Database.Database, wsPath: string): number {
  return (
    db
      .prepare<
        [string],
        { n: number }
      >(`SELECT COUNT(*) AS n FROM knowledge_domains WHERE ws_path = ?`)
      .get(canonicalWsPath(wsPath))?.n ?? 0
  )
}

function registryProjectIdOf(
  db: Database.Database,
  wsPath: string,
): string | null {
  return (
    db
      .prepare<
        [string],
        { project_id: string | null }
      >(`SELECT project_id FROM knowledge_registry WHERE ws_path = ?`)
      .get(canonicalWsPath(wsPath))?.project_id ?? null
  )
}

function recallProjectIds(db: Database.Database): string[] {
  return db
    .prepare<unknown[], { project_id: string }>(
      `SELECT project_id FROM knowledge_recall_logs ORDER BY id`,
    )
    .all()
    .map((r) => r.project_id)
}

/** porcelain 桩：首条目 = main、第二条目 = worktree（git 主检出恒先列） */
function porcelain(main: string, worktree: string): GitPorcelainRunner {
  return () =>
    `worktree ${main.replace(/\\/g, '/')}\n\nworktree ${worktree.replace(/\\/g, '/')}\n`
}

describe('runWorktreeRowCollapseMigration（判别与删除）', () => {
  it('git 可用：非首条目的 worktree 注册行与其域行删除，main 行与全局行不动（config.dbFile 显式触发）', () => {
    const root = tmpRoot()
    const main = join(root, 'ws-main')
    const worktree = join(main, '.forge', 'worktrees', 'wt-a')
    const dbFile = join(root, 'knowledge.db')
    // 先种存量库文件（含 worktree 行），再经 config.dbFile 显式路径触发装配期迁移
    buildOwnershipDb(root, { main, worktree }).close()
    const storage = startSelfHostedStorage({
      dbFile: dbFile,
      worktreeGitRunner: porcelain(main, worktree),
    })
    const s = storage!
    try {
      expect(s.worktreeCollapse).toEqual({
        status: 'done',
        removedRows: 1,
        rewrittenRecallRows: 0,
        rewrittenMainRows: 1,
      })
      expect(registryPaths(s.db)).toEqual([
        join(root, 'global'),
        canonicalWsPath(main),
      ])
      expect(domainPathsOf(s.db, worktree)).toBe(0)
      expect(domainPathsOf(s.db, main)).toBe(1)
      expect(markerRow(s.db)).toEqual({
        source: WORKTREE_ROW_COLLAPSE_SOURCE,
        registry_rows: 1,
        recall_rows: 0,
      })
    } finally {
      s.close()
    }
  })

  it('迁移不依赖 project 端口：无端口 ctx（零端口注入）判定结果同型', () => {
    const root = tmpRoot()
    const main = join(root, 'ws-main')
    const worktree = join(main, '.forge', 'worktrees', 'wt-b')
    const db = buildOwnershipDb(root, { main, worktree })
    // 端口缺席形态 = 迁移调用零端口参数（签名结构上不触达 project 端口）
    const result = runWorktreeRowCollapseMigration(db, {
      gitRunner: porcelain(main, worktree),
    })
    expect(result.status).toBe('done')
    expect(result.removedRows).toBe(1)
    expect(result.rewrittenMainRows).toBe(1)
    expect(registryPaths(db)).not.toContain(canonicalWsPath(worktree))
    expect(domainPathsOf(db, worktree)).toBe(0)
    expect(registryPaths(db)).toContain(canonicalWsPath(main))
    db.close()
  })

  it('git 不可用且目录不可达：canonicalWsPath 词法回退，ws_path 命中 MARKER_PATTERN 的注册行被删除', () => {
    const root = tmpRoot()
    const main = join(root, 'ws-main')
    // 目录不可达：路径不存在（spawnSync cwd 非法 → 探针抛错 fail-soft）；
    // gitRunner 注入桩恒抛错双保险——两条 git 不可用形态同轮覆盖
    const unreachable = join(root, 'ws-main', '.forge', 'worktrees', 'gone')
    const db = buildOwnershipDb(root, { main, worktree: unreachable })
    const throwing: GitPorcelainRunner = () => {
      throw new Error('git absent')
    }
    const result = runWorktreeRowCollapseMigration(db, {
      gitRunner: throwing,
    })
    expect(result.status).toBe('done')
    expect(result.removedRows).toBe(1)
    expect(registryPaths(db)).not.toContain(canonicalWsPath(unreachable))
    expect(domainPathsOf(db, unreachable)).toBe(0)
    expect(registryPaths(db)).toContain(canonicalWsPath(main))
    db.close()
  })

  it('幂等：标记行落账后二次迁移 skipped-done 零删除', () => {
    const root = tmpRoot()
    const main = join(root, 'ws-main')
    const worktree = join(main, '.forge', 'worktrees', 'wt-c')
    const db = buildOwnershipDb(root, { main, worktree })
    const first = runWorktreeRowCollapseMigration(db, {
      gitRunner: porcelain(main, worktree),
    })
    expect(first.status).toBe('done')
    const before = registryPaths(db)
    const second = runWorktreeRowCollapseMigration(db, {
      gitRunner: porcelain(main, worktree),
    })
    expect(second).toEqual({
      status: 'skipped-done',
      removedRows: 0,
      rewrittenRecallRows: 0,
      rewrittenMainRows: 0,
    })
    expect(registryPaths(db)).toEqual(before)
    db.close()
  })
})

describe('runWorktreeRowCollapseMigration（归并与改写）', () => {
  it('worktree 键的 recall_logs.project_id 改写为主检出键，无关键原样', () => {
    const root = tmpRoot()
    const main = join(root, 'ws-main')
    const worktree = join(main, '.forge', 'worktrees', 'wt-d')
    const db = buildOwnershipDb(root, {
      main,
      worktree,
      recall: { worktreeKeyed: 2, unrelated: 1 },
    })
    const result = runWorktreeRowCollapseMigration(db, {
      gitRunner: porcelain(main, worktree),
    })
    expect(result.status).toBe('done')
    expect(result.removedRows).toBe(1)
    expect(result.rewrittenRecallRows).toBe(2)
    const mainKey = projectKeyOf(canonicalWsPath(main))
    expect(recallProjectIds(db)).toEqual([mainKey, mainKey, 'unrelated-key-0'])
    expect(markerRow(db)).toMatchObject({ recall_rows: 2 })
    db.close()
  })

  it('主检出注册行 project_id 改写为主检出 project_key（先规范化再派生）', () => {
    const root = tmpRoot()
    const main = join(root, 'ws-main')
    const worktree = join(main, '.forge', 'worktrees', 'wt-e')
    const db = buildOwnershipDb(root, {
      main,
      worktree,
      mainProjectId: 'legacy-core-uuid',
    })
    const result = runWorktreeRowCollapseMigration(db, {
      gitRunner: porcelain(main, worktree),
    })
    expect(result.status).toBe('done')
    expect(result.rewrittenMainRows).toBe(1)
    expect(registryProjectIdOf(db, main)).toBe(
      projectKeyOf(canonicalWsPath(main)),
    )
    db.close()
  })

  it('主检出的域行与索引行不受迁移影响（行数与内容不变）', () => {
    const root = tmpRoot()
    const main = join(root, 'ws-main')
    const worktree = join(main, '.forge', 'worktrees', 'wt-f')
    const db = buildOwnershipDb(root, { main, worktree })
    const result = runWorktreeRowCollapseMigration(db, {
      gitRunner: porcelain(main, worktree),
    })
    expect(result.status).toBe('done')
    expect(domainPathsOf(db, main)).toBe(1)
    const entry = db
      .prepare<
        unknown[],
        { id: string; domain: string; updated_at: string }
      >(`SELECT id, domain, updated_at FROM knowledge_entries`)
      .all()
    expect(entry).toEqual([
      { id: 'entry-1', domain: 'guides', updated_at: '2026-01-01T00:00:00Z' },
    ])
    const versions = db
      .prepare<
        unknown[],
        { id: string; content_hash: string }
      >(`SELECT id, content_hash FROM knowledge_entry_versions`)
      .all()
    expect(versions).toEqual([{ id: 'entry-1', content_hash: 'h1' }])
    // 全局库行与内容不受迁移影响：行在、project_id 仍空
    expect(registryPaths(db)).toContain(join(root, 'global'))
    expect(registryProjectIdOf(db, join(root, 'global'))).toBeNull()
    db.close()
  })
})

function markerRow(
  db: Database.Database,
): { source: string; registry_rows: number; recall_rows: number } | undefined {
  return db
    .prepare<
      [string],
      { source: string; registry_rows: number; recall_rows: number }
    >(`SELECT source, registry_rows, recall_rows FROM seed_migration WHERE source = ?`)
    .get(WORKTREE_ROW_COLLAPSE_SOURCE)
}
