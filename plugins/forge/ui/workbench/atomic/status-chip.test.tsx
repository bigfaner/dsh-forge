import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { StatusChip } from './status-chip.js'
import { StatusDot as StatusDotAtom } from './status-dot.js'
import { chipTagTone, dotStateOf } from './status-tone.js'

describe('status-tone', () => {
  it('六档语义映射到官方既有色档，悬空用琥珀档', () => {
    expect(chipTagTone('ongoing')).toBe('info')
    expect(chipTagTone('todo')).toBe('neutral')
    expect(chipTagTone('blocked')).toBe('danger')
    expect(chipTagTone('done')).toBe('success')
    expect(chipTagTone('neutral')).toBe('outline')
    expect(chipTagTone('dangling')).toBe('warning')
    expect(dotStateOf('dangling')).toBe('warning')
    expect(dotStateOf('done')).toBe('done')
    expect(dotStateOf('blocked')).toBe('error')
  })
})

describe('StatusChip', () => {
  it('渲染官方 Tag 胶囊', () => {
    const html = renderToStaticMarkup(
      <StatusChip status="done" label="已完成" />,
    )
    expect(html).toContain('已完成')
    expect(html).toContain('dswf-status-chip')
  })

  it('带 onClick 渲染为按钮（状态切换弹窗触发钮）', () => {
    const html = renderToStaticMarkup(
      <StatusChip status="todo" label="待办" onClick={() => {}} />,
    )
    expect(html).toContain('<button')
    expect(html).toContain('dswf-status-chip-btn')
    expect(html).toContain('data-dswf-status-chip="todo"')
  })

  it('无 onClick 不渲染按钮', () => {
    const html = renderToStaticMarkup(<StatusChip status="todo" label="待办" />)
    expect(html).not.toContain('<button')
  })
})

describe('StatusDot', () => {
  it('渲染官方 StateDot（8px）', () => {
    expect(renderToStaticMarkup(<StatusDotAtom status="ongoing" />)).toContain(
      'dswf-status-dot',
    )
  })
  it('dotStateOf 覆盖全部六档', () => {
    for (const s of [
      'ongoing',
      'todo',
      'blocked',
      'done',
      'neutral',
      'dangling',
    ] as const) {
      expect(dotStateOf(s)).toBeTypeOf('string')
    }
  })
})
