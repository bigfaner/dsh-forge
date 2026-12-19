import { act } from 'react'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  WorkbenchDiagPayload,
  WorkbenchHandles,
  WorkbenchSpecDetailDto,
} from './faces.js'
import {
  useRoadmapItems,
  useBlockRead,
  useAttentionDomains,
  useSpecDetailRead,
  normalizeProjectId,
  FOLLOW_FRAME_DEBOUNCE_MS,
} from './hooks.js'
import { createRequestGuard } from './race-guard.js'
import { createProjectFilterStore } from './filter-store.js'
import {
  FOLLOW_FAILED_EVENT,
  PROJECT_ANCHOR_ABSENT_EVENT,
  READ_FAILED_EVENT,
  SERVICE_UNAVAILABLE_EVENT,
  WorkbenchUnavailableError,
  isUnavailableError,
  readViaFace,
} from './presence.js'

function mountProbe(render: () => string): {
  text: () => string
  notify: () => void
  unmount: () => void
} {
  const container = document.createElement('div')
  document.body.append(container)
  const listeners = new Set<() => void>()
  const root = createRoot(container)
  const Probe = (): null => {
    const [, tick] = useState(0)
    useEffect(() => {
      const listener = (): void => tick((value) => value + 1)
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }, [])
    container.setAttribute('data-probe', render())
    return null
  }
  act(() => {
    root.render(<Probe />)
  })
  return {
    text: () => container.getAttribute('data-probe') ?? '',
    notify: () => {
      act(() => {
        for (const listener of listeners) listener()
      })
    },
    unmount: () => {
      act(() => {
        root.unmount()
      })
      container.remove()
    },
  }
}

function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
} {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

const BASE_HANDLES: WorkbenchHandles = {
  diag: (payload: WorkbenchDiagPayload) => diagLog.push(payload.event),
  projectFollow: {
    current: () => ({ projectId: null }),
    subscribe: () => () => undefined,
  },
  projects: { list: async () => [] },
  dirs: { facts: async () => [] },
  tasks: {
    list: async () => [],
    graph: async () => [],
    reviewTimeline: async () => ({ entries: [] }),
    checkpointRead: async () => ({
      marks: [],
      metrics: {
        firstPassRate: 0,
        reworkRatio: 0,
        reviewWaves: 0,
        fixDensity: 0,
      },
      counts: { tasks: 0, settled: 0, blocked: 0, bugs: 0 },
    }),
    detail: async () => {
      throw new Error('not used')
    },
    follow: async function* (): AsyncGenerator<{ seq?: number }> {
      yield {}
      await new Promise<void>(() => {})
    },
  },
  bugs: {
    workbenchPage: async () => ({
      total: 0,
      unfilteredTotal: 0,
      rows: [],
      sourceOptions: [],
      stats: {
        recurrenceChains: [],
        pending: {
          unclosed: 0,
          open: 0,
          unresolved: 0,
          recurrenceUnclosed: 0,
        },
        errorTypes: [],
      },
    }),
    list: async () => [],
  },
  specs: {
    list: async () => [],
    roadmaps: async () => [],
    roadmapDetail: async () => ({
      roadmap: { slug: 'r', title: 'r', roadmapStatus: 'pending' },
      milestones: [],
    }),
    milestoneDetail: async () => {
      throw new Error('not used')
    },
    pendingDecisions: async () => [],
    docTree: async () => ({
      root: [],
      registered: 0,
      dangling: 0,
      countLabel: '0 篇在册 · 0 篇悬空',
    }),
    detail: async () => {
      throw new Error('not used')
    },
    follow: async function* (): AsyncGenerator<{ seq?: number }> {
      yield {}
      await new Promise<void>(() => {})
    },
  },
  sessionSummary: { summaryOf: () => undefined },
  openDocument: { openDocument: () => undefined },
}

const diagLog: string[] = []

describe('请求序号守卫（race-guard）', () => {
  it('claim 取号单调递增；settle 只认最新号——过时响应统一作废', () => {
    const guard = createRequestGuard()
    const first = guard.claim('specs:p1')
    const second = guard.claim('specs:p1')
    expect(first).toBe(1)
    expect(second).toBe(2)
    expect(guard.settle('specs:p1', first)).toBe(false)
    expect(guard.settle('specs:p1', second)).toBe(true)
    expect(guard.current('specs:p1')).toBe(2)
  })

  it('不同键作用域互不干扰', () => {
    const guard = createRequestGuard()
    expect(guard.claim('a')).toBe(1)
    expect(guard.claim('b')).toBe(1)
    expect(guard.settle('a', 1)).toBe(true)
  })
})

describe('在场性现查包装（presence）', () => {
  it('face 缺席 = 抛 WorkbenchUnavailableError 并输出 service-unavailable 诊断', async () => {
    const diag: string[] = []
    await expect(
      readViaFace(
        undefined,
        'forgeSpecs.roadmaps',
        (p) => diag.push(p.event),
        'p1',
        async () => 1,
      ),
    ).rejects.toThrow(WorkbenchUnavailableError)
    expect(diag).toEqual([SERVICE_UNAVAILABLE_EVENT])
  })

  it('调用失败 = 输出 read-failed 诊断后原样上抛', async () => {
    const diag: string[] = []
    let calls = 0
    const face = {
      read: async (): Promise<number> => {
        calls += 1
        throw new Error('boom')
      },
    }
    await expect(
      readViaFace(
        face,
        'forgeBugs.workbenchPage',
        (p) => diag.push(p.event),
        'p1',
        (f) => f.read(),
      ),
    ).rejects.toThrow('boom')
    expect(diag).toEqual([READ_FAILED_EVENT])
    expect(isUnavailableError(new Error('x'))).toBe(false)
    expect(calls).toBe(1)
  })
})

describe('筛选状态按项目分别保存（filter-store）', () => {
  it('同键不同项目各自槽位读写互不串台', () => {
    const store = createProjectFilterStore()
    store.write('p1', 'bugs', 'open')
    store.write('p2', 'bugs', 'closed')
    expect(store.read('p1', 'bugs')).toBe('open')
    expect(store.read('p2', 'bugs')).toBe('closed')
    expect(store.read('p3', 'bugs')).toBeNull()
    expect(store.read(null, 'bugs')).toBeNull()
  })
})

describe('useBlockRead（块级四态状态机）', () => {
  it('服务缺席 = unavailable 相位并输出 forge-workbench.service-unavailable', async () => {
    diagLog.length = 0
    const load = vi.fn(async () =>
      readViaFace(
        undefined,
        'forgeSpecs.roadmaps',
        (p) => diagLog.push(p.event),
        'p1',
        async () => [] as readonly string[],
      ),
    )
    const probe = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeSpecs.roadmaps',
        projectId: 'p1',
        active: true,
        handles: { ...BASE_HANDLES, diag: (p) => diagLog.push(p.event) },
        load,
      })
      return state.phase
    })
    await act(async () => {})
    expect(probe.text()).toBe('unavailable')
    expect(diagLog).toContain(SERVICE_UNAVAILABLE_EVENT)
    probe.unmount()
  })

  it('非激活不拉取不订阅；重激活即重连拉取（整页非激活断开与重连）', async () => {
    let active = false
    const load = vi.fn(async () => ['x'])
    const probe = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeSpecs.list',
        projectId: 'p1',
        active,
        handles: BASE_HANDLES,
        load,
      })
      return state.phase
    })
    await act(async () => {})
    expect(load).not.toHaveBeenCalled()
    active = true
    probe.notify()
    await act(async () => {})
    expect(load).toHaveBeenCalledTimes(1)
    expect(probe.text()).toBe('ready')
    active = false
    probe.notify()
    await act(async () => {})
    expect(load).toHaveBeenCalledTimes(1)
    probe.unmount()
  })

  it('激活后拉取成功落 ready；快速切换项目过时响应作废（共用请求序号守卫）', async () => {
    let projectId = 'p1'
    const loads: string[] = []
    const slow = deferred<string[]>()
    const load = vi.fn(async (pid: string) => {
      loads.push(pid)
      if (pid === 'p1') return slow.promise
      return [`data-${pid}`]
    })
    const probe = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeSpecs.list',
        projectId,
        active: true,
        handles: BASE_HANDLES,
        load,
      })
      return `${state.phase}:${JSON.stringify(state.data)}`
    })
    await act(async () => {})
    expect(probe.text()).toContain('loading')
    projectId = 'p2'
    probe.notify()
    await act(async () => {})
    expect(probe.text()).toBe('ready:["data-p2"]')
    await act(async () => {
      slow.resolve(['stale-p1'])
      await slow.promise
    })
    await act(async () => {})
    expect(probe.text()).toBe('ready:["data-p2"]')
    probe.unmount()
  })

  it('加载中既有数据冻结（loading = ready 数据 + 覆盖层，禁闪空）', async () => {
    let projectId = 'p1'
    let call = 0
    let gate = deferred<readonly string[]>()
    const probe = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeSpecs.list',
        projectId,
        active: true,
        handles: BASE_HANDLES,
        load: async () => {
          call += 1
          if (call === 1) return ['first']
          return gate.promise
        },
      })
      return `phase=${state.phase} loading=${state.loading} data=${JSON.stringify(state.data)}`
    })
    await act(async () => {})
    expect(probe.text()).toContain('data=["first"]')
    projectId = 'p2'
    probe.notify()
    await act(async () => {})
    expect(probe.text()).toContain('loading=true')
    expect(probe.text()).toContain('phase=ready')
    expect(probe.text()).toContain('data=["first"]')
    probe.unmount()
  })
})

describe('useBlockRead（项目锚缺席——空 vs 不可用区分）', () => {
  it('active 且 projectId null = unavailable 相位 + project-anchor-absent 诊断，零取数', async () => {
    diagLog.length = 0
    const load = vi.fn(async () => ['x'])
    const probe = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeSpecs.list',
        projectId: null,
        active: true,
        handles: { ...BASE_HANDLES, diag: (p) => diagLog.push(p.event) },
        load,
      })
      return state.phase
    })
    await act(async () => {})
    expect(probe.text()).toBe('unavailable')
    expect(load).not.toHaveBeenCalled()
    expect(diagLog).toContain(PROJECT_ANCHOR_ABSENT_EVENT)
    probe.unmount()
  })

  it('锚缺席后锚解析落位 = 重拉取并回到 ready（retry 经锚订阅同径）', async () => {
    diagLog.length = 0
    let projectId: string | null = null
    const load = vi.fn(async () => ['data'])
    const probe = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeSpecs.list',
        projectId,
        active: true,
        handles: BASE_HANDLES,
        load,
      })
      return state.phase
    })
    await act(async () => {})
    expect(probe.text()).toBe('unavailable')
    projectId = 'p1'
    probe.notify()
    await act(async () => {})
    expect(probe.text()).toBe('ready')
    expect(load).toHaveBeenCalledTimes(1)
    probe.unmount()
  })
})

describe('useBlockRead（空串 projectId 归一为未就绪）', () => {
  it("projectId '' = 归一为 null：unavailable 相位，零取数", async () => {
    diagLog.length = 0
    const load = vi.fn(async () => ['x'])
    const probe = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeBugs.workbenchPage',
        projectId: '',
        active: true,
        handles: BASE_HANDLES,
        load,
      })
      return state.phase
    })
    await act(async () => {})
    expect(probe.text()).toBe('unavailable')
    expect(load).not.toHaveBeenCalled()
    probe.unmount()
  })

  it("projectId '' → 解析落位 'p1' = 重拉取回到 ready（解析后再读）", async () => {
    let projectId: string | null = ''
    const load = vi.fn(async () => ['data'])
    const probe = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeSpecs.list',
        projectId,
        active: true,
        handles: BASE_HANDLES,
        load,
      })
      return state.phase
    })
    await act(async () => {})
    expect(probe.text()).toBe('unavailable')
    expect(load).not.toHaveBeenCalled()
    projectId = 'p1'
    probe.notify()
    await act(async () => {})
    expect(probe.text()).toBe('ready')
    expect(load).toHaveBeenCalledTimes(1)
    probe.unmount()
  })

  it('useAttentionDomains 空串 projectId：tasks/bugs 缺陷读零调用', async () => {
    diagLog.length = 0
    const probe = mountProbe(() => {
      const domains = useAttentionDomains(BASE_HANDLES, '', true)
      return `${domains.tasks.phase}|${domains.bugs.phase}|${domains.flows.phase}`
    })
    await act(async () => {})
    expect(probe.text()).toBe('unavailable|unavailable|unavailable')
    probe.unmount()
  })

  it('normalizeProjectId：空串与 null/undefined 归一为 null，非空串保留', () => {
    expect(normalizeProjectId('')).toBe(null)
    expect(normalizeProjectId(null)).toBe(null)
    expect(normalizeProjectId(undefined)).toBe(null)
    expect(normalizeProjectId('p1')).toBe('p1')
  })
})

describe('useAttentionDomains（三域独立降级）', () => {
  it('需关注块 tasks.list 携带宿主 statusFilter（blocked/interrupted 服务端过滤，零全量客户端过滤）', async () => {
    diagLog.length = 0
    const captured: Array<{
      readonly projectId: string
      readonly slug?: string
      readonly status?: readonly string[]
    }> = []
    const handles: WorkbenchHandles = {
      ...BASE_HANDLES,
      tasks: {
        ...BASE_HANDLES.tasks,
        list: async (q: {
          readonly projectId: string
          readonly slug?: string
          readonly status?: readonly string[]
        }) => {
          captured.push(q)
          return []
        },
      },
    }
    const probe = mountProbe(() => {
      const domains = useAttentionDomains(handles, 'p1', true)
      return `${domains.tasks.phase}|${domains.bugs.phase}|${domains.flows.phase}`
    })
    await act(async () => {})
    expect(probe.text()).toBe('ready|ready|ready')
    expect(captured).toHaveLength(1)
    expect(captured[0]?.status).toEqual(['blocked', 'interrupted'])
    probe.unmount()
  })

  it('单域读面失败只降级该域，其余域照常（handles 键已必需——缺席降级归 presence 层）', async () => {
    diagLog.length = 0
    const handles: WorkbenchHandles = {
      ...BASE_HANDLES,
      diag: (p) => diagLog.push(`${p.event}:${p.message}`),
      tasks: {
        ...BASE_HANDLES.specs,
        list: async () => [
          {
            taskId: 't1',
            slug: 's',
            localId: '1',
            title: '阻塞任务',
            taskType: 'feature',
            taskStatus: 'blocked' as const,
            prerequisites: [],
            sessionCount: 0,
          },
        ],
        graph: async () => [],
        reviewTimeline: async () => ({ entries: [] }),
        checkpointRead: async () => {
          throw new Error('not used')
        },
        detail: async () => {
          throw new Error('not used')
        },
        follow: async function* (): AsyncGenerator<{ seq?: number }> {
          yield {}
          await new Promise<void>(() => {})
        },
      },
      bugs: {
        ...BASE_HANDLES.bugs,
        list: async () => {
          throw new Error('bugs 读径失败')
        },
      },
    }
    const probe = mountProbe(() => {
      const domains = useAttentionDomains(handles, 'p1', true)
      return `${domains.tasks.phase}|${domains.bugs.phase}|${domains.flows.phase}`
    })
    await act(async () => {})
    expect(probe.text()).toBe('ready|unavailable|ready')
    expect(diagLog.some((line) => line.includes(READ_FAILED_EVENT))).toBe(true)
    probe.unmount()
  })
})

describe('useBlockRead（follow 帧合并与在途抑制）', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  const makeHandles = (
    follow: () => AsyncGenerator<{ seq?: number }>,
  ): WorkbenchHandles => ({
    ...BASE_HANDLES,
    specs: {
      ...BASE_HANDLES.specs,
      follow,
    },
  })
  const infiniteFrames = async function* (): AsyncGenerator<{ seq?: number }> {
    for (;;) {
      await new Promise<void>((res) => {
        pushFrame = res
      })
      yield {}
    }
  }
  let pushFrame: (() => void) | undefined
  let release: (() => void) | undefined

  it('在途未返回时到达的密集帧合并为一次尾随补读——N 帧至多多读一次', async () => {
    let loadCalls = 0
    let concurrent = 0
    let maxConcurrent = 0
    const gate = deferred<readonly string[]>()
    const load = vi.fn(async (): Promise<readonly string[]> => {
      loadCalls += 1
      concurrent += 1
      maxConcurrent = Math.max(maxConcurrent, concurrent)
      try {
        if (loadCalls === 1) return await gate.promise
        return ['fresh']
      } finally {
        concurrent -= 1
      }
    })
    const burstFrames = async function* (): AsyncGenerator<{ seq?: number }> {
      for (let i = 0; i < 8; i++) yield {}
      for (;;) {
        await new Promise<void>((res) => {
          pushFrame = res
        })
        yield {}
      }
    }
    const handles = makeHandles(burstFrames)
    const probe = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeSpecs.list',
        projectId: 'p1',
        active: true,
        handles,
        load,
        followKey: 'specs',
      })
      return state.phase
    })
    await act(async () => {})
    expect(loadCalls).toBe(1)
    await act(async () => {
      gate.resolve(['first'])
      await gate.promise
    })
    await act(async () => {})
    // 密集帧经共享流去抖窗口合并——窗口走完恰好一次重读
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FOLLOW_FRAME_DEBOUNCE_MS)
    })
    expect(loadCalls).toBe(2)
    expect(maxConcurrent).toBe(1)
    expect(probe.text()).toBe('ready')
    probe.unmount()
  })

  it('帧在无在途读时仍即时触发读——合并不丢新鲜度', async () => {
    let loadCalls = 0
    const load = vi.fn(async (): Promise<readonly string[]> => {
      loadCalls += 1
      await new Promise<void>((res) => {
        release = res
      })
      return ['data-' + String(loadCalls)]
    })
    const handles = makeHandles(infiniteFrames)
    const probe = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeSpecs.list',
        projectId: 'p1',
        active: true,
        handles,
        load,
        followKey: 'specs',
      })
      return state.phase + ':' + JSON.stringify(state.data)
    })
    await act(async () => {})
    expect(loadCalls).toBe(1)
    await act(async () => {
      release?.()
    })
    await act(async () => {})
    expect(probe.text()).toContain('data-1')
    await act(async () => {
      pushFrame?.()
      await vi.advanceTimersByTimeAsync(FOLLOW_FRAME_DEBOUNCE_MS)
    })
    await act(async () => {})
    expect(loadCalls).toBe(2)
    await act(async () => {
      release?.()
    })
    await act(async () => {})
    expect(probe.text()).toContain('data-2')
    probe.unmount()
  })

  it('follow 流异常 = follow-failed 诊断 + unavailable 降级；重试恢复 ready', async () => {
    diagLog.length = 0
    let failFollow = true
    const load = vi.fn(async (): Promise<readonly string[]> => ['data'])
    const follow = async function* (): AsyncGenerator<{ seq?: number }> {
      if (failFollow) {
        yield {}
        await new Promise<void>((res) => {
          release = res
        })
        throw new Error('follow 流中断')
      }
      yield {}
      await new Promise<void>(() => {})
    }
    let retryFn: (() => void) | undefined
    const handles: WorkbenchHandles = {
      ...BASE_HANDLES,
      diag: (p) => diagLog.push(p.event),
      specs: { ...BASE_HANDLES.specs, follow },
    }
    const probe = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeSpecs.list',
        projectId: 'p1',
        active: true,
        handles,
        load,
        followKey: 'specs',
      })
      retryFn = state.retry
      return state.phase
    })
    await act(async () => {})
    expect(probe.text()).toBe('ready')
    await act(async () => {
      release?.()
    })
    await act(async () => {})
    expect(probe.text()).toBe('unavailable')
    expect(diagLog).toContain(FOLLOW_FAILED_EVENT)
    failFollow = false
    await act(async () => {
      retryFn?.()
    })
    await act(async () => {})
    expect(probe.text()).toBe('ready')
    probe.unmount()
  })

  it('卸载后残余帧不触发读', async () => {
    let loadCalls = 0
    const load = vi.fn(async (): Promise<readonly string[]> => {
      loadCalls += 1
      await new Promise<void>((res) => {
        release = res
      })
      return ['data']
    })
    const handles = makeHandles(infiniteFrames)
    const probe = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeSpecs.list',
        projectId: 'p1',
        active: true,
        handles,
        load,
        followKey: 'specs',
      })
      return state.phase
    })
    await act(async () => {})
    probe.unmount()
    const before = loadCalls
    await act(async () => {
      release?.()
      pushFrame?.()
    })
    await act(async () => {})
    expect(loadCalls).toBe(before)
  })
})

describe('useBlockRead（同 face 共享一路 follow 流 + 变化帧尾随去抖）', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  /** 挂起不收尾的 follow 流生成器（订阅生命周期断言用） */
  function hangingFollow(closed: { value: boolean }): {
    follow: () => AsyncGenerator<{ seq?: number }>
    release: () => void
  } {
    let release: (() => void) | undefined
    const follow = async function* (): AsyncGenerator<{ seq?: number }> {
      try {
        yield {}
        await new Promise<void>((res) => {
          release = res
        })
        yield {}
        await new Promise<void>(() => {})
      } finally {
        closed.value = true
      }
    }
    return { follow, release: () => release?.() }
  }

  it('多块订阅同 face：follow 只开一路流；帧向各订阅块分发刷新', async () => {
    let followCalls = 0
    let pushFrame: (() => void) | undefined
    const follow = async function* (): AsyncGenerator<{ seq?: number }> {
      followCalls += 1
      yield {}
      await new Promise<void>((res) => {
        pushFrame = res
      })
      yield {}
      await new Promise<void>(() => {})
    }
    const handles: WorkbenchHandles = {
      ...BASE_HANDLES,
      specs: { ...BASE_HANDLES.specs, follow },
    }
    let loadCalls = 0
    const load = vi.fn(async (): Promise<readonly string[]> => {
      loadCalls += 1
      return [`data-${String(loadCalls)}`]
    })
    const probeA = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeSpecs.list',
        projectId: 'p1',
        active: true,
        handles,
        load,
        followKey: 'specs',
      })
      return state.phase
    })
    const probeB = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeSpecs.roadmaps',
        projectId: 'p1',
        active: true,
        handles,
        load: async () => ['rm'],
        followKey: 'specs',
      })
      return state.phase
    })
    await act(async () => {})
    expect(probeA.text()).toBe('ready')
    expect(probeB.text()).toBe('ready')
    // 共享判据：两块同 face 只开一路流（修前 = 块数 2）
    expect(followCalls).toBe(1)
    // 变化帧向两块分发：去抖窗口后各重读一次
    await act(async () => {
      pushFrame?.()
      await vi.advanceTimersByTimeAsync(FOLLOW_FRAME_DEBOUNCE_MS)
    })
    expect(loadCalls).toBe(2)
    probeA.unmount()
    probeB.unmount()
  })

  it('块卸载到最后一个订阅者才关流；最后一个卸载后流关闭', async () => {
    const closed = { value: false }
    const { follow, release } = hangingFollow(closed)
    const handles: WorkbenchHandles = {
      ...BASE_HANDLES,
      specs: { ...BASE_HANDLES.specs, follow },
    }
    const probeA = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeSpecs.list',
        projectId: 'p1',
        active: true,
        handles,
        load: async () => ['a'],
        followKey: 'specs',
      })
      return state.phase
    })
    const probeB = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeSpecs.roadmaps',
        projectId: 'p1',
        active: true,
        handles,
        load: async () => ['b'],
        followKey: 'specs',
      })
      return state.phase
    })
    await act(async () => {})
    probeA.unmount()
    await act(async () => {})
    expect(closed.value).toBe(false)
    probeB.unmount()
    await act(async () => {})
    // 生成器悬于 await——return 已在卸载时排队，悬点落定后 finally 才落；
    // release 落定即验证「return 只在最后一个订阅者卸载时排队过」
    release()
    await act(async () => {})
    expect(closed.value).toBe(true)
  })

  it('follow 流 done 收尾时通知各订阅块降级 unavailable，不静默停更', async () => {
    diagLog.length = 0
    let releaseEnd: (() => void) | undefined
    const endingFollow = async function* (): AsyncGenerator<{ seq?: number }> {
      yield {}
      await new Promise<void>((res) => {
        releaseEnd = res
      })
      yield {}
    }
    const handles: WorkbenchHandles = {
      ...BASE_HANDLES,
      diag: (p) => diagLog.push(p.event),
      specs: { ...BASE_HANDLES.specs, follow: endingFollow },
    }
    let loadCalls = 0
    const load = vi.fn(async (): Promise<readonly string[]> => {
      loadCalls += 1
      return ['data']
    })
    const probeA = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeSpecs.list',
        projectId: 'p1',
        active: true,
        handles,
        load,
        followKey: 'specs',
      })
      return state.phase
    })
    const probeB = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeSpecs.roadmaps',
        projectId: 'p1',
        active: true,
        handles,
        load: async () => ['rm'],
        followKey: 'specs',
      })
      return state.phase
    })
    await act(async () => {})
    expect(probeA.text()).toBe('ready')
    expect(probeB.text()).toBe('ready')
    await act(async () => {
      releaseEnd?.()
    })
    await act(async () => {})
    expect(probeA.text()).toBe('unavailable')
    expect(probeB.text()).toBe('unavailable')
    expect(diagLog).toContain(FOLLOW_FAILED_EVENT)
    probeA.unmount()
    probeB.unmount()
  })

  it('去抖窗口内连续 10 帧只触发 1 次快照重读', async () => {
    let pushFrames: (() => void) | undefined
    const burst = async function* (): AsyncGenerator<{ seq?: number }> {
      await new Promise<void>((res) => {
        pushFrames = res
      })
      for (let i = 0; i < 10; i++) yield {}
      await new Promise<void>(() => {})
    }
    const handles: WorkbenchHandles = {
      ...BASE_HANDLES,
      specs: { ...BASE_HANDLES.specs, follow: burst },
    }
    let loadCalls = 0
    const load = vi.fn(async (): Promise<readonly string[]> => {
      loadCalls += 1
      return ['data']
    })
    const probe = mountProbe(() => {
      const state = useBlockRead({
        service: 'forgeSpecs.list',
        projectId: 'p1',
        active: true,
        handles,
        load,
        followKey: 'specs',
      })
      return state.phase
    })
    await act(async () => {})
    expect(loadCalls).toBe(1)
    await act(async () => {
      pushFrames?.()
    })
    // 修前：10 帧逐帧触发 = 多次重读；修后：窗口内多帧合并恰好 1 次
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FOLLOW_FRAME_DEBOUNCE_MS)
    })
    expect(loadCalls).toBe(2)
    probe.unmount()
  })
})

describe('useSpecDetailRead（Spec 详情装配四段并行）', () => {
  it('detail 挂起期间 docs/tasks/retro 各段读面已并行发出（修前串行 = 各段 0 次）', async () => {
    const calls = {
      specDetail: 0,
      docTree: 0,
      list: 0,
      graph: 0,
      reviewTimeline: 0,
      checkpointRead: 0,
    }
    const gate = deferred<WorkbenchSpecDetailDto>()
    const handles: WorkbenchHandles = {
      ...BASE_HANDLES,
      specs: {
        ...BASE_HANDLES.specs,
        follow: async function* (): AsyncGenerator<{ seq?: number }> {},
        detail: async () => {
          calls.specDetail += 1
          return await gate.promise
        },
        docTree: async () => {
          calls.docTree += 1
          return {
            root: [],
            registered: 0,
            dangling: 0,
            countLabel: '0 篇在册 · 0 篇悬空',
          }
        },
      },
      tasks: {
        ...BASE_HANDLES.tasks,
        follow: async function* (): AsyncGenerator<{ seq?: number }> {},
        list: async () => {
          calls.list += 1
          return []
        },
        graph: async () => {
          calls.graph += 1
          return []
        },
        reviewTimeline: async () => {
          calls.reviewTimeline += 1
          return { entries: [] }
        },
        checkpointRead: async () => {
          calls.checkpointRead += 1
          return await BASE_HANDLES.tasks.checkpointRead()
        },
      },
    }
    const probe = mountProbe(() => {
      const state = useSpecDetailRead(handles, 'p1', 'spec-a', true)
      return state.phase
    })
    await act(async () => {})
    expect(calls.specDetail).toBe(1)
    expect(calls.docTree).toBe(1)
    expect(calls.list).toBe(1)
    expect(calls.graph).toBe(1)
    expect(calls.reviewTimeline).toBe(1)
    expect(calls.checkpointRead).toBe(1)
    probe.unmount()
  })

  it('任一段读面缺席 = unavailable 降级，不影响其余段已发出（并行失败语义与串行一致）', async () => {
    diagLog.length = 0
    const handles: WorkbenchHandles = {
      ...BASE_HANDLES,
      diag: (p) => diagLog.push(p.event),
      specs: {
        ...BASE_HANDLES.specs,
        follow: async function* (): AsyncGenerator<{ seq?: number }> {},
        detail: async () => {
          throw new Error('specs detail 失败')
        },
      },
    }
    const probe = mountProbe(() => {
      const state = useSpecDetailRead(handles, 'p1', 'spec-a', true)
      return state.phase
    })
    await act(async () => {})
    expect(probe.text()).toBe('unavailable')
    expect(diagLog).toContain(READ_FAILED_EVENT)
    probe.unmount()
  })
})

describe('useRoadmapItems（Roadmap 清单装配——调用计数与行数无关）', () => {
  interface CallRow {
    roadmaps: number
    roadmapDetail: number
  }

  function stormRows(): readonly {
    slug: string
    title: string
    brief: string
    acJson: readonly { id: string; criterion: string }[]
    roadmapStatus: string
    milestones: readonly {
      id: string
      seq: number
      title: string
      milestoneStatus: string
    }[]
  }[] {
    return Array.from({ length: 24 }, (_unused, index) => ({
      slug: `storm-rm-${index + 1}`,
      title: `风暴 Roadmap ${index + 1}`,
      brief: `简介 ${index + 1}`,
      acJson: [
        { id: `AC-${index + 1}-1`, criterion: `判据 ${index + 1}` },
        { id: `AC-${index + 1}-2`, criterion: `判据 ${index + 1}B` },
      ],
      roadmapStatus: index % 2 === 0 ? 'in_progress' : 'completed',
      milestones: [
        {
          id: `storm-ms-${index + 1}`,
          seq: 1,
          title: `里程碑 ${index + 1}`,
          milestoneStatus: 'in_progress',
        },
      ],
    }))
  }

  function stormHandles(rows: ReturnType<typeof stormRows>): {
    handles: WorkbenchHandles
    calls: CallRow
  } {
    const calls: CallRow = { roadmaps: 0, roadmapDetail: 0 }
    const handles: WorkbenchHandles = {
      ...BASE_HANDLES,
      specs: {
        ...BASE_HANDLES.specs,
        follow: async function* (): AsyncGenerator<{ seq?: number }> {},
        roadmaps: async () => {
          calls.roadmaps += 1
          return rows
        },
        roadmapDetail: async () => {
          calls.roadmapDetail += 1
          return {
            roadmap: { slug: 'x', title: 'x', roadmapStatus: 'pending' },
            milestones: [],
          }
        },
      },
    }
    return { handles, calls }
  }

  it('24 行清单装配：roadmaps 恰 1 次、roadmapDetail 为 0，卡片字段取行加性扩面', async () => {
    const { handles, calls } = stormHandles(stormRows())
    const probe = mountProbe(() => {
      const state = useRoadmapItems(handles, 'p1', true)
      return `${state.phase}:${JSON.stringify(state.data)}`
    })
    await act(async () => {})
    const text = probe.text()
    expect(text).toContain('ready')
    expect(text).toContain('"brief":"简介 1"')
    expect(text).toContain('"acCount":2')
    expect(text).toContain('"milestoneId":"storm-ms-1"')
    expect(calls.roadmaps).toBe(1)
    expect(calls.roadmapDetail).toBe(0)
    probe.unmount()
  })

  it('水化缺席（行无 milestones/brief/acJson）诚实降级为空——不回退逐行 detail', async () => {
    const bareRows = Array.from({ length: 24 }, (_unused, index) => ({
      slug: `bare-rm-${index + 1}`,
      title: `裸行 Roadmap ${index + 1}`,
      roadmapStatus: 'pending',
    }))
    const { handles, calls } = stormHandles(bareRows)
    const probe = mountProbe(() => {
      const state = useRoadmapItems(handles, 'p1', true)
      return `${state.phase}:${JSON.stringify(state.data)}`
    })
    await act(async () => {})
    const text = probe.text()
    expect(text).toContain('ready')
    expect(text).toContain('"brief":null')
    expect(text).toContain('"milestones":[]')
    expect(calls.roadmaps).toBe(1)
    expect(calls.roadmapDetail).toBe(0)
    probe.unmount()
  })
})
