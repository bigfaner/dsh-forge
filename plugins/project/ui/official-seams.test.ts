// official-seams 单测（官方缝注册面）：五面注册行 pin（chip 行 /
// overlay 双行 / Bug 台账 tab 两段 / @ Bug source）+ 接线面 pin（bugs.list RPC 递达 ·
// 状态面包屑 drill 切口径 · bug 图标件 · openReference 路由）+ 页内全局缝发布/摘除。
// 组件本体形状 pin（BugPreview/chip/seal overlay）归各自组件测试树；此树承担注册面。
// @vitest-environment happy-dom（页内全局缝 window 锚——publishBugChipRestorer 消费 window）
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { ComponentType } from 'react'
import type { IconProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type {
  IWorkspaces,
  WorkspaceSnapshot,
  WorkspaceView,
  WorkspaceId,
} from '@deepseek-ai/dsh-api-workspace-controller/client'
import type {
  ISidebarRight,
  SidebarRightTabDefinition,
} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {
  KeyedSectionComponent,
  KeyedSectionRegisterOptions,
  SectionSlotsFace,
} from '@dsh-forge/lib-ui/keyed-section-component'
import type { BugCard, ListBugsQuery } from '@dsh-forge/lib-api/dto/bugs'
import type { ProjectSummary } from '@dsh-forge/lib-api/dto/project'
import {
  BUG_CHIP_RESTORE_ENTRY_ID,
  BUG_TAB_KIND,
  CONVERSATION_INPUT_OVERLAY_SLOT,
  SEAL_NOTICE_ENTRY_ID,
  SESSION_HEADER_ACTIONS_SLOT,
  SIDEBAR_RIGHT_PANE_TAB_SLOT,
  WORKTREE_CHIP_ENTRY_ID,
  WORKTREE_CHIP_ORDER,
  bugAddressOf,
  bugIdOfAddress,
  bugSourceCacheOf,
  buildBugReferenceSource,
  bugProjectsFromRows,
  type BugProjectRowInput,
  bugProjectIdOf,
  registerOfficialSeamFaces,
  revokeOfficialSeamGlobals,
  FORGE_BUG_SOURCE_NAME,
  FORGE_BUG_SOURCE_ORDER,
  type BugSourceWithOpenReference,
} from './official-seams.js'
import {
  ForgeBugPreview,
  DSWF_BUG_ADDRESS_PREFIX,
  DSWF_BUG_TAB_KIND,
} from './bug-refs/BugPreview.js'
import { ForgeBugGlyph } from './bug-refs/BugGlyph.js'
import { ForgeSessionWorktreeChip } from './session-badge/chip.js'
import { ForgeWorktreeSealOverlay } from './session-badge/seal-notice.js'
import { ForgeBugChipRestoreOverlay } from './bug-refs/ChipRestoreOverlay.js'
import type { ForgeRpcClient } from './rpc.js'
import { rpcClientStub } from '../tests/support/rpc-face-stubs.js'

// ── fake 官方面 ──

interface RegisterRow {
  key: string
  options: KeyedSectionRegisterOptions
  component: KeyedSectionComponent
}

function fakeSlots(): {
  injected: string[]
  rows: RegisterRow[]
  slots: SectionSlotsFace
} {
  const injected: string[] = []
  const rows: RegisterRow[] = []
  const slots: SectionSlotsFace = {
    inject: (key, cb) => {
      injected.push(key)
      const dispose = cb()
      return () => dispose?.()
    },
    register: (options, component) => {
      rows.push({ key: options.name, options, component })
      return () => {}
    },
  }
  return { injected, rows, slots }
}

interface TabsState {
  calls: SidebarRightTabDefinition[]
  disposed: string[]
}

interface SeamServiceFakes {
  sidebarRightTabs: {
    register(definition: SidebarRightTabDefinition): () => void
  }
  sidebarRight: Pick<ISidebarRight, 'openResource'>
  workspaces: Pick<IWorkspaces, 'list'>
  sessions: Pick<ISessions, 'binding'>
  inputTriggers: {
    registerSource(src: BugSourceWithOpenReference): () => void
  }
}

function fakeCtx(options?: {
  tabs?: TabsState
  inputTriggers?: SeamServiceFakes['inputTriggers']
}): Context & { registered: BugSourceWithOpenReference[]; tabs: TabsState } {
  const tabs: TabsState = options?.tabs ?? { calls: [], disposed: [] }
  const registered: BugSourceWithOpenReference[] = []
  const inputTriggers: SeamServiceFakes['inputTriggers'] =
    options?.inputTriggers ?? {
      registerSource: (src) => {
        registered.push(src)
        return () => {
          tabs.disposed.push('input-triggers')
        }
      },
    }
  const fakes: SeamServiceFakes = {
    sidebarRightTabs: {
      register: (definition) => {
        tabs.calls.push(definition)
        return () => {
          tabs.disposed.push(definition.id)
        }
      },
    },
    sidebarRight: { openResource: vi.fn() },
    workspaces: workspaceSourceOf([{ w: 'w1', sessions: ['s1'] }]),
    sessions: { binding: () => undefined },
    inputTriggers,
  }
  function fakeGet(
    name: keyof SeamServiceFakes,
  ): SeamServiceFakes[keyof SeamServiceFakes] | undefined
  function fakeGet(name: string): undefined
  function fakeGet(
    name: string,
  ): SeamServiceFakes[keyof SeamServiceFakes] | undefined {
    return fakes[name as keyof SeamServiceFakes]
  }
  const ctx = Object.assign(new Context(), {
    get: fakeGet,
    effect(factory: () => (() => void) | undefined): undefined {
      factory()
      return undefined
    },
    registered,
    tabs,
  })
  return ctx
}

function workspaceViewOf(row: {
  w: string
  sessions: string[]
}): WorkspaceView {
  return {
    workspaceId: row.w as WorkspaceId,
    path: `/ws/${row.w}`,
    title: row.w,
    sessionIds: row.sessions.map((s) => s as SessionId),
    createdAt: '2026-10-14T00:00:00.000Z',
    updatedAt: '2026-10-14T00:00:00.000Z',
  }
}

function workspaceSourceOf(
  rows: Array<{ w: string; sessions: string[] }>,
): Pick<IWorkspaces, 'list'> {
  return {
    list: {
      getSnapshot: () => workspaceSnapshotOf(rows),
      subscribe: () => () => {},
    },
  }
}

function workspaceSnapshotOf(
  rows: Array<{ w: string; sessions: string[] }>,
): WorkspaceSnapshot {
  return {
    items: rows.map(workspaceViewOf),
    archivedSessionIds: [],
    pinnedSessionIds: [],
    state: 'idle',
    phase: 'ready',
    error: null,
  }
}

/** 页内 dshForge 传输替身（legacy 通道——现状装配不走此缝，保留摘除面 pin） */
interface DshForgeBridge {
  invoke(channel: string, payload?: ListBugsQuery): Promise<ForgeInvokeEnvelope>
}

type ForgeInvokeEnvelope =
  | { ok: true; data: readonly (BugCard | ProjectSummary)[] }
  | { ok: false; error: { code: string; message: string } }

function stubTransport(
  routes: Record<
    string,
    (payload: ListBugsQuery | undefined) => ForgeInvokeEnvelope
  >,
): {
  calls: Array<{ channel: string; payload?: ListBugsQuery }>
  unstub: () => void
} {
  const calls: Array<{ channel: string; payload?: ListBugsQuery }> = []
  const dshForge = globalThis as { dshForge?: DshForgeBridge }
  dshForge.dshForge = {
    invoke: (channel, payload) => {
      calls.push({ channel, payload })
      const route = routes[channel]
      return Promise.resolve(
        route === undefined
          ? { ok: false, error: { code: 'NO_ROUTE', message: 'no route' } }
          : route(payload),
      )
    },
  }
  return {
    calls,
    unstub: () => {
      delete dshForge.dshForge
    },
  }
}

/** Typert face 替身（复测——makeRpc 接线；bugs.list 载荷捕获） */
function rpcFactoryFake(routes: {
  projects?: ProjectSummary[]
  bugs?: (q: ListBugsQuery) => BugCard[] | Promise<BugCard[]>
}): { factory: () => ForgeRpcClient; calls: ListBugsQuery[] } {
  const calls: ListBugsQuery[] = []
  const factory = (): ForgeRpcClient =>
    rpcClientStub({
      projects: { list: async () => routes.projects ?? [] },
      bugs: {
        list: async (q) => {
          calls.push(q)
          const route = routes.bugs
          return route === undefined ? [] : await route(q)
        },
      },
    })
  return { factory, calls }
}

const FIXTURE_PROJECTS: ProjectSummary[] = [
  {
    id: 'p1',
    workspaceId: 'w1',
    name: 'p1',
    wsPath: '/ws/p1',
    archived: false,
  },
  {
    id: 'p2',
    workspaceId: 'w2',
    name: 'p2',
    wsPath: '/ws/p2',
    archived: false,
  },
]
const FIXTURE_NOW = '2026-10-14T00:00:00.000Z'
const FIXTURE_BUGS: BugCard[] = [
  {
    bugId: 'b-2',
    summary: '已修一条',
    bugStatus: 'fixed',
    bugDesc: 'd',
    triggerDesc: 't',
    expected: 'e',
    actual: 'a',
    reporter: 'r',
    createdAt: FIXTURE_NOW,
    updatedAt: FIXTURE_NOW,
  },
  {
    bugId: 'b-1',
    summary: '在修一条',
    bugStatus: 'open',
    bugDesc: 'd',
    triggerDesc: 't',
    expected: 'e',
    actual: 'a',
    reporter: 'r',
    createdAt: FIXTURE_NOW,
    updatedAt: FIXTURE_NOW,
  },
]
const SIGNAL = new AbortController().signal

async function flush(): Promise<void> {
  for (let i = 0; i < 6; i += 1)
    await new Promise((resolve) => setTimeout(resolve, 0))
}

afterEach(() => {
  delete (globalThis as { dshForge?: DshForgeBridge }).dshForge
  revokeOfficialSeamGlobals()
})

// ── 五面注册行 pin ──

describe('registerOfficialSeamFaces（fix-13 迁移面——五面注册行）', () => {
  it(
    '①-③ 声明缝 + 行形状 pin：chip id ' +
      WORKTREE_CHIP_ENTRY_ID +
      ' / overlay 双行 seal + chip-restore（list 槽必带 id）',
    () => {
      const slots = fakeSlots()
      const seams = registerOfficialSeamFaces(fakeCtx(), slots.slots)
      expect(seams.registered).toEqual(
        expect.arrayContaining([
          WORKTREE_CHIP_ENTRY_ID,
          SEAL_NOTICE_ENTRY_ID,
          BUG_CHIP_RESTORE_ENTRY_ID,
          BUG_TAB_KIND,
          FORGE_BUG_SOURCE_NAME,
        ]),
      )
      const chip = slots.rows.find((r) => r.key === SESSION_HEADER_ACTIONS_SLOT)
      expect(chip).toBeInstanceOf(Object)
      expect(chip!.options.id).toBe(WORKTREE_CHIP_ENTRY_ID)
      expect(chip!.options.order).toBe(WORKTREE_CHIP_ORDER)
      expect(chip!.component).toBe(ForgeSessionWorktreeChip)
      const overlayRows = slots.rows.filter(
        (r) => r.key === CONVERSATION_INPUT_OVERLAY_SLOT,
      )
      expect(overlayRows).toHaveLength(2)
      expect(overlayRows[0]!.options.id).toBe(SEAL_NOTICE_ENTRY_ID)
      expect(overlayRows[0]!.component).toBe(ForgeWorktreeSealOverlay)
      expect(overlayRows[1]!.options.id).toBe(BUG_CHIP_RESTORE_ENTRY_ID)
      expect(overlayRows[1]!.component).toBe(ForgeBugChipRestoreOverlay)
    },
  )

  it('④ Bug 台账 tab 两段：类型定义（multiple + patterns + canOpen + 标题）+ keyed body（组件 = ForgeBugPreview）；字面量同源 pin ↔ BugPreview 镜像', () => {
    const slots = fakeSlots()
    const ctx = fakeCtx()
    registerOfficialSeamFaces(ctx, slots.slots)
    expect(ctx.tabs.calls).toHaveLength(1)
    const bugType = ctx.tabs.calls[0]!
    expect(bugType.id).toBe(BUG_TAB_KIND)
    expect(bugType.kind).toBe(BUG_TAB_KIND)
    expect(bugType.multiple).toBe(true)
    expect(bugType.patterns).toEqual([`dsh-resource://dswf-bug/**`])
    expect(bugType.canOpen!(bugAddressOf('p1', 'b-42'))).toBe(true)
    expect(bugType.canOpen!('dsh-resource://dswf-doc/p1/a.md')).toBe(false)
    expect(bugType.title!(bugAddressOf('p1', 'b-42'))).toBe('Bug b-42')
    expect(bugType.title!('dsh-resource://dswf-bug/')).toBe('Bug 台账')
    // 字面量同源 pin（注册面常量 ↔ BugPreview.tsx 正本——bundle 自含不经 import）
    expect(BUG_TAB_KIND).toBe(DSWF_BUG_TAB_KIND)
    expect(bugAddressOf('p1', 'b-42')).toBe(
      `dsh-resource://${DSWF_BUG_TAB_KIND}/p1/b-42`,
    )
    expect(DSWF_BUG_ADDRESS_PREFIX).toBe('dsh-resource://dswf-bug/')
    expect(bugIdOfAddress('dsh-resource://dswf-bug/p1/')).toBeUndefined()
    // keyed body
    const body = slots.rows.find((r) => r.key === SIDEBAR_RIGHT_PANE_TAB_SLOT)
    expect(body).toBeInstanceOf(Object)
    expect(body!.options.key).toBe(BUG_TAB_KIND)
    expect(body!.component).toBe(ForgeBugPreview)
  })

  it('⑤ @ Bug source：ctx.get(inputTriggers) 恰挂一 source——trigger @ / name dswf-bug / order 30 / 方法面在位 / lexicon 缺席；页内全局缝双发布（chip 重建 + source 缓存）', () => {
    const slots = fakeSlots()
    const ctx = fakeCtx()
    const transport = stubTransport({
      'forge:projects/list': () => ({ ok: true, data: [] }),
      'forge:bugs/list': () => ({ ok: true, data: [] }),
    })
    registerOfficialSeamFaces(ctx, slots.slots)
    expect(ctx.registered).toHaveLength(1)
    const source = ctx.registered[0]!
    const raw = source as BugSourceWithOpenReference & {
      readonly lexicon?: never
      readonly subscribeLexicon?: never
    }
    expect(source.trigger).toBe('@')
    expect(source.name).toBe(FORGE_BUG_SOURCE_NAME)
    expect(source.order).toBe(FORGE_BUG_SOURCE_ORDER)
    expect(source.order).toBe(30)
    expect(typeof source.candidates).toBe('function')
    expect(typeof source.header).toBe('function')
    expect(typeof source.onPick).toBe('function')
    expect(typeof source.openReference).toBe('function')
    expect(raw.lexicon).toBeUndefined()
    expect(raw.subscribeLexicon).toBeUndefined()
    // 页内全局缝：chip 重建闭包 + source 快照缓存（壳侧  快速路径跨 bundle 消费）
    expect(
      typeof (globalThis as { __DSH_FORGE_BUG_CHIP_RESTORE__?: never })
        .__DSH_FORGE_BUG_CHIP_RESTORE__,
    ).toBe('function')
    expect(bugSourceCacheOf()?.cacheBugSnapshot).toBeTypeOf('function')
    void transport
  })

  it('fail-soft：inputTriggers 缺席 / registerSource throw / 官方服务缺席——不炸不注册其余面不受累', () => {
    const a = fakeSlots()
    const ctxA = fakeCtx({ inputTriggers: undefined })
    expect(() => registerOfficialSeamFaces(ctxA, a.slots)).not.toThrow()
    expect(
      a.rows.find((r) => r.key === SESSION_HEADER_ACTIONS_SLOT),
    ).toBeInstanceOf(Object) // 其余面不受累
    const b = fakeSlots()
    const ctxB = fakeCtx({
      inputTriggers: {
        registerSource: () => {
          throw new Error('duplicate trigger/name')
        },
      },
    })
    expect(() => registerOfficialSeamFaces(ctxB, b.slots)).not.toThrow()
    const missing = fakeSlots()
    const ctxMissing = Object.assign(new Context(), {
      get(name: string): undefined {
        void name
        return undefined
      },
      effect(factory: () => (() => void) | undefined): undefined {
        factory()
        return undefined
      },
    })
    const seams = registerOfficialSeamFaces(ctxMissing, missing.slots)
    expect(seams.registered).not.toContain(FORGE_BUG_SOURCE_NAME)
    expect(seams.registered).not.toContain(BUG_TAB_KIND)
  })

  it('revokeOfficialSeamGlobals：页内全局摘除（死闭包不残留）', () => {
    const slots = fakeSlots()
    stubTransport({})
    registerOfficialSeamFaces(fakeCtx(), slots.slots)
    expect(bugSourceCacheOf()).toBeInstanceOf(Object)
    revokeOfficialSeamGlobals()
    expect(bugSourceCacheOf()).toBeUndefined()
    expect(
      (globalThis as { __DSH_FORGE_BUG_CHIP_RESTORE__?: never })
        .__DSH_FORGE_BUG_CHIP_RESTORE__,
    ).toBeUndefined()
  })
})

// ── 接线面 pin（buildBugReferenceSource——自壳侧 plugin.ts 逐字迁移） ──

describe('buildBugReferenceSource 接线面（composer-bug-reference 1.2/1.3）', () => {
  function wiringSource(
    routes: {
      projects?: ProjectSummary[]
      bugs?: (q: ListBugsQuery) => BugCard[] | Promise<BugCard[]>
    },
    overrides?: { bugIcon?: ComponentType<IconProps> },
  ) {
    const rpc = rpcFactoryFake(routes)
    const source = buildBugReferenceSource({
      workspaces: workspaceSourceOf([{ w: 'w1', sessions: ['s1'] }]),
      sidebarRight: { openResource: vi.fn() },
      makeRpc: rpc.factory,
      ...overrides,
    })
    source.warm({ sessionId: '' }) // 登记期预热等价（projects 缓存就绪——锚定解析前提）
    return { source, rpc }
  }

  it('candidates 递达 bugs.list：projectId 沿会话↔workspace 绑定锚解析，query 透传 search，open 优先排序', async () => {
    const { source, rpc } = wiringSource({
      projects: FIXTURE_PROJECTS,
      bugs: (q) =>
        FIXTURE_BUGS.filter((b) => b.summary.includes(q.search ?? '')),
    })
    await flush()
    const rows = await source.candidates(
      { sessionId: 's1' },
      { query: '在修', position: 'inline', drilled: false, signal: SIGNAL },
    )
    expect(rows.map((r) => r.name)).toEqual(['b-1'])
    expect(
      rpc.calls.some(
        (c) =>
          JSON.stringify(c) ===
          JSON.stringify({ projectId: 'p1', search: '在修' }),
      ),
    ).toBe(true)
  })

  it('状态面包屑：header 五 crumb；drill 切口径后 candidates 以 status 入参重拉', async () => {
    const { source } = wiringSource({
      projects: FIXTURE_PROJECTS,
      bugs: (q) => {
        const status = q.status
        return status === undefined
          ? FIXTURE_BUGS
          : FIXTURE_BUGS.filter((b) => status.includes(b.bugStatus))
      },
    })
    await flush()
    const crumbs = source.header!(
      { sessionId: 's1' },
      { query: '', drilled: false },
    )!
    expect(crumbs.map((c) => c.label)).toEqual([
      '全部',
      'open',
      'fixed',
      'unresolved',
      'closed',
    ])
    expect(source.bugStatusScope()).toBe('all')
    const outcome = source.onPick({
      candidate: {
        name: 'scope:fixed',
        value: crumbs.find((c) => c.label === 'fixed')!.value,
      },
      session: { sessionId: 's1' },
      position: 'inline',
      via: 'menu',
      action: 'drill',
    })
    expect(outcome).toBe('handled')
    expect(source.bugStatusScope()).toBe('fixed')
    const rows = await source.candidates(
      { sessionId: 's1' },
      { query: '', position: 'leading', drilled: true, signal: SIGNAL },
    )
    expect(rows.map((r) => r.name)).toEqual(['b-2'])
  })

  it('fail-soft：quoted=true 空候选；forge remote face 缺席 → 零候选不抛', async () => {
    const withRoutes = wiringSource({
      projects: FIXTURE_PROJECTS,
      bugs: () => FIXTURE_BUGS,
    })
    await flush()
    const quoted = await withRoutes.source.candidates(
      { sessionId: 's1' },
      {
        query: '任意',
        quoted: true,
        position: 'inline',
        drilled: false,
        signal: SIGNAL,
      },
    )
    expect(quoted).toEqual([])
    const noTransport = buildBugReferenceSource({
      workspaces: workspaceSourceOf([]),
      sidebarRight: { openResource: vi.fn() },
      makeRpc: () => undefined,
    })
    const rows = await noTransport.candidates(
      { sessionId: 's1' },
      { query: '', position: 'inline', drilled: false, signal: SIGNAL },
    )
    expect(rows).toEqual([])
  })

  it('bug 图标件：deps.bugIcon 递达 → 候选行 icon；缺席 → 行零 icon 键', async () => {
    const withGlyph = wiringSource(
      { projects: [FIXTURE_PROJECTS[0]!], bugs: () => FIXTURE_BUGS },
      { bugIcon: ForgeBugGlyph },
    )
    await flush()
    const rows = await withGlyph.source.candidates(
      { sessionId: 's1' },
      { query: '', position: 'inline', drilled: false, signal: SIGNAL },
    )
    expect(rows).toHaveLength(2)
    expect(
      rows.every(
        (r) =>
          (
            r as (typeof rows)[number] & {
              readonly icon?: ComponentType<IconProps>
            }
          ).icon === ForgeBugGlyph,
      ),
    ).toBe(true)
    const noGlyph = buildBugReferenceSource({
      workspaces: workspaceSourceOf([{ w: 'w1', sessions: ['s1'] }]),
      sidebarRight: { openResource: vi.fn() },
      makeRpc: rpcFactoryFake({ projects: [], bugs: () => [] }).factory,
    })
    await flush()
    const bare = await noGlyph.candidates(
      { sessionId: 's1' },
      { query: '', position: 'inline', drilled: false, signal: SIGNAL },
    )
    expect(bare.every((r) => !('icon' in r))).toBe(true)
  })

  it('warm：scope 出生预热——projects.list 先落缓存随后 bugs.list 预取（锚定项目口径）', async () => {
    const { source, rpc } = wiringSource({
      projects: [{ ...FIXTURE_PROJECTS[0]!, id: 'p9', workspaceId: 'w9' }],
      bugs: () => [],
    })
    source.warm({ sessionId: 's9' })
    await flush()
    expect(
      rpc.calls.some(
        (c) => JSON.stringify(c) === JSON.stringify({ projectId: 'p9' }),
      ),
    ).toBe(true)
  })

  it('openReference（1.3）：bug ref → sidebarRight.openResource 开台账 pane → true；非 bug 引用 → false；官方面抛错 → false', async () => {
    const openResource = vi.fn()
    const { factory } = rpcFactoryFake({
      projects: [FIXTURE_PROJECTS[0]!],
      bugs: () => FIXTURE_BUGS,
    })
    const source = buildBugReferenceSource({
      workspaces: workspaceSourceOf([{ w: 'w1', sessions: ['s1'] }]),
      sidebarRight: { openResource },
      makeRpc: factory,
    })
    source.warm({ sessionId: '' }) // 登记期预热（openReference 会话锚解析前提）
    await flush()
    expect(source.openReference({ sessionId: 's1' }, { ref: 'bug:b-42' })).toBe(
      true,
    )
    expect(openResource).toHaveBeenCalledWith(
      'dsh-resource://dswf-bug/p1/b-42',
      { kind: BUG_TAB_KIND },
    )
    expect(
      source.openReference({ sessionId: 's1' }, { ref: 'file:src/a.ts' }),
    ).toBe(false)
    expect(source.openReference({ sessionId: 's1' }, { ref: '' })).toBe(false)
    expect(openResource).toHaveBeenCalledTimes(1)
    openResource.mockImplementationOnce(() => {
      throw new Error('no active pane')
    })
    expect(source.openReference({ sessionId: 's1' }, { ref: 'bug:b-42' })).toBe(
      false,
    )
  })

  it('纯函数 pin：bugProjectsFromRows 行集正规化 + bugProjectIdOf 锚定/唯一兜底', () => {
    const rows: readonly BugProjectRowInput[] = [
      { id: 'p1', workspaceId: 'w1' },
      { id: 'x' },
      null,
      'junk',
    ]
    expect(bugProjectsFromRows(rows)).toEqual([{ id: 'p1', workspaceId: 'w1' }])
    expect(bugProjectsFromRows('junk')).toEqual([])
    const projects = [
      { id: 'p1', workspaceId: 'w1' },
      { id: 'p2', workspaceId: 'w2' },
    ]
    expect(
      bugProjectIdOf(
        's1',
        workspaceSnapshotOf([{ w: 'w2', sessions: ['s1'] }]),
        projects,
      ),
    ).toBe('p2')
    expect(
      bugProjectIdOf('s-none', workspaceSnapshotOf([]), [
        { id: 'p1', workspaceId: 'w1' },
      ]),
    ).toBe('p1')
    expect(bugProjectIdOf('s-none', undefined, projects)).toBeUndefined()
  })
})
