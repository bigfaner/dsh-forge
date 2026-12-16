import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type {
  BugStatus,
  BugWorkbenchPage,
  BugWorkbenchQuery,
} from '@dsh-forge/lib-api/dto/bugs'
import { BlockCardHeader } from '../../atomic/block-header.js'
import {
  MultiSelectDropdown,
  SelectDropdown,
} from '../../atomic/select-dropdown.js'
import { SearchInput } from '../../atomic/search-input.js'
import { EmptyState } from '@dsh-forge/lib-ui'
import { StatusDot } from '../../atomic/status-dot.js'
import { moreLabelOf } from '../../atomic/scrollable-list.js'
import { statusesOf, type BugStatusValue } from '../../atomic/status-enum.js'
import {
  bugFilterActive,
  bugToneOf,
  errorTypeChipText,
  hasMoreChains,
  locatorWordOf,
  recurrenceBadgeText,
  recurrenceBadgeTone,
} from './bugs-model.js'

const STROKE = '0.5px solid'

const BUGS_BLOCK_CSS = `
.dswf-wb .dswf-bg-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; }
.dswf-wb .dswf-bg-row { flex: none; display: flex; align-items: center; gap: 8px; height: 34px; padding: 0 14px; border-bottom: ${STROKE} var(--dsw-alias-border-l1); cursor: pointer; }
.dswf-wb .dswf-bg-row:last-child { border-bottom: none; }
@media (hover: hover) { .dswf-wb .dswf-bg-row:hover { background: var(--dsw-alias-interactive-bg-hover); } }
.dswf-wb .dswf-bg-chev { flex: none; width: 10px; font-size: 10px; line-height: 1; color: var(--dsw-alias-label-caption); }
.dswf-wb .dswf-bg-chev.is-open { transform: rotate(90deg); }
.dswf-wb .dswf-bg-dot { flex: none; }
.dswf-wb .dswf-bg-rbadge { flex: none; height: 18px; padding: 0 6px; border-radius: 999px; font: var(--dsw-font-xxxs-11); line-height: 18px; }
.dswf-wb .dswf-bg-rbadge.is-err { color: var(--dsw-alias-state-error-primary); border: ${STROKE} var(--dsw-alias-state-error-primary); background: var(--dsw-alias-state-error-bg); }
.dswf-wb .dswf-bg-rbadge.is-mut { color: var(--dsw-alias-label-secondary); border: ${STROKE} var(--dsw-alias-border-l2); }
.dswf-wb .dswf-bg-sum { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xs-13); color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-bg-etchip { flex: none; max-width: 150px; height: 18px; padding: 0 8px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); font: var(--dsw-font-xxxs-11); line-height: 18px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; box-sizing: border-box; }
.dswf-wb .dswf-bg-sub { position: relative; height: 30px; padding: 0 14px 0 42px; }
.dswf-wb .dswf-bg-sub::before { content: ''; position: absolute; left: 22px; top: 0; bottom: 0; width: 1px; background: var(--dsw-alias-border-l1); }
.dswf-wb .dswf-bg-loc { flex: none; width: 38px; font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-caption); }
.dswf-wb .dswf-bg-more { width: 100%; border: none; background: transparent; padding: 8px 0; font: var(--dsw-font-xs-13); color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dswf-wb .dswf-bg-more:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-bg-empty { padding: 18px 14px; }
.dswf-wb .dswf-bg-stat-ph { flex: none; padding: 8px; border: ${STROKE} var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); font: var(--dsw-font-xs-13); color: var(--dsw-alias-label-secondary); }
`

export function ensureBugsBlockStyles(): void {
  if (typeof document === 'undefined') return
  if (document.querySelector('style[data-dswf-forge-bugs-block]') !== null)
    return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-bugs-block', '')
  style.textContent = BUGS_BLOCK_CSS
  document.head.append(style)
}

const DEFAULT_PAGE_LIMIT = 10
const PAGE_LIMIT_STEP = 10

const BUG_ALL_VALUE = '__all__'

export interface BugsBlockProps {
  readonly projectId: string
  readonly readPage: (query: BugWorkbenchQuery) => Promise<BugWorkbenchPage>
  readonly onOpenBug?: (bugId: string) => void
  readonly onClearFilters?: () => void
}

function statusOptionsOf(): readonly { value: string; label: string }[] {
  return [
    { value: BUG_ALL_VALUE, label: '全部' },
    ...statusesOf('bug').map((entry) => ({
      value: entry.value,
      label: entry.label,
    })),
  ]
}

function selectedStatusesOf(values: readonly string[]): BugStatus[] {
  return values.filter((v) => v !== BUG_ALL_VALUE) as BugStatus[]
}

function StatusDotCell(props: { readonly status: string }): ReactNode {
  return (
    <span className="dswf-bg-dot">
      <StatusDot status={bugToneOf(props.status)} />
    </span>
  )
}

function ErrorTypeChip(props: {
  readonly errorType: string | null | undefined
}): ReactNode {
  const text = errorTypeChipText(props.errorType)
  if (text === null) return null
  return (
    <span className="dswf-bg-etchip" data-dswf-bug-etchip={text}>
      {text}
    </span>
  )
}

function BugSubRow(props: {
  readonly bugId: string
  readonly chainIndex: number
  readonly summary: string
  readonly status: string
  readonly errorType: string | null | undefined
  readonly onOpenBug?: BugsBlockProps['onOpenBug']
}): ReactNode {
  const open = (): void => props.onOpenBug?.(props.bugId)
  return (
    <div
      className="dswf-bg-row dswf-bg-sub"
      data-dswf-bug-sub={props.bugId}
      onClick={open}
    >
      <StatusDotCell status={props.status} />
      <span className="dswf-bg-loc">{locatorWordOf(props.chainIndex)}</span>
      <span className="dswf-bg-sum">{props.summary}</span>
      <ErrorTypeChip errorType={props.errorType} />
    </div>
  )
}

export function BugChainItem(props: {
  readonly rootBugId: string
  readonly summary: string
  readonly status: string
  readonly errorType: string | null | undefined
  readonly recurrenceCount: number
  readonly unclosedCount: number
  readonly chain: readonly {
    readonly bugId: string
    readonly summary: string
    readonly bugStatus: string
    readonly errorType?: string
  }[]
  readonly expanded: boolean
  readonly onToggle: (rootBugId: string) => void
  readonly onOpenBug?: BugsBlockProps['onOpenBug']
}): ReactNode {
  const expandable = props.chain.length > 1
  const onRootClick = (): void => {
    if (expandable) props.onToggle(props.rootBugId)
    else props.onOpenBug?.(props.rootBugId)
  }
  return (
    <div data-dswf-bug-chain={props.rootBugId}>
      <div
        className="dswf-bg-row"
        data-dswf-bug-row={props.rootBugId}
        data-dswf-bug-open={props.expanded ? '' : undefined}
        onClick={onRootClick}
      >
        <span
          className={props.expanded ? 'dswf-bg-chev is-open' : 'dswf-bg-chev'}
          data-dswf-bug-chev={props.rootBugId}
          style={expandable ? undefined : { visibility: 'hidden' }}
        >
          ▸
        </span>
        <StatusDotCell status={props.status} />
        {props.recurrenceCount > 0 ? (
          <span
            className={`dswf-bg-rbadge is-${recurrenceBadgeTone(props.unclosedCount)}`}
            data-dswf-bug-badge={props.rootBugId}
          >
            {recurrenceBadgeText(props.recurrenceCount)}
          </span>
        ) : null}
        <span className="dswf-bg-sum">{props.summary}</span>
        <ErrorTypeChip errorType={props.errorType} />
      </div>
      {props.expanded && expandable
        ? props.chain.map((bug, index) => (
            <BugSubRow
              key={bug.bugId}
              bugId={bug.bugId}
              chainIndex={index}
              summary={bug.summary}
              status={bug.bugStatus}
              errorType={bug.errorType}
              onOpenBug={props.onOpenBug}
            />
          ))
        : null}
    </div>
  )
}

const STATS_PANEL_TITLES = [
  '未根治的复发链',
  '待处理',
  '未关闭问题集中的类型',
] as const

function StatsPanelPlaceholder(): ReactNode {
  return (
    <div className="dswf-wb-bugsplit-stats" data-dswf-bug-stats="">
      {STATS_PANEL_TITLES.map((title) => (
        <div
          key={title}
          className="dswf-bg-stat-ph"
          data-dswf-bug-stat-ph={title}
        >
          {title}（占位）
        </div>
      ))}
    </div>
  )
}

function BugsList(props: {
  readonly rows: BugWorkbenchPage['rows']
  readonly total: number
  readonly expanded: ReadonlySet<string>
  readonly onToggle: (rootBugId: string) => void
  readonly onMore: () => void
  readonly onOpenBug?: BugsBlockProps['onOpenBug']
  readonly onClearFilters?: () => void
}): ReactNode {
  if (props.rows.length === 0) {
    return (
      <div className="dswf-bg-empty">
        <EmptyState
          title="无匹配缺陷——调整筛选或关键词"
          action={
            <button
              type="button"
              className="dswf-scroll-list-clear"
              data-dswf-clear-filters=""
              onClick={() => props.onClearFilters?.()}
            >
              清除过滤
            </button>
          }
        />
      </div>
    )
  }
  return (
    <>
      {props.rows.map((row) => (
        <BugChainItem
          key={row.root.bugId}
          rootBugId={row.root.bugId}
          summary={row.root.summary}
          status={row.root.bugStatus}
          errorType={row.root.errorType}
          recurrenceCount={row.recurrenceCount}
          unclosedCount={row.unclosedCount}
          chain={row.chain}
          expanded={props.expanded.has(row.root.bugId)}
          onToggle={props.onToggle}
          onOpenBug={props.onOpenBug}
        />
      ))}
      {hasMoreChains(props.rows.length, props.total) ? (
        <button
          type="button"
          className="dswf-bg-more"
          data-dswf-bug-more=""
          onClick={props.onMore}
        >
          {moreLabelOf(props.total, props.rows.length)}
        </button>
      ) : null}
    </>
  )
}

function useBugWorkbenchPage(
  projectId: string,
  readPage: BugsBlockProps['readPage'],
  statusValues: readonly string[],
  keyword: string,
  source: string,
  limit: number,
): BugWorkbenchPage | null {
  const [page, setPage] = useState<BugWorkbenchPage | null>(null)
  const seqRef = useRef(0)
  useEffect(() => {
    const seq = seqRef.current + 1
    seqRef.current = seq
    const query: BugWorkbenchQuery = {
      projectId,
      ...(keyword.trim() === '' ? {} : { search: keyword.trim() }),
      ...(statusValues.length > 0
        ? { status: selectedStatusesOf(statusValues) }
        : {}),
      ...(source === '' ? {} : { source }),
      limit,
    }
    let cancelled = false
    void readPage(query).then((next) => {
      if (cancelled || seqRef.current !== seq) return
      setPage(next)
    })
    return () => {
      cancelled = true
    }
  }, [projectId, readPage, keyword, statusValues, source, limit])
  return page
}

export function BugsBlock(props: BugsBlockProps): ReactNode {
  ensureBugsBlockStyles()
  const [statusValues, setStatusValues] = useState<readonly string[]>([])
  const [keyword, setKeyword] = useState('')
  const [source, setSource] = useState('')
  const [limit, setLimit] = useState(DEFAULT_PAGE_LIMIT)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const page = useBugWorkbenchPage(
    props.projectId,
    props.readPage,
    statusValues,
    keyword,
    source,
    limit,
  )

  const filterActive = bugFilterActive({
    statuses: statusValues as BugStatusValue[],
    keyword,
    source,
  })
  const rows = page?.rows ?? []
  const total = page?.total ?? 0
  const unfilteredTotal = page?.unfilteredTotal ?? 0
  const sourceOptions = [
    { value: '', label: '全部' },
    ...(page?.sourceOptions ?? []).map((option) => ({
      value: option.source,
      label: option.source,
      count: option.count,
    })),
  ]

  const toggleChain = (rootBugId: string): void => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(rootBugId)) next.delete(rootBugId)
      else next.add(rootBugId)
      return next
    })
  }

  const clearFilters = (): void => {
    setStatusValues([])
    setKeyword('')
    setSource('')
    setLimit(DEFAULT_PAGE_LIMIT)
    props.onClearFilters?.()
  }

  return (
    <section
      className="dswf-wb-block"
      data-dswf-bug=""
      data-dswf-block-kind="bugs"
    >
      <BlockCardHeader
        title="缺陷"
        count={unfilteredTotal}
        filtered={
          filterActive ? { hit: total, total: unfilteredTotal } : undefined
        }
        anchor="bugs"
        trailing={
          <>
            <MultiSelectDropdown
              options={statusOptionsOf()}
              selected={statusValues}
              onSelectionChange={setStatusValues}
              allValue={BUG_ALL_VALUE}
              leading="状态："
              anchor="bugs-status"
            />
            <SelectDropdown
              options={sourceOptions}
              selected={source}
              onSelect={setSource}
              leading="来源："
              placeholder="全部"
              wide
              anchor="bugs-source"
            />
            <SearchInput
              value={keyword}
              onValueChange={setKeyword}
              active={filterActive}
              onReset={clearFilters}
              placeholder="关键词：摘要 / 错误类型"
              anchor="bugs"
            />
          </>
        }
      />
      <div className="dswf-wb-block-body" data-dswf-bug-body="">
        <div className="dswf-wb-bugsplit" data-dswf-bug-split="">
          <div className="dswf-bg-list" data-dswf-bug-list="">
            <BugsList
              rows={rows}
              total={total}
              expanded={expanded}
              onToggle={toggleChain}
              onMore={() => setLimit(limit + PAGE_LIMIT_STEP)}
              onOpenBug={props.onOpenBug}
              onClearFilters={clearFilters}
            />
          </div>
          <StatsPanelPlaceholder />
        </div>
      </div>
    </section>
  )
}
