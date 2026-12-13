// project.db 装配期打开单点（从 index.ts 装配根拆出）：显式 config > 缺省值两级解析——
// home 缺省 = env DSH_HOME；库落点 = config.dbFile 显式覆盖（bug ad14e904）> 缺省派生。
// 链后规范化（forge-home-path-canonicalization）——库落点派生在真实路径上。
import { canonicalizePath } from '@dsh-forge/lib-path'
import { openProjectsDomainDb } from './projects-port.js'
import type { SeamDiag } from './seams.js'
import type { ProjectHostConfig } from '../index.js'

/** project 域库装配产物类型（openProjectsDomainDb 返回——repos 仓库集） */
export type ProjectsDomainDb = ReturnType<typeof openProjectsDomainDb>

/**
 * 打开 project.db（装配期一次；I4 拒开/文件异常 = fail-soft 退兜底——设计 §6 劣形②同径），
 * 返回 undefined = db 缺席（projects/bugs 退兜底）。
 */
export function openDomainDbOrFallback(
  config: ProjectHostConfig,
  diag: SeamDiag,
): ProjectsDomainDb | undefined {
  const rawHome = config.home ?? process.env.DSH_HOME
  const home = rawHome === undefined ? undefined : canonicalizePath(rawHome)
  let domainDb: ProjectsDomainDb | undefined
  if (home !== undefined) {
    try {
      domainDb = openProjectsDomainDb(home, config.dbFile, (line) => diag(line))
      diag(
        `[project-seams] project.db 已打开：${home === config.home ? 'config.home' : '缺省 DSH_HOME'} → ${config.dbFile ?? home}`,
      )
    } catch (cause) {
      diag(
        `[project-seams] project.db 打开失败——projects/bugs 退兜底：${String(cause)}`,
        'error',
      )
    }
  }
  return domainDb
}
