declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { afterEach, describe, expect, it } from 'vitest'
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MilestoneDetail } from './milestone-detail.js'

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

const REAL_M1_SHAPE = {
  acEntries: [],
  specs: [
    {
      slug: 'plugin-interaction-contract-m1-foundation',
      title: 'M1 规范正本与地基',
      status: 'in_progress' as const,
      hasGoalAcs: true,
    },
  ],
}

describe('MilestoneDetail（真实 wire 形态：AC 确无但所挂 Spec 在场）', () => {
  it('右栏列出所挂 Spec，不被 AC 空集连带隐藏', () => {
    mount(<MilestoneDetail {...propsOf(REAL_M1_SHAPE)} />)
    const text = document.body.textContent ?? ''
    expect(text).toContain('plugin-interaction-contract-m1-foundation')
    expect(text).toContain('M1 规范正本与地基')
  })

  it('左栏给出明确原因「该里程碑未定义 AC」，而非整幅空态', () => {
    mount(<MilestoneDetail {...propsOf(REAL_M1_SHAPE)} />)
    const text = document.body.textContent ?? ''
    expect(text).toContain('该里程碑未定义 AC')
    expect(document.querySelector('[data-dswf-msd-empty]')).toBeNull()
  })

  it('确无 AC 且未挂 Spec：整幅空态文案区分原因', () => {
    mount(<MilestoneDetail {...propsOf({ acEntries: [], specs: [] })} />)
    const text = document.body.textContent ?? ''
    expect(document.querySelector('[data-dswf-msd-empty]')).not.toBeNull()
    expect(text).toContain('该里程碑未定义 AC')
    expect(text).toContain('未挂 Spec')
  })
})

function propsOf(shape: {
  acEntries: readonly []
  specs: readonly {
    slug: string
    title: string
    status: 'in_progress'
    hasGoalAcs: boolean
  }[]
}) {
  return {
    open: true,
    onClose: () => undefined,
    roadmapSlug: 'plugin-interaction-contract',
    seq: 1,
    title: 'M1 规范正本与地基',
    status: 'in_progress' as const,
    acEntries: shape.acEntries,
    specs: shape.specs,
  }
}
