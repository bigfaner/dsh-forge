// 1.42 随 knowledge 族注册面自 apps/web 平移本包（装配缝归插件域，AGENTS §1.3）。
// 项目台账加载（定位：业务——原 AC2 项目树读 forge:projects/list）。
// knowledge-typert-data-path：projects 族随 rpc-channels 七族瘦身退役——数据源改
// namespaces.listNamespaces（命名空间 = 知识库归属单位，spec 命名空间口径）。
// 相位机：loading（首拉/重试）→ ready | error（fail-soft：RPC 面任一失败都不炸壳，
// 错误条相位由面板呈现）。
// 刷新锚 = workspace 归属快照身份变化（注册/删除 workspace 会改变快照对象身份）——挂项目
// 后自动对齐，无需 2.10 额外接线；台账为应用侧数据（SC2 零副本纪律只约 dsh 账本面）。
// 消费面窄化注记：KnowledgeNamespace 行仅 {id, kind}——锚推导行的 workspaceId/name 投影
// 与消费点逐处改接归任务 10（消费点改接）。
import { useCallback, useEffect, useState } from 'react'
import { createKnowledgeRpcClient, type KnowledgeNamespace } from './rpc.js'
import type { RpcClientFactory } from './rpc-channels.js'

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
 * 拉取 namespace 台账（mount + refreshKey 变化 + 显式重试 + 静默重拉）。
 * @param refreshKey - 刷新锚（workspace 归属快照对象——身份变化即重拉）
 * @param makeClient - RPC client 构造器（缺省 = createKnowledgeRpcClient 真身；注入 = 显式 props）
 */
export function useForgeProjects(
  refreshKey: unknown,
  makeClient: RpcClientFactory = createKnowledgeRpcClient,
): readonly [ProjectsPhase, () => void, () => void] {
  const [state, setState] = useState<ProjectsPhase>({ phase: 'loading' })
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    let alive = true
    void fetchProjectsPhase(makeClient).then((next) => {
      if (alive) setState(next)
    })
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
