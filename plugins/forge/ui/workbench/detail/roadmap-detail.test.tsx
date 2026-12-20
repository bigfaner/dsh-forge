declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { afterEach, describe, expect, it } from 'vitest'
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { RoadmapDetail, carriedEdgesOf } from './roadmap-detail.js'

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

const ACS = [
  {
    acKey: 'f110ece2-7fa2-4f3d-a87b-808af8f444f6',
    criterion:
      '工作台「Forge」在没有任何会话、没有任何工作区时即可打开并使用。',
  },
  {
    acKey: 'fe5f9983-5b03-4508-b3bc-5c8618fd1b57',
    criterion: '窗口不小于 1440 宽且侧栏展开时，Roadmap 全景与需关注同屏可见。',
  },
  {
    acKey: 'c22b6c75-2ee2-4a4c-bb20-21d44e849ac3',
    criterion: '工作台跟随项目列表当前绑定的项目。',
  },
]

function propsOf() {
  return {
    open: true,
    onClose: () => undefined,
    roadmapSlug: 'forge-workbench',
    title: 'Forge 工作台',
    status: 'in_progress' as const,
    brief: null,
    acs: ACS,
    milestones: [
      {
        milestoneId: 'milestone-m1-uuid',
        seq: 1,
        title: 'M1 整页承载：骨架与布局样式',
        status: 'completed' as const,
        acEntries: [
          {
            acKey: 'cd53e464-7b1f-4086-b38d-b113f40750d8',
            address: ACS[0]!.acKey,
          },
        ],
      },
      {
        milestoneId: 'milestone-m2-uuid',
        seq: 2,
        title: 'M2 全景与下钻',
        status: 'in_progress' as const,
        acEntries: [
          {
            acKey: '09f0c9fa-bfa0-4f4c-888a-65c950ed593d',
            address: ACS[1]!.acKey,
          },
        ],
      },
    ],
  }
}

const UUID_SHAPE =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

describe('RoadmapDetail（真实形态 UUID 数据）', () => {
  it('左栏逐行显示判据文本，不向用户暴露 UUID 形态内部 id', () => {
    mount(<RoadmapDetail {...propsOf()} />)
    const text = document.body.textContent ?? ''
    for (const ac of ACS) expect(text).toContain(ac.criterion)
    expect(UUID_SHAPE.test(text)).toBe(false)
  })

  it('承载判定按 address 对账：被指向的不标「未承载」，零承载的才标', () => {
    mount(<RoadmapDetail {...propsOf()} />)
    const text = document.body.textContent ?? ''
    expect(text).toContain('未承载')
    expect((text.match(/未承载/g) ?? []).length).toBe(1)
  })

  it('carriedEdgesOf 出边键对齐左栏 acKey 与右栏 milestoneId', () => {
    const edges = carriedEdgesOf(propsOf().milestones)
    expect(edges).toEqual([
      { leftKey: ACS[0]!.acKey, rightKey: 'milestone-m1-uuid' },
      { leftKey: ACS[1]!.acKey, rightKey: 'milestone-m2-uuid' },
    ])
  })
})

describe('RoadmapDetail 读面三态（读失败/在途不得冒充「确无」）', () => {
  it('读面在途（readPhase=loading）：呈加载态，不出现「未定义 AC」断言文案', () => {
    mount(
      <RoadmapDetail
        {...propsOf()}
        readPhase="loading"
        acs={[]}
        milestones={[]}
      />,
    )
    const text = document.body.textContent ?? ''
    expect(document.querySelector('[data-dswf-rmd-loading]')).not.toBeNull()
    expect(text).toContain('读取中')
    expect(text).not.toContain('未定义 AC')
    expect(text).not.toContain('未设里程碑')
  })

  it('读面失败（readPhase=unavailable）：呈不可用原因与重试指引，不出现「未定义 AC」断言文案', () => {
    mount(
      <RoadmapDetail
        {...propsOf()}
        readPhase="unavailable"
        acs={[]}
        milestones={[]}
      />,
    )
    const text = document.body.textContent ?? ''
    expect(document.querySelector('[data-dswf-rmd-unavailable]')).not.toBeNull()
    expect(text).toContain('读取失败')
    expect(text).toContain('重试')
    expect(text).not.toContain('未定义 AC')
    expect(text).not.toContain('未设里程碑')
  })

  it('读面就绪且确为空：保留「确无」断言文案（三态不吞确无）', () => {
    mount(
      <RoadmapDetail
        {...propsOf()}
        readPhase="ready"
        acs={[]}
        milestones={[]}
      />,
    )
    expect(document.querySelector('[data-dswf-rmd-empty]')).not.toBeNull()
    expect(document.body.textContent ?? '').toContain('该 Roadmap 未定义 AC')
  })
})
