// worktree 注册行塌缩迁移集成测试（knowledge-worktree-multi-checkout §2 / 测试策略 §4）：
// 真实 sqlite（openKnowledgeDatabase 建库）+ git porcelain 桩 + config.dbFile 显式触发
// （start.test.ts 先例，零 DSH_HOME）。迁移不依赖 project 端口——被测签名无端口参数，
// 端口缺席与在场的判定面结构同型，本文件全程零端口注入即缺席形态。
import type { SQLInputValue } from 'node:sqlite'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type Database from '@dsh-forge/lib-db'
import { afterEach, describe, expect, it } from 'vitest'
import { projectKeyOf } from '@dsh-forge/lib-path'
import { openKnowledgeDatabase } from '../../host/storage/open.js'
import {
  canonicalWsPath,
  deleteRegistryRowCascade,
} from '../../host/storage/registry.js'
import {
  runWorktreeRowCollapseMigration,
  WORKTREE_ROW_COLLAPSE_SOURCE,
  type WorktreeRowRemover,
} from '../../host/storage/migrate-worktree.js'
import { startSelfHostedStorage } from '../../host/storage/start.js'
import { KNOWLEDGE_MIGRATE_EVENT } from '../../host/storage/diag.js'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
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
    .prepare<SQLInputValue | undefined, { ws_path: string }>(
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
    .prepare<SQLInputValue | undefined, { project_id: string }>(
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
    // 先种存量库文件（含 worktree 行），再经 config.dbFile 显式路径触发装配期迁移；
    // 主检出 .knowledge 物化——迁移提交后的 rebuild 以盘上文件再生，域行保留
    buildOwnershipDb(root, { main, worktree }).close()
    mkdirSync(join(main, '.knowledge', 'guides'), { recursive: true })
    writeFileSync(
      join(main, '.knowledge', 'guides', 'a.md'),
      `---\nid: entry-1\ntitle: A\nsummary: 摘要\nkeywords: [a]\n---\n\n正文。`,
    )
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

  it('git 不可用且目录可达：路径含保留段的行不判删（主检出误删防线不依赖 git 成功），warn 诊断列出跳过行', () => {
    const root = tmpRoot()
    const main = join(root, 'ws-main')
    const kept = join(root, 'elsewhere', 'worktrees', 'main-checkout')
    const db = buildOwnershipDb(root, { main, worktree: kept })
    mkdirSync(join(kept, '.knowledge'), { recursive: true })
    const throwing: GitPorcelainRunner = () => {
      throw new Error('git absent')
    }
    const diags: DiagEventPayload[] = []
    const result = runWorktreeRowCollapseMigration(db, {
      gitRunner: throwing,
      emit: (p) => diags.push(p),
    })
    expect(result.status).toBe('done')
    expect(result.removedRows).toBe(0)
    expect(registryPaths(db)).toContain(canonicalWsPath(kept))
    expect(domainPathsOf(db, kept)).toBe(1)
    expect(registryPaths(db)).toContain(canonicalWsPath(main))
    const warns = diags.filter(
      (d) => d.level === 'warn' && d.event === KNOWLEDGE_MIGRATE_EVENT,
    )
    expect(warns).toHaveLength(1)
    expect(warns[0]!.message).toContain(canonicalWsPath(kept))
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
  it('幂等：标记行落账后二次迁移 skipped-done 零删除（连接 total_changes 增量 0）', () => {
    const root = tmpRoot()
    const main = join(root, 'ws-main')
    const worktree = join(main, '.forge', 'worktrees', 'wt-c')
    const db = buildOwnershipDb(root, { main, worktree })
    const first = runWorktreeRowCollapseMigration(db, {
      gitRunner: porcelain(main, worktree),
    })
    expect(first.status).toBe('done')
    installChangeCounter(db)
    const before = registryPaths(db)
    const changesBefore = totalChanges(db)
    const second = runWorktreeRowCollapseMigration(db, {
      gitRunner: porcelain(main, worktree),
    })
    expect(second).toEqual({
      status: 'skipped-done',
      removedRows: 0,
      rewrittenRecallRows: 0,
      rewrittenMainRows: 0,
    })
    expect(totalChanges(db) - changesBefore).toBe(0)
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
        SQLInputValue | undefined,
        { id: string; domain: string; updated_at: string }
      >(`SELECT id, domain, updated_at FROM knowledge_entries`)
      .all()
    expect(entry).toEqual([
      { id: 'entry-1', domain: 'guides', updated_at: '2026-01-01T00:00:00Z' },
    ])
    const versions = db
      .prepare<
        SQLInputValue | undefined,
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

describe('runWorktreeRowCollapseMigration（幂等零写入 / 事务 / 备份）', () => {
  it('单一事务：删除缝注入故障（DELETE 后抛错）→ 整体回滚，库与迁移前快照逐表一致', () => {
    const root = tmpRoot()
    const main = join(root, 'ws-main')
    const worktree = join(main, '.forge', 'worktrees', 'wt-g')
    const db = buildOwnershipDb(root, {
      main,
      worktree,
      recall: { worktreeKeyed: 1, unrelated: 1 },
    })
    const before = wholeDbSnapshot(db)
    // remove 缝故障桩：先执行真实级联删除语句体、后抛错——落在事务中途
    const injecting: WorktreeRowRemover = (d, key) => {
      deleteRegistryRowCascade(d, key)
      throw new Error('inject-after-delete')
    }
    expect(() =>
      runWorktreeRowCollapseMigration(db, {
        gitRunner: porcelain(main, worktree),
        removeRegistryRow: injecting,
      }),
    ).toThrow('inject-after-delete')
    expect(wholeDbSnapshot(db)).toEqual(before)
    expect(markerRow(db)).toBeUndefined()
    db.close()
  })

  it('迁移前库文件带时间戳备份，逐字节等于迁移前快照；幂等跳过不再新增备份', () => {
    const root = tmpRoot()
    const main = join(root, 'ws-main')
    const worktree = join(main, '.forge', 'worktrees', 'wt-h')
    const dbFile = join(root, 'knowledge.db')
    const db = buildOwnershipDb(root, { main, worktree })
    // 归一 WAL 状态再取快照：迁移内 checkpoint(TRUNCATE) 会把 WAL 合回主文件——
    // 不归一时「合并前主文件」与「合并后备份」字节必异；归一后主文件字节稳定，
    // 逐字节断言锚定的是已含全部已提交数据的完整形态（旧实现裸拷缺尾，字节相等
    // 恰是缺陷证据——归因见本条注释）
    db.prepare<SQLInputValue | undefined, { busy: number }>(
      `PRAGMA wal_checkpoint(TRUNCATE)`,
    ).get()
    const before = readFileSync(dbFile)
    runWorktreeRowCollapseMigration(db, {
      gitRunner: porcelain(main, worktree),
      dbFile,
    })
    const backups = (dir: string): string[] =>
      readdirSync(dir).filter((f) =>
        /^knowledge\.db\.backup-\d{8}T\d{6}Z$/.test(f),
      )
    expect(backups(root)).toHaveLength(1)
    const backup = readFileSync(join(root, backups(root)[0]!))
    expect(backup.equals(before)).toBe(true)
    // 幂等路径：标记行在场 → skipped-done，零新备份
    const second = runWorktreeRowCollapseMigration(db, {
      gitRunner: porcelain(main, worktree),
      dbFile,
    })
    expect(second.status).toBe('skipped-done')
    expect(backups(root)).toHaveLength(1)
    db.close()
  })

  it('WAL 未 checkpoint 的已提交事务入备份：备份文件可独立打开且包含这些行', () => {
    const root = tmpRoot()
    const main = join(root, 'ws-main')
    const worktree = join(main, '.forge', 'worktrees', 'wt-j')
    const dbFile = join(root, 'knowledge.db')
    const db = buildOwnershipDb(root, {
      main,
      worktree,
      recall: { worktreeKeyed: 1, unrelated: 0 },
    })
    // 前置：-wal 文件在场且非空——已提交事务尚未 checkpoint 进主文件
    const walFile = `${dbFile}-wal`
    expect(existsSync(walFile)).toBe(true)
    expect(statSync(walFile).size).toBeGreaterThan(0)
    runWorktreeRowCollapseMigration(db, {
      gitRunner: porcelain(main, worktree),
      dbFile,
    })
    // 备份可独立打开且包含迁移前全部已提交行——WAL 尾事务不缺
    const list = readdirSync(root).filter((f) =>
      /^knowledge\.db\.backup-\d{8}T\d{6}Z$/.test(f),
    )
    expect(list).toHaveLength(1)
    const restored = openKnowledgeDatabase(join(root, list[0]!))
    try {
      expect(registryPaths(restored)).toContain(canonicalWsPath(worktree))
      expect(domainPathsOf(restored, worktree)).toBe(1)
      expect(recallProjectIds(restored)).toHaveLength(1)
    } finally {
      restored.close()
    }
    db.close()
  })

  it('迁移提交后 startSelfHostedStorage 触发一次 rebuild：主检出条目入索引，worktree 目录零入索引', () => {
    const root = tmpRoot()
    const main = join(root, 'ws-main')
    const worktree = join(main, '.forge', 'worktrees', 'wt-i')
    const dbFile = join(root, 'knowledge.db')
    const frontmatter = (id: string): string =>
      `---\nid: ${id}\ntitle: ${id}\nsummary: ${id} 摘要\nkeywords: [k]\n---\n\n正文。`
    mkdirSync(join(main, '.knowledge', 'guides'), { recursive: true })
    mkdirSync(join(worktree, '.knowledge', 'guides'), { recursive: true })
    writeFileSync(
      join(main, '.knowledge', 'guides', 'main.md'),
      frontmatter('kb-main'),
    )
    writeFileSync(
      join(worktree, '.knowledge', 'guides', 'wt.md'),
      frontmatter('kb-wt'),
    )
    buildOwnershipDb(root, { main, worktree }).close()
    const storage = startSelfHostedStorage({
      dbFile,
      worktreeGitRunner: porcelain(main, worktree),
    })
    const s = storage!
    try {
      expect(s.worktreeCollapse?.status).toBe('done')
      // rebuild 以注册行全集再生：迁移后仅剩主检出行——kb-main 入索引、
      // 夹具预置的失锚 entry-1 被 purge、worktree 条目零入索引
      expect(entryIds(s.db)).toEqual(['kb-main'])
    } finally {
      s.close()
    }
  })
})

function totalChanges(db: Database.Database): number {
  return (
    db
      .prepare<
        SQLInputValue | undefined,
        { n: number }
      >(`SELECT n FROM change_audit`)
      .get()?.n ?? 0
  )
}

/**
 * 行变更计数器：对迁移波及面各表挂 AFTER 触发器、累计到 temp 计数表——
 * 幂等「零写入」的机械断言（连接级 PRAGMA total_changes 经 lib-db 句柄不可达，
 * 计数器以纯 SQL 承载同一语义）。
 */
function installChangeCounter(db: Database.Database): void {
  db.exec(`CREATE TEMP TABLE change_audit (n INTEGER NOT NULL DEFAULT 0)`)
  db.exec(`INSERT INTO change_audit (n) VALUES (0)`)
  const tables = [
    'knowledge_registry',
    'knowledge_domains',
    'knowledge_entries',
    'knowledge_entry_versions',
    'knowledge_recall_logs',
    'seed_migration',
  ]
  for (const table of tables) {
    for (const event of ['INSERT', 'DELETE', 'UPDATE']) {
      db.exec(
        `CREATE TEMP TRIGGER audit_${table}_${event} AFTER ${event} ON ${table}
         BEGIN UPDATE change_audit SET n = n + 1; END`,
      )
    }
  }
}

function entryIds(db: Database.Database): string[] {
  return db
    .prepare<SQLInputValue | undefined, { id: string }>(
      `SELECT id FROM knowledge_entries ORDER BY id`,
    )
    .all()
    .map((r) => r.id)
}

/** 迁移波及面全表快照（判别表 + 域行 + 索引缓存 + recall）——回滚断言锚 */
function wholeDbSnapshot(db: Database.Database): {
  registry: { ws_path: string; project_id: string | null }[]
  domains: { ws_path: string; domain: string }[]
  entries: { id: string }[]
  versions: { id: string; content_hash: string }[]
  recall: { call_id: string; project_id: string }[]
} {
  return {
    registry: db
      .prepare<
        SQLInputValue | undefined,
        { ws_path: string; project_id: string | null }
      >(`SELECT ws_path, project_id FROM knowledge_registry ORDER BY ws_path`)
      .all(),
    domains: db
      .prepare<
        SQLInputValue | undefined,
        { ws_path: string; domain: string }
      >(`SELECT ws_path, domain FROM knowledge_domains ORDER BY ws_path, domain`)
      .all(),
    entries: db
      .prepare<
        SQLInputValue | undefined,
        { id: string }
      >(`SELECT id FROM knowledge_entries ORDER BY id`)
      .all(),
    versions: db
      .prepare<
        SQLInputValue | undefined,
        { id: string; content_hash: string }
      >(`SELECT id, content_hash FROM knowledge_entry_versions ORDER BY id`)
      .all(),
    recall: db
      .prepare<
        SQLInputValue | undefined,
        { call_id: string; project_id: string }
      >(`SELECT call_id, project_id FROM knowledge_recall_logs ORDER BY id`)
      .all(),
  }
}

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
