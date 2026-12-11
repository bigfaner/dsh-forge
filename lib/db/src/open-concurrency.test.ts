// 迁移打开序并发安全（bug 3392c74f 修复配套）：
// · applyMigration 以 BEGIN IMMEDIATE 开启并在事务内重读当前版本——版本已达迁移版本时
//   跳过全部语句（后到者等先到者提交后读到新版本，不在已迁移 schema 上重跑语句）；
// · 备份先落位者赢：目标已存在不覆盖（不存在「先 unlink 同名备份」路径）；
// · 备份失败仍 fail-closed，临时文件被清理。
import {
  readdirSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { afterAll, describe, expect, it } from 'vitest'
import Database from '@dsh-forge/lib-db'
import { openDatabase, type Migration } from './open.js'

let dir: string
let seq = 0
const dbPath = () =>
  join(
    (dir ??= mkdtempSync(join(tmpdir(), 'dsh-forge-db-concurrency-'))),
    `state-${String(++seq).padStart(3, '0')}.db`,
  )

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

/** 独立版本线序列：v1 建 schema_meta + t；v2 建 marker 表 + 插一行（可观测的副作用语句）。 */
const migrations: Migration[] = [
  {
    version: 1,
    statements: [
      `CREATE TABLE schema_meta (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)`,
      `CREATE TABLE t (id TEXT PRIMARY KEY)`,
    ],
  },
  {
    version: 2,
    statements: [
      `CREATE TABLE marker_v2 (id INTEGER)`,
      `INSERT INTO marker_v2 VALUES (1)`,
    ],
  },
]

const today = () => new Date().toISOString().slice(0, 10)

describe('applyMigration：BEGIN IMMEDIATE + 事务内重读版本', () => {
  it('后到者拿锁后读到新版本 → 跳过全部语句（不重跑、版本行不重复）', async () => {
    const path = dbPath()
    openDatabase(path, { migrations, schemaVersion: 1 }).close()

    // 模拟先到者：另一线程持写锁、事务内把版本抬到 2（只落版本行，不落 marker 语句），
    // 150ms 后提交——主线程的 openDatabase 卡在迁移事务的 BEGIN IMMEDIATE 上等它。
    const sab = new SharedArrayBuffer(8)
    const workerSrc = `
      const { parentPort, workerData } = require('node:worker_threads')
      const { DatabaseSync } = require('node:sqlite')
      const sync = new DatabaseSync(workerData.path)
      sync.exec('BEGIN IMMEDIATE')
      sync.prepare("INSERT INTO schema_meta (version, applied_at) VALUES (2, '2026-01-01T00:00:00.000Z')").run()
      parentPort.postMessage('locked')
      Atomics.wait(new Int32Array(workerData.sab), 0, 0, workerData.commitAfterMs)
      sync.exec('COMMIT')
      sync.close()
      parentPort.postMessage('done')
    `
    const worker = new Worker(workerSrc, {
      eval: true,
      workerData: { path, sab, commitAfterMs: 150 },
    })
    const locked = new Promise<void>((resolve) => {
      worker.on('message', (m: string) => {
        if (m === 'locked') resolve()
      })
    })
    const done = new Promise<void>((resolve) => {
      worker.on('message', (m: string) => {
        if (m === 'done') resolve()
      })
    })
    // 先等 worker 持写锁（等锁期间主线程事件循环空闲，消息可送达），再同步调 openDatabase——
    // openDatabase 卡在迁移事务的 BEGIN IMMEDIATE 上；worker 150ms 后自行提交唤醒它
    await locked

    const db = openDatabase(path, { migrations, schemaVersion: 2 })
    await done
    try {
      // 重读版本 = 2 → v2 语句被跳过：marker 表不存在；schema_meta 恰一行 v2（worker 落的那行）
      expect(
        db
          .prepare<
            SQLInputValue | undefined,
            {
              name: string
            }
          >(
            `SELECT name FROM sqlite_master WHERE type='table' AND name='marker_v2'`,
          )
          .get(),
      ).toBeUndefined()
      expect(
        db
          .prepare<
            SQLInputValue | undefined,
            {
              n: number
            }
          >(`SELECT COUNT(*) AS n FROM schema_meta WHERE version = 2`)
          .get()?.n,
      ).toBe(1)
    } finally {
      db.close()
    }
  })

  it('迁移事务以 BEGIN IMMEDIATE 开启（源码断言：.immediate() 变体在位）', async () => {
    const { readFile } = await import('node:fs/promises')
    const { fileURLToPath } = await import('node:url')
    const src = await readFile(
      join(fileURLToPath(new URL('.', import.meta.url)), 'open.ts'),
      'utf8',
    )
    expect(src).toContain('.immediate()')
    expect(src).toContain('readCurrentVersion(db, domain)')
  })
})

describe('backupBeforeMigrations：先落位者赢（目标已存在不覆盖）', () => {
  it('目标备份已存在 → 保留现有那份（内容不被替换），迁移照常应用，临时文件清理', () => {
    const path = dbPath()
    openDatabase(path, { migrations, schemaVersion: 1 }).close()
    const backupFile = `${path}.bak-${today()}-pre-v2`
    writeFileSync(backupFile, 'first-mover-marker')

    const db = openDatabase(path, { migrations, schemaVersion: 2 })
    try {
      expect(
        db
          .prepare<
            SQLInputValue | undefined,
            { v: number }
          >(`SELECT MAX(version) AS v FROM schema_meta`)
          .get()?.v,
      ).toBe(2)
    } finally {
      db.close()
    }
    // 先落位者赢：现有备份内容原样保留，不覆盖
    expect(readFileSync(backupFile, 'utf8')).toBe('first-mover-marker')
    // 临时文件零残留
    expect(
      readdirSync(dirname(path)).filter((f) => f.endsWith('.tmp')),
    ).toEqual([])
  })

  it('源码断言：不存在「先 unlink 同名备份」路径', async () => {
    const { readFile } = await import('node:fs/promises')
    const { fileURLToPath } = await import('node:url')
    const src = await readFile(
      join(fileURLToPath(new URL('.', import.meta.url)), 'open.ts'),
      'utf8',
    )
    expect(src).not.toContain('unlinkSync(backupFile)')
    expect(src).toContain('COPYFILE_EXCL')
  })
})

describe('备份失败 fail-closed（临时名形态）', () => {
  it('落位失败（目标路径被目录占据）→ 抛错不迁移，临时文件被清理', () => {
    const path = dbPath()
    openDatabase(path, { migrations, schemaVersion: 1 }).close()
    // 占据备份目标路径：VACUUM INTO 到临时名成功、落位 copyFileSync 必失败 → 整体拒开
    mkdirSync(`${path}.bak-${today()}-pre-v2`)
    expect(() =>
      openDatabase(path, { migrations, schemaVersion: 2 }),
    ).toThrowError()

    const check = new Database(path)
    expect(
      check
        .prepare<
          SQLInputValue | undefined,
          { v: number }
        >(`SELECT MAX(version) AS v FROM schema_meta`)
        .get()?.v,
    ).toBe(1)
    check.close()
    // 临时文件零残留（fail-closed 清理）
    expect(
      readdirSync(dirname(path)).filter((f) => f.endsWith('.tmp')),
    ).toEqual([])
  })
})
