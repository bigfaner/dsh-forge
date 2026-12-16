// docs-repo——spec_docs 1:1 登记行 DAO（spec_id 自然键 PK，零代理 id）。
// 悬空态不在本表表达（读时 fs 现算）；rel_path 跨 spec 重复守卫
// 查询面 relPathTaken（服务层单点消费——本表无 project_key，经 specs JOIN 圈定归属）。
import type Database from '@dsh-forge/lib-db'
import type { SpecDbTables } from '../migrations/version-1.js'
import type { DocRow } from '../row-types.js'

interface DocRowDb {
  spec_id: string
  rel_path: string
  created_at: string
  updated_at: string
}

interface DocWithSpecDb extends DocRowDb {
  spec_slug: string
}

/** docs 仓储能力面（依赖倒置边界——服务层 SpecVerbDeps.repos.docs 依赖此接口，
 *  测试组合根注入桩对象，真实现照常装配；结构化收窄零运行期分支）。 */
export interface DocsRepoFace {
  upsert(row: DocRow): void
  getBySpec(specId: string): DocRow | undefined
  relPathTaken(
    relPath: string,
    projectKey: string,
    excludeSpecId?: string,
  ): boolean
  /** 删登记行并返回该行（供事务提交后盘上文件移除取登记路径）；无行 = undefined。 */
  deleteBySpec(specId: string): DocRow | undefined
}

export class DocsRepo implements DocsRepoFace {
  constructor(
    private readonly db: Database.Database,
    private readonly t: SpecDbTables,
  ) {}

  upsert(row: DocRow): void {
    this.db
      .prepare(
        `INSERT INTO ${this.t.docs} (spec_id, rel_path, created_at, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(spec_id) DO UPDATE SET rel_path = excluded.rel_path, updated_at = excluded.updated_at`,
      )
      .run(row.specId, row.relPath, row.createdAt, row.updatedAt)
  }

  getBySpec(specId: string): DocRow | undefined {
    const row = this.db
      .prepare<
        [string],
        DocRowDb
      >(`SELECT * FROM ${this.t.docs} WHERE spec_id = ?`)
      .get(specId)
    return row === undefined
      ? undefined
      : {
          specId: row.spec_id,
          relPath: row.rel_path,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        }
  }

  /** 删前读行再删行——单点承担「返回登记路径」语义（spec 删除事务体首步，架构 §6.2）。 */
  deleteBySpec(specId: string): DocRow | undefined {
    const row = this.getBySpec(specId)
    if (row === undefined) return undefined
    this.db.prepare(`DELETE FROM ${this.t.docs} WHERE spec_id = ?`).run(specId)
    return row
  }

  /** 项目域全量登记清单（spec_docs 无 project_key——经 specs JOIN 圈定归属，created_at 序）。 */
  listByProject(
    projectKey: string,
  ): (DocRow & { readonly specSlug: string })[] {
    const rows = this.db
      .prepare<[string], DocWithSpecDb>(
        `SELECT d.*, s.slug AS spec_slug FROM ${this.t.docs} d
         JOIN ${this.t.specs} s ON s.id = d.spec_id
         WHERE s.project_key = ? ORDER BY d.created_at, d.spec_id`,
      )
      .all(projectKey)
    return rows.map((row) => ({
      specId: row.spec_id,
      relPath: row.rel_path,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      specSlug: row.spec_slug,
    }))
  }

  /** 跨 spec rel_path 重复守卫查询面（同一 project 归属域内判定）。 */
  relPathTaken(
    relPath: string,
    projectKey: string,
    excludeSpecId?: string,
  ): boolean {
    const sql = excludeSpecId
      ? `SELECT 1 AS taken FROM ${this.t.docs} d
         JOIN ${this.t.specs} s ON s.id = d.spec_id
         WHERE d.rel_path = ? AND s.project_key = ? AND d.spec_id != ? LIMIT 1`
      : `SELECT 1 AS taken FROM ${this.t.docs} d
         JOIN ${this.t.specs} s ON s.id = d.spec_id
         WHERE d.rel_path = ? AND s.project_key = ? LIMIT 1`
    return (
      (excludeSpecId
        ? this.db.prepare(sql).get(relPath, projectKey, excludeSpecId)
        : this.db.prepare(sql).get(relPath, projectKey)) !== undefined
    )
  }
}
