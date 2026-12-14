// 官方改名双向同步（快照基线 + 回声双门）集成测试（sidebar-official Goal 4 B10/B11，
// test-strategy §2e 三条）——组合根在测试侧组装真实同步模块（workspace-follow handler
// + 真 mem 库 projects/workspaces 仓储）+ fake 官方面（registry list()/setTitle 面 +
// cordis on 缝总线，接口级 fake——集成层合法）。替身只落测试树。
import { describe, expect, it, vi } from 'vitest'
import {
  PROJECT_DB_PREFIX,
  openDomainDb,
  type DomainDb,
} from '../db/connection.js'
import type { ProjectRow, WorkspaceRow } from '../db/row-types.js'
import {
  attachWorkspaceFollow,
  createRenameFollowState,
  primeRenameSnapshot,
  type DomainChangedEvent,
  type FollowRegistryFace,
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

/** 官方 put 载荷（table 'workspaces'——value = WorkspaceRecord {path,title,sessionIds,...} 窄切片）。 */
function putEvent(workspaceId: string, title: string): DomainChangedEvent {
  return {
    domain: 'workspace',
    table: 'workspaces',
    key: workspaceId,
    operation: 'put',
    value: {
      path: 'Z:\\ws\\x',
      title,
      sessionIds: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  }
}

/** cordis on 缝总线 fake（契约测试 captureOn 同形）+ fake registry（list/setTitle 面）。 */
function officialFakes(entries: Map<string, string>) {
  let handler: ((change: DomainChangedEvent) => void) | undefined
  const bus = {
    on: (_event: string, h: (change: DomainChangedEvent) => void) => {
      handler = h
      return () => {
        handler = undefined
      }
    },
    feed: (change: DomainChangedEvent): void => handler?.(change),
  }
  const registry: FollowRegistryFace & {
    setTitle(workspaceId: string, title: string): void
  } = {
    list: async () =>
      [...entries].map(([workspaceId, title]) => ({ workspaceId, title })),
    setTitle: (workspaceId, title) => {
      entries.set(workspaceId, title)
    },
  }
  return { bus, registry }
}

interface Rig {
  readonly db: DomainDb
  readonly deps: WorkspaceFollowDeps
  readonly feed: (change: DomainChangedEvent) => void
  readonly registry: ReturnType<typeof officialFakes>['registry']
  readonly diag: ReturnType<typeof vi.fn>
  updateTitleCalls: number
}

/** 集成组合根：真 mem 库 + fake 官方面 + 显式快照状态（订阅建立时点 prime）。 */
async function rigOf(
  entries: Map<string, string>,
  projectTitle: string,
): Promise<Rig> {
  const db = mem()
  const project = projectRow({ title: projectTitle })
  db.repos.workspaces.insertProjectWithMain(
    project,
    workspaceRow(project.id, 'ws-rn'),
  )
  const { bus, registry } = officialFakes(entries)
  const diag = vi.fn()
  const deps: WorkspaceFollowDeps = {
    projects: db.repos.projects,
    workspaces: db.repos.workspaces,
    onDiag: diag,
    registry: () => registry,
  }
  const rig: Rig = {
    db,
    deps,
    feed: bus.feed,
    registry,
    diag,
    updateTitleCalls: 0,
  }
  // 直写 SQL 计数（走 updateTitle 单点——回写唯一入口）
  const realUpdateTitle = deps.projects.updateTitle.bind(deps.projects)
  deps.projects.updateTitle = (id, title, updatedAt): void => {
    rig.updateTitleCalls += 1
    realUpdateTitle(id, title, updatedAt)
  }
  // 订阅建立：快照基线 = registry.list() 全量（生产由 attachWorkspaceFollow 自动 prime——
  // 显式状态缝下由组合根按同一时点驱动）
  const state = createRenameFollowState()
  await primeRenameSnapshot(deps, state)
  expect(typeof attachWorkspaceFollow(bus, deps, state)).toBe('function')
  return rig
}

describe('官方改名双向同步（快照基线 + 回声双门）集成', () => {
  it('首启快照为空不误写：put title=快照基线（A）→ 零 SQL 回写、零回写诊断', async () => {
    const rig = await rigOf(new Map([['ws-rn', 'A']]), 'A')
    rig.feed(putEvent('ws-rn', 'A'))
    expect(rig.updateTitleCalls).toBe(0)
    expect(
      rig.db.repos.projects.list({ includeArchived: true })[0]!.title,
    ).toBe('A')
    expect(rig.diag).not.toHaveBeenCalled()
  })

  it('alignWorkspaceTitle 回声不回写：门 2 拦截（title=projects.name）→ 零回写 + 快照自愈', async () => {
    const entries = new Map([['ws-rn', 'A']])
    const rig = await rigOf(entries, 'A')
    // forge 侧经既有单向链改 title B（alignWorkspaceTitle 同径——registry.setTitle 落 B，
    // projects.name 门 2 前已同步为 B；事件侧快照仍持陈旧基线 A）
    rig.registry.setTitle('ws-rn', 'B')
    rig.deps.projects.updateTitle(
      rig.db.repos.projects.list({ includeArchived: true })[0]!.id,
      'B',
      '2026-01-02T00:00:00.000Z',
    )
    rig.updateTitleCalls = 0
    // 官方 put 回声（title=B = projects.name）→ 双门第二门拦截，零回写
    rig.feed(putEvent('ws-rn', 'B'))
    expect(rig.updateTitleCalls).toBe(0)
    expect(
      rig.db.repos.projects.list({ includeArchived: true })[0]!.title,
    ).toBe('B')
    // 零回写诊断（回声不是善后动作）
    expect(rig.diag).not.toHaveBeenCalled()
    // 快照自愈为 B（陈旧基线被回声纠正——后续同值 put 不再过门 1）
    rig.updateTitleCalls = 0
    rig.feed(putEvent('ws-rn', 'B'))
    expect(rig.updateTitleCalls).toBe(0)
  })

  it('真实官方改名回写一次：title=C ≠快照 ≠name → 直写 SQL 恰一次 + 快照同步 C', async () => {
    const entries = new Map([['ws-rn', 'A']])
    const rig = await rigOf(entries, 'A')
    const projectId = rig.db.repos.projects.list({ includeArchived: true })[0]!
      .id
    // 真实官方改名：registry.setTitle（只改显示名不动目录）→ put 事件 title=C
    rig.registry.setTitle('ws-rn', 'C')
    rig.feed(putEvent('ws-rn', 'C'))
    // 直写 SQL 回写恰一次、projects.name===C
    expect(rig.updateTitleCalls).toBe(1)
    expect(rig.db.repos.projects.get(projectId)!.title).toBe('C')
    // 回写路径 emitDiag 留痕（info 级 rename 事件——善后链可观测）
    expect(rig.diag).toHaveBeenCalledTimes(1)
    expect(rig.diag.mock.calls[0]![0]!.level).toBe('info')
    expect(rig.diag.mock.calls[0]![0]!.event).toBe('workspace-follow-rename')
    expect(rig.diag.mock.calls[0]![0]!.message).toContain('C')
    // 自持快照同步为 C——同值 put 重放零二次回写
    rig.feed(putEvent('ws-rn', 'C'))
    expect(rig.updateTitleCalls).toBe(1)
    expect(rig.diag).toHaveBeenCalledTimes(1)
  })
})
