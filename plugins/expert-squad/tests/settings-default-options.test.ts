// settings/default-options —— 配置 tab「默认 Agent 选项」纯逻辑单测（TDD RED 面板）：
// 草稿提取（Config 快照 section → 表单草稿）、提交补丁计算（草稿 → set/unset 语义）、
// reasoning 四选枚举、注册装配（slots/configForms 缝）与 SSR 渲染断言。
// createElement 直构（vitest expert-squad 项目仅匹配 *.test.ts——无 JSX 管道，panel-detail 同径）。

import { describe, expect, it, vi } from 'vitest'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  DefaultAgentOptionsSection,
  DefaultAgentOptionsTab,
  DETAIL_SECTION_ID,
  DETAIL_SECTION_SLOT,
  SETTINGS_NAMESPACE,
  registerDefaultAgentOptionsSection,
  expertsConfigWriteOf,
  type ConfigFormMirror,
} from '../ui/settings/index.js'
import { type ModelCatalogLoader } from '../ui/panel/model-catalog.js'
import {
  EMPTY_DRAFT,
  REASONING_OPTIONS,
  defaultOptionsDraftOf,
  defaultOptionsPatchOf,
  draftFoldOnRevision,
} from '../ui/shared/default-options-logic.js'
import {
  type ConfigFormsFace,
  type ConfigFormValue,
  type ExpertsConfigEntry,
  type SlotEntryOptions,
  type SlotsFace,
} from '../ui/shared/client-seams.js'

// ── 纯逻辑 ──────────────────────────────────────────────

describe('REASONING_OPTIONS（四选）', () => {
  it('恰好四项：默认(空=不下发)/低/中/高', () => {
    expect(REASONING_OPTIONS.map((o) => o.value)).toEqual([
      '',
      'low',
      'medium',
      'high',
    ])
    expect(REASONING_OPTIONS.map((o) => o.label)).toEqual([
      '默认',
      '低',
      '中',
      '高',
    ])
  })
})

describe('defaultOptionsDraftOf（Config 快照 → 表单草稿）', () => {
  it('section 缺席/非对象 = 全空草稿', () => {
    expect(defaultOptionsDraftOf(undefined)).toEqual({
      provider: '',
      model: '',
      reasoning: '',
    })
    expect(defaultOptionsDraftOf('nope')).toEqual({
      provider: '',
      model: '',
      reasoning: '',
    })
  })

  it('逐字段提取；非法 reasoning 归位空（= 默认不下发）', () => {
    expect(
      defaultOptionsDraftOf({
        defaultAgentOptions: {
          provider: 'deepseek-official',
          model: 'deepseek-flash',
          reasoning: 'high',
        },
      }),
    ).toEqual({
      provider: 'deepseek-official',
      model: 'deepseek-flash',
      reasoning: 'high',
    })
    expect(
      defaultOptionsDraftOf({
        defaultAgentOptions: { model: 'deepseek-flash', reasoning: 'bogus' },
      }),
    ).toEqual({
      provider: '',
      model: 'deepseek-flash',
      reasoning: '',
    })
  })
})

describe('defaultOptionsPatchOf（草稿 → 写径补丁）', () => {
  it('全空 = undefined（走 unset——字段回退组合层）', () => {
    expect(
      defaultOptionsPatchOf({ provider: '', model: '', reasoning: '' }),
    ).toBeUndefined()
  })

  it('空串位剔除，非空位保留', () => {
    expect(
      defaultOptionsPatchOf({ provider: 'p1', model: '', reasoning: 'low' }),
    ).toEqual({
      provider: 'p1',
      reasoning: 'low',
    })
  })

  it('全满 = 三字段整组', () => {
    expect(
      defaultOptionsPatchOf({ provider: 'p1', model: 'm1', reasoning: 'high' }),
    ).toEqual({
      provider: 'p1',
      model: 'm1',
      reasoning: 'high',
    })
  })
})

// ── 测试替身 ──────────────────────────────────────────────

function formMirrorOf(
  value: ConfigFormValue | undefined,
  status: 'loading' | 'ready' | 'unavailable' = 'ready',
): ConfigFormMirror {
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => ({ status, value, revision: 1, writable: true }),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    set: vi.fn(async () => true),
    unset: vi.fn(async () => true),
  }
}

interface SectionInject {
  form: ConfigFormMirror | undefined
  modelCatalogLoader?: ModelCatalogLoader
}

interface RegisteredEntry {
  options: SlotEntryOptions<SectionInject>
  component: ComponentType<SectionInject>
}

function slotsFake(): SlotsFace & {
  registered: RegisteredEntry[]
  injects: string[]
} {
  const registered: RegisteredEntry[] = []
  const injects: string[] = []
  return {
    registered,
    injects,
    inject: (key: string, callback: () => (() => void) | undefined) => {
      injects.push(key)
      const dispose = callback()
      return dispose ?? (() => undefined)
    },
    register: (options, component) => {
      registered.push({
        options: options as SlotEntryOptions<SectionInject>,
        component: component as ComponentType<SectionInject>,
      })
      return () => undefined
    },
  }
}

function configFormsFake(
  form: ConfigFormMirror | undefined,
  whileServed?: ConfigFormsFace['whileServed'],
): ConfigFormsFace {
  return {
    ...(whileServed === undefined ? {} : { whileServed }),
    get: (entryId: string) =>
      entryId === SETTINGS_NAMESPACE ? form : undefined,
  }
}

function ctxFake(configForms: ConfigFormsFace | undefined) {
  return configForms === undefined ? {} : { configForms }
}

// ── 注册装配（plugins.detail.section 缝） ──────────────────

describe('registerDefaultAgentOptionsSection（注册装配）', () => {
  it('configForms 在场：挂 plugins.detail.section 槽并以 id 注册面板（id/inject 面）', () => {
    const slots = slotsFake()
    const form = formMirrorOf(undefined)
    const disposer = registerDefaultAgentOptionsSection(
      ctxFake(configFormsFake(form)),
      slots,
    )
    expect(slots.injects).toEqual([DETAIL_SECTION_SLOT])
    expect(slots.registered).toHaveLength(1)
    const { options, component } = slots.registered[0]!
    expect(options.name).toBe(DETAIL_SECTION_SLOT)
    expect(options.id).toBe(DETAIL_SECTION_ID)
    expect(options.key).toBeUndefined()
    expect(component).toBe(DefaultAgentOptionsSection)
    // inject 面递达本插件 namespace 的 ConfigForm
    expect(options.inject!().form).toBe(form)
    // modelCatalogLoader 在场锚（目录候选源——settings>模型目录 detail-dialog 同径）
    const injected = options.inject!()
    expect(typeof injected.modelCatalogLoader).toBe('function')
    expect(typeof disposer).toBe('function')
  })

  it('configForms.whileServed 在场：经其在场门注册（namespace 服务缺席 = 不注册）', () => {
    const slots = slotsFake()
    const form = formMirrorOf(undefined)
    const whileServed = vi.fn(
      (
        _namespaces: readonly string[],
        register: (served: ReadonlySet<string>) => () => void,
      ) => register(new Set([SETTINGS_NAMESPACE])),
    )
    registerDefaultAgentOptionsSection(
      ctxFake(configFormsFake(form, whileServed)),
      slots,
    )
    expect(whileServed).toHaveBeenCalledWith(
      expect.arrayContaining([SETTINGS_NAMESPACE]),
      expect.any(Function),
    )
    expect(slots.registered).toHaveLength(1)
  })

  // bug 9577a867 回归：Host settings describe 的 ns = profile 行 id（dsh-forge-expert-squad），
  // 短名 "expert-squad" 永不被服务 → 在场门永不放行 → tab 永不挂载。候选集须覆盖行 id
  // 且 forms.get 用服务中解析出的实际 namespace（读写同源）。
  it('whileServed 候选集覆盖 Host 行 id namespace；服务中解析实际 namespace 供 forms.get', () => {
    const slots = slotsFake()
    const form = formMirrorOf(undefined)
    const getByNamespace = vi.fn((ns: string) =>
      ns === 'dsh-forge-expert-squad' ? form : undefined,
    )
    const whileServed = vi.fn(
      (
        _namespaces: readonly string[],
        register: (served: ReadonlySet<string>) => () => void,
      ) => {
        register(new Set(['dsh-forge-expert-squad']))
        return () => undefined
      },
    )
    const disposer = registerDefaultAgentOptionsSection(
      ctxFake({ whileServed, get: getByNamespace }),
      slots,
    )
    expect(whileServed).toHaveBeenCalledWith(
      expect.arrayContaining(['expert-squad', 'dsh-forge-expert-squad']),
      expect.any(Function),
    )
    expect(slots.registered).toHaveLength(1)
    const options = slots.registered[0]!.options
    expect(options.inject!().form).toBe(form)
    expect(getByNamespace).toHaveBeenCalledWith('dsh-forge-expert-squad')
    expect(typeof disposer).toBe('function')
  })

  it('namespace 解析随服务换代：serve 表现查命中短名（初始直挂 + 回调换门，读写同源现取）', () => {
    const slots = slotsFake()
    const form = formMirrorOf(undefined)
    let registerRef: ((served: ReadonlySet<string>) => () => void) | undefined
    const whileServed = vi.fn(
      (
        _namespaces: readonly string[],
        register: (served: ReadonlySet<string>) => () => void,
      ) => {
        registerRef = register
        return () => undefined
      },
    )
    registerDefaultAgentOptionsSection(
      ctxFake({
        whileServed,
        get: (ns: string) => (ns === 'expert-squad' ? form : undefined),
      }),
      slots,
    )
    // 初始：!gated 现查命中短名 → 官方直挂（不等待 whileServed 回调）
    expect(slots.registered).toHaveLength(1)
    expect(slots.registered[0]!.options.inject!().form).toBe(form)
    // 回调触发（serve 态变化）→ 撤现挂换门 → 仍官方（现查同源）
    registerRef?.(new Set(['expert-squad']))
    expect(slots.registered).toHaveLength(2)
    expect(slots.registered[1]!.options.inject!().form).toBe(form)
  })

  // bug 55c24319 同族（bundle 聚合形态真机实锚——project settings-section 四态门同款）：
  // whileServed 回调不即时触发（unserved 挂起态）= 旧形态零挂载零日志静默缺席。
  it('unserved 挂起态（whileServed 回调不触发）：!gated 现查兜底降级挂载 + warn 留痕（inject 面 = unavailable 快照）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const slots = slotsFake()
    const whileServed = vi.fn(
      (
        _namespaces: readonly string[],
        _register: (served: ReadonlySet<string>) => () => void,
      ) =>
        () =>
          undefined,
    )
    const disposer = registerDefaultAgentOptionsSection(
      ctxFake({ whileServed, get: () => undefined }),
      slots,
    )
    expect(slots.injects).toEqual([DETAIL_SECTION_SLOT])
    expect(slots.registered).toHaveLength(1)
    const injected = slots.registered[0]!.options.inject!().form!
    expect(injected.getSnapshot().status).toBe('unavailable')
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('configForms namespace unserved/stub'),
    )
    expect(typeof disposer).toBe('function')
    warn.mockRestore()
  })

  // project fix-11 缺陷 B 同族：get(ns) 可调但返回 unavailable stub = 降级（形状在场 ≠ 可用）。
  it('serve 表 stub（get 命中但快照 unavailable）：降级挂载 + warn 留痕', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const slots = slotsFake()
    const stub = formMirrorOf(undefined, 'unavailable')
    const disposer = registerDefaultAgentOptionsSection(
      ctxFake(configFormsFake(stub)),
      slots,
    )
    expect(slots.registered).toHaveLength(1)
    const injected = slots.registered[0]!.options.inject!().form!
    expect(injected.getSnapshot().status).toBe('unavailable')
    expect(injected).not.toBe(stub) // 注入降级镜像，不透传 stub
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('configForms namespace unserved/stub'),
    )
    expect(typeof disposer).toBe('function')
    warn.mockRestore()
  })

  // serve 态变化换门：初始 unserved（get 全缺席）降级挂载；ns 被服务（回调触发）→
  // 撤降级挂载换官方正门（inject 面 form 由 unavailable 镜像翻转为官方 form）。
  it('serve 态变化换门：unserved 降级挂载 → ns 被服务回调触发 → 官方 form 接管', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const slots = slotsFake()
    const form = formMirrorOf(undefined)
    let serving = false
    let registerRef: ((served: ReadonlySet<string>) => () => void) | undefined
    const whileServed = vi.fn(
      (
        _namespaces: readonly string[],
        register: (served: ReadonlySet<string>) => () => void,
      ) => {
        registerRef = register
        return () => undefined
      },
    )
    registerDefaultAgentOptionsSection(
      ctxFake({
        whileServed,
        get: (ns: string) =>
          serving && ns === 'expert-squad' ? form : undefined,
      }),
      slots,
    )
    // 初始：unserved 挂起态降级挂载（inject 面 = unavailable 镜像）
    expect(slots.registered).toHaveLength(1)
    expect(
      slots.registered[0]!.options.inject!().form!.getSnapshot().status,
    ).toBe('unavailable')
    // ns 被服务：回调触发 → 换门官方正门
    serving = true
    registerRef?.(new Set(['expert-squad']))
    expect(slots.registered).toHaveLength(2)
    expect(slots.registered[1]!.options.inject!().form).toBe(form)
    warn.mockRestore()
  })

  it('configForms 缺席 = 降级不注册（console.warn 留痕，不炸组合）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const slots = slotsFake()
    const disposer = registerDefaultAgentOptionsSection(
      ctxFake(undefined),
      slots,
    )
    expect(slots.injects).toEqual([])
    expect(slots.registered).toHaveLength(0)
    expect(disposer).toBeUndefined()
    warn.mockRestore()
  })

  // bug 9577a867 伴生面：configForms 官方正门 = inject 声明（惰性 Service 未实例化时
  // reflect.get 缺席——官方 settings-* 族逐包同型）。client 装配必须声明该注入边。
  it('client inject 声明含 configForms（cordis apply 前实例化保证）', async () => {
    const { expertSquadClient } = await import('../ui/index.js')
    expect(expertSquadClient.inject).toContain('configForms')
    expect(expertSquadClient.inject).toContain('slots')
  })

  it('slots.inject 以方法调用（接收者保真——cordis 代理 this.ctx 绑定）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const receivers: SlotsFace[] = []
    const registered: RegisteredEntry[] = []
    const slots: SlotsFace = {
      inject(
        this: SlotsFace,
        _key: string,
        callback: () => (() => void) | undefined,
      ) {
        receivers.push(this)
        const dispose = callback()
        return dispose ?? (() => undefined)
      },
      register(options, component) {
        registered.push({
          options: options as SlotEntryOptions<SectionInject>,
          component: component as ComponentType<SectionInject>,
        })
        return () => undefined
      },
    }
    registerDefaultAgentOptionsSection(
      ctxFake(configFormsFake(formMirrorOf(undefined))),
      slots,
    )
    expect(receivers).toEqual([slots])
    warn.mockRestore()
  })
})

// ── subject 门控（detail.section list slot 消费契约） ──────

describe('DefaultAgentOptionsSection（subject 门控）', () => {
  interface SectionSubject {
    readonly kind?: string
    readonly id?: string
    readonly pkg?: {
      readonly name?: string
      readonly rows?: readonly {
        readonly rowId?: string
        readonly moduleName?: string
        readonly enabled?: boolean
      }[]
    }
    readonly row?: {
      readonly rowId?: string
      readonly moduleName?: string
    }
  }

  const renderSection = (
    subject: SectionSubject | undefined,
    form: ConfigFormMirror | undefined = formMirrorOf(undefined),
  ): string =>
    renderToStaticMarkup(
      createElement(DefaultAgentOptionsSection, { subject, form }),
    )

  it('本包 bundle subject：渲染面板（ready 形态）', () => {
    const html = renderSection({
      kind: 'bundle',
      pkg: { name: '@dsh-forge/expert-squad' },
    })
    expect(html).toContain('默认 Agent 选项')
    expect(html).toContain('data-cfg-field="provider"')
  })

  it('item subject：render null（本插件已无 plugins.item 条目——防御性门控锚）', () => {
    expect(renderSection({ kind: 'item', id: 'expert-squad' })).toBe('')
  })

  it('他包 bundle（rows 未声明本包）/ row / item 他者 / subject 缺席：render null（非本包详情页零输出）', () => {
    expect(
      renderSection({ kind: 'bundle', pkg: { name: '@dsh-forge/other' } }),
    ).toBe('')
    expect(
      renderSection({
        kind: 'bundle',
        pkg: {
          name: '@dsh-forge/other',
          rows: [{ rowId: 'x', moduleName: '@dsh-forge/other' }],
        },
      }),
    ).toBe('')
    expect(
      renderSection({
        kind: 'row',
        pkg: { name: '@dsh-forge/expert-squad' },
        row: {},
      }),
    ).toBe('')
    expect(renderSection({ kind: 'item', id: 'x' })).toBe('')
    expect(renderSection(undefined)).toBe('')
  })

  it('承载 bundle 详情页（bundle 聚合安装形态）：pkg.rows 声明了本包 moduleName 行 = 渲染面板（自锚判定——聚合包名零感知）', () => {
    const html = renderSection({
      kind: 'bundle',
      pkg: {
        name: '@dsh-forge/some-aggregate',
        rows: [
          {
            rowId: 'expert-squad',
            moduleName: '@dsh-forge/expert-squad',
            enabled: true,
          },
        ],
      },
    })
    expect(html).toContain('默认 Agent 选项')
    expect(html).toContain('data-cfg-field="provider"')
  })
})

// ── 面板渲染（SSR 断言——panel-detail 同径） ───────────────

describe('DefaultAgentOptionsTab（SSR 渲染）', () => {
  it('ready：单面板 = 标题 + 默认路由分区 + 三字段行；未配置占位「继承父Agent」/「默认」', () => {
    const html = renderToStaticMarkup(
      createElement(DefaultAgentOptionsTab, { form: formMirrorOf(undefined) }),
    )
    expect(html).toContain('默认 Agent 选项')
    expect(html).toContain('默认路由')
    expect(html).toContain('Provider')
    expect(html).toContain('Model')
    expect(html).toContain('Reasoning')
    expect(html).toContain('继承父Agent')
    expect(html).toContain('默认')
    expect(html).toContain('data-cfg-field="provider"')
    expect(html).toContain('data-cfg-field="model"')
    expect(html).toContain('data-cfg-field="reasoning"')
  })

  it('ready：Provider/Model = Dialog 同款 FilterSelect（无自由文本 input——select 形态锚）', () => {
    const html = renderToStaticMarkup(
      createElement(DefaultAgentOptionsTab, { form: formMirrorOf(undefined) }),
    )
    expect(html).toContain('data-select="dswf-cfg-provider"')
    expect(html).toContain('data-select="dswf-cfg-model"')
    expect(html).toContain('data-select="dswf-cfg-reasoning"')
    expect(html).not.toContain('<input')
  })

  it('ready：已配置值回显（select box 显当前值 + reasoning 档位）', () => {
    const html = renderToStaticMarkup(
      createElement(DefaultAgentOptionsTab, {
        form: formMirrorOf({
          defaultAgentOptions: {
            provider: 'p1',
            model: 'm1',
            reasoning: 'high',
          },
        }),
      }),
    )
    expect(html).toContain('data-select-value="p1"')
    expect(html).toContain('data-select-value="m1"')
    expect(html).toContain('高')
  })

  it('loading：占位加载态；unavailable：降级提示（settings 缺席 fail-soft）', () => {
    const loading = renderToStaticMarkup(
      createElement(DefaultAgentOptionsTab, {
        form: formMirrorOf(undefined, 'loading'),
      }),
    )
    expect(loading).not.toContain('默认路由')
    const unavailable = renderToStaticMarkup(
      createElement(DefaultAgentOptionsTab, {
        form: formMirrorOf(undefined, 'unavailable'),
      }),
    )
    expect(unavailable).not.toContain('默认路由')
  })
})

// ── 快照换代草稿收敛（bug 9577a867 伴生面：连击编辑竞态） ──

describe('draftFoldOnRevision（快照换代 × 在输编辑）', () => {
  const dirtyDraft = { provider: 'p1', model: 'm-typed', reasoning: '' }

  it('未脏：采纳快照投影（外部/自身写入正常回填）', () => {
    const incoming = { provider: 'p1', model: 'm1', reasoning: 'high' }
    expect(draftFoldOnRevision(EMPTY_DRAFT, incoming, false)).toEqual({
      draft: incoming,
      dirty: false,
    })
  })

  it('脏且快照投影 ≠ 草稿（自身旧写折叠回读）：保留在输草稿——在输值不被抹除', () => {
    const stale = { provider: 'p1', model: '', reasoning: '' }
    expect(draftFoldOnRevision(dirtyDraft, stale, true)).toEqual({
      draft: dirtyDraft,
      dirty: true,
    })
  })

  it('脏但快照投影已与草稿一致：采纳并归零脏标', () => {
    expect(draftFoldOnRevision(dirtyDraft, dirtyDraft, true)).toEqual({
      draft: dirtyDraft,
      dirty: false,
    })
  })
})

// ── experts.<实例ID> 条目写缝装配（bug 5cf9768e：Dialog 保存写径生产注入） ──

describe('expertsConfigWriteOf（experts 条目写缝生产装配）', () => {
  type ConfigSetPayload = Parameters<ConfigFormMirror['set']>[1]

  const mirrorOf = (
    experts: Readonly<Record<string, ExpertsConfigEntry>>,
    setImpl: (
      field: string,
      value: ConfigSetPayload,
    ) => Promise<boolean> = async () => true,
  ): ConfigFormMirror => ({
    getSnapshot: () => ({
      status: 'ready',
      value: { experts },
      revision: 1,
      writable: true,
    }),
    subscribe: () => () => undefined,
    set: setImpl,
    unset: async () => true,
  })

  it('configForms 缺席/形状漂移 = undefined（旧装配降级——保存走档案径）', () => {
    expect(expertsConfigWriteOf({})).toBeUndefined()
    expect(
      expertsConfigWriteOf({ configForms: {} as ConfigFormsFace }),
    ).toBeUndefined()
  })

  it('现读 experts 映射浅合并本条目：disabled/skills 位保留，agentOptions/tools 整组替换（补丁缺键 = 位摘除）', async () => {
    const sets: [string, ConfigSetPayload][] = []
    const forms = {
      get: (ns: string) =>
        ns === 'expert-squad'
          ? mirrorOf(
              {
                'k#1': {
                  disabled: true,
                  skills: ['s'],
                  agentOptions: { provider: 'old', model: 'old' },
                },
              },
              async (field, value) => {
                sets.push([field, value])
                return true
              },
            )
          : undefined,
    }
    const write = expertsConfigWriteOf({ configForms: forms })
    expect(write).toBeTypeOf('function')
    await write!('k#1', { tools: ['read'] })
    expect(sets).toEqual([
      [
        'experts',
        { 'k#1': { disabled: true, skills: ['s'], tools: ['read'] } },
      ],
    ])
  })

  it('disabled 三态·false = 位摘除（启用 = 键归缺，prior 禁用位不残留）', async () => {
    const sets: [string, ConfigSetPayload][] = []
    const forms = {
      get: (ns: string) =>
        ns === 'expert-squad'
          ? mirrorOf(
              { 'k#1': { disabled: true, skills: ['s'] } },
              async (field, value) => {
                sets.push([field, value])
                return true
              },
            )
          : undefined,
    }
    await expertsConfigWriteOf({ configForms: forms })!('k#1', {
      disabled: false,
    })
    expect(sets).toEqual([['experts', { 'k#1': { skills: ['s'] } }]])
  })

  it('disabled 三态·undefined = 补丁未触碰，保留 prior 位', async () => {
    const sets: [string, ConfigSetPayload][] = []
    const forms = {
      get: (ns: string) =>
        ns === 'expert-squad'
          ? mirrorOf({ 'k#1': { disabled: true } }, async (field, value) => {
              sets.push([field, value])
              return true
            })
          : undefined,
    }
    await expertsConfigWriteOf({ configForms: forms })!('k#1', {
      tools: ['read'],
    })
    expect(sets).toEqual([
      ['experts', { 'k#1': { disabled: true, tools: ['read'] } }],
    ])
  })

  it('namespace 候选序回退（dsh-forge-expert-squad）；整字段 set 写 experts 映射', async () => {
    const sets: [string, ConfigSetPayload][] = []
    const forms = {
      get: (ns: string) =>
        ns === 'dsh-forge-expert-squad'
          ? mirrorOf({}, async (field, value) => {
              sets.push([field, value])
              return true
            })
          : undefined,
    }
    await expertsConfigWriteOf({ configForms: forms })!('k', {
      agentOptions: { provider: 'p', model: 'm' },
    })
    expect(sets).toEqual([
      ['experts', { k: { agentOptions: { provider: 'p', model: 'm' } } }],
    ])
  })

  it('写未被接受（set false）或快照不可达 = 背压重试后 fail-loud 抛错（不静默丢路由覆写）', async () => {
    // 拒写重试窗口（2s × 5）走 fake timers 压缩——恒拒夹具重试耗尽后抛同一错
    vi.useFakeTimers()
    try {
      const rejected = expertsConfigWriteOf({
        configForms: { get: () => mirrorOf({}, async () => false) },
      })!
      const pending = rejected('k', {})
      const settle = vi.advanceTimersByTimeAsync(20_000)
      await expect(pending).rejects.toThrow('未被接受')
      await settle
    } finally {
      vi.useRealTimers()
    }
    const unreachable = expertsConfigWriteOf({
      configForms: { get: () => undefined },
    })!
    await expect(unreachable('k', {})).rejects.toThrow()
  })

  it('bug 3711d0e3：候选 ns 恒拒 = fall-through 下一候选写成功（真机 preset 组合残留影子 ns——重试耗尽不即抛）', async () => {
    vi.useFakeTimers()
    try {
      const sets: [string, ConfigSetPayload][] = []
      const forms = {
        get: (ns: string) =>
          ns === 'expert-squad'
            ? mirrorOf({}, async () => false) // 候选序首位：describe 在场但写恒不可落盘
            : ns === 'dsh-forge-expert-squad'
              ? mirrorOf({ 'k#1': { skills: ['s'] } }, async (field, value) => {
                  sets.push([field, value])
                  return true
                })
              : undefined,
      }
      const pending = expertsConfigWriteOf({ configForms: forms })!('k#1', {
        tools: ['read'],
      })
      // 首候选 2s×5 重试窗耗尽 → fall-through 次候选当轮写成功
      await vi.advanceTimersByTimeAsync(20_000)
      await pending
      expect(sets).toEqual([
        ['experts', { 'k#1': { skills: ['s'], tools: ['read'] } }],
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  it('bug 3711d0e3：全部候选耗尽 = fail-loud 抛末候选错误（不静默丢路由覆写）', async () => {
    vi.useFakeTimers()
    try {
      const rejected = expertsConfigWriteOf({
        configForms: { get: () => mirrorOf({}, async () => false) },
      })!
      const pending = rejected('k', {})
      const settle = vi.advanceTimersByTimeAsync(40_000)
      await expect(pending).rejects.toThrow('namespace=dsh-forge-expert-squad')
      await settle
    } finally {
      vi.useRealTimers()
    }
  })

  it('拒写背压重试：fresh revision 快照重合成条目再写（重试窗口内写被接受即收写）', async () => {
    vi.useFakeTimers()
    try {
      let calls = 0
      const sets: [string, ConfigSetPayload][] = []
      let experts: Record<string, ExpertsConfigEntry> = {
        'k#1': { disabled: true },
      }
      const forms = {
        get: () => ({
          getSnapshot: () => ({
            status: 'ready' as const,
            value: { experts },
            revision: 1,
            writable: true,
          }),
          subscribe: () => () => undefined,
          set: async (field: string, value: ConfigSetPayload) => {
            calls += 1
            if (calls === 1) return false // 首写命中热重载窗口被拒
            sets.push([field, value])
            experts = value as Record<string, ExpertsConfigEntry>
            return true
          },
          unset: async () => true,
        }),
      }
      const pending = expertsConfigWriteOf({ configForms: forms })!('k#1', {
        disabled: false,
      })
      await vi.advanceTimersByTimeAsync(5_000)
      await pending
      expect(calls).toBe(2)
      // 重试携 fresh 快照重合成：prior（disable 后落位）重读，false = 位摘除
      expect(sets).toEqual([['experts', { 'k#1': {} }]])
    } finally {
      vi.useRealTimers()
    }
  })
})
