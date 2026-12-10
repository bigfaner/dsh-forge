// @vitest-environment happy-dom
// forgeKnowledge 遥控器取面缝装配回归钉（knowledge-typert-data-path——project/ui/
// rpc.face-resolution.test.ts 同型）：用真实 cordis 复刻官方 client runtime 握手面——
// remote 服务 + $mount 异步挂 forgeKnowledge namespace（remote.forgeKnowledge Service，
// dsh-api-gateway client.js createNamespace 同型），走 knowledge/ui/faces.ts apply 期
// 同一装配路径，钉住取面路径与 mount 终态锚竞速语义。替身只在测试侧组合根注入——
// 正式代码路径不触达替身（AGENTS §4）。
import { describe, expect, it, afterEach, vi } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import type { Context as CordisContext } from '@deepseek-ai/cordis'
import { act } from 'react'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { knowledgeClient } from './faces.js'
import { FORGE_KNOWLEDGE_LOCALE_NS } from './locale.js'
import { useForgeProjects } from './use-forge-projects.js'
import type { KnowledgeRpcClient } from './rpc.js'
import type { RpcClientFactory } from './rpc-channels.js'
import {
  createKnowledgeRpcClient,
  FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY,
  FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY,
  installKnowledgeRemoteFace,
  knowledgeRemoteMountSettled,
  markKnowledgeRemoteMountSettled,
  resetKnowledgeRemoteMountSettled,
  waitForNextKnowledgeRemoteMountSettled,
  RpcClientError,
  type KnowledgeNamespace,
} from './rpc.js'

const NAMESPACES_ANCHORS = [
  FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY,
  FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY,
] as const

/** 官方 RemoteNamespaceService 手写同型（cordis Service 为 abstract——具象子类声明服务键） */
class FakeNamespaceService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'remote.forgeKnowledge')
  }
}

/** 官方 ClientRemoteService 手写同型（$mount 异步建 forgeKnowledge namespace 子 Service） */
class FakeClientRemote extends Service {
  private readonly withNamespace: boolean

  constructor(ctx: Context, withNamespace = true) {
    super(ctx, 'remote')
    this.withNamespace = withNamespace
  }

  async $mount(): Promise<() => Promise<void>> {
    await new Promise((r) => setTimeout(r, 0))
    if (!this.withNamespace) return async () => {}
    this.ctx.plugin({
      name: 'remote.forgeKnowledge',
      apply: (scope: CordisContext) => {
        const svc = new FakeNamespaceService(scope)
        // 官方 RemoteNamespaceService.installDirect 同型：方法 = getter 函数属性，
        // 返回 RemoteResult 信封（成功裸值包 ok；typed 失败包 error code/details）
        Object.defineProperty(svc, 'browse', {
          configurable: true,
          enumerable: true,
          get() {
            return async (payload: { projectId: string }) => ({
              ok: true,
              value: [{ path: 'a', title: payload.projectId, count: 1 }],
            })
          },
        })
        Object.defineProperty(svc, 'listEntries', {
          configurable: true,
          enumerable: true,
          get() {
            return async () => ({ ok: true, value: [] })
          },
        })
        Object.defineProperty(svc, 'entryDetail', {
          configurable: true,
          enumerable: true,
          get() {
            return async () => ({
              ok: false,
              error: {
                code: 'ERR_ENTRY_NOT_FOUND',
                message: 'entry 404',
                details: { endpoint: 'entryDetail', field: 'entryId' },
              },
            })
          },
        })
        Object.defineProperty(svc, 'listNamespaces', {
          configurable: true,
          enumerable: true,
          get() {
            return async () => ({
              ok: true,
              value: [
                {
                  id: 'ns1',
                  name: 'NS 1',
                  workspaceDir: 'Z:\\ws\\ns1',
                  workspaceId: 'ws-1',
                  kind: 'dsh-workspace',
                },
              ],
            })
          },
        })
      },
    })
    return async () => {}
  }
}

/** 形状合法假 slots（inject 声明缝 + register 落座均计数） */
function fakeSlots(): {
  registered: string[]
  inject: (key: string, cb: () => void) => () => void
  register: (options: unknown) => () => void
} {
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

/** 形状合法假 locale（bind 回 ns 键名；register 计录 NS） */
function fakeLocale(): {
  namespaces: string[]
  register: (ns: string) => () => void
  bind: () => (key: string) => string
} {
  const namespaces: string[] = []
  return {
    namespaces,
    register: (ns) => {
      namespaces.push(ns)
      return () => {}
    },
    bind: () => (key) => key,
  }
}

describe('forgeKnowledge face 解析（真实 cordis 握手面回归钉）', () => {
  afterEach(() => {
    for (const key of NAMESPACES_ANCHORS)
      delete (globalThis as Record<string, unknown>)[key]
    vi.restoreAllMocks()
  })

  it('remote 服务 + $mount 异步挂 forgeKnowledge → inject 子 fiber 激活取面缝 → 九法走通', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const ctx = new Context()
    new FakeClientRemote(ctx)
    // ── knowledgeClient.apply 期同一装配路径（真实 cordis：apply 内 readReflect('remote')
    //    取 FakeClientRemote、$mount 贡献、ctx.inject(['remote','remote.forgeKnowledge'])
    //    子 fiber 停驻至 namespace 服务落座后激活）──
    knowledgeClient.apply(ctx as unknown as Record<string, unknown>)
    await new Promise((r) => setTimeout(r, 10))
    // 终态锚已翻（子 fiber 激活 = 缝装配完成时点）
    expect(
      (globalThis as Record<string, unknown>)[
        FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY
      ],
    ).toBe(true)
    // 取面路径走通：knowledge 七法切片 + namespaces 两法（信封拆装 → 裸值）
    const client = createKnowledgeRpcClient()
    await expect(client.knowledge.browse('p1')).resolves.toEqual([
      { path: 'a', title: 'p1', count: 1 },
    ])
    await expect(
      client.knowledge.listEntries({ projectId: 'p1' }),
    ).resolves.toEqual([])
    await expect(client.namespaces.listNamespaces()).resolves.toEqual<
      readonly KnowledgeNamespace[]
    >([
      {
        id: 'ns1',
        name: 'NS 1',
        workspaceDir: 'Z:\\ws\\ns1',
        workspaceId: 'ws-1',
        kind: 'dsh-workspace',
      },
    ])
    // 失败支 → RpcClientError（code 与 details 保真）
    const failure = await client.knowledge
      .entryDetail({ projectId: 'p1', entryId: 404 })
      .catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(RpcClientError)
    expect((failure as RpcClientError).code).toBe('ERR_ENTRY_NOT_FOUND')
    expect((failure as RpcClientError).data).toEqual({
      endpoint: 'entryDetail',
      field: 'entryId',
    })
  })

  it('mount 终态 = 缝装配时点（$mount resolve 早于 inject 激活的微任务隙——终态不早翻，bug 05c726ae 竞速钉随迁）', async () => {
    const g = globalThis as Record<string, unknown>
    delete g[FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY]
    delete g[FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY]
    try {
      const mixins: Array<(fiberCtx: unknown) => unknown> = []
      const rec = {
        reflect: {
          get: (key: string) =>
            key === 'remote' ? { $mount: async () => undefined } : undefined,
        },
        inject: (
          deps: readonly string[],
          mixin: (fiberCtx: unknown) => unknown,
        ): unknown => {
          expect(deps).toEqual(['remote', 'remote.forgeKnowledge'])
          mixins.push(mixin)
          return undefined
        },
      }
      knowledgeClient.apply(rec)
      await Promise.resolve()
      await Promise.resolve()
      // $mount 已 resolve（mounted 日志时点）而 inject 子 fiber 未激活：终态锚必须未翻——
      // 早翻会让消费方「落座后重取一次」在解析缝装配前落空
      expect(g[FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY]).toBeUndefined()
      // inject 激活：缝装配（面缺席 → 等 mount 终态后重查）——重查仍缺席才标终态 + warn
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      mixins[0]!({})
      expect(g[FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY]).toBeUndefined()
      await Promise.resolve()
      await Promise.resolve()
      expect(g[FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY]).toBe(true)
      expect(
        warn.mock.calls
          .map((c) => String(c[0]))
          .some((line) => line.includes('remote.forgeKnowledge 面缺席')),
      ).toBe(true)
    } finally {
      delete g[FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY]
      delete g[FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY]
    }
  })

  it('$mount 未决 + 命名空间已登记而 face 延迟到 mount resolve 后才挂 → 落座后重查即注册四面（修前红：瞬时缺席被固化成永久零注册）', async () => {
    const slots = fakeSlots()
    const locale = fakeLocale()
    const mixins: Array<(fiberCtx: unknown) => unknown> = []
    let resolveMount!: () => void
    const mountDone = new Promise<void>((resolve) => {
      resolveMount = resolve
    })
    let facePresent = false
    const namespaceFace = {
      browse: async () => ({ ok: true, value: [] }),
      listNamespaces: async () => ({ ok: true, value: [] }),
    }
    const fiberCtx: Record<string, unknown> = {}
    Object.defineProperty(fiberCtx, 'remote', {
      configurable: true,
      get: () => (facePresent ? { forgeKnowledge: namespaceFace } : undefined),
    })
    const rec = {
      slots,
      locale,
      reflect: {
        get: (key: string) =>
          key === 'remote' ? { $mount: () => mountDone } : undefined,
      },
      inject: (
        deps: readonly string[],
        mixin: (fiberCtx: unknown) => unknown,
      ): unknown => {
        expect(deps).toEqual(['remote', 'remote.forgeKnowledge'])
        mixins.push(mixin)
        return undefined
      },
    }
    knowledgeClient.apply(rec)
    // 子 fiber 激活：命名空间服务已登记（inject 已激活）但 face 未挂——瞬时缺席不判零注册
    mixins[0]!(fiberCtx)
    await Promise.resolve()
    await Promise.resolve()
    expect(slots.registered).toEqual([])
    expect(locale.namespaces).toEqual([])
    // $mount 落座、face 挂上：落座后重查 → 标终态 + 注册四面（真机判例形态）
    facePresent = true
    resolveMount()
    await Promise.resolve()
    await Promise.resolve()
    expect(slots.registered).toHaveLength(4)
    expect(locale.namespaces).toContain(FORGE_KNOWLEDGE_LOCALE_NS)
    expect(
      (globalThis as Record<string, unknown>)[
        FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY
      ],
    ).toBe(true)
  })

  it('mount resolve 后 face 仍缺席 → 零注册且 warn 一条（「面缺席时面板不挂」判据保留）', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const slots = fakeSlots()
    const locale = fakeLocale()
    const mixins: Array<(fiberCtx: unknown) => unknown> = []
    const rec = {
      slots,
      locale,
      reflect: {
        get: (key: string) =>
          key === 'remote' ? { $mount: async () => undefined } : undefined,
      },
      inject: (
        deps: readonly string[],
        mixin: (fiberCtx: unknown) => unknown,
      ): unknown => {
        mixins.push(mixin)
        return undefined
      },
    }
    knowledgeClient.apply(rec)
    mixins[0]!({})
    await Promise.resolve()
    await Promise.resolve()
    expect(slots.registered).toEqual([])
    expect(locale.namespaces).toEqual([])
    expect(
      warn.mock.calls
        .map((c) => String(c[0]))
        .filter((line) => line.includes('remote.forgeKnowledge 面缺席')),
    ).toHaveLength(1)
    expect(
      (globalThis as Record<string, unknown>)[
        FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY
      ],
    ).toBe(true)
  })

  it('缺 remote 服务的 ctx：$mount 缺席诚实降级，inject 子 fiber 照开；面缺席 → 零注册（面板不挂）', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const slots = fakeSlots()
    const locale = fakeLocale()
    const mixins: Array<(fiberCtx: unknown) => unknown> = []
    const rec = {
      slots,
      locale,
      reflect: { get: () => undefined },
      inject: (
        deps: readonly string[],
        mixin: (c: unknown) => unknown,
      ): unknown => {
        mixins.push(mixin)
        return undefined
      },
    }
    expect(knowledgeClient.apply(rec)).toBeUndefined()
    expect(warn.mock.calls.map((c) => String(c[0]))).toContainEqual(
      expect.stringContaining('ctx.remote.$mount absent'),
    )
    // 无 namespace 的宿主形态（mount 空转）：激活回调等 mount 终态重查后零注册
    mixins[0]!({})
    await Promise.resolve()
    await Promise.resolve()
    expect(slots.registered).toEqual([])
    expect(locale.namespaces).toEqual([])
    expect(
      warn.mock.calls
        .map((c) => String(c[0]))
        .some((line) => line.includes('remote.forgeKnowledge 面缺席')),
    ).toBe(true)
  })

  it('面缺席的 ctx：取面缝调用期诚实降级（typed Error 抛出，不静默不炸壳）', async () => {
    const g = globalThis as Record<string, unknown>
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    // 无缝无锚：mount 终态已翻（真缺席），调用期 typed Error + warn diag
    g[FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY] = true
    try {
      const client = createKnowledgeRpcClient()
      await expect(client.knowledge.browse('p1')).rejects.toThrow(
        /面缺席.*forgeKnowledge\.browse/s,
      )
      expect(warn).toHaveBeenCalled()
    } finally {
      delete g[FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY]
    }
  })

  it('二次 mount 前锚复位（resetKnowledgeRemoteMountSettled）：终态 + FACE 锚清除、竞速窗口重开（面缺席诊断静默）、等待者等新代际 mark 唤醒', async () => {
    const g = globalThis as Record<string, unknown>
    delete g[FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY]
    delete g[FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY]
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      // 上一代际：终态已翻 + FACE 锚在场（mark + install 同型写入器）
      g[FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY] = true
      installKnowledgeRemoteFace(
        () => undefined,
        () => {},
      )
      // 二次 $mount 前复位：双锚清除，竞速窗口重开
      resetKnowledgeRemoteMountSettled()
      expect(g[FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY]).toBeUndefined()
      expect(g[FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY]).toBeUndefined()
      expect(knowledgeRemoteMountSettled()).toBe(false)
      // 竞速窗口内的面缺席：typed Error 照抛，console 静默（warn 零调用）
      const client = createKnowledgeRpcClient()
      await expect(client.knowledge.browse('p1')).rejects.toThrow(
        /面缺席.*forgeKnowledge\.browse/s,
      )
      expect(warn).not.toHaveBeenCalled()
      // error 相位常驻等待者：reset 后挂起的 waitForNext 不即刻 resolve（已落座不空转的
      // 反向钉——纯等下一次 mark），新代际落座 mark 发布才唤醒
      let woken = false
      const pending = waitForNextKnowledgeRemoteMountSettled().then(() => {
        woken = true
      })
      await Promise.resolve()
      expect(woken).toBe(false)
      installKnowledgeRemoteFace(
        () => undefined,
        () => {},
      )
      markKnowledgeRemoteMountSettled()
      await pending
      expect(woken).toBe(true)
    } finally {
      delete g[FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY]
      delete g[FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY]
    }
  })

  it('消费面首拉竞速（useForgeProjects）：mount 未落座的首拉失败保持 loading，落座后重取一次翻 ready', async () => {
    const g = globalThis as Record<string, unknown>
    delete g[FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY]
    delete g[FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY]
    try {
      let attempts = 0
      const row: KnowledgeNamespace = {
        id: 'ns1',
        name: 'NS 1',
        workspaceDir: 'Z:\\ws\\ns1',
        workspaceId: 'ws-1',
        kind: 'dsh-workspace',
      }
      // 时序替身（hero-worktree-picker.test 同形）：listNamespaces 首次 = 面缺席 throw
      // （mount 前竞速窗口）；其后 = 单行。锚缺席即竞速窗口——与真身 face 缺席失败同象。
      const client: KnowledgeRpcClient = {
        knowledge: {
          browse: () => Promise.reject(new Error('unused in test')),
          listEntries: () => Promise.reject(new Error('unused in test')),
          entryDetail: () => Promise.reject(new Error('unused in test')),
          heat: () => Promise.reject(new Error('unused in test')),
          sessionRecall: () => Promise.reject(new Error('unused in test')),
          entryAction: () => Promise.reject(new Error('unused in test')),
          recallFeedback: () => Promise.reject(new Error('unused in test')),
        },
        namespaces: {
          listNamespaces: async () => {
            attempts++
            if (!knowledgeRemoteMountSettled())
              throw new Error(
                'dsh-forge knowledge client: 官方 forge remote 面缺席（forgeKnowledge.listNamespaces）',
              )
            return [row]
          },
          getNamespace: () => Promise.reject(new Error('unused in test')),
        },
      }
      const makeClient: RpcClientFactory = () => client
      const container = document.createElement('div')
      document.body.append(container)
      const root = createRoot(container)
      let phase: 'loading' | 'ready' | 'error' = 'loading'
      function Probe(): null {
        const [state] = useForgeProjects(undefined, makeClient)
        phase = state.phase
        return null
      }
      await act(async () => {
        root.render(createElement(Probe))
        await new Promise((r) => setTimeout(r, 0))
      })
      // 竞速窗口：首拉失败不进 error 相位，loading 照常；期间恰一次调用（等待落座挂起）
      expect(phase).toBe('loading')
      expect(attempts).toBe(1)
      // 落座：缝装配 + 终态同点发布 → 常驻 effect 重取一次 → ready
      await act(async () => {
        installKnowledgeRemoteFace(
          () => undefined,
          () => {},
        )
        markKnowledgeRemoteMountSettled()
        await new Promise((r) => setTimeout(r, 0))
      })
      expect(phase).toBe('ready')
      expect(attempts).toBe(2)
      await act(async () => {
        root.unmount()
      })
    } finally {
      delete g[FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY]
      delete g[FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY]
    }
  })
})
