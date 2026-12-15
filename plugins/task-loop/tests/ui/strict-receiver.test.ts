import { describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type {
  KeyedSectionComponent,
  KeyedSectionRegisterOptions,
} from '@dsh-forge/lib-ui/keyed-section-component'
import { registerDockTabsFace } from '../../ui/dock-tabs-face.js'
import { taskLoopClient } from '../../ui/index.js'
import { FORGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY } from '../../ui/rpc.js'
import type { LocaleServiceFace } from '../../ui/official-seams.js'

class StrictSlots {
  readonly injectedKeys: string[] = []
  readonly registeredNames: string[] = []
  inject(
    key: string,
    callback: () => (() => void) | undefined,
  ): (() => void) | undefined {
    if (!(this instanceof StrictSlots))
      throw new TypeError('slots.inject: receiver lost')
    this.injectedKeys.push(key)
    return callback()
  }
  register(
    options: KeyedSectionRegisterOptions,
    component: KeyedSectionComponent,
  ): () => void {
    if (!(this instanceof StrictSlots))
      throw new TypeError('slots.register: receiver lost')
    this.registeredNames.push(`${options.name}#${component.name}`)
    return () => {}
  }
}

class StrictSidebarTabs {
  readonly registeredIds: string[] = []
  register(definition: { readonly id: string }): () => void {
    if (!(this instanceof StrictSidebarTabs))
      throw new TypeError('sidebarRightTabs.register: receiver lost')
    this.registeredIds.push(definition.id)
    return () => {}
  }
}

class StrictLocale implements LocaleServiceFace {
  readonly registered: { ns: string; locale: string }[] = []
  readonly boundNamespaces: string[] = []
  register(ns: string, locale: string): () => void {
    if (!(this instanceof StrictLocale))
      throw new TypeError('locale.register: receiver lost')
    this.registered.push({ ns, locale })
    return () => {}
  }
  bind(ns: string): (key: string) => string {
    if (!(this instanceof StrictLocale))
      throw new TypeError('locale.bind: receiver lost')
    this.boundNamespaces.push(ns)
    return (key: string) => key
  }
}

class StrictCtx {
  readonly effectLabels: string[] = []
  readonly emitted: { event: string; payload: { level: string } }[] = []
  readonly slots = new StrictSlots()
  readonly sidebarTabs = new StrictSidebarTabs()
  readonly locale = new StrictLocale()
  get(
    name: string,
  ): StrictSlots | StrictSidebarTabs | StrictLocale | undefined {
    if (!(this instanceof StrictCtx))
      throw new TypeError('ctx.get: receiver lost')
    if (name === 'slots') return this.slots
    if (name === 'sidebarRightTabs') return this.sidebarTabs
    if (name === 'locale') return this.locale
    return undefined
  }
  effect(factory: () => (() => void) | undefined, label?: string): void {
    if (!(this instanceof StrictCtx))
      throw new TypeError('ctx.effect: receiver lost')
    this.effectLabels.push(label ?? '')
    factory()
  }
  emit(event: string, payload: { level: string }): void {
    if (!(this instanceof StrictCtx))
      throw new TypeError('ctx.emit: receiver lost')
    this.emitted.push({ event, payload })
  }
}

function strictCtxProxy(state: StrictCtx): Context {
  const handler: ProxyHandler<Context> = {
    get(_target, key) {
      if (key === 'get') return state.get.bind(state)
      if (key === 'effect') return state.effect.bind(state)
      if (key === 'emit') return state.emit.bind(state)
      return undefined
    },
  }
  return new Proxy({} as Context, handler)
}

function resetAnchors(): void {
  Reflect.deleteProperty(globalThis, FORGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY)
}

describe('ui 注册面严格接收者（真类替身——成员访问保 receiver）', () => {
  it('taskLoopClient.apply：slots.inject / slots.register / locale.register / ctx.effect 全部以实例为接收者到达', () => {
    resetAnchors()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const state = new StrictCtx()
    taskLoopClient.apply(strictCtxProxy(state))
    expect(state.slots.injectedKeys).toContain('conversation.input.left')
    expect(state.slots.registeredNames).toContain(
      'conversation.input.left#ScheduleChip',
    )
    expect(state.locale.boundNamespaces).toContain('dsh-forge.task-loop')
    expect(
      state.locale.registered.filter((r) => r.ns === 'dsh-forge.task-loop'),
    ).toHaveLength(2)
    expect(
      warn.mock.calls.some(([line]) =>
        String(line).includes('slots.register absent'),
      ),
    ).toBe(false)
    warn.mockRestore()
  })

  it('registerDockTabsFace：tabs.register / ctx.effect / slots.inject 以实例为接收者到达（单装形态）', () => {
    resetAnchors()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const state = new StrictCtx()
    const diag = registerDockTabsFace(
      strictCtxProxy(state),
      state.slots,
      state.locale,
    )
    expect(diag.mode).toBe('standalone')
    expect(state.sidebarTabs.registeredIds).toContain('dswf-overview')
    expect(state.slots.injectedKeys).toContain('sidebar.right.pane.tab')
    expect(
      state.effectLabels.some((label) => label.includes('双形态注册切换')),
    ).toBe(true)
    warn.mockRestore()
  })
})

describe('严格接收者替身脱 this 哨兵（裸引用提取调用 = TypeError）', () => {
  it('slots.inject / slots.register 裸调用抛 TypeError', () => {
    const slots = new StrictSlots()
    const inject = slots.inject
    expect(() => inject('k', () => undefined)).toThrow(TypeError)
    const register = slots.register
    expect(() =>
      register({ name: 'k' }, function Component() {
        return null
      }),
    ).toThrow(TypeError)
  })

  it('tabs.register / locale.register / locale.bind 裸调用抛 TypeError', () => {
    const tabs = new StrictSidebarTabs()
    const registerTabs = tabs.register
    expect(() => registerTabs({ id: 'dswf-overview' })).toThrow(TypeError)
    const locale = new StrictLocale()
    const registerLocale = locale.register
    expect(() => registerLocale('ns', 'zh')).toThrow(TypeError)
    const bind = locale.bind
    expect(() => bind('ns')).toThrow(TypeError)
  })

  it('ctx.get / ctx.effect / ctx.emit 裸调用抛 TypeError', () => {
    const ctx = new StrictCtx()
    const get = ctx.get
    expect(() => get('slots')).toThrow(TypeError)
    const effect = ctx.effect
    expect(() => effect(() => undefined, 'label')).toThrow(TypeError)
    const emit = ctx.emit
    expect(() => emit('diag/log', { level: 'info' })).toThrow(TypeError)
  })
})
