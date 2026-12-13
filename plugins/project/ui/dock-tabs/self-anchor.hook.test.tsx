// @vitest-environment happy-dom
// useActiveSessionId（当前打开会话——主视图在留会话 activeSessionIdOf 判读的 hook 面）：
// services 缺席 = undefined；快照在留行命中 = 该会话 id；快照订阅驱动重算。
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { useActiveSessionId, type SelfAnchorServices } from './self-anchor.js'

interface SessionRowFixture {
  readonly id: string
  readonly retainedBy: { readonly mainView?: number }
}

function servicesOfSession(store: {
  readonly getSnapshot: () => {
    readonly byId: Record<string, SessionRowFixture>
  }
  readonly subscribe?: (listener: () => void) => (() => void) | undefined
}): SelfAnchorServices {
  return {
    sessions: { list: store } as SelfAnchorServices['sessions'],
    workspaces: { list: {} } as SelfAnchorServices['workspaces'],
  }
}

describe('useActiveSessionId', () => {
  it('services 缺席 = undefined；在留行命中 = 该会话 id；快照变更即重算', async () => {
    let byId: Record<string, SessionRowFixture> = {
      s1: { id: 's1', retainedBy: { mainView: 1 } },
    }
    let notify: (() => void) | undefined
    const store = {
      getSnapshot: () => ({ byId }),
      subscribe: (listener: () => void) => {
        notify = listener
        return () => {}
      },
    }
    const seen: (string | undefined)[] = []
    const host = document.createElement('div')
    const root = createRoot(host)
    const Probe = ({
      services,
    }: {
      readonly services: SelfAnchorServices | undefined
    }): null => {
      seen.push(useActiveSessionId(services))
      return null
    }
    try {
      await act(async () => {
        root.render(<Probe services={undefined} />)
      })
      expect(seen.at(-1)).toBeUndefined()
      await act(async () => {
        root.render(<Probe services={servicesOfSession(store)} />)
      })
      expect(seen.at(-1)).toBe('s1')
      // 快照订阅驱动重算（主视图切到另一会话即跟上）
      byId = { s2: { id: 's2', retainedBy: { mainView: 1 } } }
      await act(async () => {
        notify?.()
      })
      expect(seen.at(-1)).toBe('s2')
      // 无在留行（主视图空）= undefined
      byId = {}
      await act(async () => {
        notify?.()
      })
      expect(seen.at(-1)).toBeUndefined()
    } finally {
      await act(async () => {
        root.unmount()
      })
    }
  })
})
