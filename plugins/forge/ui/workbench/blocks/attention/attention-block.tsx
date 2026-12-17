// 需关注块（ui-usage §5）：三域轻组合子区块（行 = 7px 状态点 + 两行文本，已了结灰点置底）；三域各自独立降级（单域缺席只降级该域子区块），点条目经 onDrill 下钻。
import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactNode } from 'react'
import { BLOCK_KIND } from '../../atomic/block-kind.js'
import { BlockLoadingOverlay } from '../../atomic/block-loading.js'
import { BlockCardHeader } from '../../atomic/block-header.js'
import { ScrollableList } from '../../atomic/scrollable-list.js'
import type { StateDotState } from '@deepseek-ai/dsh-client-ui-primitives'
import {
  bugRowsOf,
  flowRowsOf,
  taskRowsOf,
  type AttentionBugItem,
  type AttentionDomain,
  type AttentionDrill,
  type AttentionFlowItem,
  type AttentionRow,
  type AttentionTaskItem,
  type AttentionTone,
} from './attention-model.js'

const ATTENTION_CSS = `
/* 域子区块可收缩（min-height:0 + flex 收缩）：块体定高（388 行轨道）下三域列表各自内部滚动，
   块体不被行数撑高、尾部不被块体裁剪而不可达（原型 .blk-b overflow:hidden + .lst flex 同语义） */
.dswf-wb .dswf-att-domain { flex: 0 1 auto; min-height: 0; display: flex; flex-direction: column; }
.dswf-wb .dswf-att-domain-h { flex: none; padding: 6px 14px 2px; font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-caption); }
.dswf-wb .dswf-att-row { display: flex; align-items: flex-start; gap: 8px; width: 100%; padding: 8px 12px; border: none; background: none; text-align: left; cursor: pointer; color: var(--dsw-alias-label-primary); font: var(--dsw-font-xs-13); line-height: 20px; }
.dswf-wb .dswf-att-row:hover, .dswf-wb .dswf-att-row:focus-visible { background: var(--dsw-alias-interactive-bg-hover); }
.dswf-wb .dswf-att-dot { flex: none; margin-top: 6px; }
/* 状态点满径 7px（原型 .sdot 刻度）：官方 StateDot 默认 20% 内缩画小芯，调用点收满 */
.dswf-wb .dswf-att-dot::after { inset: 0; }
.dswf-wb .dswf-att-row.is-resolved .dswf-att-tx { color: var(--dsw-alias-label-caption); }
.dswf-wb .dswf-att-tx { display: flex; flex-direction: column; min-width: 0; }
.dswf-wb .dswf-att-title { display: block; }
.dswf-wb .dswf-att-trail { display: block; margin-top: 2px; font: var(--dsw-font-xxs-12); font-size: 11px; line-height: 20px; color: var(--dsw-alias-label-caption); }
.dswf-wb .dswf-att-degraded { padding: 10px 14px; display: flex; align-items: center; gap: 10px; font: var(--dsw-font-xs-13); color: var(--dsw-alias-label-caption); }
/* 堆叠态收敛：原型 #page-overview.stacked .lst{max-height:340px}（原型 L177）把整块列表区收敛到 340 帽内滚、
   块体不被行数撑高——壳三域子区块在受限列表区内按 flex 收缩、各自内滚（块体 = 卡头 + ≤340 列表区，与原型同语义） */
.dswf-wb[data-dswf-arrange='stacked'] [data-dswf-attention-body] { max-height: 340px; }
`

const DOT_STATE_BY_TONE: Readonly<Record<AttentionTone, StateDotState>> = {
  err: 'error',
  warn: 'warning',
  resolved: 'idle',
}

export function attentionDotStateOf(tone: AttentionTone): StateDotState {
  return DOT_STATE_BY_TONE[tone]
}

export function ensureAttentionStyles(): void {
  if (typeof document === 'undefined') return
  if (document.querySelector('style[data-dswf-forge-attention]') !== null)
    return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-attention', '')
  style.textContent = ATTENTION_CSS
  document.head.append(style)
}

export interface AttentionDomainState<T> {
  readonly phase: 'ready' | 'unavailable'
  readonly items: readonly T[]
}

export interface AttentionBlockProps {
  readonly loading?: boolean
  readonly tasks: AttentionDomainState<AttentionTaskItem>
  readonly bugs: AttentionDomainState<AttentionBugItem>
  readonly flows: AttentionDomainState<AttentionFlowItem>
  readonly onRetryDomain?: (domain: AttentionDomain) => void
  readonly onDrill?: (drill: AttentionDrill) => void
}

const DOMAIN_TITLES: Readonly<Record<AttentionDomain, string>> = {
  tasks: '阻塞与中断任务',
  bugs: '未关闭缺陷',
  flows: '待人工裁决流转',
}

function AttentionRowButton(props: {
  readonly row: AttentionRow
  readonly onDrill?: (drill: AttentionDrill) => void
}): ReactNode {
  return (
    <button
      type="button"
      className={
        props.row.tone === 'resolved'
          ? 'dswf-att-row is-resolved'
          : 'dswf-att-row'
      }
      data-dswf-att-row={props.row.key}
      data-dswf-att-row-tone={props.row.tone}
      onClick={() => props.onDrill?.(props.row.drill)}
    >
      <StateDot
        state={attentionDotStateOf(props.row.tone)}
        size={7}
        className="dswf-att-dot"
      />
      <span className="dswf-att-tx">
        <span className="dswf-att-title">{props.row.title}</span>
        <span className="dswf-att-trail">{props.row.trail}</span>
      </span>
    </button>
  )
}

function AttentionDomainSection(props: {
  readonly domain: AttentionDomain
  readonly phase: 'ready' | 'unavailable'
  readonly rows: readonly AttentionRow[]
  readonly onRetryDomain?: (domain: AttentionDomain) => void
  readonly onDrill?: (drill: AttentionDrill) => void
}): ReactNode {
  const title = DOMAIN_TITLES[props.domain]
  if (props.phase === 'unavailable') {
    return (
      <div className="dswf-att-domain" data-dswf-att-domain={props.domain}>
        <div className="dswf-att-domain-h">{title}</div>
        <div
          className="dswf-att-degraded"
          data-dswf-att-degraded={props.domain}
        >
          <span>{`${title}暂不可用`}</span>
          <button
            type="button"
            className="dswf-scroll-list-clear"
            data-dswf-att-retry={props.domain}
            onClick={() => props.onRetryDomain?.(props.domain)}
          >
            重试
          </button>
        </div>
      </div>
    )
  }
  if (props.rows.length === 0) return null
  return (
    <div className="dswf-att-domain" data-dswf-att-domain={props.domain}>
      <div className="dswf-att-domain-h">{title}</div>
      <ScrollableList
        items={props.rows.map((row) => (
          <AttentionRowButton key={row.key} row={row} onDrill={props.onDrill} />
        ))}
        emptyTitle={title}
        anchor={`attention-${props.domain}`}
      />
    </div>
  )
}

/** 需关注块：三域子区块轻组合；计数 = 三域就绪条目总数 */
export function AttentionBlock(props: AttentionBlockProps): ReactNode {
  ensureAttentionStyles()
  const taskRows = taskRowsOf(props.tasks.items)
  const bugRows = bugRowsOf(props.bugs.items)
  const flowRows = flowRowsOf(props.flows.items)
  const total =
    (props.tasks.phase === 'ready' ? taskRows.length : 0) +
    (props.bugs.phase === 'ready' ? bugRows.length : 0) +
    (props.flows.phase === 'ready' ? flowRows.length : 0)
  const allEmpty =
    total === 0 &&
    props.tasks.phase === 'ready' &&
    props.bugs.phase === 'ready' &&
    props.flows.phase === 'ready'
  return (
    <section
      className="dswf-wb-block"
      data-dswf-attention=""
      data-dswf-block-kind={BLOCK_KIND.attention}
    >
      {props.loading === true ? <BlockLoadingOverlay /> : null}
      <BlockCardHeader title="需关注" count={total} anchor="attention" />
      <div className="dswf-wb-block-body" data-dswf-attention-body="">
        {allEmpty ? (
          <ScrollableList
            items={[]}
            emptyTitle="暂无待关注条目"
            anchor="attention-empty"
          />
        ) : (
          <>
            <AttentionDomainSection
              domain="tasks"
              phase={props.tasks.phase}
              rows={taskRows}
              onRetryDomain={props.onRetryDomain}
              onDrill={props.onDrill}
            />
            <AttentionDomainSection
              domain="bugs"
              phase={props.bugs.phase}
              rows={bugRows}
              onRetryDomain={props.onRetryDomain}
              onDrill={props.onDrill}
            />
            <AttentionDomainSection
              domain="flows"
              phase={props.flows.phase}
              rows={flowRows}
              onRetryDomain={props.onRetryDomain}
              onDrill={props.onDrill}
            />
          </>
        )}
      </div>
    </section>
  )
}
