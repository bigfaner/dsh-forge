import { describe, expect, it, vi } from 'vitest'
import type {
  ISessions,
  SessionSummary,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type { IWorkspaces } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import { WorkspaceId } from '@deepseek-ai/dsh-workspace'
import { resolveWorkbenchAnchor } from './project-anchor.js'

declare module '@deepseek-ai/dsh-api-session-controller/client' {
  interface SessionReferenceSourceMap {
    mainView: number
  }
}

type SessionsServiceFace = Pick<ISessions, 'list'>
type WorkspacesServiceFace = Pick<IWorkspaces, 'list'>
type SessionListSnapshot = ReturnType<ISessions['list']['getSnapshot']>
type WorkspaceListSnapshot = ReturnType<IWorkspaces['list']['getSnapshot']>

function storeOf<T>(snapshot: T): {
  getSnapshot(): T
  subscribe(l: () => void): () => void
} {
  return {
    getSnapshot: () => snapshot,
    subscribe: () => (): void => undefined,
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

function byIdOf(rows: readonly SessionSummary[]): SessionListSnapshot['byId'] {
  const byId: SessionListSnapshot['byId'] = {}
  for (const row of rows) byId[row.id] = row
  return byId
}

const SESSION_S1 = SessionId('s-1')

const SESSIONS: SessionListSnapshot = {
  ids: [SESSION_S1],
  byId: byIdOf([sessionRowOf(SESSION_S1, 1)]),
  phase: 'pending',
  projectionsBySession: {},
}

const EMPTY_SESSIONS: SessionListSnapshot = {
  ids: [],
  byId: {},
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

describe('resolveWorkbenchAnchor（自解析回退链）', () => {
  it('活跃会话 → 归属行 path → 归属裁决命中 = 项目锚', async () => {
    const resolve = vi.fn(async () => 'p-1')
    const anchor = await resolveWorkbenchAnchor(
      sessionsServiceOf(SESSIONS),
      workspacesServiceOf(WORKSPACES),
      resolve,
    )
    expect(anchor).toEqual({ projectId: 'p-1', workspaceId: 'ws-1' })
    expect(resolve).toHaveBeenCalledWith('D:\\ws\\a')
  })

  it('活跃会话缺席（零在留行）= null（零解析调用）', async () => {
    const resolve = vi.fn(async () => 'p-1')
    const anchor = await resolveWorkbenchAnchor(
      sessionsServiceOf(EMPTY_SESSIONS),
      workspacesServiceOf(WORKSPACES),
      resolve,
    )
    expect(anchor).toBeNull()
    expect(resolve).not.toHaveBeenCalled()
  })

  it('会话不在归属行任一 sessionIds（零绑定）= null', async () => {
    const anchor = await resolveWorkbenchAnchor(
      sessionsServiceOf(SESSIONS),
      workspacesServiceOf({
        ...WORKSPACES,
        items: [{ ...WORKSPACES.items[0]!, sessionIds: [] }],
      }),
      async () => 'p-1',
    )
    expect(anchor).toBeNull()
  })

  it('归属裁决未命中/抛错 = null（fail-soft 不上抛）', async () => {
    const miss = await resolveWorkbenchAnchor(
      sessionsServiceOf(SESSIONS),
      workspacesServiceOf(WORKSPACES),
      async () => undefined,
    )
    expect(miss).toBeNull()
    const boom = await resolveWorkbenchAnchor(
      sessionsServiceOf(SESSIONS),
      workspacesServiceOf(WORKSPACES),
      async () => {
        throw new Error('resolve failed')
      },
    )
    expect(boom).toBeNull()
  })

  it('服务缺席 = null（sessions/workspaces 任一缺席均不解析）', async () => {
    expect(
      await resolveWorkbenchAnchor(undefined, undefined, async () => 'p'),
    ).toBeNull()
    expect(
      await resolveWorkbenchAnchor(
        sessionsServiceOf(SESSIONS),
        undefined,
        async () => 'p-1',
      ),
    ).toBeNull()
  })
})
