// 复盘卡（ui-usage §10 / spec Goal 10）：左全流程时间线（条目正下方原地展开详情，↑/↓ 移动、Esc/再点收起，同一时刻只展开一条）+ 右四项硬指标与流程计数；卡体高上限 560px。
// 数据 = 任务 4 读面（forgeTasks/reviewTimeline 与 checkpointRead DTO 经 props 注入）；「动态追加」标签与计数首版裁剪（无台账依据），阻塞处置仅呈现台账已有的原因与根因归类。
import { useRef, useState } from 'react'
import { BLOCK_KIND } from '../../atomic/block-kind.js'
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import type {
  CheckpointReadDto,
  ContainerMetricsDto,
  ReviewFlowCounts,
  ReviewTimelineEntry,
  ReviewTimelineTaskItem,
} from '@dsh-forge/lib-api/dto/forge'
import { BlockCardHeader } from '../../atomic/block-header.js'
import { useEscSeam } from '../../detail/esc-seam.js'

const STROKE = '0.5px solid' // dsw-raw 官方 0.5px 描边语言（layout/styles.ts 同款）
const MONO = 'var(--ds-font-family-code, monospace)' // dsw-raw 官方主题无等宽族令牌（layout/styles.ts 同款豁免）

const RETRO_CSS = `
/* 卡体高上限 560px（原型 .retro-split，原型 L598）；左右两栏 58%/42% 各自内滚，中缝竖分隔线由右栏 border-left 承载 */
.dswf-wb .dswf-retro-split { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: 58% minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); overflow: hidden; max-height: 560px; }
.dswf-wb .dswf-retro-left { min-width: 0; overflow-y: auto; overflow-x: hidden; padding: 10px 16px 10px 14px; }
.dswf-wb .dswf-retro-right { min-width: 0; overflow-y: auto; overflow-x: hidden; padding: 10px 16px 12px; border-left: ${STROKE} var(--dsw-alias-border-l1); }
.dswf-wb[data-dswf-arrange='stacked'] .dswf-retro-split { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, auto) minmax(0, auto); max-height: none; }
.dswf-wb[data-dswf-arrange='stacked'] .dswf-retro-left { max-height: 360px; border-bottom: ${STROKE} var(--dsw-alias-border-l1); }
.dswf-wb[data-dswf-arrange='stacked'] .dswf-retro-right { border-left: none; }

/* 顶部图例（原型 .rt-leg L601） */
.dswf-wb .dswf-retro-leg { display: flex; gap: 14px; flex-wrap: wrap; font-size: var(--dsw-font-xxxs-11-font-size); color: var(--dsw-alias-label-tertiary); margin-bottom: 10px; }
.dswf-wb .dswf-retro-leg i { display: inline-block; width: 8px; height: 8px; border-radius: 999px; margin-right: 5px; vertical-align: -1px; }

/* 内滚滚动条：5px 细条 + 999 圆角（DESIGN.md 滚动条约定；light thumb 直取原型 dsw-raw 字面，原型 L47-49 无令牌） */
.dswf-wb .dswf-retro-split ::-webkit-scrollbar { width: 5px; height: 5px; }
.dswf-wb .dswf-retro-split ::-webkit-scrollbar-thumb { background: #d4d6d9; border-radius: 999px; }
.dswf-wb .dswf-retro-split ::-webkit-scrollbar-thumb:hover { background: #b9bcc0; }
body[data-ds-dark-theme] .dswf-wb .dswf-retro-split ::-webkit-scrollbar-thumb { background: var(--dsw-alias-border-l2); }

/* 一条从顶到底的竖线（.rt-tl::before）；条目与展开详情都叠在线上，展开不断开（原型 L2841-2843） */
.dswf-wb .dswf-retro-tl { position: relative; }
.dswf-wb .dswf-retro-tl::before { content: ''; position: absolute; left: 4px; top: 0; bottom: 0; width: 1px; background: var(--dsw-alias-border-l2); }
.dswf-wb .dswf-retro-ev { position: relative; display: flex; align-items: flex-start; gap: 10px; padding: 6px 0 6px 18px; border: none; border-left: 1px solid transparent; background: transparent; width: 100%; text-align: left; font: inherit; font-size: var(--dsw-font-xxs-12-font-size); line-height: 18px; cursor: pointer; }
.dswf-wb .dswf-retro-ev:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: -2px; border-radius: 6px; }
.dswf-wb .dswf-retro-ev:hover .dswf-retro-ev-tx, .dswf-wb .dswf-retro-ev:focus-visible .dswf-retro-ev-tx { color: var(--dsw-alias-state-business-primary); }
.dswf-wb .dswf-retro-ev.is-on { background: var(--dsw-alias-interactive-bg-hover); }
.dswf-wb .dswf-retro-ev.is-on .dswf-retro-ev-tx { color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-retro-ev-nd { position: absolute; left: -5px; top: 11px; width: 8px; height: 8px; border-radius: 999px; background: var(--dsw-alias-border-l3); border: 1.5px solid var(--dsw-alias-bg-base); box-sizing: content-box; }
.dswf-wb .dswf-retro-ev[data-dswf-retro-kind='checkpoint'] .dswf-retro-ev-nd { background: var(--dsw-alias-label-tertiary); }
.dswf-wb .dswf-retro-ev[data-dswf-retro-kind='blocked'] .dswf-retro-ev-nd { background: var(--dsw-alias-state-error-primary); }
.dswf-wb .dswf-retro-ev[data-dswf-retro-kind='bug'] .dswf-retro-ev-nd { background: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-retro-ev-tm { flex: none; width: 76px; margin-top: 1px; font-family: ${MONO}; font-size: var(--dsw-font-xxxs-11-font-size); line-height: 16px; color: var(--dsw-alias-label-caption); }
.dswf-wb .dswf-retro-ev-tx { flex: 1 1 auto; min-width: 0; color: var(--dsw-alias-label-secondary); }
.dswf-wb .dswf-retro-ev[data-dswf-retro-kind='blocked'] .dswf-retro-ev-tx, .dswf-wb .dswf-retro-ev[data-dswf-retro-kind='bug'] .dswf-retro-ev-tx { color: var(--dsw-alias-label-primary); }
/* 阻塞处置行内仅呈现台账已有的原因与根因归类两行（原型 .rt-sub L2929） */
.dswf-wb .dswf-retro-sub { display: flex; flex-direction: column; gap: 2px; margin-top: 2px; }
.dswf-wb .dswf-retro-sub span { display: flex; gap: 6px; font-size: var(--dsw-font-xxs-12-font-size); line-height: 18px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.dswf-wb .dswf-retro-sub i { flex: none; font-style: normal; color: var(--dsw-alias-label-caption); }
/* 行尾标签：阻塞处置 err 红、缺陷黑底白字（原型 chip.err / chip.bug） */
.dswf-wb .dswf-retro-kg { flex: none; display: inline-flex; align-items: center; height: 20px; padding: 0 10px; border-radius: 999px; font-size: var(--dsw-font-xxs-12-font-size); line-height: 18px; white-space: nowrap; }
.dswf-wb .dswf-retro-kg.is-err { color: var(--dsw-alias-state-error-primary); border: ${STROKE} var(--dsw-alias-state-error-primary); background: transparent; }
.dswf-wb .dswf-retro-kg.is-bug { color: #fff; border: ${STROKE} var(--dsw-alias-label-primary); background: var(--dsw-alias-label-primary); }

/* 条目详情：原地展开在条目正下方（不弹窗不跳转），浅灰小卡（原型 .rt-detail L2874） */
.dswf-wb .dswf-retro-detail { position: relative; margin: 2px 8px 6px 22px; padding: 8px 12px; border: ${STROKE} var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); display: flex; flex-direction: column; gap: 2px; }
.dswf-wb .dswf-retro-kv { display: flex; font-size: var(--dsw-font-xxs-12-font-size); line-height: 19px; color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-retro-kv .dswf-retro-k { flex: none; width: 84px; color: var(--dsw-alias-label-caption); }
.dswf-wb .dswf-retro-kv .dswf-retro-v { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.dswf-wb .dswf-retro-v.is-mono { font-family: ${MONO}; }

/* 右栏：小节标题 + 带边框小卡两列 grid（原型 .rt-t/.rt-grid/.rt-m L2858） */
.dswf-wb .dswf-retro-t { font-size: var(--dsw-font-xxs-12-font-size); color: var(--dsw-alias-label-caption); margin: 2px 0 6px; }
.dswf-wb .dswf-retro-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-bottom: 12px; }
.dswf-wb .dswf-retro-m { padding: 8px 10px; border: ${STROKE} var(--dsw-alias-border-l2); border-radius: 8px; min-width: 0; }
.dswf-wb .dswf-retro-m .dswf-retro-mv { font-size: 20px; /* dsw-raw 原型指标大数刻度（原型 L2862，官方无 20px 大数令牌） */ line-height: 24px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-retro-m .dswf-retro-mn { font-size: var(--dsw-font-xxs-12-font-size); color: var(--dsw-alias-label-secondary); }
.dswf-wb .dswf-retro-m .dswf-retro-mw { font-size: var(--dsw-font-xxxs-11-font-size); line-height: 16px; color: var(--dsw-alias-label-tertiary); margin-top: 2px; }
.dswf-wb .dswf-retro-empty { padding: 10px 0; font-size: var(--dsw-font-xxs-12-font-size); color: var(--dsw-alias-label-secondary); }
`

export function ensureRetroStyles(): void {
  if (typeof document === 'undefined') return // 无 DOM 求值环境静默跳过
  if (document.querySelector('style[data-dswf-forge-retro]') !== null) return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-retro', '')
  style.textContent = RETRO_CSS
  document.head.append(style)
}

export type RetroEntryKind = 'checkpoint' | 'blocked' | 'bug' | 'other'

/** 条目四类分型（图例同源）：阻塞结算 → blocked；缺陷 → bug；检查点 → checkpoint；其余 → other */
export function retroEntryKindOf(entry: ReviewTimelineEntry): RetroEntryKind {
  if (entry.kind === 'checkpoint') return 'checkpoint'
  if (entry.kind === 'bug') return 'bug'
  if (entry.kind === 'settlement' && entry.result === 'blocked')
    return 'blocked'
  return 'other'
}

const CHECKPOINT_LABELS: readonly (readonly [
  pattern: RegExp,
  label: string,
])[] = [
  [/^first-pass-complete$/, '首过完成'],
  [/^retro-done$/, '复盘完成'],
  [/^review-wave-(\d+)$/, '评审波'],
  [/^stabilized$/, '稳定'],
  [/^merged$/, '合并'],
  [/^derived-to-child$/, '派生子项'],
]

/** 检查点标识 → 界面词（review-wave-N 带波序数；未知标识原样回显） */
export function checkpointLabelOf(mark: string): string {
  for (const [pattern, label] of CHECKPOINT_LABELS) {
    const m = pattern.exec(mark)
    if (m === null) continue
    const seq = m[1]
    return seq === undefined ? label : `${label} ${seq}`
  }
  return mark
}

/** 检查点行描述语（原型 renderSecRetro `${t} · ${desc}` 形态；DTO 无 desc 字段，由 mark 类型推出） */
const CHECKPOINT_DESCS: readonly (readonly [pattern: RegExp, desc: string])[] =
  [
    [/^first-pass-complete$/, '首轮结算完成'],
    [/^retro-done$/, '复盘产出修复任务'],
    [/^review-wave-\d+$/, '评审复核通过'],
    [/^stabilized$/, '待解阻后到达'],
    [/^merged$/, '未到达'],
    [/^derived-to-child$/, '未到达'],
  ]

function checkpointDescOf(mark: string): string {
  for (const [pattern, desc] of CHECKPOINT_DESCS) {
    if (pattern.test(mark)) return desc
  }
  return '—'
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

/** 条目时间两行拆分（日期 / 时分秒）；非时间串原样单行回显 */
export function retroTimeLines(iso: string): readonly [string, string] {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return [iso, '']
  return [
    `${at.getFullYear()}-${pad2(at.getMonth() + 1)}-${pad2(at.getDate())}`,
    `${pad2(at.getHours())}:${pad2(at.getMinutes())}:${pad2(at.getSeconds())}`,
  ]
}

/** 批量创建合并条目的行文本（原型 L2853 同一规则：创建 N 个任务（ids），N=1 同形态） */
export function taskCreatedTextOf(
  tasks: readonly ReviewTimelineTaskItem[],
): string {
  const ids = tasks.map((t) => t.localId).join('、')
  return `创建 ${tasks.length} 个任务（${ids}）`
}

/** 条目行文本（时间线第三列内容列） */
export function retroEntryTextOf(entry: ReviewTimelineEntry): string {
  switch (entry.kind) {
    case 'checkpoint':
      return `${checkpointLabelOf(entry.mark)} · ${checkpointDescOf(entry.mark)}`
    case 'task-created':
      return taskCreatedTextOf(entry.tasks)
    case 'settlement':
      return entry.result === 'blocked'
        ? entry.blockedReason === undefined
          ? `${entry.localId} 标记为已阻塞`
          : `${entry.localId} 标记为已阻塞：${entry.blockedReason}`
        : entry.summary === undefined
          ? `${entry.localId} 结算成功`
          : `${entry.localId} ${entry.summary}`
    case 'bug':
      return `${entry.bugId} ${entry.summary}`
  }
}

// ── 键盘交互逻辑（纯函数，单测覆盖行为；几何不进 vitest）──

export type RetroKeyAction =
  | { readonly kind: 'toggle'; readonly index: number }
  | { readonly kind: 'collapse' }
  | { readonly kind: 'move'; readonly index: number }
  | { readonly kind: 'none' }

/** 键盘动作归约：Enter/空格切换展开、Esc 收起已展开条、↑/↓ 在条目间移动（越界不动） */
export function retroKeyActionOf(
  key: string,
  focusedIndex: number,
  count: number,
  expandedIndex: number | undefined,
): RetroKeyAction {
  if (key === 'Enter' || key === ' ')
    return { kind: 'toggle', index: focusedIndex }
  if (key === 'Escape') {
    return expandedIndex === undefined ? { kind: 'none' } : { kind: 'collapse' }
  }
  if (key === 'ArrowDown') {
    return focusedIndex + 1 < count
      ? { kind: 'move', index: focusedIndex + 1 }
      : { kind: 'none' }
  }
  if (key === 'ArrowUp') {
    return focusedIndex > 0
      ? { kind: 'move', index: focusedIndex - 1 }
      : { kind: 'none' }
  }
  return { kind: 'none' }
}

const MISSING = '—'

function KvRow(props: {
  readonly k: string
  readonly mono?: boolean
  readonly children: ReactNode
}): ReactNode {
  return (
    <div className="dswf-retro-kv" data-dswf-retro-kv={props.k}>
      <span className="dswf-retro-k">{props.k}</span>
      <span
        className={
          props.mono === true ? 'dswf-retro-v is-mono' : 'dswf-retro-v'
        }
      >
        {props.children}
      </span>
    </div>
  )
}

function ratioOf(value: number): string {
  return `${Math.round(value * 100)}%`
}

function reworkTextOf(value: number): string {
  return `1 : ${value}`
}

function wavesHintOf(
  marks: readonly CheckpointReadDto['marks'][number][],
): string {
  const waves = marks
    .map((m) => m.mark)
    .filter((mark) => /^review-wave-\d+$/.test(mark))
  return waves.length === 0 ? 'review-wave-N 计数' : waves.join(' · ')
}

function MetricTile(props: {
  readonly name: string
  readonly value: string
  readonly hint: string
  readonly anchor: 'metric' | 'count'
}): ReactNode {
  return (
    <div
      className="dswf-retro-m"
      data-dswf-retro-metric={
        props.anchor === 'metric' ? props.name : undefined
      }
      data-dswf-retro-count={props.anchor === 'count' ? props.name : undefined}
    >
      <div className="dswf-retro-mv">{props.value}</div>
      <div className="dswf-retro-mn">{props.name}</div>
      <div className="dswf-retro-mw">{props.hint}</div>
    </div>
  )
}

function MetricsGrid(props: {
  readonly metrics: ContainerMetricsDto
  readonly marks: CheckpointReadDto['marks']
}): ReactNode {
  const tile = (name: string, value: string, hint: string): ReactNode => (
    <MetricTile name={name} value={value} hint={hint} anchor="metric" />
  )
  return (
    <>
      {tile(
        '首过完成率',
        ratioOf(props.metrics.firstPassRate),
        '首次结算即成功的任务数 ÷ 已结算任务数',
      )}
      {tile(
        '返工提交比',
        reworkTextOf(props.metrics.reworkRatio),
        '非 fix 链根任务的 blocked 结算行数 ÷ 结算总行数',
      )}
      {tile(
        '评审波数',
        String(props.metrics.reviewWaves),
        wavesHintOf(props.marks),
      )}
      {tile(
        '修复密度',
        ratioOf(props.metrics.fixDensity),
        '按最新 success commit 去重后的修复链数 ÷ 已结算任务数',
      )}
    </>
  )
}

function CountsGrid(props: { readonly counts: ReviewFlowCounts }): ReactNode {
  const tile = (name: string, value: string, hint: string): ReactNode => (
    <MetricTile name={name} value={value} hint={hint} anchor="count" />
  )
  return (
    <>
      {tile('任务', String(props.counts.tasks), '本次任务循环内的全部任务')}
      {tile('已结算', String(props.counts.settled), '状态为已完成的任务')}
      {tile('阻塞处置', String(props.counts.blocked), '时间线上的阻塞标记次数')}
      {tile('缺陷', String(props.counts.bugs), '本次任务循环中登记的缺陷')}
    </>
  )
}

function SettlementDetail(props: {
  readonly entry: Extract<ReviewTimelineEntry, { kind: 'settlement' }>
  readonly slug: string
}): ReactNode {
  const entry = props.entry
  return (
    <>
      <KvRow k="任务">{`${entry.localId} ${entry.title}`}</KvRow>
      <KvRow k="任务状态">
        {entry.result === 'blocked' ? '阻塞处置' : '结算成功'}
      </KvRow>
      <KvRow k="归属">{props.slug}</KvRow>
      <KvRow k="执行会话">{MISSING}</KvRow>
      {entry.result === 'blocked' && entry.blockedReason !== undefined ? (
        <KvRow k="阻塞原因">{entry.blockedReason}</KvRow>
      ) : null}
      {entry.result === 'blocked' && entry.rootCause !== undefined ? (
        <KvRow k="根因归类">{entry.rootCause}</KvRow>
      ) : null}
      <KvRow k="内容">{retroEntryTextOf(entry)}</KvRow>
    </>
  )
}

function BugDetail(props: {
  readonly entry: Extract<ReviewTimelineEntry, { kind: 'bug' }>
}): ReactNode {
  const entry = props.entry
  return (
    <>
      <KvRow k="缺陷">{`${entry.bugId} ${entry.summary}`}</KvRow>
      <KvRow k="缺陷状态">{entry.status ?? MISSING}</KvRow>
      <KvRow k="错误类型" mono={entry.errorType !== undefined}>
        {entry.errorType ?? MISSING}
      </KvRow>
      <KvRow k="疑似位置">{MISSING}</KvRow>
      <KvRow k="来源任务">{MISSING}</KvRow>
    </>
  )
}

function EntryDetail(props: {
  readonly entry: ReviewTimelineEntry
  readonly slug: string
}): ReactNode {
  const entry = props.entry
  return (
    <div className="dswf-retro-detail" data-dswf-retro-detail="">
      <KvRow k="时间" mono>
        {entry.at}
      </KvRow>
      <KvRow k="类型">
        {entry.kind === 'checkpoint'
          ? '检查点'
          : entry.kind === 'bug'
            ? '缺陷'
            : entry.kind === 'settlement' && entry.result === 'blocked'
              ? '阻塞处置'
              : '任务事件'}
      </KvRow>
      {entry.kind === 'checkpoint' ? (
        <KvRow k="检查点标识" mono>
          {entry.mark}
        </KvRow>
      ) : null}
      {entry.kind === 'settlement' ? (
        <SettlementDetail entry={entry} slug={props.slug} />
      ) : null}
      {entry.kind === 'bug' ? <BugDetail entry={entry} /> : null}
      {entry.kind === 'task-created' ? (
        <>
          <KvRow k="任务数">{String(entry.tasks.length)}</KvRow>
          <KvRow k="涉及任务">
            {entry.tasks.map((t) => (
              <span key={t.taskId} style={{ display: 'block' }}>
                {`${t.localId} ${t.title}`}
              </span>
            ))}
          </KvRow>
        </>
      ) : null}
      {entry.kind !== 'settlement' && entry.kind !== 'bug' ? (
        <KvRow k="内容">{retroEntryTextOf(entry)}</KvRow>
      ) : null}
    </div>
  )
}

export interface RetroCardProps {
  readonly slug: string
  readonly timeline: readonly ReviewTimelineEntry[]
  readonly read: CheckpointReadDto
}

function RetroLegend(props: {
  readonly blockedCount: number
  readonly bugCount: number
}): ReactNode {
  return (
    <div className="dswf-retro-leg" data-dswf-retro-leg="">
      <span>
        <i style={{ background: 'var(--dsw-alias-label-tertiary)' }} />
        检查点
      </span>
      <span>
        <i style={{ background: 'var(--dsw-alias-state-error-primary)' }} />
        {`阻塞处置 ${props.blockedCount}`}
      </span>
      <span>
        <i style={{ background: 'var(--dsw-alias-label-primary)' }} />
        {`缺陷 ${props.bugCount}`}
      </span>
      <span>
        <i style={{ background: 'var(--dsw-alias-border-l3)' }} />
        其他
      </span>
    </div>
  )
}

function TimelineEntry(props: {
  readonly entry: ReviewTimelineEntry
  readonly slug: string
  readonly index: number
  readonly expanded: boolean
  readonly onToggle: (index: number) => void
  readonly onKeyDown: (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => void
  readonly refFn: (el: HTMLButtonElement | null) => void
}): ReactNode {
  const { entry, index } = props
  const kind = retroEntryKindOf(entry)
  const [dateLine, timeLine] = retroTimeLines(entry.at)
  return (
    <>
      <button
        type="button"
        className={`dswf-retro-ev${props.expanded ? ' is-on' : ''}`}
        data-dswf-retro-ev={index}
        data-dswf-retro-kind={kind}
        aria-expanded={props.expanded}
        onClick={() => props.onToggle(index)}
        onKeyDown={(event) => props.onKeyDown(event, index)}
        ref={props.refFn}
      >
        <span className="dswf-retro-ev-nd" />
        <span className="dswf-retro-ev-tm">
          {timeLine === '' ? (
            <>{dateLine}</>
          ) : (
            <>
              {dateLine}
              <br />
              {timeLine}
            </>
          )}
        </span>
        <span className="dswf-retro-ev-tx">
          {retroEntryTextOf(entry)}
          {kind === 'blocked' &&
          entry.kind === 'settlement' &&
          (entry.blockedReason !== undefined ||
            entry.rootCause !== undefined) ? (
            <span className="dswf-retro-sub">
              {entry.blockedReason !== undefined ? (
                <span>
                  <i>原因</i>
                  {entry.blockedReason}
                </span>
              ) : null}
              {entry.rootCause !== undefined ? (
                <span>
                  <i>根因归类</i>
                  {entry.rootCause}
                </span>
              ) : null}
            </span>
          ) : null}
        </span>
        {kind === 'blocked' ? (
          <span className="dswf-retro-kg is-err">阻塞处置</span>
        ) : null}
        {kind === 'bug' ? (
          <span className="dswf-retro-kg is-bug">缺陷</span>
        ) : null}
      </button>
      {props.expanded ? <EntryDetail entry={entry} slug={props.slug} /> : null}
    </>
  )
}

function TimelineList(props: {
  readonly timeline: readonly ReviewTimelineEntry[]
  readonly slug: string
  readonly expandedIndex: number | undefined
  readonly onToggle: (index: number) => void
  readonly onKeyDown: (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => void
  readonly entryRefs: (el: HTMLButtonElement | null) => (index: number) => void
}): ReactNode {
  return (
    <div className="dswf-retro-tl" data-dswf-retro-tl="">
      {props.timeline.map((entry, index) => (
        <div key={`${entry.kind}-${entry.at}-${index}`} data-dswf-retro-row="">
          <TimelineEntry
            entry={entry}
            slug={props.slug}
            index={index}
            expanded={props.expandedIndex === index}
            onToggle={props.onToggle}
            onKeyDown={props.onKeyDown}
            refFn={(el) => props.entryRefs(el)(index)}
          />
        </div>
      ))}
    </div>
  )
}

function MetricsColumn(props: { readonly read: CheckpointReadDto }): ReactNode {
  return (
    <div className="dswf-retro-right" data-dswf-retro-right="">
      <div className="dswf-retro-t">四项硬指标</div>
      <div className="dswf-retro-grid" data-dswf-retro-metrics="">
        <MetricsGrid metrics={props.read.metrics} marks={props.read.marks} />
      </div>
      <div className="dswf-retro-t">流程计数</div>
      <div className="dswf-retro-grid" data-dswf-retro-counts="">
        <CountsGrid counts={props.read.counts} />
      </div>
    </div>
  )
}

/** 复盘卡：左全流程时间线 + 右四项硬指标与流程计数（Goal 10） */
export function RetroCard(props: RetroCardProps): ReactNode {
  ensureRetroStyles()
  const [expandedIndex, setExpandedIndex] = useState<number | undefined>(
    undefined,
  )
  const entryRefs = useRef<(HTMLButtonElement | null)[]>([])
  const count = props.timeline.length

  const blockedCount = props.timeline.filter(
    (e) => retroEntryKindOf(e) === 'blocked',
  ).length
  const bugCount = props.timeline.filter(
    (e) => retroEntryKindOf(e) === 'bug',
  ).length

  // 弹窗内非 dialog 层（复盘时间线）不在官方 Modal 的 Esc 保护集合内——经任务 9 的
  // Modal.onKeyDownCapture 捕获缝先吃 Esc（有展开详情才消费），不同时关闭所在弹窗。
  useEscSeam((event) => {
    if (event.key !== 'Escape' || expandedIndex === undefined) return false
    event.preventDefault()
    setExpandedIndex(undefined)
    return true
  }, expandedIndex !== undefined)

  const onEntryKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ): void => {
    const action = retroKeyActionOf(event.key, index, count, expandedIndex)
    switch (action.kind) {
      case 'toggle':
        event.preventDefault()
        setExpandedIndex(
          expandedIndex === action.index ? undefined : action.index,
        )
        break
      case 'collapse':
        event.preventDefault()
        setExpandedIndex(undefined)
        break
      case 'move':
        event.preventDefault()
        entryRefs.current[action.index]?.focus()
        break
      case 'none':
        break
    }
  }

  return (
    <section
      className="dswf-wb-block"
      data-dswf-retro=""
      data-dswf-block-kind={BLOCK_KIND.specReview}
    >
      <BlockCardHeader title="复盘" />
      <div className="dswf-wb-block-body">
        <div className="dswf-retro-split">
          <div className="dswf-retro-left" data-dswf-retro-left="">
            <RetroLegend blockedCount={blockedCount} bugCount={bugCount} />
            {props.timeline.length === 0 ? (
              <div className="dswf-retro-empty" data-dswf-retro-empty="">
                暂无时间线条目
              </div>
            ) : (
              <TimelineList
                timeline={props.timeline}
                slug={props.slug}
                expandedIndex={expandedIndex}
                onToggle={(index) =>
                  setExpandedIndex(expandedIndex === index ? undefined : index)
                }
                onKeyDown={onEntryKeyDown}
                entryRefs={(el) => (index) => {
                  entryRefs.current[index] = el
                }}
              />
            )}
          </div>
          <MetricsColumn read={props.read} />
        </div>
      </div>
    </section>
  )
}
