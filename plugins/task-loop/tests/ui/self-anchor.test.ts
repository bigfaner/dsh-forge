// 概览锚自解析缝门测：活跃判读/归属行窄读/resolve 编排 + 服务缝双通道取法。
import { describe, expect, it } from 'vitest'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { IWorkspaces } from '@deepseek-ai/dsh-api-workspace-controller/client'
import {
  anchorWorkspacePathOf,
  installSelfAnchorFiber,
  resolveSelfAnchor,
  selfAnchorSourceOf,
  type SelfAnchorServices,
} from '../../ui/self-anchor.js'

type SessionsServiceFace = Pick<ISessions, 'list'>
type WorkspacesServiceFace = Pick<IWorkspaces, 'list'>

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

function sessionsServiceOf(snapshot: object): SessionsServiceFace {
  return { list: storeOf(snapshot) as ISessions['list'] }
}

function workspacesServiceOf(snapshot: object): WorkspacesServiceFace {
  return { list: storeOf(snapshot) as IWorkspaces['list'] }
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

const SESSIONS = {
  byId: {
    's-1': { id: 's-1', retainedBy: { mainView: 1 } },
    's-2': { id: 's-2', retainedBy: { mainView: 0 } },
  },
}

const WORKSPACES = {
  items: [
    { workspaceId: 'ws-1', path: 'Z:\\repo-a', sessionIds: ['s-2'] },
    { workspaceId: 'ws-2', path: 'Z:\\repo-b', sessionIds: ['s-1'] },
  ],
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
          sessionsServiceOf({ byId: {} }),
          workspacesServiceOf(WORKSPACES),
        ),
      ),
    ).resolves.toBeUndefined()
    await expect(
      resolveSelfAnchor(
        servicesOf(
          sessionsServiceOf(SESSIONS),
          workspacesServiceOf({ items: [] }),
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
