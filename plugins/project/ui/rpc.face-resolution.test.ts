// forge remote face 解析回归钉（bug e1662696——真机宿主侧 registered 正常而 client
// 反复「官方 forge remote 面缺席」）：用真实 cordis 复刻官方 client runtime 握手面——
// remote 服务 + $mount 异步挂 namespace（remote.<ns> Service，dsh-api-gateway client.js
// createNamespace 同型），走 ui/index.ts apply 期同一解析缝安装路径，钉住 face 解析。
import { describe, expect, it, afterEach } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import type { ClientRemote } from '@deepseek-ai/dsh-api-remotes/client'
import type { ConfigForms } from '@deepseek-ai/dsh-client-ui-settings/client'
import { forgePageScopeOf } from '@dsh-forge/lib-ui/rpc-core'
import {
  createForgeRpcClient,
  FORGE_REMOTE_FACE_ANCHOR_KEY,
  FORGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY,
  forgeFaceOf,
  installForgeRemoteFace,
} from './rpc.js'
import { apply } from './index.js'

const NAMESPACES = [
  'forgeProjects',
  'forgeFs',
  'forgeBugs',
  'forgeWorktree',
] as const

/** 官方 ClientRemoteService 手写同型（$mount 异步建 namespace 子 Service） */
class FakeClientRemote extends Service {
  constructor(ctx: Context) {
    super(ctx, 'remote')
  }
  async $mount(): Promise<() => Promise<void>> {
    await new Promise((r) => setTimeout(r, 0))
    for (const ns of NAMESPACES) {
      this.ctx.plugin({
        name: `remote.${ns}`,
        apply: (scope: Context) => {
          const svc = new NamedService(scope, `remote.${ns}`)
          // 官方 RemoteNamespaceService.installDirect 同型：方法 = getter 函数属性
          Object.defineProperty(svc, 'list', {
            configurable: true,
            enumerable: true,
            get() {
              return async () => ({ ok: true, value: [{ id: 'p1' }] })
            },
          })
          Object.defineProperty(svc, 'listDir', {
            configurable: true,
            enumerable: true,
            get() {
              return async () => ({
                ok: true,
                value: { path: '/', parentPath: null, entries: [] },
              })
            },
          })
        },
      })
    }
    return async () => {}
  }
}

class NamedService extends Service {
  constructor(ctx: Context, name: string) {
    super(ctx, name)
  }
}

const pageScope = forgePageScopeOf()

afterEach(() => {
  delete pageScope[FORGE_REMOTE_FACE_ANCHOR_KEY]
})

function hostGet(name: 'remote'): Pick<ClientRemote, '$mount'> | undefined
function hostGet(name: 'configForms'): Pick<ConfigForms, 'get'> | undefined
function hostGet(
  name: string,
):
  | Pick<ClientRemote, '$mount'>
  | Pick<ConfigForms, 'get'>
  | undefined {
  if (name === 'remote')
    return { $mount: async () => async (): Promise<void> => undefined }
  return undefined
}

describe('forge remote face 解析（真实 cordis 握手面回归钉）', () => {
  it('remote 服务 + $mount 异步挂 namespace → inject 子 fiber 激活解析缝 → list 走通', async () => {
    const ctx = new Context()
    // 宿主侧同型：namespace 控制器 Service（host 半真身——本测试只钉 client 解析缝，
    // 用 FakeClientRemote 直挂投影模拟 gateway 遥控面）
    new FakeClientRemote(ctx)
    // ── ui/index.ts apply 期同一安装路径（逐字镜像）──
    const remote = ctx.reflect.get('remote') as
      | Pick<ClientRemote, '$mount'>
      | undefined
    expect(typeof remote?.$mount).toBe('function')
    const mountP = Promise.resolve(
      remote!.$mount({ package: 'test', descriptors: [] }),
    )
    // 真机时序同型：inject 先开（$mount 未完成），namespace 服务后到——钉握手时序
    let installed = false
    ctx.inject(
      ['remote', ...NAMESPACES.map((ns) => `remote.${ns}`)],
      (fiberCtx) => {
        installForgeRemoteFace(
          () => forgeFaceOf(fiberCtx),
          () => {},
        )
        installed = true
        return undefined
      },
    )
    await mountP
    await new Promise((r) => setTimeout(r, 10))
    expect(installed).toBe(true)
    const client = createForgeRpcClient()
    const rows = await client.projects.list()
    expect(rows).toEqual([{ id: 'p1' }])
  })

  it('mount 终态 = 缝装配时点（$mount resolve 早于 inject 激活的微任务隙——终态不早翻，bug 05c726ae 残留竞速钉）', async () => {
    delete pageScope[FORGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY]
    delete pageScope[FORGE_REMOTE_FACE_ANCHOR_KEY]
    try {
      const mixins: ((fiberCtx: Context) => void)[] = []
      const fakeCtx = Object.assign(new Context(), {
        get: hostGet,
        inject(
          deps: readonly string[],
          mixin: (fiberCtx: Context) => void,
        ): undefined {
          mixins.push(mixin)
          return undefined
        },
      })
      apply(fakeCtx)
      await Promise.resolve()
      await Promise.resolve()
      // $mount 已 resolve（mounted 日志时点）而 inject 子 fiber 未激活：终态锚必须未翻——
      // 早翻会让消费方「落座后重取一次」在解析缝装配前落空（侧栏首拉被钉 error 相位）
      expect(pageScope[FORGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY]).toBeUndefined()
      mixins[0]!(new Context()) // inject 激活：缝装配 + 终态标记同点发布
      expect(pageScope[FORGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY]).toBe(true)
    } finally {
      delete pageScope[FORGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY]
      delete pageScope[FORGE_REMOTE_FACE_ANCHOR_KEY]
    }
  })
})
