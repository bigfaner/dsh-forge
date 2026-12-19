import { useEffect, useRef, useState } from 'react'
import { BLOCK_KIND } from '../../atomic/block-kind.js'
import { BlockLoadingOverlay } from '../../atomic/block-loading.js'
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
import { BugStats } from './bug-stats.js'

const STROKE = '0.5px solid'

const BUGS_BLOCK_CSS = `
.dswf-wb .dswf-bg-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; border-right: ${STROKE} var(--dsw-alias-border-l2); /* 与统计栏的分隔线（原型 .bug-list-pane border-right，L252） */ }
.dswf-wb .dswf-bg-row { flex: none; display: flex; align-items: center; gap: 8px; height: 34px; padding: 0 14px; border-bottom: ${STROKE} var(--dsw-alias-border-l1); cursor: pointer; }
.dswf-wb .dswf-bg-row:last-child { border-bottom: none; }
@media (hover: hover) { .dswf-wb .dswf-bg-row:hover { background: var(--dsw-alias-interactive-bg-hover); } }
.dswf-wb .dswf-bg-chev { flex: none; width: 10px; font-size: 10px; line-height: 22px; /* dsw-raw 原型正文行高（原型 chev 继承 body，L258/L45） */ color: var(--dsw-alias-label-caption); }
.dswf-wb .dswf-bg-chev.is-open { transform: rotate(90deg); }
.dswf-wb .dswf-bg-dot { flex: none; }
.dswf-wb .dswf-bg-rbadge { flex: none; height: 18px; box-sizing: border-box; padding: 0 6px; border-radius: 999px; font: var(--dsw-font-xxxs-11); line-height: 16px; /* dsw-raw 原型徽标行高（原型 .rbadge 18px 高 16px 行高，L263） */ }
.dswf-wb .dswf-bg-rbadge.is-err { color: var(--dsw-alias-state-error-primary); border: ${STROKE} var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, var(--dsw-alias-bg-base)); /* 官方无错误底色别名——错误主色 10% 混入底色（原型 #fdeaea，DESIGN 10% tint 语言） */ }
.dswf-wb .dswf-bg-rbadge.is-mut { color: var(--dsw-alias-label-secondary); border: ${STROKE} var(--dsw-alias-border-l2); }
.dswf-wb .dswf-bg-sum { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xs-13); line-height: 22px; /* dsw-raw 原型正文行高（原型 .sm 继承 body，L262/L45） */ color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-bg-etchip { flex: none; max-width: 150px; height: 18px; padding: 0 8px; border-radius: 999px; background: var(--dsw-alias-bg-module-platform); /* 官方平台模块底（浅 #f5f6f7 / 深 #353638，DESIGN Surface module-platform） */ font: var(--dsw-font-xxxs-11); line-height: 16px; /* dsw-raw 原型 chip 行高（原型 .etchip 18px 高 16px 行高，L266） */ color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; box-sizing: border-box; }
.dswf-wb .dswf-bg-sub { position: relative; height: 30px; padding: 0 14px 0 42px; }
.dswf-wb .dswf-bg-sub::before { content: ''; position: absolute; left: 22px; top: 0; bottom: 0; width: 1px; background: var(--dsw-alias-border-l1); }
.dswf-wb .dswf-bg-loc { flex: none; width: 38px; font: var(--dsw-font-xxxs-11); line-height: 22px; /* dsw-raw 原型正文行高（原型 .kind 继承 body，L272） */ color: var(--dsw-alias-label-caption); }
.dswf-wb .dswf-bg-more { width: 100%; border: none; background: transparent; padding: 6px 0; /* dsw-raw 原型展开更多 6px 上下内距（原型 .lst-more，L176） */ font: inherit; /* 原型 lst-more 继承正文 14px/22px */ color: var(--dsw-alias-label-primary); /* 原型继承正文色 lb1 */ cursor: pointer; }
.dswf-wb .dswf-bg-more:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-bg-empty { padding: 18px 14px; }
[data-dswf-arrange='stacked'] .dswf-wb .dswf-bg-list { border-right: none; /* 堆叠态单列，分隔线由统计栏 border-bottom 承担（原型 stacked 列表 border-top，L253-254） */ }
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

const BUG_KEYWORD_DEBOUNCE_MS = 300

const BUG_ALL_VALUE = '__all__'

export interface BugsBlockProps {
  readonly loading?: boolean
  readonly projectId: string
  readonly active?: boolean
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
  const dotStatus = props.chain.some((bug) => bug.bugStatus === 'open')
    ? 'open'
    : (props.chain[props.chain.length - 1]?.bugStatus ?? props.status)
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
        <StatusDotCell status={dotStatus} />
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

interface BugWorkbenchPageRead {
  readonly page: BugWorkbenchPage | null
  readonly unavailable: boolean
  readonly retryPage: () => void
}

function useBugWorkbenchPage(
  projectId: string,
  readPage: BugsBlockProps['readPage'],
  statusValues: readonly string[],
  keyword: string,
  source: string,
  errorType: string,
  limit: number,
  active: boolean,
): BugWorkbenchPageRead {
  const [page, setPage] = useState<BugWorkbenchPage | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [retrySeq, setRetrySeq] = useState(0)
  const seqRef = useRef(0)
  const readPageRef = useRef(readPage)
  readPageRef.current = readPage
  const [debouncedKeyword, setDebouncedKeyword] = useState(keyword)
  useEffect(() => {
    const timer = setTimeout(
      () => setDebouncedKeyword(keyword),
      BUG_KEYWORD_DEBOUNCE_MS,
    )
    return () => clearTimeout(timer)
  }, [keyword])
  useEffect(() => {
    if (!active) return
    const seq = seqRef.current + 1
    seqRef.current = seq
    const query: BugWorkbenchQuery = {
      projectId,
      ...(debouncedKeyword.trim() === ''
        ? {}
        : { search: debouncedKeyword.trim() }),
      ...(statusValues.length > 0
        ? { status: selectedStatusesOf(statusValues) }
        : {}),
      ...(source === '' ? {} : { source }),
      ...(errorType === '' ? {} : { errorType }),
      limit,
    }
    let cancelled = false
    void readPageRef
      .current(query)
      .then((next) => {
        if (cancelled || seqRef.current !== seq) return
        setPage(next)
        setUnavailable(false)
      })
      .catch(() => {
        if (cancelled || seqRef.current !== seq) return
        setUnavailable(true)
      })
    return () => {
      cancelled = true
    }
  }, [
    active,
    projectId,
    debouncedKeyword,
    statusValues,
    source,
    errorType,
    limit,
    retrySeq,
  ])
  return {
    page,
    unavailable,
    retryPage: () => setRetrySeq((seq) => seq + 1),
  }
}

function BugFilterTools(props: {
  readonly sourceOptions: readonly {
    value: string
    label: string
    count?: number
  }[]
  readonly statusValues: readonly string[]
  readonly onStatusValuesChange: (values: readonly string[]) => void
  readonly source: string
  readonly onSourceChange: (source: string) => void
  readonly keyword: string
  readonly onKeywordChange: (keyword: string) => void
  readonly filterActive: boolean
  readonly onReset: () => void
}): ReactNode {
  return (
    <>
      <MultiSelectDropdown
        options={statusOptionsOf()}
        selected={props.statusValues}
        onSelectionChange={props.onStatusValuesChange}
        allValue={BUG_ALL_VALUE}
        leading="状态："
        anchor="bugs-status"
      />
      <SelectDropdown
        options={props.sourceOptions}
        selected={props.source}
        onSelect={props.onSourceChange}
        leading="来源："
        placeholder="全部"
        wide
        anchor="bugs-source"
      />
      <SearchInput
        value={props.keyword}
        onValueChange={props.onKeywordChange}
        active={props.filterActive}
        onReset={props.onReset}
        placeholder="关键词：摘要 / 错误类型"
        anchor="bugs"
      />
    </>
  )
}

function BugSplitBody(props: {
  readonly rows: BugWorkbenchPage['rows']
  readonly total: number
  readonly expanded: ReadonlySet<string>
  readonly stats: BugWorkbenchPage['stats'] | null
  readonly selectedStatuses: readonly BugStatus[]
  readonly selectedErrorType: string | null
  readonly onToggleChain: (rootBugId: string) => void
  readonly onMore: () => void
  readonly onToggleStatus: (status: BugStatus) => void
  readonly onToggleErrorType: (errorType: string) => void
  readonly onOpenChain: (rootBugId: string) => void
  readonly onOpenBug?: BugsBlockProps['onOpenBug']
  readonly onClearFilters?: () => void
}): ReactNode {
  return (
    <div className="dswf-wb-bugsplit" data-dswf-bug-split="">
      <div className="dswf-bg-list" data-dswf-bug-list="">
        <BugsList
          rows={props.rows}
          total={props.total}
          expanded={props.expanded}
          onToggle={props.onToggleChain}
          onMore={props.onMore}
          onOpenBug={props.onOpenBug}
          onClearFilters={props.onClearFilters}
        />
      </div>
      <div className="dswf-wb-bugsplit-stats" data-dswf-bug-stats="">
        <BugStats
          stats={props.stats}
          selectedStatuses={props.selectedStatuses}
          selectedErrorType={props.selectedErrorType}
          onToggleStatus={props.onToggleStatus}
          onToggleErrorType={props.onToggleErrorType}
          onOpenChain={props.onOpenChain}
        />
      </div>
    </div>
  )
}

interface BugBlockState {
  readonly page: BugWorkbenchPage | null
  readonly unavailable: boolean
  readonly retryPage: () => void
  readonly statusValues: readonly string[]
  readonly setStatusValues: (values: readonly string[]) => void
  readonly keyword: string
  readonly setKeyword: (keyword: string) => void
  readonly source: string
  readonly setSource: (source: string) => void
  readonly errorType: string
  readonly limit: number
  readonly expanded: ReadonlySet<string>
  readonly toggleChain: (rootBugId: string) => void
  readonly clearFilters: () => void
  readonly toggleStatusFilter: (status: BugStatus) => void
  readonly toggleErrorTypeFilter: (errorType: string) => void
  readonly openChainFromStats: (rootBugId: string) => void
}

function useBugBlockState(
  props: BugsBlockProps,
  limit: number,
  setLimit: (next: number) => void,
): BugBlockState {
  const [statusValues, setStatusValues] = useState<readonly string[]>([])
  const [keyword, setKeyword] = useState('')
  const [source, setSource] = useState('')
  const [errorType, setErrorType] = useState('')
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const pendingScrollRef = useRef<string | null>(null)
  const read = useBugWorkbenchPage(
    props.projectId,
    props.readPage,
    statusValues,
    keyword,
    source,
    errorType,
    limit,
    props.active ?? true,
  )
  const page = read.page

  useEffect(() => {
    const rootBugId = pendingScrollRef.current
    if (rootBugId === null || page === null) return
    pendingScrollRef.current = null
    document
      .querySelector(`[data-dswf-bug-row='${rootBugId}']`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [page])

  const clearFilters = (): void => {
    setStatusValues([])
    setKeyword('')
    setSource('')
    setErrorType('')
    setLimit(DEFAULT_PAGE_LIMIT)
    props.onClearFilters?.()
  }

  return {
    page,
    unavailable: read.unavailable,
    retryPage: read.retryPage,
    statusValues,
    setStatusValues,
    keyword,
    setKeyword,
    source,
    setSource,
    errorType,
    limit,
    expanded,
    toggleChain: (rootBugId): void => {
      setExpanded((prev) => {
        const next = new Set(prev)
        if (next.has(rootBugId)) next.delete(rootBugId)
        else next.add(rootBugId)
        return next
      })
    },
    clearFilters,
    toggleStatusFilter: (status): void => {
      setStatusValues((prev) =>
        prev.includes(status)
          ? prev.filter((value) => value !== status)
          : [...prev, status],
      )
    },
    toggleErrorTypeFilter: (next): void => {
      setErrorType((prev) => (prev === next ? '' : next))
    },
    openChainFromStats: (rootBugId): void => {
      clearFilters()
      pendingScrollRef.current = rootBugId
      setExpanded((prev) => new Set(prev).add(rootBugId))
    },
  }
}

export function BugsBlock(props: BugsBlockProps): ReactNode {
  ensureBugsBlockStyles()
  const [limit, setLimit] = useState(DEFAULT_PAGE_LIMIT)
  const state = useBugBlockState(props, limit, setLimit)
  const { page } = state
  const filterActive = bugFilterActive({
    statuses: state.statusValues as BugStatusValue[],
    keyword: state.keyword,
    source: state.source,
    errorType: state.errorType,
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
  return (
    <section
      className="dswf-wb-block"
      data-dswf-bug=""
      data-dswf-block-kind={BLOCK_KIND.bugs}
    >
      {props.loading === true ? <BlockLoadingOverlay /> : null}
      <BlockCardHeader
        title="缺陷"
        count={unfilteredTotal}
        filtered={
          filterActive ? { hit: total, total: unfilteredTotal } : undefined
        }
        anchor="bugs"
        trailing={
          <BugFilterTools
            sourceOptions={sourceOptions}
            statusValues={state.statusValues}
            onStatusValuesChange={state.setStatusValues}
            source={state.source}
            onSourceChange={state.setSource}
            keyword={state.keyword}
            onKeywordChange={state.setKeyword}
            filterActive={filterActive}
            onReset={state.clearFilters}
          />
        }
      />
      <div className="dswf-wb-block-body" data-dswf-bug-body="">
        {state.unavailable ? (
          <div className="dswf-bg-empty" data-dswf-bug-unavailable="">
            <EmptyState
              title="缺陷读面暂不可用"
              action={
                <button
                  type="button"
                  className="dswf-scroll-list-clear"
                  data-dswf-bug-retry=""
                  onClick={state.retryPage}
                >
                  重试
                </button>
              }
            />
          </div>
        ) : (
          <BugSplitBody
            rows={rows}
            total={total}
            expanded={state.expanded}
            stats={page?.stats ?? null}
            selectedStatuses={selectedStatusesOf(state.statusValues)}
            selectedErrorType={state.errorType === '' ? null : state.errorType}
            onToggleChain={state.toggleChain}
            onMore={() => setLimit(limit + PAGE_LIMIT_STEP)}
            onToggleStatus={state.toggleStatusFilter}
            onToggleErrorType={state.toggleErrorTypeFilter}
            onOpenChain={state.openChainFromStats}
            onOpenBug={props.onOpenBug}
            onClearFilters={state.clearFilters}
          />
        )}
      </div>
    </section>
  )
}
