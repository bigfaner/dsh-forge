// @vitest-environment happy-dom
// data-face 替身数据面接线测试（真实 DOM——happy-dom）：
//   - 同草稿读写：全部操作走 ctx.conversation.input.for(actx) 同一 facade——
//     setDraft / insertReference / submit 官方链路由 + 共享 state 快照投影
//     （draft / occurrences chip 行 / 退出全屏共享无损）。
//   - mention 菜单：官方 inputTriggers controller（menu store / track / arbitrate /
//     pick）同壳菜单键盘链（↑↓/Enter/Esc/点击）。
//   - 消息流投影：同一 session eventSource 快照——durable user/assistant message +
//     assistant/live-chunk 流式增量上屏 + 滚动吸底。
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type {
  SessionEventWindow,
  SessionListState,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type {
  InputState,
  ReferenceInsert,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import {
  MiniComposerCard,
  type MiniComposerProps,
} from '../ui/mini-composer.js'
import {
  createSuperComposerDataFace,
  mentionMenuOf,
  miniComposerPropsOf,
  projectEventWindow,
  sessionTitleOf,
  trackGuardOf,
  type DataFaceServices,
} from '../ui/data-face.js'
import { activeSessionIdOf } from '@dsh-forge/lib-ui/active-session'
import {
  assistantMessageEventOf,
  bailOf,
  bindingOf,
  controllerOf,
  eventWindowOf,
  inputStateOf,
  liveChunkEntryOf,
  menuStateOf,
  occurrenceOf,
  sessionInputOf,
  sessionListOf,
  sessionSummaryOf,
  sessionIdOf,
  sessionsOf,
  setEventWindow,
  storeOf,
  stubCtx,
  turnStartEntryOf,
  userMessageEventOf,
} from './support/index.js'
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

function stateViewOf(
  store: SnapshotStore<InputState>,
): SnapshotStore<InputState> {
  return {
    getSnapshot: () => store.getSnapshot(),
    subscribe: (listener) => store.subscribe(listener),
    set: (next) => store.set(next),
    update: (mutator) => store.update(mutator),
  }
}

function driftedList(): NonNullable<DataFaceServices['sessions']>['list'] {
  return {
    getSnapshot: () => {
      throw new Error('list 形状漂移')
    },
    subscribe: () => () => undefined,
  }
}

function makeWorld(): FakeWorld {
  const actx = stubCtx()
  const otherActx = stubCtx()
  const inputState = storeOf(inputStateOf())
  const setDraft = vi.fn((text: string) => {
    inputState.set({
      ...inputState.getSnapshot(),
      draft: text,
      draftRev: inputState.getSnapshot().draftRev + 1,
    })
  })
  const submit = vi.fn()
  const face = sessionInputOf({
    setDraft,
    submit,
    focus: vi.fn(),
    state: stateViewOf(inputState),
  })
  const eventWindow = eventWindowOf([])
  const binding = bindingOf({
    sessionId: 's-1',
    actx,
    eventSource: eventWindow,
  })
  const controller = controllerOf()
  const track = vi.spyOn(controller, 'track')
  const arbitrate = vi.spyOn(controller, 'arbitrate')
  const pick = vi.spyOn(controller, 'pick')
  const bail = bailOf(() => true)
  const sessions = sessionsOf({
    byId: { 's-1': sessionSummaryOf('s-1', { retainedBy: { mainView: 1 } }) },
    binding,
  })
  const services: MutableServices = {
    sessions,
    conversation: {
      input: { for: (a: Context) => (a === actx ? face : undefined) },
    },
    bail,
    inputTriggers: {
      sessionOf: (a: Context) => (a === actx ? controller : undefined),
    },
  }
  return {
    services,
    actx,
    otherActx,
    inputState,
    setDraft,
    submit,
    focus: face.focus,
    bail,
    eventWindow,
    controller,
    track,
    arbitrate,
    pick,
    binding,
  }
}

interface FakeWorld {
  services: MutableServices
  actx: Context
  otherActx: Context
  inputState: SnapshotStore<InputState>
  setDraft: Mock<(text: string) => void>
  submit: Mock<() => void>
  focus: () => void
  bail: ReturnType<typeof bailOf>
  eventWindow: SnapshotStore<SessionEventWindow>
  controller: ReturnType<typeof controllerOf>
  binding: ReturnType<typeof bindingOf>
  track: Mock
  arbitrate: Mock
  pick: Mock
}

type MutableServices = {
  -readonly [K in keyof DataFaceServices]: DataFaceServices[K]
}

// ─────────────────────────── React 卡片挂载 harness ───────────────────────────

interface Harness {
  root: Root
  container: HTMLElement
  rerender(): void
  unmount(): void
  face: ReturnType<typeof createSuperComposerDataFace>
  composerFace: ReturnType<typeof createSuperComposerDataFace>
}

function mountWithFace(world: FakeWorld): Harness {
  const face = createSuperComposerDataFace(world.services)
  // fix-12：替身输入面 = 官方复制件宿主的专用数据面（单订阅者——与外层渲染扇出分实例）
  const composerFace = createSuperComposerDataFace(world.services)
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const render = (): void => {
    const mention = mentionMenuOf(face)
    const props: MiniComposerProps = {
      ...miniComposerPropsOf(face, { title: '示例会话' }),
      ...(mention === undefined ? {} : { mention }),
      composer: composerFace,
    }
    root.render(<MiniComposerCard {...props} />)
  }
  const offs = [face.subscribe(() => render())]
  act(() => render())
  return {
    root,
    container,
    face,
    composerFace,
    rerender() {
      act(() => render())
    },
    unmount() {
      for (const off of offs) off()
      act(() => {
        root.unmount()
      })
      container.remove()
      face.dispose()
      composerFace.dispose()
    },
  }
}

function q(h: Harness | null, testId: string): HTMLElement | null {
  if (h === null) throw new Error('missing harness')
  return h.container.querySelector(`[data-testid="${testId}"]`)
}

function editorOf(h: Harness | null): HTMLElement {
  if (h === null) throw new Error('missing harness')
  const editor = h.container.querySelector<HTMLElement>(
    '[data-dscf-official-input] [data-composer-input]',
  )
  if (editor === null) throw new Error('missing official composer input')
  return editor
}

function fireKey(
  target: EventTarget,
  key: string,
  init: KeyboardEventInit = {},
): void {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    )
  })
}

let harness: Harness | null = null

afterEach(() => {
  harness?.unmount()
  harness = null
})

// ─────────────────────────── 同草稿读写（同一 facade） ───────────────────────────

describe('同草稿机操作（ctx.conversation.input.for(actx) 同一 facade）', () => {
  it('setDraft 路由到活跃会话 binding.ctx 的 SessionInput.setDraft——同草稿机单写径', () => {
    const world = makeWorld()
    harness = mountWithFace(world)
    harness.face.setDraft('你好')
    expect(world.setDraft).toHaveBeenCalledWith('你好')
    expect(harness.face.draftProjection()).toEqual({
      draft: '你好',
      chipCount: 0,
    })
  })

  it('草稿投影驱动复制件 editor——共享 state 快照变更 → 官方机器草稿同步入复制件', () => {
    const world = makeWorld()
    harness = mountWithFace(world)
    expect(editorOf(harness).textContent).toBe('')
    act(() => {
      harness!.face.setDraft('共享草稿')
    })
    expect(editorOf(harness).textContent).toBe('共享草稿')
  })

  it('退出全屏共享无损：卡片卸载后草稿仍在共享 state——重读投影不丢', () => {
    const world = makeWorld()
    harness = mountWithFace(world)
    harness.face.setDraft('未发送内容')
    harness.unmount()
    harness = null
    const face = createSuperComposerDataFace(world.services)
    expect(face.draftProjection().draft).toBe('未发送内容')
    face.dispose()
  })

  it('occurrences 投影 → chipCount 判据（叠加 chip 计数行已退役，native chip 走复制件）', () => {
    const world = makeWorld()
    harness = mountWithFace(world)
    expect(q(harness, 'dscf-chips')).toBeNull()
    act(() => {
      world.inputState.set(
        inputStateOf({
          occurrences: [
            occurrenceOf({
              offset: 0,
              length: 5,
              clipboardText: '〔引用：甲〕',
            }),
            occurrenceOf({
              offset: 6,
              length: 9,
              clipboardText: '〔引用：乙丙丁〕',
            }),
          ],
        }),
      )
    })
    // chip 计数进 active 判据：无草稿无消息但有 chip → S1
    expect(phaseOf(harness)).toBe('s1')
  })

  function phaseOf(h: Harness): string {
    return q(h, 'dscf-root')!.getAttribute('data-phase') ?? ''
  }

  it('submit 走官方发送链（face.submit 同径）；会话寻址失败 = fail-soft 不抛', () => {
    const world = makeWorld()
    harness = mountWithFace(world)
    harness.face.submit()
    expect(world.submit).toHaveBeenCalledTimes(1)
    const lonely = createSuperComposerDataFace({
      sessions: sessionsOf(),
      conversation: { input: { for: () => undefined } },
    })
    expect(() => {
      lonely.setDraft('x')
      lonely.submit()
    }).not.toThrow()
    lonely.dispose()
  })
})

// ─────────────────────────── insertReference（span-CAS + bail 官方径） ───────────────────────────

describe('insertReference（官方 scoped 事件径）', () => {
  const REFERENCE: ReferenceInsert = {
    source: 'quote',
    ref: 'quote:abc',
    label: '选段摘要',
    clipboardText: '〔引用：选段摘要〕',
  }

  it('bail 返回 true：tail span-CAS 载荷 + 零还焦（fix-31：还焦抢替身键击焦点，官方 facade.insertReference 契约不含 focus）', () => {
    const world = makeWorld()
    harness = mountWithFace(world)
    expect(harness.face.insertReference(REFERENCE)).toBe(true)
    expect(world.bail.calls).toHaveLength(1)
    expect(world.bail.calls[0]!.name).toBe('slash/input-insert-reference')
    expect(world.bail.calls[0]!.request).toEqual({
      reference: REFERENCE,
      span: { start: 0, end: 0, draftRev: 1 },
    })
    expect(world.focus).not.toHaveBeenCalled()
  })

  it('bail 返回值漂移但 occurrences 增长（bug 2d5434d1 症状级复核）= 仍判成功', () => {
    const world = makeWorld()
    world.bail.setImplementation(() => undefined)
    harness = mountWithFace(world)
    world.bail.setImplementation(() => {
      world.inputState.set(
        inputStateOf({
          occurrences: [
            ...world.inputState.getSnapshot().occurrences,
            occurrenceOf({
              offset: 0,
              length: 5,
              clipboardText: '〔引用：甲〕',
            }),
          ],
        }),
      )
      return undefined
    })
    expect(harness.face.insertReference(REFERENCE)).toBe(true)
  })

  it('bail 未应用且快照无变化 = false（调用方 fail-soft）', () => {
    const world = makeWorld()
    world.bail.setImplementation(() => undefined)
    harness = mountWithFace(world)
    expect(harness.face.insertReference(REFERENCE)).toBe(false)
  })
})

// ─────────────────────────── mention 菜单（官方 inputTriggers 源候选） ───────────────────────────

describe('mention 菜单（官方 controller 同壳）', () => {
  it('mention() 解析活跃会话 controller；服务缺席 = undefined', () => {
    const world = makeWorld()
    harness = mountWithFace(world)
    expect(harness.face.mention()).toBeDefined()
    const bare = createSuperComposerDataFace({
      sessions: world.services.sessions,
      conversation: world.services.conversation,
    })
    expect(bare.mention()).toBeUndefined()
    bare.dispose()
  })

  it('track：guard tier 映射（phase）+ 替身 trackMention 路由 controller.track', () => {
    expect(trackGuardOf('plain')).toBe('plain')
    expect(trackGuardOf('adjudicating')).toBe('claimed')
    expect(trackGuardOf('claimed')).toBe('claimed')
    expect(trackGuardOf('submitting')).toBe('frozen')
    // rc.5 'sending' 相：Host 接受前官方编辑器全冻结——替身 mention 同口径冻结
    expect(trackGuardOf('sending')).toBe('frozen')
    const world = makeWorld()
    harness = mountWithFace(world)
    harness.face.trackMention('/he', 3)
    expect(world.track).toHaveBeenCalledWith(
      '/he',
      3,
      { tier: 'plain' },
      expect.any(Number),
    )
  })

  it('键盘链（菜单开）：↑↓/Enter/Esc 全路由 arbitrate——Enter 命中不发送', () => {
    const world = makeWorld()
    world.controller.menu.set(
      menuStateOf({
        open: true,
        groups: [{ source: 'commands', items: [{ name: 'help' }] }],
        highlight: { source: 'commands', index: 0 },
      }),
    )
    world.arbitrate.mockImplementation((key) =>
      key === 'enter' ? 'pick-highlighted' : 'consumed',
    )
    harness = mountWithFace(world)
    const editor = editorOf(harness)
    expect(q(harness, 'dscf-mention')).not.toBeNull()
    fireKey(editor, 'ArrowDown')
    expect(world.arbitrate).toHaveBeenLastCalledWith('down', false)
    fireKey(editor, 'ArrowUp')
    expect(world.arbitrate).toHaveBeenLastCalledWith('up', false)
    fireKey(editor, 'Enter')
    expect(world.arbitrate).toHaveBeenLastCalledWith('enter', false)
    expect(world.submit).not.toHaveBeenCalled()
    fireKey(editor, 'Escape')
    expect(world.arbitrate).toHaveBeenLastCalledWith('escape', false)
  })

  it('键盘链（菜单开 + arbitrate pass）：Enter 落回发送链（复制件 keymap submit → face.submit）', () => {
    const world = makeWorld()
    world.controller.menu.set(menuStateOf({ open: true }))
    world.arbitrate.mockReturnValue('pass')
    harness = mountWithFace(world)
    act(() => {
      harness!.face.setDraft('发送我')
    })
    fireKey(editorOf(harness), 'Enter')
    expect(world.submit).toHaveBeenCalledTimes(1)
  })

  it('点击候选 → controller.pick(source, index)', () => {
    const world = makeWorld()
    world.controller.menu.set(
      menuStateOf({
        open: true,
        groups: [{ source: 'commands', items: [{ name: 'help' }] }],
        highlight: { source: 'commands', index: 0 },
      }),
    )
    harness = mountWithFace(world)
    const item = q(harness, 'dscf-mention-item-commands-0')
    expect(item).not.toBeNull()
    act(() => {
      item!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(world.pick).toHaveBeenCalledWith('commands', 0)
  })
})

// ─────────────────────────── 消息流投影（同一 session eventSource） ───────────────────────────

describe('bug e9fec642：streamProjection 历史分页（loadOlder 官方缝补齐超窗 durable 历史）', () => {
  function makePagingWorld(): {
    world: FakeWorld
    loadOlder: Mock<() => Promise<void>>
  } {
    const world = makeWorld()
    const loadOlder = vi.fn(async () => {
      // 官方 loadOlder 同型：异步拉页——prepend 一页更早历史 + 收敛 hasMore
      await Promise.resolve()
      const current = world.eventWindow.getSnapshot()
      setEventWindow(
        world.eventWindow,
        [
          userMessageEventOf({ seq: 0, id: 'm0', text: '更早历史消息' }),
          ...current.entries,
        ],
        false,
      )
    })
    world.services.sessions = sessionsOf({
      byId: { 's-1': sessionSummaryOf('s-1', { retainedBy: { mainView: 1 } }) },
      binding: bindingOf({
        sessionId: 's-1',
        actx: world.actx,
        eventSource: world.eventWindow,
        loadOlder,
      }),
      list: world.services.sessions!.list,
    })
    return { world, loadOlder }
  }

  it('window.hasMore=true → 经 binding.session.loadOlder 拉页；补齐后投影含更早历史', async () => {
    const { world, loadOlder } = makePagingWorld()
    setEventWindow(
      world.eventWindow,
      [userMessageEventOf({ seq: 9, id: 'm9', text: '窗口内消息' })],
      true,
    )
    harness = mountWithFace(world)
    const first = harness.face.streamProjection()
    expect(first.messages.map((m) => m.id)).toEqual(['m9'])
    // 分页为 fire-and-forget 官方异步缝——微任务推进后收敛
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(loadOlder).toHaveBeenCalledTimes(1)
    const settled = harness.face.streamProjection()
    expect(settled.messages.map((m) => m.id)).toEqual(['m0', 'm9'])
  })

  it('hasMore 收敛后不再拉页（单飞 + 终态零重复调用）；无 session 面 = 静默跳过', async () => {
    const { world, loadOlder } = makePagingWorld()
    setEventWindow(world.eventWindow, [], true)
    harness = mountWithFace(world)
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(loadOlder).toHaveBeenCalledTimes(1)
    harness.face.streamProjection()
    harness.face.streamProjection()
    await act(async () => {
      await Promise.resolve()
    })
    expect(loadOlder).toHaveBeenCalledTimes(1)
    // 无 session 面的 binding：投影不抛、不拉页
    const bare = createSuperComposerDataFace({
      sessions: sessionsOf({
        binding: bindingOf({
          sessionId: 's-1',
          actx: world.actx,
          eventSource: world.eventWindow,
        }),
        list: world.services.sessions!.list,
      }),
      conversation: world.services.conversation,
    })
    expect(() => bare.streamProjection()).not.toThrow()
    bare.dispose()
  })
})

describe('消息流投影（同一 eventSource 快照）', () => {
  it('projectEventWindow：durable user/assistant message + live-chunk 流式增量聚合', () => {
    const window = {
      entries: [
        userMessageEventOf({ seq: 1, id: 'm1', text: '这段什么意思？' }),
        liveChunkEntryOf({
          seq: 2,
          attemptId: 'a1',
          turn: 1,
          step: 1,
          text: '文本引用',
        }),
        liveChunkEntryOf({
          seq: 3,
          attemptId: 'a1',
          turn: 1,
          step: 1,
          text: '锚定是……',
        }),
      ],
    } as const
    const projection = projectEventWindow(window)
    expect(projection.streaming).toBe(true)
    expect(projection.messages).toEqual([
      { id: 'm1', role: 'user', content: '这段什么意思？' },
      { id: 'live:a1', role: 'assistant', content: '文本引用锚定是……' },
    ])
  })

  it('settle 后（无 transient）streaming=false，durable assistant/message 上屏', () => {
    const projection = projectEventWindow({
      entries: [
        userMessageEventOf({ seq: 1, id: 'm1', text: 'hi' }),
        assistantMessageEventOf({
          seq: 2,
          turn: 1,
          step: 1,
          id: 'm2',
          text: '答案',
        }),
      ],
    })
    expect(projection.streaming).toBe(false)
    expect(projection.messages).toEqual([
      { id: 'm1', role: 'user', content: 'hi' },
      { id: 'm2', role: 'assistant', content: '答案' },
    ])
  })

  it('流式投影驱动 S2 工厂宿主：eventSource append → 可展开/S2 宿主锚在场且流式标记跟随（消息内容渲染 = 官方工厂，真机取证）', () => {
    const world = makeWorld()
    harness = mountWithFace(world)
    expect(q(harness, 'dscf-messages')).toBeNull()
    // durable user message + transient chunk 同窗投影 → 消息非空（可展开）→ 热区展开 S2
    act(() => {
      setEventWindow(world.eventWindow, [
        userMessageEventOf({ seq: 1, id: 'm1', text: '问' }),
        liveChunkEntryOf({
          seq: 2,
          attemptId: 'a1',
          turn: 1,
          step: 1,
          text: '流',
        }),
      ])
    })
    act(() => {
      q(harness, 'dscf-hotzone')!.dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      )
    })
    const messages = q(harness, 'dscf-messages')
    expect(messages).not.toBeNull()
    expect(messages!.getAttribute('data-streaming')).toBe('true')
    // 流式增量：追加 chunk → 投影面增长（卡片判据跟随；渲染本体 = conversation.content 工厂）
    act(() => {
      setEventWindow(world.eventWindow, [
        ...world.eventWindow.getSnapshot().entries,
        liveChunkEntryOf({
          seq: 3,
          attemptId: 'a1',
          turn: 1,
          step: 1,
          text: '式回复',
        }),
      ])
    })
    expect(q(harness, 'dscf-messages')).not.toBeNull()
    expect(q(harness, 'dscf-messages')!.getAttribute('data-streaming')).toBe(
      'true',
    )
  })

  it('发送自动展开：复制件 Enter 提交（face.submit 径）→ 消息流展开', () => {
    const world = makeWorld()
    world.controller.menu.set(menuStateOf({ open: false }))
    world.arbitrate.mockReturnValue('pass')
    harness = mountWithFace(world)
    act(() => {
      harness!.face.setDraft('首条')
    })
    fireKey(editorOf(harness), 'Enter')
    expect(world.submit).toHaveBeenCalledTimes(1)
    act(() => {
      setEventWindow(world.eventWindow, [
        userMessageEventOf({ seq: 1, id: 'm1', text: '首条' }),
      ])
    })
    expect(q(harness, 'dscf-messages')).not.toBeNull()
  })
})

// ─────────────────────────── 会话切换订阅重挂（bug 1d1e07af） ───────────────────────────

describe('活跃会话切换订阅重挂（bug 1d1e07af：订阅闩锁首会话）', () => {
  it('binding 变更 → 摘旧会话订阅、重挂新会话——新会话 state 发布驱动替身投影', async () => {
    const actx1 = stubCtx()
    const actx2 = stubCtx()
    const state1 = storeOf(inputStateOf({ draft: '旧会话稿' }))
    const state2 = storeOf(inputStateOf())
    const eventWindow2 = eventWindowOf([])
    const face1 = sessionInputOf({
      state: stateViewOf(state1),
      setDraft: vi.fn(),
    })
    const face2 = sessionInputOf({
      state: stateViewOf(state2),
      setDraft: vi.fn(),
    })
    const binding1 = bindingOf({
      sessionId: 's-1',
      actx: actx1,
      eventSource: eventWindowOf([]),
    })
    const binding2 = bindingOf({
      sessionId: 's-2',
      actx: actx2,
      eventSource: eventWindow2,
    })
    const listStore = storeOf(
      sessionListStateWith({
        's-1': { retainedBy: { mainView: 1 } },
        's-2': { retainedBy: { mainView: 0 } },
      }),
    )
    const services: DataFaceServices = {
      sessions: sessionsOf({
        binding: (id: string) =>
          id === 's-1' ? binding1 : id === 's-2' ? binding2 : undefined,
        list: listStore,
      }),
      conversation: {
        input: {
          for: (a: Context) =>
            a === actx1 ? face1 : a === actx2 ? face2 : undefined,
        },
      },
    }
    const face = createSuperComposerDataFace(services)
    try {
      const fired: string[] = []
      face.subscribe(() => fired.push(face.draftProjection().draft))
      // 切换活跃会话 s-1 → s-2（sessions.list 快照变更通知；重挂出通知循环微任务执行）
      await act(async () => {
        listStore.set(
          sessionListStateWith({
            's-1': { retainedBy: { mainView: 0 } },
            's-2': { retainedBy: { mainView: 1 } },
          }),
        )
        await Promise.resolve()
      })
      // 新会话 state 发布（官方 shell.publish 径）→ 须驱动替身
      act(() => {
        state2.set(
          inputStateOf({
            draft: '新会话稿',
            draftRev: 6,
            occurrences: [
              occurrenceOf({
                offset: 0,
                length: 5,
                clipboardText: '〔引用：甲〕',
              }),
            ],
          }),
        )
      })
      expect(fired.at(-1)).toBe('新会话稿')
      expect(face.draftProjection()).toEqual({
        draft: '新会话稿',
        chipCount: 1,
      })
    } finally {
      face.dispose()
    }
  })
})

function sessionListStateWith(
  rows: Record<string, Partial<SessionSummaryLike>>,
): SessionListState {
  const byId: Record<string, SessionSummaryLike> = {}
  for (const [id, overrides] of Object.entries(rows)) {
    byId[id] = sessionSummaryOf(id, overrides)
  }
  return {
    ids: Object.keys(byId).map(sessionIdOf),
    byId,
    phase: 'ready',
    projectionsBySession: {},
  }
}
type SessionSummaryLike = ReturnType<typeof sessionSummaryOf>

// ─────────────────────────── 卸载竞态（bug 0b94b710） ───────────────────────────

describe('dispose 后微任务重挂竞态守卫（bug 0b94b710）', () => {
  it('sessions.list 通知后立即 dispose：已排队微任务不重挂订阅、不触发 render', async () => {
    const state = storeOf(inputStateOf())
    const faceImpl = sessionInputOf({
      state: stateViewOf(state),
      setDraft: vi.fn(),
    })
    const binding = bindingOf({
      sessionId: 's-1',
      actx: stubCtx(),
      eventSource: eventWindowOf([]),
    })
    const listStore = storeOf(
      sessionListStateWith({ 's-1': { retainedBy: { mainView: 1 } } }),
    )
    const services: DataFaceServices = {
      sessions: sessionsOf({ binding, list: listStore }),
      conversation: { input: { for: () => faceImpl } },
    }
    const face = createSuperComposerDataFace(services)
    let renders = 0
    face.subscribe(() => {
      renders += 1
    })
    expect(renders).toBe(0)
    // 通知 sessions.list → 已排微任务；随后立即 dispose（卸载竞态窗口）
    listStore.set(
      sessionListStateWith({ 's-1': { retainedBy: { mainView: 2 } } }),
    )
    face.dispose()
    // 微任务推进：dispose 后已排队微任务不得执行 attachSessionSubs / listener
    await Promise.resolve()
    await Promise.resolve()
    // 零重挂判据：state store 上无替身订阅残留——发布不触达 listener
    state.set(inputStateOf({ draft: 'dispose 后变更' }))
    expect(renders).toBe(0)
  })
})

// ─────────────────────────── 纯函数边角 ───────────────────────────

describe('纯函数边角', () => {
  it('activeSessionIdOf：retainedBy.mainView 在留行；形状漂移 = undefined', () => {
    expect(
      activeSessionIdOf(
        sessionListOf({
          a: sessionSummaryOf('a', { retainedBy: { mainView: 2 } }),
        }),
      ),
    ).toBe('a')
    expect(
      activeSessionIdOf(
        sessionListOf({
          a: sessionSummaryOf('a', { retainedBy: { mainView: 0 } }),
        }),
      ),
    ).toBeUndefined()
    expect(activeSessionIdOf(undefined)).toBeUndefined()
    expect(activeSessionIdOf(driftedList())).toBeUndefined()
  })

  it('projectEventWindow：空窗口 / 非消息事件 = 空投影不抛', () => {
    expect(projectEventWindow({ entries: [] })).toEqual({
      messages: [],
      streaming: false,
    })
    expect(
      projectEventWindow({
        entries: [turnStartEntryOf(1, 1)],
      }).messages,
    ).toEqual([])
  })
})

describe('1.41 标题栏左侧会话标题（sessions.list title/displayTitle 口径）', () => {
  it('sessionTitleOf：durable title 优先；未命名回落 displayTitle（官方侧栏同口径）', () => {
    expect(
      sessionTitleOf(
        sessionListOf({
          s1: sessionSummaryOf('s1', {
            title: '重命名后',
            displayTitle: '重命名后',
            retainedBy: { mainView: 1 },
          }),
        }),
      ),
    ).toBe('重命名后')
    expect(
      sessionTitleOf(
        sessionListOf({
          s1: sessionSummaryOf('s1', {
            displayTitle: 'proj-basename',
            retainedBy: { mainView: 1 },
          }),
        }),
      ),
    ).toBe('proj-basename')
    // 官方 manager 投影保证 displayTitle 在场；双缺 = 回空串（fail-soft）
    expect(sessionTitleOf(sessionListOf({ s1: sessionSummaryOf('s1') }))).toBe(
      '',
    )
  })

  it('sessionTitleOf：非活跃行不取；快照/形状缺席 = 空串不抛', () => {
    expect(
      sessionTitleOf(
        sessionListOf({
          s1: sessionSummaryOf('s1', {
            title: '主会话',
            retainedBy: { mainView: 1 },
          }),
          s2: sessionSummaryOf('s2', {
            title: '后台会话',
            retainedBy: { mainView: 0 },
          }),
        }),
      ),
    ).toBe('主会话')
    expect(sessionTitleOf(undefined)).toBe('')
    expect(sessionTitleOf(driftedList())).toBe('')
  })

  it('titleProjection/miniComposerPropsOf：标题注入 props.title；重命名经 list 通知后投影更新', async () => {
    const world = makeWorld()
    const listStore = storeOf(
      sessionListStateWith({
        s1: {
          title: '首会话',
          displayTitle: '首会话',
          retainedBy: { mainView: 1 },
        },
      }),
    )
    const binding = world.binding
    world.services.sessions = sessionsOf({ binding, list: listStore })
    const face = createSuperComposerDataFace(world.services)
    try {
      expect(face.titleProjection()).toBe('首会话')
      expect(miniComposerPropsOf(face).title).toBe('首会话')

      // 活跃会话切换：list 快照换代 → 投影随行
      listStore.set(
        sessionListStateWith({
          s1: { title: '首会话', retainedBy: { mainView: 0 } },
          s2: {
            title: '切到的会话',
            displayTitle: '切到的会话',
            retainedBy: { mainView: 1 },
          },
        }),
      )
      expect(face.titleProjection()).toBe('切到的会话')

      // 重命名：官方 manager rename → list 投影列更新 → 通知扇出后重读
      let notified = 0
      const off = face.subscribe(() => {
        notified += 1
      })
      listStore.set(
        sessionListStateWith({
          s1: { title: '首会话', retainedBy: { mainView: 0 } },
          s2: {
            title: '重命名后的标题',
            displayTitle: '重命名后的标题',
            retainedBy: { mainView: 1 },
          },
        }),
      )
      await Promise.resolve()
      expect(notified, 'list 通知扇出（订阅链驱动实时更新）').toBeGreaterThan(0)
      expect(miniComposerPropsOf(face).title).toBe('重命名后的标题')
      off()
    } finally {
      face.dispose()
    }
  })

  it('会话缺席（binding 不可寻）= 标题空投影不抛', () => {
    const world = makeWorld()
    world.services.sessions = sessionsOf()
    const face = createSuperComposerDataFace(world.services)
    expect(face.titleProjection()).toBe('')
    expect(miniComposerPropsOf(face).title).toBe('')
    face.dispose()
  })
})
