// reconcile 启动对账测试（design-key-flows §3 矩阵逐格）——
// 真 repo :memory: + fake registry / pathPresent 构造注入：relink / recreate / 孤儿降级保留
// 不自动清理 / 三层防御永不抛断启动。
import { describe, expect, it } from 'vitest'
import {
  openDomainDb,
  PROJECT_DB_PREFIX,
  type DomainDb,
} from '../db/connection.js'
import type { ProjectRow, WorkspaceRow } from '../db/row-types.js'
import { reconcileAtStartup } from './reconcile.js'
import type { ReconcileDeps } from './reconcile.js'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import type {
  ProjectRegistryPort,
  RegistryEntryMutable,
} from './registry-adapter.js'

type DiagPayload = Omit<DiagEventPayload, 'process'>

const NOW = '2026-01-01T00:00:00.000Z'

function mem(): DomainDb {
  return openDomainDb('.', { prefix: PROJECT_DB_PREFIX, file: ':memory:' })
}

/** fake registry（可注入故障——降级面测试）。 */
function fakeRegistry(
  entries: { workspaceId: string; wsPath: string; title: string }[] = [],
  opts: { failGetFor?: string; failList?: boolean } = {},
): ProjectRegistryPort {
  const byId = new Map(
    entries.map((e) => [e.workspaceId, { ...e } as RegistryEntryMutable]),
  )
  const byPath = new Map(
    entries.map((e) => [e.wsPath, { ...e } as RegistryEntryMutable]),
  )
  return {
    list: async () => {
      if (opts.failList) throw new Error('registry list boom')
      return [...byId.values()]
    },
    get: async (workspaceId) => {
      if (workspaceId === opts.failGetFor) throw new Error('registry get boom')
      return byId.get(workspaceId)
    },
    create: async (wsPath, title) => {
      const hit = byPath.get(wsPath)
      if (hit !== undefined) return hit
      const entry = {
        workspaceId: `ws-new-${Math.random().toString(36).slice(2)}`,
        wsPath,
        title: title ?? 'ws',
      }
      byId.set(entry.workspaceId, entry)
      byPath.set(wsPath, entry)
      return entry
    },
    delete: async () => {},
    resolveByPath: async (wsPath) => byPath.get(wsPath),
  }
}

function seedProject(
  domain: DomainDb,
  patch: Partial<ProjectRow> = {},
): ProjectRow {
  const id = patch.id ?? `p-${Math.random().toString(36).slice(2)}`
  const row: ProjectRow = {
    id,
    projectKey: patch.projectKey ?? `key-${id}`,
    title: 'proj',
    forgeDir: 'Z:\\forge\\x',
    forgeDirExternal: false,
    worktreeDir: '',
    sortOrder: null,
    archived: false,
    createdAt: NOW,
    updatedAt: NOW,
    ...patch,
  }
  domain.repos.projects.insert(row)
  return row
}

function seedRow(
  domain: DomainDb,
  patch: Partial<WorkspaceRow> & { projectId: string },
): WorkspaceRow {
  const row: WorkspaceRow = {
    id: null,
    workspaceId: `ws-${Math.random().toString(36).slice(2)}`,
    wsPath: `Z:\\ws\\${Math.random().toString(36).slice(2)}`,
    memberRole: 'main',
    boundAt: NOW,
    createdAt: NOW,
    ...patch,
  }
  domain.repos.workspaces.insert(row)
  const stored = domain.repos.workspaces.findByWsPath(row.wsPath)!
  return stored
}

const present = () => (p: string) => p !== 'Z:\\ws\\missing-dir'

describe('reconcileAtStartup（对账矩阵）', () => {
  it('main 行健康（get 命中且 path 一致）→ 通过（零修复）', async () => {
    const domain = mem()
    try {
      seedProject(domain, { id: 'p1' })
      seedRow(domain, {
        projectId: 'p1',
        wsPath: 'Z:\\ws\\ok',
        workspaceId: 'ws-1',
      })
      const report = await reconcileAtStartup({
        projects: domain.repos.projects,
        workspaces: domain.repos.workspaces,
        registry: fakeRegistry([
          { workspaceId: 'ws-1', wsPath: 'Z:\\ws\\ok', title: 't' },
        ]),
        pathPresent: present(),
        gitWorktreeList: () => [],
      })
      expect(report).toEqual({ repaired: [], orphans: [] })
    } finally {
      domain.db.close()
    }
  })

  it('workspace_id 悬空 + ws_path 找回 → relink（单向修应用侧引用）', async () => {
    const domain = mem()
    try {
      seedProject(domain, { id: 'p1' })
      const row = seedRow(domain, {
        projectId: 'p1',
        wsPath: 'Z:\\ws\\beta',
        workspaceId: 'ws-stale',
      })
      const report = await reconcileAtStartup({
        projects: domain.repos.projects,
        workspaces: domain.repos.workspaces,
        registry: fakeRegistry([
          { workspaceId: 'ws-fresh', wsPath: 'Z:\\ws\\beta', title: 't' },
        ]),
        pathPresent: present(),
        gitWorktreeList: () => [],
      })
      expect(report.repaired).toEqual([
        { projectId: 'p1', workspaceId: 'ws-fresh', action: 'relinked' },
      ])
      expect(domain.repos.workspaces.get(row.id!)!.workspaceId).toBe('ws-fresh')
    } finally {
      domain.db.close()
    }
  })

  it('悬空找不回 → 删行（projects 实体行 + main 关系行，emitDiag 留痕整行），registry 零写入', async () => {
    const domain = mem()
    try {
      seedProject(domain, { id: 'p1' })
      const row = seedRow(domain, {
        projectId: 'p1',
        wsPath: 'Z:\\ws\\lost',
        workspaceId: 'ws-gone',
      })
      const diags: DiagPayload[] = []
      const report = await reconcileAtStartup({
        projects: domain.repos.projects,
        workspaces: domain.repos.workspaces,
        registry: fakeRegistry(),
        pathPresent: present(),
        gitWorktreeList: () => [],
        onDiag: (p) => diags.push(p),
      })
      expect(report.repaired).toEqual([]) // 删行不入修复清单
      expect(domain.repos.projects.get('p1')).toBeUndefined() // projects 实体行已删
      expect(domain.repos.workspaces.get(row.id!)).toBeUndefined() // main 关系行已删
      expect(diags).toMatchObject([
        { level: 'warn', event: 'project-reconcile-deleted', projectId: 'p1' },
      ])
    } finally {
      domain.db.close()
    }
  })

  it('main 行 ws_path 目录消失 → 记账提示不删（零修复零清理）', async () => {
    const domain = mem()
    try {
      seedProject(domain, { id: 'p1' })
      seedRow(domain, {
        projectId: 'p1',
        wsPath: 'Z:\\ws\\missing-dir',
        workspaceId: 'ws-1',
      })
      const diags: DiagPayload[] = []
      const report = await reconcileAtStartup({
        projects: domain.repos.projects,
        workspaces: domain.repos.workspaces,
        registry: fakeRegistry([
          { workspaceId: 'ws-1', wsPath: 'Z:\\ws\\missing-dir', title: 't' },
        ]),
        pathPresent: present(),
        gitWorktreeList: () => [],
        onDiag: (p) => diags.push(p),
      })
      expect(report.repaired).toEqual([])
      expect(diags).toMatchObject([
        { level: 'warn', event: 'project-reconcile-degraded' },
      ])
    } finally {
      domain.db.close()
    }
  })

  it('worktree 行：registry 命中而盘上目录消失 → 行保留 + warn（关系表不清理）', async () => {
    const domain = mem()
    try {
      seedProject(domain, { id: 'p1' })
      const vanished = seedRow(domain, {
        projectId: 'p1',
        wsPath: 'Z:\\ws\\missing-dir',
        workspaceId: 'ws-present',
        memberRole: 'worktree',
      })
      const diags: DiagPayload[] = []
      const report = await reconcileAtStartup({
        projects: domain.repos.projects,
        workspaces: domain.repos.workspaces,
        registry: fakeRegistry([
          {
            workspaceId: 'ws-present',
            wsPath: 'Z:\\ws\\missing-dir',
            title: 't',
          },
        ]),
        pathPresent: present(),
        gitWorktreeList: () => [],
        onDiag: (p) => diags.push(p),
      })
      expect(report.repaired).toEqual([])
      expect(domain.repos.workspaces.get(vanished.id!)).toBeInstanceOf(Object)
      expect(diags).toMatchObject([
        { level: 'warn', event: 'project-reconcile-degraded' },
      ])
    } finally {
      domain.db.close()
    }
  })

  it('worktree 行指向已不存在的 workspace 且目录已删 → 标记 cleaned（删成员行，与事件侧同终态），幂等', async () => {
    const domain = mem()
    try {
      seedProject(domain, { id: 'p1' })
      const row = seedRow(domain, {
        projectId: 'p1',
        wsPath: 'Z:\\ws\\wt-deleted',
        workspaceId: 'ws-gone',
        memberRole: 'worktree',
      })
      const diags: DiagPayload[] = []
      const deps: ReconcileDeps = {
        projects: domain.repos.projects,
        workspaces: domain.repos.workspaces,
        registry: fakeRegistry(),
        pathPresent: (p) => p !== 'Z:\\ws\\wt-deleted',
        gitWorktreeList: () => [],
        onDiag: (p) => diags.push(p),
      }
      const report = await reconcileAtStartup(deps)
      // cleaned = 成员关系行删净（与事件侧 diskCleanup completed 同终态）；projects 实体行保留
      expect(report.repaired).toEqual([])
      expect(domain.repos.workspaces.get(row.id!)).toBeUndefined()
      expect(domain.repos.projects.get('p1')).toBeInstanceOf(Object)
      expect(diags).toMatchObject([
        { level: 'info', event: 'project-reconcile-worktree-cleaned' },
      ])
      // 幂等：重入零动作（行已删，无诊断、无修复）
      diags.length = 0
      const report2 = await reconcileAtStartup(deps)
      expect(report2).toEqual({ repaired: [], orphans: [] })
      expect(diags).toEqual([])
    } finally {
      domain.db.close()
    }
  })

  it('worktree 行指向已不存在的 workspace 而目录在场 → 行保留「目录残留」标记（重入可再收敛）', async () => {
    const domain = mem()
    try {
      seedProject(domain, { id: 'p1' })
      const row = seedRow(domain, {
        projectId: 'p1',
        wsPath: 'Z:\\ws\\wt-residual',
        workspaceId: 'ws-gone',
        memberRole: 'worktree',
      })
      const diags: DiagPayload[] = []
      const deps: ReconcileDeps = {
        projects: domain.repos.projects,
        workspaces: domain.repos.workspaces,
        registry: fakeRegistry(),
        pathPresent: () => true,
        gitWorktreeList: () => [],
        onDiag: (p) => diags.push(p),
      }
      const report = await reconcileAtStartup(deps)
      expect(report.repaired).toEqual([])
      expect(domain.repos.workspaces.get(row.id!)).toBeInstanceOf(Object)
      expect(diags).toMatchObject([
        {
          level: 'warn',
          event: 'project-reconcile-degraded',
          message: expect.stringContaining('目录残留'),
        },
      ])
      // 幂等：重入同终态（行保留 + 同一 warn，零修复）
      diags.length = 0
      await reconcileAtStartup(deps)
      expect(domain.repos.workspaces.get(row.id!)).toBeInstanceOf(Object)
      expect(diags).toMatchObject([
        { level: 'warn', event: 'project-reconcile-degraded' },
      ])
    } finally {
      domain.db.close()
    }
  })

  it('registry 有实体而两表无行 → 孤儿只提示不删（orphans 报告）', async () => {
    const domain = mem()
    try {
      const report = await reconcileAtStartup({
        projects: domain.repos.projects,
        workspaces: domain.repos.workspaces,
        registry: fakeRegistry([
          { workspaceId: 'ws-orphan', wsPath: 'Z:\\ws\\orphan', title: 't' },
        ]),
        pathPresent: present(),
        gitWorktreeList: () => [],
      })
      expect(report.orphans).toEqual([
        { workspaceId: 'ws-orphan', wsPath: 'Z:\\ws\\orphan' },
      ])
    } finally {
      domain.db.close()
    }
  })

  it('单项降级：某行 registry.get 抛 → 该行放弃、其余行继续对账', async () => {
    const domain = mem()
    try {
      seedProject(domain, { id: 'p1' })
      seedRow(domain, {
        projectId: 'p1',
        wsPath: 'Z:\\ws\\bad',
        workspaceId: 'ws-poison',
      })
      seedProject(domain, { id: 'p2' })
      const good = seedRow(domain, {
        projectId: 'p2',
        wsPath: 'Z:\\ws\\good',
        workspaceId: 'ws-stale',
      })
      const diags: DiagPayload[] = []
      const report = await reconcileAtStartup({
        projects: domain.repos.projects,
        workspaces: domain.repos.workspaces,
        registry: fakeRegistry(
          [{ workspaceId: 'ws-fresh', wsPath: 'Z:\\ws\\good', title: 't' }],
          {
            failGetFor: 'ws-poison',
          },
        ),
        pathPresent: present(),
        gitWorktreeList: () => [],
        onDiag: (p) => diags.push(p),
      })
      // 毒行单项降级留原引用；好行照常 relink
      expect(domain.repos.workspaces.get(good.id!)!.workspaceId).toBe(
        'ws-fresh',
      )
      expect(report.repaired).toEqual([
        { projectId: 'p2', workspaceId: 'ws-fresh', action: 'relinked' },
      ])
      expect(diags).toMatchObject([
        { level: 'warn', event: 'project-reconcile-item-degraded' },
      ])
    } finally {
      domain.db.close()
    }
  })

  // ── 补存量 worktree 行（knowledge-worktree-multi-checkout §8.8：关系表成为归属正源）──

  it('补存量：git 替身返回清单 → 补 worktree 成员行（ensureWorkspace 懒物化），连跑两次幂等', async () => {
    const domain = mem()
    try {
      seedProject(domain, { id: 'p1' })
      seedRow(domain, {
        projectId: 'p1',
        wsPath: 'Z:\\ws\\ok',
        workspaceId: 'ws-1',
      })
      const registry = fakeRegistry([
        { workspaceId: 'ws-1', wsPath: 'Z:\\ws\\ok', title: 't' },
      ])
      const gitList = () => [
        'Z:\\ws\\ok', // 主检出自身——跳过
        'Z:\\ws\\wt-a',
        'Z:\\ws\\wt-b',
      ]
      const deps: ReconcileDeps = {
        projects: domain.repos.projects,
        workspaces: domain.repos.workspaces,
        registry,
        pathPresent: present(),
        gitWorktreeList: gitList,
      }
      const report = await reconcileAtStartup(deps)
      expect(report.repaired).toEqual([])
      const wtA = domain.repos.workspaces.findByWsPath('Z:\\ws\\wt-a')
      const wtB = domain.repos.workspaces.findByWsPath('Z:\\ws\\wt-b')
      expect(wtA).toMatchObject({
        projectId: 'p1',
        memberRole: 'worktree',
      })
      expect(wtB).toMatchObject({ projectId: 'p1', memberRole: 'worktree' })
      // workspace_id 沿用 ensureWorkspace 懒物化（registry.create find-or-create）
      expect(wtA!.workspaceId).not.toBe('')
      // 幂等：连跑两次——行已补，第二次零新增、零重复
      const report2 = await reconcileAtStartup(deps)
      expect(report2).toEqual({ repaired: [], orphans: [] })
      expect(domain.repos.workspaces.listByProject('p1')).toHaveLength(3)
    } finally {
      domain.db.close()
    }
  })

  it('补存量：git 失败单项降级（warn 留痕）不抛断启动，其余对账照常', async () => {
    const domain = mem()
    try {
      seedProject(domain, { id: 'p1' })
      seedRow(domain, {
        projectId: 'p1',
        wsPath: 'Z:\\ws\\bad',
        workspaceId: 'ws-poison',
      })
      seedProject(domain, { id: 'p2' })
      seedRow(domain, {
        projectId: 'p2',
        wsPath: 'Z:\\ws\\good',
        workspaceId: 'ws-stale',
      })
      const diags: DiagPayload[] = []
      const report = await reconcileAtStartup({
        projects: domain.repos.projects,
        workspaces: domain.repos.workspaces,
        registry: fakeRegistry([
          { workspaceId: 'ws-fresh', wsPath: 'Z:\\ws\\good', title: 't' },
        ]),
        pathPresent: present(),
        gitWorktreeList: () => {
          throw new Error('git boom')
        },
        onDiag: (p) => diags.push(p),
      })
      // git 失败的单项降级不抛断启动：p1/p2 补存量各自降级，p2 relink 照常
      expect(report.repaired).toEqual([
        { projectId: 'p2', workspaceId: 'ws-fresh', action: 'relinked' },
      ])
      expect(diags).toEqual(
        expect.arrayContaining([
          {
            level: 'warn',
            event: 'project-reconcile-item-degraded',
            projectId: 'p1',
            message: expect.stringContaining('补存量 worktree 行单项降级'),
          },
          {
            level: 'warn',
            event: 'project-reconcile-item-degraded',
            projectId: 'p2',
            message: expect.stringContaining('git worktree list 失败'),
          },
        ]),
      )
    } finally {
      domain.db.close()
    }
  })

  it('补存量触发条件：main 行缺席或目录不可达 → 零 git 调用', async () => {
    const domain = mem()
    try {
      // 项目 p1 无 main 行；项目 p2 main 行目录不可达
      seedProject(domain, { id: 'p1' })
      seedProject(domain, { id: 'p2' })
      seedRow(domain, {
        projectId: 'p2',
        wsPath: 'Z:\\ws\\missing-dir',
        workspaceId: 'ws-2',
      })
      let calls = 0
      const report = await reconcileAtStartup({
        projects: domain.repos.projects,
        workspaces: domain.repos.workspaces,
        registry: fakeRegistry([
          {
            workspaceId: 'ws-2',
            wsPath: 'Z:\\ws\\missing-dir',
            title: 't',
          },
        ]),
        pathPresent: present(),
        gitWorktreeList: () => {
          calls += 1
          return []
        },
      })
      expect(calls).toBe(0)
      expect(report).toEqual({ repaired: [], orphans: [] })
    } finally {
      domain.db.close()
    }
  })

  it('补存量：ensureWorkspace（registry.create）失败 fail-soft——行仍落，workspace_id 置空', async () => {
    const domain = mem()
    try {
      seedProject(domain, { id: 'p1' })
      seedRow(domain, {
        projectId: 'p1',
        wsPath: 'Z:\\ws\\ok',
        workspaceId: 'ws-1',
      })
      const registry = fakeRegistry([
        { workspaceId: 'ws-1', wsPath: 'Z:\\ws\\ok', title: 't' },
      ])
      registry.create = async () => {
        throw new Error('ensureWorkspace boom')
      }
      await reconcileAtStartup({
        projects: domain.repos.projects,
        workspaces: domain.repos.workspaces,
        registry,
        pathPresent: present(),
        gitWorktreeList: () => ['Z:\\ws\\wt-a'],
        onDiag: () => {},
      })
      const row = domain.repos.workspaces.findByWsPath('Z:\\ws\\wt-a')
      expect(row).toMatchObject({
        projectId: 'p1',
        memberRole: 'worktree',
        workspaceId: '',
      })
    } finally {
      domain.db.close()
    }
  })

  it('整体降级：registry.list 抛（孤儿扫描面）→ error 记账、永不抛断启动', async () => {
    const domain = mem()
    try {
      seedProject(domain, { id: 'p1' })
      seedRow(domain, {
        projectId: 'p1',
        wsPath: 'Z:\\ws\\ok',
        workspaceId: 'ws-1',
      })
      const diags: DiagPayload[] = []
      const report = await reconcileAtStartup({
        projects: domain.repos.projects,
        workspaces: domain.repos.workspaces,
        registry: fakeRegistry(
          [{ workspaceId: 'ws-1', wsPath: 'Z:\\ws\\ok', title: 't' }],
          { failList: true },
        ),
        pathPresent: present(),
        gitWorktreeList: () => [],
        onDiag: (p) => diags.push(p),
      })
      expect(report).toEqual({ repaired: [], orphans: [] })
      expect(diags).toMatchObject([
        { level: 'error', event: 'project-reconcile-degraded' },
      ])
    } finally {
      domain.db.close()
    }
  })
})
