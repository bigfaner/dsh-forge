// workspace-follow handler 单测（sidebar-official Goal 4 host 半场）——:memory: 域：
// 删行调用 + emitDiag 留痕整行 / 行已不存在视为已收敛（B13）/ 善后抛错 fail-soft（B12）/
// 失败后下次启动对账驱动同一删行单点收敛同一终态。
import { describe, expect, it, vi } from 'vitest'
import { PROJECT_DB_PREFIX, openDomainDb, type DomainDb } from '../db/connection.js'
import type { ProjectRow, WorkspaceRow } from '../db/row-types.js'
import { handleWorkspaceChanged, type DomainChangedEvent, type WorkspaceFollowDeps } from './workspace-follow.js'

let seq = 0
function projectRow(patch: Partial<ProjectRow> = {}): ProjectRow {
  seq += 1
  return {
    id: `p-${seq}`,
    projectKey: `key-${seq}`,
    title: `proj-${seq}`,
    forgeDir: 'Z:\\forge\\projects\\x',
    forgeDirExternal: false,
    worktreeDir: '',
    sortOrder: null,
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...patch,
  }
}

function workspaceRow(projectId: string, workspaceId: string, patch: Partial<WorkspaceRow> = {}): WorkspaceRow {
  seq += 1
  return {
    id: null,
    projectId,
    workspaceId,
    wsPath: `Z:\\ws\\${seq}`,
    memberRole: 'main',
    boundAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...patch,
  }
}

function mem(): DomainDb {
  return openDomainDb('.', { prefix: PROJECT_DB_PREFIX, file: ':memory:' })
}

function deletedEvent(workspaceId: string): DomainChangedEvent {
  // 官方载荷形状（dsh-storage-domain events.d.ts DomainChangedDeleted——deleted 无 value）
  return { domain: 'workspace', table: 'workspaces', key: workspaceId, operation: 'deleted' }
}

function depsOf(db: DomainDb, diag?: WorkspaceFollowDeps['onDiag']): WorkspaceFollowDeps {
  return { projects: db.repos.projects, workspaces: db.repos.workspaces, onDiag: diag }
}

describe('handleWorkspaceChanged（deleted 处置单态）', () => {
  it('官方删除 → 删对应 projects 行 + 关系行，删前 emitDiag 留痕整行', async () => {
    const db = mem()
    const project = projectRow()
    db.repos.workspaces.insertProjectWithMain(project, workspaceRow(project.id, 'ws-official'))
    const diag = vi.fn()
    await handleWorkspaceChanged(depsOf(db, diag), deletedEvent('ws-official'))
    expect(db.repos.projects.get(project.id)).toBeUndefined()
    expect(db.repos.workspaces.listByProject(project.id)).toEqual([])
    // 删前留痕整行（lib-diag payload——info 级 + 行字段在 message 内可考）
    expect(diag).toHaveBeenCalledTimes(1)
    const payload = diag.mock.calls[0]![0]!
    expect(payload.level).toBe('info')
    expect(payload.event).toBe('workspace-follow-delete')
    expect(payload.message).toContain(`"id":"${project.id}"`)
    expect(payload.message).toContain('"title"')
    expect(payload.message).toContain('"projectKey"')
  })

  it('行已不存在（B13 交错收敛）——零动作零抛错', async () => {
    const db = mem()
    const diag = vi.fn()
    await expect(handleWorkspaceChanged(depsOf(db, diag), deletedEvent('ws-never-registered'))).resolves.toBeUndefined()
    expect(diag).not.toHaveBeenCalled()
  })

  it('善后动作抛错 fail-soft（B12）——error 级 emitDiag 留痕，不抛断官方操作', async () => {
    const db = mem()
    const project = projectRow()
    db.repos.workspaces.insertProjectWithMain(project, workspaceRow(project.id, 'ws-fail'))
    const diag = vi.fn()
    const deps = depsOf(db, diag)
    // 善后删除动作注入一次失败（测试替身只落测试树）
    const realDelete = deps.projects.delete.bind(deps.projects)
    deps.projects.delete = (): void => {
      deps.projects.delete = realDelete
      throw new Error('delete boom')
    }
    await expect(handleWorkspaceChanged(deps, deletedEvent('ws-fail'))).resolves.toBeUndefined()
    // 删前 info 留痕 + 失败 error 留痕（诊断不静默——AGENTS §7 fail-soft 不等于静默）
    expect(diag).toHaveBeenCalledTimes(2)
    expect(diag.mock.calls[0]![0]!.level).toBe('info')
    expect(diag.mock.calls[1]![0]!.level).toBe('error')
    expect(diag.mock.calls[1]![0]!.event).toBe('workspace-follow-delete-failed')
  })

  it('失败后下次启动对账驱动同一删行单点收敛同一终态', async () => {
    const db = mem()
    const project = projectRow()
    db.repos.workspaces.insertProjectWithMain(project, workspaceRow(project.id, 'ws-converge'))
    const diag = vi.fn()
    const deps = depsOf(db, diag)
    const realDelete = deps.projects.delete.bind(deps.projects)
    // 第一次善后失败（B12 fail-soft——行仍在库）
    deps.projects.delete = (): void => {
      throw new Error('transient boom')
    }
    await handleWorkspaceChanged(deps, deletedEvent('ws-converge'))
    expect(db.repos.projects.get(project.id)).toBeDefined()
    // 第二次（下次启动对账径驱动同一删行单点）→ 收敛同一终态：行删净
    deps.projects.delete = realDelete
    await handleWorkspaceChanged(deps, deletedEvent('ws-converge'))
    expect(db.repos.projects.get(project.id)).toBeUndefined()
    expect(db.repos.workspaces.listByProject(project.id)).toEqual([])
  })
})

describe('过滤谓词（官方 feed.js:83 同款口径）', () => {
  it('table===\'\' 全局写（官方删除附带 2 条）被过滤', () => {
    // 由契约测试逐形状锚定；此处锁 handler 行为——table='' 不触发删行
    const db = mem()
    const handle = depsOf(db)
    const project = projectRow()
    handle.workspaces.insertProjectWithMain(project, workspaceRow(project.id, 'ws-y'))
    void handleWorkspaceChanged(handle, { domain: 'workspace', table: '', key: '', operation: 'put' })
    void handleWorkspaceChanged(handle, { domain: 'workspace', table: '', key: '', operation: 'deleted' })
    expect(db.repos.projects.list({ includeArchived: true })).toHaveLength(1)
  })
})
