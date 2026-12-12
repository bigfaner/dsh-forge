import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { AgentContext } from '@deepseek-ai/dsh-api-session-controller/client'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type {
  IConversation,
  SessionInputResolver,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InputTriggerController } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import type { InputTriggerServiceContract } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import type { MenuState } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import inputHistoryClient, {
  wireInputHistoryClient,
} from '../src/client/index.js'
import {
  closedMenuState,
  conversationOf,
  editableTarget,
  emptySessions,
  inputHistoryWorld,
  menuTriggersFixtureOf,
  openMenuState,
  setComposerDocument,
} from './support/dom-fixtures.js'
import type { FakeComposerDoc } from './support/dom-fixtures.js'

const FIBER_STATE_PENDING = 0
const FIBER_STATE_ACTIVE = 2

interface MenuOpenStub {
  readonly open: boolean
}

interface MenuTriggerFixture {
  registerSource: InputTriggerServiceContract['registerSource']
  sessionOf(actx: ClientContext): {
    readonly menu: { getSnapshot(): MenuState }
    readonly launcher: InputTriggerController['launcher']
  }
}

function menuTriggerFixtureOf(menu: MenuOpenStub): MenuTriggerFixture {
  return menuTriggersFixtureOf(
    () => (menu.open ? openMenuState : closedMenuState),
    () => (menu.open ? 'command' : null),
  )
}

interface CallCounter {
  count: number
}

function countedConversationOf(
  drafts: Map<string, string>,
  counter: CallCounter,
): IConversation {
  const conversation = conversationOf(drafts, new Map<AgentContext, string>())
  const input: SessionInputResolver = {
    for: (actx) => {
      counter.count += 1
      return conversation.input.for(actx)
    },
    requestDraftInitialization: conversation.input.requestDraftInitialization,
  }
  return { ...conversation, input }
}

function popupComposerDoc(
  base: FakeComposerDoc,
  optionHits: number,
): FakeComposerDoc {
  return {
    ...base,
    querySelectorAll: (selectors: string) =>
      selectors.includes('[role="option"]')
        ? { length: optionHits }
        : { length: 0 },
  }
}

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

  it('typed 触发菜单（menu.open=true 且 launcher=null）：方向键不转发、草稿不清空', () => {
    const world = inputHistoryWorld({ withTriggers: false })
    world.setBinding('s1', [{ seq: 1, text: 'kept' }])
    world.setRetained('s1', 1)
    world.notifyList()
    world.ctx.provide(
      'inputTriggers',
      menuTriggersFixtureOf(
        () => openMenuState,
        () => null,
      ),
    )
    const face = wireInputHistoryClient(world.ctx)
    expect(face.history?.attachedSession()).toBe('s1')
    expect(world.doc.dispatch('ArrowUp', editableTarget()).prevented).toBe(
      false,
    )
    expect(world.drafts.size).toBe(0)
    face.dispose()
  })

  it('menu 与 launcher 皆关但 DOM 弹层在场：回落 DOM 判定放行（launcher=null 不短路绕过兜底）', () => {
    const world = inputHistoryWorld({ withTriggers: false })
    world.setBinding('s1', [{ seq: 1, text: 'kept' }])
    world.setRetained('s1', 1)
    world.notifyList()
    world.ctx.provide(
      'inputTriggers',
      menuTriggersFixtureOf(
        () => closedMenuState,
        () => null,
      ),
    )
    setComposerDocument(popupComposerDoc(world.doc, 1))
    const face = wireInputHistoryClient(world.ctx)
    expect(world.doc.dispatch('ArrowUp', editableTarget()).prevented).toBe(
      false,
    )
    expect(world.doc.dispatch('ArrowDown', editableTarget()).prevented).toBe(
      false,
    )
    expect(world.drafts.size).toBe(0)
    face.dispose()
  })

  it('真关态（menu 关 + launcher null + 无 DOM 弹层）：方向键正常翻阅历史', () => {
    const world = inputHistoryWorld({ withTriggers: false })
    world.setBinding('s1', [{ seq: 1, text: 'only' }])
    world.setRetained('s1', 1)
    world.notifyList()
    world.ctx.provide(
      'inputTriggers',
      menuTriggersFixtureOf(
        () => closedMenuState,
        () => null,
      ),
    )
    const face = wireInputHistoryClient(world.ctx)
    expect(world.doc.dispatch('ArrowUp', editableTarget()).prevented).toBe(true)
    expect(world.drafts.get('s1')).toBe('only')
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

describe('可降级服务三态时序（真实 cordis Context）', () => {
  it('缺席：conversation 与 inputTriggers 均缺席走降级路径，DOM 弹层在场放行方向键', () => {
    const world = inputHistoryWorld({
      withConversation: false,
      withTriggers: false,
    })
    world.setBinding('s1', [{ seq: 1, text: 'late' }])
    world.setRetained('s1', 1)
    world.notifyList()
    expect(world.ctx.get('conversation', false)).toBeUndefined()
    expect(world.ctx.get('inputTriggers', false)).toBeUndefined()
    const plainFace = wireInputHistoryClient(world.ctx)
    expect(world.doc.dispatch('ArrowUp', editableTarget()).prevented).toBe(true)
    expect(world.doc.dispatch('ArrowDown', editableTarget()).prevented).toBe(
      true,
    )
    expect(world.drafts.size).toBe(0)
    plainFace.dispose()
    setComposerDocument(popupComposerDoc(world.doc, 1))
    const popupFace = wireInputHistoryClient(world.ctx)
    const popupDoc = popupComposerDoc(world.doc, 1)
    expect(popupDoc.dispatch('ArrowUp', editableTarget()).prevented).toBe(false)
    expect(popupDoc.dispatch('ArrowDown', editableTarget()).prevented).toBe(
      false,
    )
    expect(world.drafts.size).toBe(0)
    popupFace.dispose()
  })

  it('迟到：conversation 与 inputTriggers 迟到 provide 后下一次按键即消费到', () => {
    const world = inputHistoryWorld({
      withConversation: false,
      withTriggers: false,
    })
    world.setBinding('s1', [{ seq: 1, text: 'late' }])
    world.setRetained('s1', 1)
    world.notifyList()
    const menu = { open: false }
    const face = wireInputHistoryClient(world.ctx)
    expect(world.doc.dispatch('ArrowUp', editableTarget()).prevented).toBe(true)
    expect(world.drafts.size).toBe(0)
    const drafts = new Map<string, string>()
    world.ctx.provide('conversation', conversationOf(drafts, new Map()))
    world.ctx.provide('inputTriggers', menuTriggerFixtureOf(menu))
    menu.open = true
    expect(world.doc.dispatch('ArrowUp', editableTarget()).prevented).toBe(
      false,
    )
    expect(drafts.size).toBe(0)
    menu.open = false
    expect(world.doc.dispatch('ArrowUp', editableTarget()).prevented).toBe(true)
    expect(drafts.get('')).toBe('late')
    face.dispose()
  })

  it('重载：提供者卸载再重供后消费点取到新实例，旧实例调用计数不再增加', () => {
    const world = inputHistoryWorld({
      withConversation: false,
      withTriggers: false,
    })
    world.setBinding('s1', [{ seq: 1, text: 'only' }])
    world.setRetained('s1', 1)
    world.notifyList()
    const face = wireInputHistoryClient(world.ctx)
    const countA: CallCounter = { count: 0 }
    const draftsA = new Map<string, string>()
    const disposeA = world.ctx.provide(
      'conversation',
      countedConversationOf(draftsA, countA),
    )
    expect(world.doc.dispatch('ArrowUp', editableTarget()).prevented).toBe(true)
    expect(draftsA.get('')).toBe('only')
    expect(countA.count).toBeGreaterThan(0)
    const countAAfterFirst = countA.count
    disposeA()
    expect(world.ctx.get('conversation', false)).toBeUndefined()
    const countB: CallCounter = { count: 0 }
    const draftsB = new Map<string, string>()
    world.ctx.provide('conversation', countedConversationOf(draftsB, countB))
    expect(world.doc.dispatch('ArrowUp', editableTarget()).prevented).toBe(true)
    expect(draftsB.get('')).toBe('only')
    expect(countB.count).toBeGreaterThan(0)
    expect(countA.count).toBe(countAAfterFirst)
    face.dispose()
  })
})
