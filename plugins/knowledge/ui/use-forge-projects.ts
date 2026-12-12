// 1.42 随 knowledge 族注册面自 apps/web 平移本包（装配缝归插件域，AGENTS §1.3）。
// 项目台账加载（定位：业务——原 AC2 项目树读 forge:projects/list）。
// knowledge-typert-data-path：projects 族随 rpc-channels 七族瘦身退役——数据源改
// namespaces.listNamespaces（命名空间 = 知识库归属单位，spec 命名空间口径）；行名取
// `name`、行 id 取 `id`、工作区匹配比对 `workspaceId`（KnowledgeNamespace 全形）。
// 相位机：loading（首拉/重试）→ ready | error（fail-soft：RPC 面任一失败都不炸壳，
// 错误条相位由面板呈现）。
// 首拉竞速（mount 终态锚，project workspaces-snapshot 同型）：contribution mount 未落座
// 期的首拉失败不算错误——保持 loading，落座后重取一次；error 相位常驻订阅 mount 终态
// 再发布（插件重载新代际落座即自动重取，不滞留跨代际）。
// 刷新锚 = workspace 归属快照身份变化（注册/删除 workspace 会改变快照对象身份）——挂项目
// 后自动对齐，无需 2.10 额外接线；台账为应用侧数据（SC2 零副本纪律只约 dsh 账本面）。
import { useCallback, useEffect, useState } from 'react'
import {
  createKnowledgeRpcClient,
  knowledgeRemoteMountSettled,
  waitForKnowledgeRemoteMountSettled,
  waitForNextKnowledgeRemoteMountSettled,
  type KnowledgeNamespace,
} from './rpc.js'
import type { RpcClientFactory } from './rpc.js'
import type { LedgerWorkspacesSnapshot } from '@dsh-forge/lib-ui/kit-types'

/** 项目台账相位 */
export type ProjectsPhase =
  | { readonly phase: 'loading' }
  | {
      readonly phase: 'ready'
      readonly namespaces: readonly KnowledgeNamespace[]
    }
  | { readonly phase: 'error'; readonly message: string }

/**
 * 单次拉取的相位映射（纯异步面——错误归一为 error 相位，永不 reject）。
 * @param makeClient - RPC client 构造器（typed error/面缺席统一收敛于此）
 */
export async function fetchProjectsPhase(
  makeClient: RpcClientFactory,
): Promise<ProjectsPhase> {
  try {
    const namespaces = await makeClient().namespaces.listNamespaces()
    return { phase: 'ready', namespaces }
  } catch (error) {
    return {
      phase: 'error',
      message: error instanceof Error ? error.message : String(error),
    }
  }
}

/**
 * 拉取 namespace 台账（mount + refreshKey 变化 + 显式重试 + 静默重拉；remote
 * contribution 未落座期的首拉失败不算错误——保持 loading，落座后重取一次；error 相位
 * 常驻订阅 mount 终态再发布——插件重载新代际落座即自动重取，不滞留跨代际）。
 * @param refreshKey - 刷新锚（workspace 归属快照对象——身份变化即重拉）
 * @param makeClient - RPC client 构造器（缺省 = createKnowledgeRpcClient 真身；注入 = 显式 props）
 */
export function useForgeProjects(
  refreshKey: LedgerWorkspacesSnapshot | null | undefined,
  makeClient: RpcClientFactory = createKnowledgeRpcClient,
): readonly [ProjectsPhase, () => void, () => void] {
  const [state, setState] = useState<ProjectsPhase>({ phase: 'loading' })
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    let alive = true
    void (async () => {
      let next = await fetchProjectsPhase(makeClient)
      // 装配时序竞速窗口（插件重载后消费面先于 remote $mount 落座首拉必失败）：mount
      // 未落座的失败保持 loading 相位，等落座后重取一次（waitForKnowledgeRemoteMountSettled
      // ——订阅页内 mount 终态锚，禁自造轮询）；落座后的失败 = 真不可用，照常 error 相位。
      if (next.phase === 'error' && !knowledgeRemoteMountSettled()) {
        await waitForKnowledgeRemoteMountSettled()
        if (!alive) return
        next = await fetchProjectsPhase(makeClient)
      }
      if (alive) setState(next)
      // 代际重取常驻等待者（bug 05c726ae 残留二同款）：插件热重载 reset + $mount 后新代际
      // 落座会再发布一次 mount 终态，而本 effect 依赖（nonce/refreshKey/makeClient）不随
      // 代际变化——error 相位若无等待者即滞留跨代际。error 下常驻订阅：每次终态再发布即
      // 重取，成功翻 ready，仍失败刷新 error 并继续等下一代际（纯事件驱动零轮询；ready
      // 相位不挂等待者，刷新锚照常承接）。
      while (alive && next.phase === 'error') {
        await waitForNextKnowledgeRemoteMountSettled()
        if (!alive) return
        next = await fetchProjectsPhase(makeClient)
        if (!alive) return
        setState(next)
      }
    })()
    return () => {
      alive = false
    }
  }, [nonce, refreshKey, makeClient])
  const retry = useCallback(() => {
    setState({ phase: 'loading' })
    setNonce((n) => n + 1)
  }, [])
  // 静默重拉（fix-24 ①）：nonce 递增但保留现行相位——弹层开合等高频面刷新不闪 loading
  // 骨架（应用侧行删除/归档不触发 workspace 快照锚，open 边沿重拉兜住陈旧面）
  const silentRefresh = useCallback(() => {
    setNonce((n) => n + 1)
  }, [])
  return [state, retry, silentRefresh] as const
}
