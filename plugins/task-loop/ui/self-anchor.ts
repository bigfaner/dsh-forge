// 概览锚自解析缝：官方 sessions 账本快照（retainedBy.mainView 活跃判读——lib/ui
// active-session 单源）→ workspaces 归属快照行 path → forgeWorktree.resolve 归属裁决
// → 项目 uuid 直投 forgeTasks（host 半解析归属键）。解析链纯异步函数，唯一数据源 =
// 注入缝；任一环缺席/漂移/抛错 = undefined（消费方维持「无任务数据」降级呈现不报错）；
// 服务逐调用现查不缓存（AGENTS 1.6）。
// sessions/workspaces 双通道取法（对齐 project 正典）：apply 期 ctx.inject 子 fiber
// 声明具名服务边（正门——跨 realm reflect 拿不到顶层实现判例），fiber 激活时装本缝；
// reflect 通道保留为回退（子 fiber 停驻/宿主无 inject 缝形态）。
import { useEffect, useState } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import { activeSessionIdOf } from '@dsh-forge/lib-ui/active-session'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type {
  IWorkspaces,
  WorkspaceSnapshot,
} from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { createForgeRpcClient } from './rpc.js'
import type { ClientFiberCtxFace } from './official-seams.js'

// ── sessions/workspaces 服务缝持有位（apply 期 inject 子 fiber 安装；读取点现查） ──

/** 已激活子 fiber 的服务快照持有位（模块级单例——本插件每宿主一 fiber；fiber 撤销 = 置空） */
let fiberServices: ClientFiberCtxFace | undefined

/** inject 子纤维激活回调产物安装（apply 期调用一次——持有 fiber ctx 引用，服务读取
 *  延后到消费点并带 try/catch；fiber 撤销后的读取抛错由 selfAnchorSourceOf 收口） */
export function installSelfAnchorFiber(
  fiberCtx: ClientFiberCtxFace | Context | undefined,
): void {
  fiberServices = fiberCtx as ClientFiberCtxFace | undefined
}

/** 服务取用双通道归一：inject 正门持有位优先，reflect 回退（调用点现查不缓存） */
export function selfAnchorSourceOf<K extends 'sessions' | 'workspaces'>(
  name: K,
  fallback: ClientFiberCtxFace[K] | undefined,
): ClientFiberCtxFace[K] | undefined {
  try {
    const primary = fiberServices?.[name]
    if (primary !== undefined && primary !== null) return primary
  } catch {
    // fiber 撤销后属性读取抛错 = 退回退通道
  }
  return fallback
}

/** 缺省归属解析缝（project anchor-resolver 正典同型）：工作区原路径 → forgeWorktree.resolve
 *  批量通路（单路径调用，宿主半归一裁决）→ 归属项目 uuid；未注册 = undefined。 */
export function defaultSelfAnchorResolver(): SelfAnchorServices['resolveProjectId'] {
  return async (path) => {
    const result = await createForgeRpcClient().worktree.resolve({
      paths: [path],
    })
    return result.resolved[0]?.projectId
  }
}

/** 自解析服务缝（dock-tabs-face inject 递达——惰性现查闭包，apply 点不缓存实例） */
export interface SelfAnchorServices {
  /** 官方 sessions 服务（list store 本体：getSnapshot + subscribe） */
  readonly sessionsList: () => ClientFiberCtxFace['sessions'] | undefined
  /** 官方 workspaces 服务（list store 本体——同上） */
  readonly workspacesList: () => ClientFiberCtxFace['workspaces'] | undefined
  /** 归属解析缝：工作区原路径 → 归属项目 id（未注册/未解析 = undefined） */
  readonly resolveProjectId: (path: string) => Promise<string | undefined>
}

/** workspaces 快照读取（getSnapshot——缺席/抛错 = undefined fail-soft） */
function workspacesSnapshotOf(
  service: WorkspacesServiceOf | undefined,
): WorkspaceSnapshot | undefined {
  if (service === undefined) return undefined
  try {
    return service.list.getSnapshot()
  } catch {
    return undefined
  }
}

type WorkspacesServiceOf = NonNullable<ClientFiberCtxFace['workspaces']>

/** store 订阅缝（抛错 = undefined——快照源漂移期退挂载期单次解析） */
function subscribeStore(
  store: ISessions['list'] | IWorkspaces['list'] | undefined,
  listener: () => void,
): (() => void) | undefined {
  try {
    return store?.subscribe(listener)
  } catch {
    return undefined
  }
}

/** 归属行 path 窄读（items 行 sessionIds 含活跃会话——漂移/零绑定 = undefined） */
export function anchorWorkspacePathOf(
  service: WorkspacesServiceOf | undefined,
  sessionId: string,
): string | undefined {
  const snapshot = workspacesSnapshotOf(service)
  if (snapshot === undefined) return undefined
  const home = snapshot.items.find(
    (row) => row.sessionIds.includes(sessionId as SessionId) && row.path !== '',
  )
  const path = home?.path
  return path !== undefined && path !== '' ? path : undefined
}

/** 自解析纯函数（hook 径与单测共面）：活跃会话 → workspace path → 归属项目 id */
export async function resolveSelfAnchor(
  services: SelfAnchorServices,
): Promise<string | undefined> {
  const sessionId = activeSessionIdOf(services.sessionsList()?.list)
  if (sessionId === undefined) return undefined
  const path = anchorWorkspacePathOf(services.workspacesList(), sessionId)
  if (path === undefined) return undefined
  return (await services.resolveProjectId(path)) ?? undefined
}

/** 概览锚自解析 hook：快照源订阅驱动重解析；任一环失败维持 undefined（不覆盖桥锚） */
export function useSelfAnchorProjectId(
  services: SelfAnchorServices | undefined,
): string | undefined {
  const [projectId, setProjectId] = useState<string | undefined>(undefined)
  useEffect(() => {
    if (services === undefined) return
    let alive = true
    const compute = (): void => {
      void resolveSelfAnchor(services)
        .then((next) => {
          if (!alive) return
          // 诊断留痕（client 束豁免面——AGENTS §7 失败路径可观测）：未解析 = 三环缺席
          // （活跃会话/归属行/归属裁决），不静默；解析成功 = info 里程碑。
          if (next === undefined)
            console.info(
              '[dsh-forge/task-loop] overview self-anchor 未解析（活跃会话/归属行/归属裁决环缺席）',
            )
          else
            console.info(
              `[dsh-forge/task-loop] overview self-anchor 已解析 projectId=${next}`,
            )
          setProjectId(next)
        })
        .catch((cause) => {
          if (!alive) return
          console.warn(
            '[dsh-forge/task-loop] overview self-anchor 解析失败——降级无任务数据',
            cause,
          )
          setProjectId(undefined)
        })
    }
    compute()
    const sessionsSource = services.sessionsList()?.list
    const workspacesSource = services.workspacesList()?.list
    const unsubscribes = [
      subscribeStore(sessionsSource, compute),
      subscribeStore(workspacesSource, compute),
    ]
    return () => {
      alive = false
      for (const unsubscribe of unsubscribes) unsubscribe?.()
    }
  }, [services])
  return projectId
}
