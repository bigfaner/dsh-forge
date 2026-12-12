// @vitest-environment happy-dom
// mini-composer 挂载接线测试（真实 DOM 链路——apply 正门 createRoot 替身容器）。
// bug ba885f7d：④ 全屏门控（非全屏不常驻）/ ② 装配序兜底（inject scope 接线）/
// ⑤ inputTriggers 接线 / ④ ⧉ exitFullscreen 官方径。
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { InputState } from '@deepseek-ai/dsh-client-ui-conversation/client'
import {
  superComposerClient,
  type SuperComposerBridgeFace,
} from '../ui/index.js'
import {
  activityOf,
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
  testCtx,
  trackerOf,
  triggersOf,
  userMessageEventOf,
  type CtxSliceOptions,
} from './support/index.js'

const tick = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0))

/**
 * 轮询等待 DOM 驱动的重挂载落位（childList 观察后 DOM 变更经 MutationObserver 扇出，
 * React 并发提交落点为调度序——固定 tick 数与调度竞争，以谓词成立为准）。
 */
async function waitFor(predicate: () => boolean, ticks = 100): Promise<void> {
  for (let i = 0; i < ticks && !predicate(); i++) await tick()
}

/** 全屏呈现源标记（tracker DOM 兜底读数——在场 = 替身可见；兼 dockkit pane 供 ⧉ target 捕获）。 */
function setFullscreenMarker(on: boolean): void {
  document
    .querySelectorAll('[data-sidebar-right-panel]')
    .forEach((el) => el.remove())
  if (on) {
    const pane = document.createElement('div')
    pane.setAttribute('data-dockkit-pane', '')
    document.body.appendChild(pane)
    // 先插入后打标：attribute mutation 发生在插入后，MutationObserver 才会扇出
    pane.setAttribute('data-sidebar-right-panel', 'fullscreen')
  }
}

const menuController = controllerOf()

const triggersSessionOfRef: {
  current: (actx: Context) => ReturnType<typeof controllerOf>
} = { current: () => menuController }

const triggersStub = triggersOf((actx) => triggersSessionOfRef.current(actx))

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

/** 带在留会话 + 官方 conversation.input 面（state store 可订阅——draft 投影供给链）。 */
const sessionsLiveWithInput = sessionsOf({
  byId: { s1: sessionSummaryOf('s1', { retainedBy: { mainView: 1 } }) },
  binding: bindingOf({
    sessionId: 's1',
    eventSource: eventWindowOf([]),
  }),
})

function stubCtx(options: CtxSliceOptions = {}): {
  ctx: Context
  effects: Array<() => () => void>
} {
  return testCtx(options)
}

const sessionsStub = sessionsOf()

/** 带在留会话的 sessions 替身（durable user message → 卡 active → 标题栏/⧉ 在场）。 */
const sessionsWithMessage = sessionsOf({
  byId: { s1: sessionSummaryOf('s1', { retainedBy: { mainView: 1 } }) },
  binding: bindingOf({
    sessionId: 's1',
    eventSource: eventWindowOf([
      userMessageEventOf({ seq: 1, id: 'm1', text: 'hello' }),
    ]),
  }),
})

/** 在留会话 + 官方 conversation.input 面（state store 可订阅——draft 投影供给链）。 */
const liveInputState = storeOf(inputStateOf())
const sessionsLiveInputServices = {
  sessions: sessionsLiveWithInput,
  conversation: {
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
  },
} satisfies CtxSliceOptions

/** 用例间隔离：摘除上一用例残留替身容器（mount 容器无锚——按 dscf-root 父链清理）。 */
afterEach(() => {
  document
    .querySelectorAll('[data-testid="dscf-root"]')
    .forEach((el) => el.parentElement?.remove())
  setFullscreenMarker(false)
})

describe('bug 1ab2f4e6: apply 提供 superComposer 服务（cordis ctx.provide——quote-reference 全屏聚焦缝组合面）', () => {
  function providedSuperComposerOf(
    ctx: Context,
  ): SuperComposerBridgeFace | undefined {
    return ctx.get('superComposer', false)
  }

  it("apply 经 ctx.provide('superComposer', { focusFullscreenInput }) 注册组合服务", async () => {
    setFullscreenMarker(true)
    const { ctx } = stubCtx({ sessions: sessionsStub })
    superComposerClient.apply(ctx)
    await tick()
    const svc = providedSuperComposerOf(ctx)
    expect(
      svc,
      'superComposer 服务未注册——quote-reference 全屏聚焦缝零接线',
    ).toBeDefined()
    expect(typeof svc?.focusFullscreenInput).toBe('function')
  })

  it('focusFullscreenInput：全屏替身在场 = 聚焦官方复制件输入区返回 true；非全屏（替身不在场）= 返回 false', async () => {
    setFullscreenMarker(false)
    const { ctx } = stubCtx({ sessions: sessionsStub })
    superComposerClient.apply(ctx)
    await tick()
    const svc = providedSuperComposerOf(ctx)!.focusFullscreenInput.bind(
      providedSuperComposerOf(ctx),
    )
    // 非全屏：替身未渲染 → false
    expect(svc()).toBe(false)
    // 全屏激活 → 替身浮现 → 聚焦替身输入区（官方复制件 contenteditable 锚）并返回 true
    setFullscreenMarker(true)
    await waitFor(() => svc())
    expect(svc()).toBe(true)
    const input = document.querySelector<HTMLElement>(
      '[data-dscf-official-input] [data-composer-input]',
    )
    expect(input, '替身输入区锚 [data-composer-input] 不在场').not.toBeNull()
    expect(document.activeElement).toBe(input)
  })
})

describe('bug: apply 挂载 mini-composer 替身（MiniComposerCard + DataFace 真实接线）', () => {
  it('apply（sessions 在场 + 全屏标记）后 DOM 在场 dscf-root/官方复制件输入锚', async () => {
    setFullscreenMarker(true)
    const { ctx, effects } = stubCtx({ sessions: sessionsStub })
    superComposerClient.apply(ctx)
    await waitFor(
      () => document.querySelector('[data-testid="dscf-root"]') !== null,
    )
    expect(document.querySelector('[data-testid="dscf-root"]')).not.toBeNull()
    expect(
      document.querySelector(
        '[data-dscf-official-input] [data-composer-input]',
      ),
    ).not.toBeNull()
    expect(effects.length).toBe(1)
  })

  it('1.30：S2 展开后复制件输入退役——工厂宿主锚在场（官方 composer.bar 经桥 portal 自供）', async () => {
    setFullscreenMarker(true)
    // 消息流非空 = 可展开 → s2
    const { ctx } = stubCtx({ sessions: sessionsWithMessage })
    superComposerClient.apply(ctx)
    await waitFor(
      () => document.querySelector('[data-testid="dscf-hotzone"]') !== null,
    )
    await tick()
    const hotzone = document.querySelector<HTMLElement>(
      '[data-testid="dscf-hotzone"]',
    )
    expect(hotzone).not.toBeNull()
    hotzone!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await tick()
    // S2 = 工厂宿主锚（conversation.content occurrence 渲入）；复制件输入面退役
    expect(
      document.querySelector(
        '[data-testid="dscf-messages"] [data-dscf-factory-host], [data-dscf-factory-host]',
      ),
    ).not.toBeNull()
    expect(
      document.querySelector('[data-dscf-official-input] [data-composer-card]'),
    ).toBeNull()
  })

  it('disposer 收口：root.unmount 摘除替身 DOM（幂等不抛）', async () => {
    setFullscreenMarker(true)
    const { ctx, effects } = stubCtx({ sessions: sessionsStub })
    superComposerClient.apply(ctx)
    await waitFor(
      () => document.querySelectorAll('[data-testid="dscf-root"]').length > 0,
    )
    await tick()
    const before = document.querySelectorAll('[data-testid="dscf-root"]').length
    expect(before).toBeGreaterThan(0)
    // cordis 语义：effect mount 返回 disposer，fiber unload 时执行返回值
    const dispose = effects[0]!()
    dispose()
    await waitFor(
      () =>
        document.querySelectorAll('[data-testid="dscf-root"]').length ===
        before - 1,
    )
    expect(document.querySelectorAll('[data-testid="dscf-root"]').length).toBe(
      before - 1,
    )
    expect(() => dispose()).not.toThrow()
  })

  it('bug ba885f7d ④: 全屏门控——fullscreenMarkers=0 时替身不常驻（dscf-root 不在场）', async () => {
    setFullscreenMarker(false)
    const { ctx } = stubCtx({ sessions: sessionsStub })
    superComposerClient.apply(ctx)
    await tick()
    const before = document.querySelectorAll('[data-testid="dscf-root"]').length
    expect(before, '前置测试残留替身须为零').toBe(0)
    // 全屏激活（DOM 标记出现）→ tracker 扇出重渲染 → 替身浮现
    setFullscreenMarker(true)
    await waitFor(
      () => document.querySelector('[data-testid="dscf-root"]') !== null,
    )
    expect(document.querySelector('[data-testid="dscf-root"]')).not.toBeNull()
  })

  it('静态 inject 契约：sessions 直驱缺席 = apply 不等待，门控内替身空态挂载（数据面空投影）', async () => {
    setFullscreenMarker(true)
    const { ctx } = stubCtx({})
    superComposerClient.apply(ctx)
    await waitFor(
      () => document.querySelector('[data-testid="dscf-root"]') !== null,
    )
    expect(document.querySelector('[data-testid="dscf-root"]')).not.toBeNull()
  })

  it('1.39 降级：dockkit 布局面缺席（无 surface）= 文档判据未知，保持全屏单信号语义', async () => {
    setFullscreenMarker(true)
    const { ctx } = stubCtx({ sessions: sessionsStub })
    superComposerClient.apply(ctx)
    await waitFor(
      () => document.querySelector('[data-testid="dscf-root"]') !== null,
    )
    expect(document.querySelector('[data-testid="dscf-root"]')).not.toBeNull()
  })

  it('bug d976ed15: ⧉ 退全屏捕获真实全屏 pane（fullscreen panel 内 dockkit pane）', async () => {
    sidebarRightCalls.length = 0
    capturedTargets.length = 0
    // 真实全屏形态：fullscreen panel 内含带 id 的 dockkit pane（官方 sidebarTargetFromElement 读 dataset 捕获）
    const panel = document.createElement('div')
    panel.setAttribute('data-sidebar-right-panel', 'fullscreen')
    const session = document.createElement('div')
    session.setAttribute('data-sidebar-right-session', 's1')
    const pane = document.createElement('div')
    pane.setAttribute('data-dockkit-pane', 'pane-1')
    session.appendChild(pane)
    panel.appendChild(session)
    document.body.appendChild(panel)
    const { ctx } = stubCtx({
      sessions: sessionsWithMessage,
      sidebarRight: sidebarRightStub,
    })
    superComposerClient.apply(ctx)
    await waitFor(
      () => document.querySelector('[data-testid="dscf-fullscreen"]') !== null,
    )
    const btn = document.querySelector('[data-testid="dscf-fullscreen"]')
    expect(btn).not.toBeNull()
    ;(btn as HTMLElement).click()
    await tick()
    expect(sidebarRightCalls).toEqual(['toggle'])
    // 官方公开命令径：commandTarget() 无参捕获（activeElement 回落 active dock pane）
    expect(capturedTargets[0]).toBeUndefined()
  })

  it('bug d976ed15: 无真实全屏 pane（注入式假标记）时 ⧉ no-op（禁把常规视图翻进全屏）', async () => {
    setFullscreenMarker(true)
    sidebarRightCalls.length = 0
    capturedTargets.length = 0
    const { ctx } = stubCtx({
      sessions: sessionsWithMessage,
      sidebarRight: sidebarRightStub,
    })
    superComposerClient.apply(ctx)
    await waitFor(
      () => document.querySelector('[data-testid="dscf-fullscreen"]') !== null,
    )
    const btn = document.querySelector('[data-testid="dscf-fullscreen"]')
    expect(btn).not.toBeNull()
    ;(btn as HTMLElement).click()
    await tick()
    expect(sidebarRightCalls).toEqual([])
    expect(capturedTargets).toEqual([])
  })

  it("bug 80421b57: inputTriggers 晚序 provide 后 menu store 补挂——'@' 菜单投影进替身渲染", async () => {
    setFullscreenMarker(true)
    // 首轮订阅时 inputTriggers 缺席（真机 provide 晚序——run3/run4 取证持续 absent）
    const { ctx } = stubCtx({ sessions: sessionsLiveWithInput })
    superComposerClient.apply(ctx)
    await tick()
    await new Promise((resolve) => setTimeout(resolve, 2_300)) // 首轮 sync tick：state+evs 挂上、triggers 缺席
    // 晚序 provide（官方 inputTriggers 服务就绪）
    ctx.provide('inputTriggers', triggersStub)
    await new Promise((resolve) => setTimeout(resolve, 2_300)) // 次轮 sync tick：menu store 补挂
    // 官方 controller 菜单开（'@' trigger 命中 roster）→ store notify → 替身重渲染
    const sessionOfSpy = vi.fn(triggersSessionOfRef.current)
    triggersSessionOfRef.current = sessionOfSpy
    menuController.menu.set(
      menuStateOf({
        open: true,
        groups: [{ source: 'commands', items: [{ name: 'help' }] }],
        highlight: null,
      }),
    )
    await new Promise((resolve) => setTimeout(resolve, 120)) // React 并发调度 flush（Scheduler macrotask）
    await tick()
    expect(
      document.querySelector('[data-testid="dscf-mention"]'),
    ).not.toBeNull()
  })
})

describe('1.47 引用自动展开（surfaceOnReference——收起态直展卡片 + 门控组合）', () => {
  function svcOf(ctx: Context): SuperComposerBridgeFace {
    const svc = ctx.get('superComposer', false)
    expect(svc, 'superComposer 服务未注册').toBeDefined()
    return svc!
  }

  it('fix-17: 非全屏门控隐藏态 surfaceOnReference() → 不现身（现身态不豁免全屏门）', async () => {
    setFullscreenMarker(false)
    const { ctx } = stubCtx({ sessions: sessionsStub })
    superComposerClient.apply(ctx)
    await tick()
    expect(
      document.querySelector('[data-testid="dscf-root"]'),
      'AC5 基线：非全屏不常驻',
    ).toBeNull()
    svcOf(ctx).surfaceOnReference()
    await tick()
    expect(
      document.querySelector('[data-testid="dscf-root"]'),
      '现身态不豁免全屏门——非全屏保持隐藏',
    ).toBeNull()
    expect(document.querySelector('[data-testid="dscf-ball"]')).toBeNull()
  })

  it('fix-17: 全屏内现身展开后退出全屏 → 替身自动隐藏；重进全屏恢复可见（1.47 展开不回归）', async () => {
    setFullscreenMarker(true)
    const { ctx } = stubCtx({ sessions: sessionsStub })
    superComposerClient.apply(ctx)
    await waitFor(
      () => document.querySelector('[data-testid="dscf-root"]') !== null,
    )
    // 全屏内「添加到会话」→ 现身展开（AC2 基线）
    svcOf(ctx).surfaceOnReference()
    await tick()
    expect(
      document.querySelector('[data-testid="dscf-root"]'),
      '全屏内现身展开在场',
    ).not.toBeNull()
    // 退出全屏 → 现身态不豁免全屏门 → 自动隐藏
    setFullscreenMarker(false)
    await waitFor(
      () => document.querySelector('[data-testid="dscf-root"]') === null,
    )
    expect(document.querySelector('[data-testid="dscf-root"]')).toBeNull()
    // 重进全屏 → 可见性恢复正常
    setFullscreenMarker(true)
    await waitFor(
      () => document.querySelector('[data-testid="dscf-root"]') !== null,
    )
    expect(document.querySelector('[data-testid="dscf-root"]')).not.toBeNull()
  })

  it('全屏内已挂载（展开在场）触发现身 = 不收球（用户看得见 chip 落稿，无现身必要）', async () => {
    setFullscreenMarker(true)
    const { ctx } = stubCtx({ sessions: sessionsStub })
    superComposerClient.apply(ctx)
    await waitFor(
      () => document.querySelector('[data-testid="dscf-root"]') !== null,
    )
    await tick()
    const before = document
      .querySelector('[data-testid="dscf-root"]')!
      .getAttribute('data-phase')
    svcOf(ctx).surfaceOnReference()
    await tick()
    const rootEl = document.querySelector('[data-testid="dscf-root"]')
    expect(rootEl).not.toBeNull()
    expect(rootEl!.getAttribute('data-phase')).toBe(before)
    expect(document.querySelector('[data-testid="dscf-ball"]')).toBeNull()
  })

  it('文档活动门控优先：activity 判非活动时现身不豁免（替身保持隐藏）', async () => {
    setFullscreenMarker(false)
    const { mountMiniComposer } = await import('../ui/index.js')
    const { ctx } = stubCtx()
    const dispose = mountMiniComposer(document, ctx, {
      tracker: trackerOf(false),
      activity: activityOf(false),
    })
    await tick()
    expect(document.querySelector('[data-testid="dscf-root"]')).toBeNull()
    // 非文档页触发 = 静默不现身（surfaceOnReference no-op）
    const svc = ctx.get('superComposer', false)
    expect(svc).toBeDefined()
    svc!.surfaceOnReference()
    await tick()
    expect(document.querySelector('[data-testid="dscf-root"]')).toBeNull()
    dispose()
  })

  it('fix-20 集成：挂载层 surfaceOnReference 经合取门——非全屏触发零现身，重进全屏 1.50 展开反馈不回归', async () => {
    setFullscreenMarker(false)
    const { ctx } = stubCtx({ sessions: sessionsStub })
    superComposerClient.apply(ctx)
    await tick()
    expect(
      document.querySelector('[data-testid="dscf-root"]'),
      'AC5 基线：非全屏不常驻',
    ).toBeNull()
    svcOf(ctx).surfaceOnReference()
    await tick()
    expect(
      document.querySelector('[data-testid="dscf-root"]'),
      '非全屏触发零现身',
    ).toBeNull()
    expect(document.querySelector('[data-testid="dscf-ball"]')).toBeNull()
    // 重进全屏 + 文档活动 → 1.50 展开反馈不回归（现身态未被非全屏触发污染）
    setFullscreenMarker(true)
    await waitFor(
      () => document.querySelector('[data-testid="dscf-root"]') !== null,
    )
    expect(document.querySelector('[data-testid="dscf-root"]')).not.toBeNull()
  })
})

describe('fix-20: 现身门通用合取判定（surfaceGateOk——全屏呈现 ∧ 文档活动，无降级恒真）', () => {
  it('activity 缺席（undefined）= 判据未知 → 不现身（不得降级恒真误现身）', async () => {
    const { surfaceGateOk } = await import('../ui/index.js')
    expect(surfaceGateOk(trackerOf(true), undefined)).toBe(false)
  })

  it('tracker 缺席（undefined）= 判据未知 → 不现身（不得降级恒真误现身）', async () => {
    const { surfaceGateOk } = await import('../ui/index.js')
    expect(surfaceGateOk(undefined, activityOf(true))).toBe(false)
  })

  it('非全屏 ∧ 文档活动 → 不现身（chip 落正式 composer 场景 = 零现身反馈）', async () => {
    const { surfaceGateOk } = await import('../ui/index.js')
    expect(surfaceGateOk(trackerOf(false), activityOf(true))).toBe(false)
  })

  it('全屏 ∧ 文档活动 → 现身（1.50 替身自动展开反馈语义不回归）', async () => {
    const { surfaceGateOk } = await import('../ui/index.js')
    expect(surfaceGateOk(trackerOf(true), activityOf(true))).toBe(true)
  })
})

describe('fix-19: 单一数据面收敛（composerFace 第二实例退役——挂载层扇出承载复制件同步）', () => {
  it('卡片在场时官方草稿变更 → 复制件输入区同步（扇出链：face → fanout → 模型同步）', async () => {
    const { ctx } = stubCtx({
      sessions: sessionsLiveWithInput,
      conversation: sessionsLiveInputServices.conversation,
    })
    setFullscreenMarker(true)
    superComposerClient.apply(ctx)
    await waitFor(
      () =>
        document.querySelector(
          '[data-dscf-official-input] [data-composer-input]',
        ) !== null,
    )
    // 官方机器草稿变更（他端写入）→ 单一 face 扇出 → 复制件回灌
    liveInputState.set(inputStateOf({ draft: '官方侧新草稿', draftRev: 1 }))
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
})
