import type { ReactNode } from 'react'
import type { BugStatus, BugWorkbenchStats } from '@dsh-forge/lib-api/dto/bugs'

const STROKE = '0.5px solid'

const BUG_STATS_CSS = `
.dswf-wb .dswf-bst-panels { display: flex; flex-direction: column; min-height: 0; gap: 12px; /* 原型 .bug-stats 12px 面板间距（L275）——统计栏容器经 bugsplit 承载，间距落在本面板组 */ }
.dswf-wb .dswf-bst-panel { flex: none; min-height: 0; border-bottom: ${STROKE} var(--dsw-alias-border-l1); padding-bottom: 10px; }
.dswf-wb .dswf-bst-panel:last-child { border-bottom: none; padding-bottom: 0; }
.dswf-wb .dswf-bst-t { display: flex; align-items: baseline; gap: 6px; font: var(--dsw-font-xxs-12); line-height: 22px; /* dsw-raw 原型正文行高（原型 bp-t 继承 body 14px/22px，L278/L45） */ color: var(--dsw-alias-label-caption); margin-bottom: 4px; }
.dswf-wb .dswf-bst-empty { font: var(--dsw-font-xxs-12); line-height: 22px; /* dsw-raw 原型正文行高（原型 bp-empty 继承 body，L282） */ color: var(--dsw-alias-label-tertiary); padding: 4px 0; }
.dswf-wb .dswf-bst-chrow { display: flex; align-items: center; gap: 8px; width: calc(100% + 12px); margin: 0 -6px; padding: 0 6px; height: 30px; border: none; border-radius: 6px; background: transparent; font: var(--dsw-font-xxs-12); line-height: 22px; /* dsw-raw 原型正文行高（原型 chrow 继承 body，L291） */ color: var(--dsw-alias-label-primary); text-align: left; cursor: pointer; }
@media (hover: hover) { .dswf-wb .dswf-bst-chrow:hover { background: var(--dsw-alias-interactive-bg-hover); } }
.dswf-wb .dswf-bst-chrow .dswf-bg-rbadge { flex: none; }
.dswf-wb .dswf-bst-chrow-sum { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dswf-wb .dswf-bst-chrow-cnt { flex: none; font: var(--dsw-font-xxxs-11); line-height: 22px; /* dsw-raw 原型正文行高（原型 chrow .cnt 继承 body，L294） */ color: var(--dsw-alias-state-error-primary); }
.dswf-wb .dswf-bst-big { font-size: 24px; /* dsw-raw 原型大数刻度（原型 L280，官方无 24px 字级令牌） */ font-weight: 600; line-height: 28px; color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-bst-big small { font: var(--dsw-font-xxs-12); line-height: inherit; /* 原型 bp-big small 继承 24px 大数的 28px 行高（L281），行盒由此撑到 33px */ font-weight: 400; color: var(--dsw-alias-label-tertiary); margin-left: 6px; }
.dswf-wb .dswf-bst-stack { display: flex; height: 6px; border-radius: 999px; overflow: hidden; background: var(--dsw-alias-bg-module-platform); /* 官方平台模块底（浅 #f5f6f7，原型 surface3） */ margin-top: 6px; }
.dswf-wb .dswf-bst-seg { flex: none; height: 100%; border: none; padding: 0; cursor: pointer; }
.dswf-wb .dswf-bst-seg.is-on { box-shadow: inset 0 0 0 1px var(--dsw-alias-bg-base); }
.dswf-wb .dswf-bst-labs { display: flex; gap: 12px; margin-top: 4px; }
.dswf-wb .dswf-bst-lab { display: inline-flex; align-items: center; gap: 4px; border: none; background: transparent; padding: 0; font: var(--dsw-font-xxxs-11); line-height: 22px; /* dsw-raw 原型正文行高（原型 blab 继承 body，L288） */ color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dswf-wb .dswf-bst-lab.is-on, .dswf-wb .dswf-bst-lab:hover { color: var(--dsw-alias-label-primary); font-weight: 500; }
.dswf-wb .dswf-bst-lab.is-static { cursor: default; }
.dswf-wb .dswf-bst-lab i { width: 8px; height: 8px; border-radius: 999px; flex: none; }
.dswf-wb .dswf-bst-etrow { display: flex; align-items: center; gap: 8px; width: calc(100% + 12px); margin: 0 -6px; padding: 0 6px; height: 22px; border: none; border-radius: 6px; background: transparent; font: var(--dsw-font-xxxs-11); line-height: 22px; /* dsw-raw 原型正文行高（原型 etrow 继承 body，L295） */ color: var(--dsw-alias-label-secondary); text-align: left; cursor: pointer; }
@media (hover: hover) { .dswf-wb .dswf-bst-etrow:hover { background: var(--dsw-alias-interactive-bg-hover); } }
.dswf-wb .dswf-bst-etrow.is-on .dswf-bst-etbar { box-shadow: 0 0 0 1.5px var(--dsw-alias-state-business-primary); }
.dswf-wb .dswf-bst-etrow.is-on .dswf-bst-etn { color: var(--dsw-alias-label-primary); font-weight: 500; }
.dswf-wb .dswf-bst-etn { flex: none; width: 88px; /* dsw-raw 原型类型名定宽（原型 L297） */ line-height: inherit; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-secondary); }
.dswf-wb .dswf-bst-etbar { flex: 1 1 auto; min-width: 0; height: 8px; border-radius: 999px; overflow: hidden; background: var(--dsw-alias-bg-module-platform); /* 官方平台模块底（浅 #f5f6f7，原型 surface3） */ }
.dswf-wb .dswf-bst-etbar i { display: block; height: 100%; background: var(--dsw-alias-state-business-primary); }
.dswf-wb .dswf-bst-etc { flex: none; width: 20px; line-height: inherit; text-align: right; color: var(--dsw-alias-label-tertiary); }
`

export function ensureBugStatsStyles(): void {
  if (typeof document === 'undefined') return
  if (document.querySelector('style[data-dswf-forge-bug-stats]') !== null)
    return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-bug-stats', '')
  style.textContent = BUG_STATS_CSS
  document.head.append(style)
}

interface StatusSegment {
  readonly status: BugStatus
  readonly label: string
  readonly color: string
}

const STATUS_SEGMENTS: readonly StatusSegment[] = [
  {
    status: 'open',
    label: '待修复',
    color: 'var(--dsw-alias-state-error-primary)',
  },
  {
    status: 'unresolved',
    label: '无法复现',
    color: 'var(--dsw-alias-state-warn-primary)',
  },
]

export const BUG_STAT_PANEL_TITLES = [
  '未根治的复发链',
  '待处理',
  '未关闭问题集中的类型',
] as const

export interface BugStatsProps {
  readonly stats: BugWorkbenchStats | null
  readonly selectedStatuses: readonly BugStatus[]
  readonly selectedErrorType: string | null
  readonly onToggleStatus: (status: BugStatus) => void
  readonly onToggleErrorType: (errorType: string) => void
  readonly onOpenChain: (rootBugId: string) => void
}

function Panel(props: {
  readonly title: string
  readonly children: ReactNode
}): ReactNode {
  return (
    <div className="dswf-bst-panel" data-dswf-bug-stat-panel={props.title}>
      <div className="dswf-bst-t">{props.title}</div>
      {props.children}
    </div>
  )
}

function Empty(props: { readonly text: string }): ReactNode {
  return <div className="dswf-bst-empty">{props.text}</div>
}

function RecurrenceChainPanel(props: {
  readonly chains: BugWorkbenchStats['recurrenceChains']
  readonly onOpenChain: BugStatsProps['onOpenChain']
}): ReactNode {
  return (
    <Panel title={BUG_STAT_PANEL_TITLES[0]}>
      {props.chains.length === 0 ? (
        <Empty text="无未根治的复发链" />
      ) : (
        props.chains.map((chain) => (
          <button
            key={chain.rootBugId}
            type="button"
            className="dswf-bst-chrow"
            data-dswf-bug-stat-chain={chain.rootBugId}
            title="点击在列表中展开该链"
            onClick={() => props.onOpenChain(chain.rootBugId)}
          >
            <span className="dswf-bg-rbadge is-err">
              {`复发 ${chain.recurrenceCount} 次`}
            </span>
            <span className="dswf-bst-chrow-sum">{chain.summary}</span>
            <span className="dswf-bst-chrow-cnt">
              {`未关闭 ${chain.unclosedCount}`}
            </span>
          </button>
        ))
      )}
    </Panel>
  )
}

function PendingPanel(props: {
  readonly pending: BugWorkbenchStats['pending'] | undefined
  readonly selectedStatuses: readonly BugStatus[]
  readonly onToggleStatus: BugStatsProps['onToggleStatus']
}): ReactNode {
  const pending = props.pending
  if (pending === undefined || pending.unclosed === 0) {
    return (
      <Panel title={BUG_STAT_PANEL_TITLES[1]}>
        <Empty text="当前筛选下无未关闭缺陷" />
      </Panel>
    )
  }
  const pendingTotal = pending.open + pending.unresolved
  const barTotal = pendingTotal > 0 ? pendingTotal : 1
  return (
    <Panel title={BUG_STAT_PANEL_TITLES[1]}>
      <div className="dswf-bst-big" data-dswf-bug-stat-unclosed="">
        {pending.unclosed}
        <small>条未关闭</small>
      </div>
      <div className="dswf-bst-stack">
        {STATUS_SEGMENTS.map((segment) => {
          const count =
            segment.status === 'open' ? pending.open : pending.unresolved
          const on = props.selectedStatuses.includes(segment.status)
          return (
            <button
              key={segment.status}
              type="button"
              className={on ? 'dswf-bst-seg is-on' : 'dswf-bst-seg'}
              data-dswf-bug-stat-status={segment.status}
              title="点击筛选"
              style={{
                width: `${(count / barTotal) * 100}%`,
                background: segment.color,
              }}
              onClick={() => props.onToggleStatus(segment.status)}
            />
          )
        })}
      </div>
      <div className="dswf-bst-labs">
        {STATUS_SEGMENTS.map((segment) => {
          const count =
            segment.status === 'open' ? pending.open : pending.unresolved
          const on = props.selectedStatuses.includes(segment.status)
          return (
            <button
              key={segment.status}
              type="button"
              className={on ? 'dswf-bst-lab is-on' : 'dswf-bst-lab'}
              data-dswf-bug-stat-status={segment.status}
              onClick={() => props.onToggleStatus(segment.status)}
            >
              <i style={{ background: segment.color }} />
              {`${segment.label} ${count}`}
            </button>
          )
        })}
        <span className="dswf-bst-lab is-static" data-dswf-bug-stat-rec="">
          {`其中复发 ${pending.recurrenceUnclosed}`}
        </span>
      </div>
    </Panel>
  )
}

const TOP_ERROR_TYPES = 4

function ErrorTypePanel(props: {
  readonly errorTypes: BugWorkbenchStats['errorTypes']
  readonly selectedErrorType: string | null
  readonly onToggleErrorType: BugStatsProps['onToggleErrorType']
}): ReactNode {
  const errorTypes = props.errorTypes
  if (errorTypes.length === 0) {
    return (
      <Panel title={BUG_STAT_PANEL_TITLES[2]}>
        <Empty text="无数据" />
      </Panel>
    )
  }
  const maxCount = errorTypes[0]?.count ?? 1
  return (
    <Panel title={BUG_STAT_PANEL_TITLES[2]}>
      {errorTypes.slice(0, TOP_ERROR_TYPES).map((entry) => (
        <button
          key={entry.errorType}
          type="button"
          className={
            props.selectedErrorType === entry.errorType
              ? 'dswf-bst-etrow is-on'
              : 'dswf-bst-etrow'
          }
          data-dswf-bug-stat-type={entry.errorType}
          title="点击筛选"
          onClick={() => props.onToggleErrorType(entry.errorType)}
        >
          <span className="dswf-bst-etn">{entry.errorType}</span>
          <span className="dswf-bst-etbar">
            <i
              style={{
                width: `${Math.round((entry.count / maxCount) * 100)}%`,
              }}
            />
          </span>
          <span className="dswf-bst-etc">{entry.count}</span>
        </button>
      ))}
    </Panel>
  )
}

export function BugStats(props: BugStatsProps): ReactNode {
  ensureBugStatsStyles()
  return (
    <div className="dswf-bst-panels" data-dswf-bug-stats-panels="">
      <RecurrenceChainPanel
        chains={props.stats?.recurrenceChains ?? []}
        onOpenChain={props.onOpenChain}
      />
      <PendingPanel
        pending={props.stats?.pending}
        selectedStatuses={props.selectedStatuses}
        onToggleStatus={props.onToggleStatus}
      />
      <ErrorTypePanel
        errorTypes={props.stats?.errorTypes ?? []}
        selectedErrorType={props.selectedErrorType}
        onToggleErrorType={props.onToggleErrorType}
      />
    </div>
  )
}
