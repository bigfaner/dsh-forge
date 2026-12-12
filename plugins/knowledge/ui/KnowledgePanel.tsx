// 1.42 随 knowledge 族注册面自 apps/web 平移本包（装配缝归插件域，AGENTS §1.3）。
// 知识面板（定位：装配——官方 main 面板 roster 的产品全局面板，fix-25 架构重排）。
// UF-5 中区知识视图的降位载体：官方 `main` keyed 槽 key='dswf-knowledge' 占用者
// （root 作用域——无会话依赖，会话缺席可达 = 原 zones 互换语义保持）；入口 = 官方
// sidebar.panellist 行（PanelRow 官方行语言）；回会话 = 官方 openSession
//（selectPanel(null) 同径收口）。UF-6 浏览面本体 = KnowledgeView（3.8 装配壳——
// browse + drawer 原样挂载）；抽屉目标（openEntryId）= 本组件本地状态自持（M3 桥死面
// 清理：drawerEntryId 只有面板自己写、自己读，不再经工作台桥——原桥订阅/写入缝删除）。
// 项目锚（fix-bug 多项目）：主视图会话读取（root 标准props useSessions——官方
// retainedBy.mainView 口径，DocumentTitle 同型先例）→ projectAnchorOf 会话锚定分支
// （会话归属 workspace 名下项目）；无保留会话 → 唯一项目兜底；多项目无会话 = null
// （不猜首个保持）——空态文案由 unanchoredProjectCount 分流说实话（不再谎称未注册）。
// fix-bug 范围切换：显式拾取（pickedProjectAnchor）粘性优先——工具栏项目切换控件
//（composer 同款官方 Menu）拾取后不随会话/派生锚漂移；拾取行离场（删除/归档）回落派生。
// workbench 桥类型：单源 @dsh-forge/lib-ui/workbench-service（M3 服务键收敛）——本组件
// 已不消费桥，无桥依赖。
import { useState, type ReactNode } from 'react'
import { KnowledgeView } from './KnowledgeView.js'
import type { KitSelectorHook } from '@dsh-forge/lib-ui/kit-types'
import {
  MainSessionAnchor,
  useAnchoredProjects,
} from '@dsh-forge/lib-ui/anchored-projects'
import { useForgeProjects } from './use-forge-projects.js'
import { pickedProjectAnchor, projectAnchorOf } from './panel-anchor.js'
import type { RpcClientFactory } from './rpc-channels.js'
import './knowledge.css'

// 4.1 锚定复用迁移注记：readMainSessionId/MainSessionAnchor 单源 = @dsh-forge/lib-ui
// anchored-projects（ShellHost 概览上下文锚定同源消费）；此处再导出保持既有消费面
//（KnowledgePanel.test）零漂移——装配域共享面单一来源。
export {
  readMainSessionId,
  MainSessionAnchor,
} from '@dsh-forge/lib-ui/anchored-projects'

/** main keyed 'dswf-knowledge' 占用者 kit 窄面（root 标准props + 插件 inject） */
export interface ForgeKnowledgePanelProps {
  /** workspace 归属观察钩子（项目锚推导输入——归属快照） */
  readonly useWorkspaces?: KitSelectorHook
  /** 会话账本观察钩子（主视图会话读取——多项目锚定输入；root 标准props 自动递达） */
  readonly useSessions?: KitSelectorHook
  /** RPC client 构造器（fix-9 faces inject 注入——装配期分流选定面；缺席 = 页内缺省缝现读） */
  readonly makeClient?: RpcClientFactory
}

/**
 * 知识面板（main keyed 'dswf-knowledge' 占用者）。根锚 data-dswf-view="knowledge" =
 * e2e 中区知识视图锚（fix-25 前 .dswf-zones[data-dswf-view] 锚随面板迁移——语义不变）。
 * 面板激活即浏览面 active（挂载 = 激活——官方 keyed 面板非选中不挂载，keep-alive
 * 语义由官方面板机制承载）。抽屉目标本地自持（组件态——卸载即消亡，再入不残留）。
 */
export function ForgeKnowledgePanel(
  props: ForgeKnowledgePanelProps,
): ReactNode {
  // 项目锚推导输入：workspace 归属快照 + 项目台账（useAnchoredProjects 共享 hook——与
  // ShellHost/召回视图/hero 弹层同锚口径，fix-36 收敛）
  const {
    projects: projectsState,
    workspaces,
    anchor: workspacesAnchor,
  } = useAnchoredProjects({
    useProjects: (snapshot) => useForgeProjects(snapshot),
    useWorkspaces: props.useWorkspaces,
  })
  // 锚推导行投影：行 id = namespace.id、工作区匹配 = namespace.workspaceId、行名 = namespace.name
  const projects =
    projectsState.phase === 'ready'
      ? projectsState.namespaces.map((ns) => ({
          id: ns.id,
          workspaceId: ns.workspaceId,
          name: ns.name,
        }))
      : []
  // 主视图会话（fix-bug 多项目锚定）：锚子件效应上抛——首帧 null（SSR/非壳载体降级同径）
  const [mainSessionId, setMainSessionId] = useState<string | null>(null)
  const derivedProjectId = projectAnchorOf({
    sessionId: mainSessionId,
    workspaces,
    projects,
  })
  // 范围切换行集（namespace 行无 archived 概念——全量在集）+ 显式拾取（粘性优先，fix-bug 切换控件）
  const scopeProjects = projects.map((project) => ({
    id: project.id,
    name: project.name,
  }))
  const [pickedProjectId, setPickedProjectId] = useState<string | null>(null)
  const projectId =
    pickedProjectAnchor(pickedProjectId, scopeProjects) ?? derivedProjectId
  // 无锚空态分流输入：多项目（≥2）= 说实话文案；缺省/零/一 = 引导空态原文案
  const unanchoredProjectCount =
    projectId === null && projectsState.phase === 'ready'
      ? projects.length
      : undefined

  // 抽屉目标（本地自持——自己写、自己读，不经桥；卸载即组件态消亡，无残留面）
  const [drawerEntryId, setDrawerEntry] = useState<number | null>(null)

  return (
    <div className="dswf-knowledge-panel" data-dswf-view="knowledge">
      <KnowledgeView
        projectId={projectId}
        unanchoredProjectCount={unanchoredProjectCount}
        scopeProjects={scopeProjects}
        onScopePick={setPickedProjectId}
        openEntryId={drawerEntryId}
        onOpenEntryChange={setDrawerEntry}
        makeClient={props.makeClient}
      />
      {workspacesAnchor}
      {props.useSessions === undefined ? null : (
        <MainSessionAnchor
          hook={props.useSessions}
          onChange={setMainSessionId}
        />
      )}
    </div>
  )
}
