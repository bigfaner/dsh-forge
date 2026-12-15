// @vitest-environment happy-dom
// mountQuoteSelectionMenu 装配钉：sessions 经 ctx.get('sessions', false) 每消费点现查
//（静态 inject 直驱同径）——sessions 在场 = 装配；缺席 = undefined 不装配。
// 菜单装配产物消费 ctx 上的活跃会话单源（retainedBy.mainView 在留行）。
import { Context } from '@deepseek-ai/cordis'
import type {
  ISessions,
  SessionBinding,
} from '@deepseek-ai/dsh-api-session-controller/client'
import { describe, expect, it } from 'vitest'
import { mountQuoteSelectionMenu } from '../src/client/index.js'

const unused = (): never => {
  throw new Error('test fixture: 官方面成员未被 quote-reference 消费')
}

type SessionIdOf = SessionBinding['sessionId']

const SESSION_ID = 's-1' as SessionIdOf

function sessionsOf(binding: ISessions['binding']): ISessions {
  return {
    list: {
      getSnapshot: () => ({
        ids: [SESSION_ID],
        byId: {
          [SESSION_ID]: {
            id: SESSION_ID,
            displayTitle: SESSION_ID,
            running: false,
            retainedBy: { mainView: 1 },
            blank: false,
            updatedAt: 0,
          },
        },
        phase: 'ready',
        projectionsBySession: {},
      }),
      subscribe: () => () => undefined,
    },
    retain: unused,
    using: unused,
    retainInfo: unused,
    searchResultLimit: 20,
    create: unused,
    subagentAddress: () => undefined,
    refreshProjections: unused,
    refresh: unused,
    search: unused,
    fork: unused,
    scope: () => undefined,
    scopeOf: () => undefined,
    sessionOf: () => undefined,
    binding,
  }
}

describe('mountQuoteSelectionMenu 装配钉（ctx.get 懒查直驱同径）', () => {
  it('sessions 在场 = 菜单装配成功（handle 携 dispose）', () => {
    const ctx = new Context()
    ctx.provide(
      'sessions',
      sessionsOf(() => undefined),
    )
    const handle = mountQuoteSelectionMenu(ctx)
    expect(handle).toBeInstanceOf(Object)
    handle?.dispose()
  })

  it('sessions 缺席 = undefined 不装配（fail-soft：服务缺席只降本面）', () => {
    const ctx = new Context()
    expect(mountQuoteSelectionMenu(ctx)).toBeUndefined()
  })
})
