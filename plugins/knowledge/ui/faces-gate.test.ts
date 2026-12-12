// knowledgeGateOf 门控单测（knowledge-plugin-migration fix-3——bug ad88e0f5 G-B 门控缝修订）：
//   官方形态（新语义）：client bundle 在场 = 挂载态本体（官方装载协议 apply 期无条件注册，
//     上游 fixture-live-client 核销）——壳缝缺席（__DSH_FORGE_HOST_PLUGINS__ 不存在）→ true；
//   G-A dsh-forge 集成态：壳发布壳缝，knowledge:true → true（恒 true 路径不变）；
//     knowledge:false → false（集成态显式关闭 = 唯一 fail-closed 分支——卸载态壳掌舵让位）。
//   G-B reflect 现查分支已删除：官方宿主 client isolate 里 Node 侧服务永不可见（run3 真机
//     事实 + 上游正本核销），reflect 分支结构性恒 false = 缝选错，非迟到问题。
// 判据 = 契约 testing/contracts/shared-anchors-channels.md §3（fix-3 修订版）。
import { describe, expect, it, vi } from 'vitest'
import {
  knowledgeGateOf,
  knowledgeClient,
  registerKnowledgeFaces,
  type KnowledgeFacesDiagnostics,
} from './faces.js'
import {
  KEYED_SECTION_M2_KNOWLEDGE_DIR_SLOT,
  type SectionSlotsFace,
} from '@dsh-forge/lib-ui/keyed-section-component'
import { KNOWLEDGE_DIR_SECTION_KEY } from './knowledge-dir-section.js'
import type { LocaleServiceFace } from './locale.js'
import type { Context } from '@deepseek-ai/cordis'
import type { KnowledgeGateGlobal } from './faces.js'
import type { ForgeHostPluginsMap } from '@dsh-forge/lib-ui/forge-globals'

type ApplyCtxStub = {
  slots: SectionSlotsFace
  locale: LocaleServiceFace
  get: () => undefined
  inject: (
    deps: readonly string[],
    mixin: (fiberCtx: Context) => void,
  ) => () => void
  effect?: (setup: () => Iterable<() => void>) => void
  on?: (event: string, listener: (name: string) => void) => () => void
}

function asCtx<C>(value: C): Context {
  return value as Context
}

/** 形状合法假 slots（inject 声明缝 + register 落座均计数） */
function fakeSlots(): SectionSlotsFace & { registered: string[] } {
  const registered: string[] = []
  return {
    registered,
    inject: (key, cb) => {
      cb()
      return () => {}
    },
    register: (options) => {
      const o = options as { name?: string; id?: string; key?: string }
      registered.push(`${o.name ?? ''}:${o.key ?? o.id ?? ''}`)
      return () => {}
    },
  }
}

/** 形状合法假 locale（bind 回 ns 键名；register 计录 NS——官方单 locale 单 dict 调用形态） */
function fakeLocale(): LocaleServiceFace & { namespaces: string[] } {
  const namespaces: string[] = []
  return {
    namespaces,
    register: (ns: string, _locale: string, _dict: Record<string, string>) => {
      if (!namespaces.includes(ns)) namespaces.push(ns)
      return () => {}
    },
    bind: () => (key: string) => key,
  }
}

/**
 * apply 编排测试 ctx：slots/locale 显式注入 + get（remote 缺席 = $mount 诚实降级）
 * + inject 捕获 mixin（子 fiber 激活由测试手工驱动——fiberCtx 里放不放 remote 面即分叉
 * 「面在场装配注册 / 面缺席零注册」两条路径）。
 */
function makeApplyCtx(
  slots: SectionSlotsFace,
  locale: LocaleServiceFace,
): {
  ctx: ApplyCtxStub
  mixins: Array<(fiberCtx: Context) => void>
  deps: readonly (readonly string[])[]
} {
  const mixins: Array<(fiberCtx: Context) => void> = []
  const deps: Array<readonly string[]> = []
  const ctx: ApplyCtxStub = {
    slots,
    locale,
    get: () => undefined,
    inject: (d, mixin) => {
      deps.push(d)
      mixins.push(mixin)
      return () => {}
    },
  }
  return { ctx, mixins, deps }
}

/** forgeKnowledge 面在场的 fiberCtx（官方 ClientRemoteService namespaces 对象形态） */
function fiberCtxWithFace(): Context {
  return asCtx({
    remote: {
      namespaces: {
        forgeKnowledge: { list: async () => ({ ok: true, value: [] }) },
      },
    },
  })
}

describe('knowledgeGateOf 门控（CT-KN-GATE fix-3 修订：官方形态 bundle 在场即挂载）', () => {
  it('官方形态：壳缝整体缺席（无 __DSH_FORGE_HOST_PLUGINS__）→ true（bundle 在场 = 挂载态本体）', () => {
    expect(knowledgeGateOf({})).toBe(true)
    expect(knowledgeGateOf(undefined)).toBe(true)
    expect(knowledgeGateOf()).toBe(true)
  })

  it('G-A 壳缝 true：__DSH_FORGE_HOST_PLUGINS__.knowledge=true → true（集成态恒 true 路径不变）', () => {
    const g: KnowledgeGateGlobal = {
      __DSH_FORGE_HOST_PLUGINS__: { knowledge: true },
    }
    expect(knowledgeGateOf(g)).toBe(true)
  })

  it('G-A 壳缝 false：集成态显式关闭 → false（唯一 fail-closed 分支——壳掌舵让位 + 零登记）', () => {
    const g: KnowledgeGateGlobal = {
      __DSH_FORGE_HOST_PLUGINS__: { knowledge: false },
    }
    expect(knowledgeGateOf(g)).toBe(false)
  })

  it('reflect 现查分支已删除：ctx.reflect 读数不参与门控（官方宿主 Node 服务结构性不可见——缝已裁撤）', () => {
    const _ctx = {
      reflect: {
        get: (key: string) =>
          key === 'knowledge' ? { browse: () => {} } : undefined,
      },
    }
    expect(knowledgeGateOf({})).toBe(true) // 官方形态不受 ctx 读数影响
    const g: KnowledgeGateGlobal = {
      __DSH_FORGE_HOST_PLUGINS__: { knowledge: false },
    }
    expect(knowledgeGateOf(g)).toBe(false) // 服务在场也不翻转——壳缝 false 是集成态终裁
  })

  it('集成态壳缝失效兜底（bug a7f231c6 F3）：壳缝整体缺席 + 壳发布面 __DSH_FORGE_VIEWS__ 在场 → false（boot 缝失效不宽判半挂载）', () => {
    const g: KnowledgeGateGlobal = {
      __DSH_FORGE_VIEWS__: { ForgeShellHost: () => {} },
    }
    expect(knowledgeGateOf(g)).toBe(false)
  })

  it('官方形态判别不受牵连：壳缝缺席且零壳发布面（无 __DSH_FORGE_VIEWS__）→ true（官方分支不变）', () => {
    expect(knowledgeGateOf({})).toBe(true)
  })
})

describe('registerKnowledgeFaces 编排（diag 读数 = A-KN-8 语义）', () => {
  it('门控 false（集成态壳缝 false）→ 零登记零异常（registered 恒空）', () => {
    const slots = fakeSlots()
    const g: KnowledgeGateGlobal = {
      __DSH_FORGE_HOST_PLUGINS__: { knowledge: false },
    }
    const out: KnowledgeFacesDiagnostics = registerKnowledgeFaces(
      slots,
      fakeLocale(),
      g,
    )
    expect(out).toEqual({ registered: [], knowledgeEnabled: false })
    expect(slots.registered).toEqual([])
  })

  it('官方形态（壳缝缺席）→ 三面落座：[dswf-knowledge, panellist:dswf-knowledge, dswf-recall]', () => {
    const slots = fakeSlots()
    const locale = fakeLocale()
    const out = registerKnowledgeFaces(slots, locale, {})
    expect(out.knowledgeEnabled).toBe(true)
    expect(out.registered).toEqual([
      'dswf-knowledge',
      'panellist:dswf-knowledge',
      'dswf-recall',
    ])
  })

  it('集成态壳缝失效（壳发布面在场、boot 缝缺席）→ 门 false 零登记零异常（bug a7f231c6 F3 反例）', () => {
    const slots = fakeSlots()
    const g: KnowledgeGateGlobal = { __DSH_FORGE_VIEWS__: {} }
    const out: KnowledgeFacesDiagnostics = registerKnowledgeFaces(
      slots,
      fakeLocale(),
      g,
    )
    expect(out).toEqual({ registered: [], knowledgeEnabled: false })
    expect(slots.registered).toEqual([])
  })

  it('apply 编排（官方形态默认参数）：$mount 诚实降级 + 子 fiber 激活面在场 → 词典登记 = knowledge 自有 NS（词条随迁锚）+ 四面 registered 读数 + inject 边恰 [remote, remote.forgeKnowledge]', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const slots = fakeSlots()
    const locale = fakeLocale()
    const { ctx, mixins, deps } = makeApplyCtx(slots, locale)
    expect(knowledgeClient.apply(asCtx(ctx))).toBeUndefined()
    expect(deps).toEqual([['remote', 'remote.forgeKnowledge']])
    mixins[0]!(fiberCtxWithFace())
    expect(locale.namespaces).toEqual(['dsh-forge.knowledge'])
    expect(slots.registered).toEqual([
      'main:dswf-knowledge',
      'sidebar.panellist:dswf-knowledge',
      'conversation.view:dswf-recall',
      `${KEYED_SECTION_M2_KNOWLEDGE_DIR_SLOT}:${KNOWLEDGE_DIR_SECTION_KEY}`,
    ])
    warn.mockRestore()
  })

  it('apply 编排：面缺席（remote.forgeKnowledge 不在场）→ 零注册零词典登记（面板不挂——Goal 3 AC3）', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const slots = fakeSlots()
    const locale = fakeLocale()
    const { ctx, mixins } = makeApplyCtx(slots, locale)
    knowledgeClient.apply(asCtx(ctx))
    mixins[0]!(asCtx({}))
    // 面缺席 → 等 mount 终态重查后仍缺席才零注册 + warn（不把瞬时缺席固化成永久零注册）
    await Promise.resolve()
    await Promise.resolve()
    expect(slots.registered).toEqual([])
    expect(locale.namespaces).toEqual([])
    expect(
      warn.mock.calls
        .map((c) => String(c[0]))
        .some((line) => line.includes('remote.forgeKnowledge 面缺席')),
    ).toBe(true)
    warn.mockRestore()
  })

  it('fiber reload 重跑 apply：词典 disposer 经 ctx.effect 承接——旧登记随 fiber 释放，二次登记零 already has locale', () => {
    // 官方 dsh-client-locale 语义同型：同 ns+locale 重复登记抛错，register 返回 disposer
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const dicts = new Set<string>()
    const locale = {
      ...fakeLocale(),
      register: (
        ns: string,
        localeId: string,
        _dict: Record<string, string>,
      ) => {
        const key = `${ns}/${localeId}`
        if (dicts.has(key))
          throw new Error(
            `locale namespace "${ns}" already has locale "${localeId}"`,
          )
        dicts.add(key)
        return () => void dicts.delete(key)
      },
    } as LocaleServiceFace & { namespaces: string[] }
    const slots = fakeSlots()
    const disposers: Array<() => void> = []
    const mixins: Array<(fiberCtx: Context) => void> = []
    const ctx: ApplyCtxStub = {
      slots,
      locale,
      effect: (setup) => {
        for (const dispose of setup()) disposers.push(dispose)
      },
      get: () => undefined,
      inject: (deps, mixin) => {
        mixins.push(mixin)
        return () => {}
      },
    }
    try {
      knowledgeClient.apply(asCtx(ctx))
      mixins.splice(0).forEach((mixin) => mixin(fiberCtxWithFace()))
      expect(dicts.size).toBe(2)
      for (const dispose of disposers.splice(0)) dispose() // fiber reload：旧 fiber effect 清理
      knowledgeClient.apply(asCtx(ctx))
      mixins.splice(0).forEach((mixin) => mixin(fiberCtxWithFace()))
      expect(dicts.size).toBe(2)
      expect(
        warn.mock.calls
          .map((c) => String(c[0]))
          .some((line) => line.includes('already has locale')),
      ).toBe(false)
    } finally {
      warn.mockRestore()
    }
  })

  it('apply 编排（集成态壳缝 true）：同上四面落座（G-A 恒 true 路径行为等价）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const slots = fakeSlots()
    const locale = fakeLocale()
    const { ctx, mixins } = makeApplyCtx(slots, locale)
    const prev = globalThis.__DSH_FORGE_HOST_PLUGINS__
    globalThis.__DSH_FORGE_HOST_PLUGINS__ = { knowledge: true }
    try {
      expect(knowledgeClient.apply(asCtx(ctx))).toBeUndefined()
      mixins[0]!(fiberCtxWithFace())
      expect(slots.registered).toHaveLength(4)
    } finally {
      const seam = globalThis as {
        __DSH_FORGE_HOST_PLUGINS__?: ForgeHostPluginsMap
      }
      if (prev === undefined) delete seam.__DSH_FORGE_HOST_PLUGINS__
      else seam.__DSH_FORGE_HOST_PLUGINS__ = prev
      warn.mockRestore()
    }
  })
})

describe('knowledgeClient 组合插件对象（client-modules 装载契约）', () => {
  it('inject 声明边 = [slots, locale, remote]（Typert 通路——缺声明 = apply 期 cannot get property；namespace 边不入主插件声明：namespace 由 $mount 自供，声明 = 自锁死锁）', () => {
    expect(knowledgeClient.inject).toEqual(['slots', 'locale', 'remote'])
  })

  it('apply 返回值铁律：恒 undefined（cordis 组合把返回值当 effect 消费）', () => {
    expect(knowledgeClient.apply(asCtx({}))).toBeUndefined()
    expect(
      knowledgeClient.apply(
        asCtx({ slots: fakeSlots(), locale: fakeLocale() }),
      ),
    ).toBeUndefined()
  })

  it('官方形态 slots/locale 缺席 → fail-soft 不炸 apply（CT-M1 修订：官方形态无服务缺席分支，劣形只降级）', () => {
    expect(knowledgeClient.apply(asCtx({}))).toBeUndefined()
    expect(knowledgeClient.apply(asCtx({ slots: fakeSlots() }))).toBeUndefined()
    expect(
      knowledgeClient.apply(asCtx({ locale: fakeLocale() })),
    ).toBeUndefined()
  })

  it('无迟到补偿订阅（fix-3 裁撤：官方宿主 internal/service 事件永不携带 Node 服务——订阅即死代码）', () => {
    const listeners: Array<(name: string) => void> = []
    knowledgeClient.apply(
      asCtx({
        slots: fakeSlots(),
        locale: fakeLocale(),
        on: (event: string, listener: (name: string) => void) => {
          listeners.push(listener)
          return () => {}
        },
      }),
    )
    expect(listeners).toEqual([])
  })
})
