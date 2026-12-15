// 概览锚自解析缝门测：活跃判读/归属行窄读/resolve 编排 + 服务缝双通道取法。
import { describe, expect, it } from 'vitest'
import type {
  ISessions,
  SessionSummary,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type { IWorkspaces } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import { WorkspaceId } from '@deepseek-ai/dsh-workspace'
import {
  anchorWorkspacePathOf,
  installSelfAnchorFiber,
  resolveSelfAnchor,
  selfAnchorSourceOf,
  type SelfAnchorServices,
} from '../../ui/self-anchor.js'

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

function servicesOf(
  sessions: SessionsServiceFace,
  workspaces: WorkspacesServiceFace,
  resolved: (string | undefined)[] = ['proj-1'],
): SelfAnchorServices & { resolvedPaths: string[] } {
  const resolvedPaths: string[] = []
  return {
    resolvedPaths,
    sessionsList: () => sessions,
    workspacesList: () => workspaces,
    resolveProjectId: async (path) => {
      resolvedPaths.push(path)
      return resolved[resolvedPaths.length - 1]
    },
  }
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
const SESSION_S2 = SessionId('s-2')

const SESSIONS: SessionListSnapshot = {
  ids: [SESSION_S1, SESSION_S2],
  byId: byIdOf([sessionRowOf(SESSION_S1, 1), sessionRowOf(SESSION_S2, 0)]),
  phase: 'pending',
  projectionsBySession: {},
}

const WORKSPACES: WorkspaceListSnapshot = {
  items: [
    {
      workspaceId: WorkspaceId('ws-1'),
      path: 'Z:\\repo-a',
      title: 'repo-a',
      sessionIds: [SESSION_S2],
      createdAt: '',
      updatedAt: '',
    },
    {
      workspaceId: WorkspaceId('ws-2'),
      path: 'Z:\\repo-b',
      title: 'repo-b',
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

describe('概览锚自解析', () => {
  it('resolveSelfAnchor：活跃会话 → workspace path → 解析缝项目 id', async () => {
    const services = servicesOf(
      sessionsServiceOf(SESSIONS),
      workspacesServiceOf(WORKSPACES),
    )
    await expect(resolveSelfAnchor(services)).resolves.toBe('proj-1')
    expect(services.resolvedPaths).toEqual(['Z:\\repo-b'])
  })

  it('anchorWorkspacePathOf：归属行 sessionIds 含活跃会话 → path；漂移 = undefined', () => {
    expect(anchorWorkspacePathOf(workspacesServiceOf(WORKSPACES), 's-1')).toBe(
      'Z:\\repo-b',
    )
    expect(
      anchorWorkspacePathOf(workspacesServiceOf(WORKSPACES), 's-9'),
    ).toBeUndefined()
  })

  it('resolveSelfAnchor：任一环缺席（无活跃会话/无归属行/解析 undefined）= undefined', async () => {
    await expect(
      resolveSelfAnchor(
        servicesOf(
          sessionsServiceOf({
            ids: [],
            byId: {},
            phase: 'pending',
            projectionsBySession: {},
          }),
          workspacesServiceOf(WORKSPACES),
        ),
      ),
    ).resolves.toBeUndefined()
    await expect(
      resolveSelfAnchor(
        servicesOf(
          sessionsServiceOf(SESSIONS),
          workspacesServiceOf({
            items: [],
            archivedSessionIds: [],
            pinnedSessionIds: [],
            state: 'idle',
            phase: 'pending',
            error: null,
          }),
        ),
      ),
    ).resolves.toBeUndefined()
    await expect(
      resolveSelfAnchor(
        servicesOf(
          sessionsServiceOf(SESSIONS),
          workspacesServiceOf(WORKSPACES),
          [undefined],
        ),
      ),
    ).resolves.toBeUndefined()
    await expect(
      resolveSelfAnchor({
        sessionsList: () => sessionsServiceOf(SESSIONS),
        workspacesList: () => workspacesServiceOf(WORKSPACES),
        resolveProjectId: async () => {
          throw new Error('resolver down')
        },
      }),
    ).rejects.toThrow('resolver down')
  })

  it('快照读取抛错（store 漂移）= undefined 不外抛', async () => {
    const deadList = {
      getSnapshot: () => {
        throw new Error('store gone')
      },
      subscribe: () => () => {},
    }
    await expect(
      resolveSelfAnchor({
        sessionsList: () => ({ list: deadList as ISessions['list'] }),
        workspacesList: () => ({ list: deadList as IWorkspaces['list'] }),
        resolveProjectId: async () => 'proj-1',
      }),
    ).resolves.toBeUndefined()
  })
})

describe('sessions/workspaces 服务缝双通道取法（inject 正门 + reflect 回退）', () => {
  it('未装持有位 = reflect 回退值直通（缺席宿主语义不变）', () => {
    installSelfAnchorFiber(undefined)
    const fallbackSessions = sessionsServiceOf(SESSIONS)
    expect(selfAnchorSourceOf('sessions', fallbackSessions)).toBe(
      fallbackSessions,
    )
    expect(selfAnchorSourceOf('workspaces', undefined)).toBeUndefined()
  })

  it('装载持有位后正门优先；持有位缺席键仍取回退', () => {
    const sessions = sessionsServiceOf(SESSIONS)
    const fallbackWorkspaces = workspacesServiceOf(WORKSPACES)
    installSelfAnchorFiber({ sessions })
    expect(selfAnchorSourceOf('sessions', undefined)).toBe(sessions)
    expect(selfAnchorSourceOf('workspaces', fallbackWorkspaces)).toBe(
      fallbackWorkspaces,
    )
  })

  it('持有位属性读取抛错（fiber 撤销后门控拒绝）= 退回退通道不外抛', () => {
    const fallbackSessions = sessionsServiceOf(SESSIONS)
    const dead = {
      get sessions(): SessionsServiceFace {
        throw new Error('cannot get property without inject')
      },
    }
    installSelfAnchorFiber(dead)
    expect(selfAnchorSourceOf('sessions', fallbackSessions)).toBe(
      fallbackSessions,
    )
    installSelfAnchorFiber(undefined)
  })
})
