declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { afterEach, describe, expect, it } from 'vitest'
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { BugCard } from '@dsh-forge/lib-api/dto/bugs'
import { BugDetailModal } from './bug-detail-modal.js'

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLElement | undefined

function mount(ui: ReactNode): void {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root.render(ui))
}

afterEach(async () => {
  if (root !== undefined && container !== undefined) {
    await act(async () => root.unmount())
    container.remove()
    root = undefined
    container = undefined
  }
})

function bugCardOf(
  overrides: Partial<BugCard> & Pick<BugCard, 'bugId'>,
): BugCard {
  return {
    summary: '摘要',
    bugDesc: '缺陷正文',
    triggerDesc: '触发正文',
    expected: '期望正文',
    actual: '实际正文',
    reporter: 'fixture',
    createdAt: '2026-12-16T09:00:00+08:00',
    updatedAt: '2026-12-16T09:00:00+08:00',
    ...overrides,
  }
}

const BUG = bugCardOf({
  bugId: 'bg-1',
  summary: '连线端点错位',
  bugStatus: 'open',
  errorType: 'geometry-drift',
  suspected: 'a/b.ts:12',
})

function textOf(selector: string): string {
  const el = document.querySelector(selector)
  if (el === null) throw new Error(`未找到 ${selector}`)
  return el.textContent ?? ''
}

describe('缺陷详情浮层', () => {
  it('标题「缺陷 · <id>」+ 摘要节（状态胶囊）+ 错误类型/疑似位置（等宽）/登记时间', () => {
    mount(<BugDetailModal open onClose={() => {}} bug={BUG} />)
    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog?.textContent).toContain('缺陷 · bg-1')
    expect(document.querySelector('[data-dswf-bugd-summary]')).not.toBeNull()
    expect(
      document.querySelector('[data-dswf-bugd-summary] b')?.textContent,
    ).toBe('连线端点错位')
    expect(
      document.querySelector('[data-dswf-bugd-summary]')?.textContent,
    ).toContain('待修复')
    expect(textOf('[data-dswf-bugd-error-type]')).toBe('geometry-drift')
    expect(textOf('[data-dswf-bugd-suspected]')).toBe('a/b.ts:12')
    expect(textOf('[data-dswf-bugd-created-at]')).toBe('2026-12-16 09:00:00')
  })

  it('描述/触发/期望/实际四段', () => {
    mount(<BugDetailModal open onClose={() => {}} bug={BUG} />)
    const body = document.querySelector('[data-dswf-bugd-body]')
    expect(body?.textContent).toContain('缺陷：缺陷正文')
    expect(body?.textContent).toContain('触发：触发正文')
    expect(body?.textContent).toContain('期望：期望正文')
    expect(body?.textContent).toContain('实际：实际正文')
  })

  it('修复方式（含 commit 等宽）、无法复现原因（琥珀）、关闭方式：有则列、无则不出', () => {
    mount(
      <BugDetailModal
        open
        onClose={() => {}}
        bug={bugCardOf({
          bugId: 'bg-f',
          bugStatus: 'fixed',
          fixApproach: '改回锚点计算',
          commitHash: 'abc1234',
        })}
      />,
    )
    expect(textOf('[data-dswf-bugd-fix-approach]')).toBe(
      '改回锚点计算 · commit abc1234',
    )
    expect(document.querySelector('[data-dswf-bugd-unresolved]')).toBeNull()
    expect(document.querySelector('[data-dswf-bugd-close]')).toBeNull()
    act(() => root!.unmount())
    container!.remove()
    mount(
      <BugDetailModal
        open
        onClose={() => {}}
        bug={bugCardOf({
          bugId: 'bg-u',
          bugStatus: 'unresolved',
          unresolvedReason: '三次尝试均未复现',
        })}
      />,
    )
    const unresolved = document.querySelector('[data-dswf-bugd-unresolved]')
    expect(unresolved?.textContent).toBe('三次尝试均未复现')
    expect(unresolved?.className).toContain('dswf-ovl-warn')
    expect(document.querySelector('[data-dswf-bugd-fix-approach]')).toBeNull()
    act(() => root!.unmount())
    container!.remove()
    mount(
      <BugDetailModal
        open
        onClose={() => {}}
        bug={bugCardOf({
          bugId: 'bg-c',
          bugStatus: 'closed',
          closeKind: 'wont-fix',
          closeReason: '判定不修',
        })}
      />,
    )
    expect(textOf('[data-dswf-bugd-close]')).toBe('wont-fix · 判定不修')
    act(() => root!.unmount())
    container!.remove()
    mount(<BugDetailModal open onClose={() => {}} bug={BUG} />)
    expect(document.querySelector('[data-dswf-bugd-fix-approach]')).toBeNull()
    expect(document.querySelector('[data-dswf-bugd-unresolved]')).toBeNull()
    expect(document.querySelector('[data-dswf-bugd-close]')).toBeNull()
  })

  it('复发链：前驱标注 + 「复发链（N 条 · 沿前驱指针回溯）」+ 链根/复发i 条目行；孤条不渲染', () => {
    const chain = [
      bugCardOf({ bugId: 'bg-1', summary: '链根摘要', bugStatus: 'fixed' }),
      bugCardOf({
        bugId: 'bg-2',
        summary: '复发摘要',
        bugStatus: 'open',
        recurrenceOf: 'bg-1',
      }),
    ]
    mount(
      <BugDetailModal open onClose={() => {}} bug={chain[1]!} chain={chain} />,
    )
    expect(textOf('[data-dswf-bugd-recflag]')).toBe('复发 · 前驱 bg-1')
    const chainSec = document.querySelector('[data-dswf-bugd-chain]')
    expect(chainSec?.textContent).toContain('复发链（2 条 · 沿前驱指针回溯）')
    expect(
      document.querySelector("[data-dswf-bugd-chain-entry='bg-1']")
        ?.textContent,
    ).toBe('链根 · bg-1 · 已修复 · 链根摘要')
    expect(
      document.querySelector("[data-dswf-bugd-chain-entry='bg-2']")
        ?.textContent,
    ).toBe('复发1 · bg-2 · 待修复 · 复发摘要')
    act(() => root!.unmount())
    container!.remove()
    mount(<BugDetailModal open onClose={() => {}} bug={BUG} />)
    expect(document.querySelector('[data-dswf-bugd-chain]')).toBeNull()
    expect(document.querySelector('[data-dswf-bugd-recflag]')).toBeNull()
  })

  it('错误类型与疑似位置缺省显「—」，不留空白', () => {
    mount(
      <BugDetailModal
        open
        onClose={() => {}}
        bug={bugCardOf({ bugId: 'bg-x', bugStatus: 'open' })}
      />,
    )
    expect(textOf('[data-dswf-bugd-error-type]')).toBe('—')
    expect(textOf('[data-dswf-bugd-suspected]')).toBe('—')
  })

  it('open=false 不渲染浮层', () => {
    mount(<BugDetailModal open={false} onClose={() => {}} bug={BUG} />)
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })
})
