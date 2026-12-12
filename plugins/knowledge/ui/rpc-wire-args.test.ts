// knowledge RPC client 线上调用契约锚（bug 0d4b761f——真机判例）：官方 typert client face
// 按「方法描述符的业务参个数」校验实参——多传少参都在调用期抛
// 「expected N business argument(s) plus an optional AbortSignal, got M」。
// 既有单测经 stub face 不校验个数，漏掉了 listNamespaces 零参调用（服务端签名
// listNamespaces(q: Record<string, never>) 要求 1 个业务参）——真机上每一次调用都被拒，
// 面板恒无锚。本锚用「按描述符校验实参个数」的 face 复刻官方契约，逐方法钉实参形状。
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ForgeRemoteNamespaceFace } from '@dsh-forge/lib-ui/forge-remote-namespaces'
import { forgePageScopeOf } from '@dsh-forge/lib-ui/rpc-core'
import {
  FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY,
  FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY,
  installKnowledgeRemoteFace,
  resetKnowledgeRemoteMountSettled,
  markKnowledgeRemoteMountSettled,
  createKnowledgeRpcClient,
} from './rpc.js'

/** 服务端端点签名 → 业务参个数（host/assembly/typert-remotes.ts 九端点逐一对账） */
const BUSINESS_ARGS: Readonly<Record<string, number>> = {
  browse: 1,
  listEntries: 1,
  entryDetail: 1,
  heat: 1,
  sessionRecall: 1,
  entryAction: 1,
  recallFeedback: 1,
  listNamespaces: 1,
  getNamespace: 1,
}

type WireArg = object | string | AbortSignal

/** 按官方契约校验实参个数的 face——多传少参即抛（复刻 client api 报文） */
function strictFace(
  calls: { method: string; args: readonly WireArg[] }[],
): ForgeRemoteNamespaceFace {
  const face: Record<string, ForgeRemoteNamespaceFace[string]> = {}
  for (const [method, arity] of Object.entries(BUSINESS_ARGS)) {
    face[method] = (...args: WireArg[]) => {
      calls.push({ method, args })
      const business = args.filter((a) => !(a instanceof AbortSignal))
      if (business.length !== arity)
        throw new Error(
          `client api: forgeKnowledge/${method} expected ${String(arity)} business argument(s) plus an optional AbortSignal, got ${String(business.length)}`,
        )
      return Promise.resolve({ ok: true, value: [] })
    }
  }
  return face as ForgeRemoteNamespaceFace
}

describe('knowledge RPC client 线上调用契约（实参个数逐方法对账服务端签名）', () => {
  afterEach(() => {
    resetKnowledgeRemoteMountSettled()
    vi.restoreAllMocks()
  })

  it('九端点各传恰一个业务参；listNamespaces 传空对象（零参调用被官方 face 拒绝——真机判例）', async () => {
    const scope = forgePageScopeOf()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const calls: { method: string; args: readonly WireArg[] }[] = []
    installKnowledgeRemoteFace(
      () => ({ forgeKnowledge: strictFace(calls) }),
      () => {},
    )
    markKnowledgeRemoteMountSettled()
    const client = createKnowledgeRpcClient()

    await client.namespaces.listNamespaces()
    await client.namespaces.getNamespace('ns-1')
    await client.knowledge.browse('p-1')
    await client.knowledge.listEntries({ projectId: 'p-1' })
    await client.knowledge.entryDetail({ projectId: 'p-1', entryId: 1 })
    await client.knowledge.heat('p-1')
    await client.knowledge.sessionRecall({ projectId: 'p-1', sessionId: 's-1' })
    await client.knowledge.entryAction({
      projectId: 'p-1',
      action: 'confirm',
      entryIds: [1],
    })
    await client.knowledge.recallFeedback({
      projectId: 'p-1',
      action: 'row',
      rowId: 1,
      feedback: 0,
    })

    expect(calls.map((c) => c.method).sort()).toEqual(
      Object.keys(BUSINESS_ARGS).sort(),
    )
    expect(calls.find((c) => c.method === 'listNamespaces')?.args).toEqual([{}])
    expect(calls.find((c) => c.method === 'getNamespace')?.args).toEqual([
      { id: 'ns-1' },
    ])
    expect(
      calls.filter((c) => c.args.length !== 1),
      '每个端点恰传一个业务参对象',
    ).toEqual([])
    expect(warn, '全部调用成功——零降级告警').not.toHaveBeenCalled()
    delete scope[FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY]
    delete scope[FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY]
  })
})
