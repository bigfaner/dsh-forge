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

// ── Goal 4 级联真删（bug 702f9f11）：worktree 成员分支测试夹具 ──

/** 种子：主项目（main 关系行）+ 一条 worktree 成员关系行（member_role ≠ main 在场行） */
function seedWorktreeMember(
  db: DomainDb,
  o: { workspaceId: string; wsPath: string },
): { project: ProjectRow; mainWsPath: string } {
  const project = projectRow()
  const mainRow = workspaceRow(project.id, `ws-main-${o.workspaceId}`, { wsPath: 'Z:\\ws\\main-repo' })
  db.repos.workspaces.insertProjectWithMain(project, mainRow)
  db.repos.workspaces.insert(
    workspaceRow(project.id, o.workspaceId, { memberRole: 'worktree', wsPath: o.wsPath }),
  )
  return { project, mainWsPath: mainRow.wsPath }
}

/** 级联执行面替身（调用账 + 可注入补丁——测试替身只落测试树） */
function cascadeStub(patch: Partial<Record<string, unknown>> = {}): {
  face: NonNullable<ReturnType<NonNullable<WorkspaceFollowDeps['worktreeCascade']>>>
  removeCalls: { cwd: string; path: string }[]
} {
  const removeCalls: { cwd: string; path: string }[] = []
  const face = {
    removeWorktree: vi.fn(async (input: { cwd: string; path: string }) => {
      removeCalls.push(input)
    }),
    pathPresent: (): boolean => true,
    hasLiveSessions: (): boolean => false,
    notify: vi.fn(),
    onRemoved: vi.fn(),
    ...patch,
  } as NonNullable<ReturnType<NonNullable<WorkspaceFollowDeps['worktreeCascade']>>>
  return { face, removeCalls }
}

function depsWithCascade(
  db: DomainDb,
  face: ReturnType<typeof cascadeStub>['face'],
  diag?: WorkspaceFollowDeps['onDiag'],
): WorkspaceFollowDeps {
  return { ...depsOf(db, diag), worktreeCascade: () => face }
}

describe('worktree 成员级联删除（Goal 4 级联真删——bug 702f9f11）', () => {
  it('成功径：git worktree remove（非 force，cwd=主检出）→ 成员行删净（移出管理）+ 缓存失效锚 + info 留痕；主行零触碰', async () => {
    const db = mem()
    const { project, mainWsPath } = seedWorktreeMember(db, { workspaceId: 'ws-wt', wsPath: 'Z:\\ws\\main-repo\\.forge\\worktrees\\plugins' })
    const diag = vi.fn()
    const { face, removeCalls } = cascadeStub()
    await handleWorkspaceChanged(depsWithCascade(db, face, diag), deletedEvent('ws-wt'))
    // git 执行面：一次、显式 cwd = 主检出、非 force（结构化 argv 归 worktree-ops）
    expect(removeCalls).toEqual([{ cwd: mainWsPath, path: 'Z:\\ws\\main-repo\\.forge\\worktrees\\plugins' }])
    // 成员行删净（= diskCleanup completed + 移出管理），主行保留
    expect(db.repos.workspaces.getMemberByWorkspaceId('ws-wt')).toBeUndefined()
    expect(db.repos.workspaces.getMain(project.id)).toBeDefined()
    expect(db.repos.projects.get(project.id)).toBeDefined()
    // 清单/解析缓存失效锚（worktrees 域同链唯一失效出口）
    expect(face.onRemoved).toHaveBeenCalledWith(mainWsPath)
    // info 留痕
    expect(diag.mock.calls.some((c) => (c[0] as { event: string }).event === 'workspace-follow-worktree-removed')).toBe(true)
  })

  it('目录 ENOENT：视为已清理仅标记（删成员行），不执行 Git', async () => {
    const db = mem()
    seedWorktreeMember(db, { workspaceId: 'ws-wt-gone', wsPath: 'Z:\\ws\\gone' })
    const { face, removeCalls } = cascadeStub({ pathPresent: (): boolean => false })
    await handleWorkspaceChanged(depsWithCascade(db, face), deletedEvent('ws-wt-gone'))
    expect(removeCalls).toEqual([])
    expect(db.repos.workspaces.getMemberByWorkspaceId('ws-wt-gone')).toBeUndefined()
    expect(face.onRemoved).toHaveBeenCalledOnce()
  })

  it('守卫① remove 失败：不 force、目录保留（成员行保留 = 目录残留标记）、error 留痕 + notify 提示', async () => {
    const db = mem()
    seedWorktreeMember(db, { workspaceId: 'ws-wt-dirty', wsPath: 'Z:\\ws\\dirty' })
    const diag = vi.fn()
    const { face } = cascadeStub({ removeWorktree: vi.fn(async () => { throw new Error('dirty worktree') }) })
    await expect(handleWorkspaceChanged(depsWithCascade(db, face, diag), deletedEvent('ws-wt-dirty'))).resolves.toBeUndefined()
    // 成员行保留（目录残留），重入可再收敛
    expect(db.repos.workspaces.getMemberByWorkspaceId('ws-wt-dirty')).toBeDefined()
    expect(face.onRemoved).not.toHaveBeenCalled()
    expect(diag.mock.calls.some((c) => (c[0] as { event: string; level: string }).event === 'workspace-follow-worktree-remove-failed' && c[0].level === 'error')).toBe(true)
    expect((face.notify as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toMatchObject({ kind: 'worktree-directory-residual', wsPath: 'Z:\\ws\\dirty' })
  })

  it('守卫② 运行中会话：跳过删除、目录保留（成员行保留）、notify 提示；不触 Git', async () => {
    const db = mem()
    seedWorktreeMember(db, { workspaceId: 'ws-wt-live', wsPath: 'Z:\\ws\\live' })
    const { face, removeCalls } = cascadeStub({ hasLiveSessions: (): boolean => true })
    await handleWorkspaceChanged(depsWithCascade(db, face), deletedEvent('ws-wt-live'))
    expect(removeCalls).toEqual([])
    expect(db.repos.workspaces.getMemberByWorkspaceId('ws-wt-live')).toBeDefined()
    expect(face.onRemoved).not.toHaveBeenCalled()
    expect((face.notify as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toMatchObject({ kind: 'worktree-live-session-skip', wsPath: 'Z:\\ws\\live' })
  })

  it('分支保留 + 会话不删：级联动词封闭面只有 worktree remove——零 branch 删除、零会话删除动词', async () => {
    const db = mem()
    seedWorktreeMember(db, { workspaceId: 'ws-wt-keep', wsPath: 'Z:\\ws\\keep' })
    const { face, removeCalls } = cascadeStub()
    await handleWorkspaceChanged(depsWithCascade(db, face), deletedEvent('ws-wt-keep'))
    // 唯一 Git 动词 = worktree remove（一次）；无 branch 删除入参位（结构化 input 只有 cwd/path）
    expect(removeCalls).toHaveLength(1)
    expect(Object.keys(removeCalls[0]!).sort()).toEqual(['cwd', 'path'])
    // 级联执行面封闭动词集：无 branch 删除、无会话删除面
    expect(Object.keys(face).sort()).toEqual(['hasLiveSessions', 'notify', 'onRemoved', 'pathPresent', 'removeWorktree'])
  })

  it('成员行不在（B13）——零动作零抛错（执行面零触达）', async () => {
    const db = mem()
    const { face, removeCalls } = cascadeStub()
    await handleWorkspaceChanged(depsWithCascade(db, face), deletedEvent('ws-never'))
    expect(removeCalls).toEqual([])
    expect(face.onRemoved).not.toHaveBeenCalled()
  })

  it('core 委托态（集成态）：core projects 表无行 → 落自有分表成员行级联（fix-2 委托链同径）', async () => {
    const db = mem()
    seedWorktreeMember(db, { workspaceId: 'ws-wt-core', wsPath: 'Z:\\ws\\core-wt' })
    const { face } = cascadeStub()
    const deps: WorkspaceFollowDeps = {
      ...depsWithCascade(db, face),
      coreProjects: () => ({
        findProjectIdByWorkspace: async () => null,
        deleteProject: async () => true,
        getProject: async () => null,
        updateProject: async () => { throw new Error('unused') },
      }),
    }
    await handleWorkspaceChanged(deps, deletedEvent('ws-wt-core'))
    expect(db.repos.workspaces.getMemberByWorkspaceId('ws-wt-core')).toBeUndefined()
    expect(face.onRemoved).toHaveBeenCalledOnce()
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
