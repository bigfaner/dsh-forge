// workspace-follow handler 单测（sidebar-official Goal 4 host 半场）——:memory: 域：
// 删行调用 + emitDiag 留痕整行 / 行已不存在 warn 留痕（bug 7cffdf64——B13 不再静默）/
// 善后抛错 fail-soft（B12）/ 失败后下次启动对账驱动同一删行单点收敛同一终态。
// 级联识别判据纪律（bug 7cffdf64）：夹具不得手工种 worktree 成员行（生产零写入——M7）；
// 识别判据 = put/registry-list 路径快照（生产可达形态）+ porcelain 反查，测试以
// put 事件与 resolver 桩驱动，project_workspaces 全程零非 main 行。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SQLInputValue } from 'node:sqlite'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { MIGRATIONS, openDatabase, type Database } from '@dsh-forge/lib-db'
import {
  PROJECT_DB_PREFIX,
  openDomainDb,
  type DomainDb,
} from '../db/connection.js'
import type { ProjectRow, WorkspaceRow } from '../db/row-types.js'
import {
  attachWorkspaceFollow,
  createRenameFollowState,
  domainChangedEventSchema,
  handleWorkspaceChanged,
  primeRenameSnapshot,
  type DomainChangedEvent,
  type RenameFollowState,
  type WorktreeCascadeFace,
  type WorkspaceFollowDeps,
} from './workspace-follow.js'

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

function workspaceRow(
  projectId: string,
  workspaceId: string,
  patch: Partial<WorkspaceRow> = {},
): WorkspaceRow {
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
  return {
    domain: 'workspace',
    table: 'workspaces',
    key: workspaceId,
    operation: 'deleted',
  }
}

function depsOf(
  db: DomainDb,
  diag?: WorkspaceFollowDeps['onDiag'],
): WorkspaceFollowDeps {
  return {
    projects: db.repos.projects,
    workspaces: db.repos.workspaces,
    onDiag: diag,
  }
}

/** 非 main 成员行数（生产恒 0——M7；夹具不得越此线，判据可达性自证） */
function memberRowCount(db: DomainDb, projectId: string): number {
  return db.repos.workspaces
    .listByProject(projectId)
    .filter((r) => r.memberRole !== 'main').length
}

describe('handleWorkspaceChanged（deleted 处置单态）', () => {
  it('官方删除 → 删对应 projects 行 + 关系行，删前 emitDiag 留痕整行', async () => {
    const db = mem()
    const project = projectRow()
    db.repos.workspaces.insertProjectWithMain(
      project,
      workspaceRow(project.id, 'ws-official'),
    )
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

  it('行已不存在且识别不到 worktree（B13）——warn 留痕不再静默（bug 7cffdf64）', async () => {
    const db = mem()
    const diag = vi.fn()
    await expect(
      handleWorkspaceChanged(
        depsOf(db, diag),
        deletedEvent('ws-never-registered'),
      ),
    ).resolves.toBeUndefined()
    expect(diag).toHaveBeenCalledTimes(1)
    expect(diag.mock.calls[0]![0]!.level).toBe('warn')
    expect(diag.mock.calls[0]![0]!.event).toBe(
      'workspace-follow-delete-unresolved',
    )
  })

  it('善后动作抛错 fail-soft（B12）——error 级 emitDiag 留痕，不抛断官方操作', async () => {
    const db = mem()
    const project = projectRow()
    db.repos.workspaces.insertProjectWithMain(
      project,
      workspaceRow(project.id, 'ws-fail'),
    )
    const diag = vi.fn()
    const deps = depsOf(db, diag)
    // 善后删除动作注入一次失败（测试替身只落测试树）
    const realDelete = deps.projects.delete.bind(deps.projects)
    deps.projects.delete = (): void => {
      deps.projects.delete = realDelete
      throw new Error('delete boom')
    }
    await expect(
      handleWorkspaceChanged(deps, deletedEvent('ws-fail')),
    ).resolves.toBeUndefined()
    // 删前 info 留痕 + 失败 error 留痕（诊断不静默——AGENTS §7 fail-soft 不等于静默）
    expect(diag).toHaveBeenCalledTimes(2)
    expect(diag.mock.calls[0]![0]!.level).toBe('info')
    expect(diag.mock.calls[1]![0]!.level).toBe('error')
    expect(diag.mock.calls[1]![0]!.event).toBe('workspace-follow-delete-failed')
  })

  it('失败后下次启动对账驱动同一删行单点收敛同一终态', async () => {
    const db = mem()
    const project = projectRow()
    db.repos.workspaces.insertProjectWithMain(
      project,
      workspaceRow(project.id, 'ws-converge'),
    )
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

// ── Goal 4 级联真删（bug 702f9f11 → 7cffdf64 生产真源版）：识别判据 = 路径快照 + porcelain ──

const MAIN_REPO = 'Z:\\ws\\main-repo'
const WT_PATH = 'Z:\\ws\\main-repo\\.forge\\worktrees\\plugins'

/** 生产可达夹具：主项目（main 行，唯一生产写径）——零成员行 */
function seedMainOnly(db: DomainDb, mainWorkspaceId = 'ws-main'): ProjectRow {
  const project = projectRow()
  db.repos.workspaces.insertProjectWithMain(
    project,
    workspaceRow(project.id, mainWorkspaceId, { wsPath: MAIN_REPO }),
  )
  return project
}

/** primed 改名跟随态（生产 = attach 后 primeRenameSnapshot 落定） */
function primedState(): RenameFollowState {
  const state = createRenameFollowState()
  state.primed = true
  return state
}

/** 经 put 事件喂路径快照（生产形态——官方 put 载荷带 WorkspaceRecord.path；sessionIds 可选） */
async function feedPut(
  deps: WorkspaceFollowDeps,
  state: RenameFollowState,
  workspaceId: string,
  wsPath: string,
  sessionIds: readonly string[] = [],
): Promise<void> {
  await handleWorkspaceChanged(
    deps,
    {
      domain: 'workspace',
      table: 'workspaces',
      key: workspaceId,
      operation: 'put',
      value: { title: 'wt', path: wsPath, sessionIds: [...sessionIds] },
    },
    state,
  )
}

/** porcelain 反查面替身（生产 = index.ts resolveMainCheckoutRoot 现查；测试替身只落测试树） */
function resolverStub(
  result:
    | { readonly kind: 'worktree'; readonly projectRoot: string }
    | { readonly kind: 'main'; readonly projectRoot: string }
    | undefined,
): NonNullable<WorkspaceFollowDeps['worktreePathResolver']> {
  return () => ({ resolve: async () => result })
}

/** 级联执行面替身（调用账 + 可注入补丁——测试替身只落测试树） */
function cascadeStub(patch: Partial<WorktreeCascadeFace> = {}): {
  face: WorktreeCascadeFace
  removeCalls: { cwd: string; path: string }[]
} {
  const removeCalls: { cwd: string; path: string }[] = []
  const face = {
    removeWorktree: vi.fn(async (input: { cwd: string; path: string }) => {
      removeCalls.push(input)
    }),
    pathPresent: (): boolean => true,
    notify: vi.fn(),
    onRemoved: vi.fn(),
    ...patch,
  } as WorktreeCascadeFace
  return { face, removeCalls }
}

/** 会话空闲探针替身（生产 = index.ts sessionPersistence.open(id,'read') 现证缝） */
function probeStub(
  impl: (sessionId: string) => Promise<boolean | undefined>,
): NonNullable<WorkspaceFollowDeps['sessionIdleProbe']> {
  return () => ({ hasEvents: impl })
}

describe('worktree 级联删除（识别判据生产真源——bug 7cffdf64）', () => {
  it('成功径：put 路径快照 + porcelain 反查 → git worktree remove（非 force，cwd=主检出）；全程零成员行', async () => {
    const db = mem()
    const project = seedMainOnly(db)
    const state = primedState()
    const diag = vi.fn()
    const { face, removeCalls } = cascadeStub()
    const deps: WorkspaceFollowDeps = {
      ...depsOf(db, diag),
      worktreeCascade: () => face,
      worktreePathResolver: resolverStub({
        kind: 'worktree',
        projectRoot: MAIN_REPO,
      }),
    }
    await feedPut(deps, state, 'ws-wt', WT_PATH)
    // 识别判据生产可达性自证：project_workspaces 非 main 行数 = 0（M7 前提下级联仍触发）
    expect(memberRowCount(db, project.id)).toBe(0)
    await handleWorkspaceChanged(deps, deletedEvent('ws-wt'), state)
    // git 执行面：一次、显式 cwd = 主检出、非 force（结构化 argv 归 worktree-ops）
    expect(removeCalls).toEqual([{ cwd: MAIN_REPO, path: WT_PATH }])
    expect(db.repos.projects.get(project.id)).toBeDefined()
    // 清单/解析缓存失效锚（worktrees 域同链唯一失效出口）
    expect(face.onRemoved).toHaveBeenCalledWith(MAIN_REPO)
    // info 留痕
    expect(
      diag.mock.calls.some(
        (c) =>
          (c[0] as { event: string }).event ===
          'workspace-follow-worktree-removed',
      ),
    ).toBe(true)
  })

  it('registry-list 基线径：primeRenameSnapshot 落路径快照（put 缺席亦可达）', async () => {
    const db = mem()
    seedMainOnly(db)
    const diag = vi.fn()
    const { face, removeCalls } = cascadeStub()
    const deps: WorkspaceFollowDeps = {
      ...depsOf(db, diag),
      worktreeCascade: () => face,
      worktreePathResolver: resolverStub({
        kind: 'worktree',
        projectRoot: MAIN_REPO,
      }),
      registry: () => ({
        list: async () => [
          { workspaceId: 'ws-wt', title: 'wt', wsPath: WT_PATH },
        ],
      }),
    }
    const state = createRenameFollowState()
    await primeRenameSnapshot(deps, state)
    expect(state.primed).toBe(true)
    await handleWorkspaceChanged(deps, deletedEvent('ws-wt'), state)
    expect(removeCalls).toEqual([{ cwd: MAIN_REPO, path: WT_PATH }])
  })

  it('目录 ENOENT：视为已清理仅标记，不执行 Git', async () => {
    const db = mem()
    seedMainOnly(db)
    const state = primedState()
    const { face, removeCalls } = cascadeStub({
      pathPresent: (): boolean => false,
    })
    const deps: WorkspaceFollowDeps = {
      ...depsOf(db),
      worktreeCascade: () => face,
      worktreePathResolver: resolverStub({
        kind: 'worktree',
        projectRoot: MAIN_REPO,
      }),
    }
    await feedPut(deps, state, 'ws-wt-gone', WT_PATH)
    await handleWorkspaceChanged(deps, deletedEvent('ws-wt-gone'), state)
    expect(removeCalls).toEqual([])
    expect(face.onRemoved).toHaveBeenCalledOnce()
  })

  it('守卫① remove 失败（脏树/git 拒绝）：不 force、目录保留、error 留痕 + notify 提示', async () => {
    const db = mem()
    seedMainOnly(db)
    const state = primedState()
    const diag = vi.fn()
    const { face } = cascadeStub({
      removeWorktree: vi.fn(async () => {
        throw new Error('dirty worktree')
      }),
    })
    const deps: WorkspaceFollowDeps = {
      ...depsOf(db, diag),
      worktreeCascade: () => face,
      worktreePathResolver: resolverStub({
        kind: 'worktree',
        projectRoot: MAIN_REPO,
      }),
    }
    await feedPut(deps, state, 'ws-wt-dirty', WT_PATH)
    await expect(
      handleWorkspaceChanged(deps, deletedEvent('ws-wt-dirty'), state),
    ).resolves.toBeUndefined()
    expect(face.onRemoved).not.toHaveBeenCalled()
    expect(
      diag.mock.calls.some(
        (c) =>
          (c[0] as { event: string; level: string }).event ===
            'workspace-follow-worktree-remove-failed' && c[0].level === 'error',
      ),
    ).toBe(true)
    expect(
      (face.notify as ReturnType<typeof vi.fn>).mock.calls[0]?.[0],
    ).toMatchObject({ kind: 'worktree-directory-residual', wsPath: WT_PATH })
  })

  it('守卫② 三径·仅空会话：挂账集非空但探针全零事件 → 照常级联（官方自动建空会话不拦）', async () => {
    const db = mem()
    seedMainOnly(db)
    const state = primedState()
    const diag = vi.fn()
    const { face, removeCalls } = cascadeStub()
    const probed: string[] = []
    const deps: WorkspaceFollowDeps = {
      ...depsOf(db, diag),
      worktreeCascade: () => face,
      worktreePathResolver: resolverStub({
        kind: 'worktree',
        projectRoot: MAIN_REPO,
      }),
      sessionIdleProbe: probeStub(async (id) => {
        probed.push(id)
        return false
      }),
    }
    await feedPut(deps, state, 'ws-wt-empty', WT_PATH, ['session-auto-1'])
    await handleWorkspaceChanged(deps, deletedEvent('ws-wt-empty'), state)
    // 挂账集逐席现证（非空闲口径——挂账 ≠ 拦截）
    expect(probed).toEqual(['session-auto-1'])
    expect(removeCalls).toEqual([{ cwd: MAIN_REPO, path: WT_PATH }])
    expect(face.onRemoved).toHaveBeenCalledOnce()
    expect(
      diag.mock.calls.some(
        (c) =>
          (c[0] as { event: string }).event ===
          'workspace-follow-worktree-removed',
      ),
    ).toBe(true)
  })

  it('守卫② 三径·非空闲会话：任一挂账会话有事件 → 跳过删除、目录保留、notify；不触 Git', async () => {
    const db = mem()
    seedMainOnly(db)
    const state = primedState()
    const diag = vi.fn()
    const { face, removeCalls } = cascadeStub()
    const deps: WorkspaceFollowDeps = {
      ...depsOf(db, diag),
      worktreeCascade: () => face,
      worktreePathResolver: resolverStub({
        kind: 'worktree',
        projectRoot: MAIN_REPO,
      }),
      sessionIdleProbe: probeStub(async (id) => id === 'session-live-2'),
    }
    await feedPut(deps, state, 'ws-wt-live', WT_PATH, [
      'session-empty-1',
      'session-live-2',
    ])
    await handleWorkspaceChanged(deps, deletedEvent('ws-wt-live'), state)
    expect(removeCalls).toEqual([])
    expect(face.onRemoved).not.toHaveBeenCalled()
    expect(
      diag.mock.calls.some(
        (c) =>
          (c[0] as { event: string; level: string }).event ===
            'workspace-follow-worktree-live-session' && c[0].level === 'warn',
      ),
    ).toBe(true)
    expect(
      (face.notify as ReturnType<typeof vi.fn>).mock.calls[0]?.[0],
    ).toMatchObject({ kind: 'worktree-live-session-skip', wsPath: WT_PATH })
  })

  it('守卫② 三径·状态读面缺席/失败：保守视为非空闲 → 跳过删除并 warn 留痕（缺席保守）', async () => {
    const db = mem()
    seedMainOnly(db)
    const state = primedState()
    const diag = vi.fn()
    for (const probe of [
      undefined,
      probeStub(async () => undefined),
      probeStub(async () => {
        throw new Error('read boom')
      }),
    ]) {
      const { face, removeCalls } = cascadeStub()
      const deps: WorkspaceFollowDeps = {
        ...depsOf(db, diag),
        worktreeCascade: () => face,
        worktreePathResolver: resolverStub({
          kind: 'worktree',
          projectRoot: MAIN_REPO,
        }),
        sessionIdleProbe: probe,
      }
      await feedPut(deps, state, 'ws-wt-unknown', WT_PATH, ['session-x'])
      const warnCount = diag.mock.calls.length
      await handleWorkspaceChanged(deps, deletedEvent('ws-wt-unknown'), state)
      expect(removeCalls).toEqual([])
      expect(face.onRemoved).not.toHaveBeenCalled()
      expect(
        diag.mock.calls
          .slice(warnCount)
          .some(
            (c) =>
              (c[0] as { event: string; level: string }).event ===
                'workspace-follow-worktree-session-state-unknown' &&
              c[0].level === 'warn',
          ),
      ).toBe(true)
    }
  })

  it('分支保留 + 会话不删：级联动词封闭面只有 worktree remove——零 branch 删除、零会话删除动词', async () => {
    const db = mem()
    seedMainOnly(db)
    const state = primedState()
    const { face, removeCalls } = cascadeStub()
    const deps: WorkspaceFollowDeps = {
      ...depsOf(db),
      worktreeCascade: () => face,
      worktreePathResolver: resolverStub({
        kind: 'worktree',
        projectRoot: MAIN_REPO,
      }),
    }
    await feedPut(deps, state, 'ws-wt-keep', WT_PATH)
    await handleWorkspaceChanged(deps, deletedEvent('ws-wt-keep'), state)
    expect(removeCalls).toHaveLength(1)
    expect(Object.keys(removeCalls[0]!).sort()).toEqual(['cwd', 'path'])
    expect(Object.keys(face).sort()).toEqual([
      'notify',
      'onRemoved',
      'pathPresent',
      'removeWorktree',
    ])
  })

  it('识别不到 worktree（resolver 反查 undefined：非 git / 不在清单）——warn 留痕、零级联', async () => {
    const db = mem()
    seedMainOnly(db)
    const state = primedState()
    const diag = vi.fn()
    const { face, removeCalls } = cascadeStub()
    const deps: WorkspaceFollowDeps = {
      ...depsOf(db, diag),
      worktreeCascade: () => face,
      worktreePathResolver: resolverStub(undefined),
    }
    await feedPut(deps, state, 'ws-unknown', 'Z:\\ws\\plain-dir')
    await handleWorkspaceChanged(deps, deletedEvent('ws-unknown'), state)
    expect(removeCalls).toEqual([])
    expect(face.onRemoved).not.toHaveBeenCalled()
    expect(diag).toHaveBeenCalledTimes(1)
    expect(diag.mock.calls[0]![0]!.level).toBe('warn')
    expect(diag.mock.calls[0]![0]!.event).toBe(
      'workspace-follow-delete-unresolved',
    )
    expect(diag.mock.calls[0]![0]!.message).toContain('Z:\\ws\\plain-dir')
  })

  it('路径快照缺席（put/基线均未捕获）——warn 留痕、零级联', async () => {
    const db = mem()
    seedMainOnly(db)
    const state = primedState()
    const diag = vi.fn()
    const { face, removeCalls } = cascadeStub()
    const deps: WorkspaceFollowDeps = {
      ...depsOf(db, diag),
      worktreeCascade: () => face,
      worktreePathResolver: resolverStub({
        kind: 'worktree',
        projectRoot: MAIN_REPO,
      }),
    }
    await handleWorkspaceChanged(deps, deletedEvent('ws-no-snapshot'), state)
    expect(removeCalls).toEqual([])
    expect(diag).toHaveBeenCalledTimes(1)
    expect(diag.mock.calls[0]![0]!.event).toBe(
      'workspace-follow-delete-unresolved',
    )
  })

  it('主检出径（porcelain 判 kind=main）——无级联动作、零 warn（主工作区删除归 core/main 行径）', async () => {
    const db = mem()
    seedMainOnly(db)
    const state = primedState()
    const diag = vi.fn()
    const { face, removeCalls } = cascadeStub()
    const deps: WorkspaceFollowDeps = {
      ...depsOf(db, diag),
      worktreeCascade: () => face,
      worktreePathResolver: resolverStub({
        kind: 'main',
        projectRoot: MAIN_REPO,
      }),
    }
    await feedPut(deps, state, 'ws-main-x', MAIN_REPO)
    await handleWorkspaceChanged(deps, deletedEvent('ws-main-x'), state)
    expect(removeCalls).toEqual([])
    expect(face.onRemoved).not.toHaveBeenCalled()
    expect(diag).not.toHaveBeenCalled()
  })

  it('core 表行缺席形态：路径快照级联照常触发（去委托后单一路径）', async () => {
    const db = mem()
    seedMainOnly(db)
    const state = primedState()
    const { face, removeCalls } = cascadeStub()
    const deps: WorkspaceFollowDeps = {
      ...depsOf(db),
      worktreeCascade: () => face,
      worktreePathResolver: resolverStub({
        kind: 'worktree',
        projectRoot: MAIN_REPO,
      }),
    }
    await feedPut(deps, state, 'ws-wt-core', WT_PATH)
    await handleWorkspaceChanged(deps, deletedEvent('ws-wt-core'), state)
    expect(removeCalls).toEqual([{ cwd: MAIN_REPO, path: WT_PATH }])
    expect(face.onRemoved).toHaveBeenCalledOnce()
  })

  it('成员行径退役：识别不再读 worktree 成员行（M7 单真源——repo 判据 DAO 已删）', async () => {
    const db = mem()
    expect('getMemberByWorkspaceId' in db.repos.workspaces).toBe(false)
  })
})

describe('过滤谓词（官方 feed.js:83 同款口径）', () => {
  it("table==='' 全局写（官方删除附带 2 条）被过滤", () => {
    // 由契约测试逐形状锚定；此处锁 handler 行为——table='' 不触发删行
    const db = mem()
    const handle = depsOf(db)
    const project = projectRow()
    handle.workspaces.insertProjectWithMain(
      project,
      workspaceRow(project.id, 'ws-y'),
    )
    void handleWorkspaceChanged(handle, {
      domain: 'workspace',
      table: '',
      key: '',
      operation: 'put',
    })
    void handleWorkspaceChanged(handle, {
      domain: 'workspace',
      table: '',
      key: '',
      operation: 'deleted',
    })
    expect(db.repos.projects.list({ includeArchived: true })).toHaveLength(1)
  })
})

describe('载荷入口 schema 校验（外部无类型入口——坏数据可红）', () => {
  function captureBus(): {
    on: (
      event: string,
      handler: (change: z.input<typeof domainChangedEventSchema>) => void,
    ) => (() => void) | undefined
    feed: (change: z.input<typeof domainChangedEventSchema>) => void
  } {
    let handler:
      | ((change: z.input<typeof domainChangedEventSchema>) => void)
      | undefined
    return {
      on: (_event, h) => {
        handler = h
        return () => {
          handler = undefined
        }
      },
      feed: (change) => handler?.(change),
    }
  }

  it('schema 直测：劣形载荷（domain 非串/value 非对象/operation 越界）校验不过', () => {
    expect(domainChangedEventSchema.safeParse(42).success).toBe(false)
    expect(
      domainChangedEventSchema.safeParse({
        domain: 123,
        table: 'workspaces',
        key: 'ws-1',
        operation: 'put',
      }).success,
    ).toBe(false)
    expect(
      domainChangedEventSchema.safeParse({
        domain: 'workspace',
        table: 'workspaces',
        key: 'ws-1',
        operation: 'renamed',
      }).success,
    ).toBe(false)
    expect(
      domainChangedEventSchema.safeParse({
        domain: 'workspace',
        table: 'workspaces',
        key: 'ws-1',
        operation: 'put',
        value: '劣形',
      }).success,
    ).toBe(false)
    expect(
      domainChangedEventSchema.safeParse({
        domain: 'workspace',
        table: 'workspaces',
        key: 'ws-1',
        operation: 'put',
        value: { title: 'ok', path: 'Z:\\ws\\1' },
      }).success,
    ).toBe(true)
  })

  it('入口失败路径：劣形载荷 = warn 留痕丢弃，projects 行不删（零域处置）', async () => {
    const db = mem()
    const project = projectRow()
    db.repos.workspaces.insertProjectWithMain(
      project,
      workspaceRow(project.id, 'ws-official'),
    )
    const diag = vi.fn()
    const state = createRenameFollowState()
    state.primed = true
    const bus = captureBus()
    const off = attachWorkspaceFollow(bus, depsOf(db, diag), state)
    bus.feed(
      JSON.parse(
        '{"domain":123,"table":"workspaces","key":"ws-official","operation":"deleted"}',
      ),
    )
    bus.feed(
      JSON.parse(
        '{"domain":"workspace","table":"workspaces","key":"ws-official","operation":"put","value":"劣形"}',
      ),
    )
    off?.()
    expect(db.repos.projects.get(project.id)?.id).toBe(project.id)
    expect(db.repos.workspaces.listByProject(project.id)).toHaveLength(1)
    const invalid = diag.mock.calls
      .map((call) => call[0] as { event?: string; message: string })
      .filter((payload) => payload.event === 'workspace-follow-payload-invalid')
    expect(invalid).toHaveLength(2)
    expect(invalid[0]!.message).toContain('domain')
  })

  it('合法载荷经入口直通域处置（schema 放行不误杀）', async () => {
    const db = mem()
    const project = projectRow()
    db.repos.workspaces.insertProjectWithMain(
      project,
      workspaceRow(project.id, 'ws-official'),
    )
    const state = createRenameFollowState()
    state.primed = true
    const bus = captureBus()
    const off = attachWorkspaceFollow(bus, depsOf(db), state)
    bus.feed({
      domain: 'workspace',
      table: 'workspaces',
      key: 'ws-official',
      operation: 'deleted',
    })
    off?.()
    expect(db.repos.projects.get(project.id)).toBeUndefined()
    expect(db.repos.workspaces.listByProject(project.id)).toEqual([])
  })
})

// ── core 键在场仍走自有表（去委托退役——真实 SQLite 集成）──
// 夹具 = core 真实 schema db（lib/db MIGRATIONS，行种 `projects` 表，模拟 core 服务键
// 在场的共库形态）+ 插件自有分表库（行种 project_* 分表）；善后链不读 core——删行与
// 改名回写只作用于自有库行，core `projects` 表行原样不动。
const CORE_WS_ROOT = mkdtempSync(join(tmpdir(), 'ws-follow-delegation-'))
let coreSeq = 0
const coreDbs: Database[] = []
afterAll(() => {
  for (const db of coreDbs) db.close()
  rmSync(CORE_WS_ROOT, { recursive: true, force: true })
})

/** core 真实 schema db（共库形态——`projects` 表行在库即「core 键在场」形状）。 */
function coreDb(): Database {
  const db = openDatabase(
    join(CORE_WS_ROOT, `core-${String(++coreSeq).padStart(3, '0')}.db`),
    { migrations: MIGRATIONS },
  )
  coreDbs.push(db)
  return db
}

function coreRowCount(db: Database, workspaceId: string): number {
  return (
    db
      .prepare<
        SQLInputValue | undefined,
        { n: number }
      >(`SELECT COUNT(*) AS n FROM projects WHERE workspace_id = ?`)
      .get(workspaceId) ?? { n: -1 }
  ).n
}

function coreNameOf(db: Database, id: string): string | undefined {
  return db
    .prepare<
      SQLInputValue | undefined,
      { name: string }
    >(`SELECT name FROM projects WHERE id = ?`)
    .get(id)?.name
}

/** core 键在场夹具：core 行 + 自有库 main 行同键在库；deps 单源自有 repo（零 core 读径）。 */
async function rigWithCoreRow(
  core: Database,
  workspaceId: string,
): Promise<{
  own: DomainDb
  diag: ReturnType<typeof vi.fn>
  deps: WorkspaceFollowDeps
  state: RenameFollowState
}> {
  core
    .prepare(
      `INSERT INTO projects (id, workspace_id, ws_path, name, forge_dir, forge_dir_external, archived, created_at, updated_at)
     VALUES (?, ?, 'Z:\\ws\\core', 'core-name', 'Z:\\ws\\core\\.forge', 0, 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    )
    .run(`p-core-${coreSeq}`, workspaceId)
  const own = mem()
  const diag = vi.fn()
  const deps: WorkspaceFollowDeps = {
    projects: own.repos.projects,
    workspaces: own.repos.workspaces,
    onDiag: diag,
    registry: () => ({ list: async () => [{ workspaceId, title: 'A' }] }),
  }
  const state = createRenameFollowState()
  await primeRenameSnapshot(deps, state)
  return { own, diag, deps, state }
}

describe('core 键在场仍走自有表（去委托退役——真实 SQLite 集成）', () => {
  it('deleted 径：官方 workspace 删除 → 善后链删自有库 projects 行 + 关系行；core projects 行不动', async () => {
    const core = coreDb()
    const { own, diag, deps } = await rigWithCoreRow(core, 'ws-del')
    const project = projectRow()
    own.repos.workspaces.insertProjectWithMain(
      project,
      workspaceRow(project.id, 'ws-del'),
    )
    await handleWorkspaceChanged(deps, deletedEvent('ws-del'))
    // 自有库行删净（删行作用于插件自有表）
    expect(own.repos.projects.get(project.id)).toBeUndefined()
    expect(own.repos.workspaces.listByProject(project.id)).toEqual([])
    // core projects 表行原样不动（零 core 读径、零 core 写径）
    expect(coreRowCount(core, 'ws-del')).toBe(1)
    expect(diag.mock.calls.filter((c) => c[0]!.level === 'error')).toEqual([])
  })

  it('put 径：官方 workspace 改名 → 回写自有库行标题；core projects 行名不动', async () => {
    const core = coreDb()
    const { own, diag, deps, state } = await rigWithCoreRow(core, 'ws-put')
    const project = projectRow({ title: 'A' })
    own.repos.workspaces.insertProjectWithMain(
      project,
      workspaceRow(project.id, 'ws-put'),
    )
    await handleWorkspaceChanged(
      deps,
      {
        domain: 'workspace',
        table: 'workspaces',
        key: 'ws-put',
        operation: 'put',
        value: { path: 'Z:\\ws\\own', title: 'C', sessionIds: [] },
      },
      state,
    )
    // 自有库行标题回写为官方新名
    expect(own.repos.projects.get(project.id)?.title).toBe('C')
    // core projects 表行名原样不动（零 core 委托）
    expect(coreNameOf(core, `p-core-${coreSeq}`)).toBe('core-name')
    // 回写诊断留痕
    const infoDiag = diag.mock.calls.find(
      (c) =>
        c[0]!.level === 'info' && c[0]!.event === 'workspace-follow-rename',
    )
    expect(infoDiag).toBeDefined()
  })
})
