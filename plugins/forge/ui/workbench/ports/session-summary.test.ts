import type {
  ISessions,
  SessionListState,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { describe, expect, it } from 'vitest'
import { officialSessionSummary } from './session-summary.js'

type SummaryRow = SessionListState['byId'][string]

function rowOf(
  id: string,
  overrides: Partial<Omit<SummaryRow, 'id'>> = {},
): SummaryRow {
  return {
    id: id as SessionId,
    displayTitle: `标题-${id}`,
    running: false,
    blank: false,
    updatedAt: 0,
    retainedBy: { mainView: 1 },
    ...overrides,
  }
}

function sessionsOf(rows: readonly SummaryRow[]): Pick<ISessions, 'list'> {
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]))
  return {
    list: {
      getSnapshot: () => ({
        ids: rows.map((row) => row.id),
        byId,
        phase: 'ready',
        projectionsBySession: {},
      }),
      subscribe: () => () => undefined,
    },
  }
}

describe('officialSessionSummary（D12 官方适配·注入替身）', () => {
  it('账本内会话 → { title: displayTitle, ended: !running }', () => {
    const port = officialSessionSummary(
      sessionsOf([rowOf('s1', { running: true })]),
    )!
    expect(port.summaryOf('s1')).toEqual({ title: '标题-s1', ended: false })
    expect(
      officialSessionSummary(sessionsOf([rowOf('s2')]))!.summaryOf('s2'),
    ).toEqual({ title: '标题-s2', ended: true })
  })

  it('账本缺席的会话 = undefined（消费方自行降级为 id 展示）', () => {
    const port = officialSessionSummary(sessionsOf([rowOf('s1')]))!
    expect(port.summaryOf('ghost')).toBeUndefined()
  })

  it('sessions 服务缺席 = 端口 undefined（fail-soft，装配层降级）', () => {
    expect(officialSessionSummary(undefined)).toBeUndefined()
  })
})
