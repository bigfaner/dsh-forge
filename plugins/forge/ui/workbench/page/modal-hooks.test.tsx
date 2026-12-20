declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { afterEach, describe, expect, it } from 'vitest'
import type { ReactNode } from 'react'
import { act, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { useBugModal, useMilestoneModal, useRoadmapModal } from './index.js'
import type {
  WorkbenchHandles,
  WorkbenchMilestoneDetailDto,
  WorkbenchRoadmapDetailDto,
} from './data/faces.js'

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLElement | undefined

function mount(ui: ReactNode): void {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root.render(ui))
}

afterEach(async () => {
  if (root !== undefined && container !== undefined) {
    await act(async () => root.unmount())
    container.remove()
    root = undefined
    container = undefined
  }
})

function handlesWithCallCounter(
  roadmapDetail: WorkbenchHandles['specs']['roadmapDetail'],
  milestoneDetail: WorkbenchHandles['specs']['milestoneDetail'],
): WorkbenchHandles {
  return {
    diag: () => undefined,
    projectFollow: {
      current: () => ({ projectId: 'proj-1' }),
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
      roadmapDetail,
      milestoneDetail,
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
      },
    },
    sessionSummary: { summaryOf: () => undefined },
    openDocument: { openDocument: () => undefined },
  }
}

function countingRoadmapDetail(
  calls: string[],
  limit: number,
  value: WorkbenchRoadmapDetailDto,
): WorkbenchHandles['specs']['roadmapDetail'] {
  return async (q) => {
    calls.push(q.slug)
    if (calls.length >= limit) await new Promise<void>(() => {})
    return value
  }
}

function countingMilestoneDetail(
  calls: string[],
  limit: number,
  value: WorkbenchMilestoneDetailDto,
): WorkbenchHandles['specs']['milestoneDetail'] {
  return async (q) => {
    calls.push(q.milestoneId)
    if (calls.length >= limit) await new Promise<void>(() => {})
    return value
  }
}

describe('缺陷弹窗读径', () => {
  const BUG_CARD = {
    bugId: 'b1',
    summary: '链根摘要',
    bugDesc: '完整描述',
    triggerDesc: '触发',
    expected: '期望',
    actual: '实际',
    bugStatus: 'open' as const,
    reporter: 'tester',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }

  it('点击缺陷打开弹窗：单条 get 读径，零 workbenchPage 全量调用', async () => {
    let workbenchPageCalls = 0
    const getCalls: string[] = []
    const base = handlesWithCallCounter(
      async () => {
        throw new Error('not used')
      },
      async () => {
        throw new Error('not used')
      },
    )
    const handles = {
      ...base,
      bugs: {
        workbenchPage: async () => {
          workbenchPageCalls += 1
          return {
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
          }
        },
        list: async () => [],
        get: async (q: { readonly bugId: string }) => {
          getCalls.push(q.bugId)
          return {
            card: BUG_CARD,
            chain: {
              entries: [BUG_CARD],
              currentIndex: 0,
              length: 1,
              rootBugId: 'b1',
            },
          }
        },
      },
    }
    function Consumer(): ReactNode {
      const [state, open] = useBugModal(handles, 'proj-1')
      const opened = useRef(false)
      useEffect(() => {
        if (opened.current) return
        opened.current = true
        open('b1')
      }, [open])
      return state === undefined || state.bug === null ? null : (
        <div data-testid="bug-loaded">{state.bug.summary}</div>
      )
    }
    mount(<Consumer />)
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await Promise.resolve()
      })
    }
    expect(workbenchPageCalls).toBe(0)
    expect(getCalls).toEqual(['b1'])
    const loaded = document.querySelector('[data-testid="bug-loaded"]')
    expect(loaded?.textContent).toBe('链根摘要')
  })
})

describe('详情浮层读径三态相位（读失败/在途/就绪）', () => {
  const ROADMAP_DETAIL_VALUE: WorkbenchRoadmapDetailDto = {
    roadmap: {
      slug: 'forge-workbench',
      title: 'Forge 工作台',
      roadmapStatus: 'in_progress',
    },
    milestones: [],
  }

  it('在途：弹窗 state 相位 = loading', async () => {
    const handles = handlesWithCallCounter(
      async () => {
        await new Promise<void>(() => {})
      },
      async () => {
        throw new Error('not used')
      },
    )
    function Consumer(): ReactNode {
      const [state, open] = useRoadmapModal(handles, 'proj-1')
      const opened = useRef(false)
      useEffect(() => {
        if (opened.current) return
        opened.current = true
        open('forge-workbench')
      }, [open])
      return state === undefined ? null : (
        <div data-testid="phase">{state.phase}</div>
      )
    }
    mount(<Consumer />)
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await Promise.resolve()
      })
    }
    expect(document.querySelector('[data-testid="phase"]')?.textContent).toBe(
      'loading',
    )
  })

  it('读失败：里程碑弹窗相位 = unavailable（不落「确无」形态）', async () => {
    const handles = handlesWithCallCounter(
      async () => {
        throw new Error('not used')
      },
      async () => {
        throw new Error('read failed')
      },
    )
    function Consumer(): ReactNode {
      const [state, open] = useMilestoneModal(handles, 'proj-1')
      const opened = useRef(false)
      useEffect(() => {
        if (opened.current) return
        opened.current = true
        open('forge-workbench', 'm1-uuid')
      }, [open])
      return state === undefined ? null : (
        <div data-testid="phase">{state.phase}</div>
      )
    }
    mount(<Consumer />)
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await Promise.resolve()
      })
    }
    expect(document.querySelector('[data-testid="phase"]')?.textContent).toBe(
      'unavailable',
    )
  })

  it('读成功：Roadmap 弹窗相位 = ready', async () => {
    const handles = handlesWithCallCounter(
      async () => ROADMAP_DETAIL_VALUE,
      async () => {
        throw new Error('not used')
      },
    )
    function Consumer(): ReactNode {
      const [state, open] = useRoadmapModal(handles, 'proj-1')
      const opened = useRef(false)
      useEffect(() => {
        if (opened.current) return
        opened.current = true
        open('forge-workbench')
      }, [open])
      return state === undefined ? null : (
        <div data-testid="phase">{state.phase}</div>
      )
    }
    mount(<Consumer />)
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await Promise.resolve()
      })
    }
    expect(document.querySelector('[data-testid="phase"]')?.textContent).toBe(
      'ready',
    )
  })
})

describe('详情浮层读径（真实数据形态）', () => {
  const ROADMAP_DETAIL_VALUE: WorkbenchRoadmapDetailDto = {
    roadmap: {
      slug: 'forge-workbench',
      title: 'Forge 工作台',
      roadmapStatus: 'in_progress',
    },
    milestones: [],
  }

  it('Roadmap 详情取数一次到位：数据返回后不因 state 身份变化反复重取', async () => {
    const calls: string[] = []
    const handles = handlesWithCallCounter(
      countingRoadmapDetail(calls, 40, ROADMAP_DETAIL_VALUE),
      async () => {
        throw new Error('not used')
      },
    )
    function Consumer(): ReactNode {
      const [, open] = useRoadmapModal(handles, 'proj-1')
      const opened = useRef(false)
      useEffect(() => {
        if (opened.current) return
        opened.current = true
        open('forge-workbench')
      }, [open])
      return null
    }
    mount(<Consumer />)
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await Promise.resolve()
      })
    }
    expect(calls).toEqual(['forge-workbench'])
  })

  it('里程碑详情取数同径：一次取数即收敛', async () => {
    const calls: string[] = []
    const MILESTONE_DETAIL_VALUE: WorkbenchMilestoneDetailDto = {
      milestoneId: 'm1-uuid',
      roadmapSlug: 'forge-workbench',
      milestone: { seq: 1, title: 'M1', milestoneStatus: 'completed' },
      specs: [],
      acAlignment: [],
    }
    const handles = handlesWithCallCounter(
      async () => {
        throw new Error('not used')
      },
      countingMilestoneDetail(calls, 40, MILESTONE_DETAIL_VALUE),
    )
    function Consumer(): ReactNode {
      const [, open] = useMilestoneModal(handles, 'proj-1')
      const opened = useRef(false)
      useEffect(() => {
        if (opened.current) return
        opened.current = true
        open('forge-workbench', 'm1-uuid')
      }, [open])
      return null
    }
    mount(<Consumer />)
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await Promise.resolve()
      })
    }
    expect(calls).toEqual(['m1-uuid'])
  })

  it('rmSlug 含冒号时仍按结构化身份打开对应里程碑', async () => {
    const calls: Array<{ roadmapSlug: string; milestoneId: string }> = []
    const MILESTONE_DETAIL_VALUE: WorkbenchMilestoneDetailDto = {
      milestoneId: 'm:1',
      roadmapSlug: 'forge:workbench',
      milestone: { seq: 1, title: 'M1', milestoneStatus: 'completed' },
      specs: [],
      acAlignment: [],
    }
    const handles = handlesWithCallCounter(
      async () => {
        throw new Error('not used')
      },
      async (q) => {
        calls.push({ roadmapSlug: q.roadmapSlug, milestoneId: q.milestoneId })
        return MILESTONE_DETAIL_VALUE
      },
    )
    function Consumer(): ReactNode {
      const [state, open] = useMilestoneModal(handles, 'proj-1')
      const opened = useRef(false)
      useEffect(() => {
        if (opened.current) return
        opened.current = true
        open('forge:workbench', 'm:1')
      }, [open])
      return state === undefined || state.data === null ? null : (
        <div data-testid="loaded">{state.data.roadmapSlug}</div>
      )
    }
    mount(<Consumer />)
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await Promise.resolve()
      })
    }
    expect(calls).toEqual([
      { roadmapSlug: 'forge:workbench', milestoneId: 'm:1' },
    ])
    const loaded = document.querySelector('[data-testid="loaded"]')
    expect(loaded?.textContent).toBe('forge:workbench')
  })
})
