import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_KEYED_SECTION_LOG_PREFIX,
  KEYED_SHADOW_PRIORITY,
  registerKeyedSection,
  safeRegisterSection,
  type KeyedSectionComponent,
  type KeyedSectionRegisterOptions,
  type SectionSlotsFace,
} from './keyed-section-component.js'

const PROJECT_LOG_PREFIX = '[dsh-forge/project]'
const TASK_LOOP_LOG_PREFIX = '[dsh-forge/task-loop]'

const component: KeyedSectionComponent = () => null

interface Harness {
  readonly face: SectionSlotsFace
  readonly registered: Array<{
    readonly options: KeyedSectionRegisterOptions
    readonly component: KeyedSectionComponent
  }>
  readonly registerDisposer: () => void
  readonly injectDisposer: () => void
}

function makeSlotsFace(
  behavior: {
    readonly deferInject?: boolean
    readonly injectReturnsUndefined?: boolean
    readonly registerThrows?: Error
  } = {},
): Harness {
  const registerDisposer = (): void => {}
  const injectDisposer = (): void => {}
  const registered: Harness['registered'] = []
  const face: SectionSlotsFace = {
    inject: (slot, callback) => {
      if (behavior.deferInject === true) return injectDisposer
      const installed = callback()
      if (behavior.injectReturnsUndefined === true) return undefined
      return installed ?? injectDisposer
    },
    register: (options, registeredComponent) => {
      if (behavior.registerThrows !== undefined) throw behavior.registerThrows
      registered.push({ options, component: registeredComponent })
      return registerDisposer
    },
  }
  return { face, registered, registerDisposer, injectDisposer }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('默认参数 = project/knowledge 副本行为', () => {
  it('无负优先级遮蔽：registration 缺 priority 时不注入 priority', () => {
    const { face, registered, registerDisposer } = makeSlotsFace()
    const result = registerKeyedSection(face, {
      slot: 'test.slot',
      key: 'k',
      component,
    })
    expect(result).toBe(registerDisposer)
    expect(registered).toHaveLength(1)
    expect(registered[0]?.options.priority).toBeUndefined()
    expect(registered[0]?.options).toEqual({ name: 'test.slot', key: 'k' })
  })

  it('注入返回值不被改写：透传声明缝回调结果', () => {
    const { face, registerDisposer } = makeSlotsFace()
    const result = registerKeyedSection(face, {
      slot: 'test.slot',
      component,
    })
    expect(result).toBe(registerDisposer)
  })

  it('声明缝回传 undefined 时透传 undefined（返回值不被判读改写）', () => {
    const { face } = makeSlotsFace({ injectReturnsUndefined: true })
    const result = registerKeyedSection(face, {
      slot: 'test.slot',
      component,
    })
    expect(result).toBeUndefined()
  })

  it('slots 劣形：warn 前缀取默认 project 前缀，返回 undefined', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const face: SectionSlotsFace = {}
    const result = registerKeyedSection(face, {
      slot: 'test.slot',
      component,
    })
    expect(result).toBeUndefined()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toBe(
      `${PROJECT_LOG_PREFIX} ctx.slots.inject absent; keyed section not mounted`,
    )
  })

  it('register 抛错降级：console.error 前缀取默认 project 前缀，返回 undefined', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const face: SectionSlotsFace = {
      register: () => {
        throw new Error('duplicate key')
      },
    }
    const result = safeRegisterSection(face, { name: 'test.slot' }, component)
    expect(result).toBeUndefined()
    expect(error).toHaveBeenCalledTimes(1)
    expect(error.mock.calls[0]?.[0]).toBe(
      `${PROJECT_LOG_PREFIX} keyed section registration failed——降级不注册`,
    )
  })

  it('登记字段逐项透传：key/id/order/label/locale/inject/children', () => {
    const { face, registered } = makeSlotsFace()
    const faceFactory = (): Record<string, never> => ({})
    registerKeyedSection(face, {
      slot: 'test.slot',
      key: 'k',
      id: 'row-1',
      order: 3,
      label: '节标签',
      locale: 'forge',
      inject: faceFactory,
      children: { child: { kind: 'keyed', scope: 'root' } },
      component,
    })
    expect(registered[0]?.options).toEqual({
      name: 'test.slot',
      key: 'k',
      id: 'row-1',
      order: 3,
      label: '节标签',
      locale: 'forge',
      inject: faceFactory,
      children: { child: { kind: 'keyed', scope: 'root' } },
    })
    expect(registered[0]?.component).toBe(component)
  })

  it('register 缺席：静默返回 undefined，不抛不告警', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const face: SectionSlotsFace = {}
    expect(
      safeRegisterSection(face, { name: 'test.slot' }, component),
    ).toBeUndefined()
    expect(warn).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  })

  it('默认日志前缀常量 = project 前缀', () => {
    expect(DEFAULT_KEYED_SECTION_LOG_PREFIX).toBe(PROJECT_LOG_PREFIX)
  })
})

describe('task-loop 参数 = task-loop 副本行为', () => {
  const faceOptions = {
    logPrefix: TASK_LOOP_LOG_PREFIX,
    injectReturnsSettled: true,
  } as const

  it('无负优先级遮蔽：faceOptions 无 shadowPriority 选项，registration 缺 priority 时 options.priority 为 undefined', () => {
    const { face, registered } = makeSlotsFace()
    registerKeyedSection(
      face,
      { slot: 'test.slot', key: 'k', component },
      faceOptions,
    )
    expect(registered[0]?.options.priority).toBeUndefined()
    expect(KEYED_SHADOW_PRIORITY).toBe(-10)
  })

  it('显式 priority 逐字转发（task-loop 注册项显式填 KEYED_SHADOW_PRIORITY）', () => {
    const { face, registered } = makeSlotsFace()
    registerKeyedSection(
      face,
      { slot: 'test.slot', priority: KEYED_SHADOW_PRIORITY, component },
      faceOptions,
    )
    expect(registered[0]?.options.priority).toBe(-10)
  })

  it('显式 priority 逐字转发：正数同样原样透传', () => {
    const { face, registered } = makeSlotsFace()
    registerKeyedSection(
      face,
      { slot: 'test.slot', priority: 0, component },
      faceOptions,
    )
    expect(registered[0]?.options.priority).toBe(0)
  })

  it('返回语义可判读：同步落座返回注册结果，撞车降级得 undefined', () => {
    const ok = makeSlotsFace()
    const okResult = registerKeyedSection(
      ok.face,
      { slot: 'test.slot', component },
      faceOptions,
    )
    expect(okResult).toBe(ok.registerDisposer)

    const crashed = makeSlotsFace({
      registerThrows: new Error('already registered'),
    })
    const crashedResult = registerKeyedSection(
      crashed.face,
      { slot: 'test.slot', component },
      faceOptions,
    )
    expect(crashedResult).toBeUndefined()
  })

  it('声明边迟到激活：cb 未触发时返回声明缝撤销器', () => {
    const { face, injectDisposer, registered } = makeSlotsFace({
      deferInject: true,
    })
    const result = registerKeyedSection(
      face,
      { slot: 'test.slot', component },
      faceOptions,
    )
    expect(result).toBe(injectDisposer)
    expect(registered).toHaveLength(0)
  })

  it('声明缝回传 undefined 但已落座：返回注册结果（可被 === undefined 判读）', () => {
    const { face, registerDisposer } = makeSlotsFace({
      injectReturnsUndefined: true,
    })
    const result = registerKeyedSection(
      face,
      { slot: 'test.slot', component },
      faceOptions,
    )
    expect(result).toBe(registerDisposer)
  })

  it('劣形 slots：warn 前缀取 task-loop 参数', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const result = registerKeyedSection(
      {},
      { slot: 'test.slot', component },
      faceOptions,
    )
    expect(result).toBeUndefined()
    expect(warn.mock.calls[0]?.[0]).toBe(
      `${TASK_LOOP_LOG_PREFIX} ctx.slots.inject absent; keyed section not mounted`,
    )
  })

  it('register 抛错降级：console.error 前缀取 task-loop 参数', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const face: SectionSlotsFace = {
      register: () => {
        throw new Error('duplicate key')
      },
    }
    const result = safeRegisterSection(
      face,
      { name: 'test.slot' },
      component,
      TASK_LOOP_LOG_PREFIX,
    )
    expect(result).toBeUndefined()
    expect(error.mock.calls[0]?.[0]).toBe(
      `${TASK_LOOP_LOG_PREFIX} keyed section registration failed——降级不注册`,
    )
  })
})
