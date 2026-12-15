// 官方 SessionEventSource（ObservableSnapshot<SessionEventWindow>）→ 插件裸事件 feed 解包适配
import { describe, expect, it, vi } from 'vitest'
import { historyFeedOf } from '../src/client/event-source.js'
import {
  FixtureEventSource,
  fixtureBinding,
  turnStartEvent,
  userMessageEvent,
} from './support/dom-fixtures.js'
import type { AssistantLiveChunkEvent } from '@deepseek-ai/dsh-api-session-controller/client'

/** 官方 transient 条目（assistant/live-chunk 客户端帧）——运行期由解包面整条丢弃 */
function liveChunkEntry(seq: number): {
  type: 'transient'
  event: AssistantLiveChunkEvent
} {
  return {
    type: 'transient',
    event: {
      type: 'assistant/live-chunk',
      seq,
      time: 0,
      data: {
        attemptId: 'attempt-1' as AssistantLiveChunkEvent['data']['attemptId'],
        turn: 1,
        step: 1,
        chunk: { type: 'text-delta', index: 0, text: 'x' },
      },
    },
  }
}

describe('historyFeedOf（binding.eventSource 解包适配）', () => {
  it('解包 {type:event,event} 条目为裸事件流；transient 条目与非消息载荷丢弃', () => {
    const feed = historyFeedOf(
      fixtureBinding(
        new FixtureEventSource([
          userMessageEvent({ seq: 1, text: '甲' }),
          liveChunkEntry(1.5),
          turnStartEvent(2, 1),
        ]),
      ),
    )
    expect(feed).toBeInstanceOf(Object)
    expect(feed!.snapshot()).toEqual([
      {
        type: 'user/message',
        seq: 1,
        data: {
          id: 'seq-1',
          content: [{ type: 'text', text: '甲' }],
          source: { kind: 'user' },
          role: 'user',
        },
      },
    ])
  })

  it('subscribe 透传上游发布；退订器撤上游监听', () => {
    const source = new FixtureEventSource([])
    const feed = historyFeedOf(fixtureBinding(source))!
    const listener = vi.fn()
    const dispose = feed.subscribe(listener)
    source.publish()
    expect(listener).toHaveBeenCalledTimes(1)
    dispose()
    source.publish()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(source.releaseCount.count).toBe(1)
  })

  it('binding/eventSource 缺席或形状漂移 = undefined（fail-soft 空态）', () => {
    expect(historyFeedOf(undefined)).toBeUndefined()
    // 生产取法经 ctx.get 返回 any，运行期形状可漂移——替身经 defineProperty 还原同形漂移
    const faceless = fixtureBinding(new FixtureEventSource([]))
    Object.defineProperty(faceless, 'eventSource', { value: {} })
    expect(historyFeedOf(faceless)).toBeUndefined()
    const brokenSnapshot = fixtureBinding(new FixtureEventSource([]))
    Object.defineProperty(brokenSnapshot.eventSource, 'getSnapshot', {
      value: 'x',
    })
    expect(historyFeedOf(brokenSnapshot)).toBeUndefined()
    const brokenSubscribe = fixtureBinding(new FixtureEventSource([]))
    Object.defineProperty(brokenSubscribe.eventSource, 'getSnapshot', {
      value: () => ({}),
    })
    Object.defineProperty(brokenSubscribe.eventSource, 'subscribe', {
      value: 'x',
    })
    expect(historyFeedOf(brokenSubscribe)).toBeUndefined()
  })

  it('subscribe 返回非函数真值 = 降级 no-op 退订（不外溢）', () => {
    const source = new FixtureEventSource([])
    Object.defineProperty(source, 'subscribe', { value: () => 42 })
    const feed = historyFeedOf(fixtureBinding(source))
    expect(() => feed!.subscribe(() => {})()).not.toThrow()
  })

  it('snapshot 异常 = 空数组（不外溢）', () => {
    const feed = historyFeedOf(
      fixtureBinding({
        getSnapshot: () => {
          throw new Error('boom')
        },
        subscribe: () => () => undefined,
      }),
    )
    expect(feed!.snapshot()).toEqual([])
  })
})
