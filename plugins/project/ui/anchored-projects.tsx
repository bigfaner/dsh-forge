// 1.42 随 knowledge 族注册面自 apps/web 平移本包（装配缝归插件域，AGENTS §1.3）。
// 项目锚定装载共享 hook（定位：装配——fix-36 收敛：ShellHost / HeroWorkspacePicker /
// ConversationViews / KnowledgePanel 四装配面同型 15 行「快照 useState + 窄化 +
// useForgeProjects + 条件 WorkspacesAnchor」模式的单一来源）。
// 铁律口径：「视图同级互禁」只禁同级业务互引——本模块 = 公共下层（装配域共享面），
// 数据源 useForgeProjects 仍唯一（./workspaces-snapshot/use-forge-projects.js——Typert 正典）。
// knowledge-plugin-migration 1.4 正本归位：anchored-projects 链（project.db +
// workspaceRegistry 归属裁决）是 project 域职责，自 ui/knowledge/ 迁出正本归位本位；
// knowledge 插件侧消费 = 镜像窄面（plugins/knowledge/ui/anchored-projects.tsx——
// 镜像同步 pin：knowledge/ui/mirrors-pin.test.ts export 形状/内容 hash 对账）。
// kit 窄类型本地化：LedgerWorkspacesSnapshot 引 ./workspaces-snapshot/types.js 既有副本；
// KitSelectorHook 本地声明（knowledge shared/kit-types.ts 持下沉副本，pin 对账）。
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { normalizeFsPath } from '@dsh-forge/lib-path/path-key'
import type {
  WorktreeResolveRequest,
  WorktreeResolveResult,
} from '@dsh-forge/lib-api/dto/worktree'
import type { LedgerWorkspacesSnapshot } from './workspaces-snapshot/types.js'
import {
  useForgeProjects,
  type ProjectsPhase,
} from './workspaces-snapshot/use-forge-projects.js'
import { createForgeRpcClient } from './rpc.js'

/** kit 选择器钩子（官方 kit hook 形状——root 标准 props 递达面；可选 = 降级；knowledge shared/kit-types 镜像同型） */
export type KitSelectorHook = (selector: (state: never) => unknown) => unknown

/**
 * worktree.resolve 消费切片工厂窄类型（1.6 收窄——归属归并只消费 resolve 一法）：
 * knowledge/rpc-channels 真身与本包 ui/rpc Typert 真身（ForgeRpcClient.worktree.resolve）
 * 同为结构满足——消费方按数据通路显式选厂（sidebar 选 Typert 正典，官方宿主可达）。
 */
export type WorktreeResolveClientFactory = () => {
  readonly worktree: {
    resolve(q: WorktreeResolveRequest): Promise<WorktreeResolveResult>
  }
}

/**
 * workspace 归属快照窄判定（纯函数）：dsh 归属快照最小形状（items 数组）——非壳载体/
 * 形状漂移期按 null 降级（不炸壳；SC2：只读快照身份与归属查询，不落地行内容副本）。
 */
export function isWorkspacesSnapshot(
  value: unknown,
): value is LedgerWorkspacesSnapshot {
  return (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray((value as { items?: unknown }).items)
  )
}

/**
 * workspace 归属锚子件（快照只读上抛——SC2 零缓存零副本：装配侧仅持快照对象身份供
 * 重拉锚，不落地行内容派生副本；导出面 = 单测）。
 */
export function WorkspacesAnchor({
  hook,
  onChange,
}: {
  readonly hook: KitSelectorHook
  readonly onChange: (snap: unknown) => void
}): ReactNode {
  const snap = hook((s) => s)
  useEffect(() => {
    onChange(snap)
  }, [snap, onChange])
  return null
}

/**
 * 主视图会话纯读（官方口径）：byId 中 retainedBy.mainView > 0 的会话行 id（官方
 * ui-layout DocumentTitle / ui-workspace 同型 find——主视图唯一保留会话）；形状漂移/
 * 缺省 → null（fail-soft——非壳载体降级为无会话锚）。选择器返回原语（store 稳定面）。
 * 4.1 自 KnowledgePanel 迁入（锚定复用——ShellHost 概览上下文锚定与知识面板同源；
 * KnowledgePanel 再导出保持既有消费面零漂移）。
 */
export function readMainSessionId(hook: KitSelectorHook): string | null {
  return hook((s) => {
    const byId = (
      s as
        | {
            byId?: Record<
              string,
              { id?: string; retainedBy?: { mainView?: number } }
            >
          }
        | undefined
    )?.byId
    if (byId === undefined || typeof byId !== 'object') return null
    const current = Object.values(byId).find(
      (row) => (row?.retainedBy?.mainView ?? 0) > 0,
    )
    return current?.id ?? null
  }) as string | null
}

/**
 * 主视图会话锚子件（PanelInfoAnchor/WorkspacesAnchor 同形制——fix-33 ⑤ 钩子形制：
 * 可选 kit hook 经子件无条件调用，效应上抛宿主状态；SSR 首帧保持 null 缺省，效应驱动
 * 更新归 e2e）。导出面 = 单测（4.1 迁入，KnowledgePanel 再导出）。
 */
export function MainSessionAnchor({
  hook,
  onChange,
}: {
  readonly hook: KitSelectorHook
  readonly onChange: (sessionId: string | null) => void
}): ReactNode {
  const sessionId = readMainSessionId(hook)
  useEffect(() => {
    onChange(sessionId)
  }, [sessionId, onChange])
  return null
}

/** useAnchoredProjects 输出（相位 + 快照 + 双刷新动作 + 条件锚子件） */
export interface AnchoredProjects {
  /** 项目列表相位（useForgeProjects 直通——ready 相位消费方自行窄化） */
  readonly projects: ProjectsPhase
  /** workspace 归属快照（窄化后——项目锚推导输入：projectAnchorOf 的 workspaces 面） */
  readonly workspaces: LedgerWorkspacesSnapshot | null
  /** 显式重试（错误相位复位重拉——闪骨架） */
  readonly retry: () => void
  /** 静默重拉（保留现行相位不闪骨架——高频开合面刷新） */
  readonly silentRefresh: () => void
  /** 条件锚子件（kit hook 在场才挂载；缺席 = null——钩子于子件内无条件调用，规则合规） */
  readonly anchor: ReactNode
}

/**
 * 项目锚定装载（共享 hook）：workspace 归属快照（重拉锚 + 锚推导输入）+
 * forge:projects/list 相位一体。快照上抛窄化（形状漂移/非壳载体 → null 降级）与刷新锚
 * 口径与本模块迁移前四装配面逐字同型——行为零变化（fix-36 纯收敛）。
 */
export function useAnchoredProjects(
  useWorkspaces?: KitSelectorHook,
): AnchoredProjects {
  const [workspacesSnap, setWorkspacesSnap] =
    useState<LedgerWorkspacesSnapshot | null>(null)
  const [projects, retry, silentRefresh] = useForgeProjects(workspacesSnap)
  const handleWorkspacesSnap = useCallback((snap: unknown) => {
    setWorkspacesSnap(isWorkspacesSnapshot(snap) ? snap : null)
  }, [])
  const anchor =
    useWorkspaces === undefined ? null : (
      <WorkspacesAnchor hook={useWorkspaces} onChange={handleWorkspacesSnap} />
    )
  return { projects, workspaces: workspacesSnap, retry, silentRefresh, anchor }
}

/**
 * 工作区归属解析（纯异步转换——bug 52fc94db 后续管线可测化）：路径集 → forge:worktree/resolve
 * 批量通道 → 归一工作区路径 → projectId 映射。未解析路径（非 git/未注册）不出现在结果
 * （host 侧归档行跳过同语义）；空路径集零 RPC 短路；通道故障原样上抛（hook 径 catch 降级）。
 */
export async function resolveWorkspaceProjectMap(
  paths: readonly string[],
  makeClient: WorktreeResolveClientFactory,
): Promise<ReadonlyMap<string, string>> {
  if (paths.length === 0) return new Map()
  const result = await makeClient().worktree.resolve({ paths })
  const next = new Map<string, string>()
  for (const entry of result.resolved)
    next.set(normalizeFsPath(entry.path), entry.projectId)
  return next
}

/**
 * 工作区归属映射（bug 52fc94db 收敛单源——ForgeSidebarSlot 既有 effect 迁入）：workspace
 * 快照的全部路径经 forge:worktree/resolve 批量通道交 host 身份归并单点裁决（git common-dir
 * 锚 + 主树行必胜，与 hero 编排/必绑拦截同一 resolveProject 基础设施），产出 归一工作区
 * 路径 → projectId 映射。消费面：概览锚定（projectAnchorOf
 * miss 段——worktree 工作区会话归并属主项目）。**重梳级联 = deps 含项目数据对象身份**
 * （useForgeProjects 每次刷新/静默刷新产新对象——注册/归档后一次项目刷新即重梳；只比相位
 * 字符串会使「已开 workspace 后补注册」永不重梳）。失败 fail-soft 空映射（消费方维持各自
 * 的无映射现状语义）；空路径集零 RPC 短路。效应断言归 e2e（仓规——anchored-projects 同注）。
 */
export function useWorkspaceProjectMap(
  wsItems: readonly { readonly path?: unknown }[],
  projectsState: ProjectsPhase,
  makeClient: WorktreeResolveClientFactory = createForgeRpcClient,
): ReadonlyMap<string, string> {
  const [map, setMap] = useState<ReadonlyMap<string, string>>(() => new Map())
  useEffect(() => {
    const paths = [
      ...new Set(
        wsItems
          .map((row) => row.path)
          .filter((p): p is string => typeof p === 'string' && p !== ''),
      ),
    ]
    let alive = true
    resolveWorkspaceProjectMap(paths, makeClient)
      .then((next) => {
        if (alive) setMap(next)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [wsItems, projectsState, makeClient])
  return map
}
