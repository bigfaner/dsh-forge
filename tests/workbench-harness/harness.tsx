// 测试壳控制条与挂载：宽度预设 / 浅深主题 / 激活态 / 会话位三态 / 四态覆盖层 / 次要块折叠场景——
// 全部状态经 data-dswf-* 锚暴露（所见即所得：显示的选中态 = 实际传入装配的属性）。
// 仅测试目录；直接挂载真实 plugins/forge 页面装配与布局框架，不经过任何打包产物。
import { useEffect, useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { ForgeWorkbenchPage } from '../../plugins/forge/ui/workbench/page/index.js'
import { HeaderSegment } from '../../plugins/forge/ui/workbench/page/header.js'
import { WorkbenchFrame } from '../../plugins/forge/ui/workbench/layout/index.js'
import type { WorkbenchPhase } from '../../plugins/forge/ui/workbench/layout/overlay.js'
import { fixtureService } from './fixture-service.js'
import {
  fixtureHandles,
  fixtureSessionHero,
  setFixtureProject,
} from './page-faces.js'
import { prototypeHandles } from './prototype-faces.js'
import {
  GoalTaskBody,
  GoalTaskCard,
} from '../../plugins/forge/ui/workbench/blocks/task-loop/goal-task-card.js'
import { DagView } from '../../plugins/forge/ui/workbench/blocks/task-loop/dag-view.js'
import { SwimlaneView } from '../../plugins/forge/ui/workbench/blocks/task-loop/swimlane-view.js'
import type { SessionSummaryPort } from '../../plugins/forge/ui/workbench/ports/session-summary.js'
import type { TaskCard, TaskGraphEdge } from '@dsh-forge/lib-api/dto/forge'
import {
  DetailModal,
  MilestoneDetail,
  RoadmapDetail,
  TaskModal,
  useEscSeam,
} from '../../plugins/forge/ui/workbench/detail/index.js'
import {
  BlockCardHeader,
  MultiSelectDropdown,
  SearchInput,
  StatusChip,
  statusesOf,
  type ForgeStatusKind,
} from '../../plugins/forge/ui/workbench/atomic/index.js'
import { SpecDetail } from '../../plugins/forge/ui/workbench/blocks/spec/spec-detail.js'
import {
  DocTree,
  ensureDocTreeStyles as ensureDocTreeScenarioStyles,
} from '../../plugins/forge/ui/workbench/blocks/spec/doc-tree.js'
import type { DocTreeDocsDto } from '../../plugins/forge/ui/workbench/blocks/spec/doc-tree-model.js'
import { RetroCard } from '../../plugins/forge/ui/workbench/blocks/task-loop/retro-card.js'
import {
  AttentionBlock,
  type AttentionDomainState,
} from '../../plugins/forge/ui/workbench/blocks/attention/attention-block.js'
import { RoadmapBlock } from '../../plugins/forge/ui/workbench/blocks/spec/roadmap-block.js'
import type {
  RoadmapLinkedSpec,
  RoadmapListItem,
} from '../../plugins/forge/ui/workbench/blocks/spec/roadmap-model.js'
import {
  SpecListBlock,
  type SpecListItem,
} from '../../plugins/forge/ui/workbench/blocks/spec/spec-list.js'
import { EmptyList } from '../../plugins/forge/ui/workbench/blocks/spec/empty-list.js'
import type {
  AttentionBugItem,
  AttentionDrill,
  AttentionFlowItem,
  AttentionTaskItem,
} from '../../plugins/forge/ui/workbench/blocks/attention/attention-model.js'
import type {
  CheckpointReadDto,
  ReviewTimelineEntry,
} from '@dsh-forge/lib-api/dto/forge'
import type {
  BugCard,
  BugWorkbenchPage,
  BugWorkbenchQuery,
} from '@dsh-forge/lib-api/dto/bugs'
import { BugsBlock } from '../../plugins/forge/ui/workbench/blocks/project/bugs-block.js'
import { BugDetailModal } from '../../plugins/forge/ui/workbench/detail/bug-detail-modal.js'

const FILTER_ALL_VALUE = '__all__'

// 筛选原子场景（任务 6）夹具：三块卡头（标题 + 条数 + 状态多选）与 forge 三域状态枚举。
// 条数口径所见即所得：未筛选「N 条」，勾选非「全部」状态后切「命中 / 总数 条」。
interface FilterFixtureItem {
  readonly key: string
  readonly status: string
}

const FILTER_FIXTURE_CARDS: readonly {
  readonly kind: ForgeStatusKind
  readonly title: string
  readonly items: readonly FilterFixtureItem[]
}[] = [
  {
    kind: 'roadmap',
    title: 'Roadmap 全景（夹具）',
    items: [
      { key: 'rm-1', status: 'pending' },
      { key: 'rm-2', status: 'in_progress' },
      { key: 'rm-3', status: 'awaiting_acceptance' },
      { key: 'rm-4', status: 'completed' },
    ],
  },
  {
    kind: 'spec',
    title: 'Spec 列表（夹具）',
    items: [
      { key: 'sp-1', status: 'draft' },
      { key: 'sp-2', status: 'awaiting_approval' },
      { key: 'sp-3', status: 'in_progress' },
      { key: 'sp-4', status: 'completed' },
    ],
  },
  {
    kind: 'bug',
    title: '缺陷（夹具）',
    items: [
      { key: 'bg-1', status: 'open' },
      { key: 'bg-2', status: 'fixed' },
      { key: 'bg-3', status: 'unresolved' },
      { key: 'bg-4', status: 'closed' },
    ],
  },
]

function FilterCard(props: {
  readonly kind: ForgeStatusKind
  readonly title: string
  readonly items: readonly FilterFixtureItem[]
}): ReactElement {
  const [selected, setSelected] = useState<readonly string[]>([])
  const [keyword, setKeyword] = useState('')
  const entries = statusesOf(props.kind)
  const options = [
    { value: FILTER_ALL_VALUE, label: '全部' },
    ...entries.map((entry) => ({ value: entry.value, label: entry.label })),
  ]
  const active = selected.filter((value) => value !== FILTER_ALL_VALUE)
  const hitItem = (item: FilterFixtureItem): boolean =>
    (active.length === 0 || active.includes(item.status)) &&
    (keyword === '' || item.key.includes(keyword))
  const hits = props.items.filter(hitItem)
  const hit = hits.length
  const filtered =
    active.length === 0 && keyword === ''
      ? undefined
      : { hit, total: props.items.length }
  return (
    <section
      className="dswf-wb-block"
      data-dswf-fx-filter-card={props.kind}
      style={{ minHeight: 'auto', maxHeight: 'none' }}
    >
      <BlockCardHeader
        title={props.title}
        count={props.items.length}
        filtered={filtered}
        anchor={props.kind}
        trailing={
          <>
            <MultiSelectDropdown
              options={options}
              selected={selected}
              onSelectionChange={setSelected}
              allValue={FILTER_ALL_VALUE}
              leading="状态："
              anchor={props.kind}
            />
            <SearchInput
              value={keyword}
              onValueChange={setKeyword}
              active={filtered !== undefined}
              onReset={() => {
                setSelected([])
                setKeyword('')
              }}
              placeholder="关键词"
              anchor={props.kind}
            />
          </>
        }
      />
      <div className="dswf-wb-block-body">
        {hits.map((item) => {
          const entry = entries.find((e) => e.value === item.status)
          if (entry === undefined) return null
          return (
            <div
              key={item.key}
              data-dswf-fx-filter-row={item.key}
              style={{ display: 'flex', gap: 8, padding: '4px 14px' }}
            >
              <span>{item.key}</span>
              <StatusChip status={entry.tone} label={entry.label} />
            </div>
          )
        })}
      </div>
    </section>
  )
}

function FiltersScenario(): ReactElement {
  return (
    <div data-dswf-fx-filters="">
      {FILTER_FIXTURE_CARDS.map((card) => (
        <FilterCard
          key={card.kind}
          kind={card.kind}
          title={card.title}
          items={card.items}
        />
      ))}
    </div>
  )
}

const WIDTH_PRESETS = [2100, 1440, 788] as const
type WidthPreset = (typeof WIDTH_PRESETS)[number]

const PHASE_OPTIONS = ['loading', 'empty', 'error', 'ready'] as const
type PhaseOption = WorkbenchPhase

const SESSION_MODES = ['visible', 'hidden', 'empty'] as const
type SessionMode = (typeof SESSION_MODES)[number]

const BLOCKS_SCENARIOS = [
  'page',
  'secondary',
  'crumb',
  'ac-wire',
  'stack',
  'task-modal',
  'filters',
  'spec-detail',
  'spec-detail-docs',
  'doc-tree',
  'retro',
  'attention',
  'attention-degraded',
  'roadmap',
  'spec-list',
  'bugs',
  'detail-links',
] as const
type BlocksScenario = (typeof BLOCKS_SCENARIOS)[number]

const BLOCKS_LABELS: Record<BlocksScenario, string> = {
  page: '页面装配',
  secondary: '堆叠不折叠',
  crumb: '面包屑',
  'ac-wire': 'AC 连线',
  stack: '叠层浮层',
  'task-modal': '任务弹窗',
  filters: '筛选原子',
  'spec-detail': 'Spec 详情',
  'spec-detail-docs': '详情·文档树',
  'doc-tree': '关联文档树',
  retro: '复盘卡',
  attention: '需关注',
  'attention-degraded': '需关注·缺陷域缺席',
  roadmap: 'Roadmap 全景',
  'spec-list': 'Spec 列表',
  bugs: '缺陷',
  'detail-links': '详情连线浮层',
}

const CRUMB_DIRECTORIES = [
  {
    label: '文档位置',
    path: 'Z:\\project\\dsh\\dsh-forge\\.forge',
    reachable: true,
  },
  {
    label: 'Worktree根目录',
    path: 'Z:\\project\\dsh\\dsh-forge\\.forge\\worktrees\\plugins',
    reachable: true,
  },
  { label: 'forge 根', path: 'Z:\\project\\dsh\\dsh-forge', reachable: true },
  { label: '知识库根', path: 'Z:\\missing\\knowledge-root', reachable: false },
] as const

const EMPTY_MESSAGE = '主区暂无内容（夹具）'
const ERROR_MESSAGE = '模拟加载失败（夹具）'

// 页面装配场景真实块夹具读面（模块级单例——整页 follow 流与项目跟随面同源）。
// 原型对照场景（dataset=prototype）换挂 prototype-dataset 读面——壳渲染原型同一数据集。
const harnessQuery =
  typeof globalThis.location === 'object' && globalThis.location !== null
    ? new URLSearchParams(globalThis.location.search)
    : new URLSearchParams()
const pageHandles =
  harnessQuery.get('dataset') === 'prototype'
    ? prototypeHandles()
    : fixtureHandles()

// 会话位 hero 夹具（disc-65 取证）：模块级单例，handles 身份随场景档位稳定
const heroUnbound = fixtureSessionHero(false)
const heroBound = fixtureSessionHero(true)
const HANDLES_HIDDEN_SESSION = { ...pageHandles, sessionHero: heroUnbound }
const HANDLES_BOUND_SESSION = { ...pageHandles, sessionHero: heroBound }

function ControlButton(props: {
  readonly ctl: string
  readonly value: string
  readonly label: string
  readonly selected: boolean
  readonly onSelect: () => void
}): ReactElement {
  return (
    <button
      type="button"
      className="dswf-fx-btn"
      data-dswf-ctl={props.ctl}
      data-dswf-ctl-value={props.value}
      data-dswf-ctl-selected={props.selected ? '' : undefined}
      onClick={props.onSelect}
    >
      {props.label}
    </button>
  )
}

export function SessionNode(props: {
  readonly mode: SessionMode
}): ReactElement | null {
  if (props.mode === 'empty') return null
  return (
    <div
      className="dswf-fx-session-node"
      data-dswf-fixture-session-node=""
      hidden={props.mode === 'hidden'}
    >
      原生会话节点（夹具替身）
    </div>
  )
}

/** 堆叠不折叠场景块体：内容高于并排行轨道（388px）——堆叠态应完整呈现（用户裁决 A：不折叠）。 */
function TallBlockContent(props: { readonly anchor: string }): ReactElement {
  return <div className="dswf-fx-tall" data-dswf-fx-tall={props.anchor} />
}

/** 折叠场景四块：主要块通栏/两列，次要块（需关注、缺陷）在纵向堆叠态带折叠标记。 */
const SECONDARY_SCENARIO_BLOCKS = [
  { title: '主要一（夹具）', content: <TallBlockContent anchor="primary-1" /> },
  { title: '主要二（夹具）', content: <TallBlockContent anchor="primary-2" /> },
  {
    title: '需关注（夹具）',
    secondary: true,
    content: <TallBlockContent anchor="secondary-watch" />,
  },
  {
    title: '缺陷（夹具）',
    secondary: true,
    content: <TallBlockContent anchor="secondary-bugs" />,
  },
] as const

// AC 连线场景数据（夹具替身只落测试目录）：覆盖精确对齐、前缀对齐、不可对齐、
// ×2 承载与执行会话三态（运行中 / 已结束 / 概要缺席）。
const AC_WIRE_GOALS = [
  {
    goalKey: 'g1',
    label: 'G1',
    name: 'AC 连线视图呈现',
    acs: [
      { acKey: 'a1', criterion: '左列按 Goal 分组呈现 AC 清单' },
      { acKey: 'a2', criterion: '连线按判据对齐规则逐条推导' },
    ],
  },
  {
    goalKey: 'g2',
    label: 'G2',
    name: '任务行承载会话信息',
    acs: [{ acKey: 'a3', criterion: '任务行次行呈现执行会话' }],
  },
] as const

const AC_WIRE_TASKS = [
  {
    taskKey: 't1',
    localId: '3.1',
    title: 'AC 连线视图精确对齐呈现',
    status: 'completed' as const,
    criteria: ['左列按 Goal 分组呈现 AC 清单'],
    sessionIds: ['s-live'],
  },
  {
    taskKey: 't2',
    localId: '3.2',
    title: '连线按判据对齐规则逐条推导的连线呈现',
    status: 'in_progress' as const,
    criteria: ['连线按判据对齐规则逐条推导的连线呈现'],
    sessionIds: ['s-live', 's-ended'],
  },
  {
    taskKey: 't3',
    localId: '3.3',
    title: '判据与 AC 全对不上的任务',
    status: 'pending' as const,
    criteria: ['与任何 Goal AC 都对不上的判据'],
    sessionIds: ['s-gone'],
  },
  {
    taskKey: 't4',
    localId: '3.4',
    title: '与 3.1 承载同一 AC 的任务',
    status: 'blocked' as const,
    criteria: ['左列按 Goal 分组呈现 AC 清单'],
    sessionIds: [],
  },
] as const

const AC_WIRE_SESSION_SUMMARY: SessionSummaryPort = {
  summaryOf: (sessionId) => {
    if (sessionId === 's-live') {
      return { title: '实现 AC 连线视图（运行中）', ended: false }
    }
    if (sessionId === 's-ended') {
      return { title: '夹具已结束会话', ended: true }
    }
    return undefined
  },
}

// DAG / 泳道场景任务卡夹具（任务 18 真实视图）：taskId = AC_WIRE_TASKS 的 taskKey 同值，
// openTask 回调直通任务详情浮层。DAG 含回边（t3 → t2 与 t2 → t3 成环——布局剔除不炸）、
// 前置完成绿边（t1 → t2）、fix 任务（t5 源 t1）与深链（t6..t16——62vh 视口帽内滚取证）。
function taskCardOf(
  overrides: Partial<TaskCard> &
    Pick<TaskCard, 'taskId' | 'localId' | 'title' | 'taskStatus'>,
): TaskCard {
  return {
    slug: 'forge-workbench-panorama',
    taskType: 'feature',
    prerequisites: [],
    sessionCount: 0,
    containerSlug: 'forge-workbench-panorama',
    ...overrides,
  }
}

const DAG_TASKS: readonly TaskCard[] = [
  taskCardOf({
    taskId: 't1',
    localId: '3.1',
    title: 'AC 连线视图精确对齐呈现',
    taskStatus: 'completed',
    actualDurationMs: 5_400_000,
  }),
  taskCardOf({
    taskId: 't2',
    localId: '3.2',
    title: '连线按判据对齐规则逐条推导的连线呈现',
    taskStatus: 'in_progress',
    sessionCount: 2,
  }),
  taskCardOf({
    taskId: 't3',
    localId: '3.3',
    title: '判据与 AC 全对不上的任务',
    taskStatus: 'pending',
  }),
  taskCardOf({
    taskId: 't4',
    localId: '3.4',
    title: '与 3.1 承载同一 AC 的任务',
    taskStatus: 'blocked',
  }),
  taskCardOf({
    taskId: 't5',
    localId: '3.5',
    title: '修复 AC 连线锚点漂移（fix 源 3.1）',
    taskStatus: 'completed',
    actualDurationMs: 1_800_000,
    sourceTask: { slug: 'forge-workbench-panorama', localId: '3.1' },
  }),
  ...Array.from(
    { length: 11 },
    (_, index): TaskCard =>
      taskCardOf({
        taskId: `t${index + 6}`,
        localId: `3.${index + 6}`,
        title: `DAG 深链节点 ${index + 6}（62vh 内滚取证）`,
        taskStatus: 'pending',
      }),
  ),
]

const DAG_EDGES: readonly TaskGraphEdge[] = [
  { taskId: 't2', prerequisiteId: 't1', origin: 'manual' },
  { taskId: 't3', prerequisiteId: 't2', origin: 'manual' },
  { taskId: 't2', prerequisiteId: 't3', origin: 'manual' },
  { taskId: 't4', prerequisiteId: 't2', origin: 'manual' },
  ...Array.from(
    { length: 10 },
    (_, index): TaskGraphEdge => ({
      taskId: `t${index + 7}`,
      prerequisiteId: `t${index + 6}`,
      origin: 'manual',
    }),
  ),
]

// 泳道场景任务卡夹具（八态分列取证）：覆盖 fix 章、两行长标题、完成耗时、会话挂接计数、
// 空列（interrupted / skipped / rejected 无卡）与纵向滚动（completed 列 12 张卡）。
const SWIM_TASKS: readonly TaskCard[] = [
  taskCardOf({
    taskId: 't1',
    localId: '3.1',
    title: 'AC 连线视图精确对齐呈现',
    taskStatus: 'completed',
    actualDurationMs: 5_400_000,
    sessionCount: 1,
  }),
  ...Array.from(
    { length: 11 },
    (_, index): TaskCard =>
      taskCardOf({
        taskId: `sc${index}`,
        localId: `4.${index + 1}`,
        title:
          index === 0
            ? '超长标题夹具：泳道卡片两行截断与完成耗时、会话挂接计数呈现的取证样例'
            : `泳道已完成卡 ${index + 1}`,
        taskStatus: 'completed',
        actualDurationMs: 3_600_000,
        ...(index === 1
          ? {
              sourceTask: {
                slug: 'forge-workbench-panorama',
                localId: '3.1',
              } satisfies TaskCard['sourceTask'],
            }
          : {}),
      }),
  ),
  taskCardOf({
    taskId: 't2',
    localId: '3.2',
    title: '连线按判据对齐规则逐条推导的连线呈现',
    taskStatus: 'in_progress',
    sessionCount: 2,
  }),
  taskCardOf({
    taskId: 't3',
    localId: '3.3',
    title: '判据与 AC 全对不上的任务',
    taskStatus: 'pending',
  }),
  taskCardOf({
    taskId: 't4',
    localId: '3.4',
    title: '与 3.1 承载同一 AC 的任务',
    taskStatus: 'blocked',
  }),
  taskCardOf({
    taskId: 't5',
    localId: '3.5',
    title: '挂起任务夹具',
    taskStatus: 'suspended',
  }),
]

// AC 连线场景：行内展开/收起任务详情 + 详情内会话三态（运行中可点开该会话、
// 已结束与不可用不可点）；打开会话动作记录到状态条（所见即所得）。DAG/泳道视图 = 任务 18
// 真实视图（lib layoutDag / swimColumnsOf 布局），消费本卡下发的 openTask 回调 +
// openTaskFromKeyboard 键序（回车/空格同等触发打开任务详情浮层）。
// 延迟读面：?delayed=1 时夹具数据挂载后异步到达——复现真机「数据异步到达后连线不出现」
// 的时序（挂载时无数据，随后到达）。到货状态经 data-dswf-fx-delay-loaded 锚暴露（所见即所得）。
const DELAYED_QUERY = harnessQuery.get('delayed') === '1'
const DELAYED_DATA_MS = 400

function useDelayedFixtureData(): boolean {
  const [loaded, setLoaded] = useState(!DELAYED_QUERY)
  useEffect(() => {
    if (loaded) return
    const timer = setTimeout(() => setLoaded(true), DELAYED_DATA_MS)
    return () => clearTimeout(timer)
  }, [loaded])
  return loaded
}

function DelayLoadedMarker(props: { readonly loaded: boolean }): ReactElement {
  return (
    <div data-dswf-fx-delay-loaded={props.loaded ? '' : undefined}>
      {props.loaded ? '夹具数据已到达' : '等待夹具数据'}
    </div>
  )
}

function AcWireScenario(): ReactElement {
  const [openedSession, setOpenedSession] = useState<string | undefined>(
    undefined,
  )
  const loaded = useDelayedFixtureData()
  const openSession = {
    openSession: (sessionId: string): void => setOpenedSession(sessionId),
  }
  return (
    <>
      <DelayLoadedMarker loaded={loaded} />
      <GoalTaskCard
        anchor="ac-wire"
        goals={loaded ? AC_WIRE_GOALS : []}
        tasks={loaded ? AC_WIRE_TASKS : []}
        sessionSummary={AC_WIRE_SESSION_SUMMARY}
        openSession={openSession}
        renderDagView={(openTask) => (
          <DagView cards={DAG_TASKS} edges={DAG_EDGES} onOpenTask={openTask} />
        )}
        renderSwimlaneView={(openTask) => (
          <SwimlaneView cards={SWIM_TASKS} onOpenTask={openTask} />
        )}
      />
      <div data-dswf-fx-opened-session={openedSession ?? ''}>
        {openedSession === undefined ? '未打开会话' : `已打开 ${openedSession}`}
      </div>
    </>
  )
}

// 叠层浮层场景（detail/ 壳取证）：任务弹窗 → 任务详情 → 状态切换（M3 弹窗的夹具替身）
// 三层夹具 + 弹窗内非 dialog 层（下拉夹具，经 useEscSeam 捕获缝先吃 Esc）。
function StackSeamPopover(props: {
  readonly open: boolean
  readonly onClose: () => void
}): ReactElement | null {
  useEscSeam((event) => {
    if (event.key !== 'Escape') return false
    props.onClose()
    return true
  }, props.open)
  if (!props.open) return null
  return (
    <div className="dswf-fx-popover" data-dswf-stack-popover="">
      弹窗内下拉（非 dialog 层，夹具）
    </div>
  )
}

function StackScenario(): ReactElement {
  const [taskModalOpen, setTaskModalOpen] = useState(false)
  const [taskDetailOpen, setTaskDetailOpen] = useState(false)
  const [statusOpen, setStatusOpen] = useState(false)
  const [popoverOpen, setPopoverOpen] = useState(false)
  return (
    <>
      <div className="dswf-fx-stack-scroll" data-dswf-stack-scroll="">
        <div className="dswf-fx-stack-row" />
        <button
          type="button"
          className="dswf-fx-btn"
          data-dswf-stack-open=""
          onClick={() => setTaskModalOpen(true)}
        >
          打开任务弹窗
        </button>
        <div className="dswf-fx-stack-row" />
        <div className="dswf-fx-stack-row" />
        <div className="dswf-fx-stack-row" />
        {Array.from({ length: 24 }, (_, index) => (
          <div key={index} className="dswf-fx-stack-row" />
        ))}
      </div>
      <DetailModal
        open={taskModalOpen}
        onClose={() => setTaskModalOpen(false)}
        title="任务 · 夹具 Spec"
        closeLabel="关闭"
        width="wide"
      >
        <button
          type="button"
          className="dswf-fx-btn"
          data-dswf-stack-open-detail=""
          onClick={() => setTaskDetailOpen(true)}
        >
          打开任务详情
        </button>
        <button
          type="button"
          className="dswf-fx-btn"
          data-dswf-stack-popover-btn=""
          onClick={() => setPopoverOpen(true)}
        >
          打开下拉（夹具）
        </button>
        <StackSeamPopover
          open={popoverOpen}
          onClose={() => setPopoverOpen(false)}
        />
      </DetailModal>
      <DetailModal
        open={taskDetailOpen}
        onClose={() => setTaskDetailOpen(false)}
        title="任务详情 · 3.1"
        closeLabel="关闭"
        width="regular"
      >
        <button
          type="button"
          className="dswf-fx-btn"
          data-dswf-stack-open-status=""
          onClick={() => setStatusOpen(true)}
        >
          切换状态（夹具）
        </button>
      </DetailModal>
      <DetailModal
        open={statusOpen}
        onClose={() => setStatusOpen(false)}
        title="切换状态（夹具）"
        closeLabel="关闭"
        width="compact"
      >
        <p data-dswf-stack-status-body="">M3 状态切换弹窗夹具替身（第三层）</p>
      </DetailModal>
    </>
  )
}

// 任务弹窗场景（任务 17）：Spec 列表「任务」按钮形态——打开 TaskModal（宽档 1120 上限、
// 标题「任务 · <Spec 标题>」、slug + N 条任务 + 三视图切换，主体 = GoalTaskBody 弹窗变体）；
// 附 0 任务 Spec 夹具（DAG / 泳道下「该 Spec 暂无任务」）。DAG/泳道视图 = 任务 18 真实视图。
function TaskModalScenario(): ReactElement {
  const [open, setOpen] = useState(false)
  const [emptyOpen, setEmptyOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="dswf-fx-btn"
        data-dswf-task-modal-open=""
        onClick={() => setOpen(true)}
      >
        任务（夹具）
      </button>
      <button
        type="button"
        className="dswf-fx-btn"
        data-dswf-task-modal-open-empty=""
        onClick={() => setEmptyOpen(true)}
      >
        任务 · 0 任务（夹具）
      </button>
      <TaskModal
        open={open}
        onClose={() => setOpen(false)}
        specSlug="forge-workbench-panorama"
        specTitle="工作台 M2：概览与 Spec 详情"
        tasks={AC_WIRE_TASKS}
        renderBody={(view, onViewChange) => (
          <GoalTaskBody
            goals={AC_WIRE_GOALS}
            tasks={AC_WIRE_TASKS}
            sessionSummary={AC_WIRE_SESSION_SUMMARY}
            variant="modal"
            view={view}
            onViewChange={onViewChange}
            renderDagView={(openTask) => (
              <DagView
                cards={DAG_TASKS}
                edges={DAG_EDGES}
                onOpenTask={openTask}
              />
            )}
            renderSwimlaneView={(openTask) => (
              <SwimlaneView cards={SWIM_TASKS} onOpenTask={openTask} />
            )}
          />
        )}
      />
      <TaskModal
        open={emptyOpen}
        onClose={() => setEmptyOpen(false)}
        specSlug="zero-task-spec"
        specTitle="零任务 Spec（夹具）"
        tasks={[]}
        renderBody={(view, onViewChange) => (
          <GoalTaskBody
            goals={[]}
            tasks={[]}
            variant="modal"
            view={view}
            onViewChange={onViewChange}
          />
        )}
      />
    </>
  )
}

// Spec 详情场景（任务 22）：三卡装配壳 + 基本信息卡 248px 两栏字段网格取证数据——
// 覆盖 6+2 格排列、Roadmap/里程碑缺席「—」、档位 mut 胶囊、slug 等宽、时间戳格式化。
function SpecDetailScenario(): ReactElement {
  return (
    <SpecDetail
      basic={{
        title: '工作台 M2：概览与 Spec 详情',
        slug: 'forge-workbench-panorama',
        status: 'in_progress',
        tiers: ['ui', 'internal-api', 'function'],
        acCount: 61,
        updatedAt: '2026-12-16T21:28:35+08:00',
      }}
    />
  )
}

// 详情页关联文档树场景：SpecDetail 装配层喂入 docTree 读面夹具——
// 基本信息卡右栏不再是空占位；点文件行经 D6 打开缝回调记录到状态条（所见即所得）。
function SpecDetailDocsScenario(): ReactElement {
  const [opened, setOpened] = useState('')
  return (
    <>
      <SpecDetail
        basic={{
          title: '工作台 M2：概览与 Spec 详情',
          slug: 'forge-workbench-panorama',
          status: 'in_progress',
          tiers: ['ui', 'internal-api', 'function'],
          acCount: 61,
          updatedAt: '2026-12-16T21:28:35+08:00',
          docs: DOC_TREE_FIXTURE,
          onOpenDoc: (absPath) => setOpened(docLabelOf(absPath)),
        }}
      />
      <div data-dswf-fx-opened-doc={opened}>
        {opened === '' ? '未打开文档' : `已打开 ${opened}`}
      </div>
    </>
  )
}

// 关联文档树场景（任务 23）：D11 读面 DTO 夹具——多层目录、2 悬空文件、根级文件；
// 点文件经打开文档缝回调记录到状态条（所见即所得）。右栏壳按基本信息卡 .bi-sub 形态
// 搭建（固定 248px 卡高、竖分隔线），树面板超出即在列表内滚动。
/** 状态条显示文件名（absPath 尾段）——展示层取短名，路径承载在节点 absPath */
function docLabelOf(absPath: string): string {
  return absPath.split('/').pop() ?? absPath
}

const DOC_TREE_FIXTURE: DocTreeDocsDto = {
  root: [
    {
      name: 'notes.md',
      kind: 'file',
      dangling: false,
      absPath: 'Z:/fixture/.forge/notes.md',
    },
    {
      name: 'spec.md',
      kind: 'file',
      dangling: true,
      absPath: 'Z:/fixture/.forge/specs/demo/spec.md',
    },
    {
      name: 'design',
      kind: 'dir',
      children: [
        {
          name: 'design.md',
          kind: 'file',
          dangling: false,
          absPath: 'Z:/fixture/.forge/design/design.md',
        },
        {
          name: 'ui-usage.md',
          kind: 'file',
          dangling: false,
          absPath: 'Z:/fixture/.forge/design/ui-usage.md',
        },
        {
          name: 'arch',
          kind: 'dir',
          children: [
            {
              name: 'architecture.md',
              kind: 'file',
              dangling: false,
              absPath: 'Z:/fixture/.forge/design/arch/architecture.md',
            },
            {
              name: 'missing.md',
              kind: 'file',
              dangling: true,
              absPath: 'Z:/fixture/.forge/design/arch/missing.md',
            },
          ],
        },
      ],
    },
  ],
  registered: 7,
  dangling: 2,
  countLabel: '5 篇在册 · 2 篇悬空',
}

function DocTreeScenario(): ReactElement {
  ensureDocTreeScenarioStyles()
  const [opened, setOpened] = useState('')
  return (
    <>
      <section
        className="dswf-wb-block"
        data-dswf-fx-doc-tree-card=""
        style={{
          height: 248,
          minHeight: 0,
          maxHeight: 'none',
          boxSizing: 'border-box',
        }}
      >
        <BlockCardHeader title="基本信息（夹具）" />
        <div
          className="dswf-wb-block-body"
          style={{ display: 'flex', overflow: 'hidden' }}
        >
          <div style={{ flex: '0 0 54%' }} />
          <div
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              borderLeft: '0.5px solid var(--dsw-alias-border-l2)',
            }}
          >
            <DocTree
              docs={DOC_TREE_FIXTURE}
              onOpenFile={(absPath) => setOpened(docLabelOf(absPath))}
            />
          </div>
        </div>
      </section>
      <div data-dswf-fx-opened-doc={opened}>
        {opened === '' ? '未打开文档' : `已打开 ${opened}`}
      </div>
    </>
  )
}

// 复盘卡场景（任务 24）：任务 4 读面 DTO 夹具——检查点 / 任务创建 / 成功与阻塞结算 /
// 缺陷四类条目 + 批量创建合并；右栏硬指标与流程计数取 checkpointRead 形状。
const RETRO_TIMELINE: readonly ReviewTimelineEntry[] = [
  {
    kind: 'checkpoint',
    at: '2026-12-14T09:30:05+08:00',
    mark: 'first-pass-complete',
    baseCommitHash: 'abc1234567def0',
    tasksTotal: 7,
    commitsTotal: 10,
    fixesTotal: 1,
    evidenceDebtsTotal: 0,
  },
  {
    kind: 'task-created',
    at: '2026-12-14T10:12:30+08:00',
    tasks: [
      {
        taskId: 't1',
        slug: 'forge-workbench-panorama',
        localId: '3.1',
        title: '实现 AC 连线视图',
      },
      {
        taskId: 't2',
        slug: 'forge-workbench-panorama',
        localId: '3.2',
        title: '连线按判据对齐规则推导',
      },
    ],
  },
  {
    kind: 'settlement',
    at: '2026-12-15T16:42:10+08:00',
    taskId: 't1',
    slug: 'forge-workbench-panorama',
    localId: '3.1',
    title: '实现 AC 连线视图',
    result: 'success',
    summary: '三卡装配与连线呈现完成',
  },
  {
    kind: 'settlement',
    at: '2026-12-15T21:00:00+08:00',
    taskId: 't2',
    slug: 'forge-workbench-panorama',
    localId: '3.2',
    title: '连线按判据对齐规则推导',
    result: 'blocked',
    blockedReason: '锚点漂移待归因，先过阻塞结算',
    rootCause: 'new-problem',
  },
  {
    kind: 'bug',
    at: '2026-12-16T08:20:44+08:00',
    bugId: 'bug-9f2a',
    summary: '连线端点错位',
    status: 'open',
    errorType: 'geometry-drift',
  },
]

const RETRO_READ: CheckpointReadDto = {
  marks: [
    {
      mark: 'first-pass-complete',
      createdAt: '2026-12-14T09:30:05+08:00',
      baseCommitHash: 'abc1234567def0',
      tasksTotal: 7,
      commitsTotal: 10,
      fixesTotal: 1,
      evidenceDebtsTotal: 0,
    },
  ],
  metrics: {
    firstPassRate: 0.714,
    reworkRatio: 0.4,
    reviewWaves: 2,
    fixDensity: 0.1428,
  },
  counts: { tasks: 7, settled: 5, blocked: 2, bugs: 3 },
}

function RetroScenario(): ReactElement {
  return (
    <RetroCard
      slug="forge-workbench-panorama"
      timeline={RETRO_TIMELINE}
      read={RETRO_READ}
    />
  )
}

// 需关注块场景（任务 19）：三域夹具——阻塞/中断/已完成任务、open/unresolved/closed 缺陷、
// 待验收 Roadmap / 待评审 Spec / 已完成里程碑；点条目下钻记录到状态条（所见即所得）。
// degraded 变体：缺陷域缺席（单域降级，「未关闭缺陷暂不可用」+ 重试）。
const ATTENTION_TASKS: readonly AttentionTaskItem[] = [
  {
    slug: 'forge-workbench-panorama',
    localId: '3.2',
    title: '阻塞任务（夹具）',
    status: 'blocked',
  },
  {
    slug: 'forge-workbench-panorama',
    localId: '3.3',
    title: '中断任务（夹具）',
    status: 'interrupted',
  },
  {
    slug: 'forge-workbench-panorama',
    localId: '3.1',
    title: '已完成任务（夹具）',
    status: 'completed',
  },
]

const ATTENTION_BUGS: readonly AttentionBugItem[] = [
  {
    bugId: 'bug-a1',
    summary: '连线端点错位（夹具）',
    status: 'open',
    errorType: 'geometry-drift',
  },
  {
    bugId: 'bug-b2',
    summary: '偶发构建失败（夹具）',
    status: 'unresolved',
    errorType: 'flaky-build',
  },
  {
    bugId: 'bug-c3',
    summary: '锚点漂移（夹具）',
    status: 'closed',
    errorType: 'anchor-drift',
  },
]

const ATTENTION_FLOWS: readonly AttentionFlowItem[] = [
  {
    key: 'forge-workbench',
    kind: 'roadmap',
    title: '工作台（夹具）',
    status: 'awaiting_acceptance',
  },
  {
    key: 'forge-workbench-panorama',
    kind: 'spec',
    title: '概览与 Spec 详情（夹具）',
    status: 'awaiting_approval',
  },
  {
    key: 'forge-workbench#M2',
    kind: 'milestone',
    title: 'M2 概览与详情（夹具）',
    status: 'completed',
    rmSlug: 'forge-workbench',
  },
]

function AttentionScenario(props: {
  readonly degradedBugs: boolean
}): ReactElement {
  const [drilled, setDrilled] = useState<string>('')
  const [retryCount, setRetryCount] = useState(0)
  const domains = {
    tasks: {
      phase: 'ready',
      items: ATTENTION_TASKS,
    } satisfies AttentionDomainState<AttentionTaskItem>,
    bugs: (props.degradedBugs
      ? { phase: 'unavailable', items: [] }
      : {
          phase: 'ready',
          items: ATTENTION_BUGS,
        }) satisfies AttentionDomainState<AttentionBugItem>,
    flows: {
      phase: 'ready',
      items: ATTENTION_FLOWS,
    } satisfies AttentionDomainState<AttentionFlowItem>,
  }
  return (
    <>
      <AttentionBlock
        {...domains}
        onRetryDomain={() => setRetryCount((count) => count + 1)}
        onDrill={(drill: AttentionDrill) => setDrilled(drillDescription(drill))}
      />
      <div data-dswf-fx-opened-drill={drilled}>
        {drilled === '' ? '未下钻' : `已下钻 ${drilled}`}
      </div>
      <div data-dswf-fx-attention-retry-count={String(retryCount)} />
    </>
  )
}

function drillDescription(drill: AttentionDrill): string {
  if (drill.kind === 'bug') return `bug:${drill.bugId}`
  if (drill.kind === 'roadmap') return `roadmap:${drill.rmSlug}`
  if (drill.kind === 'milestone')
    return `milestone:${drill.rmSlug}#${drill.key}`
  return `spec:${drill.slug}@${drill.anchor}${drill.anchorKey === undefined ? '' : `:${drill.anchorKey}`}`
}

// Roadmap 全景场景（任务 11）：12 条 Roadmap（默认 10 条 + 展开更多）；首条 in_progress
// 挂 12 个里程碑（卡分页 +10、now 态蓝描边、超长标题单行省略）；D10 所挂 Spec 按里程碑
// 现取——m1 两完成 / m2 一实现中一草稿 / m3 空（「暂无 Spec」）/ m4 起无读面（空区）。
function milestoneOf(
  id: string,
  seq: number,
  status: RoadmapListItem['status'],
  title = `里程碑 ${seq}`,
): RoadmapListItem['milestones'][number] {
  return { milestoneId: id, seq, title, status }
}

const ROADMAP_FIXTURE: readonly RoadmapListItem[] = [
  {
    slug: 'forge-workbench',
    status: 'in_progress',
    brief: 'Forge 业务整页工作台：骨架与布局先行，M2 接入概览与详情（夹具）',
    acCount: 18,
    milestones: [
      milestoneOf('wm-1', 1, 'completed'),
      milestoneOf(
        'wm-2',
        2,
        'in_progress',
        '超长标题夹具：M2 概览与 Spec 详情的里程碑标题单行省略取证样例（不换行）',
      ),
      milestoneOf('wm-3', 3, 'pending'),
      ...Array.from({ length: 9 }, (_, index) =>
        milestoneOf(`wm-${index + 4}`, index + 4, 'pending'),
      ),
    ],
  },
  {
    slug: 'forge-workbench-panorama',
    status: 'awaiting_acceptance',
    brief: 'M2 全景与下钻：Roadmap 全景、Spec 列表、需关注与缺陷（夹具）',
    acCount: 61,
    milestones: [milestoneOf('pm-1', 1, 'completed')],
  },
  {
    slug: 'forge-npm-publish',
    status: 'pending',
    brief: '发包链路与版本标签（夹具）',
    acCount: 7,
    milestones: [],
  },
  {
    slug: 'forge-single-package-install',
    status: 'completed',
    brief: '单包安装通道收敛（夹具）',
    acCount: 9,
    milestones: [milestoneOf('sm-1', 1, 'completed')],
  },
  ...Array.from(
    { length: 8 },
    (_, index): RoadmapListItem => ({
      slug: `padding-rm-${index + 1}`,
      status: index % 2 === 0 ? 'pending' : 'completed',
      brief: `填充 Roadmap ${index + 1}（默认 10 条与展开更多取证）`,
      acCount: index + 1,
      milestones: [],
    }),
  ),
]

const ROADMAP_LINKED_SPECS: Readonly<
  Record<string, readonly RoadmapLinkedSpec[]>
> = {
  'wm-1': [
    {
      slug: 'forge-workbench-page-shell',
      title: 'Forge 整页承载骨架',
      status: 'completed',
    },
    {
      slug: 'forge-workbench-layout',
      title: '布局框架与断点',
      status: 'completed',
    },
  ],
  'wm-2': [
    {
      slug: 'forge-workbench-panorama',
      title: '工作台 M2：概览与 Spec 详情',
      status: 'in_progress',
    },
    {
      slug: 'forge-workbench-milestone-ops',
      title: '里程碑操作（夹具）',
      status: 'draft',
    },
  ],
  'wm-3': [],
}

function RoadmapScenario(): ReactElement {
  const [opened, setOpened] = useState('')
  return (
    <>
      <RoadmapBlock
        roadmaps={ROADMAP_FIXTURE}
        linkedSpecs={(milestoneId) =>
          Promise.resolve(ROADMAP_LINKED_SPECS[milestoneId] ?? [])
        }
        onOpenRoadmap={(slug) => setOpened(`roadmap:${slug}`)}
        onOpenMilestone={(roadmapSlug, milestoneId) =>
          setOpened(`milestone:${roadmapSlug}#${milestoneId}`)
        }
        onOpenSpec={(slug) => setOpened(`spec:${slug}`)}
      />
      <div data-dswf-fx-opened-roadmap={opened}>
        {opened === '' ? '未打开' : `已打开 ${opened}`}
      </div>
    </>
  )
}

// Spec 列表场景（任务 13）：12 条 Spec（默认 10 条 + 展开更多 2）——两行形态（名称/胶囊/AC 条数/任务钮 +
// Roadmap › 里程碑次行）、未挂里程碑与挂 Roadmap 未挂里程碑变体；点行与点「任务」钮分别记录到状态条
//（任务钮不触发行点击），空态块与 EmptyList 共用统一文案与「清除过滤」。
const SPEC_LIST_FIXTURE: readonly SpecListItem[] = [
  {
    slug: 'forge-workbench-panorama',
    title: '工作台 M2：概览与 Spec 详情',
    status: 'in_progress',
    acCount: 61,
    roadmapTitle: 'forge-workbench',
    milestoneLabel: 'M2 概览与 Spec 详情',
  },
  {
    slug: 'forge-workbench-milestone-ops',
    title: '里程碑操作（夹具）',
    status: 'awaiting_acceptance',
    acCount: 9,
    roadmapTitle: 'forge-workbench',
    milestoneLabel: 'M3 里程碑操作',
  },
  {
    slug: 'forge-workbench-orphan-rm',
    title: '挂 Roadmap 未挂里程碑（夹具）',
    status: 'awaiting_approval',
    acCount: 4,
    roadmapTitle: 'forge-npm-publish',
    milestoneLabel: null,
  },
  {
    slug: 'forge-workbench-detached',
    title: '未挂里程碑 Spec（夹具）',
    status: 'draft',
    acCount: 2,
    roadmapTitle: null,
    milestoneLabel: null,
  },
  {
    slug: 'forge-workbench-page-shell',
    title: 'Forge 整页承载骨架',
    status: 'completed',
    acCount: 12,
    roadmapTitle: 'forge-workbench',
    milestoneLabel: 'M1 骨架与布局',
  },
  ...Array.from(
    { length: 7 },
    (_, index): SpecListItem => ({
      slug: `padding-sp-${index + 1}`,
      title: `填充 Spec ${index + 1}（默认 10 条与展开更多取证）`,
      status:
        index % 3 === 0 ? 'approved' : index % 3 === 1 ? 'draft' : 'discarded',
      acCount: index + 1,
      roadmapTitle: 'forge-workbench',
      milestoneLabel: `M${index + 1} 填充里程碑`,
    }),
  ),
]

function SpecListScenario(): ReactElement {
  const [opened, setOpened] = useState('')
  const [cleared, setCleared] = useState(0)
  return (
    <>
      <SpecListBlock
        specs={SPEC_LIST_FIXTURE}
        onOpenSpec={(slug) => setOpened(`spec:${slug}`)}
        onOpenTasks={(slug) => setOpened(`tasks:${slug}`)}
      />
      <SpecListBlock
        specs={[]}
        onClearFilters={() => setCleared((count) => count + 1)}
      />
      <EmptyList
        objectName="需关注条目"
        onClearFilters={() => setCleared((count) => count + 1)}
        anchor="attention-fx"
      />
      <div data-dswf-fx-opened-spec={opened}>
        {opened === '' ? '未打开' : `已打开 ${opened}`}
      </div>
      <div data-dswf-fx-spec-clear-count={String(cleared)} />
    </>
  )
}

// 缺陷块场景（任务 20）：一条 3 条复发链（链根/复发1/复发2）+ 孤条 + 填充孤条（默认 10 条与
// 展开更多取证）。readPage 夹具 = 任务 3 服务端读面语义的进程内镜像（仅测试目录）：按链根
// 分页整链随根返回、状态/关键词/来源筛选、来源选项计数与统计聚合出参。
const BUG_STATUS_ORDER = ['open', 'unresolved', 'fixed', 'closed'] as const

function bugCardOf(
  overrides: Partial<BugCard> &
    Pick<BugCard, 'bugId' | 'summary' | 'bugStatus'>,
): BugCard {
  return {
    bugDesc: '夹具描述',
    triggerDesc: '夹具触发',
    expected: '夹具期望',
    actual: '夹具实际',
    reporter: 'fixture',
    createdAt: '2026-12-16T09:00:00+08:00',
    updatedAt: '2026-12-16T09:00:00+08:00',
    ...overrides,
  }
}

const BUGS_FIXTURE: readonly BugCard[] = [
  bugCardOf({
    bugId: 'bg-root',
    summary: '连线端点错位（夹具链根）',
    bugStatus: 'open',
    errorType: 'geometry-drift',
    sourceTaskId: '3.1',
  }),
  bugCardOf({
    bugId: 'bg-rec1',
    summary: '连线端点错位复发一（夹具）',
    bugStatus: 'open',
    errorType: 'geometry-drift',
    sourceTaskId: '3.1',
    recurrenceOf: 'bg-root',
  }),
  bugCardOf({
    bugId: 'bg-rec2',
    summary: '连线端点错位复发二（夹具）',
    bugStatus: 'fixed',
    errorType: 'geometry-drift',
    sourceTaskId: '3.1',
    recurrenceOf: 'bg-rec1',
    commitHash: 'abc1234567def0',
    fixApproach: '改回连线锚点计算并补回归断言（夹具）',
  }),
  bugCardOf({
    bugId: 'bg-solo',
    summary: '偶发构建失败（夹具孤条）',
    bugStatus: 'unresolved',
    errorType: 'flaky-build',
    sourceTaskId: '3.2',
    unresolvedReason: '三次独立复现尝试均未触发（夹具）',
  }),
  bugCardOf({
    bugId: 'bg-open',
    summary: '统计面板计数漂移（夹具孤条）',
    bugStatus: 'open',
    errorType: 'count-drift',
    sourceTaskId: '3.3',
  }),
  ...Array.from(
    { length: 10 },
    (_, index): BugCard =>
      bugCardOf({
        bugId: `bg-c${index + 1}`,
        summary: `已关闭填充缺陷 ${index + 1}（默认 10 条与展开更多取证）`,
        bugStatus: 'closed',
        ...(index === 9
          ? { closeKind: 'wont-fix' as const, closeReason: '判定不修（夹具）' }
          : {}),
        createdAt: `2026-12-15T10:${String(index).padStart(2, '0')}:00+08:00`,
      }),
  ),
]

const BUGS_BY_ID = new Map(BUGS_FIXTURE.map((bug) => [bug.bugId, bug]))

const isBugUnclosed = (bug: BugCard): boolean =>
  bug.bugStatus === 'open' || bug.bugStatus === 'unresolved'

function fixtureBugPage(q: BugWorkbenchQuery): Promise<BugWorkbenchPage> {
  const rootOf = (bug: BugCard): BugCard => {
    let current = bug
    while (current.recurrenceOf !== undefined) {
      const prev = BUGS_BY_ID.get(current.recurrenceOf)
      if (prev === undefined) break
      current = prev
    }
    return current
  }
  const groups = new Map<string, BugCard[]>()
  for (const bug of BUGS_FIXTURE) {
    const root = rootOf(bug)
    const group = groups.get(root.bugId) ?? []
    group.push(bug)
    groups.set(root.bugId, group)
  }
  const needle = (q.search ?? '').trim().toLowerCase()
  const match = (bug: BugCard): boolean =>
    (q.status === undefined ||
      q.status.length === 0 ||
      q.status.includes(bug.bugStatus)) &&
    (needle === '' ||
      [bug.summary, bug.errorType ?? ''].some((h) =>
        h.toLowerCase().includes(needle),
      )) &&
    (q.source === undefined ||
      q.source === '' ||
      (bug.sourceTaskId ?? '') === q.source) &&
    (q.errorType === undefined ||
      q.errorType === '' ||
      (bug.errorType ?? '') === q.errorType)
  const all = [...groups.values()]
  const selected = all.filter((group) => group.some(match))
  const rank = (status: BugCard['bugStatus']): number =>
    BUG_STATUS_ORDER.indexOf(status)
  const sorted = [...all].sort(
    (a, b) =>
      rank(a[0]!.bugStatus) - rank(b[0]!.bugStatus) ||
      b.length - a.length ||
      (a[0]!.createdAt < b[0]!.createdAt ? 1 : -1),
  )
  const offset = q.offset ?? 0
  const pageChains = sorted
    .filter((group) => group.some(match))
    .slice(
      offset,
      q.limit === undefined ? undefined : offset + Math.max(q.limit, 0),
    )
  const matched = selected.flat().filter(match)
  const unclosed = matched.filter(isBugUnclosed)
  const multiMemberIds = new Set(
    selected
      .filter((group) => group.length > 1)
      .flat()
      .map((bug) => bug.bugId),
  )
  const srcCounts = new Map<string, number>()
  for (const bug of BUGS_FIXTURE) {
    if (bug.sourceTaskId === undefined) continue
    srcCounts.set(bug.sourceTaskId, (srcCounts.get(bug.sourceTaskId) ?? 0) + 1)
  }
  const etCounts = new Map<string, number>()
  for (const bug of unclosed) {
    const type = (bug.errorType ?? '').trim()
    if (type === '') continue
    etCounts.set(type, (etCounts.get(type) ?? 0) + 1)
  }
  return Promise.resolve({
    total: selected.length,
    unfilteredTotal: all.length,
    rows: pageChains.map((group) => ({
      root: group[0]!,
      chain: group,
      recurrenceCount: group.length - 1,
      unclosedCount: group.filter(isBugUnclosed).length,
      ...(group[0]!.sourceTaskId !== undefined
        ? { source: group[0]!.sourceTaskId }
        : {}),
    })),
    sourceOptions: [...srcCounts.entries()]
      .map(([source, count]) => ({ source, count }))
      .sort((a, b) => b.count - a.count || (a.source < b.source ? -1 : 1)),
    stats: {
      recurrenceChains: selected
        .filter((group) => group.length > 1 && group.some(isBugUnclosed))
        .map((group) => ({
          rootBugId: group[0]!.bugId,
          summary: group[0]!.summary,
          recurrenceCount: group.length - 1,
          unclosedCount: group.filter(isBugUnclosed).length,
        })),
      pending: {
        unclosed: unclosed.length,
        open: matched.filter((bug) => bug.bugStatus === 'open').length,
        unresolved: matched.filter((bug) => bug.bugStatus === 'unresolved')
          .length,
        recurrenceUnclosed: unclosed.filter((bug) =>
          multiMemberIds.has(bug.bugId),
        ).length,
      },
      errorTypes: [...etCounts.entries()]
        .map(([errorType, count]) => ({ errorType, count }))
        .sort(
          (a, b) => b.count - a.count || (a.errorType < b.errorType ? -1 : 1),
        ),
    },
  })
}

function BugsScenario(): ReactElement {
  const [opened, setOpened] = useState('')
  const [cleared, setCleared] = useState(0)
  const openedBugId = opened.startsWith('bug:') ? opened.slice(4) : ''
  const openedBug = openedBugId === '' ? undefined : BUGS_BY_ID.get(openedBugId)
  const openedChain = useMemo(() => {
    if (openedBug === undefined) return undefined
    let root = openedBug
    while (root.recurrenceOf !== undefined) {
      const prev = BUGS_BY_ID.get(root.recurrenceOf)
      if (prev === undefined) break
      root = prev
    }
    const chain: BugCard[] = [root]
    for (;;) {
      const next = BUGS_FIXTURE.find(
        (bug) => bug.recurrenceOf === chain.at(-1)?.bugId,
      )
      if (next === undefined || chain.includes(next)) break
      chain.push(next)
    }
    return chain
  }, [openedBug])
  return (
    <>
      <BugsBlock
        projectId="fixture-project"
        readPage={fixtureBugPage}
        onOpenBug={(bugId) => setOpened(`bug:${bugId}`)}
        onClearFilters={() => setCleared((count) => count + 1)}
      />
      {openedBug === undefined ? null : (
        <BugDetailModal
          open
          onClose={() => setOpened('')}
          bug={openedBug}
          chain={openedChain}
        />
      )}
      <div data-dswf-fx-opened-bug={opened}>
        {opened === '' ? '未打开' : `已打开 ${opened}`}
      </div>
      <div data-dswf-fx-bug-clear-count={String(cleared)} />
    </>
  )
}

// 详情连线浮层场景（任务 12）：Roadmap 详情（AC｜里程碑承载指向、未承载徽标）与
// 里程碑详情（AC｜Spec 判据对齐、未覆盖 / 暂无 Goal AC / 提示行）三夹具浮层。
const RM_DETAIL_ACS = [
  { acKey: 'AC-1', criterion: '点 Roadmap 首行打开 Roadmap 详情浮层（夹具）' },
  {
    acKey: 'AC-2',
    criterion: '未指向任何里程碑的 Roadmap AC 标「未承载」（夹具）',
  },
  {
    acKey: 'AC-3',
    criterion:
      '超长判据夹具：Roadmap AC 行单行省略取证样例——被两个里程碑同时承载',
  },
] as const

const RM_DETAIL_MILESTONES = [
  {
    milestoneId: 'dm-1',
    seq: 1,
    title: '详情浮层承载一（夹具）',
    status: 'completed',
    acEntries: [
      { acKey: 'dm1-e1', address: 'AC-1' },
      { acKey: 'dm1-e2', address: 'AC-3' },
    ],
  },
  {
    milestoneId: 'dm-2',
    seq: 2,
    title: '详情浮层承载二（夹具）',
    status: 'in_progress',
    acEntries: [{ acKey: 'dm2-e1', address: 'AC-3' }],
  },
  {
    milestoneId: 'dm-3',
    seq: 3,
    title: '零 AC 条目里程碑（夹具）',
    status: 'pending',
    acEntries: [],
  },
] as const

// 真实登记册形态（Desktop dsh-forge forge-workbench Roadmap 抽样实测）：
// AC 条目 id 为 UUID，里程碑条目携带 address 指向 roadmap AC id（读面补全后形态）。
const RM_REAL_ACS = [
  {
    acKey: 'f110ece2-7fa2-4f3d-a87b-808af8f444f6',
    criterion:
      '工作台「Forge」在没有任何会话、没有任何工作区时即可打开并使用。',
  },
  {
    acKey: 'fe5f9983-5b03-4508-b3bc-5c8618fd1b57',
    criterion: '窗口不小于 1440 宽且侧栏展开时，Roadmap 全景与需关注同屏可见。',
  },
  {
    acKey: 'c22b6c75-2ee2-4a4c-bb20-21d44e849ac3',
    criterion: '工作台跟随项目列表当前绑定的项目。',
  },
] as const

const RM_REAL_MILESTONES = [
  {
    milestoneId: 'milestone-m1-uuid',
    seq: 1,
    title: 'M1 整页承载：骨架与布局样式',
    status: 'completed',
    acEntries: [
      {
        acKey: 'cd53e464-7b1f-4086-b38d-b113f40750d8',
        address: 'f110ece2-7fa2-4f3d-a87b-808af8f444f6',
      },
    ],
  },
  {
    milestoneId: 'milestone-m2-uuid',
    seq: 2,
    title: 'M2 全景与下钻',
    status: 'in_progress',
    acEntries: [
      {
        acKey: '09f0c9fa-bfa0-4f4c-888a-65c950ed593d',
        address: 'fe5f9983-5b03-4508-b3bc-5c8618fd1b57',
      },
    ],
  },
] as const

function DetailLinksScenario(): ReactElement {
  const [rmOpen, setRmOpen] = useState(false)
  const [msOpen, setMsOpen] = useState(false)
  const [noGoalOpen, setNoGoalOpen] = useState(false)
  const [realOpen, setRealOpen] = useState(false)
  const realLoaded = useDelayedFixtureData()
  return (
    <>
      <DelayLoadedMarker loaded={realLoaded} />
      <button
        type="button"
        className="dswf-fx-btn"
        data-dswf-rmd-open=""
        onClick={() => setRmOpen(true)}
      >
        Roadmap 详情（夹具）
      </button>
      <button
        type="button"
        className="dswf-fx-btn"
        data-dswf-msd-open=""
        onClick={() => setMsOpen(true)}
      >
        里程碑详情（夹具）
      </button>
      <button
        type="button"
        className="dswf-fx-btn"
        data-dswf-msd-open-no-goal=""
        onClick={() => setNoGoalOpen(true)}
      >
        里程碑详情 · 暂无 Goal AC（夹具）
      </button>
      <RoadmapDetail
        open={rmOpen}
        onClose={() => setRmOpen(false)}
        roadmapSlug="forge-workbench-panorama"
        title="工作台 M2：概览与 Spec 详情"
        status="in_progress"
        brief="M2 全景与下钻：Roadmap 全景、Spec 列表、需关注与缺陷（夹具）"
        acs={RM_DETAIL_ACS}
        milestones={RM_DETAIL_MILESTONES}
      />
      <MilestoneDetail
        open={msOpen}
        onClose={() => setMsOpen(false)}
        roadmapSlug="forge-workbench-panorama"
        seq={2}
        title="M2 概览与 Spec 详情（夹具）"
        status="in_progress"
        acEntries={[
          {
            acKey: 'm1',
            criterion: 'milestone AC 与 Goal AC 精确相等（夹具）',
            status: 'covered',
            alignedSpecSlugs: ['spec-a'],
          },
          {
            acKey: 'm2',
            criterion:
              'milestone AC 与所挂任何 Spec 的 Goal AC 都对不上（夹具）',
            status: 'uncovered',
            alignedSpecSlugs: [],
          },
        ]}
        specs={[
          {
            slug: 'spec-a',
            title: '承载 Spec A（夹具）',
            status: 'in_progress',
            hasGoalAcs: true,
          },
          {
            slug: 'spec-b',
            title: '承载 Spec B（夹具）',
            status: 'completed',
            hasGoalAcs: false,
          },
        ]}
      />
      <MilestoneDetail
        open={noGoalOpen}
        onClose={() => setNoGoalOpen(false)}
        roadmapSlug="forge-workbench-panorama"
        seq={3}
        title="所挂 Spec 均无 Goal AC（夹具）"
        status="pending"
        acEntries={[
          {
            acKey: 'n1',
            criterion: '所挂 Spec 均无 Goal AC 的里程碑 AC（夹具）',
            status: 'no-goal-acs',
            alignedSpecSlugs: [],
          },
        ]}
        specs={[
          {
            slug: 'spec-c',
            title: '无 Goal AC 的承载 Spec（夹具）',
            status: 'draft',
            hasGoalAcs: false,
          },
        ]}
      />
      <button
        type="button"
        className="dswf-fx-btn"
        data-dswf-rmd-real-open=""
        onClick={() => setRealOpen(true)}
      >
        Roadmap 详情 · 真实形态 UUID（夹具）
      </button>
      <RoadmapDetail
        open={realOpen}
        onClose={() => setRealOpen(false)}
        roadmapSlug="forge-workbench"
        title="Forge 工作台（真实形态）"
        status="in_progress"
        brief={null}
        acs={realLoaded ? RM_REAL_ACS : []}
        milestones={realLoaded ? RM_REAL_MILESTONES : []}
      />
    </>
  )
}

function ControlBar(props: {
  readonly width: WidthPreset
  readonly dark: boolean
  readonly active: boolean
  readonly session: SessionMode
  readonly phase: PhaseOption
  readonly blocks: BlocksScenario
  readonly project: string
  readonly crumbDetail: boolean
  readonly retryCount: number
  readonly onWidth: (width: WidthPreset) => void
  readonly onDark: (dark: boolean) => void
  readonly onActive: (active: boolean) => void
  readonly onSession: (mode: SessionMode) => void
  readonly onPhase: (phase: PhaseOption) => void
  readonly onBlocks: (scenario: BlocksScenario) => void
  readonly onProject: (projectId: string) => void
  readonly onCrumbDetail: (detail: boolean) => void
}): ReactElement {
  return (
    <div
      className="dswf-fx-bar"
      data-dswf-fixture-bar=""
      data-dsh-no-drag=""
      data-dswf-fixture-theme={props.dark ? 'dark' : 'light'}
      data-dswf-fixture-active={props.active ? 'on' : 'off'}
      data-dswf-fixture-width={String(props.width)}
      data-dswf-fixture-session={props.session}
      data-dswf-fixture-phase={props.phase}
      data-dswf-fixture-blocks={props.blocks}
      data-dswf-fixture-project={props.project}
      data-dswf-fixture-retry-count={String(props.retryCount)}
    >
      {WIDTH_PRESETS.map((preset) => (
        <ControlButton
          key={preset}
          ctl="width"
          value={String(preset)}
          label={`${preset}px`}
          selected={props.width === preset}
          onSelect={() => props.onWidth(preset)}
        />
      ))}
      <ControlButton
        ctl="theme"
        value="light"
        label="浅色主题"
        selected={!props.dark}
        onSelect={() => props.onDark(false)}
      />
      <ControlButton
        ctl="theme"
        value="dark"
        label="深色主题"
        selected={props.dark}
        onSelect={() => props.onDark(true)}
      />
      <ControlButton
        ctl="active"
        value="on"
        label="激活"
        selected={props.active}
        onSelect={() => props.onActive(true)}
      />
      <ControlButton
        ctl="active"
        value="off"
        label="非激活"
        selected={!props.active}
        onSelect={() => props.onActive(false)}
      />
      {SESSION_MODES.map((mode) => (
        <ControlButton
          key={mode}
          ctl="session"
          value={mode}
          label={mode}
          selected={props.session === mode}
          onSelect={() => props.onSession(mode)}
        />
      ))}
      {PHASE_OPTIONS.map((phase) => (
        <ControlButton
          key={phase}
          ctl="phase"
          value={phase}
          label={phase}
          selected={props.phase === phase}
          onSelect={() => props.onPhase(phase)}
        />
      ))}
      {BLOCKS_SCENARIOS.map((scenario) => (
        <ControlButton
          key={scenario}
          ctl="blocks"
          value={scenario}
          label={BLOCKS_LABELS[scenario]}
          selected={props.blocks === scenario}
          onSelect={() => props.onBlocks(scenario)}
        />
      ))}
      {props.blocks === 'page' ? (
        <>
          <ControlButton
            ctl="project"
            value="fixture-project"
            label="项目A"
            selected={props.project === 'fixture-project'}
            onSelect={() => props.onProject('fixture-project')}
          />
          <ControlButton
            ctl="project"
            value="fixture-project-b"
            label="项目B（慢 600ms）"
            selected={props.project === 'fixture-project-b'}
            onSelect={() => props.onProject('fixture-project-b')}
          />
        </>
      ) : null}
      {props.blocks === 'crumb' ? (
        <>
          <ControlButton
            ctl="view"
            value="overview"
            label="概览"
            selected={!props.crumbDetail}
            onSelect={() => props.onCrumbDetail(false)}
          />
          <ControlButton
            ctl="view"
            value="detail"
            label="详情"
            selected={props.crumbDetail}
            onSelect={() => props.onCrumbDetail(true)}
          />
        </>
      ) : null}
    </div>
  )
}

export function WorkbenchHarness(): ReactElement {
  const [width, setWidth] = useState<WidthPreset>(1440)
  const [dark, setDark] = useState(false)
  const [active, setActive] = useState(true)
  const [session, setSession] = useState<SessionMode>('empty')
  const [phase, setPhase] = useState<PhaseOption>('ready')
  const [blocks, setBlocks] = useState<BlocksScenario>('page')
  const [project, setProject] = useState('fixture-project')
  const [crumbDetail, setCrumbDetail] = useState(false)
  const [retryCount, setRetryCount] = useState(0)

  useEffect(() => {
    if (dark) document.body.setAttribute('data-ds-dark-theme', '')
    else document.body.removeAttribute('data-ds-dark-theme')
  }, [dark])

  const stateMessage =
    phase === 'empty'
      ? EMPTY_MESSAGE
      : phase === 'error'
        ? ERROR_MESSAGE
        : undefined

  return (
    <div
      className="dswf-fx-app"
      data-dswf-fixture-dataset={harnessQuery.get('dataset') ?? undefined}
      data-dswf-visual-delta={harnessQuery.get('visual-delta') ?? undefined}
    >
      <ControlBar
        width={width}
        dark={dark}
        active={active}
        session={session}
        phase={phase}
        blocks={blocks}
        project={project}
        crumbDetail={crumbDetail}
        retryCount={retryCount}
        onWidth={setWidth}
        onDark={setDark}
        onActive={setActive}
        onSession={setSession}
        onPhase={setPhase}
        onBlocks={setBlocks}
        onProject={(projectId: string) => {
          setProject(projectId)
          setFixtureProject(projectId)
        }}
        onCrumbDetail={setCrumbDetail}
      />
      <div
        className="dswf-fx-viewport"
        data-dswf-fixture-viewport=""
        data-dswf-fixture-crumb-view={
          blocks === 'crumb'
            ? crumbDetail
              ? 'spec-detail'
              : 'overview'
            : undefined
        }
        style={{ width }}
      >
        {blocks === 'page' ? (
          <ForgeWorkbenchPage
            service={fixtureService}
            entry={{ id: 'forge-workbench-harness' }}
            handles={
              session === 'empty'
                ? pageHandles
                : session === 'visible'
                  ? HANDLES_BOUND_SESSION
                  : HANDLES_HIDDEN_SESSION
            }
            active={active}
            conversation={
              session === 'empty' ? null : <SessionNode mode={session} />
            }
            phase={phase}
            stateMessage={stateMessage}
            onRetry={() => setRetryCount((count) => count + 1)}
          />
        ) : blocks === 'crumb' ? (
          <WorkbenchFrame
            service={fixtureService}
            entry={{ id: 'forge-workbench-harness-crumb' }}
            active={active}
            conversation={null}
            phase={phase}
            stateMessage={stateMessage}
            onRetry={() => setRetryCount((count) => count + 1)}
            blocks={[]}
            slots={{
              header: (
                <HeaderSegment
                  projectName="dsh-forge"
                  directories={CRUMB_DIRECTORIES}
                  spec={
                    crumbDetail
                      ? {
                          slug: 'forge-workbench-panorama',
                          title: '工作台 M2：概览与 Spec 详情',
                          ownership: 'forge-workbench › M2 概览与 Spec 详情',
                        }
                      : undefined
                  }
                  onBackToOverview={() => setCrumbDetail(false)}
                />
              ),
              main: null,
              pageViews: null,
              session: null,
              overlay: null,
            }}
          />
        ) : blocks === 'ac-wire' ? (
          <WorkbenchFrame
            service={fixtureService}
            entry={{ id: 'forge-workbench-harness-ac-wire' }}
            active={active}
            conversation={null}
            phase={phase}
            stateMessage={stateMessage}
            onRetry={() => setRetryCount((count) => count + 1)}
            blocks={[
              {
                content: <AcWireScenario />,
              },
            ]}
            slots={{
              header: null,
              main: null,
              pageViews: null,
              session: null,
              overlay: null,
            }}
          />
        ) : blocks === 'stack' ? (
          <WorkbenchFrame
            service={fixtureService}
            entry={{ id: 'forge-workbench-harness-stack' }}
            active={active}
            conversation={null}
            phase={phase}
            stateMessage={stateMessage}
            onRetry={() => setRetryCount((count) => count + 1)}
            blocks={[{ content: <StackScenario /> }]}
            slots={{
              header: null,
              main: null,
              pageViews: null,
              session: null,
              overlay: null,
            }}
          />
        ) : blocks === 'task-modal' ? (
          <WorkbenchFrame
            service={fixtureService}
            entry={{ id: 'forge-workbench-harness-task-modal' }}
            active={active}
            conversation={null}
            phase={phase}
            stateMessage={stateMessage}
            onRetry={() => setRetryCount((count) => count + 1)}
            blocks={[{ content: <TaskModalScenario /> }]}
            slots={{
              header: null,
              main: null,
              pageViews: null,
              session: null,
              overlay: null,
            }}
          />
        ) : blocks === 'filters' ? (
          <WorkbenchFrame
            service={fixtureService}
            entry={{ id: 'forge-workbench-harness-filters' }}
            active={active}
            conversation={null}
            phase={phase}
            stateMessage={stateMessage}
            onRetry={() => setRetryCount((count) => count + 1)}
            blocks={[{ content: <FiltersScenario /> }]}
            slots={{
              header: null,
              main: null,
              pageViews: null,
              session: null,
              overlay: null,
            }}
          />
        ) : blocks === 'spec-detail' ? (
          <WorkbenchFrame
            service={fixtureService}
            entry={{ id: 'forge-workbench-harness-spec-detail' }}
            active={active}
            conversation={null}
            phase={phase}
            stateMessage={stateMessage}
            onRetry={() => setRetryCount((count) => count + 1)}
            blocks={[{ content: <SpecDetailScenario /> }]}
            slots={{
              header: null,
              main: null,
              pageViews: null,
              session: null,
              overlay: null,
            }}
          />
        ) : blocks === 'spec-detail-docs' ? (
          <WorkbenchFrame
            service={fixtureService}
            entry={{ id: 'forge-workbench-harness-spec-detail-docs' }}
            active={active}
            conversation={null}
            phase={phase}
            stateMessage={stateMessage}
            onRetry={() => setRetryCount((count) => count + 1)}
            blocks={[{ content: <SpecDetailDocsScenario /> }]}
            slots={{
              header: null,
              main: null,
              pageViews: null,
              session: null,
              overlay: null,
            }}
          />
        ) : blocks === 'doc-tree' ? (
          <WorkbenchFrame
            service={fixtureService}
            entry={{ id: 'forge-workbench-harness-doc-tree' }}
            active={active}
            conversation={null}
            phase={phase}
            stateMessage={stateMessage}
            onRetry={() => setRetryCount((count) => count + 1)}
            blocks={[{ content: <DocTreeScenario /> }]}
            slots={{
              header: null,
              main: null,
              pageViews: null,
              session: null,
              overlay: null,
            }}
          />
        ) : blocks === 'attention' || blocks === 'attention-degraded' ? (
          <WorkbenchFrame
            service={fixtureService}
            entry={{
              id:
                blocks === 'attention'
                  ? 'forge-workbench-harness-attention'
                  : 'forge-workbench-harness-attention-degraded',
            }}
            active={active}
            conversation={null}
            phase={phase}
            stateMessage={stateMessage}
            onRetry={() => setRetryCount((count) => count + 1)}
            blocks={[
              {
                content: (
                  <AttentionScenario
                    degradedBugs={blocks === 'attention-degraded'}
                  />
                ),
              },
            ]}
            slots={{
              header: null,
              main: null,
              pageViews: null,
              session: null,
              overlay: null,
            }}
          />
        ) : blocks === 'roadmap' ? (
          <WorkbenchFrame
            service={fixtureService}
            entry={{ id: 'forge-workbench-harness-roadmap' }}
            active={active}
            conversation={null}
            phase={phase}
            stateMessage={stateMessage}
            onRetry={() => setRetryCount((count) => count + 1)}
            blocks={[{ content: <RoadmapScenario /> }]}
            slots={{
              header: null,
              main: null,
              pageViews: null,
              session: null,
              overlay: null,
            }}
          />
        ) : blocks === 'spec-list' ? (
          <WorkbenchFrame
            service={fixtureService}
            entry={{ id: 'forge-workbench-harness-spec-list' }}
            active={active}
            conversation={null}
            phase={phase}
            stateMessage={stateMessage}
            onRetry={() => setRetryCount((count) => count + 1)}
            blocks={[{ content: <SpecListScenario /> }]}
            slots={{
              header: null,
              main: null,
              pageViews: null,
              session: null,
              overlay: null,
            }}
          />
        ) : blocks === 'bugs' ? (
          <WorkbenchFrame
            service={fixtureService}
            entry={{ id: 'forge-workbench-harness-bugs' }}
            active={active}
            conversation={null}
            phase={phase}
            stateMessage={stateMessage}
            onRetry={() => setRetryCount((count) => count + 1)}
            blocks={[{ content: <BugsScenario /> }]}
            slots={{
              header: null,
              main: null,
              pageViews: null,
              session: null,
              overlay: null,
            }}
          />
        ) : blocks === 'detail-links' ? (
          <WorkbenchFrame
            service={fixtureService}
            entry={{ id: 'forge-workbench-harness-detail-links' }}
            active={active}
            conversation={null}
            phase={phase}
            stateMessage={stateMessage}
            onRetry={() => setRetryCount((count) => count + 1)}
            blocks={[{ content: <DetailLinksScenario /> }]}
            slots={{
              header: null,
              main: null,
              pageViews: null,
              session: null,
              overlay: null,
            }}
          />
        ) : blocks === 'retro' ? (
          <WorkbenchFrame
            service={fixtureService}
            entry={{ id: 'forge-workbench-harness-retro' }}
            active={active}
            conversation={null}
            phase={phase}
            stateMessage={stateMessage}
            onRetry={() => setRetryCount((count) => count + 1)}
            blocks={[{ content: <RetroScenario /> }]}
            slots={{
              header: null,
              main: null,
              pageViews: null,
              session: null,
              overlay: null,
            }}
          />
        ) : (
          <WorkbenchFrame
            service={fixtureService}
            entry={{ id: 'forge-workbench-harness-secondary' }}
            active={active}
            conversation={null}
            phase={phase}
            stateMessage={stateMessage}
            onRetry={() => setRetryCount((count) => count + 1)}
            blocks={SECONDARY_SCENARIO_BLOCKS}
            slots={{
              header: null,
              main: null,
              pageViews: null,
              session: null,
              overlay: null,
            }}
          />
        )}
      </div>
    </div>
  )
}
