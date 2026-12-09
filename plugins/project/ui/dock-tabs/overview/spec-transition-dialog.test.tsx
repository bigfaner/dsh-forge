// @vitest-environment happy-dom -- 官方 Menu 装载期即触 DOM（useMenuSubmenu）+ portal 弹层展开态需 document 在场
// spec 状态流转对话框单测（spec-discard-and-delete 21）——目标状态控件 = 官方 Menu 下拉：
// AC-1 闭合态锚钮（官方 Menu anchor 形态：当前目标态直出 + ▾ + aria）；AC-2 展开态官方
// 弹层（portal 渲染进 document.body 官方弹层容器，逐项可选择 + selection='check'）；
// AC-3 五个未完成态选项集含「已废弃」（design/ui.md §2.1 派生表：行序 + 理由必填判定 +
// 边说明文案）。纯投影面（矩阵/必填/hint/id 守卫）直测；交互面 createRoot + act（真实
// DOM 链路——spec-tab.test.tsx 渲染壳同构）。
import { afterEach, describe, expect, it } from 'vitest'
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import {
  SPEC_TRANSITION_MATRIX,
  SpecTransitionDialog,
  asSpecUiStatus,
  specNoteRequired,
  specTransitionHint,
} from './spec-transition-dialog.js'

const NOOP = (): void => {}

type DialogFrom = Parameters<typeof SpecTransitionDialog>[0]['from']

function dialogOf(from: DialogFrom): ReactNode {
  return (
    <SpecTransitionDialog
      projectId="p1"
      slug="spec-a"
      title="标题 A"
      from={from}
      transition={async (q) => ({ slug: q.slug, specStatus: q.to })}
      onCancel={NOOP}
      onDone={NOOP}
    />
  )
}

/** 挂载壳（根登记——afterEach 统一卸载，portal 容器随根级联摘除） */
const roots: Array<{ host: HTMLElement; root: Root }> = []

async function renderDialog(from: DialogFrom): Promise<HTMLElement> {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ host, root })
  await act(async () => {
    root.render(dialogOf(from))
  })
  await act(async () => {
    await Promise.resolve()
  })
  return host
}

afterEach(async () => {
  for (const { root } of roots) {
    await act(async () => {
      root.unmount()
    })
  }
  roots.length = 0
  document.body.replaceChildren()
})

/** 官方 Menu 弹层行集（portal 面——body 直下官方弹层容器内的 menuitem 行） */
function menuRows(): HTMLElement[] {
  return [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')]
}

async function clickMenuRow(label: string): Promise<void> {
  const row = menuRows().find((el) => el.textContent?.includes(label))
  if (row === undefined) throw new Error(`弹层行缺席：${label}`)
  await act(async () => {
    row.click()
  })
}

function anchor(): HTMLButtonElement {
  return document.body.querySelector<HTMLButtonElement>(
    '[data-dswf-ov-std-to]',
  )!
}

describe('SPEC_TRANSITION_MATRIX（design/ui.md §2.1 派生表——七行逐行）', () => {
  it('选项集与行序逐行钉死（生命周期序在前、回退边在后、废弃居末）', () => {
    expect(SPEC_TRANSITION_MATRIX).toEqual({
      draft: ['awaiting_approval', 'discarded'],
      awaiting_approval: ['approved', 'draft', 'discarded'],
      approved: ['in_progress', 'discarded'],
      in_progress: ['awaiting_acceptance', 'discarded'],
      awaiting_acceptance: ['completed', 'in_progress', 'discarded'],
      discarded: ['draft'],
      completed: [],
    })
  })

  it('理由必填判定：驳回/退回/废弃（任一未完成态）/恢复必填，推进边零必填', () => {
    expect(specNoteRequired('awaiting_approval', 'draft')).toBe(true)
    expect(specNoteRequired('awaiting_acceptance', 'in_progress')).toBe(true)
    for (const from of [
      'draft',
      'awaiting_approval',
      'approved',
      'in_progress',
      'awaiting_acceptance',
    ] as const) {
      expect(specNoteRequired(from, 'discarded')).toBe(true)
    }
    expect(specNoteRequired('discarded', 'draft')).toBe(true)
    expect(specNoteRequired('draft', 'awaiting_approval')).toBe(false)
    expect(specNoteRequired('approved', 'in_progress')).toBe(false)
    expect(specNoteRequired('in_progress', 'awaiting_acceptance')).toBe(false)
    expect(specNoteRequired('awaiting_acceptance', 'completed')).toBe(false)
  })

  it('边说明：废弃/恢复两行（ui.md §2.1 文案）+ 既有驳回/退回/验收三行 + 无边 undefined', () => {
    expect(specTransitionHint('draft', 'discarded')).toBe(
      '废弃：spec 停止推进并留档，须填写理由。',
    )
    expect(specTransitionHint('discarded', 'draft')).toBe(
      '恢复：spec 回到草稿，各 Goal 保持废弃前状态，须填写理由。',
    )
    expect(specTransitionHint('awaiting_approval', 'draft')).toBe(
      '驳回：spec 退回 draft 修订，须填写理由。',
    )
    expect(specTransitionHint('awaiting_acceptance', 'in_progress')).toBe(
      '退回：spec 回到实现中，须填写理由。',
    )
    expect(specTransitionHint('awaiting_acceptance', 'completed')).toBe(
      '验收通过：spec 冻结为 completed，之后不再改动。',
    )
    expect(specTransitionHint('draft', 'awaiting_approval')).toBeUndefined()
    expect(specTransitionHint('draft', undefined)).toBeUndefined()
  })

  it('asSpecUiStatus：菜单 id 守卫（七值命中；未知 = undefined——onSelect 防御面）', () => {
    expect(asSpecUiStatus('draft')).toBe('draft')
    expect(asSpecUiStatus('discarded')).toBe('discarded')
    expect(asSpecUiStatus('bogus')).toBeUndefined()
  })
})

describe('目标状态下拉（AC-1——官方 Menu 锚钮闭合态）', () => {
  it('锚钮 = 当前目标态直出 + ▾ + aria-haspopup/aria-expanded + 官方 Menu 弹层闭态零出场', async () => {
    const host = await renderDialog('awaiting_approval')
    expect(anchor().getAttribute('aria-haspopup')).toBe('menu')
    expect(anchor().getAttribute('aria-expanded')).toBe('false')
    expect(anchor().getAttribute('data-dswf-ov-std-to')).toBe('approved')
    expect(anchor().textContent).toContain('已批准')
    expect(anchor().textContent).toContain('▾')
    expect(menuRows()).toHaveLength(0)
    // 自绘 <select> 退役（任务 21——目标态控件换官方下拉）
    expect(host.innerHTML).not.toContain('<select')
  })
})

describe('目标状态下拉展开（AC-2/AC-3——官方弹层 portal + 逐项可选）', () => {
  it('draft 弹层行集 = 送审中、已废弃（AC-3——未完成态含已废弃），挂官方弹层容器（document.body 直下）', async () => {
    const host = await renderDialog('draft')
    expect(menuRows()).toHaveLength(0)
    await act(async () => {
      anchor().click()
    })
    const rows = menuRows()
    expect(rows.map((el) => el.textContent)).toEqual(['送审中', '已废弃'])
    // 官方弹层容器 = portal 渲染进 document.body（不在宿主子树内——Modal 裁剪面之外）
    for (const row of rows) {
      expect(host.contains(row)).toBe(false)
      expect(document.body.contains(row)).toBe(true)
    }
  })

  it('点选「已废弃」→ 弹层收拢 + 锚钮直出新值 + 废弃 hint + 理由（必填）label 实时切换', async () => {
    await renderDialog('draft')
    await act(async () => {
      anchor().click()
    })
    await clickMenuRow('已废弃')
    expect(menuRows()).toHaveLength(0)
    expect(anchor().getAttribute('data-dswf-ov-std-to')).toBe('discarded')
    expect(anchor().textContent).toContain('已废弃')
    expect(document.body.textContent).toContain(
      '废弃：spec 停止推进并留档，须填写理由。',
    )
    expect(document.body.textContent).toContain('理由（必填）')
    expect(
      anchor().getAttribute('aria-haspopup'),
      '选中收拢后锚钮仍在场（官方 Menu onClose 语义）',
    ).toBe('menu')
  })

  it('空理由确认（已废弃目标）→ note-required 错误条留场 + 零 transition 调用 + 目标态保留', async () => {
    const calls: unknown[] = []
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    roots.push({ host, root })
    await act(async () => {
      root.render(
        <SpecTransitionDialog
          projectId="p1"
          slug="spec-a"
          title="标题 A"
          from="draft"
          transition={async (q) => {
            calls.push(q)
            return { slug: q.slug, specStatus: q.to }
          }}
          onCancel={NOOP}
          onDone={NOOP}
        />,
      )
    })
    await act(async () => {
      anchor().click()
    })
    await clickMenuRow('已废弃')
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-dswf-ov-std-confirm]')!
        .click()
    })
    expect(calls).toEqual([])
    expect(
      document.body
        .querySelector('[data-dswf-ov-std-error]')
        ?.getAttribute('data-dswf-ov-std-error'),
    ).toBe('note-required')
    expect(anchor().getAttribute('data-dswf-ov-std-to')).toBe('discarded')
  })
})

describe('已废弃源弹框（spec-discard-and-delete 22——恢复边理由必填与单选项）', () => {
  it('当前状态 Tag 显示「已废弃」+ 目标选项仅草稿（§2.1 discarded 源行单出边）', async () => {
    await renderDialog('discarded')
    expect(anchor().getAttribute('data-dswf-ov-std-to')).toBe('draft')
    expect(anchor().textContent).toContain('草稿')
    expect(document.body.textContent).toContain('理由（必填）')
    expect(document.body.textContent).toContain(
      '恢复：spec 回到草稿，各 Goal 保持废弃前状态，须填写理由。',
    )
    await act(async () => {
      anchor().click()
    })
    expect(menuRows().map((el) => el.textContent)).toEqual(['草稿'])
    await act(async () => {
      menuRows()[0]!.click()
    })
    expect(menuRows()).toHaveLength(0)
    expect(anchor().getAttribute('data-dswf-ov-std-to')).toBe('draft')
  })

  it('空理由确认恢复（discarded→draft）→ note-required 错误条留场 + 零 transition 调用 + 弹框不关', async () => {
    const calls: unknown[] = []
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    roots.push({ host, root })
    await act(async () => {
      root.render(
        <SpecTransitionDialog
          projectId="p1"
          slug="spec-a"
          title="标题 A"
          from="discarded"
          transition={async (q) => {
            calls.push(q)
            return { slug: q.slug, specStatus: q.to }
          }}
          onCancel={NOOP}
          onDone={NOOP}
        />,
      )
    })
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-dswf-ov-std-confirm]')!
        .click()
    })
    expect(calls).toEqual([])
    expect(
      document.body
        .querySelector('[data-dswf-ov-std-error]')
        ?.getAttribute('data-dswf-ov-std-error'),
    ).toBe('note-required')
    expect(
      document.body.querySelector('[data-dswf-ov-std-note]'),
      '弹框不关（正文 textarea 在场）',
    ).not.toBeNull()
    expect(anchor().getAttribute('data-dswf-ov-std-to')).toBe('draft')
  })

  it('非空理由确认恢复 → transition 收 note（照常提交，理由进台账）', async () => {
    const calls: Array<Record<string, unknown>> = []
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    roots.push({ host, root })
    await act(async () => {
      root.render(
        <SpecTransitionDialog
          projectId="p1"
          slug="spec-a"
          title="标题 A"
          from="discarded"
          transition={async (q) => {
            calls.push({ ...q })
            return { slug: q.slug, specStatus: q.to }
          }}
          onCancel={NOOP}
          onDone={NOOP}
        />,
      )
    })
    await act(async () => {
      const note = document.body.querySelector<HTMLTextAreaElement>(
        '[data-dswf-ov-std-note]',
      )!
      // 经原型 setter 写值（直赋 .value 会脱钩 React value tracker——onChange 被
      // 去重吞掉），再冒泡 input 事件驱动受控 onChange
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
      )!.set!.call(note, '重新做')
      note.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-dswf-ov-std-confirm]')!
        .click()
    })
    expect(calls).toEqual([
      { projectId: 'p1', slug: 'spec-a', to: 'draft', note: '重新做' },
    ])
  })
})
