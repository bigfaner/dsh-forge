// SpecChip 装配与组件单测（forge-spec-command-ui 3——conversation.input.left 列表槽
// 状态钮）。三处替身全在测试侧注入：插槽注册面（slots stub）、投影读面
// （useProjection stub）、远端指令执行面（remote.commands stub）。
// 装配层断言注册进插槽的就是导出的 SpecChip 本体（bug 2fcb19b7 判例：注册面测试
// red-when-unwired——接线遗漏时测试必红，不留「注册了占位组件」的静默分叉）。
// 渲染基座平移 plugins/project/ui/dock-tabs/overview/spec-tab.test.tsx 写法
// （happy-dom、createRoot + act 点击夹具、renderToStaticMarkup 静态断言）。
// @vitest-environment happy-dom
// act 环境旗标（react act 警告消音——渲染基座同径声明）。
declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { specClient } from '../../ui/index.js'
import {
  SPEC_CHIP_FAILURE_FEEDBACK_MS,
  SpecChip,
  specChipExitFailureText,
  specChipTooltipText,
  type ForgeSpecView,
} from '../../ui/spec-chip.js'
import type { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { SlotCore } from '@deepseek-ai/dsh-client-ui-slots'
import type {
  TypertDisposer,
  TypertRemoteNamespaceMap,
} from '@deepseek-ai/dsh-typert-protocol'

type CommandsRemote = TypertRemoteNamespaceMap['commands']
type CommandsExecuteResult = Awaited<ReturnType<CommandsRemote['execute']>>

/** 官方 slots.inject 回调效果形（单注销器或注销器可迭组合） */
type SlotEffect = (() => void) | Iterable<() => void>

// ---------------------------------------------------------------------------
// 替身装配面：slots stub（记录 inject 键与 register 调用）+ 官方取法 stub
//（ctx.remote 直读 / ctx.get 现查 remote.commands——ui/index.ts 类型化直读形态）。
// ---------------------------------------------------------------------------

/** 注册项消费面（name/id/inject 窄面——SlotCore.register 选项泛型实例化的结构投影） */
interface CapturedOptions {
  readonly name?: string
  readonly id?: string
  readonly inject?: (sessionId: string) => {
    readonly onExit: () => Promise<CommandsExecuteResult | undefined>
  }
}

interface ChipSlotRegistration {
  readonly options: CapturedOptions
  readonly component: Parameters<SlotCore['register']>[1]
}

/** 注册项选项逐字段守卫提取（泛型实例化的 inject 返回 `object`——消费面窄化在提取点完成） */
function capturedOptionsOf(
  options: Parameters<SlotCore['register']>[0],
): CapturedOptions {
  const face: {
    name?: string
    id?: string
    inject?: CapturedOptions['inject']
  } = {}
  if (typeof options.name === 'string') face.name = options.name
  if ('id' in options && typeof options.id === 'string') face.id = options.id
  if ('inject' in options && typeof options.inject === 'function') {
    // 泛型实例化把 inject 形参位折叠为零参——按消费面实参形恢复（runtime 真 inject 带 sessionId）
    const inject = options.inject as (sessionId: string) => object
    face.inject = (sessionId: string) => {
      const injected = inject(sessionId)
      if (
        typeof injected !== 'object' ||
        injected === null ||
        !('onExit' in injected) ||
        typeof injected.onExit !== 'function'
      ) {
        throw new Error('expected injected face with onExit')
      }
      return injected as {
        readonly onExit: () => Promise<CommandsExecuteResult | undefined>
      }
    }
  }
  return face
}

interface ChipExecuteCall {
  readonly sessionId: string
  readonly line: string
  readonly attachments: Parameters<CommandsRemote['execute']>[2]
}

function ctxStub(opts: {
  execute?: (
    sessionId: string,
    line: string,
    attachments: Parameters<CommandsRemote['execute']>[2],
  ) => Promise<CommandsExecuteResult>
  withSlots?: boolean
}): {
  ctx: Parameters<typeof specClient.apply>[0]
  slotsInjectKeys: string[]
  registrations: ChipSlotRegistration[]
  executeCalls: ChipExecuteCall[]
  getKeys: string[]
} {
  const slotsInjectKeys: string[] = []
  const registrations: ChipSlotRegistration[] = []
  const executeCalls: ChipExecuteCall[] = []
  const getKeys: string[] = []
  const slots = {
    inject: (key: string, register: () => SlotEffect): (() => void) => {
      slotsInjectKeys.push(String(key))
      const effect = register()
      return () => {
        if (typeof effect === 'function') effect()
        else for (const dispose of effect) dispose()
      }
    },
    register: (...args: Parameters<SlotCore['register']>) => {
      const [options, component] = args
      if (options === undefined)
        throw new Error('expected slot registration options')
      registrations.push({ options: capturedOptionsOf(options), component })
      return () => undefined
    },
  } as Pick<SlotRegistry, 'inject' | 'register'>
  const remoteCommands: CommandsRemote = {
    list: async () => ({ ok: true as const, value: [] }),
    execute: (...call: Parameters<CommandsRemote['execute']>) => {
      const [sessionId, line, attachments] = call
      executeCalls.push({
        sessionId: String(sessionId),
        line,
        attachments,
      })
      return (
        opts.execute ?? (() => Promise.resolve({ ok: true, value: undefined }))
      )(String(sessionId), line, attachments)
    },
  }
  const remote = {
    $mount: async (): Promise<TypertDisposer> => {
      await Promise.resolve()
      return async () => {}
    },
  }
  const ctx: Parameters<typeof specClient.apply>[0] = {
    ...(opts.withSlots === false ? {} : { slots }),
    remote,
    get: (key: string) => {
      getKeys.push(String(key))
      if (key === 'remote.commands') return remoteCommands
      return undefined
    },
  }
  return { ctx, slotsInjectKeys, registrations, executeCalls, getKeys }
}

// ---------------------------------------------------------------------------
// 装配面：注入名单 + 插槽注册（red-when-unwired）
// ---------------------------------------------------------------------------

describe('specClient 装配（conversation.input.left 注册）', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('注入名单 = slots + remote + remote.commands（官方 plan 客户端双注入形态）', () => {
    expect(specClient.inject).toEqual(['slots', 'remote', 'remote.commands'])
  })

  it('apply：向 conversation.input.left 注册带 id 的条目，组件 = 导出的 SpecChip 本体（bug 2fcb19b7 red-when-unwired）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { ctx, slotsInjectKeys, registrations } = ctxStub({})
    specClient.apply(ctx)
    expect(slotsInjectKeys).toEqual(['conversation.input.left'])
    expect(registrations.length).toBe(1)
    const registration = registrations.at(0)
    if (registration === undefined)
      throw new Error('expected exactly one slot registration')
    expect(registration.options['name']).toBe('conversation.input.left')
    // list 槽注册项必须带 id（SlotCore.register list 分支：缺 id 即抛）。
    if (registration.options.id === undefined)
      throw new Error('expected list-slot registration with id')
    expect(typeof registration.options.id).toBe('string')
    expect(registration.options.id.length).toBeGreaterThan(0)
    // 注册进插槽的就是导出的 SpecChip 本体（同一引用）。
    expect(registration.component).toBe(SpecChip)
    expect(warn).not.toHaveBeenCalled()
  })

  it("注册项 inject 闭包：onExit → remote.commands.execute(sessionId, '/forge-spec exit', [])", async () => {
    const { ctx, registrations, executeCalls } = ctxStub({})
    specClient.apply(ctx)
    const firstRegistration = registrations.at(0)
    if (firstRegistration === undefined)
      throw new Error('expected slot registration captured')
    if (firstRegistration.options.inject === undefined)
      throw new Error('expected list-slot registration with inject closure')
    const inject = firstRegistration.options.inject
    await inject('session-1').onExit()
    expect(executeCalls).toEqual([
      { sessionId: 'session-1', line: '/forge-spec exit', attachments: [] },
    ])
  })

  it('slots 面缺席宿主 → 装配不中断（fail-soft 降级留痕）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { ctx } = ctxStub({ withSlots: false })
    expect(() => specClient.apply(ctx)).not.toThrow()
    expect(warn).toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------
// 组件面：渲染结构（标签 + 删除图标）与状态语义
// ---------------------------------------------------------------------------

const viewOf = (
  active: boolean,
  slug: string | null = 'spec-a',
  stage: string | null = '草稿',
): ForgeSpecView => ({ active, slug, stage })

function renderToStatic(node: ReactNode): string {
  return renderToStaticMarkup(node)
}

async function renderChip(
  props: Partial<Parameters<typeof SpecChip>[0]> = {},
): Promise<HTMLElement> {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  await act(async () => {
    root.render(<SpecChip useProjection={() => viewOf(true)} {...props} />)
  })
  await act(async () => {
    await Promise.resolve()
  })
  return host
}

describe('SpecChip 渲染结构', () => {
  it('active：渲染为标签 Spec + 删除图标按钮（aria-label「退出 Spec 状态」）两部分', async () => {
    const host = await renderChip()
    expect(host.querySelector('.dswf-spchip')).not.toBeNull()
    const label = host.querySelector('.dswf-spchip-label')
    expect(label?.textContent).toBe('Spec')
    const exit = host.querySelector<HTMLButtonElement>(
      '[data-dswf-spchip-exit]',
    )
    if (exit === null) throw new Error('expected exit button rendered')
    expect(exit.getAttribute('aria-label')).toBe('退出 Spec 状态')
    // 删除图标 = 官方基础件 IconCloseOutlineRegular（官方图标件渲染为 svg glyph）。
    expect(exit.querySelector('svg')).not.toBeNull()
    // 图标画在胶囊内部、标签右侧（同一胶囊面内，DOM 序标签在前）。
    const pill = host.querySelector('.dswf-spchip')
    if (pill === null) throw new Error('expected chip pill rendered')
    if (label === null) throw new Error('expected chip label rendered')
    expect(pill.contains(exit)).toBe(true)
    expect(
      label.compareDocumentPosition(exit) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(pill.firstElementChild).toBe(label)
    expect(pill.lastElementChild).toBe(exit)
  })

  it('状态钮只随协作状态 active 渲染：待验收交接标记在场而 active=false → 不渲染', () => {
    // 交接标记不在视图内、组件不读——渲染规则仅看 active。
    expect(
      renderToStatic(<SpecChip useProjection={() => viewOf(false)} />),
    ).toBe('')
    expect(
      renderToStatic(
        <SpecChip
          useProjection={() => ({ ...viewOf(false), pendingAcceptance: true })}
        />,
      ),
    ).toBe('')
    const src = readFileSync(
      join(import.meta.dirname, '../../ui/spec-chip.tsx'),
      'utf8',
    )
    expect(src).not.toMatch(/pending|acceptance|handoff/i)
  })

  it('非 active（active=false / 投影缺席 undefined）→ 不渲染', async () => {
    expect(
      renderToStatic(<SpecChip useProjection={() => viewOf(false)} />),
    ).toBe('')
    expect(renderToStatic(<SpecChip useProjection={() => undefined} />)).toBe(
      '',
    )
    expect(renderToStatic(<SpecChip />)).toBe('')
  })

  it('点击标签 Spec 不触发任何指令执行（纯展示——onExit 零调用）', async () => {
    const onExit = vi.fn()
    const host = await renderChip({ onExit })
    await act(async () => {
      ;(host.querySelector('.dswf-spchip-label') as HTMLElement).click()
    })
    expect(onExit).not.toHaveBeenCalled()
  })

  it('点击删除图标 → onExit（注册面接 remote.commands.execute /forge-spec exit）', async () => {
    const onExit = vi.fn()
    const host = await renderChip({ onExit })
    const exit = host.querySelector<HTMLButtonElement>(
      '[data-dswf-spchip-exit]',
    )
    if (exit === null) throw new Error('expected exit button rendered')
    await act(async () => {
      exit.click()
    })
    expect(onExit).toHaveBeenCalledTimes(1)
  })

  it('删除图标照官方移除钮先例：指针按下与按键事件阻止冒泡（不外溢 composer 行）', async () => {
    const host = await renderChip()
    const exit = host.querySelector('[data-dswf-spchip-exit]')
    if (exit === null) throw new Error('expected exit button rendered')
    let bubbled = 0
    // React 根委托在容器（host）上——冒泡断言面取容器外的 composer 行替身（document.body）。
    document.body.addEventListener('pointerdown', () => {
      bubbled += 1
    })
    document.body.addEventListener('keydown', () => {
      bubbled += 1
    })
    await act(async () => {
      exit.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerType: 'mouse',
          button: 0,
        }),
      )
    })
    await act(async () => {
      exit.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }),
      )
    })
    expect(bubbled).toBe(0)
  })

  it('删除图标复用官方基础件：源码 import 官方 IconCloseOutlineRegular（零自绘/内联 SVG）', () => {
    const src = readFileSync(
      join(import.meta.dirname, '../../ui/spec-chip.tsx'),
      'utf8',
    )
    expect(src).toContain('IconCloseOutlineRegular')
    // 引号无关匹配（prettier 重排不敏感——只钉官方基础件 import 面，不钉引号排版）
    expect(src).toMatch(/from\s*['"]@deepseek-ai\/dsh-client-ui-primitives['"]/)
    expect(src).not.toMatch(/<svg/)
  })
})

// ---------------------------------------------------------------------------
// 悬停提示与失败反馈（forge-spec-command-ui 4）
// ---------------------------------------------------------------------------

describe('SpecChip 悬停提示（官方 Tooltip label——纯函数）', () => {
  it('specChipTooltipText：有锚携 slug 与阶段中文名，无锚「未锚定」（bug fe72ceb9——不宣称探索中）', () => {
    expect(specChipTooltipText({ slug: 'spec-a', stage: '草稿' })).toBe(
      'Spec · spec-a · 草稿',
    )
    expect(specChipTooltipText({ slug: null, stage: null })).toBe(
      'Spec · 未锚定',
    )
    // 有锚但 spec 表查不到阶段 → 阶段位省略（不留空分隔符）。
    expect(specChipTooltipText({ slug: 'spec-a', stage: null })).toBe(
      'Spec · spec-a',
    )
  })

  it('悬停提示 = 官方 Tooltip 包裹整钮（label 走纯函数，零原生 title）', async () => {
    const src = readFileSync(
      join(import.meta.dirname, '../../ui/spec-chip.tsx'),
      'utf8',
    )
    expect(src).toContain('<Tooltip')
    expect(src).toContain('specChipTooltipText(view)')
    expect(src).toContain('portal')
    const host = await renderChip()
    expect(host.querySelector('.dswf-spchip')).not.toBeNull()
    expect(host.textContent).not.toContain('Spec ·') // label 悬停携带，不作为正文渲染
  })

  it('失败反馈文案（纯函数）＝ 退出失败说明', () => {
    expect(specChipExitFailureText()).toBe('退出失败——请重试')
  })
})

describe('SpecChip 失败反馈（远端执行失败 → Tooltip label 临时切换失败说明）', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  const hostWithExit = async (
    onExit: () => Promise<CommandsExecuteResult | undefined>,
  ): Promise<HTMLElement> => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () => {
      root.render(
        <SpecChip useProjection={() => viewOf(true)} onExit={onExit} />,
      )
    })
    return host
  }

  const clickExit = async (host: HTMLElement): Promise<void> => {
    const exit = host.querySelector<HTMLButtonElement>(
      '[data-dswf-spchip-exit]',
    )
    if (exit === null) throw new Error('expected exit button rendered')
    await act(async () => {
      exit.click()
      await Promise.resolve() // flush 微任务（onExit settle → setFailed）
    })
  }

  it('远端执行 reject → 失败态在场（data-dswf-spchip-failed），节流窗后复位', async () => {
    const host = await hostWithExit(() => Promise.reject(new Error('boom')))
    await clickExit(host)
    expect(host.querySelector('[data-dswf-spchip-failed]')).not.toBeNull()
    await act(async () => {
      vi.advanceTimersByTime(SPEC_CHIP_FAILURE_FEEDBACK_MS)
    })
    expect(host.querySelector('[data-dswf-spchip-failed]')).toBeNull()
  })

  it('Result 信封 ok=false → 失败态在场；成功（ok=true）→ 零失败态', async () => {
    const failHost = await hostWithExit(() =>
      Promise.resolve({
        ok: false as const,
        error: new RemoteError('gateway/internal', 'x', {}),
      }),
    )
    await clickExit(failHost)
    expect(failHost.querySelector('[data-dswf-spchip-failed]')).not.toBeNull()

    const okHost = await hostWithExit(() =>
      Promise.resolve({ ok: true as const, value: undefined }),
    )
    await clickExit(okHost)
    expect(okHost.querySelector('[data-dswf-spchip-failed]')).toBeNull()
  })

  it('失败反馈形态 = 官方件 label 切换（零自绘样式——源码不含新增 css 类/自绘气泡）', () => {
    const src = readFileSync(
      join(import.meta.dirname, '../../ui/spec-chip.tsx'),
      'utf8',
    )
    expect(src).toContain(
      'failed ? specChipExitFailureText() : specChipTooltipText(view)',
    )
    expect(src).not.toMatch(/className="dswf-spchip-(?!label|exit)/) // 失败态零新样式类
  })
})
