// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { InputState } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { Fiber } from '@deepseek-ai/cordis'
import { superComposerClient } from '../ui/index.js'
import {
  bindingOf,
  controllerOf,
  eventWindowOf,
  inputStateOf,
  menuStateOf,
  sessionInputOf,
  sessionListOf,
  sessionSummaryOf,
  sessionsOf,
  sidebarRightOf,
  sidebarTargetOf,
  storeOf,
  triggersOf,
  userMessageEventOf,
} from './support/index.js'

const tick = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0))

async function waitFor(predicate: () => boolean, ticks = 200): Promise<void> {
  for (let i = 0; i < ticks && !predicate(); i++) await tick()
}

function setFullscreenMarker(on: boolean): void {
  document
    .querySelectorAll('[data-sidebar-right-panel]')
    .forEach((el) => el.remove())
  if (on) {
    const pane = document.createElement('div')
    pane.setAttribute('data-dockkit-pane', '')
    document.body.appendChild(pane)
    pane.setAttribute('data-sidebar-right-panel', 'fullscreen')
  }
}

const sessionsEmpty = sessionsOf()

const sessionsWithMessage = sessionsOf({
  byId: { s1: sessionSummaryOf('s1', { retainedBy: { mainView: 1 } }) },
  binding: bindingOf({
    sessionId: 's1',
    eventSource: eventWindowOf([
      userMessageEventOf({ seq: 1, id: 'm1', text: 'hello' }),
    ]),
  }),
})

const sessionsLiveWithInput = sessionsOf({
  byId: { s1: sessionSummaryOf('s1', { retainedBy: { mainView: 1 } }) },
  binding: bindingOf({
    sessionId: 's1',
    eventSource: eventWindowOf([]),
  }),
})

const liveInputState = storeOf(inputStateOf())
const conversationLive = {
  input: {
    for: () =>
      sessionInputOf({
        state: {
          getSnapshot: () => liveInputState.getSnapshot(),
          subscribe: (listener: () => void) =>
            liveInputState.subscribe(listener),
          set: (next: InputState) => liveInputState.set(next),
          update: (mutator: (draft: InputState) => void) =>
            liveInputState.update(mutator),
        },
      }),
  },
}

const menuController = controllerOf()
const triggersStub = triggersOf(() => menuController)

const sidebarRightCalls: string[] = []
const capturedTargets: Array<Element | null | undefined> = []
const sidebarRightStub = sidebarRightOf({
  commandTarget: (el) => {
    capturedTargets.push(el)
    return el === null
      ? undefined
      : sidebarTargetOf({ sessionId: 's1', paneId: 'p1' })
  },
  toggleFullscreen: () => sidebarRightCalls.push('toggle'),
})

const fibers: Fiber[] = []
const serviceUnloaders: Array<() => void | Promise<void>> = []

function pluginOn(ctx: Context): Fiber {
  const fiber = ctx.plugin(superComposerClient)
  fibers.push(fiber)
  return fiber
}

function provideTracked(
  ctx: Context,
  name: 'conversation' | 'inputTriggers' | 'sidebarRight' | 'sessions',
  value: Parameters<Context['provide']>[1],
): void {
  serviceUnloaders.push(ctx.provide(name, value))
}

afterEach(async () => {
  while (fibers.length > 0) {
    const fiber = fibers.pop()
    if (fiber) await fiber.dispose()
  }
  while (serviceUnloaders.length > 0) {
    const unload = serviceUnloaders.pop()
    if (unload) await unload()
  }
  setFullscreenMarker(false)
})

describe('静态 inject 装载语义（真实 cordis new Context + ctx.plugin）', () => {
  it('default 导出即插件本体（同具名导出），inject 声明 [sessions]', () => {
    expect(superComposerClient.inject).toEqual(['sessions'])
  })

  it('sessions 未提供 = 插件 pending：apply 不执行、superComposer 未注册、替身不挂载', async () => {
    setFullscreenMarker(true)
    const ctx = new Context()
    pluginOn(ctx)
    await tick()
    expect(ctx.get('superComposer', false)).toBeUndefined()
    expect(document.querySelector('[data-testid="dscf-root"]')).toBeNull()
  })

  it("ctx.provide('sessions', …) 后自动激活装配：superComposer 注册到位 + 替身挂载", async () => {
    setFullscreenMarker(true)
    const ctx = new Context()
    pluginOn(ctx)
    await tick()
    ctx.provide('sessions', sessionsEmpty)
    await waitFor(() => ctx.get('superComposer', false) !== undefined)
    const svc = ctx.get('superComposer', false)
    expect(typeof svc?.focusFullscreenInput).toBe('function')
    expect(typeof svc?.surfaceOnReference).toBe('function')
    await waitFor(
      () => document.querySelector('[data-testid="dscf-root"]') !== null,
    )
    expect(document.querySelector('[data-testid="dscf-root"]')).not.toBeNull()
  })
})

describe('可降级服务 ctx.get(..., false) 类型化消费', () => {
  it('conversation 在场：官方草稿变更同步进替身复制件输入区', async () => {
    setFullscreenMarker(true)
    const ctx = new Context()
    pluginOn(ctx)
    ctx.provide('sessions', sessionsLiveWithInput)
    ctx.provide('conversation', conversationLive)
    await waitFor(
      () =>
        document.querySelector(
          '[data-dscf-official-input] [data-composer-input]',
        ) !== null,
    )
    liveInputState.set(inputStateOf({ draft: '官方侧新草稿', draftRev: 2 }))
    await waitFor(
      () =>
        document.querySelector(
          '[data-dscf-official-input] [data-composer-input]',
        )!.textContent === '官方侧新草稿',
    )
    expect(
      document.querySelector(
        '[data-dscf-official-input] [data-composer-input]',
      )!.textContent,
    ).toBe('官方侧新草稿')
  })

  it('inputTriggers 在场：菜单开启投影进替身 mention 渲染', async () => {
    setFullscreenMarker(true)
    const ctx = new Context()
    pluginOn(ctx)
    ctx.provide('sessions', sessionsLiveWithInput)
    ctx.provide('inputTriggers', triggersStub)
    await waitFor(
      () => document.querySelector('[data-testid="dscf-root"]') !== null,
    )
    menuController.menu.set(
      menuStateOf({
        open: true,
        groups: [{ source: 'commands', items: [{ name: 'help' }] }],
        highlight: null,
      }),
    )
    await waitFor(
      () => document.querySelector('[data-testid="dscf-mention"]') !== null,
    )
    expect(
      document.querySelector('[data-testid="dscf-mention"]'),
    ).not.toBeNull()
  })

  it('sidebarRight 在场：⧉ 触发官方 toggleFullscreen（commandTarget 无参捕获）', async () => {
    sidebarRightCalls.length = 0
    capturedTargets.length = 0
    setFullscreenMarker(true)
    const panel = document.createElement('div')
    panel.setAttribute('data-sidebar-right-panel', 'fullscreen')
    const session = document.createElement('div')
    session.setAttribute('data-sidebar-right-session', 's1')
    const pane = document.createElement('div')
    pane.setAttribute('data-dockkit-pane', 'pane-1')
    session.appendChild(pane)
    panel.appendChild(session)
    document.body.appendChild(panel)
    const ctx = new Context()
    pluginOn(ctx)
    ctx.provide('sessions', sessionsWithMessage)
    ctx.provide('sidebarRight', sidebarRightStub)
    await waitFor(
      () => document.querySelector('[data-testid="dscf-fullscreen"]') !== null,
    )
    const btn = document.querySelector<HTMLElement>(
      '[data-testid="dscf-fullscreen"]',
    )
    expect(btn).not.toBeNull()
    btn!.click()
    await tick()
    expect(sidebarRightCalls).toEqual(['toggle'])
    expect(capturedTargets[0]).toBeUndefined()
  })

  it('三服务缺席 = 降级空态：替身仍挂载、ctx.get false 返回 undefined、组合不炸', async () => {
    setFullscreenMarker(true)
    const ctx = new Context()
    pluginOn(ctx)
    ctx.provide('sessions', sessionsEmpty)
    await waitFor(
      () => document.querySelector('[data-testid="dscf-root"]') !== null,
    )
    expect(document.querySelector('[data-testid="dscf-root"]')).not.toBeNull()
    expect(ctx.get('conversation', false)).toBeUndefined()
    expect(ctx.get('inputTriggers', false)).toBeUndefined()
    expect(ctx.get('sidebarRight', false)).toBeUndefined()
  })
})

function queryCard(testId: string): HTMLElement | null {
  return document.querySelector(`[data-testid="${testId}"]`)
}

function officialEditor(): HTMLElement | null {
  return document.querySelector(
    '[data-dscf-official-input] [data-composer-input]',
  )
}

function mountFullscreenPaneDom(): void {
  const panel = document.createElement('div')
  panel.setAttribute('data-sidebar-right-panel', 'fullscreen')
  const session = document.createElement('div')
  session.setAttribute('data-sidebar-right-session', 's1')
  const pane = document.createElement('div')
  pane.setAttribute('data-dockkit-pane', 'pane-1')
  session.appendChild(pane)
  panel.appendChild(session)
  document.body.appendChild(panel)
}

function fireKey(target: EventTarget, key: string): void {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
  )
}

function nudgableSessions(): {
  sessions: ReturnType<typeof sessionsOf>
  list: ReturnType<typeof sessionListOf>
} {
  const list = sessionListOf({
    s1: sessionSummaryOf('s1', { retainedBy: { mainView: 1 } }),
  })
  const sessions = sessionsOf({
    list,
    binding: bindingOf({
      sessionId: 's1',
      eventSource: eventWindowOf([
        userMessageEventOf({ seq: 1, id: 'm1', text: 'hello' }),
      ]),
    }),
  })
  return { sessions, list }
}

function conversationLateOf(submitCalls: string[]): {
  conversation: {
    input: { for: () => ReturnType<typeof sessionInputOf> }
  }
  state: ReturnType<typeof storeOf>
} {
  const state = storeOf(inputStateOf())
  const conversation = {
    input: {
      for: () =>
        sessionInputOf({
          state,
          submit: () => {
            submitCalls.push('submit')
          },
        }),
    },
  }
  return { conversation, state }
}

describe('可降级服务三态时序（缺席降级 / 迟到可达 / 重载换新）', () => {
  it('缺席态激活：草稿读写、mention 接入与退全屏动作全走降级路径不抛未捕获异常', async () => {
    setFullscreenMarker(true)
    mountFullscreenPaneDom()
    const ctx = new Context()
    pluginOn(ctx)
    provideTracked(ctx, 'sessions', sessionsWithMessage)
    await waitFor(() => queryCard('dscf-root') !== null)
    expect(queryCard('dscf-root')).not.toBeNull()
    expect(ctx.get('conversation', false)).toBeUndefined()
    expect(ctx.get('inputTriggers', false)).toBeUndefined()
    expect(ctx.get('sidebarRight', false)).toBeUndefined()
    expect(() => {
      const editor = officialEditor()
      if (editor !== null) fireKey(editor, 'Enter')
      const btn = queryCard('dscf-fullscreen')
      if (btn !== null) btn.click()
    }).not.toThrow()
    await tick()
    expect(queryCard('dscf-root')).not.toBeNull()
    expect(queryCard('dscf-mention')).toBeNull()
    expect(officialEditor()?.textContent ?? '').toBe('')
  })

  it('迟到可达：缺席消费后运行期 provide，再消费经 ctx.get(..., false) 立即命中', async () => {
    setFullscreenMarker(true)
    mountFullscreenPaneDom()
    const { sessions, list } = nudgableSessions()
    const submitCalls: string[] = []
    const { conversation, state } = conversationLateOf(submitCalls)
    const lateSidebarCalls: string[] = []
    const lateSidebar = sidebarRightOf({
      commandTarget: () => sidebarTargetOf({ sessionId: 's1', paneId: 'p1' }),
      toggleFullscreen: () => lateSidebarCalls.push('toggle'),
    })
    const ctx = new Context()
    pluginOn(ctx)
    provideTracked(ctx, 'sessions', sessions)
    await waitFor(() => queryCard('dscf-root') !== null)
    expect(ctx.get('conversation', false)).toBeUndefined()
    expect(officialEditor()?.textContent ?? '').toBe('')
    provideTracked(ctx, 'conversation', conversation)
    provideTracked(ctx, 'inputTriggers', triggersStub)
    provideTracked(ctx, 'sidebarRight', lateSidebar)
    expect(ctx.get('conversation', false)).toBe(conversation)
    expect(ctx.get('inputTriggers', false)).toBe(triggersStub)
    expect(ctx.get('sidebarRight', false)).toBe(lateSidebar)
    list.set(list.getSnapshot())
    await tick()
    state.set(inputStateOf({ draft: '迟到草稿', draftRev: 2 }))
    await waitFor(() => (officialEditor()?.textContent ?? '') === '迟到草稿')
    expect(officialEditor()?.textContent ?? '').toBe('迟到草稿')
    const editor = officialEditor()
    expect(editor).not.toBeNull()
    fireKey(editor!, 'Enter')
    await waitFor(() => submitCalls.length === 1)
    expect(submitCalls).toEqual(['submit'])
    menuController.menu.set(
      menuStateOf({
        open: true,
        groups: [{ source: 'commands', items: [{ name: 'help' }] }],
        highlight: null,
      }),
    )
    await waitFor(() => queryCard('dscf-mention') !== null)
    expect(queryCard('dscf-mention')).not.toBeNull()
    const btn = queryCard('dscf-fullscreen')
    expect(btn).not.toBeNull()
    btn!.click()
    await waitFor(() => lateSidebarCalls.length === 1)
    expect(lateSidebarCalls).toEqual(['toggle'])
  })

  it('重载换新：卸 A 提供者 fiber 后消费命中 B，A 计数不再增加（无陈旧引用粘滞）', async () => {
    setFullscreenMarker(true)
    mountFullscreenPaneDom()
    const callsA: string[] = []
    const callsB: string[] = []
    const stubA = sidebarRightOf({
      commandTarget: () => sidebarTargetOf({ sessionId: 's1', paneId: 'p1' }),
      toggleFullscreen: () => callsA.push('toggle'),
    })
    const stubB = sidebarRightOf({
      commandTarget: () => sidebarTargetOf({ sessionId: 's1', paneId: 'p1' }),
      toggleFullscreen: () => callsB.push('toggle'),
    })
    const ctx = new Context()
    pluginOn(ctx)
    provideTracked(ctx, 'sessions', sessionsWithMessage)
    serviceUnloaders.push(ctx.provide('sidebarRight', stubA))
    await waitFor(() => queryCard('dscf-fullscreen') !== null)
    queryCard('dscf-fullscreen')!.click()
    await waitFor(() => callsA.length === 1)
    expect(callsA).toEqual(['toggle'])
    const unloadA = serviceUnloaders.pop()!
    await unloadA()
    expect(ctx.get('sidebarRight', false)).toBeUndefined()
    queryCard('dscf-fullscreen')!.click()
    await tick()
    expect(callsA).toEqual(['toggle'])
    expect(callsB).toEqual([])
    provideTracked(ctx, 'sidebarRight', stubB)
    queryCard('dscf-fullscreen')!.click()
    await waitFor(() => callsB.length === 1)
    expect(callsB).toEqual(['toggle'])
    expect(callsA).toEqual(['toggle'])
  })
})
