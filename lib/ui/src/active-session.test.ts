import { describe, expect, it } from 'vitest'
import type {
  ISessions,
  SessionListState,
  SessionSummary,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import { activeSessionIdOf } from './active-session.js'

function rowOf(id: string, mainView: number | undefined): SessionSummary {
  return {
    id: id as SessionSummary['id'],
    displayTitle: id,
    running: false,
    blank: false,
    updatedAt: 0,
    retainedBy: mainView === undefined ? {} : { mainView },
  }
}

function stateOf(...rows: SessionSummary[]): SessionListState {
  const byId: SessionListState['byId'] = {}
  for (const row of rows) byId[row.id] = row
  return { ids: rows.map((row) => row.id), byId, phase: 'ready' }
}

function listSourceOf(
  state: SessionListState,
  throws = false,
): ISessions['list'] {
  return {
    getSnapshot: () => {
      if (throws) throw new Error('boom')
      return state
    },
    subscribe: () => () => undefined,
  }
}

describe('activeSessionIdOf（活跃会话单源）', () => {
  it('主视图在留行 = 返回其会话 id', () => {
    const list = listSourceOf(stateOf(rowOf('s1', undefined), rowOf('s2', 1)))
    expect(activeSessionIdOf(list)).toBe('s2')
  })

  it('多行在留 = 取列表序首位', () => {
    const list = listSourceOf(
      stateOf(rowOf('a', 1), rowOf('b', 2), rowOf('c', 1)),
    )
    expect(activeSessionIdOf(list)).toBe('a')
  })

  it('空表 = undefined', () => {
    expect(activeSessionIdOf(listSourceOf(stateOf()))).toBeUndefined()
  })

  it('无 mainView 在留行 = undefined', () => {
    const list = listSourceOf(stateOf(rowOf('s1', undefined), rowOf('', 1)))
    expect(activeSessionIdOf(list)).toBeUndefined()
  })

  it('列表缺席 = undefined', () => {
    expect(activeSessionIdOf(undefined)).toBeUndefined()
  })

  it('getSnapshot 抛错 = undefined', () => {
    const list = listSourceOf(stateOf(rowOf('s1', 1)), true)
    expect(activeSessionIdOf(list)).toBeUndefined()
  })
})
