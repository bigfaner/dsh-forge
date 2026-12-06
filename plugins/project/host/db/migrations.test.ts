// migrations v1→v2 lineage 测试（plugin-project 1.9 起 v1、v2 起修正面 schema）：
// project.db 新线（独立于中央 state.db 版本线），打开幂等，DDL 约束负样例（部分唯一索引 /
// UNIQUE(ws_path) / CHECK / CASCADE）——数据库级不变量非应用层自检。
// v2（bug-ledger-post-registration-revision）：bug_revisions 表 + project_bugs 重建
// （close_kind / close_reason / duplicate_of 三列 + CHECK 扩 closed）+ idx_bugs_status 重建。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  PROJECT_MIGRATIONS,
  PROJECT_DB_SCHEMA_VERSION,
  makeProjectMigrations,
} from './migrations.js'
import { openDatabase } from '@dsh-forge/lib-db'
import { openDomainDb } from './connection.js'

const homes: string[] = []

function fileDb() {
  const home = mkdtempSync(join(tmpdir(), 'project-db-mig-'))
  homes.push(home)
  return openDomainDb(home, { prefix: 'project' })
}

afterEach(() => {
  for (const home of homes.splice(0))
    rmSync(home, { recursive: true, force: true })
})

describe('新线 lineage（version 1 起新线，v2 修正面 schema）', () => {
  it('v1 + v2 = 迁移恰 2 条，schema 版本上限 = 2', () => {
    expect(PROJECT_MIGRATIONS).toEqual(makeProjectMigrations('project'))
    expect(PROJECT_MIGRATIONS).toHaveLength(2)
    expect(PROJECT_MIGRATIONS[0]!.version).toBe(1)
    expect(PROJECT_MIGRATIONS[1]!.version).toBe(2)
    expect(PROJECT_DB_SCHEMA_VERSION).toBe(2)
  })

  it('全新库：schema_meta 落 version 1、2 两行（新线，不继承中央版本线数值）', () => {
    const domain = fileDb()
    try {
      const rows = domain.db
        .prepare(`SELECT version FROM schema_meta ORDER BY version`)
        .all() as Array<{
        version: number
      }>
      expect(rows.map((r) => r.version)).toEqual([1, 2])
    } finally {
      domain.db.close()
    }
  })

  it('打开幂等：重开不重迁移、版本仍为 2、数据保留', () => {
    const home = mkdtempSync(join(tmpdir(), 'project-db-mig-idem-'))
    homes.push(home)
    const first = openDomainDb(home, { prefix: 'project' })
    first.db
      .prepare(
        `INSERT INTO project_projects (id, project_key, title, forge_dir, created_at, updated_at)
         VALUES ('p1', 'k1', 't', 'd', '2026-01-01', '2026-01-01')`,
      )
      .run()
    first.db.close()
    const second = openDomainDb(home, { prefix: 'project' })
    try {
      const rows = second.db
        .prepare(`SELECT version FROM schema_meta ORDER BY version`)
        .all() as Array<{
        version: number
      }>
      expect(rows.map((r) => r.version)).toEqual([1, 2])
      expect(
        second.db.prepare(`SELECT id FROM project_projects`).all(),
      ).toEqual([{ id: 'p1' }])
    } finally {
      second.db.close()
    }
  })
})

describe('v1 → v2 表重建（保数据）', () => {
  const NOW = '2026-01-01T00:00:00.000Z'

  /** v1-only 建库（发布后冻结的 v1 语句集）+ 种 3 条 open/fixed/unresolved 混合 bug 行，关库。 */
  function buildV1Fixture(file: string): void {
    const v1 = makeProjectMigrations('project')[0]!
    const seed = openDatabase(file, {
      migrations: [v1],
      schemaVersion: 1,
      domain: 'project',
    })
    try {
      seed
        .prepare(
          `INSERT INTO project_bugs (id, project_key, summary, bug_desc, trigger_desc, expected, actual,
            suspected, error_type, bug_status, fix_approach, reporter, created_at, updated_at)
         VALUES ('b1', 'k1', 'open 摘要', 'desc', 'trg', 'exp', 'act', 'sus-1', 'et-1', 'open', 'fa-1', 'tester', ?, ?)`,
        )
        .run(NOW, NOW)
      seed
        .prepare(
          `INSERT INTO project_bugs (id, project_key, summary, bug_desc, trigger_desc, expected, actual,
            bug_status, commit_hash, worktree, branch, fix_approach, fixer, reporter, created_at, updated_at)
         VALUES ('b2', 'k1', 'fixed 摘要', 'desc', 'trg', 'exp', 'act', 'fixed', 'hash-1', 'wt', 'br', 'fa-2', 'fixer-1', 'tester', ?, ?)`,
        )
        .run(NOW, NOW)
      seed
        .prepare(
          `INSERT INTO project_bugs (id, project_key, summary, bug_desc, trigger_desc, expected, actual,
            bug_status, unresolved_reason, reporter, created_at, updated_at)
         VALUES ('b3', 'k1', 'unresolved 摘要', 'desc', 'trg', 'exp', 'act', 'unresolved', 'no-repro', 'tester', ?, ?)`,
        )
        .run(NOW, NOW)
    } finally {
      seed.close()
    }
  }

  function v2Open(file: string) {
    return openDatabase(file, {
      migrations: makeProjectMigrations('project'),
      schemaVersion: PROJECT_DB_SCHEMA_VERSION,
      domain: 'project',
    })
  }

  function v1Open(file: string) {
    return openDatabase(file, {
      migrations: [makeProjectMigrations('project')[0]!],
      schemaVersion: 1,
      domain: 'project',
    })
  }

  it('v1 库重开跑 v2：行数不变、既有列值逐列相等、idx_bugs_status 在场、版本为 2', () => {
    const home = mkdtempSync(join(tmpdir(), 'project-db-mig-v2-'))
    homes.push(home)
    const file = join(home, 'project.db')
    buildV1Fixture(file)
    const before = v1Open(file)
    const v1Cols = (
      before.pragma(`table_info('project_bugs')`) as Array<{ name: string }>
    ).map((c) => c.name)
    const v1Rows = before
      .prepare(`SELECT * FROM project_bugs ORDER BY id`)
      .all()
    before.close()

    const db = v2Open(file)
    try {
      expect(
        db.prepare(`SELECT COUNT(*) AS n FROM project_bugs`).get(),
      ).toEqual({ n: 3 })
      // 既有列逐列相等（v1 列清单在 v2 行上投影比较——新三列不参与，v1 行在其上为 NULL）
      expect(
        v1Cols.every((c) =>
          (
            db.pragma(`table_info('project_bugs')`) as Array<{ name: string }>
          ).some((x) => x.name === c),
        ),
      ).toBe(true)
      const selectV1Cols = v1Cols.join(', ')
      expect(
        db
          .prepare(`SELECT ${selectV1Cols} FROM project_bugs ORDER BY id`)
          .all(),
      ).toEqual(v1Rows)
      // 索引在场
      const idx = db
        .prepare(
          `SELECT name FROM sqlite_master WHERE type='index' AND name = 'idx_project_bugs_status'`,
        )
        .get()
      expect(idx).toEqual({ name: 'idx_project_bugs_status' })
      // schema_meta 本域版本线为 2
      const rows = db
        .prepare(
          `SELECT version FROM schema_meta WHERE domain = 'project' ORDER BY version`,
        )
        .all() as Array<{ version: number }>
      expect(rows.map((r) => r.version)).toEqual([1, 2])
      // bug_revisions 表在场且为空
      expect(
        db.prepare(`SELECT COUNT(*) AS n FROM project_bug_revisions`).get(),
      ).toEqual({ n: 0 })
      // 新 CHECK 扩 closed：closed 可写，越界 close_kind 拒写
      db.prepare(
        `INSERT INTO project_bugs (id, project_key, summary, bug_desc, trigger_desc, expected, actual,
            bug_status, close_kind, close_reason, reporter, created_at, updated_at)
         VALUES ('b4', 'k1', 's', 'd', 't', 'e', 'a', 'closed', 'not-a-bug', '非代码', 'tester', ?, ?)`,
      ).run(NOW, NOW)
      expect(() =>
        db
          .prepare(
            `INSERT INTO project_bugs (id, project_key, summary, bug_desc, trigger_desc, expected, actual,
              bug_status, close_kind, close_reason, reporter, created_at, updated_at)
           VALUES ('b5', 'k1', 's', 'd', 't', 'e', 'a', 'closed', 'bogus-kind', 'x', 'tester', ?, ?)`,
          )
          .run(NOW, NOW),
      ).toThrowError(/CHECK/)
    } finally {
      db.close()
    }
  })

  it('再次重开不重复迁移：版本仍为 2、行数与列值不变', () => {
    const home = mkdtempSync(join(tmpdir(), 'project-db-mig-v2-idem-'))
    homes.push(home)
    const file = join(home, 'project.db')
    buildV1Fixture(file)
    const first = v2Open(file)
    const rows1 = first.prepare(`SELECT * FROM project_bugs ORDER BY id`).all()
    first.close()
    const second = v2Open(file)
    try {
      const rows = second
        .prepare(
          `SELECT version FROM schema_meta WHERE domain = 'project' ORDER BY version`,
        )
        .all() as Array<{ version: number }>
      expect(rows.map((r) => r.version)).toEqual([1, 2])
      expect(
        second.prepare(`SELECT * FROM project_bugs ORDER BY id`).all(),
      ).toEqual(rows1)
      expect(
        second.prepare(`SELECT COUNT(*) AS n FROM project_bug_revisions`).get(),
      ).toEqual({ n: 0 })
    } finally {
      second.close()
    }
  })
})

describe('DDL 约束负样例（数据库级不变量）', () => {
  it('部分唯一索引：同 project 第二条 main 行拒写（双主树分叉挡死）', () => {
    const domain = fileDb()
    try {
      domain.db
        .prepare(
          `INSERT INTO project_projects (id, project_key, title, forge_dir, created_at, updated_at)
           VALUES ('p1', 'k1', 't', 'd', '2026-01-01', '2026-01-01')`,
        )
        .run()
      const insertMain = domain.db.prepare(
        `INSERT INTO project_workspaces (project_id, workspace_id, ws_path, member_role, bound_at, created_at)
         VALUES ('p1', ?, ?, 'main', '2026-01-01', '2026-01-01')`,
      )
      insertMain.run('ws-1', 'Z:\\a')
      expect(() => insertMain.run('ws-2', 'Z:\\b')).toThrowError(/UNIQUE/)
      // worktree 行不受该索引约束
      domain.db
        .prepare(
          `INSERT INTO project_workspaces (project_id, workspace_id, ws_path, member_role, bound_at, created_at)
           VALUES ('p1', 'ws-3', 'Z:\\c', 'worktree', '2026-01-01', '2026-01-01')`,
        )
        .run()
    } finally {
      domain.db.close()
    }
  })

  it('UNIQUE(ws_path)：同一工作区重挂异 project 拒写（防重挂）', () => {
    const domain = fileDb()
    try {
      const insertProject = domain.db.prepare(
        `INSERT INTO project_projects (id, project_key, title, forge_dir, created_at, updated_at)
         VALUES (?, ?, 't', 'd', '2026-01-01', '2026-01-01')`,
      )
      insertProject.run('p1', 'k1')
      insertProject.run('p2', 'k2')
      const insertWs = domain.db.prepare(
        `INSERT INTO project_workspaces (project_id, workspace_id, ws_path, member_role, bound_at, created_at)
         VALUES (?, 'ws-1', 'Z:\\shared', 'worktree', '2026-01-01', '2026-01-01')`,
      )
      insertWs.run('p1')
      expect(() => insertWs.run('p2')).toThrowError(/UNIQUE/)
    } finally {
      domain.db.close()
    }
  })

  it('CHECK 负样例：member_role 越界 / forge_dir_external 越界拒写', () => {
    const domain = fileDb()
    try {
      domain.db
        .prepare(
          `INSERT INTO project_projects (id, project_key, title, forge_dir, created_at, updated_at)
           VALUES ('p1', 'k1', 't', 'd', '2026-01-01', '2026-01-01')`,
        )
        .run()
      expect(() =>
        domain.db
          .prepare(
            `INSERT INTO project_workspaces (project_id, workspace_id, ws_path, member_role, bound_at, created_at)
             VALUES ('p1', 'ws-1', 'Z:\\x', 'root', '2026-01-01', '2026-01-01')`,
          )
          .run(),
      ).toThrowError(/CHECK/)
      expect(() =>
        domain.db
          .prepare(
            `INSERT INTO project_projects (id, project_key, title, forge_dir, forge_dir_external, created_at, updated_at)
             VALUES ('p2', 'k2', 't', 'd', 2, '2026-01-01', '2026-01-01')`,
          )
          .run(),
      ).toThrowError(/CHECK/)
    } finally {
      domain.db.close()
    }
  })

  it('project_key 列级 UNIQUE：撞归属键拒写（隐式唯一索引，无另建单列索引）', () => {
    const domain = fileDb()
    try {
      const insert = domain.db.prepare(
        `INSERT INTO project_projects (id, project_key, title, forge_dir, created_at, updated_at)
         VALUES (?, ?, 't', 'd', '2026-01-01', '2026-01-01')`,
      )
      insert.run('p1', 'dup-key')
      expect(() => insert.run('p2', 'dup-key')).toThrowError(/UNIQUE/)
    } finally {
      domain.db.close()
    }
  })

  it('域内 FK CASCADE：删 project 行 → workspaces 行随删（I4 生效证据）', () => {
    const domain = fileDb()
    try {
      domain.db
        .prepare(
          `INSERT INTO project_projects (id, project_key, title, forge_dir, created_at, updated_at)
           VALUES ('p1', 'k1', 't', 'd', '2026-01-01', '2026-01-01')`,
        )
        .run()
      domain.db
        .prepare(
          `INSERT INTO project_workspaces (project_id, workspace_id, ws_path, member_role, bound_at, created_at)
           VALUES ('p1', 'ws-1', 'Z:\\a', 'main', '2026-01-01', '2026-01-01')`,
        )
        .run()
      domain.db.prepare(`DELETE FROM project_projects WHERE id = 'p1'`).run()
      expect(
        domain.db.prepare(`SELECT COUNT(*) AS n FROM project_workspaces`).get(),
      ).toEqual({ n: 0 })
    } finally {
      domain.db.close()
    }
  })
})
