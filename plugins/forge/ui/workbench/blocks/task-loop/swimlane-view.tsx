// 泳道视图业务组件（目标与任务卡·任务弹窗共用）：只展示任务、零 AC 连线。
// 列投影单源 lib swimColumnsOf（D14 上提——TASK_STATUSES 八态行序）；本组件 = 组装面：
// 非空列定宽 178px、空列收窄只留列头；列头 26px 胶囊 sticky 粘顶带不透明底色（纵向滚动
// 卡片从列头下方裁切）；卡片点击 / 回车 / 空格 → openTask 回调（任务 16 任务详情浮层）。
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { TASK_STATUS_LABELS } from '@dsh-forge/lib-api/labels'
import { type TaskCard } from '@dsh-forge/lib-api/dto/forge'
import { StateDot, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import { swimColumnsOf } from '@dsh-forge/lib-ui/task-layout'
import { dotStateOf } from '../../atomic/status-tone.js'
import {
  ensureDagStyles,
  formatActualDuration,
  taskDotStateOf,
} from './dag-view.js'
import { openTaskFromKeyboard } from './task-detail.js'

const STROKE = '0.5px solid' // dsw-raw 官方 0.5px 描边语言（layout/styles.ts 同款）
const MONO = 'var(--ds-font-family-code, monospace)' // dsw-raw 官方主题无等宽族令牌（layout/styles.ts 同款豁免）

export interface SwimlaneViewProps {
  /** 任务卡集（服务端排序序 = 列内卡序） */
  readonly cards: readonly TaskCard[]
  /** 卡片点击 → 任务详情浮层回调（缺席 = 静态呈现） */
  readonly onOpenTask?: (taskId: string) => void
}

const SWIM_CSS = `
.dswf-wb .dswf-wb-swim {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  gap: 10px; /* dsw-raw 原型泳道列距刻度（原型 L572） */
  align-items: flex-start;
  overflow: auto; /* 超宽横向滚动 + 纵向滚动（列头 sticky 依托本滚动面） */
  max-height: 62vh; /* dsw-raw 视口帽刻度（DAG 画布同款——泳道视图自身为纵向滚动面） */
  padding: 0 var(--dsw-font-s-14-line-height) 6px; /* dsw-raw 原型列底留白刻度（顶部零留白——列头粘顶无缝隙） */
}
.dswf-wb .dswf-wb-swimcol {
  display: flex;
  flex-direction: column;
  gap: 8px; /* dsw-raw 原型列内卡距刻度 */
  flex: 0 0 178px; /* dsw-raw 原型泳道非空列定宽刻度（原型 L574） */
  min-width: 178px; /* dsw-raw 同上 */
}
.dswf-wb .dswf-wb-swimcol.is-empty {
  flex: 0 0 auto;
  min-width: auto;
}
.dswf-wb .dswf-wb-swimcolhead {
  position: sticky; /* 原型列头 sticky 粘顶（纵向滚动卡片从列头下方裁切） */
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 6px; /* dsw-raw 原型列头内距刻度 */
  height: 26px; /* dsw-raw 原型列头行高刻度（原型 L578） */
  padding: 0 9px; /* dsw-raw 原型列头横距刻度 */
  border-radius: 9px; /* dsw-raw 原型列头胶囊圆角刻度（DESIGN.md dsw-raw 豁免已登记） */
  background: var(--dsw-alias-interactive-bg-hover); /* 原型列头中性底 → 中性交互底令牌（不透明底色） */
  font: var(--dsw-font-xs-strong-13);
  color: var(--dsw-alias-label-secondary);
}
.dswf-wb .dswf-wb-swimcolcount {
  margin-left: auto;
  font-family: ${MONO};
  font-size: var(--dsw-font-xs-13-font-size);
  color: var(--dsw-alias-label-tertiary);
}
.dswf-wb .dswf-wb-swimcard {
  flex: none;
  padding: var(--dsw-font-xs-13-line-height);
  border: ${STROKE} var(--dsw-alias-border-l2);
  border-radius: 10px; /* dsw-raw 原型泳道卡圆角刻度（DESIGN.md dsw-raw 豁免已登记） */
  background: var(--dsw-alias-bg-base);
  min-width: 0;
}
body[data-ds-dark-theme] .dswf-wb .dswf-wb-swimcard { background: var(--dsw-alias-bg-layer-1); /* 官方暗色层刻度 */ }
.dswf-wb .dswf-wb-swimcard:hover { border-color: var(--dsw-alias-link); }
.dswf-wb .dswf-wb-swimcard[role='button'] { cursor: var(--dsh-cursor-pointer, pointer); }
.dswf-wb .dswf-wb-swimcard[role='button']:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }
.dswf-wb .dswf-wb-swimcard-key {
  display: flex;
  align-items: center;
  gap: 5px; /* dsw-raw 原型卡键行内距刻度 */
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ${MONO};
  font-size: var(--dsw-font-xs-13-font-size);
  color: var(--dsw-alias-label-tertiary);
}
.dswf-wb .dswf-wb-swimcard-title {
  margin-block: 2px; /* dsw-raw 原型卡标题上下距刻度 */
  display: -webkit-box;
  -webkit-line-clamp: 2; /* 原型卡标题两行换行（13px/19px，原型 L583） */
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
  font: var(--dsw-font-xs-13); /* 原型泳道卡标题 13px/19px 的令牌最近语义映射 */
  color: var(--dsw-alias-label-primary);
}
.dswf-wb .dswf-wb-swimcard-foot {
  display: flex;
  align-items: center;
  gap: var(--dsw-font-xs-13-line-height);
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
}
.dswf-wb .dswf-wb-swimcard-links,
.dswf-wb .dswf-wb-swimcard-time { font-family: ${MONO}; font-size: var(--dsw-font-xs-13-font-size); color: var(--dsw-alias-label-tertiary); }
`

export function ensureSwimlaneStyles(): void {
  ensureDagStyles()
  if (typeof document === 'undefined') return
  if (document.querySelector('style[data-dswf-forge-swimlane-view]') !== null)
    return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-swimlane-view', '')
  style.textContent = SWIM_CSS
  document.head.append(style)
}

/** 单卡片（编号 + fix 章 + 两行标题 + foot：⏱完成耗时 / ⟞会话挂接计数） */
function SwimCard(props: {
  readonly card: TaskCard
  readonly onOpenTask: ((taskId: string) => void) | undefined
}): ReactNode {
  const { card, onOpenTask } = props
  const duration =
    card.taskStatus === 'completed'
      ? formatActualDuration(card.actualDurationMs)
      : undefined
  return (
    <Tooltip label={`${card.localId} ${card.title}`} portal>
      <div
        className="dswf-wb-swimcard"
        data-dswf-wb-swim-card={card.taskId}
        {...(onOpenTask !== undefined
          ? {
              role: 'button',
              tabIndex: 0,
              onClick: () => onOpenTask(card.taskId),
              onKeyDown: (event: ReactKeyboardEvent<HTMLElement>): void => {
                openTaskFromKeyboard(event, () => onOpenTask(card.taskId))
              },
            }
          : {})}
      >
        <div className="dswf-wb-swimcard-key">
          {card.localId}
          {card.sourceTask !== undefined ? (
            <span className="dswf-wb-fixchip">fix</span>
          ) : null}
        </div>
        <div className="dswf-wb-swimcard-title">{card.title}</div>
        <div className="dswf-wb-swimcard-foot">
          {duration !== undefined ? (
            <span className="dswf-wb-swimcard-time">⏱ {duration}</span>
          ) : null}
          {card.sessionCount > 0 ? (
            <span className="dswf-wb-swimcard-links">{`⟞${card.sessionCount}`}</span>
          ) : null}
        </div>
      </div>
    </Tooltip>
  )
}

export function SwimlaneView(props: SwimlaneViewProps): ReactNode {
  const { cards, onOpenTask } = props
  ensureSwimlaneStyles()
  const columns = swimColumnsOf(cards)
  return (
    <div className="dswf-wb-swim" data-dswf-wb-swim="">
      {columns.map((column) => {
        const empty = column.cards.length === 0
        return (
          <div
            className={empty ? 'dswf-wb-swimcol is-empty' : 'dswf-wb-swimcol'}
            data-dswf-wb-swim-col={column.status}
            key={column.status}
          >
            <Tooltip
              label={
                empty
                  ? '无此状态任务'
                  : `${TASK_STATUS_LABELS[column.status].zh}（${TASK_STATUS_LABELS[column.status].en}）`
              }
              portal
            >
              <div
                className="dswf-wb-swimcolhead"
                data-dswf-wb-swim-col-head={column.status}
              >
                <StateDot
                  state={dotStateOf(taskDotStateOf(column.status))}
                  size={8}
                />
                <span>{TASK_STATUS_LABELS[column.status].zh}</span>
                <span className="dswf-wb-swimcolcount">
                  {column.cards.length}
                </span>
              </div>
            </Tooltip>
            {empty
              ? null
              : column.cards.map((card) => (
                  <SwimCard
                    key={card.taskId}
                    card={card}
                    onOpenTask={onOpenTask}
                  />
                ))}
          </div>
        )
      })}
    </div>
  )
}
