// 多进程并发首开集成测试（bug 3392c74f 修复验收——真实子进程）：
// 两个真实 node 子进程相差 ~100ms 对同一个待迁移的大库调 openDatabase：
// · 双方成功返回；迁移恰一次（schema_meta 与 migration_digests 各恰一行 v4）；
// · 列结构与数据换算正确；
// · 迁移前备份恰一份且为迁移前状态（先落位者赢）；无 .tmp 临时文件残留。
// 库体积取舍：zeroblob 灌 ~60MB（252 × 250KB）让 VACUUM INTO 备份耗时 ~0.3-0.5s
// 可见（探针实测 400MB ≈ 2-3s），足以覆盖 100ms 启动差又不拖慢测试（探针配方）。
import { spawn, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import Database from '@dsh-forge/lib-db'

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..')
const DIST_INDEX = join(REPO_ROOT, 'lib', 'db', 'dist', 'index.js')
const TSC = join(REPO_ROOT, 'node_modules', 'typescript', 'bin', 'tsc')

let dir: string

beforeAll(() => {
  // 子进程直跑编译产物：先重建 lib/db dist，保证子进程测到当前源码
  const build = spawnSync(process.execPath, [TSC, '-b'], {
    cwd: join(REPO_ROOT, 'lib', 'db'),
    windowsHide: true,
  })
  expect(build.status).toBe(0)
  dir = mkdtempSync(join(tmpdir(), 'dsh-forge-db-open-concurrency-'))
})

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

const DOMAIN = 'probe-domain'
const BLOB_ROWS = Math.ceil((60 * 1024 * 1024) / 250_000)
const SLOW_ROWS = 800_000

/** 子进程脚本（探针 child.mjs/common.mjs 改造——迁移语句为测试自造，形态同 task-loop v4）。 */
const CHILD_SRC = `
import { pathToFileURL } from 'node:url'
const { openDatabase } = await import(pathToFileURL(${JSON.stringify(DIST_INDEX)}))
const MIGRATIONS_V3 = [
  { version: 1, statements: [
    \`CREATE TABLE task_tasks (id TEXT PRIMARY KEY, title TEXT NOT NULL, facets TEXT)\`,
    \`INSERT INTO task_tasks (id, title, facets) VALUES ('t1','a','["pure-logic"]'),('t2','b','["ui","desktop"]'),('t3','c','[]'),('t4','d',NULL)\`,
  ] },
  { version: 2, statements: [
    'CREATE TABLE IF NOT EXISTS probe_blobs (id INTEGER PRIMARY KEY, b BLOB)',
    \`INSERT INTO probe_blobs WITH RECURSIVE c(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM c WHERE x <= ${BLOB_ROWS}) SELECT x, zeroblob(250000) FROM c\`,
  ] },
  { version: 3, statements: ['CREATE TABLE IF NOT EXISTS probe_v3 (x INTEGER)'] },
]
const MIGRATIONS_V4 = [
  ...MIGRATIONS_V3,
  { version: 4, statements: [
    \`INSERT INTO probe_v3 WITH RECURSIVE c(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM c WHERE x < ${SLOW_ROWS}) SELECT x FROM c\`,
    'DELETE FROM probe_v3',
    'ALTER TABLE task_tasks RENAME COLUMN facets TO tiers',
    \`UPDATE task_tasks SET tiers = replace(tiers, 'pure-logic', 'function') WHERE tiers IS NOT NULL\`,
  ] },
]
const [dbFile, mode] = process.argv.slice(2)
const out = { pid: process.pid, mode }
try {
  const schemaVersion = mode === 'setup' ? 3 : 4
  const db = openDatabase(dbFile, { migrations: schemaVersion === 3 ? MIGRATIONS_V3 : MIGRATIONS_V4, schemaVersion, domain: ${JSON.stringify(DOMAIN)} })
  if (mode === 'open') {
    out.columns = db.prepare("SELECT name FROM pragma_table_info('task_tasks')").all().map((r) => r.name)
    out.rows = db.prepare('SELECT id, tiers FROM task_tasks ORDER BY id').all()
  }
  db.close()
  out.result = 'ok'
} catch (e) {
  out.result = 'error'
  out.error = (e && e.message) || String(e)
}
process.stdout.write('__RESULT__' + JSON.stringify(out) + '\\n')
`

interface ChildResult {
  pid: number
  mode: string
  result: 'ok' | 'error'
  error?: string
  columns?: string[]
  rows?: Array<{ id: string; tiers: string | null }>
}

function runChild(
  script: string,
  dbFile: string,
  mode: string,
): Promise<ChildResult> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(process.execPath, [script, dbFile, mode], {
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d: Buffer) => {
      stdout += d.toString()
    })
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString()
    })
    child.on('error', rejectPromise)
    child.on('close', (code) => {
      const line = stdout.split('\n').find((l) => l.startsWith('__RESULT__'))
      if (!line) {
        rejectPromise(
          new Error(
            `子进程无结果输出: stdout=${stdout} stderr=${stderr} code=${code}`,
          ),
        )
        return
      }
      resolvePromise(JSON.parse(line.slice('__RESULT__'.length)) as ChildResult)
    })
  })
}

describe('多进程并发首开（迁移互斥 + 备份先落位者赢）', () => {
  it('两个子进程相差 ~100ms 并发打开待迁移大库：双方成功、迁移恰一次、备份恰一份且为迁移前状态', async () => {
    const script = join(dir, 'child.mjs')
    writeFileSync(script, CHILD_SRC)
    const dbFile = join(dir, 'shared.db')

    // 先以 v3 建库（模拟存量库）
    const setup = await runChild(script, dbFile, 'setup')
    expect(setup.result, `setup 失败: ${setup.error}`).toBe('ok')

    // A 先开，B 晚 ~100ms 启动（落在 A 的备份窗口内——修复前此场景 B unlink 抛 EBUSY）
    const aPromise = runChild(script, dbFile, 'open')
    await new Promise((r) => setTimeout(r, 100))
    const bPromise = runChild(script, dbFile, 'open')
    const [a, b] = await Promise.all([aPromise, bPromise])
    expect(a.result).toBe('ok')
    expect(b.result).toBe('ok')

    // 双方列结构与数据换算正确（RENAME facets→tiers + pure-logic→function）
    for (const r of [a, b]) {
      expect(r.columns).toEqual(['id', 'title', 'tiers'])
      expect(r.rows).toEqual([
        { id: 't1', tiers: '["function"]' },
        { id: 't2', tiers: '["ui","desktop"]' },
        { id: 't3', tiers: '[]' },
        { id: 't4', tiers: null },
      ])
    }

    // 只读核查：迁移恰一次（schema_meta / migration_digests 各域行恰 1/2/3/4）
    const check = new Database(dbFile, { readonly: true })
    try {
      const versions = check
        .prepare<SQLInputValue | undefined, { version: number }>(
          `SELECT version FROM schema_meta WHERE domain = ? ORDER BY version`,
        )
        .all(DOMAIN)
        .map((r) => r.version)
      expect(versions).toEqual([1, 2, 3, 4])
      const digestVersions = check
        .prepare<SQLInputValue | undefined, { version: number }>(
          `SELECT version FROM migration_digests WHERE domain = ? ORDER BY version`,
        )
        .all(DOMAIN)
        .map((r) => r.version)
      expect(digestVersions).toEqual([1, 2, 3, 4])
    } finally {
      check.close()
    }

    // 备份恰一份、为迁移前状态（含 facets 列、无 tiers 列、数据 4 行）
    const backups = readdirSync(dir).filter(
      (f) => f.includes('.bak-') && f.includes('-pre-v4'),
    )
    expect(backups).toEqual([
      `${dbFile.split(/[\\/]/).pop()}.bak-${new Date().toISOString().slice(0, 10)}-pre-v4`,
    ])
    const bak = new Database(join(dir, backups[0]), { readonly: true })
    try {
      const cols = bak
        .prepare<SQLInputValue | undefined, { name: string }>(
          `SELECT name FROM pragma_table_info('task_tasks')`,
        )
        .all()
        .map((r) => r.name)
      expect(cols).toEqual(['id', 'title', 'facets'])
      expect(
        bak
          .prepare<
            SQLInputValue | undefined,
            { n: number }
          >(`SELECT COUNT(*) AS n FROM task_tasks`)
          .get()?.n,
      ).toBe(4)
    } finally {
      bak.close()
    }

    // 临时文件零残留
    expect(readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([])
    expect(existsSync(dbFile)).toBe(true)
  }, 120_000)
})
