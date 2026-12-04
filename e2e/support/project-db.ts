// e2e 台账自持库访问面（fix-4，bug 158620ef——夹具种行通道改现役库）：
// 现役 bug 台账 = project 域库（{DSH_HOME}/forge/db/project/project.db；e2e 净化态
// DSH_HOME = {userData}/dsh-home）。forge.db 直插通道（support/replay/db-insert.ts）随
// 任务库退役不再承载 bugs 域。
// 打开路径单源 = 插件 host/db/connection.openDomainDb（参数化迁移 + 分域版本线锚，
// 与 app 内打开同链；WAL/busy_timeout 由 openDatabase 逐连接设置——app 在场并发活写兼容，
// openKnowledgeDb 同形先例）。种行 = 受控初态直写（db-insert 形制——e2e 不带私有 schema
// SQL 拷贝，列面以 repo 域门同表为锚；归属键 project_key 从在册项目行现读，不本地重派生）。
import { join } from 'node:path'
import { openDomainDb, type DomainDb } from '../../plugins/project/host/db/connection.js'

/** 打开（缺席则建库+迁移）project 域库——与 app 内装配同链（缺省落点 = 缺省 DSH_HOME 派生）。 */
export function openProjectDb(userData: string): DomainDb {
  return openDomainDb(join(userData, 'dsh-home'), { prefix: 'project' })
}

/**
 * 种台账 bug 行（受控初值——开放态；归属键 = 在册项目行 project_key 现读单源，隔离
 * userData 夹具恒单项目，零行/多行 fail-loud）。返回行 id。
 */
export function seedBugRow(
  db: DomainDb,
  o: {
    readonly id: string
    readonly summary: string
    readonly bugDesc: string
    readonly triggerDesc: string
    readonly expected: string
    readonly actual: string
    readonly reporter?: string
  },
): string {
  const key = db.db
    .prepare<unknown[], { project_key: string }>(`SELECT project_key AS project_key FROM ${db.tables.projects}`)
    .all()
  if (key.length !== 1) {
    throw new Error(`seedBugRow：project.db 在册项目行数=${String(key.length)}（夹具须恰好注册一个项目后再种行）`)
  }
  const now = new Date().toISOString()
  db.db
    .prepare(
      `INSERT INTO ${db.tables.bugs} (id, project_key, summary, bug_desc, trigger_desc, expected, actual,
                                      bug_status, reporter, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`,
    )
    .run(o.id, key[0]!.project_key, o.summary, o.bugDesc, o.triggerDesc, o.expected, o.actual, o.reporter ?? 'e2e-walkthrough', now, now)
  return o.id
}
