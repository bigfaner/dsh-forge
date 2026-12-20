// 会话读取接口的内存替身（audit-efficiency 2.2——替身只落测试目录，零进生产 import 图）：接口级替身实现 host/assembly/audit-session-reader.ts 的 SessionReaderFace，内存快照表驱动、可编排三态结局（事件序列 = 可读；'not-found' = 不存在；Error = 读取失败）。
import {
  SessionId,
  SessionLogOffset,
  SESSION_FORMAT_VERSION,
} from '@deepseek-ai/dsh-session/types'
import type { SessionEvent } from '@deepseek-ai/dsh-session/types'
import type { SessionLogSnapshot } from '@deepseek-ai/dsh-session-query'
import type {
  SessionReadOutcome,
  SessionReaderFace,
} from '../../../host/assembly/audit-session-reader.js'

export type FakeSessionLog = readonly SessionEvent[] | 'not-found' | Error

export function fakeSnapshotOf(
  sessionId: string,
  events: readonly SessionEvent[],
): SessionLogSnapshot {
  return {
    session: {
      version: SESSION_FORMAT_VERSION,
      id: SessionId(sessionId),
      createdAt: 0,
      isSeeded: false,
    },
    inheritedEventCount: SessionLogOffset(0),
    events: [...events],
  }
}

export class SessionReaderFake implements SessionReaderFace {
  private readonly logs: Map<string, FakeSessionLog>
  readonly calls: string[] = []

  constructor(logs: ReadonlyMap<string, FakeSessionLog>) {
    this.logs = new Map(logs)
  }

  async readSessionById(sessionId: string): Promise<SessionReadOutcome> {
    this.calls.push(sessionId)
    const entry = this.logs.get(sessionId)
    if (entry === undefined || entry === 'not-found') {
      return { status: 'not-found', sessionId }
    }
    if (entry instanceof Error) {
      return { status: 'read-failed', sessionId, reason: entry.message }
    }
    return { status: 'ok', snapshot: fakeSnapshotOf(sessionId, entry) }
  }
}
