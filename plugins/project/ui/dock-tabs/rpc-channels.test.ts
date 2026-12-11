// subscribeTasksChanged 行为钉（M1b 1.2）：订阅源缺席 = 显式 no-op 退订器（listener 零调用）；
// 显式订阅源 = 每次独立建 hub（不共享单例——project 订阅源按项目构造，共享会冻结首个项目）。
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  subscribeTasksChanged,
  TASKS_CHANGED_COALESCE_MS,
  type TasksChangedEvent,
  type TasksChangedListener,
  type TasksChangedSubscribe,
} from './rpc-channels.js'

describe('subscribeTasksChanged 订阅源分流', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('订阅源缺席 → 返回退订器且 listener 零调用', () => {
    vi.useFakeTimers()
    const calls: TasksChangedEvent[] = []
    const unsubscribe = subscribeTasksChanged((payload) => {
      calls.push(payload)
    })
    expect(typeof unsubscribe).toBe('function')
    expect(() => unsubscribe()).not.toThrow()
    vi.advanceTimersByTime(TASKS_CHANGED_COALESCE_MS * 3)
    expect(calls).toEqual([])
  })

  it('订阅源触发 → listener 收到合并后的载荷', () => {
    vi.useFakeTimers()
    let emit: TasksChangedListener | undefined
    const underlying: TasksChangedSubscribe = (listener) => {
      emit = listener
      return () => {}
    }
    const calls: TasksChangedEvent[] = []
    subscribeTasksChanged((payload) => {
      calls.push(payload)
    }, underlying)
    emit?.({ projectId: 'p1' })
    emit?.({ projectId: 'p2' })
    vi.advanceTimersByTime(TASKS_CHANGED_COALESCE_MS)
    expect(calls).toEqual([{ projectId: 'p2' }])
  })

  it('显式订阅源每次调用独立建 hub——两路订阅源各自收到各自事件、互不串扰', () => {
    vi.useFakeTimers()
    const emits = new Map<string, TasksChangedListener>()
    const underlyingOf =
      (sourceId: string): TasksChangedSubscribe =>
      (listener) => {
        emits.set(sourceId, listener)
        return () => {}
      }
    const callsA: TasksChangedEvent[] = []
    const callsB: TasksChangedEvent[] = []
    subscribeTasksChanged((payload) => callsA.push(payload), underlyingOf('a'))
    subscribeTasksChanged((payload) => callsB.push(payload), underlyingOf('b'))
    emits.get('a')?.({ projectId: 'pa' })
    emits.get('b')?.({ projectId: 'pb' })
    vi.advanceTimersByTime(TASKS_CHANGED_COALESCE_MS)
    expect(callsA).toEqual([{ projectId: 'pa' }])
    expect(callsB).toEqual([{ projectId: 'pb' }])
  })
})
