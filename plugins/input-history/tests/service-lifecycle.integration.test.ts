import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { IConversation } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InputTriggerServiceContract } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import inputHistoryClient, {
  wireInputHistoryClient,
} from '../src/client/index.js'
import {
  conversationOf,
  editableTarget,
  emptySessions,
  inputHistoryWorld,
  setComposerDocument,
} from './support/dom-fixtures.js'

const FIBER_STATE_PENDING = 0
const FIBER_STATE_ACTIVE = 2

afterEach(() => {
  setComposerDocument(undefined)
})

describe('inputHistoryClient 静态 inject 装配（真实 cordis Context）', () => {
  it('default 导出即插件本体：inject 声明必需服务 sessions、apply 为组合入口', () => {
    expect(inputHistoryClient.inject).toEqual(['sessions'])
    expect(inputHistoryClient.apply).toBeTypeOf('function')
  })

  it('sessions 缺席 = PENDING 挂起不激活，provide 后自动激活', async () => {
    const ctx = new Context()
    const fiber = ctx.plugin(inputHistoryClient)
    expect(fiber.state).toBe(FIBER_STATE_PENDING)
    const sessions = emptySessions()
    ctx.provide('sessions', sessions)
    await fiber
    expect(fiber.state).toBe(FIBER_STATE_ACTIVE)
    const provided: ISessions | undefined = ctx.get('sessions', false)
    expect(provided).toBe(sessions)
    expect(ctx.sessions.list.getSnapshot().ids).toEqual([])
  })

  it('三服务在场：ArrowUp/ArrowDown 经 ctx.get(conversation) 置稿与恢复暂存', () => {
    const world = inputHistoryWorld()
    world.setBinding('s1', [
      { seq: 1, text: 'alpha' },
      { seq: 2, text: 'beta' },
    ])
    world.setRetained('s1', 1)
    world.notifyList()
    const conversation: IConversation | undefined = world.ctx.get(
      'conversation',
      false,
    )
    expect(conversation?.input).toBeTypeOf('object')
    const face = wireInputHistoryClient(world.ctx)
    expect(face.sessionsAvailable).toBe(true)
    expect(face.history?.entries().map((entry) => entry.text)).toEqual([
      'alpha',
      'beta',
    ])
    expect(world.doc.dispatch('ArrowUp', editableTarget()).prevented).toBe(true)
    expect(world.drafts.get('s1')).toBe('beta')
    expect(world.doc.dispatch('ArrowDown', editableTarget()).prevented).toBe(
      true,
    )
    expect(world.drafts.get('s1')).toBe('')
    face.dispose()
  })

  it('launcher.getSnapshot() 非 null = 菜单开，方向键放行给官方菜单导航不转发', () => {
    const world = inputHistoryWorld()
    world.setBinding('menu-open', [{ seq: 1, text: 'kept' }])
    world.setRetained('menu-open', 1)
    world.notifyList()
    const triggers: InputTriggerServiceContract | undefined = world.ctx.get(
      'inputTriggers',
      false,
    )
    expect(triggers?.sessionOf).toBeTypeOf('function')
    const face = wireInputHistoryClient(world.ctx)
    expect(face.history?.attachedSession()).toBe('menu-open')
    expect(world.doc.dispatch('ArrowUp', editableTarget()).prevented).toBe(
      false,
    )
    expect(world.drafts.size).toBe(0)
    face.dispose()
  })

  it('conversation 迟到 provide：下一次按键消费点即取到新服务', () => {
    const world = inputHistoryWorld({ withConversation: false })
    world.setBinding('s1', [{ seq: 1, text: 'late' }])
    world.setRetained('s1', 1)
    world.notifyList()
    const before: IConversation | undefined = world.ctx.get(
      'conversation',
      false,
    )
    expect(before).toBeUndefined()
    const face = wireInputHistoryClient(world.ctx)
    expect(world.doc.dispatch('ArrowUp', editableTarget()).prevented).toBe(true)
    expect(world.drafts.size).toBe(0)
    world.ctx.provide('conversation', conversationOf(world.drafts, new Map()))
    expect(world.doc.dispatch('ArrowUp', editableTarget()).prevented).toBe(true)
    expect(world.drafts.get('')).toBe('late')
    face.dispose()
  })
})
