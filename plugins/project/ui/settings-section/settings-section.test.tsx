// settings-section 单测 ——双缝配置节（plugins.bundle.config / detail.subject 本包名）+
// crossBranchRiskDismissed revisioned 写入；fake configForms 两态（在场/缺席 fail-soft）+ 劣形退默认。
import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Context } from '@deepseek-ai/cordis'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type {
  KeyedSectionComponent,
  KeyedSectionRegisterOptions,
} from '@dsh-forge/lib-ui/keyed-section-component'
import {
  installWorktreePrefsFace,
  localFormMirror,
  worktreePrefsFaceOf,
  BUNDLE_CONFIG_KEY,
  BUNDLE_CONFIG_SLOT,
  DETAIL_SECTION_ID,
  DETAIL_SECTION_SLOT,
  PROJECT_PKG,
  ProjectBundleConfigSection,
  ProjectDetailSection,
  WorktreePrefsSection,
  registerSettingsSection,
} from './index.js'
import {
  dismissedOf,
  dismissedWriteOf,
  worktreePatchOf,
} from './worktree-prefs.js'
import type { PrefsSectionValue, WorktreePrefsForm } from './worktree-prefs.js'

type MirrorSnapshot = ConfigFormSnapshot<PrefsSectionValue>

interface ConfigFormMirror extends WorktreePrefsForm {
  __bump(next: MirrorSnapshot['value']): void
}

interface RegisteredEntry {
  options: KeyedSectionRegisterOptions<{ form?: WorktreePrefsForm }>
  component: KeyedSectionComponent
}

function slotsFake() {
  const registered: RegisteredEntry[] = []
  const injects: string[] = []
  return {
    registered,
    injects,
    slots: {
      inject: (key: string, callback: () => (() => void) | undefined) => {
        injects.push(key)
        return callback()
      },
      register: (
        options: KeyedSectionRegisterOptions,
        component: KeyedSectionComponent,
      ) => {
        registered.push({ options, component })
        return () => undefined
      },
    },
  }
}

function formMirrorOf(
  value: MirrorSnapshot['value'],
  overrides: Partial<ConfigFormMirror> = {},
): ConfigFormMirror {
  let snapshot: MirrorSnapshot = {
    status: 'ready' as 'loading' | 'ready' | 'unavailable',
    value,
    base: undefined,
    user: undefined,
    revision: 1 as number | undefined,
    writable: true,
  }
  const mirror: ConfigFormMirror = {
    getSnapshot: () => snapshot,
    subscribe: () => () => undefined,
    set: () => Promise.resolve(true),
    unset: () => Promise.resolve(true),
    __bump: (next: MirrorSnapshot['value']) => {
      snapshot = {
        ...snapshot,
        value: next,
        revision: (snapshot.revision ?? 0) + 1,
      }
    },
    ...overrides,
  }
  return mirror
}

function configFormsFake(
  form: ConfigFormMirror | undefined,
  whileServed?: (
    namespaces: readonly string[],
    register: (served: ReadonlySet<string>) => () => void,
  ) => () => void,
) {
  return {
    ...(whileServed === undefined ? {} : { whileServed }),
    get: (ns: string) =>
      ns === SETTINGS_NS ? form : ns === 'dsh-forge-project' ? form : undefined,
  }
}

const SETTINGS_NS = 'project'

/** whileServed fake（register 同步回调 served 集——在场门三态矩阵驱动面）。 */
function whileServedOf(served: ReadonlySet<string>) {
  return vi.fn(
    (
      _ns: readonly string[],
      register: (s: ReadonlySet<string>) => () => void,
    ) => register(served),
  )
}

/** 真 cordis Context 覆盖层：own get 面按服务键递达替身 + 同步 effect 面 */
const ctxFake = (services: Record<string, object>) =>
  new Context().extend({
    get: (name: string) => services[name],
    effect: (
      factory: () => (() => void) | void,
      _name?: string,
    ): (() => void) => {
      factory()
      return () => undefined
    },
  })

// ── 注册装配（双缝） ──────────────────────────────────────────────

// localStorage 桩（node 降级面 ready/writable 前提——happy-dom 下 getter-only，桩走 defineProperty 覆盖并还原）
function withLocalStorage(run: () => void): void {
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const backing = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => void backing.set(k, v),
      removeItem: (k: string) => void backing.delete(k),
    },
    configurable: true,
  })
  try {
    run()
  } finally {
    if (prior === undefined) Reflect.deleteProperty(globalThis, 'localStorage')
    else Object.defineProperty(globalThis, 'localStorage', prior)
  }
}

describe('registerSettingsSection（plugins.bundle.config / detail.section 双缝）', () => {
  it('configForms 在场：双缝齐挂——bundle.config keyed 键 = 本包名 + detail.section list id', () => {
    const fake = slotsFake()
    const form = formMirrorOf(undefined)
    const disposer = registerSettingsSection(
      ctxFake({ configForms: configFormsFake(form) }),
      fake.slots,
    )
    expect(fake.injects).toEqual([BUNDLE_CONFIG_SLOT, DETAIL_SECTION_SLOT])
    expect(fake.registered).toHaveLength(2)
    const keyed = fake.registered[0]!
    expect(keyed.options.name).toBe(BUNDLE_CONFIG_SLOT)
    expect(keyed.options.key).toBe(PROJECT_PKG)
    expect(BUNDLE_CONFIG_KEY).toBe('@dsh-forge/project')
    expect(keyed.component).toBe(ProjectBundleConfigSection)
    expect(keyed.options.inject?.().form).toBe(form)
    const listed = fake.registered[1]!
    expect(listed.options.name).toBe(DETAIL_SECTION_SLOT)
    expect(listed.options.id).toBe(DETAIL_SECTION_ID)
    expect(listed.options.key).toBeUndefined()
    expect(listed.component).toBe(ProjectDetailSection)
    expect(typeof disposer).toBe('function')
  })

  it('whileServed 在场：候选集覆盖短名与 Host 行 id，namespace 从 served 集解析（读写同源）', () => {
    const fake = slotsFake()
    const form = formMirrorOf(undefined)
    const getByNamespace = vi.fn((ns: string) =>
      ns === 'dsh-forge-project' ? form : undefined,
    )
    const whileServed = vi.fn(
      (
        _ns: readonly string[],
        register: (served: ReadonlySet<string>) => () => void,
      ) => {
        register(new Set(['dsh-forge-project']))
      },
    )
    registerSettingsSection(
      ctxFake({ configForms: { whileServed, get: getByNamespace } }),
      fake.slots,
    )
    expect(whileServed).toHaveBeenCalledWith(
      expect.arrayContaining(['project', 'dsh-forge-project']),
      expect.any(Function),
    )
    expect(fake.registered).toHaveLength(2)
    expect(fake.registered[0]!.options.inject?.().form).toBe(form)
    expect(getByNamespace).toHaveBeenCalledWith('dsh-forge-project')
  })

  it('三态·在场 unserved：configForms 在场但 namespace 未被服务 = localFormMirror 降级挂载（warn 留痕，锚断言不零挂载）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const fake = slotsFake()
    const disposer = registerSettingsSection(
      ctxFake({
        configForms: configFormsFake(
          undefined,
          whileServedOf(new Set<string>()),
        ),
      }),
      fake.slots,
    )
    // 挂起态先降级（零挂载即缺陷 同因面）
    expect(fake.injects).toEqual([BUNDLE_CONFIG_SLOT, DETAIL_SECTION_SLOT])
    expect(fake.registered).toHaveLength(2)
    expect(fake.registered[0]!.options.inject?.().form).toBeInstanceOf(Object)
    expect(typeof disposer).toBe('function')
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]![0]).toContain('namespace')
    warn.mockRestore()
  })

  it('三态·unserved 挂起：whileServed 回调不即时触发 = 现查降级挂载（官方宿主实测形态，不空等）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const fake = slotsFake()
    // whileServed 在场但 register 回调永不触发（unserved 挂起——官方宿主 19777 实测）
    const whileServed = vi.fn(() => () => undefined)
    const disposer = registerSettingsSection(
      ctxFake({
        configForms: configFormsFake(undefined, whileServed),
      }),
      fake.slots,
    )
    expect(fake.registered).toHaveLength(2)
    expect(fake.registered[0]!.options.inject?.().form).toBeInstanceOf(Object)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(typeof disposer).toBe('function')
    warn.mockRestore()
  })

  it('三态·unserved 挂起→后到 serve：回调后到时撤降级换正门（零双挂）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const fake = slotsFake()
    const form = formMirrorOf(undefined)
    let fire: ((served: ReadonlySet<string>) => () => void) | undefined
    let served: ConfigFormMirror | undefined // 挂起态 get 未服务；serve 后到时置位
    const getByNamespace = vi.fn((ns: string) =>
      ns === 'project' ? served : undefined,
    )
    const whileServed = vi.fn(
      (
        _ns: readonly string[],
        register: (s: ReadonlySet<string>) => () => void,
      ) => {
        fire = register
        return () => undefined
      },
    )
    registerSettingsSection(
      ctxFake({ configForms: { whileServed, get: getByNamespace } }),
      fake.slots,
    )
    expect(fake.registered).toHaveLength(2)
    expect(fake.registered[0]!.options.inject?.().form).not.toBe(form)
    // serve 后到：换正门且双缝仍各一挂（零双挂）
    served = form
    fire!(new Set(['project']))
    expect(fake.injects).toEqual([
      BUNDLE_CONFIG_SLOT,
      DETAIL_SECTION_SLOT,
      BUNDLE_CONFIG_SLOT,
      DETAIL_SECTION_SLOT,
    ])
    expect(fake.registered[2]!.options.inject?.().form).toBe(form)
    warn.mockRestore()
  })

  it('三态·挂起但 get 现查命中：whileServed 回调不触发 + get 服务在场 = 官方正门直挂（不空等）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const fake = slotsFake()
    const form = formMirrorOf(undefined)
    const whileServed = vi.fn(() => () => undefined) // 回调永不触发（官方宿主实测形态）
    registerSettingsSection(
      ctxFake({
        configForms: {
          whileServed,
          get: (ns: string) => (ns === 'dsh-forge-project' ? form : undefined),
        },
      }),
      fake.slots,
    )
    expect(fake.injects).toEqual([BUNDLE_CONFIG_SLOT, DETAIL_SECTION_SLOT])
    expect(fake.registered).toHaveLength(2)
    expect(fake.registered[0]!.options.inject?.().form).toBe(form)
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('三态·serve 命中：namespace 被 serve = 官方正门 revisioned 读写挂载（不走降级）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const fake = slotsFake()
    const form = formMirrorOf(undefined)
    registerSettingsSection(
      ctxFake({
        configForms: configFormsFake(form, whileServedOf(new Set(['project']))),
      }),
      fake.slots,
    )
    expect(fake.registered).toHaveLength(2)
    expect(fake.registered[0]!.options.inject?.().form).toBe(form)
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('四态·unserved stub：get 可调返回 unavailable stub = localFormMirror 降级挂载（warn 留痕——fix-11 缺陷 B）', () => {
    withLocalStorage(() => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      const fake = slotsFake()
      const stub: ConfigFormMirror = {
        getSnapshot: () => ({
          status: 'unavailable',
          value: undefined,
          base: undefined,
          user: undefined,
          revision: undefined,
          writable: false,
        }),
        subscribe: () => () => undefined,
        set: () => Promise.resolve(false),
        unset: () => Promise.resolve(false),
        __bump: () => undefined,
      }
      const disposer = registerSettingsSection(
        ctxFake({
          configForms: configFormsFake(
            stub,
            whileServedOf(new Set(['project'])),
          ),
        }),
        fake.slots,
      )
      expect(fake.injects).toEqual([BUNDLE_CONFIG_SLOT, DETAIL_SECTION_SLOT])
      expect(fake.registered).toHaveLength(2)
      const form = fake.registered[0]!.options.inject?.().form
      expect(form).toBeInstanceOf(Object)
      expect(form!.getSnapshot().status).toBe('ready')
      expect(form!.getSnapshot().writable).toBe(true)
      expect(typeof disposer).toBe('function')
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0]![0]).toContain('namespace')
      warn.mockRestore()
    })
  })

  it('四态·stub 变体：get 返回 loading stub / get 抛错 / 劣形快照 = 同走 localFormMirror 降级', () => {
    withLocalStorage(() => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      const loadingStub: ConfigFormMirror = {
        getSnapshot: () => ({
          status: 'loading',
          value: undefined,
          base: undefined,
          user: undefined,
          revision: undefined,
          writable: false,
        }),
        subscribe: () => () => undefined,
        set: () => Promise.resolve(false),
        unset: () => Promise.resolve(false),
        __bump: () => undefined,
      }
      const throwingGet = {
        get: () => {
          throw new Error('unserved stub')
        },
      }
      const malformedSnapshot = formMirrorOf(undefined, {
        // @ts-expect-error 劣形快照注入（断言：官方 ConfigFormSnapshot 拒收劣形——防御面靶数据）
        getSnapshot: () => ({ nope: true }),
      })
      for (const face of [
        configFormsFake(loadingStub, whileServedOf(new Set(['project']))),
        throwingGet,
        configFormsFake(malformedSnapshot),
      ]) {
        const fake = slotsFake()
        registerSettingsSection(ctxFake({ configForms: face }), fake.slots)
        expect(fake.registered).toHaveLength(2)
        const form = fake.registered[0]!.options.inject?.().form
        expect(form).toBeInstanceOf(Object)
        expect(form!.getSnapshot().status).toBe('ready')
      }
      expect(warn).toHaveBeenCalledTimes(3)
      warn.mockRestore()
    })
  })

  it('三态·绝对缺席：configForms 缺席 = localFormMirror 降级挂载（既有 fix-1 缝维持）', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const fake = slotsFake()
    const disposer = registerSettingsSection(ctxFake({}), fake.slots)
    expect(fake.injects).toEqual([BUNDLE_CONFIG_SLOT, DETAIL_SECTION_SLOT])
    expect(fake.registered).toHaveLength(2)
    expect(typeof disposer).toBe('function')
    const form = fake.registered[0]!.options.inject?.().form
    expect(form).toBeInstanceOf(Object)
    // 写径读回：插件域持久化承载面（注入记忆存储——降级面与 serve 在场形态行为对齐）
    const backing = new Map<string, string>()
    const local = localFormMirror({
      getItem: (k) => backing.get(k) ?? null,
      setItem: (k, v) => backing.set(k, v),
      removeItem: (k) => backing.delete(k),
    })
    expect(local.getSnapshot().status).toBe('ready')
    expect(local.getSnapshot().writable).toBe(true)
    const write = dismissedWriteOf(local, { attempts: 1, delayMs: 0 })!
    await expect(write(true)).resolves.toBe(true)
    expect(dismissedOf(local.getSnapshot().value)).toBe(true)
    const reread = localFormMirror({
      getItem: (k) => backing.get(k) ?? null,
      setItem: (k, v) => backing.set(k, v),
      removeItem: (k) => backing.delete(k),
    })
    expect(dismissedOf(reread.getSnapshot().value)).toBe(true)
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('劣形 configForms（get 非函数）= 视同缺席走插件自有承载面降级挂载', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const fake = slotsFake()
    const disposer = registerSettingsSection(
      ctxFake({ configForms: { nope: 1 } }),
      fake.slots,
    )
    expect(fake.registered).toHaveLength(2)
    expect(typeof disposer).toBe('function')
    warn.mockRestore()
  })

  it('worktreePrefsFaceOf：configForms 缺席 = 插件自有承载面兜底（取法门读路径两态对齐）', () => {
    installWorktreePrefsFace(() => undefined)
    const backing = new Map<string, string>()
    const stub = {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => backing.set(k, v),
      removeItem: (k: string) => backing.delete(k),
    }
    const prior = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', {
      value: stub,
      configurable: true,
    })
    try {
      const face = worktreePrefsFaceOf()
      expect(face).toBeInstanceOf(Object)
      expect(face!.getSnapshot().status).toBe('ready')
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        value: prior,
        configurable: true,
      })
    }
  })

  it(
    'dsh.client.inject 零消费零 inject 边：client 插件面不声明 configForms（settings-unification 圆桌处方）',
    { timeout: 30_000 },
    async () => {
      const { projectClient } = await import('../index.js')
      expect(projectClient.inject).not.toContain('configForms')
    },
  )
})

// ── localFormMirror 单源身份（React  复现路径锁定） ──

describe('localFormMirror 单源身份（bug 2b2c0e1a）', () => {
  it('无参取法 = 模块级单实例（inject 间复用同一 store，subscribe 不随取法换实例）', () => {
    expect(localFormMirror()).toBe(localFormMirror())
  })

  it('快照身份稳定：同实例多次 getSnapshot 同一引用；写径换代重建引用并 notify（#185 不复发）', async () => {
    const backing = new Map<string, string>()
    const form = localFormMirror({
      getItem: (k) => backing.get(k) ?? null,
      setItem: (k, v) => backing.set(k, v),
      removeItem: (k) => backing.delete(k),
    })
    const s1 = form.getSnapshot()
    expect(s1.status).toBe('ready')
    expect(form.getSnapshot()).toBe(s1) // 逐渲染取法同一引用——useSyncExternalStore 不判换代
    expect(form.getSnapshot()).toBe(s1)
    const notified = vi.fn()
    form.subscribe(notified)
    await expect(
      dismissedWriteOf(form, { attempts: 1, delayMs: 0 })!(true),
    ).resolves.toBe(true)
    expect(form.getSnapshot()).not.toBe(s1) // 写径换代 = 新引用（消费者重渲染呈新值）
    expect(dismissedOf(form.getSnapshot().value)).toBe(true)
    expect(notified).toHaveBeenCalled()
  })
})

// ── 双缝消费组件（subject/view 门控） ────────────────────────────

describe('ProjectDetailSection / ProjectBundleConfigSection（缝消费组件）', () => {
  it('detail.section：本包 bundle 详情页 subject 渲染配置节', () => {
    const form = formMirrorOf({ worktree: { crossBranchRiskDismissed: true } })
    const html = renderToStaticMarkup(
      <ProjectDetailSection
        subject={{ kind: 'bundle', pkg: { name: PROJECT_PKG } }}
        form={form}
      />,
    )
    expect(html).toContain('data-dswf-settings="project-worktree"')
    expect(html).toContain('checked')
  })

  it('detail.section：他包 subject / item subject / 缺席 = render null（双缝同页不重复）', () => {
    const form = formMirrorOf(undefined)
    expect(
      renderToStaticMarkup(
        <ProjectDetailSection
          subject={{ kind: 'bundle', pkg: { name: '@dsh-forge/other' } }}
          form={form}
        />,
      ),
    ).toBe('')
    expect(
      renderToStaticMarkup(
        <ProjectDetailSection
          subject={{ kind: 'item', pkg: { name: PROJECT_PKG } }}
          form={form}
        />,
      ),
    ).toBe('')
    expect(renderToStaticMarkup(<ProjectDetailSection form={form} />)).toBe('')
  })

  it('bundle.config keyed 缝：owner props（view）透传直渲染本包配置节', () => {
    const form = formMirrorOf(undefined)
    const html = renderToStaticMarkup(
      <ProjectBundleConfigSection view="page" form={form} />,
    )
    expect(html).toContain('data-dswf-settings="project-worktree"')
  })
})

// ── 配置节组件（fake configForms 两态 + 劣形退默认） ──────────────

describe('WorktreePrefsSection（在场读写热生效 / 缺席不渲染 / 劣形退默认）', () => {
  it('form 缺席 = render null（不悬空）', () => {
    expect(renderToStaticMarkup(<WorktreePrefsSection />)).toBe('')
  })

  it('快照 ready：位 true = 勾选呈现；劣形退默认（值/worktree 组/位非布尔 = false 不勾选）', () => {
    const on = renderToStaticMarkup(
      <WorktreePrefsSection
        form={formMirrorOf({ worktree: { crossBranchRiskDismissed: true } })}
      />,
    )
    expect(on).toContain('checked')
    const badValues: MirrorSnapshot['value'][] = [
      undefined,
      { worktree: 'nope' },
      { worktree: { crossBranchRiskDismissed: 'yes' } },
    ]
    for (const bad of badValues) {
      const html = renderToStaticMarkup(
        <WorktreePrefsSection form={formMirrorOf(bad)} />,
      )
      expect(html).not.toContain('checked')
    }
    const malformed = renderToStaticMarkup(
      // @ts-expect-error 劣形整值注入（断言：官方 ConfigFormSnapshot 拒收——防御面靶数据）
      <WorktreePrefsSection form={formMirrorOf('nope')} />,
    )
    expect(malformed).not.toContain('checked')
  })

  it('快照 loading/unavailable = 降级一行提示（data-cfg-state 锚），零控件悬空', () => {
    const loading = renderToStaticMarkup(
      <WorktreePrefsSection
        form={formMirrorOf(undefined, {
          getSnapshot: () => ({
            status: 'loading',
            value: undefined,
            base: undefined,
            user: undefined,
            revision: undefined,
            writable: false,
          }),
        })}
      />,
    )
    expect(loading).toContain('data-cfg-state="loading"')
    const unavailable = renderToStaticMarkup(
      <WorktreePrefsSection
        form={formMirrorOf(undefined, {
          getSnapshot: () => ({
            status: 'unavailable',
            value: undefined,
            base: undefined,
            user: undefined,
            revision: undefined,
            writable: false,
          }),
        })}
      />,
    )
    expect(unavailable).toContain('data-cfg-state="unavailable"')
  })

  it('快照换代热生效：revision 递增后同 form 重渲染呈新值（无重启生效）', () => {
    const form = formMirrorOf(undefined)
    expect(
      renderToStaticMarkup(<WorktreePrefsSection form={form} />),
    ).not.toContain('checked')
    form.__bump({
      worktree: { crossBranchRiskDismissed: true },
    })
    expect(
      renderToStaticMarkup(<WorktreePrefsSection form={form} />),
    ).toContain('checked')
  })
})

// ── 纯逻辑（读取劣形退默认 + revisioned 写径） ────────────────────

describe('dismissedOf / worktreePatchOf（纯逻辑）', () => {
  it('劣形退默认 false', () => {
    expect(dismissedOf(undefined)).toBe(false)
    // @ts-expect-error 劣形靶数据（断言：官方 face 拒收 null——防御面照常退默认）
    expect(dismissedOf(null)).toBe(false)
    // @ts-expect-error 劣形靶数据（断言：官方 face 拒收标量——防御面照常退默认）
    expect(dismissedOf('x')).toBe(false)
    expect(dismissedOf({})).toBe(false)
    expect(dismissedOf({ worktree: {} })).toBe(false)
    expect(dismissedOf({ worktree: { crossBranchRiskDismissed: 1 } })).toBe(
      false,
    )
  })

  it('位 true 读通；worktreePatchOf true 落位 / false 键归缺（回退默认不抑制），prior 其余键保留', () => {
    expect(dismissedOf({ worktree: { crossBranchRiskDismissed: true } })).toBe(
      true,
    )
    expect(worktreePatchOf(undefined, true)).toEqual({
      crossBranchRiskDismissed: true,
    })
    expect(
      worktreePatchOf({ crossBranchRiskDismissed: true, other: 1 }, false),
    ).toEqual({ other: 1 })
    expect(worktreePatchOf({ crossBranchRiskDismissed: false }, true)).toEqual({
      crossBranchRiskDismissed: true,
    })
  })
})

describe('dismissedWriteOf（configForms revisioned 写径）', () => {
  it('写被接受 = 落位整 worktree 字段（fresh 快照合并）', async () => {
    const form = formMirrorOf({
      worktree: { crossBranchRiskDismissed: false, other: 1 },
    })
    const set = vi.fn(() => Promise.resolve(true))
    form.set = set
    const write = dismissedWriteOf(form, { attempts: 1, delayMs: 0 })!
    await write(true)
    expect(set).toHaveBeenCalledWith('worktree', {
      crossBranchRiskDismissed: true,
      other: 1,
    })
  })

  it('写被拒 = fresh revision 快照重合成重试；全耗尽 = false（不静默丢写）', async () => {
    const form = formMirrorOf({ worktree: {} })
    let calls = 0
    const set = vi.fn(() => {
      calls += 1
      return Promise.resolve(calls >= 3)
    })
    form.set = set
    const write = dismissedWriteOf(form, { attempts: 5, delayMs: 0 })!
    const accepted = await write(true)
    expect(accepted).toBe(true)
    expect(set).toHaveBeenCalledTimes(3)
    const allRejectedForm = formMirrorOf({ worktree: {} })
    const rejected = vi.fn(() => Promise.resolve(false))
    allRejectedForm.set = rejected
    const writeAll = dismissedWriteOf(allRejectedForm, {
      attempts: 2,
      delayMs: 0,
    })!
    await expect(writeAll(true)).resolves.toBe(false)
    expect(rejected).toHaveBeenCalledTimes(2)
  })

  it('快照不可写（status 非 ready / writable false）= false 不写', async () => {
    const form = formMirrorOf(undefined, {
      getSnapshot: () => ({
        status: 'unavailable',
        value: undefined,
        base: undefined,
        user: undefined,
        revision: undefined,
        writable: false,
      }),
    })
    const write = dismissedWriteOf(form, { attempts: 1, delayMs: 0 })!
    await expect(write(true)).resolves.toBe(false)
  })
})
