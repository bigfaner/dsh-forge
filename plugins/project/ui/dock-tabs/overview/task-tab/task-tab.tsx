// 1.45 随 dock tab 族注册面自 apps/web 平移本包（装配缝归插件域，AGENTS §1.3）。
// 任务子 tab 组装（定位：业务——4.6 交付面：OverviewFrame renderTasksTab 槽注入体）。
// 工具栏布局：容器 pill（正文 = 模式点 + slug，零任务计数[done/total 收进悬停]；选项 = 任务数据自身
// slug 聚合——taskContainerOptionsFromCards，首项
// 「全部任务」= 项目全域作用域，搜索/chips 跨容器生效；容器统一为 spec，kind 仅作 wire 回传）
// + 视图下拉（ViewDropdown——pill 右侧）+ 右簇 [诊断]+[派发]（单容器作用域）固定最右端
// 同行不换行 + 七态 chips（StatusChips 复用）+ 三视图分派 + 三态面。
// 诊断两路之一（容器子图）：「诊断」按钮（validateFeatureTasks 按容器 slug 只读校验）→ RPC（成功 1s/失败 5s + 发送给 agent →
// formatDiagMessage 自动发送·远征）。任务失败诊断（blocked/rejected）= 抽屉内「诊断失败」
// 按钮（drawer 4.6 接线——同 toast 同发送机制）。派发按钮（DispatchButton 4.4）：终态判定
// stats 单源 + 双路由（runDispatchRoute——执行中在场跳转既有派发会话[taskDetail.sessions
// link 源末位]；否则新开容器对应模式 + autosend「/run-dag-tasks <标识>」指令单行·S5 缓切）。
// Hard Rule（v22 ㊳）：无单任务直接执行入口——行/详情零「执行」动作。
// 容器选中：受控注入（4.2 taskFocus featureSlug）优先，否则本地切换；数据装载归
// useTasksTabLoad（source 容器参数路由——AC5）。
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  type Mode,
  type SessionTaskLinkCard,
} from '@dsh-forge/lib-api/dto/forge'
import { type TaskStatus } from '@dsh-forge/lib-api/labels'
import {
  IconSearchOutlineRegular,
  Input,
  Menu,
  Pill,
  Tooltip,
  type MenuEntry,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { EmptyState, ErrorBar, SkeletonRows } from '../../../components.js'
import {
  type ForgeRpcClient,
  type RpcClientFactory,
} from '../../rpc-channels.js'
import { overviewRpcClientFactory } from '../overview-client.js'
import {
  hasActiveStatusFilter,
  searchQueryOf,
  type OverviewSort,
} from '../overview-model.js'
import {
  formatDiagMessage,
  type MessageContainer,
  type SessionOpenRequest,
} from '../message-format.js'
import { StatusChips } from '../status-chips.js'
import { fetchWorkerSession } from '../../worker-session.js'
import {
  useTasksTabLoad,
  useTaskContainerCards,
  type TasksTabLoadState,
} from './task-tab-data.js'
import {
  resolveContainer,
  containerKeyOf,
  containerMenuSelect,
  taskCountNote,
  tasksEmptyView,
  filterContainerOptions,
  orderContainerOptions,
  type TaskContainerSel,
  type TaskViewMode,
} from './task-tab-model.js'
import {
  ALL_CONTAINERS_LABEL,
  ALL_CONTAINERS_MENU_ID,
  taskContainerOptionsFromCards,
  type TaskContainerOption,
} from './container-pill.js'
import { ListView } from './list-view.js'
import { DagView } from './dag-view.js'
import { SwimlaneView } from './swimlane-view.js'
import { ViewDropdown } from './ViewDropdown.js'
import {
  DispatchButton,
  dispatchCommandOf,
  dispatchRouteOf,
  latestDispatchSessionOf,
} from './DispatchButton.js'
import { runningTaskOf } from './terminal-state.js'
import {
  DiagToast,
  diagServiceError,
  subgraphDiagFail,
  subgraphDiagOk,
  type DiagToastResult,
  type DiagToastSendPayload,
} from './DiagToast.js'
import './task-tab.css'

/** 空计数（stats 在途 = chips 全 0 全禁用——首装在途不可点出空态；3.5 帧同口径） */
function emptyTaskCounts(): Record<TaskStatus, number> {
  return {
    pending: 0,
    in_progress: 0,
    completed: 0,
    blocked: 0,
    suspended: 0,
    interrupted: 0,
    skipped: 0,
    rejected: 0,
  }
}

/**
 * 子图诊断容器水化（handleDiagSend 消费面——纯面单测锚）：标题 = resolved 容器标题
 * （slug 聚合容器——feature 卡水化面随 features 域退役）+ @ 锚文档根注入（docsRootOf
 * 项目行推导；缺席 = 键缺席 → pathLine 回退 `docs` 缺省锚）。
 */
export function subgraphDiagContainer(
  resolved: { readonly slug: string; readonly title: string },
  docsRoot?: string,
): MessageContainer {
  return {
    kind: 'feature',
    slug: resolved.slug,
    title: resolved.title,
    ...(docsRoot !== undefined ? { docsRoot } : {}),
  }
}

/**
 * 容器菜单行集：各容器 slug + N 任务（计数 = 选项自身聚合单源；kind 不入行）；关键词
 * 在场 = 仅 slug 命中行；零命中 = 「无匹配容器」标签行。过滤框（Menu children）经 CSS
 * order 提到行集上方。
 */
export function containerMenuItems(
  options: readonly TaskContainerOption[],
  filter = '',
): readonly MenuEntry[] {
  const matched = filterContainerOptions(options, filter)
  const rows: readonly MenuEntry[] = matched.map((option) => ({
    id: containerKeyOf(option),
    label: (
      <span
        className="dswf-tt-mrow"
        data-dswf-tt-mcont={containerKeyOf(option)}
      >
        <span className="dswf-tt-mkey">{option.slug}</span>
        <span className="dswf-tt-mchip">{`${option.taskCount} 任务${option.activeLoop === undefined ? '' : ' · 运行中'}`}</span>
      </span>
    ),
  }))
  if (rows.length === 0) {
    return [
      { type: 'label' as const, id: CONTAINER_NO_MATCH_ID, text: '无匹配容器' },
    ]
  }
  return rows
}

/** 容器菜单零命中标签行 id（非交互行——onSelect 永不派发） */
export const CONTAINER_NO_MATCH_ID = 'dswf-tt-cont-nomatch'

/** 容器菜单选中结果（all = 全部容器作用域；option = 单容器） */
export type ContainerMenuPick =
  | { readonly all: true }
  | { readonly all: false; readonly option: TaskContainerOption }

/** 菜单行 id → 选中结果（「全部任务」/ 具体容器；未知 id = undefined 不派发） */
export function containerMenuPick(
  options: readonly TaskContainerOption[],
  id: string,
): ContainerMenuPick | undefined {
  if (id === ALL_CONTAINERS_MENU_ID) return { all: true }
  const option = containerMenuSelect(options, id)
  return option === undefined ? undefined : { all: false, option }
}

/** 派发双路由执行输入（AC4——runDispatchRoute 数据面） */
export interface DispatchRouteRunInput {
  readonly projectId: string
  readonly container: TaskContainerOption
  readonly client: ForgeRpcClient
}

/** 派发双路由出口（jump = 跳既有派发会话；new = 新开 + autosend 指令单行） */
export interface DispatchRouteSinks {
  readonly onJump: (sessionId: string, taskKey: string) => void
  readonly onNew: (mode: Mode, command: string) => void
}

/**
 * 派发双路由执行（图 13 · AC4）：容器全集 listTasks（无过滤——runningTaskOf 判据输入
 * 纪律）→ 执行中在场 → taskDetail 水化 sessions（link 源 = 派发挂接）→ dispatchRouteOf
 * 分支（jump / new）。RPC 失败 fail-soft 回退 new（claim 原子性兜底——双 dispatcher
 * 不双派发；指令单行经 slash 仲裁路由宿主派发循环）。
 */
export async function runDispatchRoute(
  input: DispatchRouteRunInput,
  sinks: DispatchRouteSinks,
): Promise<void> {
  const fallbackNew = (): void => {
    sinks.onNew(input.container.mode, dispatchCommandOf(input.container.slug))
  }
  try {
    const cards = await input.client.tasks.list({
      projectId: input.projectId,
      source: { kind: input.container.kind, slug: input.container.slug },
    })
    const running = runningTaskOf(cards)
    let sessions: readonly SessionTaskLinkCard[] = []
    if (running !== undefined) {
      const detail = await input.client.tasks.detail({
        projectId: input.projectId,
        taskId: running.taskId,
      })
      sessions = detail.sessions
    }
    const route = dispatchRouteOf({
      ...(running !== undefined
        ? {
            runningTask: {
              taskId: running.taskId,
              slug: running.slug,
              localId: running.localId,
            },
          }
        : {}),
      ...(running !== undefined
        ? { latestDispatchSession: latestDispatchSessionOf(sessions) }
        : {}),
      containerMode: input.container.mode,
      containerSlug: input.container.slug,
    })
    if (route.kind === 'jump') {
      sinks.onJump(route.sessionId, route.taskKey)
      return
    }
    sinks.onNew(route.mode, route.command)
  } catch {
    fallbackNew()
  }
}

export interface TasksTabBodyProps {
  // ── 概览帧 ctx 消费面（4.1 renderTasksTab 闭包注入——过滤/搜索态帧侧单一来源） ──
  readonly search: string
  readonly activeStatuses: ReadonlySet<TaskStatus>
  /** 容器选项集（taskContainerOptionsFromCards——任务数据 slug 聚合投影） */
  readonly options: readonly TaskContainerOption[]
  /** 容器选项源装载中（undefined 容器 + 在途 = 骨架而非空态——真真空才空态） */
  readonly containersLoading?: boolean
  readonly onToggleStatus: (status: TaskStatus) => void
  readonly onClearStatuses: () => void
  // ── task-tab 本地态（装载壳注入——受控面） ──
  readonly container: TaskContainerOption | undefined
  /** 「全部任务」作用域（项目全域——container 缺席且本值 true 时渲染全域面） */
  readonly allContainers?: boolean
  readonly view: TaskViewMode
  readonly containerMenuOpen: boolean
  /** 容器菜单过滤关键词（受控——菜单内过滤框；选项达阈值才呈现） */
  readonly containerFilter: string
  readonly onContainerFilterChange: (filter: string) => void
  readonly viewMenuOpen: boolean
  readonly onContainerSelect: (pick: ContainerMenuPick) => void
  readonly onViewChange: (view: TaskViewMode) => void
  readonly onContainerMenuOpenChange: (open: boolean) => void
  readonly onViewMenuOpenChange: (open: boolean) => void
  readonly load: TasksTabLoadState
  readonly onRetry: () => void
  // ── 诊断两路之一（feature 子图——AC3） ──
  /** 当前诊断结果（undefined = 不呈现——受控整体替换 = 零陈旧滞留） */
  readonly diagResult: DiagToastResult | undefined
  /** 「诊断」触发（validateFeatureTasks RPC——装载壳持有） */
  readonly onDiagnose: () => void
  readonly onDiagDismiss: () => void
  /** 「发送给 agent」（fail 档动作——缺席 = 无动作钮） */
  readonly onDiagSend?: (payload: DiagToastSendPayload) => void
  // ── 派发（AC3——终态判定 + 双路由） ──
  /** 派发反馈 toast（jump/new 两档 ok 提示；undefined = 不呈现） */
  readonly dispatchNotice: DiagToastResult | undefined
  readonly onDispatchNoticeDismiss: () => void
  readonly onDispatch: () => void
  // ── 装配回调（4.1 接线） ──
  /** 行/节点/卡片点击 → 抽屉（缺席 = 非交互呈现） */
  readonly onOpenTask?: (taskId: string) => void
  /** ⋯ 转移预设 → 3.8 对话框（toStatus = 预设初选；缺席 = 菜单仅查看详情） */
  readonly onTransition?: (taskId: string, toStatus: TaskStatus) => void
  /** 执行会话在场任务（S5——探测命中 = 仅该列表行呈现 ⟞；缺席 = 全行不呈现） */
  readonly workerSessionTaskId?: string
  /** ⟞ 打开 worker 执行子会话（S5 列表行——缺席 = 非交互呈现） */
  readonly onOpenWorkerSession?: (taskId: string) => void
  /** 抽屉开着的任务（三视图高亮） */
  readonly activeTaskId?: string
}

/** 任务子 tab 纯渲染体（v22 工具栏 + chips + 三视图分派 + 三态面——静态全相位可测） */
export function TasksTabBody({
  search,
  activeStatuses,
  options,
  containersLoading,
  onToggleStatus,
  onClearStatuses,
  container,
  allContainers = false,
  view,
  containerMenuOpen,
  containerFilter,
  onContainerFilterChange,
  viewMenuOpen,
  onContainerSelect,
  onViewChange,
  onContainerMenuOpenChange,
  onViewMenuOpenChange,
  load,
  onRetry,
  diagResult,
  onDiagnose,
  onDiagDismiss,
  onDiagSend,
  dispatchNotice,
  onDispatchNoticeDismiss,
  onDispatch,
  onOpenTask,
  onTransition,
  workerSessionTaskId,
  onOpenWorkerSession,
  activeTaskId,
}: TasksTabBodyProps): ReactNode {
  const searchActive = searchQueryOf(search) !== undefined
  const hasStatusFilter = hasActiveStatusFilter(activeStatuses)

  // 容器菜单过滤框：菜单打开即聚焦（输入即过滤；Enter 选中首个命中）
  const filterRef = useRef<HTMLInputElement>(null)
  const filterActive = containerMenuOpen
  useEffect(() => {
    if (filterActive) filterRef.current?.focus()
  }, [filterActive])

  // 作用域三分派：选项源在途 = 骨架（真真空未定谳不谎报空态）；真真空 = 容器空态
  //（「全部任务」作用域不依赖具体容器——container 缺席仍渲染）
  if (container === undefined && !allContainers) {
    if (containersLoading === true) {
      return (
        <div className="dswf-tt" data-dswf-tt="">
          <SkeletonRows
            className="dswf-tt-skeleton"
            rowClassName="dswf-tt-skeleton-row"
            rows={6}
            anchor="data-dswf-tt-skeleton"
          />
        </div>
      )
    }
    return (
      <EmptyState
        className="dswf-tt-empty"
        title="暂无任务容器"
        description="项目任务容器在此列出——循环派发与手动建容器均可"
      />
    )
  }

  const cards = load.cards
  const stats = load.stats
  // pill 选中面 = 作用域名（全部容器 = 全域 label；单容器 = slug）——正文零计数，done/total
  // 与计数注收进悬停
  const wholeProject = allContainers || container === undefined
  const doneOverTotal =
    stats === undefined
      ? undefined
      : `完成 ${stats.byStatus.completed ?? 0}/${stats.total}`
  const pillLabel = wholeProject
    ? ALL_CONTAINERS_LABEL
    : (container as TaskContainerOption).slug
  const pillKey = wholeProject
    ? ALL_CONTAINERS_MENU_ID
    : containerKeyOf(container as TaskContainerOption)
  // 计数注（收进容器 pill 悬停——正文零计数注）
  const countNote =
    stats === undefined
      ? undefined
      : taskCountNote(searchActive, cards?.length ?? 0, stats.total)

  // 内容区分派：骨架（首装/清场）→ 错误（无旧内容）→ DAG graph 在途 → 空态 → 三视图
  let content: ReactNode
  if (cards === undefined && load.phase !== 'error') {
    content = (
      <SkeletonRows
        className="dswf-tt-skeleton"
        rowClassName="dswf-tt-skeleton-row"
        rows={6}
        anchor="data-dswf-tt-skeleton"
      />
    )
  } else if (cards === undefined) {
    content = (
      <ErrorBar
        className="dswf-tt-error"
        message={`任务装载失败：${load.error?.message ?? ''}`}
        retryClassName="dswf-tt-retry"
        onRetry={onRetry}
        anchor="data-dswf-tt-error"
        retryAnchor="data-dswf-tt-retry"
      />
    )
  } else if (
    view === 'dag' &&
    load.graph === undefined &&
    load.phase !== 'error'
  ) {
    content = (
      <SkeletonRows
        className="dswf-tt-skeleton"
        rowClassName="dswf-tt-skeleton-row"
        rows={6}
        anchor="data-dswf-tt-skeleton"
      />
    )
  } else {
    const empty = tasksEmptyView({
      cards,
      total: stats?.total ?? cards.length,
      searchActive,
      search,
      hasStatusFilter,
      allContainers,
    })
    if (empty !== undefined) {
      content = (
        <EmptyState
          className="dswf-tt-empty"
          title={empty.title}
          description={empty.description}
        />
      )
    } else if (view === 'dag') {
      content = (
        <DagView
          cards={cards}
          graph={load.graph as NonNullable<TasksTabLoadState['graph']>}
          onOpenTask={onOpenTask}
          activeTaskId={activeTaskId}
        />
      )
    } else if (view === 'swim') {
      content = (
        <SwimlaneView
          cards={cards}
          onOpenTask={onOpenTask}
          activeTaskId={activeTaskId}
        />
      )
    } else {
      content = (
        <ListView
          cards={cards}
          onOpenTask={onOpenTask}
          activeTaskId={activeTaskId}
          {...(onTransition !== undefined ? { onTransition } : {})}
          {...(onOpenWorkerSession !== undefined
            ? { onOpenWorkerSession }
            : {})}
          {...(workerSessionTaskId !== undefined
            ? { workerSessionTaskId }
            : {})}
        />
      )
    }
  }

  return (
    <div className="dswf-tt" data-dswf-tt="">
      <div className="dswf-tt-taskbar" data-dswf-tt-taskbar="">
        <Menu
          open={containerMenuOpen}
          portal
          side="bottom"
          items={containerMenuItems(options, containerFilter)}
          selectedId={pillKey}
          selection="fill"
          listClassName="dswf-tt-menu dswf-tt-pick"
          onClose={() => {
            onContainerMenuOpenChange(false)
          }}
          onSelect={(id) => {
            onContainerMenuOpenChange(false)
            const pick = containerMenuPick(options, id)
            if (pick !== undefined) onContainerSelect(pick)
          }}
          children={
            // 菜单门户面（document.body）——样式走全局类；sticky 钉在滚动区顶，行在其下滚动
            <span className="dswf-tt-mfilter" data-dswf-tt-contfilter="">
              <Input
                ref={filterRef}
                icon={<IconSearchOutlineRegular size={13} />}
                className="dswf-tt-mfilter-input"
                type="text"
                placeholder="输入名称筛选…"
                aria-label="筛选任务容器"
                value={containerFilter}
                onChange={(event) => {
                  onContainerFilterChange(event.target.value)
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  const first = filterContainerOptions(
                    options,
                    containerFilter,
                  )[0]
                  if (first === undefined) return
                  event.preventDefault()
                  onContainerMenuOpenChange(false)
                  onContainerSelect({ all: false, option: first })
                }}
              />
            </span>
          }
          anchor={
            <Tooltip
              label={`任务范围：${pillLabel}${allContainers || container === undefined ? '（全部容器）' : ''}${doneOverTotal === undefined ? '' : ` · ${doneOverTotal}`}${countNote === undefined ? '' : ` · ${countNote}`}`}
              portal
            >
              {/* fix-7：官方 Pill 非 ref 转发面（forwardRef 缺席）——Tooltip cloneElement 锚 ref
                  落空即气泡恒不挂（D18 计数注悬停面失活）。dswf-tipwrap 包裹 span = 官方 Tooltip
                  锚定包裹机制（components.css 单源）——锚 = 包裹矩形，Pill 满贴零形变 */}
              <span className="dswf-tipwrap dswf-tt-contwrap">
                <Pill
                  className="dswf-tt-featpill"
                  data-dswf-tt-contpill={pillKey}
                  aria-haspopup="menu"
                  aria-expanded={containerMenuOpen}
                  onClick={() => {
                    onContainerMenuOpenChange(!containerMenuOpen)
                  }}
                >
                  {allContainers || container === undefined ? null : (
                    <span
                      className="dswf-tt-contdot"
                      data-mode={container.mode}
                      aria-hidden="true"
                    />
                  )}
                  <span className="dswf-tt-featname">{pillLabel}</span>
                  <span aria-hidden="true">▾</span>
                </Pill>
              </span>
            </Tooltip>
          }
        />
        <ViewDropdown
          view={view}
          open={viewMenuOpen}
          onViewChange={onViewChange}
          onOpenChange={onViewMenuOpenChange}
        />
        <span className="dswf-tt-spacer" />
        <div className="dswf-tt-rightbar" data-dswf-tt-rightbar="">
          {/* 诊断/派发均为单容器动作——「全部任务」作用域不呈现 */}
          {allContainers || container === undefined ? null : (
            <span className="dswf-tt-diagwrap" data-dswf-tt-diagwrap="">
              <DiagToast
                result={diagResult}
                onDismiss={onDiagDismiss}
                {...(onDiagSend !== undefined ? { onSend: onDiagSend } : {})}
              />
              <Tooltip
                label="诊断——validateFeatureTasks 只读校验当前容器子图（五类检查）"
                portal
              >
                <button
                  type="button"
                  className="dswf-tt-diagbtn"
                  data-dswf-tt-diag=""
                  onClick={() => {
                    onDiagnose()
                  }}
                >
                  诊断
                </button>
              </Tooltip>
            </span>
          )}
          {allContainers || container === undefined ? null : (
            <span className="dswf-tt-diagwrap">
              <DiagToast
                result={dispatchNotice}
                onDismiss={onDispatchNoticeDismiss}
              />
              <DispatchButton stats={stats} onDispatch={onDispatch} />
            </span>
          )}
        </div>
      </div>
      <StatusChips
        counts={stats?.byStatus ?? emptyTaskCounts()}
        active={activeStatuses}
        onToggle={onToggleStatus}
        onClear={onClearStatuses}
      />
      {load.error !== undefined && cards !== undefined ? (
        <ErrorBar
          className="dswf-tt-error"
          message={`任务重取失败：${load.error.message}`}
          retryClassName="dswf-tt-retry"
          onRetry={onRetry}
          anchor="data-dswf-tt-error"
          retryAnchor="data-dswf-tt-retry"
        />
      ) : null}
      <div className="dswf-tt-content" aria-busy={load.busy}>
        {content}
      </div>
    </div>
  )
}

export interface TasksTabProps {
  // ── OverviewTasksContext 面（4.1 renderTasksTab 闭包注入） ──
  readonly projectId: string
  readonly search: string
  readonly sort: OverviewSort
  readonly activeStatuses: ReadonlySet<TaskStatus>
  /** statusFilter 白名单参（帧侧 statusFilterParam——装载查询参） */
  readonly statusFilter: readonly TaskStatus[]
  readonly onToggleStatus: (status: TaskStatus) => void
  readonly onClearStatuses: () => void
  // ── 装配注入（4.1 接线） ──
  /** 受控 feature 选中（UF-3 pill 导航载荷——4.2 注入；否则活跃容器缺省 + 本地切换） */
  readonly featureSlug?: string
  /** 用户容器菜单切换通知（4.2——装配侧释放聚焦覆盖，恢复本地切换优先） */
  readonly onFeatureUserSwitch?: () => void
  /** 行/节点/卡片点击 → 抽屉回调 */
  readonly onOpenTask?: (taskId: string) => void
  /** ⋯ 转移预设 → 3.8 对话框（toStatus = 预设初选） */
  readonly onTransition?: (taskId: string, toStatus: TaskStatus) => void
  /** 抽屉开着的任务（三视图高亮） */
  readonly activeTaskId?: string
  /** 打开新会话通道（4.6：诊断发送/派发指令——装配注入 openSessionWithPreset autosend） */
  readonly onStartSession?: (request: SessionOpenRequest) => void
  /** 跳转既有会话（4.6 派发 jump 路由——uiWorkspace.openSession；缺席 = 跳转降级 no-op） */
  readonly onOpenSession?: (sessionId: string) => void
  /** ⟞ 打开 worker 执行子会话（S5 列表行——可选第二参 = 库侧权威父会话显式地址径；缺席 = 按钮不呈现） */
  readonly onOpenWorkerSession?: (
    childSessionId: string,
    parentSessionId?: string,
  ) => void
  /** @ 锚文档根（OverviewTasksContext 帧内 head 推导——docsRootOf；缺席 = `docs` 缺省锚） */
  readonly docsRoot?: string
  /** RPC client 构造器（缺省 preload 真身；注入 = 测试面） */
  readonly makeClient?: RpcClientFactory
  /** 当前打开的会话（主视图在留会话——其活循环容器置顶为缺省选中；缺席 = 只按运行中置顶） */
  readonly activeSessionId?: string
}

/**
 * 任务子 tab 装载壳：本地态 = 容器选中（受控注入优先）+ 视图 + 两菜单开合 + 诊断/派发
 * toast 态；数据装载归 useTasksTabLoad（source 容器参数路由 + 事件重取）；诊断/派发
 * 动作面（RPC + 双路由 + 自动发送）在本壳编排。
 */
export function TasksTab({
  projectId,
  search,
  sort,
  activeStatuses,
  statusFilter,
  onToggleStatus,
  onClearStatuses,
  featureSlug: controlledFeature,
  onFeatureUserSwitch,
  onOpenTask,
  onTransition,
  activeTaskId,
  onStartSession,
  onOpenSession,
  onOpenWorkerSession,
  docsRoot,
  activeSessionId,
  makeClient = overviewRpcClientFactory,
}: TasksTabProps): ReactNode {
  // 容器选项源 = 任务数据自身（池全域 list 按 slug 聚合——判例 2026-11-25：features/提案
  // 域容器模型退役后唯一行源；在途骨架、真真空空态、失败错误条三分派）
  const [containers, { retry: retryContainers }] = useTaskContainerCards(
    projectId,
    makeClient,
  )
  // 选项序 = 缺省选中序（orderContainerOptions：当前会话活循环 → 其余活循环 → slug 序）
  const options = useMemo(
    () =>
      orderContainerOptions(
        taskContainerOptionsFromCards(containers.cards ?? []),
        activeSessionId,
      ),
    [containers.cards, activeSessionId],
  )
  const [localContainer, setLocalContainer] = useState<
    TaskContainerSel | undefined
  >(undefined)
  // 「全部任务」作用域（pill 菜单首项——搜索/筛选跨容器；用户显式选择，受控聚焦时复位）
  const [allScope, setAllScope] = useState(false)
  const [view, setView] = useState<TaskViewMode>('list')
  const [containerMenuOpen, setOpenRaw] = useState(false)
  const [containerFilter, setContainerFilter] = useState('')
  // 菜单收拢即清过滤关键词（下次打开回全量）
  const setContainerMenuOpen = useCallback((open: boolean): void => {
    setOpenRaw(open)
    if (!open) setContainerFilter('')
  }, [])
  const [viewMenuOpen, setViewMenuOpen] = useState(false)
  const [diagResult, setDiagResult] = useState<DiagToastResult | undefined>(
    undefined,
  )
  const [dispatchNotice, setDispatchNotice] = useState<
    DiagToastResult | undefined
  >(undefined)
  const resolved = resolveContainer(
    options,
    localContainer ??
      (controlledFeature !== undefined
        ? { kind: 'feature', slug: controlledFeature }
        : undefined),
  )
  // 装载作用域：全部容器 = source 缺席（list/stats 项目全域；DAG 逐容器 graph 合并——
  // 各容器 source.kind 取任务卡自身值原样回传）；单容器 = 该容器 source
  const containerRefs = useMemo(
    () => options.map((option) => ({ kind: option.kind, slug: option.slug })),
    [options],
  )
  const source = useMemo(
    () =>
      allScope || resolved === undefined
        ? undefined
        : { kind: resolved.kind, slug: resolved.slug },
    [allScope, resolved],
  )
  const [load, { retry }] = useTasksTabLoad(
    projectId,
    source,
    view,
    statusFilter,
    search,
    sort,
    containerRefs,
    makeClient,
    source !== undefined || (allScope && options.length > 0),
  )

  const handleContainerSelect = useCallback(
    (pick: ContainerMenuPick): void => {
      setAllScope(pick.all)
      setLocalContainer(
        pick.all
          ? undefined
          : { kind: pick.option.kind, slug: pick.option.slug },
      )
      onFeatureUserSwitch?.() // 4.2：用户显式切换——装配侧释放聚焦覆盖（受控让位本地）
    },
    [onFeatureUserSwitch],
  )
  const handleViewChange = useCallback((mode: TaskViewMode): void => {
    setView(mode)
  }, [])

  // 诊断两路之一（feature 子图）：重跑即重现零陈旧滞留 = 整体替换 result（新诊断新计时）
  const handleDiagnose = useCallback(async (): Promise<void> => {
    if (resolved === undefined || allScope) return
    try {
      const report = await makeClient().tasks.validateFeatureTasks({
        projectId,
        featureSlug: resolved.slug,
      })
      if (report.violations.length === 0) {
        setDiagResult(subgraphDiagOk())
        return
      }
      setDiagResult(
        subgraphDiagFail(
          subgraphDiagContainer(resolved, docsRoot),
          report.violations,
        ),
      )
    } catch (error) {
      setDiagResult(
        diagServiceError(
          error instanceof Error ? error.message : String(error),
        ),
      )
    }
  }, [resolved, allScope, projectId, makeClient, docsRoot])
  const handleDiagDismiss = useCallback((): void => {
    setDiagResult(undefined)
  }, [])
  const handleDiagSend = useCallback(
    (payload: DiagToastSendPayload): void => {
      // 子图诊断恒 feature 容器 → 远征（validateFeatureTasks 为 feature 域校验）；错误直达修复 = autosend
      onStartSession?.({
        mode: 'expedition',
        prefill: formatDiagMessage(payload),
        autosend: true,
      })
    },
    [onStartSession],
  )

  const handleDispatch = useCallback(async (): Promise<void> => {
    if (resolved === undefined || allScope) return
    await runDispatchRoute(
      { projectId, container: resolved, client: makeClient() },
      {
        onJump: (sessionId, taskKey): void => {
          setDispatchNotice({
            tier: 'ok',
            title: '已跳转派发会话',
            subtitle: `执行中 ${taskKey} · 不新建不重发`,
          })
          onOpenSession?.(sessionId)
        },
        onNew: (mode, command): void => {
          setDispatchNotice({
            tier: 'ok',
            title: '已开派发会话',
            subtitle: `${mode === 'blitz' ? '突击' : '远征'}模式 · 指令已发送（按 DAG 顺序领取执行）`,
          })
          onStartSession?.({ mode, prefill: command, autosend: true })
        },
      },
    )
  }, [resolved, allScope, projectId, makeClient, onOpenSession, onStartSession])
  const handleDispatchNoticeDismiss = useCallback((): void => {
    setDispatchNotice(undefined)
  }, [])

  // S5 列表行 ⟞（task-ui-info-density-blitz）：在场探测 = 执行中任务（runningTaskOf 单源）
  // 单次 fetchWorkerSession 探测（有界 1 RPC——DispatchButton/runDispatchRoute 同款先例；
  // 纯派发 worker=null → 不呈现）。打开链 = fetchWorkerSession 判读（命中探测缓存免二次
  // RPC；未命中任务现拉——DispatchPanel.tsx:660-667 同款按需拉取无预取）。
  const [workerSessionTaskId, setWorkerSessionTaskId] = useState<string | null>(
    null,
  )
  const workerRef = useRef<{
    readonly taskId: string
    readonly worker: string
    readonly parent?: string
  } | null>(null)
  const cards = load.cards
  const runningTaskId =
    view === 'list' && cards !== undefined
      ? (runningTaskOf(cards)?.taskId ?? null)
      : null
  useEffect(() => {
    if (onOpenWorkerSession === undefined || runningTaskId === null) {
      workerRef.current = null
      setWorkerSessionTaskId(null)
      return
    }
    let alive = true
    void fetchWorkerSession(makeClient(), {
      projectId,
      taskId: runningTaskId,
    }).then(({ worker, parent }) => {
      if (!alive) return
      workerRef.current =
        worker !== null ? { taskId: runningTaskId, worker, parent } : null
      setWorkerSessionTaskId(worker !== null ? runningTaskId : null)
    })
    return () => {
      alive = false
    }
  }, [projectId, runningTaskId, onOpenWorkerSession, makeClient])
  const handleOpenWorkerSession = useCallback(
    (taskId: string): void => {
      if (onOpenWorkerSession === undefined) return
      const cached = workerRef.current
      if (cached !== null && cached.taskId === taskId) {
        onOpenWorkerSession(cached.worker, cached.parent)
        return
      }
      void fetchWorkerSession(makeClient(), { projectId, taskId }).then(
        ({ worker, parent }) => {
          if (worker !== null) onOpenWorkerSession(worker, parent)
        },
      )
    },
    [onOpenWorkerSession, projectId, makeClient],
  )

  // 容器选项源失败 = 错误条 + 重试（fail-soft 呈现——不谎报真空空态）
  if (containers.cards === undefined && containers.error !== undefined) {
    return (
      <div className="dswf-tt" data-dswf-tt="">
        <ErrorBar
          className="dswf-tt-error"
          message={`容器装载失败：${containers.error.message}`}
          retryClassName="dswf-tt-retry"
          onRetry={retryContainers}
          anchor="data-dswf-tt-error"
          retryAnchor="data-dswf-tt-retry"
        />
      </div>
    )
  }

  return (
    <TasksTabBody
      search={search}
      activeStatuses={activeStatuses}
      options={options}
      containersLoading={
        containers.cards === undefined && containers.error === undefined
      }
      onToggleStatus={onToggleStatus}
      onClearStatuses={onClearStatuses}
      container={allScope ? undefined : resolved}
      allContainers={allScope && options.length > 0}
      view={view}
      containerMenuOpen={containerMenuOpen}
      containerFilter={containerFilter}
      onContainerFilterChange={setContainerFilter}
      viewMenuOpen={viewMenuOpen}
      onContainerSelect={handleContainerSelect}
      onViewChange={handleViewChange}
      onContainerMenuOpenChange={setContainerMenuOpen}
      onViewMenuOpenChange={setViewMenuOpen}
      load={load}
      onRetry={retry}
      diagResult={diagResult}
      onDiagnose={() => {
        void handleDiagnose()
      }}
      onDiagDismiss={handleDiagDismiss}
      {...(onStartSession !== undefined ? { onDiagSend: handleDiagSend } : {})}
      dispatchNotice={dispatchNotice}
      onDispatchNoticeDismiss={handleDispatchNoticeDismiss}
      onDispatch={() => {
        void handleDispatch()
      }}
      {...(onOpenTask !== undefined ? { onOpenTask } : {})}
      {...(onTransition !== undefined ? { onTransition } : {})}
      {...(onOpenWorkerSession !== undefined && workerSessionTaskId !== null
        ? { workerSessionTaskId }
        : {})}
      {...(onOpenWorkerSession !== undefined
        ? { onOpenWorkerSession: handleOpenWorkerSession }
        : {})}
      {...(activeTaskId !== undefined ? { activeTaskId } : {})}
    />
  )
}
