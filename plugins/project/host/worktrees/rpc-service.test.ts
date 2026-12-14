// forge:worktree/* 域单测（worktree-domain-migration 1.1——自 host ipc/worktree-rpc.test.ts 随迁）：
//   · createWorktreeRpcService——forge/worktree-bind 留痕（session/created append / 惰性补写 /
//     fail-soft 诊断）+ 封存判定快照（在场性比对）/ 非 git 零清单 + 流程 A workspace 前移创建；
//   · interceptSessionSends——assertSendable 接入发送链（封存拒绝 + 明确错误；
//     未绑定/未封存放行；判读异常 fail-open）。
// ops 真机 git 面归独立模式走查（1.8 e2e 记录）——本文件全 fake 注入；例外 = 文末
// project-git-read-caching 1.3 清单缓存接线用例（临时 git 仓 fixture，随用例清理）。
// registerWorktreeChannels（main 侧 ipc 注册）属 host wiring——用例留 apps/host 侧。
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import type {
  WorktreeListRequest,
  WorktreeSealRequest,
} from '@dsh-forge/lib-api/dto/worktree'
import type {
  SessionAccess,
  SessionHandle,
} from '@deepseek-ai/dsh-session-persistence'
import type {
  SessionPromptRequest,
  SessionRequestId,
} from '@deepseek-ai/dsh-api-session-controller'
import type { Workspace, WorkspaceId } from '@deepseek-ai/dsh-workspace'
import {
  SESSION_FORMAT_VERSION,
  Session,
  SessionId,
  SessionLogOffset,
  SessionSeq,
  type SessionEvent,
  type SessionEventInput,
  type SessionEventMap,
  type SessionEventType,
  type SessionHeader,
  type SurfaceEventType,
  type SurfaceIntent,
} from '@deepseek-ai/dsh-session'
import { SessionSealedError } from './seal-guard.js'
import {
  createWorktreeRpcService,
  invalidateResolveCaches,
  type LiveSessionFace,
  type SessionControllerFace,
  type SessionPersistenceFace,
  type WorkspaceRegistryFace,
} from './service.js'
import { defaultEnsureDirAcl } from './git-client.js'
import { interceptSessionSends } from './send-guard.js'
import {
  closeAllWorktreeListWatchers,
  invalidateWorktreeList,
} from './git-read-cache.js'
import { aheadBehind, listWorktrees } from './worktree-ops.js'

// project-git-read-caching 1.3：listWorktrees 是清单缓存的生产缺省执行器
// （readWorktreeList 缺省面）——经 vi 包装透传真实现做 git worktree list 计数，
// 既有用例行为零变化（计数用例见文末「读面经清单缓存」describe）。
// project-git-read-caching 2.2：aheadBehind 同缝包装——领先落后缓存的缺省执行器计数面。
vi.mock('./worktree-ops.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./worktree-ops.js')>()
  return {
    ...actual,
    listWorktrees: vi.fn(actual.listWorktrees),
    aheadBehind: vi.fn(actual.aheadBehind),
  }
})

/** 插件域扩展点桩（resolveProject 恒命中 C:/repo 主项目；worktreeDir 默认式样） */
const fakeExt = {
  getExtensionPoints: () => ({
    resolveProject: async (cwd: string) =>
      cwd.includes('foreign')
        ? null
        : {
            projectId: 'p1',
            projectRoot: 'C:/repo',
            isGit: true,
            projectName: 'dsh-forge',
          },
    getWorktreeDir: (root: string) => `${root}/.forge/worktrees`,
  }),
}

const staleEvent = (_path: string): readonly SessionEvent[] => [
  { type: 'turn/start', seq: SessionSeq(0), time: 0, data: { turn: 0 } },
]

/** 树 A 路径（跨 describe 共享常量——留痕/孤儿测试区共用） */
const WT_A = 'C:/repo/.forge/worktrees/wt-a'

const fakeHeader = (
  id: string,
  cwd?: string,
  parentSession?: string,
  agentPreset?: string,
): SessionHeader => ({
  version: SESSION_FORMAT_VERSION,
  id: SessionId(id),
  createdAt: 0,
  isSeeded: false,
  ...(cwd === undefined ? {} : { cwd }),
  ...(parentSession === undefined
    ? {}
    : { parentSession: SessionId(parentSession) }),
  ...(agentPreset === undefined ? {} : { agentPreset }),
})

const fakeWorkspace = (
  path: string,
  title: string,
  sessions: readonly string[],
  face: Pick<Workspace, 'attachSession' | 'setTitle'>,
): Workspace => ({
  id: `ws-${path}` as WorkspaceId,
  path,
  title,
  createdAt: '',
  updatedAt: '',
  sessionIds: sessions.map((sessionId) => SessionId(sessionId)),
  attachSession: face.attachSession,
  insertSessionBefore: async () => {},
  detachSession: async () => {},
  status: async () => 'ok',
  setTitle: face.setTitle,
})

/** 会话持久化桩：events 表驱动（sessionId → 尾部事件集）；append 捕获写面；headers 表驱动
 *  （sessionId → SessionHeader 消费切片：cwd + parentSession 选填）；opts.countOpens = open
 *  调用计数器（G7② 性能钉：非 git 判读零日志读）。 */
function fakePersistence(
  events: Record<string, readonly SessionEvent[]>,
  headers: Record<
    string,
    { cwd: string; agentPreset?: string; parentSession?: string }
  > = {},
  countOpens?: { value: number },
) {
  const appended: Array<{ id: string; events: readonly SessionEvent[] }> = []
  const closedFor: Record<string, boolean> = {}
  const makeHandle = (id: string, access: SessionAccess): SessionHandle => {
    const handle: SessionHandle = {
      id: SessionId(id),
      header: fakeHeader(
        id,
        headers[id]?.cwd,
        headers[id]?.parentSession,
        headers[id]?.agentPreset,
      ),
      inheritedEventCount: SessionLogOffset(0),
      access,
      read: async () => ({
        eventState: 'shared-frozen',
        events: events[id] ?? [],
      }),
      append: async (batch) => {
        if (access !== 'write') throw new Error('read-only handle')
        appended.push({ id, events: batch })
      },
      flush: async () => {},
      close: async () => {
        closedFor[`${id}:${access}`] = true
      },
      [Symbol.asyncDispose]: async () => {
        await handle.close()
      },
    }
    return handle
  }
  const persistence: SessionPersistenceFace = {
    open: async (id, access) => {
      if (countOpens !== undefined) countOpens.value += 1
      return makeHandle(id, access)
    },
  }
  return { persistence, appended, closedFor, events }
}

/** prompt 请求桩（官方 SessionPromptRequest 必填面——requestId/sessionId/mode/content） */
const promptRequestOf = (sessionId: string): SessionPromptRequest => ({
  requestId: `req-${sessionId}` as SessionRequestId,
  sessionId: SessionId(sessionId),
  mode: 'queue',
  content: [],
})

const signalOf = (): AbortSignal => new AbortController().signal

function fakeController() {
  type PromptRequest = Parameters<SessionControllerFace['prompt']>[0]
  type PromptSource = Parameters<SessionControllerFace['prompt']>[1]
  const prompts: PromptRequest[] = []
  const promptSignals: PromptSource[] = []
  const controller: SessionControllerFace = {
    prompt: async (request, signal) => {
      prompts.push(request)
      promptSignals.push(signal)
      return { accepted: true }
    },
    updateQueue: async () => ({ accepted: true }),
  }
  return { controller, prompts, promptSignals }
}

/** 官方 workspaceRegistry 消费窄面桩（find-or-create + attachSession/setTitle 捕获；
 *  titles = resolveByPath 项目 title 映射——继承命名面；create 复用不改 title（官方语义）） */
function fakeWorkspaceRegistry(
  attachError?: Error,
  titles: Record<string, string> = {},
) {
  const created: Array<{ path: string; title?: string }> = []
  const attached: Array<{ path: string; sessionId: string }> = []
  const titled: Array<{ path: string; title: string }> = []
  // find-or-create 复用面（官方语义：同规范路径已存在即复用，title 仅新建时生效）
  const workspaces = new Map<
    string,
    { id: string; title?: string; sessions: string[] }
  >()
  const entityFor = (
    path: string,
    ws: { id: string; title?: string; sessions: string[] },
  ): Workspace =>
    fakeWorkspace(path, ws.title ?? '', ws.sessions, {
      attachSession: async (sessionId) => {
        if (attachError !== undefined) throw attachError
        ws.sessions.push(sessionId)
        attached.push({ path, sessionId })
      },
      setTitle: async (next) => {
        ws.title = next
        titled.push({ path, title: next })
      },
    })
  const registry: WorkspaceRegistryFace = {
    resolveByPath: async (path) => {
      const title = titles[path]
      const ws = workspaces.get(path)
      if (title === undefined && ws === undefined) return undefined
      return entityFor(path, ws ?? { id: `ws-${path}`, title, sessions: [] })
    },
    create: async (path, title) => {
      created.push({ path, title })
      const existing = workspaces.get(path)
      if (existing !== undefined) return entityFor(path, existing) // 复用不改 title（官方语义）
      const ws = { id: `ws-${path}`, title, sessions: [] }
      workspaces.set(path, ws)
      return entityFor(path, ws)
    },
  }
  return { registry, created, attached, titled }
}

/** registry 行为无关用例的 deps 形满足（resolveByPath/create 缺席 = 双面拒收 fail-soft 面） */
const stubRegistry: WorkspaceRegistryFace = {
  resolveByPath: async (): Promise<never> => {
    throw new Error('stubRegistry：registry 行为无关用例不应触达 resolveByPath')
  },
  create: async (): Promise<never> => {
    throw new Error('stubRegistry：registry 行为无关用例不应触达 create')
  },
}

describe('createWorktreeRpcService（child 侧服务本体——透传插件域）', () => {
  it('list：非 git / 未注册路径 → isGit false 零清单（能力位条件渲染单源）', async () => {
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
    })
    const result = await service.list({
      projectRoot: 'C:/foreign',
    } satisfies WorktreeListRequest)
    expect(result).toEqual({ isGit: false, entries: [] })
  })

  it('bug 925c96d5 / G8：list isGit:false 结果按 projectRoot 会话期缓存——二次调用不再起 git 探测（resolveProject 只跑一次）', async () => {
    let resolveCalls = 0
    const countingExt = {
      getExtensionPoints: () => ({
        resolveProject: async (_cwd: string) => {
          resolveCalls += 1
          return null
        },
        getWorktreeDir: (root: string) => `${root}/.forge/worktrees`,
      }),
    }
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: countingExt,
    })
    const first = await service.list({
      projectRoot: 'C:/plain',
    } satisfies WorktreeListRequest)
    const second = await service.list({
      projectRoot: 'C:/plain',
    } satisfies WorktreeListRequest)
    expect(first).toEqual({ isGit: false, entries: [] })
    expect(second).toEqual({ isGit: false, entries: [] })
    expect(
      resolveCalls,
      '非 git 结果未缓存——弹窗/挂载每次白跑 git 子进程（bug 在场）',
    ).toBe(1)
  })

  // ── bug 9eb9d6cb 后续收口：解析缓存失效缝（G7② null 记忆化保留——失效代自愈）──
  it('G8 失效缝：invalidateResolveCaches 后负结果重探（registerProject 陈旧自愈）', async () => {
    let resolveCalls = 0
    const countingExt = {
      getExtensionPoints: () => ({
        resolveProject: async (_cwd: string) => {
          resolveCalls += 1
          return null
        },
        getWorktreeDir: (root: string) => `${root}/.forge/worktrees`,
      }),
    }
    invalidateResolveCaches() // 用例隔离：清其他用例残留缓存
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: countingExt,
    })
    await service.list({
      projectRoot: 'C:/plain',
    } satisfies WorktreeListRequest)
    await service.list({
      projectRoot: 'C:/plain',
    } satisfies WorktreeListRequest)
    expect(resolveCalls, 'G8 负缓存未命中（缓存语义回归）').toBe(1)
    invalidateResolveCaches('C:/plain')
    await service.list({
      projectRoot: 'C:/plain',
    } satisfies WorktreeListRequest)
    expect(
      resolveCalls,
      '失效缝未清缓存——注册后清单停在 isGit:false（bug 在场）',
    ).toBe(2)
  })

  it('存量 healing 第二触发点：list 顺带修正树工作区历史污染 title → worktreeName（bug bd4e8974；主行跳过）', async () => {
    const { registry, titled } = fakeWorkspaceRegistry(undefined, {
      'C:/repo/.forge/worktrees/wt-a': 'dsh-forge', // 历史污染：成员 title 被旧写者对齐成项目名
    })
    const service = createWorktreeRpcService({
      gitWorktree: fakeExt,
      listWorktreeRows: async () => [
        { path: 'C:/repo', branch: 'main', detached: false, bare: false },
        {
          path: 'C:/repo/.forge/worktrees/wt-a',
          branch: 'feat/a',
          detached: false,
          bare: false,
        },
      ],
      pathPresent: () => true, // 本测专查 healing 触发面——活性恒真（缺席跳过归 bug 63180253 专测）
      workspaceRegistry: registry,
    })
    const result = await service.list({ projectRoot: 'C:/repo' })
    expect(result.isGit).toBe(true)
    await new Promise<void>((resolve) => setTimeout(resolve, 0)) // heal 为 fire-and-forget——让微任务排空
    expect(
      titled,
      '历史污染 title 未随 list 修正为 worktreeName（存量边界）',
    ).toEqual([{ path: 'C:/repo/.forge/worktrees/wt-a', title: 'wt-a' }])
  })

  it('bug 63180253：heal 跳过盘上缺席陈旧行（present=false）——零 resolveByPath 空转（ENOENT 噪音根治）', async () => {
    const resolvedPaths: string[] = []
    const registry: WorkspaceRegistryFace = {
      resolveByPath: async (path) => {
        resolvedPaths.push(path)
        return undefined
      },
      create: async (_path, _title) =>
        fakeWorkspace('C:/repo', '', [], {
          attachSession: async () => {},
          setTitle: async () => {},
        }),
    }
    const service = createWorktreeRpcService({
      gitWorktree: fakeExt,
      listWorktreeRows: async () => [
        { path: 'C:/repo', branch: 'main', detached: false, bare: false },
        {
          path: 'C:/repo/.forge/worktrees/gone',
          branch: 'feat/gone',
          detached: false,
          bare: false,
        },
      ],
      pathPresent: (p) => p === 'C:/repo', // gone 树已被外部删除（git prune 前陈旧行）
      workspaceRegistry: registry,
    })
    await service.list({ projectRoot: 'C:/repo' })
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    // workspaceId 解析只触达 present 主行；缺席行 present=false 跳过（workspaceId 解析与
    // heal 同径）→ resolveByPath 零 ENOENT 空转（现场 26 次/天噪音根治）
    expect(resolvedPaths).toEqual(['C:/repo'])
  })

  it('checks：attachedSessions 读官方 workspace record sessionIds（推导制——attachSession 挂账即计数单源，不再遍历 attach 事件）', async () => {
    const { registry, created } = fakeWorkspaceRegistry()
    const service = createWorktreeRpcService({
      gitWorktree: fakeExt,
      listWorktreeEntries: async () => [{ path: WT_A, branch: 'feat/a' }],
      workspaceRegistry: registry,
      pathPresent: () => true, // fake 路径无盘上实体——前置活性守卫恒真（缺席专测单独表驱动）
    })
    // 官方 create（桌面直通/移动端 proxy 中继）attachSession 挂账后的世界
    const ws = await registry.create(WT_A, 'wt-a')
    await ws.attachSession(SessionId('s-official'))
    expect(created).toEqual([{ path: WT_A, title: 'wt-a' }])
    const result = await service.checks({ projectRoot: 'C:/repo', path: WT_A })
    expect(result.attachedSessions).toBe(1)
    expect((await registry.resolveByPath(WT_A))?.sessionIds).toEqual([
      's-official',
    ])
  })

  it('checks 降级：registry 缺席 → attachedSessions = 0（零计数不抛）', async () => {
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
    })
    const result = await service.checks({ projectRoot: 'C:/repo', path: WT_A })
    expect(result.attachedSessions).toBe(0)
  })

  it('seal（推导制读侧）：绑定 = header.cwd——不在场 sealed；在场未封存 + 实时 branch；无 cwd 零注入面', async () => {
    const sealedSvc = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      sessionPersistence: fakePersistence(
        {},
        { s1: { cwd: 'C:/repo/.forge/worktrees/gone' } },
      ).persistence,
      listWorktreeEntries: async () => [
        { path: 'C:/repo/.forge/worktrees/gone', branch: 'feat/gone' },
      ],
      listPresent: async () => ['C:/repo'], // gone 树已删——不在场
    })
    const sealedResult = await sealedSvc.seal({
      sessionId: 's1',
    } satisfies WorktreeSealRequest)
    expect(sealedResult).toMatchObject({
      isGit: true,
      sealed: true,
      worktreeName: 'gone',
      binding: {
        worktreePath: 'C:/repo/.forge/worktrees/gone',
        branch: 'feat/gone',
      },
    })
    expect(sealedResult.aheadBehind).toBeNull() // fake 路径 git 解析失败 → null 零注入
    expect(sealedResult.blank).toBeUndefined() // seal.blank 事件判读退役
    const liveSvc = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      sessionPersistence: fakePersistence({}, { s1: { cwd: 'C:/repo' } })
        .persistence,
      listWorktreeEntries: async () => [{ path: 'C:/repo', branch: 'main' }],
      listPresent: async () => ['C:/repo', WT_A],
    })
    expect(await liveSvc.seal({ sessionId: 's1' })).toMatchObject({
      isGit: true,
      sealed: false,
      binding: { worktreePath: 'C:/repo', branch: 'main' },
    })
    const unboundSvc = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      sessionPersistence: fakePersistence({}).persistence,
    })
    expect(await unboundSvc.seal({ sessionId: 's1' })).toEqual({
      isGit: false,
      sealed: false,
      binding: null,
    })
  })

  it('P0-1 seal 误封存修复：listPresent 失败显式降级——sealed=false + presentUnknown + warn 留痕（fail-open 于瞬时 IO）', async () => {
    const warns: string[] = []
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      sessionPersistence: fakePersistence({}, { s1: { cwd: WT_A } })
        .persistence,
      listWorktreeEntries: async () => [{ path: WT_A, branch: 'feat/a' }],
      listPresent: async () => {
        throw new Error('git worktree list 超时')
      },
      warn: (line) => warns.push(line),
    })
    const result = await service.seal({
      sessionId: 's1',
    } satisfies WorktreeSealRequest)
    expect(result.sealed, '在场性不可判定 ≠ 树已删——不得误封存').toBe(false)
    expect(result.presentUnknown, 'presentUnknown 显式降级态可区分').toBe(true)
    expect(warns.join('\n'), '失败路径 warn 诊断在案').toContain(
      'worktree-seal-degraded',
    )
    expect(warns.join('\n')).toContain('C:/repo')
  })

  it('seal 非零注入短路：request.cwd 命中非 git 能力缓存 → 零会话日志读（G7② 判序）+ bindDiag 零 emit', async () => {
    const opens = { value: 0 }
    const diagLines: string[] = []
    const { persistence } = fakePersistence(
      { s1: staleEvent(WT_A) },
      { s1: { cwd: 'C:/foreign/x' } },
      opens,
    )
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      sessionPersistence: persistence,
      bindDiag: (line) => diagLines.push(line),
    })
    await service.seal({ sessionId: 's1', cwd: 'C:/foreign/x' })
    expect(opens.value, '非 git 封存判定仍全量读会话日志（判序未反转）').toBe(0)
    expect(diagLines).toEqual([])
  })

  it('session-bind 埋点：seal 推导判定结果 bindDiag(info) 缝触发；缺席 = 零 emit 不抛', async () => {
    const diagLines: string[] = []
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      sessionPersistence: fakePersistence({}, { s1: { cwd: 'C:/repo' } })
        .persistence,
      listWorktreeEntries: async () => [{ path: 'C:/repo', branch: 'main' }],
      listPresent: async () => ['C:/repo'],
      bindDiag: (line) => diagLines.push(line),
    })
    await service.seal({ sessionId: 's1' })
    expect(diagLines.join('\n')).toContain('session-bind 推导判定')
    expect(diagLines.join('\n')).toContain('C:/repo')
    const bare = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      sessionPersistence: fakePersistence({}, { s1: { cwd: 'C:/repo' } })
        .persistence,
      listWorktreeEntries: async () => [{ path: 'C:/repo', branch: 'main' }],
      listPresent: async () => ['C:/repo'],
    })
    await expect(bare.seal({ sessionId: 's1' })).resolves.toBeDefined() // 缝缺席零抛
  })

  it('1.19 SessionCwdMismatch 读侧拒绝位退役：推导即真——stale attach 事件不再引发 seal 抛错（绑定 = header.cwd）', async () => {
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      sessionPersistence: fakePersistence(
        { s1: staleEvent('C:/elsewhere') }, // 陈旧预铸事件指向他树
        { s1: { cwd: WT_A } }, // header.cwd 才是绑定事实
      ).persistence,
      listWorktreeEntries: async () => [{ path: WT_A, branch: 'feat/a' }],
      listPresent: async () => ['C:/repo', WT_A],
    })
    await expect(service.seal({ sessionId: 's1' })).resolves.toMatchObject({
      isGit: true,
      sealed: false,
      binding: { worktreePath: WT_A },
    })
  })

  it('bind-drift 漂移判定（binding-derivation §2.2/§2.6）：实时 ≠ 留痕 → branchDrift + 触发/消除边沿埋点', async () => {
    let listed: readonly { path: string; branch: string }[] = [
      { path: 'C:/repo', branch: 'main' },
    ]
    const diagLines: string[] = []
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      sessionPersistence: fakePersistence({}, { s1: { cwd: 'C:/repo' } })
        .persistence,
      listWorktreeEntries: async () => listed,
      listPresent: async () => ['C:/repo'],
      bindDriftDiag: (line) => diagLines.push(line),
    })
    // 首次 seal：无留痕 → 惰性补写（值 = 实时 branch），无漂移（初始态不属边沿）
    await service.seal({ sessionId: 's1' })
    expect(diagLines).toEqual([])
    // 手动切分支：实时 feat/x ≠ 留痕 main → 漂移触发（banner 数据源 + 埋点）
    listed = [{ path: 'C:/repo', branch: 'feat/x' }]
    const drifted = await service.seal({ sessionId: 's1' })
    expect(drifted.branchDrift).toEqual({
      bindBranch: 'main',
      branch: 'feat/x',
    })
    expect(diagLines.join('\n')).toContain('bind-drift 触发')
    // 漂移持续：边沿不重复埋点
    await service.seal({ sessionId: 's1' })
    expect(diagLines).toHaveLength(1)
    // 切回：branchDrift 归 null + 消除边沿
    listed = [{ path: 'C:/repo', branch: 'main' }]
    const back = await service.seal({ sessionId: 's1' })
    expect(back.branchDrift).toBeNull()
    expect(diagLines.join('\n')).toContain('bind-drift 消除')
    expect(diagLines).toHaveLength(2)
  })

  it('bind-drift 缝缺席零抛；branch 落空不判漂移', async () => {
    let listed: readonly { path: string; branch: string }[] = [
      { path: 'C:/repo', branch: 'main' },
    ]
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      sessionPersistence: fakePersistence({}, { s1: { cwd: 'C:/repo' } })
        .persistence,
      listWorktreeEntries: async () => listed,
      listPresent: async () => ['C:/repo'],
    })
    await service.seal({ sessionId: 's1' })
    listed = [{ path: 'C:/repo', branch: '' }] // detached/unborn——落空
    const result = await service.seal({ sessionId: 's1' })
    expect(result.branchDrift).toBeNull()
  })

  it('resolve：批量归属解析（身份归并单点）——命中带 projectId/projectName，未命中不进结果', async () => {
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
    })
    const result = await service.resolve({
      paths: [
        'C:/repo/.forge/worktrees/wt-a',
        'C:/foreign/x',
        'C:/repo/.forge/worktrees/wt-b',
      ],
    })
    expect(result.resolved).toEqual([
      {
        path: 'C:/repo/.forge/worktrees/wt-a',
        projectId: 'p1',
        projectRoot: 'C:/repo',
        projectName: 'dsh-forge',
      },
      {
        path: 'C:/repo/.forge/worktrees/wt-b',
        projectId: 'p1',
        projectRoot: 'C:/repo',
        projectName: 'dsh-forge',
      },
    ])
  })

  it('bug 4a30b193：list present 兑现盘上事实——已删树陈旧行（git prune 前）present=false', async () => {
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      listWorktreeRows: async () => [
        { path: 'C:/repo', branch: 'main', detached: false, bare: false },
        {
          path: 'C:/repo/.forge/worktrees/gone',
          branch: 'feat/gone',
          detached: false,
          bare: false,
        },
      ],
      pathPresent: (p) => p === 'C:/repo', // gone 目录已被外部强制删除
    })
    const result = await service.list({ projectRoot: 'C:/repo' })
    expect(
      result.entries.map((entry) => [entry.worktreeName, entry.present]),
    ).toEqual([
      ['repo', true],
      ['gone', false], // 恒 true = UI 陈旧选中无法识别（bug 在场）
    ])
  })
})

// ───────────── forge/worktree-bind 留痕（binding-derivation §2.2——ignorable 事件直写）─────────────
describe('forge/worktree-bind 留痕（session/created 监听 append + 惰性补写 + fail-soft 诊断）', () => {
  const WT_A = 'C:/repo/.forge/worktrees/wt-a'

  /** 留痕装配桩：session/created 处理器捕获 + 活会话表驱动（append 面 = 官方 Session.append
   *  真实委托——Session.create detached 桩会话承担信封构造，捕获经 appended 账面） */
  function bindRig(input: {
    headers?: Record<string, { cwd: string }>
    append?: (
      type: Parameters<LiveSessionFace['append']>[0],
      data: Parameters<LiveSessionFace['append']>[1],
    ) => void
  }) {
    type AppendCallType = Parameters<LiveSessionFace['append']>[0] | '__diag__'
    type AppendCallData = Parameters<LiveSessionFace['append']>[1] | string
    const appended: Array<{ type: AppendCallType; data: AppendCallData }> = []
    const live = new Map<string, LiveSessionFace | undefined>()
    const delegate = Session.create(
      SessionId('bind-rig-delegate'),
      [],
      fakeHeader('bind-rig-delegate'),
    )
    function rigAppend(
      inputs: readonly SessionEventInput[],
    ): readonly SessionEvent[]
    function rigAppend<K extends SessionEventType>(
      type: K,
      data: SessionEventMap[K],
      ...opts: K extends SurfaceEventType ? [SurfaceIntent<K>] : []
    ): SessionEvent<K>
    function rigAppend(
      inputsOrType: readonly SessionEventInput[] | SessionEventType,
      data?: SessionEventMap[SessionEventType],
      ...opts: readonly SurfaceIntent[]
    ): readonly SessionEvent[] | SessionEvent {
      if (typeof inputsOrType !== 'string') {
        for (const input of inputsOrType)
          appended.push({ type: input[0], data: input[1] })
        return delegate.append(inputsOrType)
      }
      if (data === undefined) throw new Error('rigAppend: data 必填')
      if (input.append !== undefined) input.append(inputsOrType, data)
      else appended.push({ type: inputsOrType, data })
      if (opts.length > 0) throw new Error('rigAppend: surface 事件不在桩内')
      return delegate.append(inputsOrType, data)
    }
    let createdHandler: ((sessionId: string) => void) | undefined
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      sessionPersistence: fakePersistence({}, input.headers ?? {}).persistence,
      listWorktreeEntries: async () => [
        { path: 'C:/repo', branch: 'main' },
        { path: WT_A, branch: 'feat/a' },
      ],
      listPresent: async () => ['C:/repo', WT_A],
      onSessionCreated: (handler) => {
        createdHandler = handler
        return () => {}
      },
      liveSessions: () => live,
      bindDiag: (line) => void line,
      bindWarnDiag: (line) => appended.push({ type: '__diag__', data: line }),
    })
    const putLive = (id: string, headerCwd: string | undefined) => {
      live.set(id, {
        header: fakeHeader(id, headerCwd),
        append: rigAppend,
      })
    }
    const fireCreated = async (id: string): Promise<void> => {
      createdHandler?.(id)
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    return {
      service,
      appended,
      putLive,
      fireCreated,
      warnsOf: () =>
        appended
          .filter((e) => e.type === '__diag__')
          .map((e) => String(e.data)),
    }
  }

  it('session/created 监听：git 会话 append 留痕快照 {worktreeName, branch}（创建时刻）；非 git 域零介入', async () => {
    const rig = bindRig({})
    rig.putLive('s-new', WT_A)
    rig.putLive('s-foreign', 'C:/foreign/x')
    await rig.fireCreated('s-new')
    await rig.fireCreated('s-foreign')
    expect(rig.appended).toEqual([
      {
        type: 'forge/worktree-bind',
        data: { worktreeName: 'wt-a', branch: 'feat/a' },
      },
    ])
  })

  it('fork 同径：fork 亦发布 session/created——监听面统一 append（零特判）', async () => {
    const rig = bindRig({})
    rig.putLive('s-fork', WT_A)
    await rig.fireCreated('s-fork')
    expect(rig.appended).toHaveLength(1)
  })

  it('append 失败 fail-soft：不抛 + bindWarnDiag(warn) 缝触发（AC 证据）', async () => {
    const rig = bindRig({
      append: () => {
        throw new Error('session closed')
      },
    })
    rig.putLive('s-boom', WT_A)
    await expect(rig.fireCreated('s-boom')).resolves.toBeUndefined() // fail-soft 不抛
    expect(rig.warnsOf().join('\n')).toContain('session-bind 留痕 append 失败')
  })

  it('惰性补写：缺留痕时首次漂移校验（seal 入口）以实时 branch 补写；已留痕会话零重复 append', async () => {
    const rig = bindRig({ headers: { s1: { cwd: 'C:/repo' } } })
    rig.putLive('s1', 'C:/repo')
    await rig.service.seal({ sessionId: 's1' } satisfies WorktreeSealRequest)
    expect(rig.appended).toEqual([
      {
        type: 'forge/worktree-bind',
        data: { worktreeName: 'repo', branch: 'main' },
      },
    ])
    // 第二次 seal：留痕在册（per-session 记忆）——零重复读、零重复 append
    rig.appended.length = 0
    await rig.service.seal({ sessionId: 's1' } satisfies WorktreeSealRequest)
    expect(rig.appended).toEqual([])
  })

  it('惰性补写降级：活会话缺席（无活根）→ 跳过补写不抛（留痕缺失按不警示 fail-soft）', async () => {
    const rig = bindRig({ headers: { s1: { cwd: 'C:/repo' } } }) // 不注入活会话
    await expect(
      rig.service.seal({ sessionId: 's1' } satisfies WorktreeSealRequest),
    ).resolves.toMatchObject({
      isGit: true,
      sealed: false,
    })
    expect(rig.appended).toEqual([])
  })
})

describe('interceptSessionSends（发送拦截——「不可发送」硬保证）', () => {
  it('封存会话 prompt → SessionSealedError（原方法零调用——host 拒绝）', async () => {
    const { controller, prompts } = fakeController()
    interceptSessionSends(controller, async () => ({
      isGit: true,
      sealed: true,
      binding: { worktreePath: 'x', branch: 'b' },
    }))
    await expect(
      controller.prompt(promptRequestOf('s1'), signalOf()),
    ).rejects.toThrow(SessionSealedError)
    expect(prompts).toHaveLength(0)
  })

  it('未封存会话放行；判读失败 fail-open 放行', async () => {
    const live = fakeController()
    interceptSessionSends(live.controller, async () => ({
      isGit: true,
      sealed: false,
      binding: null,
    }))
    await expect(
      live.controller.prompt(promptRequestOf('s1'), signalOf()),
    ).resolves.toEqual({ accepted: true })
    expect(live.prompts).toHaveLength(1)

    const broken = fakeController()
    interceptSessionSends(broken.controller, async () => {
      throw new Error('seal read failed')
    })
    await expect(
      broken.controller.prompt(promptRequestOf('s1'), signalOf()),
    ).resolves.toEqual({ accepted: true })
  })

  it('补撤销面：dispose 后恢复原方法（封存不再拦截）', async () => {
    const { controller, prompts } = fakeController()
    const dispose = interceptSessionSends(controller, async () => ({
      isGit: true,
      sealed: true,
      binding: null,
    }))
    dispose()
    await expect(
      controller.prompt(promptRequestOf('s1'), signalOf()),
    ).resolves.toEqual({ accepted: true })
    expect(prompts).toHaveLength(1)
  })
})

// ───────────── 1.30 host 绑定哨兵（WYSIWYG：绑定树必须 == chip）─────────────
it('G7② seal 判序反转：request.cwd 命中非 git 能力缓存 → 零会话日志读', async () => {
  const opens = { value: 0 }
  const { persistence } = fakePersistence(
    { s1: staleEvent(WT_A) },
    { s1: { cwd: 'C:/foreign/x' } },
    opens,
  )
  const service = createWorktreeRpcService({
    workspaceRegistry: stubRegistry,
    gitWorktree: fakeExt,
    sessionPersistence: persistence,
  })
  await service.seal({ sessionId: 's1', cwd: 'C:/foreign/x' })
  await service.seal({ sessionId: 's1', cwd: 'C:/foreign/x' })
  expect(opens.value, '非 git 封存判定仍全量读会话日志（判序未反转）').toBe(0)
})

// ── bug 9eb9d6cb 真机反馈：unborn HEAD 仓库（git init 后零提交——porcelain 无 branch 行）──
it('unborn HEAD 兜底（seal 径）：清单无 branch 行 → symbolic-ref 取分支短名（留痕快照有 branch）', async () => {
  const service = createWorktreeRpcService({
    workspaceRegistry: stubRegistry,
    gitWorktree: fakeExt,
    sessionPersistence: fakePersistence({}, { s1: { cwd: WT_A } }).persistence,
    listWorktreeEntries: async () => [{ path: WT_A, branch: null }], // unborn HEAD：porcelain 无 branch 行
    symbolicRefOf: async () => 'main', // HEAD 指向存在的分支 ref——unborn 也有合法分支名
    listPresent: async () => ['C:/repo', WT_A],
  })
  await expect(
    service.seal({ sessionId: 's1' } satisfies WorktreeSealRequest),
  ).resolves.toMatchObject({
    isGit: true,
    binding: { worktreePath: WT_A, branch: 'main' },
  })
})

it('unborn HEAD 兜底落空（seal 径）：symbolic-ref 探测失败（null）→ branch 落空（零猜测）', async () => {
  const service = createWorktreeRpcService({
    workspaceRegistry: stubRegistry,
    gitWorktree: fakeExt,
    sessionPersistence: fakePersistence({}, { s1: { cwd: WT_A } }).persistence,
    listWorktreeEntries: async () => [{ path: WT_A, branch: null }],
    symbolicRefOf: async () => null,
    listPresent: async () => ['C:/repo', WT_A],
  })
  await expect(
    service.seal({ sessionId: 's1' } satisfies WorktreeSealRequest),
  ).resolves.toMatchObject({
    isGit: true,
    binding: { worktreePath: WT_A, branch: '' },
  })
})

describe('bug f9a23367：icacls 补权全子树传播阻塞（A′ 预铸时序 / B 幂等短路 / D 超时上界）', () => {
  /** B/D 面注入 runner——记录调用面（args + opts），读查询回 canned DACL */
  const mkRunner = (dacl: string) => {
    const calls: Array<{
      file: string
      args: string[]
      opts?: { timeout?: number }
    }> = []
    const run = async (
      file: string,
      args: string[],
      opts?: { timeout?: number },
    ): Promise<string> => {
      calls.push({ file, args, opts })
      if (!args.includes('/grant')) return dacl
      return 'Successfully processed 1 files'
    }
    return { run, calls }
  }
  const WITHOUT_ACE =
    'Z:\\repo BUILTIN\\Administrators:(I)(F)\nNT AUTHORITY\\Authenticated Users:(I)(M)\n'
  const WITH_ACE =
    'Z:\\repo PANDA\\panda:(OI)(CI)(F)\nBUILTIN\\Administrators:(I)(F)\n'
  const withEnv = async (fn: () => Promise<void>): Promise<void> => {
    const backup = { d: process.env.USERDOMAIN, u: process.env.USERNAME }
    process.env.USERDOMAIN = 'PANDA'
    process.env.USERNAME = 'panda'
    try {
      await fn()
    } finally {
      for (const [k, v] of Object.entries(backup)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    }
  }

  it.skipIf(process.platform !== 'win32')(
    'B：ACE 已在场（含继承式 (I)(OI)(CI)(F)）→ 只读短路、零 grant 调用',
    async () => {
      const { run, calls } = mkRunner(
        `${WITH_ACE}PANDA\\panda:(I)(OI)(CI)(F)\n`,
      )
      await withEnv(() => defaultEnsureDirAcl('Z:\\repo', run))
      expect(
        calls.filter((c) => c.args.includes('/grant')),
        '无短路——每次编排都触发分钟级全子树传播（bug 在场）',
      ).toEqual([])
    },
  )

  it.skipIf(process.platform !== 'win32')(
    'B+D：ACE 缺席 → grant 执行且带超时上界',
    async () => {
      const { run, calls } = mkRunner(WITHOUT_ACE)
      await withEnv(() => defaultEnsureDirAcl('Z:\\repo', run))
      const grants = calls.filter((c) => c.args.includes('/grant'))
      expect(grants.length).toBe(1)
      const grant = grants.at(0)
      if (grant === undefined)
        throw new Error('expected exactly one grant call')
      expect(
        grant.opts?.timeout,
        '无超时——传播分钟级阻塞无上界（bug 在场）',
      ).toBeGreaterThan(0)
    },
  )

  it.skipIf(process.platform !== 'win32')(
    'B：DENY 行不算已补权（拒绝优先语义）',
    async () => {
      const { run, calls } = mkRunner(
        `Z:\\repo PANDA\\panda:(DENY)(F)\n${WITHOUT_ACE}`,
      )
      await withEnv(() => defaultEnsureDirAcl('Z:\\repo', run))
      expect(calls.some((c) => c.args.includes('/grant'))).toBe(true)
    },
  )

  it.skipIf(process.platform !== 'win32')(
    '真机冒烟：临时目录两次补权均亚秒级（只读短路生效，无全子树传播阻塞）',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'dswf-acl-'))
      try {
        const start = Date.now()
        await defaultEnsureDirAcl(dir)
        await defaultEnsureDirAcl(dir)
        expect(Date.now() - start).toBeLessThan(2000)
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
  )

  it('A′：create 预铸空目录并先于 worktree add 授权（授权时目录必空——毫秒级，检出文件出生即继承）', async () => {
    const ws = mkdtempSync(join(tmpdir(), 'dswf-preseed-'))
    const wtPath = join(ws, 'wt-a').replaceAll('\\', '/')
    const order: string[] = []
    const aclPaths: string[] = []
    let dirStateAtAcl: string[] | undefined
    try {
      const service = createWorktreeRpcService({
        workspaceRegistry: stubRegistry,
        gitWorktree: fakeExt,
        ensureDirAcl: async (path) => {
          order.push('acl')
          aclPaths.push(path)
          dirStateAtAcl = existsSync(path) ? readdirSync(path) : ['<absent>']
        },
        createWorktreeOp: async () => {
          order.push('add')
          return {
            path: wtPath,
            head: 'ab' + '0'.repeat(38),
            branch: 'feat/a',
            detached: false,
            bare: false,
          }
        },
      })
      await service.create({
        projectRoot: 'C:/repo',
        branch: 'feat/a',
        path: wtPath,
        base: 'main',
      })
      expect(order, '授权未先于 worktree add（bug 在场）').toEqual([
        'acl',
        'add',
      ])
      expect(aclPaths).toEqual([wtPath])
      expect(dirStateAtAcl, '授权时目录非空/缺席——预铸时序未成立').toEqual([])
    } finally {
      rmSync(ws, { recursive: true, force: true })
    }
  })
})

/** 流程 A 前移创建 + workspaceId 携带（binding-derivation §2.4）。
 *  service.create 前置目录预创建走真机 fs——create 类用例统一落 temp 目录（零真机路径污染）。 */
describe('worktree create 前移官方 workspace 幂等创建 + WorktreeEntryDto.workspaceId', () => {
  const withTempWs = async (
    fn: (ws: string, wt: string) => Promise<void>,
  ): Promise<void> => {
    const ws = mkdtempSync(join(tmpdir(), 'dswf-wsid-'))
    const wt = join(ws, 'wt-a').replaceAll('\\', '/')
    try {
      await fn(ws, wt)
    } finally {
      rmSync(ws, { recursive: true, force: true })
    }
  }
  const createRowOf = (wt: string) => async () => ({
    path: wt,
    head: 'ab' + '0'.repeat(38),
    branch: 'feat/a',
    detached: false,
    bare: false,
  })

  it('A4：service.create 在 git worktree add 成功后前移 registry.create(path, worktreeName)——entry.workspaceId 随返回携带', async () => {
    await withTempWs(async (_ws, wt) => {
      const order: string[] = []
      const { registry, created } = fakeWorkspaceRegistry()
      const baseCreate = registry.create.bind(registry)
      const service = createWorktreeRpcService({
        gitWorktree: fakeExt,
        createWorktreeOp: async () => {
          order.push('add')
          return createRowOf(wt)()
        },
        workspaceRegistry: Object.assign(registry, {
          create: async (path: string, title?: string) => {
            order.push('workspace')
            return baseCreate(path, title)
          },
        }),
      })
      const result = await service.create({
        projectRoot: 'C:/repo',
        branch: 'feat/a',
        path: wt,
        base: 'main',
      })
      expect(
        order,
        'workspace 创建未后移于 git worktree add（时序错误）',
      ).toEqual(['add', 'workspace'])
      expect(created).toEqual([{ path: wt, title: 'wt-a' }])
      expect(result.entry.workspaceId, 'create 返回未携带 workspaceId').toBe(
        `ws-${wt}`,
      )
      expect(result.entry.worktreeName).toBe('wt-a')
    })
  })

  it('A4 title 语义：title 仅新建时生效——同路径二次 create 复用既有工作区（id 稳定，title 不被改写）', async () => {
    await withTempWs(async (_ws, wt) => {
      const { registry, created } = fakeWorkspaceRegistry()
      const service = createWorktreeRpcService({
        gitWorktree: fakeExt,
        createWorktreeOp: createRowOf(wt),
        workspaceRegistry: registry,
      })
      const req = {
        projectRoot: 'C:/repo',
        branch: 'feat/a',
        path: wt,
        base: 'main',
      }
      const first = await service.create(req)
      const second = await service.create({ ...req, branch: 'feat/b' })
      expect(created.length).toBe(2)
      expect(first.entry.workspaceId).toBe(second.entry.workspaceId)
      const secondCreate = created.at(1)
      if (secondCreate === undefined)
        throw new Error('expected second create call')
      expect(secondCreate.path).toBe(wt) // 幂等 find-or-create 仍被调用
      expect(secondCreate.title).toBe('wt-a') // 传入 title，但复用面不生效（官方语义，桩内裁）
    })
  })

  it('A4 fail-soft：registry.create 失败不阻断创建（git 树不回滚）——entry 返回 + warn + emitDiag(worktree-create) 缝触发', async () => {
    await withTempWs(async (_ws, wt) => {
      const diagLines: string[] = []
      const warns: string[] = []
      const service = createWorktreeRpcService({
        gitWorktree: fakeExt,
        createWorktreeOp: createRowOf(wt),
        workspaceRegistry: {
          resolveByPath: async () => undefined,
          create: async (): Promise<never> => {
            throw new Error('registry boom')
          },
        },
        warn: (line) => warns.push(line),
        createDiag: (line) => diagLines.push(line),
      })
      const result = await service.create({
        projectRoot: 'C:/repo',
        branch: 'feat/a',
        path: wt,
        base: 'main',
      })
      expect(result.entry.branch).toBe('feat/a')
      expect(
        result.entry.workspaceId,
        '失败面 workspaceId 应缺席',
      ).toBeUndefined()
      expect(warns.join('\n')).toContain('官方 workspace 前移创建失败')
      expect(diagLines.join('\n'), 'worktree-create 诊断缝未触发').toContain(
        'registry boom',
      )
    })
  })

  it('A6：list 行携带 workspaceId——resolveByPath 只读解析；盘上缺席陈旧行 workspaceId 缺席', async () => {
    const { registry } = fakeWorkspaceRegistry(undefined, {
      'C:/repo': 'dsh-forge',
      [WT_A]: 'dsh-forge',
    })
    const service = createWorktreeRpcService({
      gitWorktree: fakeExt,
      listWorktreeRows: async () => [
        { path: 'C:/repo', branch: 'main', detached: false, bare: false },
        { path: WT_A, branch: 'feat/a', detached: false, bare: false },
        {
          path: 'C:/repo/.forge/worktrees/gone',
          branch: 'feat/gone',
          detached: false,
          bare: false,
        },
      ],
      pathPresent: (p) => p !== 'C:/repo/.forge/worktrees/gone',
      workspaceRegistry: registry,
    })
    const result = await service.list({ projectRoot: 'C:/repo' })
    expect(
      result.entries.map((entry) => [entry.worktreeName, entry.workspaceId]),
    ).toEqual([
      ['repo', 'ws-C:/repo'],
      ['wt-a', `ws-${WT_A}`],
      ['gone', undefined], // present=false 行零注入
    ])
  })
})

/** 点选时点懒物化（bug 9d2b7e6a）：无 workspace 记录的树（git 手建/流程 A 前老树）点选 →
 *  ensureWorkspace 幂等 find-or-create 拿 id → 官方 openWorkspace 显式传参。
 *  存在性走真机 fs（temp 目录）。 */
describe('worktree ensureWorkspace 点选懒物化（bug 9d2b7e6a）', () => {
  const withTempWs = async (
    fn: (ws: string, wt: string) => Promise<void>,
  ): Promise<void> => {
    const ws = mkdtempSync(join(tmpdir(), 'dswf-ensure-'))
    const wt = join(ws, 'wt-x').replaceAll('\\', '/')
    mkdirSync(wt)
    try {
      await fn(ws, wt)
    } finally {
      rmSync(ws, { recursive: true, force: true })
    }
  }

  it('在场树 → registry.create(path, worktreeName) 幂等物化并返回 workspaceId', async () => {
    await withTempWs(async (_ws, wt) => {
      const { registry, created } = fakeWorkspaceRegistry(undefined, {
        [wt]: 'dsh-forge',
      })
      const service = createWorktreeRpcService({
        gitWorktree: fakeExt,
        workspaceRegistry: registry,
      })
      const result = await service.ensureWorkspace({
        projectRoot: 'C:/repo',
        path: wt,
      })
      expect(created).toEqual([{ path: wt, title: 'wt-x' }])
      expect(result.workspaceId).toBe(`ws-${wt}`)
      // 幂等复用：二次调用同 id（find-or-create 官方语义）
      const again = await service.ensureWorkspace({
        projectRoot: 'C:/repo',
        path: wt,
      })
      expect(again.workspaceId).toBe(`ws-${wt}`)
    })
  })

  it('盘上缺席树 → 不物化（防幽灵 workspace 记录）——workspaceId undefined', async () => {
    await withTempWs(async (ws) => {
      const { registry, created } = fakeWorkspaceRegistry(undefined, {
        'C:/repo': 'dsh-forge',
      })
      const service = createWorktreeRpcService({
        gitWorktree: fakeExt,
        workspaceRegistry: registry,
      })
      const ghost = join(ws, 'not-exists').replaceAll('\\', '/')
      const result = await service.ensureWorkspace({
        projectRoot: 'C:/repo',
        path: ghost,
      })
      expect(created).toEqual([])
      expect(result.workspaceId).toBeUndefined()
    })
  })

  it('registry 缺席 / create 失败 → fail-soft undefined + warn（不阻断点选主链）', async () => {
    await withTempWs(async (_ws, wt) => {
      const warns: string[] = []
      const degraded = createWorktreeRpcService({
        workspaceRegistry: stubRegistry,
        gitWorktree: fakeExt,
        warn: (line) => warns.push(line),
      })
      expect(
        (await degraded.ensureWorkspace({ projectRoot: 'C:/repo', path: wt }))
          .workspaceId,
      ).toBeUndefined()
      const failing = createWorktreeRpcService({
        gitWorktree: fakeExt,
        workspaceRegistry: {
          resolveByPath: async () => undefined,
          create: async (): Promise<never> => {
            throw new Error('registry boom')
          },
        },
        warn: (line) => warns.push(line),
      })
      expect(
        (await failing.ensureWorkspace({ projectRoot: 'C:/repo', path: wt }))
          .workspaceId,
      ).toBeUndefined()
      expect(warns.join('\n')).toContain('registry boom')
    })
  })
})

describe('吞没点分级补点（diag-milestone-coverage）', () => {
  it('list：resolveByPath 失败 → workspaceId undefined（fail-soft 不回归）+ debugDiag 留痕（豁免补点）', async () => {
    invalidateResolveCaches()
    const debugs: string[] = []
    const service = createWorktreeRpcService({
      gitWorktree: fakeExt,
      listWorktreeRows: async () => [
        { path: WT_A, branch: 'feat/a', detached: false, bare: false },
      ],
      pathPresent: () => true,
      workspaceRegistry: {
        resolveByPath: async (): Promise<never> => {
          throw new Error('resolve boom')
        },
        create: async (): Promise<never> => {
          throw new Error('registry boom')
        },
      },
      debugDiag: (m) => debugs.push(m),
    })
    const result = await service.list({
      projectRoot: 'C:/repo',
    } satisfies WorktreeListRequest)
    expect(result.isGit).toBe(true)
    expect(result.entries[0]?.workspaceId).toBeUndefined()
    expect(debugs.join('\n')).toContain('resolve boom')
  })

  it('debugDiag 缺席 → 同径零 emit 零抛（debug 免 console 兜底）', async () => {
    invalidateResolveCaches()
    const service = createWorktreeRpcService({
      gitWorktree: fakeExt,
      listWorktreeRows: async () => [
        { path: WT_A, branch: 'feat/a', detached: false, bare: false },
      ],
      pathPresent: () => true,
      workspaceRegistry: {
        resolveByPath: async (): Promise<never> => {
          throw new Error('resolve boom')
        },
        create: async (): Promise<never> => {
          throw new Error('registry boom')
        },
      },
    })
    const result = await service.list({
      projectRoot: 'C:/repo',
    } satisfies WorktreeListRequest)
    expect(result.entries[0]?.workspaceId).toBeUndefined()
  })

  it('留痕读失败 → warn 补点（按有留痕=当前降级，漂移校验本次跳过）', async () => {
    invalidateResolveCaches()
    const warns: string[] = []
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      sessionPersistence: {
        open: async () => {
          throw new Error('bind read boom')
        },
      },
      warn: (m) => warns.push(m),
    })
    // seal 判定走 headerOf/留痕反查——persistence.open 抛错按降级走（fail-soft 不回归）
    await expect(
      service.seal({ sessionId: 's-read-fail' } satisfies WorktreeSealRequest),
    ).resolves.toBeDefined()
    expect(warns.join('\n')).toContain('bind read boom')
  })
})

describe('P1-2 读面失败显式降级（warn 留痕 + degraded 标记——假 0/假 main/假 null 不再裸兜底）', () => {
  it('branches：listBranches/defaultBranch 失败 → 兜底值 + degraded 双标记 + warn', async () => {
    const warns: string[] = []
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      warn: (l) => warns.push(l),
      listBranchesOp: async () => {
        throw new Error('listBranches boom')
      },
      defaultBranchOp: async () => {
        throw new Error('defaultBranch boom')
      },
    })
    const result = await service.branches({ projectRoot: 'C:/repo' })
    expect(result.branches).toEqual([])
    expect(result.defaultBranch).toBe('main')
    expect(result.degraded).toEqual({ branches: true, defaultBranch: true })
    const joined = warns.join('\n')
    expect(joined).toContain('worktree-branches-degraded')
    expect(joined).toContain('listBranches boom')
    expect(joined).toContain('defaultBranch boom')
  })

  it('checks：status/清单失败 → dirtyCount/aheadCount 兜底 + degraded + warn', async () => {
    const warns: string[] = []
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      warn: (l) => warns.push(l),
      worktreeStatusOp: async () => {
        throw new Error('status boom')
      },
      listWorktreeRows: async () => {
        throw new Error('rows boom')
      },
    })
    const result = await service.checks({ projectRoot: 'C:/repo', path: WT_A })
    expect(result.dirtyCount).toBe(0)
    expect(result.aheadCount).toBe(0)
    expect(result.degraded).toEqual({ dirtyCount: true, aheadCount: true })
    expect(warns.join('\n')).toContain('worktree-checks-degraded')
    expect(warns.join('\n')).toContain('status boom')
    expect(warns.join('\n')).toContain('rows boom')
  })

  it('aheadBehind：探测抛错 → degraded true + warn；探测返回 null（无 upstream）不标降级', async () => {
    const warns: string[] = []
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      warn: (l) => warns.push(l),
      listWorktreeRows: async () => [
        { path: WT_A, branch: 'feat/a', detached: false, bare: false },
      ],
      aheadBehindOp: async () => {
        throw new Error('ahead boom')
      },
    })
    const failed = await service.aheadBehind({
      projectRoot: 'C:/repo',
      path: WT_A,
    })
    expect(failed.counts).toBeNull()
    expect(failed.degraded).toBe(true)
    expect(warns.join('\n')).toContain('worktree-ahead-behind-degraded')
    expect(warns.join('\n')).toContain('ahead boom')
    const noUpstream = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      listWorktreeRows: async () => [
        { path: WT_A, branch: 'feat/a', detached: false, bare: false },
      ],
      aheadBehindOp: async () => null,
    })
    const ok = await noUpstream.aheadBehind({
      projectRoot: 'C:/repo',
      path: WT_A,
    })
    expect(ok.counts).toBeNull()
    expect('degraded' in ok).toBe(false)
  })

  it('正常路径形状不变：零 degraded 字段（DTO 兼容——正常读取缺席）', async () => {
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      listWorktreeRows: async () => [
        { path: 'C:/repo', branch: 'main', detached: false, bare: false },
      ],
      listBranchesOp: async () => ['main', 'feat/a'],
      defaultBranchOp: async () => 'main',
      worktreeStatusOp: async () => ({ dirtyCount: 2 }),
      aheadBehindOp: async () => ({ ahead: 1, behind: 2 }),
    })
    const b = await service.branches({ projectRoot: 'C:/repo' })
    expect(b).toEqual({ branches: ['main', 'feat/a'], defaultBranch: 'main' })
    const c = await service.checks({ projectRoot: 'C:/repo', path: 'C:/repo' })
    expect(c.dirtyCount).toBe(2)
    expect(c.aheadCount).toBe(1)
    expect('degraded' in c).toBe(false)
    const a = await service.aheadBehind({
      projectRoot: 'C:/repo',
      path: 'C:/repo',
    })
    expect(a).toEqual({ counts: { ahead: 1, behind: 2 } })
  })

  it('cachedResolve 探测失败 → warn 留痕（假非 git 判定不再静默）', async () => {
    const warns: string[] = []
    const boomExt = {
      getExtensionPoints: () => ({
        resolveProject: async () => {
          throw new Error('probe boom')
        },
        getWorktreeDir: (r: string) => `${r}/.forge/worktrees`,
      }),
    }
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: boomExt,
      warn: (l) => warns.push(l),
    })
    const result = await service.list({ projectRoot: 'C:/boom' })
    expect(result.isGit).toBe(false)
    expect(warns.join('\n')).toContain('worktree-resolve-degraded')
    expect(warns.join('\n')).toContain('probe boom')
  })
})

// ── service 读面经清单缓存接线（临时 git 仓 + worktree list 计数）──
// 计数口径：vi 包装的 listWorktrees 即生产缺省执行器（runGit windowsHide）——其调用次数
// = git worktree list 子进程次数。followSeal 计数用例只数「worktree list」执行、不数其它
// git 调用，对后续 seal 通道 aheadBehind 调用形态改动稳健：无论 aheadBehind 是否
// 再读清单，经缓存后合计仍只执行一次 git worktree list。
// 本区判定前提是「缓存语义不含监听失效」（计数确定性）——一律显式 listWatch: false 关闭
// 监听挂接；监听接线行为由文末「清单监听生产接线与诊断缝」区专测。
describe('service 读面经清单缓存（真仓 fixture + worktree list 计数）', () => {
  const root = mkdtempSync(join(tmpdir(), 'wt-cache-1-3-'))
  const wt = join(root, 'wt-a')
  const norm = (p: string): string => p.replaceAll('\\', '/')
  const git = (args: string[], cwd = root): void => {
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@test', ...args],
      { cwd, windowsHide: true },
    )
  }
  const listCalls = (): number => vi.mocked(listWorktrees).mock.calls.length
  const extFor = (base: string) => ({
    getExtensionPoints: () => ({
      resolveProject: async (cwd: string) =>
        cwd === base || cwd.startsWith(base)
          ? { projectId: 'p1', projectRoot: base, isGit: true }
          : null,
      getWorktreeDir: (r: string) => join(r, '.forge', 'worktrees'),
    }),
  })

  beforeAll(() => {
    git(['init', '--initial-branch', 'main'])
    git(['commit', '--allow-empty', '-m', 'seed'])
    git(['worktree', 'add', '-b', 'feat/a', wt])
  })
  afterAll(() => {
    try {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      })
    } catch {
      // 清理 EPERM 为本机环境慢性问题（AV/索引句柄短暂持有——全部 git fixture 用例文件同症），
      // 不反噬用例结论；残留临时目录随盘清理。
    }
    invalidateWorktreeList()
    vi.mocked(listWorktrees).mockClear()
  })

  it('AC：同一项目根连续两次 list——第二次不起 git worktree list，清单与首次等价', async () => {
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: extFor(root),
      listWatch: false,
    })
    invalidateWorktreeList(root)
    vi.mocked(listWorktrees).mockClear()
    const first = await service.list({ projectRoot: root })
    expect(first.isGit).toBe(true)
    expect(listCalls()).toBe(1)
    const second = await service.list({ projectRoot: root })
    expect(listCalls()).toBe(1) // 缓存命中——零新执行
    expect(second.isGit).toBe(true)
    expect(second.entries.map((e) => `${norm(e.path)}@${e.branch}`)).toEqual(
      first.entries.map((e) => `${norm(e.path)}@${e.branch}`),
    )
  })

  it('AC：无链接工作树（worktrees 目录不存在）清单缓存同样生效', async () => {
    const soloRoot = mkdtempSync(join(tmpdir(), 'wt-cache-1-3-solo-'))
    try {
      git(['init', '--initial-branch', 'main'], soloRoot)
      git(['commit', '--allow-empty', '-m', 'seed'], soloRoot)
      const service = createWorktreeRpcService({
        workspaceRegistry: stubRegistry,
        gitWorktree: extFor(soloRoot),
        listWatch: false,
      })
      invalidateWorktreeList(soloRoot)
      vi.mocked(listWorktrees).mockClear()
      const first = await service.list({ projectRoot: soloRoot })
      expect(first.isGit).toBe(true)
      const second = await service.list({ projectRoot: soloRoot })
      expect(listCalls()).toBe(1) // 主树-only 仓库：第二次读取零 git 执行
      expect(second.entries.length).toBe(first.entries.length)
    } finally {
      try {
        rmSync(soloRoot, {
          recursive: true,
          force: true,
          maxRetries: 10,
          retryDelay: 100,
        })
      } catch {
        // 同上——环境慢性 EPERM，不反噬用例结论
      }
      invalidateWorktreeList(soloRoot)
    }
  }, 30_000) // 临时仓 git init/commit 真机耗时——放宽 vitest 缺省 5s 上界)

  it('AC：followSeal 一次重估——resolveBranch/listPresent/aheadBehind 清单读取合计只执行一次 git worktree list', async () => {
    const { persistence } = fakePersistence({}, { s1: { cwd: wt } })
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: extFor(root),
      sessionPersistence: persistence,
      listWatch: false,
    })
    invalidateWorktreeList(root)
    vi.mocked(listWorktrees).mockClear()
    const result = await service.seal({ sessionId: 's1', cwd: wt })
    expect(result.isGit).toBe(true)
    expect(result.binding).toEqual({ worktreePath: wt, branch: 'feat/a' })
    expect(listCalls()).toBe(1) // resolveBranch 首读落缓存；listPresent（与任何清单复读）全命中
  })

  it('AC：经服务建树/删树后清单缓存立即失效——下次 list 重新执行 git 并读到新清单', async () => {
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: extFor(root),
      listWatch: false,
    })
    invalidateWorktreeList(root)
    vi.mocked(listWorktrees).mockClear()
    await service.list({ projectRoot: root }) // 预热缓存
    expect(listCalls()).toBe(1)
    const wtB = join(root, 'wt-b')
    await service.create({
      projectRoot: root,
      path: wtB,
      branch: 'feat/b',
      base: 'main',
    })
    const afterCreate = await service.list({ projectRoot: root })
    expect(listCalls()).toBeGreaterThan(1) // 建树失效——list 重新执行（create 收尾清单读不经缓存，放行）
    expect(afterCreate.entries.some((e) => norm(e.path) === norm(wtB))).toBe(
      true,
    )
    await service.remove({ projectRoot: root, path: wtB })
    const afterRemove = await service.list({ projectRoot: root })
    expect(afterRemove.entries.some((e) => norm(e.path) === norm(wtB))).toBe(
      false,
    )
  })
})

// ── aheadBehind 缓存接入 service 与 seal ──
// 计数口径：vi 包装的 aheadBehind 即领先落后缓存的生产缺省执行器——调用次数 = git 探测
// 次数。aheadBehindOp 替身在场时 service 直走替身（替身计数不被缓存绕过——listRows 同缝），
// 本区用例一律不注入替身，证明缺省面经缓存；seal 用例用临时 git 仓走真实判定链。
// seal 用例走生产缺省清单读面——同样显式 listWatch: false（判定前提为缓存语义不含监听失效）。
describe('aheadBehind 通道与 seal 经领先落后缓存', () => {
  const rowsFor = () => [
    { path: WT_A, branch: 'feat/a', detached: false, bare: false },
  ]
  const rowsAsync = async () => rowsFor()
  const abCalls = (): number => vi.mocked(aheadBehind).mock.calls.length
  const originalAheadBehind = vi.mocked(aheadBehind).getMockImplementation()

  afterEach(() => {
    invalidateWorktreeList() // 清两族缓存（aheadBehind 缓存与清单缓存同链失效）
    vi.mocked(aheadBehind).mockClear()
    if (originalAheadBehind !== undefined)
      vi.mocked(aheadBehind).mockImplementation(originalAheadBehind)
  })

  it('AC：分支无上游的空结果进缓存——有效期内重复请求不重复探测上游', async () => {
    vi.mocked(aheadBehind).mockImplementation(async () => null)
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      listWorktreeRows: rowsAsync,
    })
    const first = await service.aheadBehind({
      projectRoot: 'C:/repo',
      path: WT_A,
    })
    const second = await service.aheadBehind({
      projectRoot: 'C:/repo',
      path: WT_A,
    })
    expect(first).toEqual({ counts: null })
    expect(second).toEqual({ counts: null })
    expect(abCalls()).toBe(1) // 第二次命中缓存——零新探测
  })

  it('AC：缓存有效期可经插件装载配置设定（aheadBehindTtlMs=0 → 每次重新探测）', async () => {
    vi.mocked(aheadBehind).mockImplementation(async () => ({
      ahead: 1,
      behind: 2,
    }))
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      listWorktreeRows: rowsAsync,
      aheadBehindTtlMs: 0, // 0ms 有效期——读取即过期，逐请求重探
    })
    const first = await service.aheadBehind({
      projectRoot: 'C:/repo',
      path: WT_A,
    })
    const second = await service.aheadBehind({
      projectRoot: 'C:/repo',
      path: WT_A,
    })
    expect(first).toEqual({ counts: { ahead: 1, behind: 2 } })
    expect(second).toEqual({ counts: { ahead: 1, behind: 2 } })
    expect(abCalls()).toBe(2)
  })

  it('AC：探测失败的结果不进缓存——下一次请求重新探测（degraded 标志保持）', async () => {
    const warns: string[] = []
    vi.mocked(aheadBehind).mockImplementation(async () => {
      throw new Error('probe boom')
    })
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      listWorktreeRows: rowsAsync,
      warn: (l) => warns.push(l),
    })
    const first = await service.aheadBehind({
      projectRoot: 'C:/repo',
      path: WT_A,
    })
    expect(first.counts).toBeNull()
    expect(first.degraded).toBe(true)
    expect(warns.join('\n')).toContain('worktree-ahead-behind-degraded')
    const second = await service.aheadBehind({
      projectRoot: 'C:/repo',
      path: WT_A,
    })
    expect(second.counts).toBeNull()
    expect(abCalls()).toBe(2) // 失败未落缓存——第二次重新探测
  })

  it('AC：checks 通道经缓存——两次 checks 只执行一次 aheadBehind 探测', async () => {
    vi.mocked(aheadBehind).mockImplementation(async () => ({
      ahead: 0,
      behind: 0,
    }))
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      listWorktreeRows: rowsAsync,
      worktreeStatusOp: async () => ({ dirtyCount: 0 }),
    })
    const c1 = await service.checks({ projectRoot: 'C:/repo', path: WT_A })
    const c2 = await service.checks({ projectRoot: 'C:/repo', path: WT_A })
    expect(c1.aheadCount).toBe(0)
    expect(c2.aheadCount).toBe(0)
    expect(abCalls()).toBe(1)
  })

  it('AC：seal 通道按配置有效期——aheadBehindTtlMs=0 时连续 seal 重新探测', async () => {
    vi.mocked(aheadBehind).mockImplementation(async () => ({
      ahead: 1,
      behind: 2,
    }))
    const { persistence } = fakePersistence({}, { s1: { cwd: WT_A } })
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      sessionPersistence: persistence,
      listWorktreeRows: rowsAsync,
      aheadBehindTtlMs: 0, // 0ms 有效期——seal 通道读取即过期，逐请求重探
    })
    const first = await service.seal({ sessionId: 's1', cwd: WT_A })
    const second = await service.seal({ sessionId: 's1', cwd: WT_A })
    expect(first.aheadBehind).toEqual({ ahead: 1, behind: 2 })
    expect(second.aheadBehind).toEqual({ ahead: 1, behind: 2 })
    expect(abCalls()).toBe(2) // seal 通道与 RPC 通道同一配置有效期——未命中缓存
  })

  it('AC：漂移边沿只记一次——seal 与 sealForSendGuard 交替调用共单通道', async () => {
    let listed: readonly { path: string; branch: string }[] = [
      { path: 'C:/repo', branch: 'main' },
    ]
    const diagLines: string[] = []
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: fakeExt,
      sessionPersistence: fakePersistence({}, { s1: { cwd: 'C:/repo' } })
        .persistence,
      listWorktreeEntries: async () => listed,
      listPresent: async () => ['C:/repo'],
      bindDriftDiag: (line) => diagLines.push(line),
    })
    // 首次 seal：无留痕 → 惰性补写，初始态零埋点
    await service.seal({ sessionId: 's1' })
    expect(diagLines).toEqual([])
    // 触发边沿经 sealForSendGuard 入口（发送拦截路径）——只记一次
    listed = [{ path: 'C:/repo', branch: 'feat/x' }]
    await service.sealForSendGuard({ sessionId: 's1' })
    // 同边沿再经 seal 入口（followSeal 路径）——同一 memo 不得重复埋点
    await service.seal({ sessionId: 's1' })
    expect(diagLines).toHaveLength(1)
    // 消除边沿经 sealForSendGuard 入口——同样只记一次
    listed = [{ path: 'C:/repo', branch: 'main' }]
    await service.sealForSendGuard({ sessionId: 's1' })
    await service.seal({ sessionId: 's1' })
    expect(diagLines).toHaveLength(2)
    expect(diagLines.join('\n')).toContain('bind-drift 触发')
    expect(diagLines.join('\n')).toContain('bind-drift 消除')
  })

  describe('seal 失败语义透传（临时 git 仓 + 真实判定链）', () => {
    const root = mkdtempSync(join(tmpdir(), 'wt-cache-2-2-'))
    const wt = join(root, 'wt-a')
    const git = (args: string[], cwd = root): void => {
      execFileSync(
        'git',
        ['-c', 'user.name=t', '-c', 'user.email=t@test', ...args],
        { cwd, windowsHide: true },
      )
    }
    const extFor = {
      getExtensionPoints: () => ({
        resolveProject: async (cwd: string) =>
          cwd === root || cwd.startsWith(root)
            ? { projectId: 'p1', projectRoot: root, isGit: true }
            : null,
        getWorktreeDir: (r: string) => join(r, '.forge', 'worktrees'),
      }),
    }

    beforeAll(() => {
      git(['init', '--initial-branch', 'main'])
      git(['commit', '--allow-empty', '-m', 'seed'])
      git(['worktree', 'add', '-b', 'feat/a', wt])
    })
    afterAll(() => {
      try {
        rmSync(root, {
          recursive: true,
          force: true,
          maxRetries: 10,
          retryDelay: 100,
        })
      } catch {
        // 清理 EPERM 为本机环境慢性问题（同 1.3 fixture 口径），不反噬用例结论
      }
    })

    it('AC：seal 探测失败不落缓存——seal aheadBehind 仍为 null，下次请求重新探测', async () => {
      vi.mocked(aheadBehind).mockImplementation(async () => {
        throw new Error('seal probe boom')
      })
      invalidateWorktreeList(root)
      const { persistence } = fakePersistence({}, { s1: { cwd: wt } })
      const service = createWorktreeRpcService({
        workspaceRegistry: stubRegistry,
        gitWorktree: extFor,
        sessionPersistence: persistence,
        listWatch: false,
      })
      const first = await service.seal({ sessionId: 's1', cwd: wt })
      expect(first.isGit).toBe(true)
      expect(first.aheadBehind).toBeNull() // 失败折 null——对外形状不变
      expect(abCalls()).toBe(1)
      const second = await service.seal({ sessionId: 's1', cwd: wt })
      expect(second.aheadBehind).toBeNull()
      expect(abCalls()).toBe(2) // 失败未落缓存——重新探测
    })

    it('AC：seal 走缓存——两次 seal（同树同分支）只探测一次', async () => {
      vi.mocked(aheadBehind).mockImplementation(async () => null)
      invalidateWorktreeList(root)
      const { persistence } = fakePersistence({}, { s1: { cwd: wt } })
      const service = createWorktreeRpcService({
        workspaceRegistry: stubRegistry,
        gitWorktree: extFor,
        sessionPersistence: persistence,
        listWatch: false,
      })
      const first = await service.seal({ sessionId: 's1', cwd: wt })
      const second = await service.seal({ sessionId: 's1', cwd: wt })
      expect(first.aheadBehind).toBeNull()
      expect(second.aheadBehind).toBeNull()
      expect(abCalls()).toBe(1) // 空结果（无上游）进缓存——第二次零探测
    })
  })
})

// ── 清单监听生产接线与诊断缝（临时 git 仓 + 假 watch 注入，经 createWorktreeRpcService
// 生产缺省路径驱动——不注入 listWorktreeRows 替身，证明装配可达）──
describe('清单监听生产接线与诊断缝', () => {
  const root = mkdtempSync(join(tmpdir(), 'wt-watch-wiring-'))
  const wt = join(root, 'wt-a')
  const git = (args: string[], cwd = root): void => {
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@test', ...args],
      { cwd, windowsHide: true },
    )
  }
  const extFor = {
    getExtensionPoints: () => ({
      resolveProject: async (cwd: string) =>
        cwd === root || cwd.startsWith(root)
          ? { projectId: 'p1', projectRoot: root, isGit: true }
          : null,
      getWorktreeDir: (r: string) => join(r, '.forge', 'worktrees'),
    }),
  }
  const settle = (): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, 20))

  beforeAll(() => {
    git(['init', '--initial-branch', 'main'])
    git(['commit', '--allow-empty', '-m', 'seed'])
    git(['worktree', 'add', '-b', 'feat/a', wt])
  })

  afterEach(() => {
    closeAllWorktreeListWatchers() // 用例隔离：清监听注册表（含退回集与公共目录记忆）
    invalidateWorktreeList()
    vi.mocked(listWorktrees).mockClear()
  })

  afterAll(() => {
    try {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      })
    } catch {
      // 清理 EPERM 为本机环境慢性问题（同其它 git fixture 口径），不反噬用例结论
    }
    closeAllWorktreeListWatchers()
    invalidateWorktreeList()
  })

  it('首次缓存读取挂监听；监听事件失效后下一次读取重新执行 git 并返回新分支', async () => {
    const watched: Array<{
      path: string
      onChange: (filename?: string) => void
    }> = []
    const debugs: string[] = []
    const service = createWorktreeRpcService({
      workspaceRegistry: stubRegistry,
      gitWorktree: extFor,
      debugDiag: (l) => debugs.push(l),
      listWatchDeps: {
        resolveCommonDir: async () => root,
        pathExists: async () => true,
        watch: (path, _recursive, onChange) => {
          watched.push({ path, onChange })
          return { close: () => {} }
        },
      },
    })
    const first = await service.list({ projectRoot: root })
    expect(first.isGit).toBe(true)
    await settle() // 监听异步装配（fire-and-forget）——等装配落地
    expect(watched.length).toBeGreaterThan(0) // 首次缓存读取挂上了文件监听
    const callsAfterFirst = vi.mocked(listWorktrees).mock.calls.length
    await service.list({ projectRoot: root })
    expect(vi.mocked(listWorktrees).mock.calls.length).toBe(callsAfterFirst) // 缓存命中——零新执行
    expect(debugs.join('\n')).toContain('worktree-list-cache-hit')
    // 检出其它分支（HEAD 变化）→ 监听事件 → 失效
    git(['checkout', '-b', 'feat/watched'])
    const firstWatch = watched.at(0)
    if (firstWatch === undefined) throw new Error('expected first watch handle')
    firstWatch.onChange('HEAD')
    const third = await service.list({ projectRoot: root })
    expect(vi.mocked(listWorktrees).mock.calls.length).toBe(callsAfterFirst + 1) // 失效后重新执行 git
    expect(third.entries.map((e) => e.branch)).toContain('feat/watched') // 返回新分支
  }, 30_000)

  it('监听退回：warn 缝收到 info 行、退回后绕缓存每次直读、全程零 console 直落', async () => {
    const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const errors: Array<(cause: Error) => void> = []
      const warns: string[] = []
      const debugs: string[] = []
      const service = createWorktreeRpcService({
        workspaceRegistry: stubRegistry,
        gitWorktree: extFor,
        warn: (l) => warns.push(l),
        debugDiag: (l) => debugs.push(l),
        listWatchDeps: {
          resolveCommonDir: async () => root,
          pathExists: async () => true,
          watch: (_path, _recursive, _onChange, onError) => {
            errors.push(onError)
            return { close: () => {} }
          },
        },
      })
      await service.list({ projectRoot: root })
      await settle()
      const onError = errors.at(0)
      if (onError === undefined) throw new Error('expected watch error handler')
      onError(new Error('watch boom')) // 监听运行中出错 → 退回不缓存
      await settle()
      expect(warns.join('\n')).toContain('worktree-list-watch-fallback') // info 级经 warn 缝
      const callsBefore = vi.mocked(listWorktrees).mock.calls.length
      const after = await service.list({ projectRoot: root })
      expect(after.isGit).toBe(true) // 退回后 list 结果与无缓存时一致
      expect(vi.mocked(listWorktrees).mock.calls.length).toBe(callsBefore + 1) // 绕缓存直读
      expect(debugs.join('\n')).not.toContain('worktree-list-cache-hit') // 退回后无缓存命中
      expect(consoleSpy).not.toHaveBeenCalled() // 命中与退回均不直落 console
    } finally {
      consoleSpy.mockRestore()
    }
  }, 30_000)
})
