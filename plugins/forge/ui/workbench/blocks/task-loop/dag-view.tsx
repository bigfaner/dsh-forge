// DAG 视图业务组件（目标与任务卡·任务弹窗共用）：只展示任务、零 AC 连线。
// 布局单源 lib layoutDag（D14 上提——回边剔出分层，历史环漂移不致布局失败）；本组件 =
// 组装面：SVG 边层（defs 双 marker：普通 = 边框色 / 前置完成 = 绿）+ HTML 节点层 +
// 底部图例。画布 wrap 高上限 62vh（dsw-raw 原型刻度）超出内滚；节点点击 / 回车 / 空格 →
// openTask 回调（任务 16 任务详情浮层）。
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { TASK_STATUS_LABELS, type TaskStatus } from '@dsh-forge/lib-api/labels'
import { type TaskCard, type TaskGraphEdge } from '@dsh-forge/lib-api/dto/forge'
import { StateDot, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import {
  DAG_NODE_H,
  DAG_NODE_W,
  type DagLayoutNode,
  layoutDag,
} from '@dsh-forge/lib-ui/task-layout'
import {
  dotStateOf,
  type WorkbenchStatusTone,
} from '../../atomic/status-tone.js'
import { openTaskFromKeyboard } from './task-detail.js'

/** 箭头 marker 常量 id（普通 = 边框色；前置完成 = 绿） */
export const DAG_ARROW_ID = 'dswf-wb-dag-arrow'
export const DAG_ARROW_DONE_ID = 'dswf-wb-dag-arrow-done'

const MONO = 'var(--ds-font-family-code, monospace)' // dsw-raw 官方主题无等宽族令牌（layout/styles.ts 同款豁免）

export interface DagViewProps {
  /** 任务卡集（服务端排序序 = 层内行主序输入序） */
  readonly cards: readonly TaskCard[]
  /** 依赖边集（前置在上、箭头指向后续；回边由布局剔除分层） */
  readonly edges: readonly TaskGraphEdge[]
  /** 节点点击 → 任务详情浮层回调（缺席 = 静态呈现） */
  readonly onOpenTask?: (taskId: string) => void
}

/** 实际耗时格式（project drawer detail-model 同口径：Xm / XhYm / XdXh；≤0 = 不显示） */
export function formatActualDuration(
  ms: number | undefined,
): string | undefined {
  if (ms === undefined || !Number.isFinite(ms) || ms <= 0) return undefined
  const minutes = Math.round(ms / 60_000)
  if (minutes < 1) return undefined
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  const restMinutes = minutes % 60
  if (hours < 24)
    return restMinutes > 0 ? `${hours}h${restMinutes}m` : `${hours}h`
  const days = Math.floor(hours / 24)
  const restHours = hours % 24
  return `${days}d${restHours > 0 ? `${restHours}h` : ''}`
}

/** 任务八态 → 状态点语义（ac-wire 任务行同映射，泳道列头共用） */
export function taskDotStateOf(status: TaskStatus): WorkbenchStatusTone {
  switch (status) {
    case 'completed':
      return 'done'
    case 'blocked':
    case 'rejected':
    case 'interrupted':
      return 'blocked'
    case 'in_progress':
      return 'ongoing'
    case 'pending':
      return 'todo'
    default:
      return 'neutral'
  }
}

const DAG_CSS = `
.dswf-wb [data-dswf-goal-pane] { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.dswf-wb [data-dswf-goal-pane][hidden] { display: none; } /* 隐藏态 = UA hidden 语义不被 flex 覆盖 */
.dswf-wb .dswf-wb-dag { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.dswf-wb .dswf-wb-dagwrap {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  max-height: 62vh; /* dsw-raw 原型 dag-wrap 视口帽刻度（原型 L551） */
  padding: 6px; /* dsw-raw 原型 dag-wrap 内距刻度 */
  border: 1px solid var(--dsw-alias-border-l1); /* dsw-raw 原型 dag-wrap 1px 描边刻度（原型 L551） */
  border-radius: var(--dsw-radius-md);
}
.dswf-wb .dswf-wb-dagcanvas { position: relative; margin: 0 auto; }
.dswf-wb .dswf-wb-dagsvg { position: absolute; inset: 0; width: 100%; height: 100%; }
.dswf-wb .dswf-wb-dagedge { fill: none; stroke: var(--dsw-alias-border-l3); stroke-width: 1.5; /* dsw-raw 原型连线宽刻度 */ }
.dswf-wb .dswf-wb-dagedge.is-done { stroke: var(--dsw-alias-state-success-primary); }
.dswf-wb .dswf-wb-dagedge-arrow { fill: var(--dsw-alias-border-l3); }
.dswf-wb .dswf-wb-dagedge-arrow.is-done { fill: var(--dsw-alias-state-success-primary); }
.dswf-wb .dswf-wb-dagnode {
  position: absolute;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  padding: 6px 9px; /* dsw-raw 原型节点内距刻度（原型 L558） */
  border: 1px solid var(--dsw-alias-border-l2); /* dsw-raw 原型节点 1px 描边刻度（原型 L558） */
  border-radius: 10px; /* dsw-raw 原型节点卡圆角刻度（DESIGN.md dsw-raw 豁免已登记） */
  background: var(--dsw-alias-bg-base);
  overflow: hidden;
}
body[data-ds-dark-theme] .dswf-wb .dswf-wb-dagnode { background: var(--dsw-alias-bg-layer-1); /* 官方暗色层刻度 */ }
.dswf-wb .dswf-wb-dagnode:hover { border-color: var(--dsw-alias-link); box-shadow: var(--dsw-elevation-soft); }
.dswf-wb .dswf-wb-dagnode.is-completed { opacity: 0.7; /* dsw-raw 原型完成节点淡化刻度（原型 L562） */ }
.dswf-wb .dswf-wb-dagnode[role='button'] { cursor: var(--dsh-cursor-pointer, pointer); }
.dswf-wb .dswf-wb-dagnode[role='button']:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }
.dswf-wb .dswf-wb-dagnode-top { display: flex; align-items: center; gap: 5px; /* dsw-raw 原型节点顶行内距刻度 */ flex: none; min-width: 0; line-height: 16px; /* dsw-raw 原型节点顶行行高刻度（原型 L563） */ }
.dswf-wb .dswf-wb-dagnode-key { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ${MONO}; font-size: var(--dsw-font-xxs-12-font-size); color: var(--dsw-alias-label-tertiary); }
.dswf-wb .dswf-wb-fixchip { flex: none; padding: 0 5px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 4px; /* dsw-raw 原型 fix 小章刻度（10px 字 1px 边圆角 4px，原型 L565） */ font-size: var(--dsw-font-xxxs-11-font-size); line-height: 14px; color: var(--dsw-alias-label-tertiary); }
.dswf-wb .dswf-wb-dagnode-title {
  flex: none;
  margin-top: 2px; /* dsw-raw 原型节点标题上距刻度（原型 L566） */
  display: -webkit-box;
  -webkit-line-clamp: 2; /* 原型节点标题两行换行（原型 L566） */
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: var(--dsw-font-xxs-12-font-size);
  line-height: 15px; /* dsw-raw 原型节点标题行高刻度（原型 L566 12px/15px） */
  color: var(--dsw-alias-label-secondary);
}
.dswf-wb .dswf-wb-dagnode.has-time .dswf-wb-dagnode-title { -webkit-line-clamp: 1; /* 原型带耗时节点的标题单行让位刻度（原型 L568） */ }
.dswf-wb .dswf-wb-dagnode-time { flex: none; margin-top: auto; /* dsw-raw 原型耗时行钉底刻度（原型 L569） */ font-family: ${MONO}; font-size: var(--dsw-font-xxxs-11-font-size); line-height: 14px; /* dsw-raw 原型耗时行行高刻度（原型 L569） */ color: var(--dsw-alias-label-tertiary); }
.dswf-wb .dswf-wb-daglegend {
  flex: none;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px; /* dsw-raw 原型图例间距刻度（原型 L570） */
  padding: 10px 4px 2px; /* dsw-raw 原型图例内距刻度（原型 L570） */
  font-size: var(--dsw-font-xxs-12-font-size); /* 原型图例 12px 字刻度，行高继承正文 22px（原型 L570） */
  color: var(--dsw-alias-label-tertiary);
}
.dswf-wb .dswf-wb-daglegend-item { display: inline-flex; align-items: center; gap: 5px; /* dsw-raw 原型图例项内距刻度（原型 L571） */ }
`

export function ensureDagStyles(): void {
  if (typeof document === 'undefined') return
  if (document.querySelector('style[data-dswf-forge-dag-view]') !== null) return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-dag-view', '')
  style.textContent = DAG_CSS
  document.head.append(style)
}

/** DAG 边层（defs 双 marker + 回边照常渲染——分层不采用仅剔除） */
function DagEdgeLayer(props: {
  readonly layout: ReturnType<typeof layoutDag>
}): ReactNode {
  const { layout } = props
  return (
    <svg
      className="dswf-wb-dagsvg"
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <marker
          id={DAG_ARROW_ID}
          viewBox="0 0 8 8"
          refX={7}
          refY={4}
          markerWidth={6}
          markerHeight={6}
          orient="auto"
        >
          <path d="M0 0L8 4L0 8z" className="dswf-wb-dagedge-arrow" />
        </marker>
        <marker
          id={DAG_ARROW_DONE_ID}
          viewBox="0 0 8 8"
          refX={7}
          refY={4}
          markerWidth={6}
          markerHeight={6}
          orient="auto"
        >
          <path d="M0 0L8 4L0 8z" className="dswf-wb-dagedge-arrow is-done" />
        </marker>
      </defs>
      {layout.edges.map((edge) => (
        <path
          key={`${edge.prerequisiteId}->${edge.taskId}`}
          className={edge.done ? 'dswf-wb-dagedge is-done' : 'dswf-wb-dagedge'}
          data-dswf-wb-dag-edge={`${edge.prerequisiteId}->${edge.taskId}`}
          d={edge.d}
          marker-end={
            edge.done ? `url(#${DAG_ARROW_DONE_ID})` : `url(#${DAG_ARROW_ID})`
          }
        />
      ))}
    </svg>
  )
}

/** DAG 节点（状态点 + 编号 + fix 章 + 两行标题 + 完成耗时；可点形态双载体） */
function DagNode(props: {
  readonly node: DagLayoutNode
  readonly task: TaskCard
  readonly onOpenTask: ((taskId: string) => void) | undefined
}): ReactNode {
  const { node, task, onOpenTask } = props
  const completed = task.taskStatus === 'completed'
  const duration = completed
    ? formatActualDuration(task.actualDurationMs)
    : undefined
  const handleKey = (event: ReactKeyboardEvent<HTMLElement>): void => {
    openTaskFromKeyboard(event, () => {
      if (onOpenTask !== undefined) onOpenTask(task.taskId)
    })
  }
  return (
    <Tooltip label={`${task.localId} ${task.title}`} portal>
      <div
        className={
          duration !== undefined
            ? 'dswf-wb-dagnode is-completed has-time'
            : completed
              ? 'dswf-wb-dagnode is-completed'
              : 'dswf-wb-dagnode'
        }
        data-dswf-wb-dag-node={task.taskId}
        style={{
          left: `${node.x}px`,
          top: `${node.y}px`,
          width: `${DAG_NODE_W}px`,
          height: `${DAG_NODE_H}px`,
        }}
        {...(onOpenTask !== undefined
          ? {
              role: 'button',
              tabIndex: 0,
              onClick: () => onOpenTask(task.taskId),
              onKeyDown: handleKey,
            }
          : {})}
      >
        <div className="dswf-wb-dagnode-top">
          <StateDot
            state={dotStateOf(taskDotStateOf(task.taskStatus))}
            size={8}
            aria-label={TASK_STATUS_LABELS[task.taskStatus].zh}
          />
          <span className="dswf-wb-dagnode-key">{task.localId}</span>
          {task.sourceTask !== undefined ? (
            <span className="dswf-wb-fixchip">fix</span>
          ) : null}
        </div>
        <div className="dswf-wb-dagnode-title">{task.title}</div>
        {duration !== undefined ? (
          <div className="dswf-wb-dagnode-time">⏱ {duration}</div>
        ) : null}
      </div>
    </Tooltip>
  )
}

/** 底部图例（前置在上 · 箭头指向后续 + 完成 / 执行中 / 阻塞带色点） */
function DagLegend(): ReactNode {
  return (
    <div className="dswf-wb-daglegend" data-dswf-wb-dag-legend="">
      <span>前置在上 · 箭头指向后续</span>
      <span className="dswf-wb-daglegend-item">
        <StateDot state="done" size={8} /> 完成
      </span>
      <span className="dswf-wb-daglegend-item">
        <StateDot state="ongoing" size={8} /> 执行中
      </span>
      <span className="dswf-wb-daglegend-item">
        <StateDot state="error" size={8} /> 阻塞
      </span>
    </div>
  )
}

export function DagView(props: DagViewProps): ReactNode {
  const { cards, edges, onOpenTask } = props
  ensureDagStyles()
  const layout = layoutDag(cards, edges)
  const byId = new Map(cards.map((task) => [task.taskId, task]))
  return (
    <div className="dswf-wb-dag" data-dswf-wb-dag="">
      <div className="dswf-wb-dagwrap" data-dswf-wb-dag-wrap="">
        <div
          className="dswf-wb-dagcanvas"
          data-dswf-wb-dag-canvas=""
          style={{ width: `${layout.width}px`, height: `${layout.height}px` }}
        >
          <DagEdgeLayer layout={layout} />
          {layout.nodes.map((node) => {
            const task = byId.get(node.taskId)
            if (task === undefined) return null
            return (
              <DagNode
                key={node.taskId}
                node={node}
                task={task}
                onOpenTask={onOpenTask}
              />
            )
          })}
        </div>
      </div>
      <DagLegend />
    </div>
  )
}
