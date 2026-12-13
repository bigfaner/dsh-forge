// forgeFaceOf 形状归一单测（bug 145b3d3b 真根因钉——官方 gateway client 半 rc.2 形态 =
// ClientRemoteService：namespace 面物化为 remote.namespaces Map（entry {service}）+
// remote.<ns> 平铺 cordis 服务，ctx.remote 顶层无硬族属性；forgeFaceOf 旧形态只做顶层
// 五属性校验 → face 恒 undefined（fiber 已激活、锚已发布、resolver 恒 undefined）。
// 修复后归一取法复用 namespaceFaceOf 三形态回退（Map → namespaces 对象 → 顶层属性），
// 官方 web 舞台顶层形态（回归钉）与 electron dev Map 形态两界同源解析。
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  ForgeNamespace,
  ForgeRemoteFace,
  ForgeRemoteNamespaceFace,
} from '@dsh-forge/lib-ui/forge-remote-namespaces'
import {
  createForgeRpcClient,
  forgeFaceOf,
  installForgeRemoteFace,
  namespaceFaceOf,
} from './rpc.js'
import {
  echoNamespaceFaceStub,
  forgeFaceStub,
  gatewayHolderStub,
  namespaceFaceStub,
  namespacesMapStub,
  namespacesObjectStub,
  type NamespaceMethodTable,
} from '../tests/support/rpc-face-stubs.js'

const HARD_NS: readonly ForgeNamespace[] = [
  'forgeProjects',
  'forgeFs',
  'forgeBugs',
  'forgeWorktree',
]

const probeMethods = (): NamespaceMethodTable => ({
  probe: () => ({ ok: true, value: 'probe' }),
})

function hardFaces(
  overrides: Partial<Record<ForgeNamespace, ForgeRemoteNamespaceFace>> = {},
): Partial<Record<ForgeNamespace, ForgeRemoteNamespaceFace>> {
  const faces = Object.fromEntries(
    HARD_NS.map((ns) => [ns, namespaceFaceStub(probeMethods())]),
  ) as Partial<Record<ForgeNamespace, ForgeRemoteNamespaceFace>>
  return { ...faces, ...overrides }
}

/** 顶层属性形态（官方 web 舞台形态）——硬族对象直挂 remote，零 namespaces 容器键 */
function topLevelFace(
  overrides: Partial<Record<ForgeNamespace, ForgeRemoteNamespaceFace>> = {},
): ForgeRemoteFace {
  return forgeFaceStub(hardFaces(overrides))
}

/** 官方 gateway rc.2 ClientRemoteService 同构替身（electron dev 断点形态）：
 * namespaces Map 挂 entry {service}，顶层无硬族属性 */
function gatewayMapFace(
  optional: Partial<Record<ForgeNamespace, ForgeRemoteNamespaceFace>> = {},
): ForgeRemoteFace {
  const entries = new Map(
    Object.entries({ ...hardFaces(), ...optional }).map(
      ([ns, service]) => [ns as ForgeNamespace, { service }] as const,
    ),
  )
  return gatewayHolderStub(namespacesMapStub(entries))
}

describe('forgeFaceOf 形状归一（bug 145b3d3b）', () => {
  it('gateway rc.2 Map 形态（electron dev 断点）→ face 解析成功、硬族方法可达', () => {
    const face = forgeFaceOf({ remote: gatewayMapFace() })
    expect(face).toBeTypeOf('object')
    for (const ns of HARD_NS) {
      const service = namespaceFaceOf(face!, ns)
      expect(typeof service?.probe).toBe('function')
    }
  })

  it('顶层属性形态（官方 web 舞台）→ face 解析成功（回归钉）', () => {
    const face = forgeFaceOf({ remote: topLevelFace() })
    expect(face).toBeTypeOf('object')
    expect(typeof namespaceFaceOf(face!, 'forgeProjects')?.probe).toBe(
      'function',
    )
  })

  it('namespaces 普通对象形态（非 Map holder）→ face 解析成功', () => {
    const namespaces = namespacesObjectStub(topLevelFace())
    const face = forgeFaceOf({ remote: gatewayHolderStub(namespaces) })
    expect(face).toBeTypeOf('object')
    for (const ns of HARD_NS)
      expect(typeof namespaceFaceOf(face!, ns)?.probe).toBe('function')
  })

  it('缺一族（Map 形态）→ undefined 诚实降级', () => {
    const incomplete = Object.fromEntries(
      HARD_NS.filter((ns) => ns !== 'forgeBugs').map((ns) => [
        ns,
        namespaceFaceStub({}),
      ]),
    ) as Partial<Record<ForgeNamespace, ForgeRemoteNamespaceFace>>
    const entries = new Map(
      Object.entries(incomplete).map(
        ([ns, service]) => [ns as ForgeNamespace, { service }] as const,
      ),
    )
    expect(
      forgeFaceOf({ remote: gatewayHolderStub(namespacesMapStub(entries)) }),
    ).toBeUndefined()
  })

  it('缺一族（顶层形态）→ undefined（旧行为不变）', () => {
    const face = topLevelFace()
    const partial = forgeFaceStub({
      forgeProjects: namespaceFaceOf(face, 'forgeProjects'),
      forgeFs: namespaceFaceOf(face, 'forgeFs'),
      forgeWorktree: namespaceFaceOf(face, 'forgeWorktree'),
    })
    expect(forgeFaceOf({ remote: partial })).toBeUndefined()
  })

  it('forgeFeatures 缺席不门控 face（bug 05c726ae 回归钉——feature 域退役 namespace 永不 provide，四硬族在场即归一成立）', () => {
    // Map 形态：四硬族在场、forgeFeatures（已退役族）缺席 → face defined
    const face = forgeFaceOf({ remote: gatewayMapFace() })
    expect(face).toBeTypeOf('object')
    expect(typeof namespaceFaceOf(face!, 'forgeProjects')?.probe).toBe(
      'function',
    )
    expect(forgeFaceOf({ remote: topLevelFace() })).toBeTypeOf('object')
  })

  it('fiberCtx.remote 缺席/劣形 → undefined', () => {
    expect(forgeFaceOf({})).toBeUndefined()
    expect(forgeFaceOf({ remote: null })).toBeUndefined()
    expect(forgeFaceOf({ remote: 'str' })).toBeUndefined()
  })

  it('可选族缺席不阻断硬族门控（Map 形态，硬族在场 + 可选族全缺）→ face defined、归一面不含可选族', () => {
    const face = forgeFaceOf({ remote: gatewayMapFace() })
    expect(face).toBeTypeOf('object')
    expect(face!.forgeDirs).toBeUndefined()
    expect(face!.forgeSpecs).toBeUndefined()
  })

  it('可选族在场（Map 形态）→ 并入归一面且硬族不受影响', () => {
    const face = forgeFaceOf({
      remote: gatewayMapFace({
        forgeDirs: namespaceFaceStub({
          facts: () => ({ ok: true, value: [] }),
        }),
        forgeSpecs: namespaceFaceStub({
          list: () => ({ ok: true, value: [{ slug: 'a' }] }),
        }),
      }),
    })
    expect(face).toBeTypeOf('object')
    expect(typeof namespaceFaceOf(face!, 'forgeDirs')?.facts).toBe('function')
    expect(typeof namespaceFaceOf(face!, 'forgeSpecs')?.list).toBe('function')
    expect(typeof namespaceFaceOf(face!, 'forgeProjects')?.probe).toBe(
      'function',
    )
  })

  it('可选族顶层属性形态（官方 web 舞台可选族语境——评审 E②回归钉）→ 并入归一面且 namespaceFaceOf 可达', () => {
    const face = forgeFaceOf({
      remote: topLevelFace({
        forgeDirs: namespaceFaceStub({
          facts: () => ({ ok: true, value: [{ dir: 'docs' }] }),
        }),
        forgeSpecs: namespaceFaceStub({
          list: () => ({ ok: true, value: [{ slug: 'a' }] }),
        }),
      }),
    })
    expect(face).toBeTypeOf('object')
    expect(typeof namespaceFaceOf(face!, 'forgeDirs')?.facts).toBe('function')
    expect(typeof namespaceFaceOf(face!, 'forgeSpecs')?.list).toBe('function')
    expect(typeof namespaceFaceOf(face!, 'forgeProjects')?.probe).toBe(
      'function',
    )
  })
})

describe('生产装配形状全链回归（forgeFaceOf → installForgeRemoteFace → createForgeRpcClient）', () => {
  afterEach(() => {
    installForgeRemoteFace(() => undefined)
    vi.restoreAllMocks()
  })

  /** 官方 gateway 真机装配替身：Map 形 namespaces + 仅硬族在场（forgeSpecs/forgeDirs 缺席形态）；
   *  service 方法 = Proxy 万能应答（任意方法名 → RemoteResult ok 信封） */
  function productionFiberCtx(): ForgeRemoteFace {
    const entries = new Map(
      HARD_NS.map(
        (ns) => [ns, { service: echoNamespaceFaceStub(ns) }] as const,
      ),
    )
    return gatewayHolderStub(namespacesMapStub(entries))
  }

  function installProductionResolver(fiberCtx: ForgeRemoteFace): void {
    installForgeRemoteFace(() => forgeFaceOf({ remote: fiberCtx }))
  }

  it('硬族健全 + forgeSpecs 缺席 = face 归一成功、硬族调用不受阻、specs 通道 typed 缺席', async () => {
    const fiberCtx = productionFiberCtx()
    installProductionResolver(fiberCtx)
    const client = createForgeRpcClient()
    // 硬族调用不受阻（envelope ok → data 直透）
    await expect(client.projects.list()).resolves.toEqual({
      ns: 'forgeProjects',
      method: 'list',
      args: [],
    })
    // specs 通道 = typed 缺席（typed Error 抛出，非 undefined 静默）
    await expect(client.specs.list({ projectId: 'p' })).rejects.toThrow(
      /forgeSpecs\.list/,
    )
  })

  it('forgeSpecs/forgeDirs 在场 = 两通道可达', async () => {
    installProductionResolver(
      topLevelFace({
        forgeDirs: namespaceFaceStub({
          facts: () => ({ ok: true, value: [{ dir: 'docs' }] }),
        }),
        forgeSpecs: namespaceFaceStub({
          list: () => ({ ok: true, value: [{ slug: 'a' }] }),
        }),
      }),
    )
    const client = createForgeRpcClient()
    await expect(client.dirs.facts('p')).resolves.toEqual([{ dir: 'docs' }])
    await expect(client.specs.list({ projectId: 'p' })).resolves.toEqual([
      { slug: 'a' },
    ])
  })
})
