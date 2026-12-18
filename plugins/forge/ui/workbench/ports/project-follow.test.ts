import { describe, expect, it, vi } from 'vitest'
import type {
  ISessions,
  SessionSummary,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type { IWorkspaces } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type {
  ForgeOverviewContext,
  ForgeWorkbenchBridge,
  WorkbenchBridgeStoreCtxFace,
} from '@dsh-forge/lib-ui/workbench-service'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import { WorkspaceId } from '@deepseek-ai/dsh-workspace'
import { officialProjectFollow } from './project-follow.js'
import type { WorkbenchAnchorServices } from './project-anchor.js'
import type { WorkbenchDiagPayload } from './workbench-faces.js'

declare module '@deepseek-ai/dsh-api-session-controller/client' {
  interface SessionReferenceSourceMap {
    mainView: number
  }
}

type SessionsServiceFace = Pick<ISessions, 'list'>
type WorkspacesServiceFace = Pick<IWorkspaces, 'list'>
type SessionListSnapshot = ReturnType<ISessions['list']['getSnapshot']>
type WorkspaceListSnapshot = ReturnType<IWorkspaces['list']['getSnapshot']>

function storeOf<T>(
  snapshot: T,
  listeners: (() => void)[] = [],
): { getSnapshot(): T; subscribe(l: () => void): () => void } {
  return {
    getSnapshot: () => snapshot,
    subscribe: (l: () => void) => {
      listeners.push(l)
      return () => {
        const i = listeners.indexOf(l)
        if (i >= 0) listeners.splice(i, 1)
      }
    },
  }
}

function sessionsServiceOf(snapshot: SessionListSnapshot): SessionsServiceFace {
  return { list: storeOf(snapshot) }
}

function workspacesServiceOf(
  snapshot: WorkspaceListSnapshot,
): WorkspacesServiceFace {
  return { list: storeOf(snapshot) }
}

function sessionRowOf(id: SessionId, mainView: number): SessionSummary {
  return {
    id,
    displayTitle: id,
    running: false,
    blank: false,
    updatedAt: 0,
    retainedBy: { mainView },
  }
}

const SESSION_S1 = SessionId('s-1')

const SESSIONS: SessionListSnapshot = {
  ids: [SESSION_S1],
  byId: { [SESSION_S1]: sessionRowOf(SESSION_S1, 1) },
  phase: 'pending',
  projectionsBySession: {},
}

const WORKSPACES: WorkspaceListSnapshot = {
  items: [
    {
      workspaceId: WorkspaceId('ws-1'),
      path: 'D:\\ws\\a',
      title: 'a',
      sessionIds: [SESSION_S1],
      createdAt: '',
      updatedAt: '',
    },
  ],
  archivedSessionIds: [],
  pinnedSessionIds: [],
  state: 'idle',
  phase: 'pending',
  error: null,
}

function bridgeFaceOf(): {
  bridge: ForgeWorkbenchBridge
  setOverview(context: ForgeOverviewContext): void
} {
  let snapshot = { overview: { projectId: null, workspaceId: null } }
  const listeners = new Set<() => void>()
  const notify = (): void => {
    for (const listener of listeners) listener()
  }
  return {
    bridge: {
      subscribe(listener: () => void): () => void {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
      getSnapshot: () => snapshot,
      setOverviewContext(context: ForgeOverviewContext): void {
        snapshot = { ...snapshot, overview: context }
        notify()
      },
      openTaskFocus: (): void => undefined,
      openTaskDrawer: (): void => undefined,
      closeTaskDrawer: (): void => undefined,
      openTaskTransition: (): void => undefined,
    },
    setOverview(context: ForgeOverviewContext): void {
      snapshot = { ...snapshot, overview: context }
      notify()
    },
  }
}

function ctxFaceOf(
  bridge: ForgeWorkbenchBridge | undefined,
): WorkbenchBridgeStoreCtxFace & {
  setBridge(next: ForgeWorkbenchBridge | undefined): void
} {
  let current = bridge
  const serviceListeners = new Set<(name: string) => void>()
  return {
    get: (name) => (name === 'forgeWorkbench' ? current : undefined),
    on: (event, listener) => {
      serviceListeners.add(listener)
      return () => {
        serviceListeners.delete(listener)
      }
    },
    setBridge(next: ForgeWorkbenchBridge | undefined): void {
      current = next
      for (const listener of serviceListeners) listener('forgeWorkbench')
    },
  }
}

function fallbackServicesOf(
  resolve: (path: string) => Promise<string | undefined>,
): {
  sessions: SessionsServiceFace
  workspaces: WorkspacesServiceFace
  resolveProjectId: (path: string) => Promise<string | undefined>
} {
  return {
    sessions: sessionsServiceOf(SESSIONS),
    workspaces: workspacesServiceOf(WORKSPACES),
    resolveProjectId: resolve,
  }
}

function fallbackSourceOf(
  resolve: (path: string) => Promise<string | undefined>,
): () => WorkbenchAnchorServices | undefined {
  return () => fallbackServicesOf(resolve)
}

const flush = async (): Promise<void> => {
  await Promise.resolve()
  await Promise.resolve()
}

describe('officialProjectFollow（桥锚 + 自解析回退）', () => {
  it('桥锚在场 = current() 恒桥值（回退不覆盖桥锚）', async () => {
    const { bridge, setOverview } = bridgeFaceOf()
    setOverview({ projectId: 'p-bridge', workspaceId: null })
    const resolve = vi.fn(async () => 'p-fallback')
    const face = officialProjectFollow(
      ctxFaceOf(bridge),
      fallbackSourceOf(resolve),
    )
    expect(face !== undefined).toBe(true)
    const unsubscribe = face?.subscribe(() => undefined)
    await flush()
    expect(face?.current()?.projectId).toBe('p-bridge')
    expect(face?.current()).toEqual({ projectId: 'p-bridge' })
    expect(resolve).not.toHaveBeenCalled()
    unsubscribe?.()
  })

  it('桥锚 null + 回退命中 = current() 为解析值并通知订阅者', async () => {
    const { bridge } = bridgeFaceOf()
    const updates: Array<string | null | undefined> = []
    const face = officialProjectFollow(
      ctxFaceOf(bridge),
      fallbackSourceOf(async () => 'p-fallback'),
    )
    expect(face !== undefined).toBe(true)
    const unsubscribe = face?.subscribe(() => {
      updates.push(face?.current()?.projectId ?? null)
    })
    await flush()
    await flush()
    expect(face?.current()?.projectId).toBe('p-fallback')
    expect(updates).toContain('p-fallback')
    unsubscribe?.()
  })

  it('回退源解析未命中 = current() null（诚实无锚）', async () => {
    const { bridge } = bridgeFaceOf()
    const face = officialProjectFollow(
      ctxFaceOf(bridge),
      fallbackSourceOf(async () => undefined),
    )
    expect(face !== undefined).toBe(true)
    const unsubscribe = face?.subscribe(() => undefined)
    await flush()
    expect(face?.current()?.projectId).toBeNull()
    unsubscribe?.()
  })

  it('桥锚后写入 = 桥值接管（回退值让位）', async () => {
    const { bridge, setOverview } = bridgeFaceOf()
    const face = officialProjectFollow(
      ctxFaceOf(bridge),
      fallbackSourceOf(async () => 'p-fallback'),
    )
    expect(face !== undefined).toBe(true)
    const unsubscribe = face?.subscribe(() => undefined)
    await flush()
    expect(face?.current()?.projectId).toBe('p-fallback')
    setOverview({ projectId: 'p-bridge', workspaceId: null })
    expect(face?.current()?.projectId).toBe('p-bridge')
    unsubscribe?.()
  })
})

describe('officialProjectFollow（调用期现查——回退服务注册刻缺席时序）', () => {
  it('先注册（服务缺席）后到服务：getter 现查后回退仍解析出项目锚', async () => {
    const { bridge, setOverview } = bridgeFaceOf()
    let services: WorkbenchAnchorServices | undefined
    const diag: WorkbenchDiagPayload[] = []
    const face = officialProjectFollow(
      ctxFaceOf(bridge),
      () => services,
      (payload) => diag.push(payload),
    )
    expect(face !== undefined).toBe(true)
    const updates: Array<string | null | undefined> = []
    const unsubscribe = face?.subscribe(() => {
      updates.push(face?.current()?.projectId ?? null)
    })
    await flush()
    expect(face?.current()?.projectId).toBeNull()
    services = fallbackServicesOf(async () => 'p-late')
    setOverview({ projectId: null, workspaceId: null })
    await flush()
    await flush()
    expect(face?.current()?.projectId).toBe('p-late')
    expect(updates).toContain('p-late')
    unsubscribe?.()
  })

  it('回退服务走死（sessions/workspaces 缺席）= forge-workbench.* warn 留痕一次', async () => {
    const { bridge } = bridgeFaceOf()
    const diag: WorkbenchDiagPayload[] = []
    const face = officialProjectFollow(
      ctxFaceOf(bridge),
      () => undefined,
      (payload) => diag.push(payload),
    )
    expect(face !== undefined).toBe(true)
    const unsubscribe = face?.subscribe(() => undefined)
    await flush()
    const absent = diag.filter(
      (row) => row.event === 'forge-workbench.project-follow-services-absent',
    )
    expect(absent).toHaveLength(1)
    expect(absent[0]!.level).toBe('warn')
    unsubscribe?.()
  })

  it('回退解析走死（锚 null）= forge-workbench.* warn 留痕，不静默', async () => {
    const { bridge } = bridgeFaceOf()
    const diag: WorkbenchDiagPayload[] = []
    const face = officialProjectFollow(
      ctxFaceOf(bridge),
      fallbackSourceOf(async () => undefined),
      (payload) => diag.push(payload),
    )
    expect(face !== undefined).toBe(true)
    const unsubscribe = face?.subscribe(() => undefined)
    await flush()
    const unresolved = diag.filter(
      (row) => row.event === 'forge-workbench.project-follow-anchor-unresolved',
    )
    expect(unresolved).toHaveLength(1)
    expect(unresolved[0]!.level).toBe('warn')
    unsubscribe?.()
  })
})
