import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest' // @vitest-environment happy-dom -- hook effect 编排测试需 document（visibilitychange 面）
import { createRoot } from 'react-dom/client'
import type { TaskCard } from '@dsh-forge/lib-api/dto/forge'
import type {
  ForgeRpcClient,
  TasksChangedSubscribe,
} from '../../rpc-channels.js'
import {
  CONTAINER_FETCH_DEBOUNCE_MS,
  useTaskContainerCards,
} from './task-tab-data.js'
import { cardFixture } from './task-tab-model.test.js'

const CARDS: TaskCard[] = [
  cardFixture({ source: { kind: 'feature', slug: 'spec-a' } }),
]

function recordingClient(): {
  client: ForgeRpcClient
  listCalls: number[]
} {
  const listCalls: number[] = []
  const fail = (): Promise<never> => Promise.reject(new Error('不应调用'))
  const list = async (): Promise<TaskCard[]> => {
    listCalls.push(listCalls.length + 1)
    return [...CARDS]
  }
  const client: ForgeRpcClient = {
    projects: {
      register: fail,
      list: fail,
      get: fail,
      update: fail,
      reconcile: fail,
    },
    fs: { listDir: fail },
    knowledge: {
      browse: fail,
      listEntries: fail,
      entryDetail: fail,
      heat: fail,
      sessionRecall: fail,
      entryAction: fail,
      recallFeedback: fail,
    },
    tasks: {
      transition: fail,
      query: fail,
      validateFeatureTasks: fail,
      list,
      stats: fail,
      graph: fail,
      detail: fail,
      sessionLinks: fail,
    },
    bugs: { list: fail, commitFiles: fail, fileDiff: fail },
    docs: { read: fail, openExternal: fail },
    settings: { get: fail, set: fail },
    worktree: {
      list: fail,
      create: fail,
      delete: fail,
      aheadBehind: fail,
      branches: fail,
      checks: fail,
      seal: fail,
      select: fail,
      selected: fail,
      resolve: fail,
      ensureWorkspace: fail,
      followSeal: fail,
    },
  }
  return { client, listCalls }
}

function manualSubscribe(): {
  subscribe: TasksChangedSubscribe
  emit: () => void
} {
  let listener: ((payload: { projectId: string }) => void) | undefined
  return {
    subscribe: (cb) => {
      listener = cb
      return () => {
        listener = undefined
      }
    },
    emit: () => listener?.({ projectId: 'p-1' }),
  }
}

function setHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    value: hidden,
  })
  document.dispatchEvent(new Event('visibilitychange'))
}

async function mountHook(input: {
  client: ForgeRpcClient
  underlying?: TasksChangedSubscribe
}): Promise<{ cleanup: () => Promise<void> }> {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  await act(async () => {
    root.render(
      <Probe
        projectId="p-1"
        makeClient={() => input.client}
        underlying={input.underlying}
      />,
    )
  })
  return {
    cleanup: () =>
      act(async () => {
        root.unmount()
        host.remove()
      }),
  }
}

function Probe(input: {
  projectId: string
  makeClient: () => ForgeRpcClient
  underlying?: TasksChangedSubscribe
}): null {
  useTaskContainerCards(input.projectId, input.makeClient, input.underlying)
  return null
}

beforeEach(() => {
  vi.useFakeTimers()
  setHidden(false)
})

afterEach(() => {
  vi.useRealTimers()
  setHidden(false)
})

describe('useTaskContainerCards 轮询纪律（N-2）', () => {
  it('页面可见且无变化时不发周期性 tasks.list 全量请求（仅首装一次）', async () => {
    const { client, listCalls } = recordingClient()
    const mounted = await mountHook({ client })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000)
    })
    expect(listCalls).toHaveLength(1)
    await mounted.cleanup()
  })

  it('页签不可见时零轮询（隐藏期零 tasks.list；恢复可见补一次刷新）', async () => {
    const { client, listCalls } = recordingClient()
    setHidden(true)
    const mounted = await mountHook({ client })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000)
    })
    expect(listCalls).toHaveLength(0)
    await act(async () => {
      setHidden(false)
      await vi.advanceTimersByTimeAsync(CONTAINER_FETCH_DEBOUNCE_MS)
    })
    expect(listCalls).toHaveLength(1)
    await mounted.cleanup()
  })

  it('写推送事件变化后去抖更新（窗内多事件合并为一次取数）', async () => {
    const { client, listCalls } = recordingClient()
    const source = manualSubscribe()
    const mounted = await mountHook({ client, underlying: source.subscribe })
    await act(async () => {
      source.emit()
      source.emit()
      source.emit()
      await vi.advanceTimersByTimeAsync(1_000)
    })
    expect(listCalls).toHaveLength(2) // 首装 + 去抖后一次
    await mounted.cleanup()
  })
})
