// 会话事件历史源（tech-design ② 裁定落地：binding.eventSource 解包适配内联本包——
// 参考分支判例，获取径 = 装配期 dsh.client.inject 声明 + 运行期 ctx.sessions 具名服务，
// 非宿主 wiring 注入）。官方 SessionBinding 契约（dsh-api-session-controller
// service.d.ts）：session 面（SessionFace）只有行为动词 + 会话快照，无事件流；事件
// feed 在 binding.eventSource（ObservableSnapshot<SessionEventWindow>）——
// getSnapshot().entries 为官方 SessionEventLikeEntry 事件窗口、subscribe 为同步窗口
// 发布订阅。正门 = binding(id) 同步借用 → binding.eventSource。binding 对未保留代
// 返回 undefined，消费面 fail-soft 空态。

import type {
  SessionBinding,
  SessionEventSource,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type { HistoryEventFeed, HistorySessionEvent } from './input-history.js'

export { activeSessionIdOf } from '@dsh-forge/lib-ui/active-session'

/** 官方 SessionEventSource → 插件 feed 契约（快照解包 + 订阅透传，均 fail-soft） */
export function historyFeedOf(
  binding: SessionBinding | undefined,
): HistoryEventFeed | undefined {
  const source: SessionEventSource | undefined = binding?.eventSource
  if (
    source === undefined ||
    typeof source.getSnapshot !== 'function' ||
    typeof source.subscribe !== 'function'
  ) {
    return undefined
  }
  return {
    snapshot: () => {
      try {
        const events: HistorySessionEvent[] = []
        for (const entry of source.getSnapshot().entries) {
          if (entry.type !== 'event') continue
          const { type, seq, data } = entry.event
          // 只收承载人工消息的两类载荷（user/message / agent/inbox/spliced）——
          // 消费面（historyEntriesOf）只读这两类，其余条目直落无消费者。
          if (!('source' in data || 'inserted' in data)) continue
          events.push({ type, seq, data })
        }
        return events
      } catch {
        return []
      }
    },
    subscribe: (listener: () => void) => {
      // 退订器形状与官方口径校验：非函数真值/上游抛错 = 降级 no-op 退订
      // （下游 dispose 语义恒安全）。
      try {
        const dispose = source.subscribe(listener)
        return typeof dispose === 'function' ? dispose : () => undefined
      } catch {
        return () => undefined
      }
    },
  }
}
