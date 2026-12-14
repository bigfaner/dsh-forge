// knowledge-worktree-multi-checkout §1.1——关系表成为归属正源（project 侧三条径之两条）：
// 创建链落 worktree 成员行（ws_path = worktree 根目录，与 mainPathOf 入参同一
// canonicalizePath 口径，member_role='worktree'，project_id = 所属项目）+ remove() 删径
// （目录已删删行 / 目录残留行保留）。集成形态：真实 sqlite 库文件（tmp 落盘，非 :memory:）
// + 真实 git worktree 创建/回收链（temp fixture），关系表经 WorkspacesRepo 直读断言。
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { canonicalizePath } from '@dsh-forge/lib-path'
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace'
import {
  openDomainDb,
  PROJECT_DB_PREFIX,
  type DomainDb,
} from '../db/connection.js'
import type { ProjectRow } from '../db/row-types.js'
import {
  createWorktreeRpcService,
  type WorktreeRowsFace,
  type WorkspaceRegistryFace,
} from './service.js'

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

/** WorktreeRowsFace 生产同构投影（host/index.ts 装配同款——WorkspacesRepo 直投影）。 */
function rowsFaceOf(domain: DomainDb): WorktreeRowsFace {
  const workspaces = domain.repos.workspaces
  return {
    projectIdOfMainPath: (mainWsPath) => {
      const row = workspaces.findByWsPath(mainWsPath)
      return row !== undefined && row.memberRole === 'main'
        ? row.projectId
        : undefined
    },
    insertWorktreeRow: (row) =>
      workspaces.insert({
        id: null,
        projectId: row.projectId,
        workspaceId: row.workspaceId,
        wsPath: row.wsPath,
        memberRole: 'worktree',
        boundAt: row.boundAt,
        createdAt: row.createdAt,
      }),
    deleteByWsPath: (wsPath) => workspaces.deleteByWsPath(wsPath),
  }
}

/** 官方 workspaceRegistry 最小替身（find-or-create——只承担 workspaceId 供给）。 */
const registryStub: WorkspaceRegistryFace = {
  create: async (path: string) => ({
    id: `ws-${path}` as WorkspaceId,
    path,
    title: '',
    createdAt: '',
    updatedAt: '',
    sessionIds: [],
    attachSession: async () => {},
    insertSessionBefore: async () => {},
    detachSession: async () => {},
    status: async () => 'ok',
    setTitle: async () => {},
  }),
  resolveByPath: async () => undefined,
}

/** 真实 git 仓库 fixture：init + 首提交（worktree add 需要 unborn HEAD 之外的真提交）。 */
function gitRepo(): string {
  const root = mkdtempSync(join(tmpdir(), 'dswf-rows-'))
  const run = (args: string[]): void => {
    execFileSync('git', args, { cwd: root, stdio: 'ignore' })
  }
  run(['-c', 'init.defaultBranch=main', 'init', '.'])
  run(['config', 'user.email', 'test@test'])
  run(['config', 'user.name', 'test'])
  writeFileSync(join(root, 'README.md'), 'init\n')
  run(['add', '.'])
  run(['commit', '-m', 'init'])
  return root
}

const cleanups: string[] = []
afterEach(() => {
  for (const dir of cleanups.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // Windows 短暂句柄残留——让一步再收一次；仍失败留盘可考（tmp 区零污染源码树）
      try {
        rmSync(dir, { recursive: true, force: true })
      } catch {
        /* 留盘 */
      }
    }
  }
})

function track(dir: string): string {
  cleanups.push(dir)
  return dir
}

describe('worktree 创建/回收的关系表落行与删行（knowledge-worktree-multi-checkout §1.1）', () => {
  it('创建链：create() 成功后关系表落 worktree 行（ws_path=worktree 根、member_role=worktree、project_id=所属项目）', async () => {
    const repo = track(gitRepo())
    const home = track(mkdtempSync(join(tmpdir(), 'dswf-rows-db-')))
    const domain = fileDb(home)
    const mainDir = canonicalizePath(repo)
    const row = projectRow(mainDir)
    domain.repos.projects.insert(row)
    domain.repos.workspaces.insert({
      id: null,
      projectId: row.id,
      workspaceId: 'ws-main',
      wsPath: mainDir,
      memberRole: 'main',
      boundAt: '2026-01-01T00:00:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
    })

    const service = createWorktreeRpcService({
      workspaceRegistry: registryStub,
      worktreeRows: rowsFaceOf(domain),
    })
    const wtPath = join(repo, '.forge', 'worktrees', 'wt-a')
    await service.create({
      projectRoot: repo,
      branch: 'feat/a',
      path: wtPath,
      base: 'main',
    })

    const inserted = domain.repos.workspaces.findByWsPath(
      canonicalizePath(wtPath),
    )
    expect(inserted?.projectId, 'worktree 行未落（关系表正源缺口）').toBe(
      row.id,
    )
    expect(inserted?.memberRole).toBe('worktree')
    expect(inserted?.wsPath).toBe(canonicalizePath(wtPath))
    // 读径同口径：mainPathOf 经同一关系表命中 worktree 行返回 main 行 ws_path
    expect(inserted?.workspaceId).not.toBe('')
  })

  it('回收删径：remove() 且目录已删 → 关系行删净', async () => {
    const repo = track(gitRepo())
    const home = track(mkdtempSync(join(tmpdir(), 'dswf-rows-db-')))
    const domain = fileDb(home)
    const mainDir = canonicalizePath(repo)
    const row = projectRow(mainDir)
    domain.repos.projects.insert(row)
    domain.repos.workspaces.insert({
      id: null,
      projectId: row.id,
      workspaceId: 'ws-main',
      wsPath: mainDir,
      memberRole: 'main',
      boundAt: '2026-01-01T00:00:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
    })

    const service = createWorktreeRpcService({
      workspaceRegistry: registryStub,
      worktreeRows: rowsFaceOf(domain),
    })
    const wtPath = join(repo, '.forge', 'worktrees', 'wt-a')
    await service.create({
      projectRoot: repo,
      branch: 'feat/a',
      path: wtPath,
      base: 'main',
    })
    expect(
      domain.repos.workspaces.findByWsPath(canonicalizePath(wtPath))
        ?.memberRole,
      '前置：创建后行应在册',
    ).toBe('worktree')

    await service.remove({ projectRoot: repo, path: wtPath })

    expect(existsSync(wtPath), 'git worktree remove 应已删目录').toBe(false)
    expect(
      domain.repos.workspaces.findByWsPath(canonicalizePath(wtPath)),
      '目录已删但关系行残留（删径缺口）',
    ).toBeUndefined()
  })

  it('目录残留：remove() 失败（工作区脏，非 force 拒绝）→ 关系行保留', async () => {
    const repo = track(gitRepo())
    const home = track(mkdtempSync(join(tmpdir(), 'dswf-rows-db-')))
    const domain = fileDb(home)
    const mainDir = canonicalizePath(repo)
    const row = projectRow(mainDir)
    domain.repos.projects.insert(row)
    domain.repos.workspaces.insert({
      id: null,
      projectId: row.id,
      workspaceId: 'ws-main',
      wsPath: mainDir,
      memberRole: 'main',
      boundAt: '2026-01-01T00:00:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
    })

    const service = createWorktreeRpcService({
      workspaceRegistry: registryStub,
      worktreeRows: rowsFaceOf(domain),
    })
    const wtPath = join(repo, '.forge', 'worktrees', 'wt-a')
    await service.create({
      projectRoot: repo,
      branch: 'feat/a',
      path: wtPath,
      base: 'main',
    })
    // 制造脏工作区——`git worktree remove`（非 force）拒绝
    writeFileSync(join(wtPath, 'dirty.txt'), 'dirty\n')

    await expect(
      service.remove({ projectRoot: repo, path: wtPath }),
    ).rejects.toThrow()
    expect(existsSync(wtPath), '非 force 删除失败目录应残留').toBe(true)
    expect(
      domain.repos.workspaces.findByWsPath(canonicalizePath(wtPath))
        ?.memberRole,
      '目录残留但关系行被删（残留行必须保留）',
    ).toBe('worktree')
  })

  it('未注册项目：create() 成功但零行（不误挂归属）', async () => {
    const repo = track(gitRepo())
    const home = track(mkdtempSync(join(tmpdir(), 'dswf-rows-db-')))
    const domain = fileDb(home)

    const service = createWorktreeRpcService({
      workspaceRegistry: registryStub,
      worktreeRows: rowsFaceOf(domain),
    })
    const wtPath = join(repo, '.forge', 'worktrees', 'wt-b')
    const result = await service.create({
      projectRoot: repo,
      branch: 'feat/b',
      path: wtPath,
      base: 'main',
    })
    expect(result.entry.path, '未注册项目创建照常成功').toBe(
      canonicalizePath(wtPath).replaceAll('\\', '/'),
    )
    expect(
      domain.repos.workspaces.findByWsPath(canonicalizePath(wtPath)),
    ).toBeUndefined()
  })

  it('落行失败 fail-soft：关系写缝抛错不阻断创建，warn 留痕不静默', async () => {
    const repo = track(gitRepo())
    const warn = vi.fn()
    const service = createWorktreeRpcService({
      workspaceRegistry: registryStub,
      worktreeRows: {
        projectIdOfMainPath: () => {
          throw new Error('db boom')
        },
        insertWorktreeRow: () => undefined,
        deleteByWsPath: () => undefined,
      },
      warn,
    })
    const wtPath = join(repo, '.forge', 'worktrees', 'wt-c')
    const result = await service.create({
      projectRoot: repo,
      branch: 'feat/c',
      path: wtPath,
      base: 'main',
    })
    expect(result.entry.path, '落行失败不阻断创建').toBe(
      canonicalizePath(wtPath).replaceAll('\\', '/'),
    )
    expect(warn).toHaveBeenCalled()
    expect(
      warn.mock.calls.some((call) =>
        String(call[0]).includes('关系行落行失败'),
      ),
      '落行失败未留痕（诊断不静默）',
    ).toBe(true)
  })
})
