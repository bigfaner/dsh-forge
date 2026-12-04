// 善后链「集成态」单测（sidebar-official fix-2——共库≠同表收口，bug 7b50891f）：
// 夹具 = core 真实 schema db（lib/db MIGRATIONS——行仅种在 `projects` 表）+ core
// forgeProjects 服务契约替身（对真实 core 库执行 core 动词语义：find 按 workspace_id
// 解析 / delete 删前 emitDiag 整行留痕后删行 / update patch.name 回写；调用形状 = 断言面）。
// 插件侧经 ctx.forgeProjects 服务键委托（coreProjects 惰性现查闭包——不 import
// packages/core）；断言行已不在、core delete/update 动词被调且参数正确、插件自有
// project_* 分表零写入（单装态径不被集成态触发）。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { MIGRATIONS, openDatabase, type Database } from '@dsh-forge/lib-db'
import { PROJECT_DB_PREFIX, openDomainDb, type DomainDb } from '../db/connection.js'
import type { Project, ProjectPatch } from '@dsh-forge/lib-api/dto/project'
import {
  createRenameFollowState,
  handleWorkspaceChanged,
  primeRenameSnapshot,
  type CoreProjectsFollowFace,
  type DomainChangedEvent,
  type FollowRegistryFace,
  type WorkspaceFollowDeps,
} from './workspace-follow.js'

const WS_ROOT = mkdtempSync(join(tmpdir(), 'ws-follow-core-'))
let seq = 0
const dbs: Database[] = []
afterAll(() => {
  for (const db of dbs) db.close()
  rmSync(WS_ROOT, { recursive: true, force: true })
})

const dbPath = () => join(WS_ROOT, `core-${String(++seq).padStart(3, '0')}.db`)

/** core 真实 schema db（中央 MIGRATIONS 全量——集成态共库形态；行仅种 projects 表）。 */
function coreDb(): Database {
  const db = openDatabase(dbPath(), { migrations: MIGRATIONS })
  dbs.push(db)
  return db
}

/** 种 core projects 行（行仅种在 `projects` 表——集成态注册走 core.registerProject 的表错位根因面）。 */
function seedCoreRow(db: Database, o: { id: string; workspaceId: string; name: string }): void {
  db.prepare(
    `INSERT INTO projects (id, workspace_id, ws_path, name, forge_dir, forge_dir_external, archived, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?)`,
  ).run(o.id, o.workspaceId, `Z:\\ws\\${o.id}`, o.name, `Z:\\ws\\${o.id}\\.forge`, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')
}

interface CoreDouble {
  readonly face: CoreProjectsFollowFace
  readonly diag: ReturnType<typeof vi.fn>
  readonly deleteCalls: { readonly id: string }[]
  readonly updateCalls: { readonly id: string; readonly patch: ProjectPatch }[]
}

/**
 * core forgeProjects 服务契约替身（对真实 core 库执行 core 动词语义——project-service.ts
 * findProjectIdByWorkspace/deleteProject/updateProject 同款；调用记录 = 断言面）。
 */
function coreDouble(db: Database): CoreDouble {
  const diag = vi.fn()
  const deleteCalls: { id: string }[] = []
  const updateCalls: { id: string; patch: ProjectPatch }[] = []
  const getRow = (id: string): Record<string, unknown> | undefined =>
    db.prepare<unknown[], Record<string, unknown>>(`SELECT * FROM projects WHERE id = ?`).get(id)
  const face: CoreProjectsFollowFace = {
    findProjectIdByWorkspace: async (workspaceId) => {
      const row = db.prepare<unknown[], { id: string }>(`SELECT id FROM projects WHERE workspace_id = ?`).get(workspaceId)
      return row?.id ?? null
    },
    deleteProject: async (id) => {
      const row = getRow(id)
      if (row === undefined) return false
      diag({ level: 'info', event: 'project-delete', message: JSON.stringify(row), projectId: id })
      deleteCalls.push({ id })
      db.prepare(`DELETE FROM projects WHERE id = ?`).run(id)
      return true
    },
    getProject: async (id) => {
      const row = getRow(id)
      if (row === undefined) return null
      return {
        id: row.id as string,
        workspaceId: row.workspace_id as string,
        wsPath: row.ws_path as string,
        name: row.name as string,
        forgeDir: row.forge_dir as string,
        forgeDirExternal: row.forge_dir_external === 1,
        archived: row.archived === 1,
        createdAt: row.created_at as string,
        updatedAt: row.updated_at as string,
      } satisfies Project
    },
    updateProject: async (id, patch) => {
      updateCalls.push({ id, patch })
      if (patch.name !== undefined) {
        db.prepare(`UPDATE projects SET name = ?, updated_at = ? WHERE id = ?`).run(patch.name, '2026-01-02T00:00:00.000Z', id)
      }
      const row = getRow(id)
      if (row === undefined) throw new Error(`项目不存在：updateProject(${id})`)
      return {
        id: row.id as string,
        workspaceId: row.workspace_id as string,
        wsPath: row.ws_path as string,
        name: row.name as string,
        forgeDir: row.forge_dir as string,
        forgeDirExternal: row.forge_dir_external === 1,
        archived: row.archived === 1,
        createdAt: row.created_at as string,
        updatedAt: row.updated_at as string,
      } satisfies Project
    },
  }
  return { face, diag, deleteCalls, updateCalls }
}

function ownDb(): DomainDb {
  // 插件自有分表库（集成态行集为空——注册走 core 库的表错位根因面）
  return openDomainDb('.', { prefix: PROJECT_DB_PREFIX, file: ':memory:' })
}

function deletedEvent(workspaceId: string): DomainChangedEvent {
  return { domain: 'workspace', table: 'workspaces', key: workspaceId, operation: 'deleted' }
}

function putEvent(workspaceId: string, title: string): DomainChangedEvent {
  return {
    domain: 'workspace',
    table: 'workspaces',
    key: workspaceId,
    operation: 'put',
    value: { path: 'Z:\\ws\\x', title, sessionIds: [], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
  }
}

async function rigOf(core: CoreDouble | undefined) {
  const own = ownDb()
  const diag = vi.fn()
  const registryEntries = new Map<string, string>()
  const registry: FollowRegistryFace = {
    list: async () => [...registryEntries].map(([workspaceId, title]) => ({ workspaceId, title })),
  }
  const deps: WorkspaceFollowDeps = {
    projects: own.repos.projects,
    workspaces: own.repos.workspaces,
    onDiag: diag,
    registry: () => registry,
    coreProjects: core === undefined ? undefined : () => core.face,
  }
  const state = createRenameFollowState()
  await primeRenameSnapshot(deps, state)
  return { own, diag, deps, registryEntries, state }
}

describe('善后链集成态（forgeProjects 服务在场）——deleted 径', () => {
  it('官方删除 → 经服务键委托 core 删行：projects 行已不在、delete 动词被调且参数正确、整行留痕', async () => {
    const db = coreDb()
    const core = coreDouble(db)
    seedCoreRow(db, { id: 'p-core-1', workspaceId: 'ws-official', name: 'proj' })
    const rig = await rigOf(core)
    await handleWorkspaceChanged(rig.deps, deletedEvent('ws-official'))
    // core projects 行已不在（真实 db 断言）
    expect(db.prepare(`SELECT id FROM projects WHERE workspace_id = 'ws-official'`).get()).toBeUndefined()
    // core delete 动词被调且参数正确（projectId 解析自 workspaceId）
    expect(core.deleteCalls).toEqual([{ id: 'p-core-1' }])
    // core 删前整行留痕（诊断不静默——AGENTS §7）
    expect(core.diag).toHaveBeenCalledTimes(1)
    expect(core.diag.mock.calls[0]![0]!.message).toContain('"id":"p-core-1"')
    expect(core.diag.mock.calls[0]![0]!.message).toContain('"workspace_id":"ws-official"')
    // 插件自有分表零写入（单装态径不被集成态触发）
    expect(rig.own.repos.projects.list({ includeArchived: true })).toEqual([])
    expect(rig.diag.mock.calls.filter((c) => c[0]!.level === 'error')).toEqual([])
  })

  it('混合升级态官方删除 → core 删行 + 自有分表关系行同步清理（零孤儿，bug 4bee3120）', async () => {
    const db = coreDb()
    const core = coreDouble(db)
    seedCoreRow(db, { id: 'p-core-h', workspaceId: 'ws-hybrid', name: 'proj' })
    const rig = await rigOf(core)
    // 升级前单装态留下的自有分表关系行
    const project = {
      id: 'p-core-h',
      projectKey: 'key-h',
      title: 'proj',
      forgeDir: 'Z:\\ws\\p-core-h\\.forge',
      forgeDirExternal: false,
      worktreeDir: '',
      sortOrder: null,
      archived: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }
    rig.own.repos.workspaces.insertProjectWithMain(project, {
      id: null,
      projectId: 'p-core-h',
      workspaceId: 'ws-hybrid',
      wsPath: 'Z:\\ws\\legacy',
      memberRole: 'main',
      boundAt: '2026-01-01T00:00:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    await handleWorkspaceChanged(rig.deps, deletedEvent('ws-hybrid'))
    // core projects 行已不在
    expect(db.prepare(`SELECT id FROM projects WHERE workspace_id = 'ws-hybrid'`).get()).toBeUndefined()
    // 自有分表零孤儿关系行（wsPathOf 读取面 getMainByWorkspaceId 的行源——幂等 deleteByProject）
    expect(rig.own.repos.workspaces.getMainByWorkspaceId('ws-hybrid')).toBeUndefined()
    expect(rig.own.repos.workspaces.listByProject('p-core-h')).toEqual([])
    const errDiag = rig.diag.mock.calls.filter((c) => c[0]!.level === 'error')
    expect(errDiag).toEqual([])
  })

  it('core 行不在（B13 交错收敛）→ 解析 null，零删行动词调用、零抛错', async () => {
    const db = coreDb()
    const core = coreDouble(db)
    const rig = await rigOf(core)
    await expect(handleWorkspaceChanged(rig.deps, deletedEvent('ws-never'))).resolves.toBeUndefined()
    expect(core.deleteCalls).toEqual([])
    expect(core.diag).not.toHaveBeenCalled()
  })

  it('core 删行动词抛错 → fail-soft（error 留痕不抛断官方操作）', async () => {
    const db = coreDb()
    const core = coreDouble(db)
    seedCoreRow(db, { id: 'p-core-2', workspaceId: 'ws-fail', name: 'proj' })
    const rig = await rigOf(core)
    core.face.deleteProject = async () => {
      throw new Error('delete boom')
    }
    await expect(handleWorkspaceChanged(rig.deps, deletedEvent('ws-fail'))).resolves.toBeUndefined()
    expect(db.prepare(`SELECT id FROM projects WHERE id = 'p-core-2'`).get()).toBeDefined()
    const errDiag = rig.diag.mock.calls.find((c) => c[0]!.level === 'error')
    expect(errDiag).toBeDefined()
    expect(errDiag![0]!.event).toBe('workspace-follow-delete-failed')
  })
})

describe('善后链集成态（forgeProjects 服务在场）——put 改名回写径', () => {
  it('真实官方改名 → 经服务键委托 core updateProject({name})：projects.name 已更新、插件自有 updateTitle 零调用', async () => {
    const db = coreDb()
    const core = coreDouble(db)
    seedCoreRow(db, { id: 'p-core-3', workspaceId: 'ws-rn', name: 'A' })
    const rig = await rigOf(core)
    rig.registryEntries.set('ws-rn', 'A')
    await primeRenameSnapshot(rig.deps, rig.state)
    await handleWorkspaceChanged(rig.deps, putEvent('ws-rn', 'C'), rig.state)
    // core updateProject 被调且参数正确；core projects.name === C
    expect(core.updateCalls).toEqual([{ id: 'p-core-3', patch: { name: 'C' } }])
    expect(db.prepare<unknown[], { name: string }>(`SELECT name FROM projects WHERE id = 'p-core-3'`).get()!.name).toBe('C')
    // 插件自有分表零写入（不写 project_projects 分表）
    expect(rig.own.repos.projects.list({ includeArchived: true })).toEqual([])
    // 回写诊断留痕（info 级 rename 事件）
    const infoDiag = rig.diag.mock.calls.find((c) => c[0]!.level === 'info' && c[0]!.event === 'workspace-follow-rename')
    expect(infoDiag).toBeDefined()
    // 快照同步 C——同值 put 重放零二次委托
    await handleWorkspaceChanged(rig.deps, putEvent('ws-rn', 'C'), rig.state)
    expect(core.updateCalls).toHaveLength(1)
  })

  it('门 2 回声拦截（title = projects.name）→ 零 update 委托 + 快照自愈', async () => {
    const db = coreDb()
    const core = coreDouble(db)
    seedCoreRow(db, { id: 'p-core-4', workspaceId: 'ws-echo', name: 'A' })
    const rig = await rigOf(core)
    rig.registryEntries.set('ws-echo', 'A')
    await primeRenameSnapshot(rig.deps, rig.state)
    // core 侧写者已把 name 同步为 B（alignWorkspaceTitle 链），快照基线仍持陈旧 A
    db.prepare(`UPDATE projects SET name = 'B' WHERE id = 'p-core-4'`).run()
    await handleWorkspaceChanged(rig.deps, putEvent('ws-echo', 'B'), rig.state)
    expect(core.updateCalls).toEqual([])
    expect(rig.diag).not.toHaveBeenCalled()
    // 快照自愈为 B——后续同值 put 仍零委托
    await handleWorkspaceChanged(rig.deps, putEvent('ws-echo', 'B'), rig.state)
    expect(core.updateCalls).toEqual([])
  })
})
