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

function pluginOn(ctx: Context): Fiber {
  const fiber = ctx.plugin(superComposerClient)
  fibers.push(fiber)
  return fiber
}

afterEach(async () => {
  while (fibers.length > 0) {
    const fiber = fibers.pop()
    if (fiber) await fiber.dispose()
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
