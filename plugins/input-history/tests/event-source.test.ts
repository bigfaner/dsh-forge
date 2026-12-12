// 会话事件历史源单测（tech-design ②：binding.eventSource 解包适配内联本包）：
// 官方 SessionEventSource（ObservableSnapshot<SessionEventWindow>）→ 插件裸事件 feed。
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { historyFeedOf } from '../src/client/event-source.js'

// 模块级可变 cbs 的还原缝：断言失败不向后续用例泄漏污染。
let cbs: (() => void)[] = []
beforeEach(() => {
  cbs = []
})

/** 官方窗口条目包装形（{type:'event',event}|{type:'transient',…}）；user/message 携带人工消息切片 */
interface FakeEventData {
  source?: { kind: string }
  content?: { type: string; text: string }[]
  turn?: number
}

function wrappedEvent(
  type: string,
  seq: number,
  data: FakeEventData = { source: { kind: 'user' }, content: [] },
): {
  type: 'event'
  event: { type: string; seq: number; data: FakeEventData }
} {
  return { type: 'event', event: { type, seq, data } }
}

function fakeEventSource(
  entries: {
    type: 'event'
    event: { type: string; seq: number; data: FakeEventData }
  }[],
) {
  return {
    getSnapshot: () => ({ entries }),
    subscribe: (cb: () => void) => {
      cbs.push(cb)
      return () => {
        const i = cbs.indexOf(cb)
        if (i >= 0) cbs.splice(i, 1)
      }
    },
  }
}

describe('historyFeedOf（binding.eventSource 解包适配）', () => {
  it('解包 {type:event,event} 条目为裸事件流；transient 条目与非消息载荷丢弃', () => {
    const feed = historyFeedOf({
      eventSource: fakeEventSource([
        wrappedEvent('user/message', 1),
        { type: 'transient' },
        wrappedEvent('turn/start', 2, { turn: 1 }),
      ]),
    } as never)
    expect(feed).toBeDefined()
    expect(feed!.snapshot()).toEqual([
      {
        type: 'user/message',
        seq: 1,
        data: { source: { kind: 'user' }, content: [] },
      },
    ])
  })

  it('subscribe 透传上游发布；退订器撤上游监听', () => {
    const feed = historyFeedOf({
      eventSource: fakeEventSource([]),
    } as never)!
    const listener = vi.fn()
    const dispose = feed.subscribe(listener)
    expect(cbs).toHaveLength(1)
    cbs[0]!()
    expect(listener).toHaveBeenCalledTimes(1)
    dispose()
    expect(cbs).toHaveLength(0)
  })

  it('binding/eventSource 缺席或形状漂移 = undefined（fail-soft 空态）', () => {
    expect(historyFeedOf(undefined)).toBeUndefined()
    expect(historyFeedOf({} as never)).toBeUndefined()
    expect(historyFeedOf({ eventSource: {} } as never)).toBeUndefined()
    expect(
      historyFeedOf({
        eventSource: { getSnapshot: 'x', subscribe: () => undefined },
      } as never),
    ).toBeUndefined()
    expect(
      historyFeedOf({
        eventSource: { getSnapshot: () => ({}), subscribe: 'x' },
      } as never),
    ).toBeUndefined()
  })

  it('subscribe 返回非函数真值 = 降级 no-op 退订（不外溢）', () => {
    const feed = historyFeedOf({
      eventSource: {
        getSnapshot: () => ({ entries: [] }),
        subscribe: () => 42,
      },
    } as never)
    expect(() => feed!.subscribe(() => {})()).not.toThrow()
  })

  it('snapshot 异常 = 空数组（不外溢）', () => {
    const feed = historyFeedOf({
      eventSource: {
        getSnapshot: () => {
          throw new Error('boom')
        },
        subscribe: () => () => undefined,
      },
    } as never)
    expect(feed!.snapshot()).toEqual([])
  })
})
