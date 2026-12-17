declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { afterEach, describe, expect, it } from 'vitest'
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type {
  CheckpointReadDto,
  ReviewTimelineEntry,
} from '@dsh-forge/lib-api/dto/forge'
import {
  checkpointLabelOf,
  RetroCard,
  retroEntryKindOf,
  retroEntryTextOf,
  retroKeyActionOf,
  retroTimeLines,
  taskCreatedTextOf,
} from './retro-card.js'

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLElement | undefined

function mount(ui: ReactNode): HTMLElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root.render(ui))
  return container
}

afterEach(async () => {
  if (root !== undefined && container !== undefined) {
    await act(async () => root.unmount())
    container.remove()
    root = undefined
    container = undefined
  }
})

const READ: CheckpointReadDto = {
  marks: [],
  metrics: {
    firstPassRate: 0.714,
    reworkRatio: 0.4,
    reviewWaves: 2,
    fixDensity: 0.1428,
  },
  counts: { tasks: 7, settled: 5, blocked: 2, bugs: 3 },
}

const ENTRIES: readonly ReviewTimelineEntry[] = [
  {
    kind: 'checkpoint',
    at: '2026-12-16T09:30:05Z',
    mark: 'first-pass-complete',
    baseCommitHash: 'abc1234567',
    tasksTotal: 7,
    commitsTotal: 10,
    fixesTotal: 1,
    evidenceDebtsTotal: 0,
  },
  {
    kind: 'settlement',
    at: '2026-12-16T10:00:00Z',
    taskId: 'tid-1',
    slug: 'forge-workbench-panorama',
    localId: '3.1',
    title: '实现 AC 连线视图',
    result: 'success',
    summary: '三卡装配完成',
  },
  {
    kind: 'settlement',
    at: '2026-12-16T11:00:00Z',
    taskId: 'tid-2',
    slug: 'forge-workbench-panorama',
    localId: '3.2',
    title: '连线对齐推导',
    result: 'blocked',
    blockedReason: '锚点漂移待归因',
    rootCause: 'new-problem',
  },
  {
    kind: 'bug',
    at: '2026-12-16T12:00:00Z',
    bugId: 'bg-9',
    summary: '连线端点错位',
    status: 'open',
    errorType: 'geometry-drift',
  },
]

function retroRoot(el: HTMLElement): HTMLElement {
  const node = el.querySelector('[data-dswf-retro]')
  if (!(node instanceof HTMLElement)) throw new Error('未找到复盘卡锚')
  return node
}

function entryAt(el: HTMLElement, index: number): HTMLButtonElement {
  const node = el.querySelector(`[data-dswf-retro-ev='${index}']`)
  if (!(node instanceof HTMLButtonElement)) throw new Error('未找到条目锚')
  return node
}

describe('retroKeyActionOf（键盘交互逻辑）', () => {
  it('Enter/空格 → toggle 当前条；Escape 有展开 → collapse，无展开 → none', () => {
    expect(retroKeyActionOf('Enter', 2, 5, undefined)).toEqual({
      kind: 'toggle',
      index: 2,
    })
    expect(retroKeyActionOf(' ', 2, 5, 2)).toEqual({ kind: 'toggle', index: 2 })
    expect(retroKeyActionOf('Escape', 1, 5, 1)).toEqual({ kind: 'collapse' })
    expect(retroKeyActionOf('Escape', 1, 5, undefined)).toEqual({
      kind: 'none',
    })
  })
  it('↑/↓ 在条目间移动，越界不动', () => {
    expect(retroKeyActionOf('ArrowDown', 0, 3, undefined)).toEqual({
      kind: 'move',
      index: 1,
    })
    expect(retroKeyActionOf('ArrowDown', 2, 3, undefined)).toEqual({
      kind: 'none',
    })
    expect(retroKeyActionOf('ArrowUp', 2, 3, undefined)).toEqual({
      kind: 'move',
      index: 1,
    })
    expect(retroKeyActionOf('ArrowUp', 0, 3, undefined)).toEqual({
      kind: 'none',
    })
  })
  it('其它键 → none', () => {
    expect(retroKeyActionOf('Tab', 1, 3, undefined)).toEqual({ kind: 'none' })
  })
})

describe('条目分类与行文本', () => {
  it('四类分型：blocked 结算 → blocked、缺陷 → bug、检查点 → checkpoint、其余 → other', () => {
    expect(retroEntryKindOf(ENTRIES[0]!)).toBe('checkpoint')
    expect(retroEntryKindOf(ENTRIES[1]!)).toBe('other')
    expect(retroEntryKindOf(ENTRIES[2]!)).toBe('blocked')
    expect(retroEntryKindOf(ENTRIES[3]!)).toBe('bug')
  })
  it('检查点标识词：review-wave-N 带波序数，未知标识原样回显', () => {
    expect(checkpointLabelOf('first-pass-complete')).toBe('首过完成')
    expect(checkpointLabelOf('review-wave-2')).toBe('评审波 2')
    expect(checkpointLabelOf('custom-mark')).toBe('custom-mark')
  })
  it('行文本：检查点带描述语（原型 `${t} · ${desc}` 形态）、成功结算带摘要、阻塞结算不带原因本体（原因仅在行内 rt-sub 一处，与原型不重复）、缺陷、批量创建合并（单条同形态）', () => {
    expect(retroEntryTextOf(ENTRIES[0]!)).toBe('首过完成 · 首轮结算完成')
    expect(retroEntryTextOf(ENTRIES[1]!)).toBe('3.1 三卡装配完成')
    expect(retroEntryTextOf(ENTRIES[2]!)).toBe('3.2 标记为已阻塞')
    expect(retroEntryTextOf(ENTRIES[3]!)).toBe('bg-9 连线端点错位')
    expect(
      taskCreatedTextOf([
        { taskId: 't1', slug: 's', localId: '1.1', title: '甲' },
        { taskId: 't2', slug: 's', localId: '1.2', title: '乙' },
      ]),
    ).toBe('创建 2 个任务（1.1、1.2）')
    expect(
      taskCreatedTextOf([
        { taskId: 't1', slug: 's', localId: '1.1', title: '甲' },
      ]),
    ).toBe('创建 1 个任务（1.1）')
  })
  it('时间两行拆分为日期 / 时分秒', () => {
    expect(retroTimeLines('2026-12-16T09:30:05+08:00')).toEqual([
      '2026-12-16',
      '09:30:05',
    ])
  })
})

describe('RetroCard 渲染行为', () => {
  it('右栏四项硬指标与流程计数（比率取整百分比、返工比 1 : x 形态、波数自然数）', () => {
    const el = retroRoot(
      mount(<RetroCard slug="spec-x" timeline={ENTRIES} read={READ} />),
    )
    const metricOf = (name: string): string | null =>
      el.querySelector(`[data-dswf-retro-metric='${name}'] .dswf-retro-mv`)
        ?.textContent ?? null
    expect(metricOf('首过完成率')).toBe('71%')
    expect(metricOf('返工提交比')).toBe('1 : 0.4')
    expect(metricOf('评审波数')).toBe('2')
    expect(metricOf('修复密度')).toBe('14%')
    const countOf = (name: string): string | null =>
      el.querySelector(`[data-dswf-retro-count='${name}'] .dswf-retro-mv`)
        ?.textContent ?? null
    expect(countOf('任务')).toBe('7')
    expect(countOf('已结算')).toBe('5')
    expect(countOf('阻塞处置')).toBe('2')
    expect(countOf('缺陷')).toBe('3')
  })

  it('阻塞处置条目：红点 + 「阻塞处置」标签 + 行内原因与根因归类两行', () => {
    const el = retroRoot(
      mount(<RetroCard slug="spec-x" timeline={ENTRIES} read={READ} />),
    )
    const blocked = entryAt(el, 2)
    expect(blocked.getAttribute('data-dswf-retro-kind')).toBe('blocked')
    expect(blocked.querySelector('.dswf-retro-kg.is-err')?.textContent).toBe(
      '阻塞处置',
    )
    const subs = [...blocked.querySelectorAll('.dswf-retro-sub span')]
    expect(subs).toHaveLength(2)
    expect(subs[0]?.textContent).toContain('原因')
    expect(subs[0]?.textContent).toContain('锚点漂移待归因')
    expect(subs[1]?.textContent).toContain('根因归类')
    expect(subs[1]?.textContent).toContain('new-problem')
  })

  it('缺陷条目标「缺陷」黑底标签；行内无原因/根因两行', () => {
    const el = retroRoot(
      mount(<RetroCard slug="spec-x" timeline={ENTRIES} read={READ} />),
    )
    const bug = entryAt(el, 3)
    expect(bug.getAttribute('data-dswf-retro-kind')).toBe('bug')
    expect(bug.querySelector('.dswf-retro-kg.is-bug')?.textContent).toBe('缺陷')
    expect(bug.querySelectorAll('.dswf-retro-sub')).toHaveLength(0)
  })

  it('点条目在正下方原地展开详情（detail 为条目的紧邻兄弟）；再点收起', () => {
    const el = retroRoot(
      mount(<RetroCard slug="spec-x" timeline={ENTRIES} read={READ} />),
    )
    expect(el.querySelectorAll('[data-dswf-retro-detail]')).toHaveLength(0)
    const rowOf = (index: number): HTMLElement => {
      const node = entryAt(el, index).parentElement
      if (!(node instanceof HTMLElement)) throw new Error('未找到条目行')
      return node
    }
    act(() => entryAt(el, 1).click())
    const detail = rowOf(1).querySelector('[data-dswf-retro-detail]')
    expect(detail).not.toBeNull()
    // 任务事件详情字段：时间、类型、任务、任务状态、归属、执行会话、内容
    const keys = [...detail!.querySelectorAll('.dswf-retro-k')].map(
      (k) => k.textContent,
    )
    expect(keys).toEqual([
      '时间',
      '类型',
      '任务',
      '任务状态',
      '归属',
      '执行会话',
      '内容',
    ])
    expect(el.querySelectorAll('[data-dswf-retro-detail]')).toHaveLength(1)
    // 再点同一条收起
    act(() => entryAt(el, 1).click())
    expect(el.querySelectorAll('[data-dswf-retro-detail]')).toHaveLength(0)
  })

  it('同一时刻只展开一条：点另一条时原详情收起、新详情展开', () => {
    const el = retroRoot(
      mount(<RetroCard slug="spec-x" timeline={ENTRIES} read={READ} />),
    )
    act(() => entryAt(el, 0).click())
    act(() => entryAt(el, 2).click())
    const details = el.querySelectorAll('[data-dswf-retro-detail]')
    expect(details).toHaveLength(1)
    expect(details[0]!.getAttribute('data-dswf-retro-detail')).toBe('')
    expect(entryAt(el, 0).getAttribute('aria-expanded')).toBe('false')
    expect(entryAt(el, 2).getAttribute('aria-expanded')).toBe('true')
    // 阻塞处置详情附阻塞原因与根因归类
    const detailText = details[0]!.textContent ?? ''
    expect(detailText).toContain('阻塞原因')
    expect(detailText).toContain('锚点漂移待归因')
    expect(detailText).toContain('根因归类')
    expect(detailText).toContain('new-problem')
  })

  it('缺陷详情：时间、类型、缺陷、缺陷状态、错误类型、疑似位置、来源任务', () => {
    const el = retroRoot(
      mount(<RetroCard slug="spec-x" timeline={ENTRIES} read={READ} />),
    )
    act(() => entryAt(el, 3).click())
    const detail = el.querySelector('[data-dswf-retro-detail]')
    expect(detail).not.toBeNull()
    const keys = [...detail!.querySelectorAll('.dswf-retro-k')].map(
      (k) => k.textContent,
    )
    expect(keys).toEqual([
      '时间',
      '类型',
      '缺陷',
      '缺陷状态',
      '错误类型',
      '疑似位置',
      '来源任务',
    ])
  })

  it('Esc 键收起已展开详情（条目键盘径）；↑/↓ 移动条目焦点', () => {
    const el = retroRoot(
      mount(<RetroCard slug="spec-x" timeline={ENTRIES} read={READ} />),
    )
    const second = entryAt(el, 1)
    act(() => second.focus())
    act(() => {
      second.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      )
    })
    expect(el.querySelectorAll('[data-dswf-retro-detail]')).toHaveLength(1)
    act(() => {
      second.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      )
    })
    expect(el.querySelectorAll('[data-dswf-retro-detail]')).toHaveLength(0)
    // 方向键在条目间移动焦点
    act(() => {
      second.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }),
      )
    })
    expect(document.activeElement).toBe(entryAt(el, 0))
  })

  it('空时间线：占位提示，右栏指标照常呈现', () => {
    const el = retroRoot(
      mount(<RetroCard slug="spec-x" timeline={[]} read={READ} />),
    )
    expect(el.querySelector('[data-dswf-retro-empty]')?.textContent).toBe(
      '暂无时间线条目',
    )
    expect(el.querySelectorAll('[data-dswf-retro-tl]')).toHaveLength(0)
    expect(
      el.querySelector("[data-dswf-retro-metric='评审波数']"),
    ).not.toBeNull()
  })
})
