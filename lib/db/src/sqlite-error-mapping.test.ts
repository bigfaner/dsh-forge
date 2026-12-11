import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { remapSqliteError } from './errors.js'
import Database from './sqlite.js'

let dir: string
let seq = 0
afterAll(() => {
  if (dir)
    rmSync(dir, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100,
    })
})

function driverError(message: string): Error {
  return Object.assign(new Error(message), { code: 'ERR_SQLITE_ERROR' })
}

describe('remapSqliteError：已知 message 前缀 → 语义扩展码', () => {
  const cases = [
    {
      message: 'UNIQUE constraint failed: t.a, t.b',
      code: 'SQLITE_CONSTRAINT_UNIQUE',
    },
    {
      message: 'FOREIGN KEY constraint failed',
      code: 'SQLITE_CONSTRAINT_FOREIGNKEY',
    },
    {
      message: 'NOT NULL constraint failed: t.a',
      code: 'SQLITE_CONSTRAINT_NOTNULL',
    },
    {
      message: 'CHECK constraint failed: positive(a)',
      code: 'SQLITE_CONSTRAINT_CHECK',
    },
    {
      message: 'unrecognized token: "0x" (t.a)',
      code: 'SQLITE_ERROR',
    },
  ] as const

  for (const { message, code } of cases) {
    it(`"${message.slice(0, 24)}…" → ${code}`, () => {
      const original = driverError(message)
      const mapped = remapSqliteError(original)
      expect(mapped).toBeInstanceOf(Error)
      expect(mapped).toMatchObject({
        name: 'SqliteError',
        code,
        message,
        cause: original,
      })
    })
  }
})

describe('remapSqliteError：非可识别错误对象走默认映射，不抛新错', () => {
  it('非 ERR_SQLITE_ERROR 的 Error 原样返回', () => {
    const original = new Error('boom')
    expect(remapSqliteError(original)).toBe(original)
  })
  it('普通对象原样返回', () => {
    const original = { nope: true }
    expect(remapSqliteError(original)).toBe(original)
  })
  it('字符串原样返回', () => {
    expect(remapSqliteError('boom')).toBe('boom')
  })
  it('null 原样返回', () => {
    expect(remapSqliteError(null)).toBe(null)
  })
  it('undefined 原样返回', () => {
    expect(remapSqliteError(undefined)).toBe(undefined)
  })
})

describe('remapSqliteError：真实 SQLite 语句错误端到端', () => {
  const dbPath = () =>
    join(
      (dir ??= mkdtempSync(join(tmpdir(), 'dsh-forge-remap-'))),
      `t-${String(++seq).padStart(3, '0')}.db`,
    )

  function schemaDb(): Database.Database {
    const db = new Database(dbPath())
    db.exec(
      `CREATE TABLE t (
        a TEXT UNIQUE,
        b TEXT NOT NULL CHECK (b <> 'forbidden'),
        c TEXT
      );
      CREATE TABLE ref (a TEXT REFERENCES t(a));`,
    )
    db.prepare('INSERT INTO t (a, b, c) VALUES (?, ?, ?)').run('a1', 'ok', null)
    return db
  }

  function expectRemapped(fn: () => void, code: string): void {
    try {
      fn()
      expect.unreachable('应当抛出被重映射的错误')
    } catch (e) {
      expect(e).toMatchObject({ name: 'SqliteError', code })
      expect(e).toBeInstanceOf(Error)
    }
  }

  it('UNIQUE 冲突 → SQLITE_CONSTRAINT_UNIQUE，原始消息保留', () => {
    const db = schemaDb()
    try {
      expectRemapped(
        () => db.prepare('INSERT INTO t (a, b) VALUES (?, ?)').run('a1', 'x'),
        'SQLITE_CONSTRAINT_UNIQUE',
      )
      try {
        db.prepare('INSERT INTO t (a, b) VALUES (?, ?)').run('a1', 'x')
      } catch (e) {
        expect(e).toMatchObject({ message: 'UNIQUE constraint failed: t.a' })
      }
    } finally {
      db.close()
    }
  })

  it('NOT NULL 冲突 → SQLITE_CONSTRAINT_NOTNULL', () => {
    const db = schemaDb()
    try {
      expectRemapped(
        () => db.prepare('INSERT INTO t (a, b) VALUES (?, ?)').run('a2', null),
        'SQLITE_CONSTRAINT_NOTNULL',
      )
    } finally {
      db.close()
    }
  })

  it('CHECK 冲突 → SQLITE_CONSTRAINT_CHECK', () => {
    const db = schemaDb()
    try {
      expectRemapped(
        () =>
          db
            .prepare('INSERT INTO t (a, b) VALUES (?, ?)')
            .run('a3', 'forbidden'),
        'SQLITE_CONSTRAINT_CHECK',
      )
    } finally {
      db.close()
    }
  })

  it('FOREIGN KEY 冲突 → SQLITE_CONSTRAINT_FOREIGNKEY', () => {
    const db = schemaDb()
    try {
      expectRemapped(
        () => db.prepare('INSERT INTO ref (a) VALUES (?)').run('missing'),
        'SQLITE_CONSTRAINT_FOREIGNKEY',
      )
    } finally {
      db.close()
    }
  })

  it('未知前缀（语法错误）→ 默认 SQLITE_ERROR', () => {
    const db = schemaDb()
    try {
      expectRemapped(
        () => db.exec('SELECT definitely_not_a_token FROM t'),
        'SQLITE_ERROR',
      )
    } finally {
      db.close()
    }
  })
})
