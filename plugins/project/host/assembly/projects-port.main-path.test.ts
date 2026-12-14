// knowledge-worktree-multi-checkout §1.1——projects 端口 mainPathOf 读径单测：
// 真实 sqlite 库文件（tmp 目录落盘，非 :memory:）内含 main 与 worktree 两行关系数据，
// 断言 worktree 路径 → 所属项目 main 行 ws_path；main 行路径与非检出路径 → undefined；
// 入参先 canonicalizePath 再查表（realpath 收敛大小写/短名变体后精确串匹配）。
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { canonicalizePath } from '@dsh-forge/lib-path'
import {
  openDomainDb,
  PROJECT_DB_PREFIX,
  type DomainDb,
} from '../db/connection.js'
import type { ProjectRow, WorkspaceRow } from '../db/row-types.js'
import { createProjectsServicePort } from './projects-port.js'

/** 真实 sqlite 库文件域库（tmp 落盘——非 :memory:，任务口径）。 */
function fileDb(dir: string): DomainDb {
  return openDomainDb('.', {
    prefix: PROJECT_DB_PREFIX,
    file: join(dir, 'project.db'),
  })
}

let seq = 0
function projectRow(wsPath: string): ProjectRow {
  seq += 1
  return {
    id: `p-${seq}`,
    projectKey: `key-${seq}`,
    title: `proj-${seq}`,
    forgeDir: join(wsPath, '.forge'),
    forgeDirExternal: false,
    worktreeDir: '',
    sortOrder: null,
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

function workspaceRow(
  projectId: string,
  wsPath: string,
  memberRole: WorkspaceRow['memberRole'],
): WorkspaceRow {
  seq += 1
  return {
    id: null,
    projectId,
    workspaceId: `ws-${seq}`,
    wsPath,
    memberRole,
    boundAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
  }
}

describe('projects port mainPathOf——关系表读径（knowledge-worktree-multi-checkout §1.1）', () => {
  it('worktree 路径 → 所属项目 main 行 ws_path；main 行与非检出路径 → undefined', () => {
    const home = mkdtempSync(join(tmpdir(), 'main-path-of-'))
    const mainDir = canonicalizePath(mkdtempSync(join(home, 'main-')))
    const wtDir = canonicalizePath(mkdtempSync(join(home, 'wt-')))
    const loneDir = canonicalizePath(mkdtempSync(join(home, 'lone-')))

    const domain = fileDb(home)
    const row = projectRow(mainDir)
    domain.repos.projects.insert(row)
    domain.repos.workspaces.insert(workspaceRow(row.id, mainDir, 'main'))
    domain.repos.workspaces.insert(workspaceRow(row.id, wtDir, 'worktree'))

    const port = createProjectsServicePort({ domainDb: domain })
    expect(port.mainPathOf(wtDir)).toBe(mainDir)
    expect(port.mainPathOf(mainDir)).toBeUndefined()
    expect(port.mainPathOf(loneDir)).toBeUndefined()
  })

  it('入参先 canonicalizePath：大小写/尾部变体收敛后命中同一行', () => {
    const home = mkdtempSync(join(tmpdir(), 'main-path-of-'))
    const mainDir = canonicalizePath(mkdtempSync(join(home, 'main-')))
    const wtDir = canonicalizePath(mkdtempSync(join(home, 'wt-')))

    const domain = fileDb(home)
    const row = projectRow(mainDir)
    domain.repos.projects.insert(row)
    domain.repos.workspaces.insert(workspaceRow(row.id, mainDir, 'main'))
    domain.repos.workspaces.insert(workspaceRow(row.id, wtDir, 'worktree'))

    const port = createProjectsServicePort({ domainDb: domain })
    // Windows 大小写不敏感变体（realpath.native 收敛真实大小写）——盘符位翻转后仍命中
    const head = wtDir.slice(0, 1)
    const variant =
      head === head.toUpperCase()
        ? head.toLowerCase() + wtDir.slice(1)
        : head.toUpperCase() + wtDir.slice(1)
    expect(port.mainPathOf(variant)).toBe(mainDir)
  })

  it('库内只有 main 行——恒 undefined（非检出路径不误报）', () => {
    const home = mkdtempSync(join(tmpdir(), 'main-path-of-'))
    const mainDir = canonicalizePath(mkdtempSync(join(home, 'main-')))
    const domain = fileDb(home)
    const row = projectRow(mainDir)
    domain.repos.projects.insert(row)
    domain.repos.workspaces.insert(workspaceRow(row.id, mainDir, 'main'))

    const port = createProjectsServicePort({ domainDb: domain })
    expect(port.mainPathOf(mainDir)).toBeUndefined()
    expect(
      port.mainPathOf(join(tmpdir(), 'absent-nonexistent-xyz')),
    ).toBeUndefined()
  })
})
