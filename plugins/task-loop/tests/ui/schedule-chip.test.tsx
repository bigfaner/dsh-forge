// ScheduleChip 组件单测（forge-schedule-chain-edit-and-chip——conversation.input.left
// 列表槽状态钮）。替身全在测试侧注入：投影读面（useProjection stub）。本卡落渲染四态 +
// 分组/提示纯函数 + 无点击绑定 + 插槽装配断言（design/ui.md §六——槽名/id/order/组件
// 本体，AC 四.5）。
// 渲染基座平移 plugins/spec/tests/ui/spec-chip.test.tsx 写法（happy-dom、createRoot +
// act 夹具、renderToStaticMarkup 静态断言）。
// @vitest-environment happy-dom
// act 环境旗标（react act 警告消音——渲染基座同径声明）。
;(globalThis as Record<string, unknown>)['IS_REACT_ACT_ENVIRONMENT'] = true
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { taskLoopClient } from '../../ui/index.js'
import {
  ScheduleChip,
  groupScheduleChain,
  scheduleChipVisible,
  scheduleTooltipText,
  type ForgeScheduleView,
} from '../../ui/schedule-chip.js'
import type { SectionSlotsFace } from '@dsh-forge/lib-ui/keyed-section-component'
import type { LocaleServiceFace } from '../../ui/official-seams.js'
import { clientCtxFake } from './support/client-ctx-fake.js'
import {
  applyForgeScheduleEvent,
  initForgeScheduleState,
} from '../../host/schedule/projection.js'
import type { ForgeScheduleState } from '../../host/schedule/projection.js'

// ---------------------------------------------------------------------------
// 残态构造（三面收口的同一残态口径——test-strategy §9）：created + 全节点 node-done
// 逐一真实折叠，stopped 缺席（append spy 脚本中 stopped 写失败、未落事件日志）。
// 折叠出的残态 = open ∧ done 覆盖 slugs；构造处断言形状，防折叠语义漂移。
// ---------------------------------------------------------------------------

function residualStateOf(
  slugs: readonly string[],
  chainId = 'chain-1',
): ForgeScheduleState {
  let state = initForgeScheduleState()
  state = applyForgeScheduleEvent(state, {
    type: 'forge/schedule',
    data: { action: 'created', chainId, slugs },
  })
  for (const slug of slugs) {
    state = applyForgeScheduleEvent(state, {
      type: 'forge/schedule',
      data: { action: 'node-done', chainId, slug },
    })
  }
  expect(state.open).toBe(true)
  expect([...state.done]).toEqual([...slugs])
  return state
}

// ---------------------------------------------------------------------------
// 替身装配面：投影读面 stub
// ---------------------------------------------------------------------------

const viewOf = (
  overrides: Partial<ForgeScheduleView> = {},
): ForgeScheduleView => ({
  chainId: 'chain-1',
  slugs: ['a', 'b', 'c'],
  done: [],
  open: true,
  ...overrides,
})

function renderToStatic(node: ReactNode): string {
  return renderToStaticMarkup(node)
}

async function renderChip(
  view: ForgeScheduleView | undefined = viewOf(),
): Promise<HTMLElement> {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  await act(async () => {
    root.render(<ScheduleChip useProjection={() => view} />)
  })
  await act(async () => {
    await Promise.resolve()
  })
  return host
}

// ---------------------------------------------------------------------------
// 插槽装配断言（AC 四.5——design/ui.md §六；spec-chip.test.tsx 装配 describe 同型）
// ---------------------------------------------------------------------------

describe('ScheduleChip 插槽装配（conversation.input.left）', () => {
  const registrations: {
    key: string
    options: Record<string, unknown>
    component: unknown
  }[] = []

  function applyWithRecordingSlots(): void {
    registrations.length = 0
    const slots = {
      inject: (key: string, cb: () => void) => {
        cb()
        return () => {}
      },
      register: (options: Record<string, unknown>, component: unknown) => {
        registrations.push({
          key: String(options?.['name'] ?? ''),
          options,
          component,
        })
        return () => {}
      },
    } as unknown as SectionSlotsFace
    const locale = {
      register: () => () => {},
      bind: () => (key: string) => key,
    } as unknown as LocaleServiceFace
    taskLoopClient.apply(clientCtxFake({ slots, locale }))
  }

  it('apply 注册进槽的 = 导出 ScheduleChip 本体 + 槽名 conversation.input.left + id @dsh-forge/task-loop + order 1（red-when-unwired）', () => {
    applyWithRecordingSlots()
    const hit = registrations.find((r) => r.key === 'conversation.input.left')
    expect(hit).toBeTruthy()
    expect(hit!.component).toBe(ScheduleChip)
    expect(hit!.options['id']).toBe('@dsh-forge/task-loop')
    expect(hit!.options['order']).toBe(1)
    expect((hit!.options['inject'] as () => unknown)()).toEqual({})
  })

  it('排序在 Spec 钮右边：本钮 order 1 > SpecChip 注册 order 缺省 0（官方 list 槽 order 升序）', () => {
    applyWithRecordingSlots()
    const scheduleOrder = registrations.find(
      (r) => r.key === 'conversation.input.left',
    )!.options['order'] as number
    expect(scheduleOrder).toBeGreaterThan(0) // SpecChip（plugins/spec/ui/index.ts）未声明 order = 缺省 0
  })
})

// ---------------------------------------------------------------------------
// 渲染四态（AC 四.1–4）
// ---------------------------------------------------------------------------

describe('ScheduleChip 渲染四态', () => {
  it('有未结束编排、节点尚未全部收口 → 渲染标签 Schedule 钮（AC 四.1）', async () => {
    const host = await renderChip(viewOf({ slugs: ['a', 'b'], done: ['a'] }))
    const pill = host.querySelector('.dswf-schip')
    expect(pill).not.toBeNull()
    expect(pill!.getAttribute('data-dswf-schip')).not.toBeNull()
    const label = host.querySelector('.dswf-schip-label')
    expect(label?.textContent).toBe('Schedule')
    // 数据锚（DOM 属性锚逐位对照）以静态标记断言（React DOM 渲染的布尔 data 属性
    // 在 happy-dom 树上不落 attribute，静态序列化逐位保真）。
    const staticHtml = renderToStatic(
      <ScheduleChip
        useProjection={() => viewOf({ slugs: ['a', 'b'], done: ['a'] })}
      />,
    )
    expect(staticHtml).toContain('data-dswf-schip')
    expect(staticHtml).toContain('data-dswf-schip-label')
    expect(pill!.contains(label!)).toBe(true)
    expect(pill!.firstElementChild).toBe(label)
  })

  it('没有未结束编排（open=false，含 stop/异常停链/chain-completed 后）→ 不渲染（AC 四.2）', () => {
    expect(
      renderToStatic(
        <ScheduleChip useProjection={() => viewOf({ open: false })} />,
      ),
    ).toBe('')
  })

  it('编排链为空（slugs = []）→ 不渲染（AC 四.3）', () => {
    expect(
      renderToStatic(
        <ScheduleChip useProjection={() => viewOf({ slugs: [] })} />,
      ),
    ).toBe('')
  })

  it('节点已全部收口（done 覆盖 slugs，含 stopped 写失败残态口径）→ 不渲染（AC 四.4）', () => {
    expect(
      renderToStatic(
        <ScheduleChip
          useProjection={() => viewOf({ done: ['a', 'b', 'c'] })}
        />,
      ),
    ).toBe('')
  })

  it('残态（node-done 全写成功、紧随的 stopped 写失败——真实折叠构造）→ 不渲染（AC 四.4 残态径·三面收口）', () => {
    expect(
      renderToStatic(
        <ScheduleChip useProjection={() => residualStateOf(['a', 'b', 'c'])} />,
      ),
    ).toBe('')
  })

  it('视图缺席（undefined / 未传 useProjection）→ 不渲染（诚实降级先例）', () => {
    expect(
      renderToStatic(<ScheduleChip useProjection={() => undefined} />),
    ).toBe('')
    expect(renderToStatic(<ScheduleChip />)).toBe('')
  })
})

// ---------------------------------------------------------------------------
// 无点击绑定（AC 四.13）
// ---------------------------------------------------------------------------

describe('ScheduleChip 零点击绑定', () => {
  it('钮上无 button 元素、无 onClick/onPointerDown 处理（源码结构断言）', async () => {
    const host = await renderChip()
    expect(host.querySelector('button')).toBeNull()
    const src = readFileSync(
      join(import.meta.dirname, '../../ui/schedule-chip.tsx'),
      'utf8',
    )
    expect(src).not.toMatch(/onClick|onPointerDown|onPointerUp|onKeyDown/)
    expect(src).not.toMatch(/onExit|remote\.commands/) // 零退出回调、零远程指令面（AC 四.13 源码 pin 全词）
    expect(src).not.toMatch(/<svg/)
  })

  it('点击胶囊不触发任何回调（纯展示）', async () => {
    const onAny = vi.fn()
    const host = await renderChip()
    host.querySelector('.dswf-schip')!.addEventListener('click', onAny)
    await act(async () => {
      ;(host.querySelector('.dswf-schip-label') as HTMLElement).click()
    })
    expect(onAny).toHaveBeenCalledTimes(1) // 原生冒泡到测试监听，组件侧零处理零副作用
    expect(host.querySelector('.dswf-schip')).not.toBeNull() // 状态零变化
  })
})

// ---------------------------------------------------------------------------
// 悬浮提示（官方 Tooltip label——纯函数，design/ui.md §三、§四）
// ---------------------------------------------------------------------------

describe('ScheduleChip 悬停提示纯函数', () => {
  it('scheduleChipVisible：open ∧ slugs 非空 ∧ 有未收口节点为 true，其余 false', () => {
    expect(scheduleChipVisible(viewOf())).toBe(true)
    expect(scheduleChipVisible(viewOf({ open: false }))).toBe(false)
    expect(scheduleChipVisible(viewOf({ slugs: [] }))).toBe(false)
    expect(scheduleChipVisible(viewOf({ done: ['a', 'b', 'c'] }))).toBe(false)
    expect(scheduleChipVisible(viewOf({ slugs: [], done: [] }))).toBe(false)
  })

  it('groupScheduleChain：链头/待执行/已完成三组，组内按编排顺序；全部收口 active=null', () => {
    expect(groupScheduleChain(['a', 'b', 'c', 'd'], ['a'])).toEqual({
      active: 'b',
      pending: ['c', 'd'],
      completed: ['a'],
    })
    // done 无序：已完成输出顺序以 slugs 为准。
    expect(groupScheduleChain(['a', 'b', 'c'], ['c', 'a'])).toEqual({
      active: 'b',
      pending: [],
      completed: ['a', 'c'],
    })
    // 全部收口：active = null、pending 空。
    expect(groupScheduleChain(['a', 'b'], ['a', 'b'])).toEqual({
      active: null,
      pending: [],
      completed: ['a', 'b'],
    })
    // 空链。
    expect(groupScheduleChain([], [])).toEqual({
      active: null,
      pending: [],
      completed: [],
    })
    // 节点先于链头收口（移除链头后继后合法）：后收口节点不落待执行。
    expect(groupScheduleChain(['a', 'b', 'c'], ['c'])).toEqual({
      active: 'a',
      pending: ['b'],
      completed: ['c'],
    })
  })

  it('scheduleTooltipText：首行 Schedule + 三组排列，空组整段不出现', () => {
    // design/ui.md §三 4 节点样例逐字。
    expect(
      scheduleTooltipText({ slugs: ['a', 'b', 'c', 'd'], done: ['a'] }),
    ).toBe(
      ['Schedule', '进行中', 'b', '待执行', 'c', 'd', '已完成', 'a'].join('\n'),
    )
    // 全链只余进行中：仅剩两段。
    expect(scheduleTooltipText({ slugs: ['x'], done: [] })).toBe(
      ['Schedule', '进行中', 'x'].join('\n'),
    )
    // 全部收口口径下组件不渲染，提示不落进行中段。
    expect(scheduleTooltipText({ slugs: ['a', 'b'], done: ['a', 'b'] })).toBe(
      ['Schedule', '已完成', 'a', 'b'].join('\n'),
    )
  })

  it('悬停提示 = 官方 Tooltip 包裹整钮（label 走纯函数，零原生 title）', async () => {
    const src = readFileSync(
      join(import.meta.dirname, '../../ui/schedule-chip.tsx'),
      'utf8',
    )
    expect(src).toContain('<Tooltip')
    expect(src).toContain('scheduleTooltipText(view)')
    expect(src).toContain('side="top"')
    expect(src).toContain('portal')
    const host = await renderChip()
    expect(host.textContent).not.toContain('进行中') // label 悬停携带，不作为正文渲染
    expect(host.querySelector('title')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// 提示随事件更新（AC 四.10/11/12——useProjection 桩重放事件序列：
// created → node-done → updated（追加/移除），act 内切桩返回值模拟视图推送）
// ---------------------------------------------------------------------------

describe('ScheduleChip 提示随事件更新（重放事件序列）', () => {
  beforeEach(() => {
    document.body.innerHTML = '' // portal 气泡落在 body——逐用例清场
  })

  // 事件序列 → 投影视图快照（折叠语义归投影单测；此处重放客户端视图推送）。
  const created = viewOf({ slugs: ['a', 'b', 'c'], done: [] })
  const afterNodeDone = viewOf({ slugs: ['a', 'b', 'c'], done: ['a'] })
  const afterAppend = viewOf({ slugs: ['a', 'b', 'c', 'd'], done: ['a'] })
  const afterRemove = viewOf({ slugs: ['a', 'b', 'd'], done: ['a'] })

  // 可切桩：同一组件实例下 act 内换桩返回值（模拟投影视图变化推送），再重渲染。
  async function renderScripted(initial: ForgeScheduleView) {
    let current = initial
    const useProjection = () => current
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () => {
      root.render(<ScheduleChip useProjection={useProjection} />)
    })
    const push = async (view: ForgeScheduleView): Promise<void> => {
      current = view
      await act(async () => {
        root.render(<ScheduleChip useProjection={useProjection} />) // 同一实例重渲染——useProjection 现读新视图
        await Promise.resolve()
      })
    }
    return { host, push }
  }

  // 悬浮：pointerover 冒泡触发 React 合成 pointerenter（delayMs 缺省 0 即开），
  // 官方 Tooltip 气泡 portal 到 body——读 [role="tooltip"] 的 label 文本。
  async function hover(host: HTMLElement): Promise<void> {
    await act(async () => {
      host
        .querySelector<HTMLElement>('.dswf-schip')!
        .dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
      await Promise.resolve()
    })
  }

  const bubbleText = (): string =>
    document.querySelector<HTMLElement>('[role="tooltip"]')?.textContent ?? ''

  it('created → node-done：节点 a 移入已完成组，tooltip label 随之翻转（AC 四.11）', async () => {
    const { host, push } = await renderScripted(created)
    await hover(host)
    expect(bubbleText()).toBe(
      ['Schedule', '进行中', 'a', '待执行', 'b', 'c'].join('\n'),
    )
    await push(afterNodeDone) // 同一实例、悬浮态持续，label 换新视图现算
    expect(bubbleText()).toBe(
      ['Schedule', '进行中', 'b', '待执行', 'c', '已完成', 'a'].join('\n'),
    )
    expect(bubbleText()).toContain('已完成')
    expect(host.querySelector('.dswf-schip')).not.toBeNull()
  })

  it('updated 追加 d / 移除 c：提示列表随之更新（AC 四.12）', async () => {
    const { host, push } = await renderScripted(afterNodeDone)
    await hover(host)
    expect(bubbleText()).toBe(
      ['Schedule', '进行中', 'b', '待执行', 'c', '已完成', 'a'].join('\n'),
    )
    await push(afterAppend) // add：新节点入列（排在编排尾部）
    expect(bubbleText()).toBe(
      ['Schedule', '进行中', 'b', '待执行', 'c', 'd', '已完成', 'a'].join('\n'),
    )
    await push(afterRemove) // remove：c 出列，余序不变
    expect(bubbleText()).toBe(
      ['Schedule', '进行中', 'b', '待执行', 'd', '已完成', 'a'].join('\n'),
    )
  })

  it('没有节点的组不出现在提示中（更新径——node-done 后待执行空 → 「待执行」整段缺席，AC 四.10）', async () => {
    const { host, push } = await renderScripted(
      viewOf({ slugs: ['a', 'b'], done: [] }),
    )
    await hover(host)
    expect(bubbleText()).toContain('待执行')
    await push(viewOf({ slugs: ['a', 'b'], done: ['a'] }))
    expect(bubbleText()).toBe(
      ['Schedule', '进行中', 'b', '已完成', 'a'].join('\n'),
    )
    expect(bubbleText()).not.toContain('待执行')
  })
})

// ---------------------------------------------------------------------------
// 显示条件与组件渲染一致（判定放纯函数、组件只消费布尔结果）
// ---------------------------------------------------------------------------

describe('ScheduleChip 谓词与渲染一致', () => {
  it('谓词 true ⟺ 渲染出钮；谓词 false ⟺ 空渲染', () => {
    const views: ForgeScheduleView[] = [
      viewOf(),
      viewOf({ open: false }),
      viewOf({ slugs: [] }),
      viewOf({ done: ['a', 'b', 'c'] }),
      viewOf({ slugs: ['a'], done: [] }),
    ]
    for (const view of views) {
      const rendered = renderToStatic(
        <ScheduleChip useProjection={() => view} />,
      )
      expect(rendered.length > 0).toBe(scheduleChipVisible(view))
    }
  })
})
