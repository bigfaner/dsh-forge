import type { MouseEvent, ReactNode } from 'react'
import { useState } from 'react'
import { BLOCK_KIND } from '../../atomic/block-kind.js'
import { BlockLoadingOverlay } from '../../atomic/block-loading.js'
import { BlockCardHeader } from '../../atomic/block-header.js'
import { ScrollableList } from '../../atomic/scrollable-list.js'
import { MultiSelectDropdown } from '../../atomic/select-dropdown.js'
import { SearchInput } from '../../atomic/search-input.js'
import {
  statusLabelOf,
  statusesOf,
  type SpecStatusValue,
} from '../../atomic/status-enum.js'
import { StatusChip } from '../../atomic/status-chip.js'
import type { WorkbenchStatusTone } from '../../atomic/status-tone.js'
import { emptyListTitleOf } from './empty-list.js'
import {
  LIST_ALL_VALUE,
  activeStatusesOf,
  listFilterActive,
  listKeywordHit,
  listStatusOptionsOf,
} from './list-filter.js'

const STROKE = '0.5px solid'

const SPEC_LIST_CSS = `
.dswf-wb [data-dswf-spec] .dswf-block-head-title { align-items: center; /* dsw-raw 原型 .blk-h .n 为 flex 直接子项垂直居中（原型 L160/L166），基线对齐使计数文字整体下坠 ~2px */ }
.dswf-wb [data-dswf-spec] .dswf-select-btn,
.dswf-wb [data-dswf-spec] .dswf-search-input input { line-height: var(--dsw-font-s-14-line-height); /* dsw-raw 原型筛选工具行高继承 body 22px（原型 L161/L289 font:inherit），令牌缺省 20/18px 使钮内文字与占位文字上移 */ }
.dswf-wb [data-dswf-spec] .dswf-select-btn { gap: 0; /* dsw-raw 原型 .dd-lab 为单段文本（原型 L316），6px 间距把值文本顶开 */ }
.dswf-wb [data-dswf-spec] .dswf-select-value { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-right: auto; /* dsw-raw 原型值文本左聚、chevron 右贴（原型 L315-316 space-between 两子项），值中插弹会把它推向中部 */ }
.dswf-wb .dswf-sp-item { flex: none; border-bottom: ${STROKE} var(--dsw-alias-border-l1); }
.dswf-wb .dswf-sp-item:last-child { border-bottom: none; }
.dswf-wb .dswf-sp-h { display: flex; align-items: center; gap: 8px; padding: 9px 14px 4px; cursor: pointer; }
@media (hover: hover) { .dswf-wb .dswf-sp-h:hover { background: var(--dsw-alias-interactive-bg-hover); } }
.dswf-wb .dswf-sp-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xs-13); font-weight: 500; color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-sp-chip { flex: none; }
.dswf-wb .dswf-sp-acnt { flex: none; font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-tertiary); }
.dswf-wb .dswf-sp-xbtn { flex: none; height: 22px; padding: 0 10px; border-radius: 999px; border: ${STROKE} var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); font: var(--dsw-font-xxxs-11); line-height: var(--dsw-font-s-14-line-height); /* dsw-raw 原型 .xbtn 行高继承 body 22px（原型 L192 font 未设），令牌缺省 14px 使钮内文字上移 ~1px */ color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dswf-wb .dswf-sp-xbtn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-sp-trail { padding: 0 14px 9px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xxs-12); line-height: 18px; color: var(--dsw-alias-label-secondary); }
`

export function ensureSpecListStyles(): void {
  if (typeof document === 'undefined') return
  if (document.querySelector('style[data-dswf-forge-spec-list]') !== null)
    return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-spec-list', '')
  style.textContent = SPEC_LIST_CSS
  document.head.append(style)
}

export interface SpecListItem {
  readonly slug: string
  readonly title: string
  readonly status: SpecStatusValue
  readonly acCount: number
  readonly roadmapTitle: string | null
  readonly milestoneLabel: string | null
}

export interface SpecListProps {
  readonly loading?: boolean
  readonly specs: readonly SpecListItem[]
  readonly onOpenSpec?: (slug: string) => void
  readonly onOpenTasks?: (slug: string) => void
  readonly onClearFilters?: () => void
}

const ACTIVE_ORDER: Readonly<Record<SpecStatusValue, number>> = {
  in_progress: 0,
  awaiting_acceptance: 1,
  approved: 2,
  awaiting_approval: 3,
  draft: 4,
  completed: 5,
  discarded: 6,
}

export function sortedSpecsOf(
  items: readonly SpecListItem[],
): readonly SpecListItem[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) =>
        ACTIVE_ORDER[a.item.status] - ACTIVE_ORDER[b.item.status] ||
        a.index - b.index,
    )
    .map((entry) => entry.item)
}

function specToneOf(status: SpecStatusValue): WorkbenchStatusTone {
  return (
    statusesOf('spec').find((entry) => entry.value === status)?.tone ??
    'neutral'
  )
}

export function specTrailOf(item: SpecListItem): string {
  if (item.roadmapTitle === null) return '未挂里程碑'
  if (item.milestoneLabel === null) return item.roadmapTitle
  return `${item.roadmapTitle} › ${item.milestoneLabel}`
}

function SpecRow(props: {
  readonly spec: SpecListItem
  readonly onOpenSpec?: SpecListProps['onOpenSpec']
  readonly onOpenTasks?: SpecListProps['onOpenTasks']
}): ReactNode {
  const openTasks = (event: MouseEvent): void => {
    event.stopPropagation()
    props.onOpenTasks?.(props.spec.slug)
  }
  return (
    <div className="dswf-sp-item" data-dswf-spec-item={props.spec.slug}>
      <div
        className="dswf-sp-h"
        data-dswf-spec-row={props.spec.slug}
        onClick={() => props.onOpenSpec?.(props.spec.slug)}
      >
        <span className="dswf-sp-name">{props.spec.title}</span>
        <StatusChip
          className="dswf-sp-chip"
          status={specToneOf(props.spec.status)}
          label={statusLabelOf('spec', props.spec.status)}
        />
        <span className="dswf-sp-acnt">{`AC ${props.spec.acCount} 条`}</span>
        <button
          type="button"
          className="dswf-sp-xbtn"
          data-dswf-spec-tasks={props.spec.slug}
          onClick={openTasks}
        >
          任务
        </button>
      </div>
      <div className="dswf-sp-trail" data-dswf-spec-trail={props.spec.slug}>
        {specTrailOf(props.spec)}
      </div>
    </div>
  )
}

export function SpecListBlock(props: SpecListProps): ReactNode {
  ensureSpecListStyles()
  const specs = sortedSpecsOf(props.specs)
  const [statusValues, setStatusValues] = useState<readonly string[]>([])
  const [keyword, setKeyword] = useState('')
  const activeStatuses = activeStatusesOf(statusValues)
  const filteredSpecs = specs.filter(
    (spec) =>
      (activeStatuses.length === 0 || activeStatuses.includes(spec.status)) &&
      listKeywordHit(keyword, [spec.slug, spec.title]),
  )
  const filterActive = listFilterActive(statusValues, keyword)
  const clearFilters = (): void => {
    setStatusValues([])
    setKeyword('')
    props.onClearFilters?.()
  }
  return (
    <section
      className="dswf-wb-block"
      data-dswf-spec=""
      data-dswf-block-kind={BLOCK_KIND.spec}
    >
      {props.loading === true ? <BlockLoadingOverlay /> : null}
      <BlockCardHeader
        title="Spec 列表"
        count={specs.length}
        filtered={
          filterActive
            ? { hit: filteredSpecs.length, total: specs.length }
            : undefined
        }
        anchor="spec"
        trailing={
          <>
            <MultiSelectDropdown
              options={listStatusOptionsOf('spec')}
              selected={statusValues}
              onSelectionChange={setStatusValues}
              allValue={LIST_ALL_VALUE}
              leading="状态："
              anchor="spec-status"
            />
            <SearchInput
              value={keyword}
              onValueChange={setKeyword}
              active={filterActive}
              onReset={clearFilters}
              placeholder="关键词：slug / 标题"
              anchor="spec"
            />
          </>
        }
      />
      <div className="dswf-wb-block-body" data-dswf-spec-body="">
        <ScrollableList
          items={filteredSpecs.map((spec) => (
            <SpecRow
              key={spec.slug}
              spec={spec}
              onOpenSpec={props.onOpenSpec}
              onOpenTasks={props.onOpenTasks}
            />
          ))}
          emptyTitle={emptyListTitleOf('Spec')}
          onClearFilters={clearFilters}
          anchor="spec"
        />
      </div>
    </section>
  )
}
