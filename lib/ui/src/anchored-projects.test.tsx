;(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import {
  MainSessionAnchor,
  isWorkspacesSnapshot,
  readMainSessionId,
  useAnchoredProjects,
  type AnchoredProjects,
} from './anchored-projects.js'
import type {
  KitHookState,
  KitSelectorHook,
  LedgerWorkspacesSnapshot,
} from './kit-types.js'

const kitState: KitHookState = {
  items: [{ workspaceId: 'ws-1', sessionIds: ['s-1'] }],
}

const useTestKit: KitSelectorHook = (selector) => selector(kitState)

const mainState: KitHookState = {
  byId: {
    's-1': { id: 's-1', retainedBy: { mainView: 1 } },
    's-2': { id: 's-2', retainedBy: { mainView: 0 } },
  },
}

const useMainKit: KitSelectorHook = (selector) => selector(mainState)

function createFakeSource(label: string) {
  const seen: (LedgerWorkspacesSnapshot | null)[] = []
  let retryCount = 0
  let silentCount = 0
  const useProjects = (
    snap: LedgerWorkspacesSnapshot | null,
  ): readonly [string, () => void, () => void] => {
    seen.push(snap)
    return [
      `${label}:${snap === null ? 'idle' : 'ready'}`,
      () => {
        retryCount++
      },
      () => {
        silentCount++
      },
    ]
  }
  return { useProjects, seen, counts: () => ({ retryCount, silentCount }) }
}

let root: Root | undefined
let container: HTMLDivElement | undefined

function mountHarness<P>(
  setup: () => AnchoredProjects<P>,
  capture: (result: AnchoredProjects<P>) => void,
): void {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  const Probe = () => {
    const result = setup()
    capture(result)
    return result.anchor
  }
  act(() => {
    root?.render(<Probe />)
  })
}

afterEach(() => {
  if (root !== undefined) {
    act(() => {
      root?.unmount()
    })
    root = undefined
  }
  container?.remove()
  container = undefined
})

describe('isWorkspacesSnapshot', () => {
  it('items 数组在场为快照；缺省/漂移/null 降级 false', () => {
    expect(isWorkspacesSnapshot(kitState)).toBe(true)
    expect(isWorkspacesSnapshot({})).toBe(false)
    expect(isWorkspacesSnapshot({ byId: {} })).toBe(false)
    expect(isWorkspacesSnapshot(null)).toBe(false)
  })
})

describe('readMainSessionId', () => {
  it('取 retainedBy.mainView > 0 的会话行 id；缺省 → null', () => {
    expect(readMainSessionId(useMainKit)).toBe('s-1')
    expect(readMainSessionId(useTestKit)).toBeNull()
  })
})

describe('MainSessionAnchor', () => {
  it('效应上抛主视图会话 id', () => {
    let received: string | null | undefined
    const AnchorProbe = () => (
      <MainSessionAnchor
        hook={useMainKit}
        onChange={(sessionId) => {
          received = sessionId
        }}
      />
    )
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => {
      root?.render(<AnchorProbe />)
    })
    expect(received).toBe('s-1')
  })
})

describe('useAnchoredProjects', () => {
  it('数据源 A + kit hook 在场：快照经锚效应窄化上抛，刷新动作直通数据源', () => {
    const sourceA = createFakeSource('A')
    let captured: AnchoredProjects<string> | undefined
    mountHarness(
      () =>
        useAnchoredProjects({
          useProjects: sourceA.useProjects,
          useWorkspaces: useTestKit,
        }),
      (result) => {
        captured = result
      },
    )
    expect(captured?.anchor).not.toBeNull()
    expect(sourceA.seen).toEqual([null, kitState])

    expect(captured?.workspaces).toBe(kitState)
    expect(captured?.projects).toBe('A:ready')
    expect(sourceA.seen[1]).toBe(kitState)

    act(() => {
      captured?.retry()
    })
    expect(sourceA.counts().retryCount).toBe(1)
    act(() => {
      captured?.silentRefresh()
    })
    expect(sourceA.counts().silentCount).toBe(1)
    expect(sourceA.seen.at(-1)).toBe(kitState)
  })

  it('数据源 B + kit hook 缺席：anchor 为 null、workspaces 保持 null、快照入参恒 null', () => {
    const sourceB = createFakeSource('B')
    let captured: AnchoredProjects<string> | undefined
    mountHarness(
      () => useAnchoredProjects({ useProjects: sourceB.useProjects }),
      (result) => {
        captured = result
      },
    )
    expect(captured?.projects).toBe('B:idle')
    expect(captured?.workspaces).toBeNull()
    expect(captured?.anchor).toBeNull()
    expect(sourceB.seen).toEqual([null])
    expect(sourceB.counts()).toEqual({ retryCount: 0, silentCount: 0 })
  })

  it('漂移快照窄化降级为 null（数据源收到 null 而非劣形对象）', () => {
    const driftedKit: KitSelectorHook = (selector) => selector({ byId: {} })
    const source = createFakeSource('C')
    let captured: AnchoredProjects<string> | undefined
    mountHarness(
      () =>
        useAnchoredProjects({
          useProjects: source.useProjects,
          useWorkspaces: driftedKit,
        }),
      (result) => {
        captured = result
      },
    )
    expect(captured?.workspaces).toBeNull()
    expect(captured?.anchor).not.toBeNull()
    expect(source.seen.at(-1)).toBeNull()
  })
})
