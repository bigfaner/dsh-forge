// 1.42 随 knowledge 族注册面自 apps/web 平移本包（装配缝归插件域，AGENTS §1.3）。
// 知识面板（定位：装配——官方 main 面板 roster 的产品全局面板，fix-25 架构重排）。
// UF-5 中区知识视图的降位载体：官方 `main` keyed 槽 key='dswf-knowledge' 占用者
// （root 作用域——无会话依赖，会话缺席可达 = 原 zones 互换语义保持）；入口 = 官方
// sidebar.panellist 行（PanelRow 官方行语言）+ 召回视图跳转（桥 openKnowledgeEntry）；
// 回会话 = 官方 openSession（selectPanel(null) 同径收口）或桥 showSession。
// UF-6 浏览面本体 = KnowledgeView（3.8 装配壳——browse + drawer 原样挂载）；抽屉目标
// （openEntryId）自工作台桥订阅（召回视图跨树跳转缝——两棵独立槽位树的唯一通道）。
// 项目锚（fix-bug 多项目）：主视图会话读取（root 标准props useSessions——官方
// retainedBy.mainView 口径，DocumentTitle 同型先例）→ projectAnchorOf 会话锚定分支
// （会话归属 workspace 名下项目）；无保留会话 → 唯一项目兜底；多项目无会话 = null
// （不猜首个保持）——空态文案由 unanchoredProjectCount 分流说实话（不再谎称未注册）。
// fix-bug 范围切换：显式拾取（pickedProjectAnchor）粘性优先——工具栏项目切换控件
//（composer 同款官方 Menu）拾取后不随会话/派生锚漂移；拾取行离场（删除/归档）回落派生。
// workbench 桥类型：单源 @dsh-forge/lib-ui/workbench-service（M3 服务键收敛——消费切片
// Pick 本包不再持结构同型镜像）。抽屉条目态：M3 桥死面清理已把 drawerEntryId 从桥快照
// 与接口删除（本地迁移归 3b）——过渡期桥在场快照恒读 null，写入落本地面（原桥缺席降级
// 路径同型），抽屉开合行为不变。
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { KnowledgeView } from './KnowledgeView.js'
import type { KitSelectorHook } from '../shared/kit-types.js'
import { MainSessionAnchor, useAnchoredProjects } from './anchored-projects.js'
import { pickedProjectAnchor, projectAnchorOf } from './panel-anchor.js'
import type { ForgeWorkbenchBridge } from '@dsh-forge/lib-ui/workbench-service'
import type { RpcClientFactory } from './rpc-channels.js'
import './knowledge.css'

/**
 * 工作台桥消费切片（lib-ui ForgeWorkbenchBridge 的窄 Pick——抽屉目标缝；setDrawerEntry
 * = 3b 本地迁移前的过渡可选缝：现役桥已无此方法，缺省即落本地态）
 */
type WorkbenchBridge = Pick<
  ForgeWorkbenchBridge,
  'subscribe' | 'getSnapshot'
> & {
  setDrawerEntry?(entryId: number | null): void
}

// 4.1 锚定复用迁移注记：readMainSessionId/MainSessionAnchor 本体已迁 anchored-projects.tsx
//（ShellHost 概览上下文锚定同源消费）；此处再导出保持既有消费面（KnowledgePanel.test）
// 零漂移——装配域共享面单一来源。
export { readMainSessionId, MainSessionAnchor } from './anchored-projects.js'

/** main keyed 'dswf-knowledge' 占用者 kit 窄面（root 标准props + 插件 inject；可选 = 降级） */
export interface ForgeKnowledgePanelProps {
  /** workspace 归属观察钩子（项目锚推导输入——归属快照） */
  readonly useWorkspaces?: KitSelectorHook
  /** 会话账本观察钩子（主视图会话读取——多项目锚定输入；root 标准props 自动递达） */
  readonly useSessions?: KitSelectorHook
  /** 工作台桥（inject face 注入——抽屉目标缝；缺席 = 抽屉态本地自持降级） */
  readonly bridge?: WorkbenchBridge
  /** RPC client 构造器（fix-9 faces inject 注入——装配期分流选定面；缺席 = 页内缺省缝现读） */
  readonly makeClient?: RpcClientFactory
}

/** 桥在场抽屉快照（模块级常量——引用稳定，bug 852c6ea7 同判据；恒 null 见上注） */
const BRIDGE_DRAWER_SNAPSHOT: { drawerEntryId: number | null } = {
  drawerEntryId: null,
}

/**
 * 知识面板（main keyed 'dswf-knowledge' 占用者）。根锚 data-dswf-view="knowledge" =
 * e2e 中区知识视图锚（fix-25 前 .dswf-zones[data-dswf-view] 锚随面板迁移——语义不变）。
 * 面板激活即浏览面 active（挂载 = 激活——官方 keyed 面板非选中不挂载，keep-alive
 * 语义由官方面板机制承载）。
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
  } = useAnchoredProjects(props.useWorkspaces)
  const projects = projectsState.phase === 'ready' ? projectsState.projects : []
  // 主视图会话（fix-bug 多项目锚定）：锚子件效应上抛——首帧 null（SSR/非壳载体降级同径）
  const [mainSessionId, setMainSessionId] = useState<string | null>(null)
  const derivedProjectId = projectAnchorOf({
    sessionId: mainSessionId,
    workspaces,
    projects,
  })
  // 范围切换行集（archived 排除——hero 弹层同口径）+ 显式拾取（粘性优先，fix-bug 切换控件）
  const scopeProjects = projects
    .filter((project) => !project.archived)
    .map((project) => ({ id: project.id, name: project.name }))
  const [pickedProjectId, setPickedProjectId] = useState<string | null>(null)
  const projectId =
    pickedProjectAnchor(pickedProjectId, scopeProjects) ?? derivedProjectId
  // 无锚空态分流输入：多项目（≥2）= 说实话文案；缺省/零/一 = 引导空态原文案
  const unanchoredProjectCount =
    projectId === null && projectsState.phase === 'ready'
      ? projects.length
      : undefined

  // 抽屉目标（桥订阅——召回视图跳转驱动；桥缺席 = 本地自持面）
  const bridge = props.bridge
  const [localDrawer, setLocalDrawer] = useState<number | null>(null)
  const subscribeDrawer = useCallback(
    (onChange: () => void) =>
      bridge === undefined ? () => {} : bridge.subscribe(onChange),
    [bridge],
  )
  // bug 852c6ea7：降级路径快照必须引用稳定——getSnapshot 数据未变时返回同一对象
  // （原字面量每调用新建 → React 每帧判变 → 无限重渲 #185）。useMemo 按 localDrawer
  // 值键控，值不变即同一引用；桥在场走模块级常量快照（M3 过渡：桥快照已无 drawerEntryId
  // 字段——死面清理归 3b 本地迁移，恒 null 引用稳定）。
  const bridgeDrawerSnapshot = BRIDGE_DRAWER_SNAPSHOT
  const fallbackDrawerSnapshot = useMemo(
    () => ({ drawerEntryId: localDrawer }),
    [localDrawer],
  )
  const readDrawer = useCallback(
    () =>
      bridge === undefined ? fallbackDrawerSnapshot : bridgeDrawerSnapshot,
    [bridge, fallbackDrawerSnapshot],
  )
  const drawerEntryId = useSyncExternalStore(
    subscribeDrawer,
    readDrawer,
    readDrawer,
  ).drawerEntryId
  const setDrawerEntry = useCallback(
    (entryId: number | null): void => {
      if (bridge?.setDrawerEntry !== undefined) {
        bridge.setDrawerEntry(entryId)
        return
      }
      setLocalDrawer(entryId)
    },
    [bridge],
  )
  // 面板卸载期清桥面抽屉态（再入不残留上次跳转目标——关闭语义归抽屉自持；
  // 桥无此可选缝 = 清本地态的同族降级落空——卸载即组件态消亡，无残留面）
  useEffect(() => () => bridge?.setDrawerEntry?.(null), [bridge])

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
