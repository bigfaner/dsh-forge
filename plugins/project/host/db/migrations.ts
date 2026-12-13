// project.db migrations（新线 v1，plugin-project 1.9；v2 起修正面 schema）——两表制（projects 实体表 +
// project↔workspaces 关系表，提案「project.db 表结构」DDL 单源）+ project_bugs（裁决 2：
// 新线 version 1 一步建名，21+ 列终态承袭、source_task_id/recurrence_of 剥 FK 降弱引用、
// 行级归属键 project_key NOT NULL）。settings 表不建（裁决 7）。
// v2（bug-ledger-post-registration-revision）：bug_revisions 留痕表 + project_bugs 表重建
// （close_kind / close_reason / duplicate_of 三列 + bug_status CHECK 扩 closed）+
// idx_bugs_status 重建——SQLite 不支持 ALTER CHECK，走「建新表—拷—改名」
// （先例 packages/core/src/forge/workspace/migrations.lineage.test.ts）。
// Hard Rule——本序列经 openDatabase 参数化传入（lib/db open.ts options），禁硬编码 import 中央序列；
// PRAGMA（WAL / foreign_keys）在 openDatabase 打开时设置，不入迁移语句。
// DDL 快照锚锁「前缀参数 + 表名模板」：表名一律 `${prefix}_*` 模板产出（migrations.snapshot.test.ts）。
import type { Migration } from '@dsh-forge/lib-db'
import {
  makeProjectMigrationsV1,
  makeProjectMigrationsV2,
} from './migrations-ddl.js'

/** project.db schema 版本上限（独立版本线；version 1 起新线）。 */
export const PROJECT_DB_SCHEMA_VERSION = 2

/**
 * 分域版本线锚（R3-dba「锚域不锚表集合」）：openDatabase domain 选项值——共库形态下
 * 版本门只判读 project 域版本线，spec/knowledge/task-loop 等异域版本行不触发拒开
 * （bug ad14e904 共库接管前置）；单装缺省形态同锚（自持库单域独占，语义不变）。
 */
export const PROJECT_DB_SCHEMA_DOMAIN = 'project'

/** 表名模板（唯一模板面——connection/migrations/repositories 共此单源）。 */
export interface ProjectDbTables {
  projects: string
  workspaces: string
  bugs: string
  bugRevisions: string
}

export function projectTableNames(prefix: string): ProjectDbTables {
  return {
    projects: `${prefix}_projects`,
    workspaces: `${prefix}_workspaces`,
    bugs: `${prefix}_bugs`,
    bugRevisions: `${prefix}_bug_revisions`,
  }
}

/**
 * v1 DDL（前缀参数化模板）。默认前缀恒 'project'（单装同前缀——DDL/快照测试单套消灭两形态分叉）。
 * 索引面：部分唯一索引（每 project 至多一条 main 行）/ 联合覆盖索引（workspace_id 反查 project_id
 * covering）/ bugs 状态索引；project_key 列级 UNIQUE 自带隐式唯一索引，不另建单列索引。
 */
export function makeProjectMigrations(prefix: string): Migration[] {
  const t = projectTableNames(prefix)
  return [
    makeProjectMigrationsV1(prefix, t),
    makeProjectMigrationsV2(prefix, t),
  ]
}

/** 默认迁移序列（恒前缀 'project'）。 */
export const PROJECT_MIGRATIONS: readonly Migration[] =
  makeProjectMigrations('project')
