// forge remote face 跨 bundle 单例缝（bug 837a70fc——1.38 回归钉）：rpc.ts 的解析缝是
// 模块级状态，页面同时存在两份 rpc 模块实例（plugins/project bundle + 壳 bundle 内联
// 副本），壳侧副本从不调用 installForgeRemoteFace → resolver 恒缺席反复诚实降级。
// 收口 = installForgeRemoteFace 发布页内全局锚（KEY 契约 `__dshForgeRemoteFace`——
// open-workspace-face-install/worktree-switch-gate-install 双注先例同型），缺本地缝的
// 副本回退读锚。本文件以独立模块实例模拟壳侧副本：仅写锚、零本地 install。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { forgePageScopeOf } from '@dsh-forge/lib-ui/rpc-core'
import type { ForgeNamespace } from '@dsh-forge/lib-ui/forge-remote-namespaces'
import {
  createForgeRpcClient,
  FORGE_REMOTE_FACE_ANCHOR_KEY,
  type ForgeRemoteFace,
} from './rpc.js'
import {
  forgeFaceStub,
  gatewayHolderStub,
  namespaceFaceStub,
  namespacesMapStub,
  namespacesObjectStub,
  stubFaceFromTable,
} from '../tests/support/rpc-face-stubs.js'

const NAMESPACES: readonly ForgeNamespace[] = [
  'forgeProjects',
  'forgeFs',
  'forgeBugs',
  'forgeWorktree',
]

const pageScope = forgePageScopeOf()

afterEach(() => {
  delete pageScope[FORGE_REMOTE_FACE_ANCHOR_KEY]
})

describe('forge remote face 页内锚（跨 bundle 副本回退读锚）', () => {
  it('壳侧副本形态：本地零 install、仅页内锚在场 → projects.list 走锚回数据', async () => {
    const list = vi.fn(async () => ({ ok: true, value: [{ id: 'p1' }] }))
    pageScope[FORGE_REMOTE_FACE_ANCHOR_KEY] = {
      resolver: () =>
        stubFaceFromTable(
          { 'forgeProjects.list': (...args) => list(...(args as [])) },
          NAMESPACES,
        ),
      diag: () => {},
    }
    const rows = await createForgeRpcClient().projects.list()
    expect(rows).toEqual([{ id: 'p1' }])
    expect(list).toHaveBeenCalledWith()
  })

  it('官方 face 形状（namespaces Map<string,{service}>）→ projects.list 走锚回数据（bug bead3e88 回归钉）', async () => {
    const list = vi.fn(async () => ({ ok: true, value: [{ id: 'p1' }] }))
    const entries = new Map(
      NAMESPACES.map((ns) => [
        ns,
        {
          service: namespaceFaceStub({
            list: (...args) => list(...(args as [])),
          }),
        },
      ]),
    )
    pageScope[FORGE_REMOTE_FACE_ANCHOR_KEY] = {
      resolver: () => gatewayHolderStub(namespacesMapStub(entries)),
      diag: () => {},
    }
    const rows = await createForgeRpcClient().projects.list()
    expect(rows).toEqual([{ id: 'p1' }])
    expect(list).toHaveBeenCalledWith()
  })

  it('namespaces 纯对象形状（Map 缺席回退）→ projects.list 走锚回数据', async () => {
    const list = vi.fn(async () => ({ ok: true, value: [{ id: 'p2' }] }))
    const namespaces = namespacesObjectStub(
      forgeFaceStub({
        forgeProjects: namespaceFaceStub({
          list: (...args) => list(...(args as [])),
        }),
      }),
    )
    pageScope[FORGE_REMOTE_FACE_ANCHOR_KEY] = {
      resolver: () => gatewayHolderStub(namespaces),
      diag: () => {},
    }
    const rows = await createForgeRpcClient().projects.list()
    expect(rows).toEqual([{ id: 'p2' }])
  })

  it('锚缺席降级也走锚 diag（壳副本自身 console 无前缀污染——诊断单门）', async () => {
    const diag = vi.fn()
    pageScope[FORGE_REMOTE_FACE_ANCHOR_KEY] = {
      resolver: (): ForgeRemoteFace | undefined => undefined,
      diag,
    }
    await expect(createForgeRpcClient().projects.list()).rejects.toThrow(
      '官方 forge remote 面缺席',
    )
    expect(diag).toHaveBeenCalledWith(expect.stringContaining('通道不可用'))
  })
})
