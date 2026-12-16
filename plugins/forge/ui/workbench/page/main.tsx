import type { ReactElement, ReactNode } from 'react'
import { ScrollableList } from '../atomic/index.js'
import type { WorkbenchBlockKind, WorkbenchBlockSpec } from '../layout/index.js'
import type { WorkbenchPhase } from '../layout/index.js'

export interface MainRegionProps {
  readonly phase?: WorkbenchPhase
  readonly stateMessage?: string
  readonly onRetry?: () => void
}

const PLACEHOLDER_ROW_COUNT = 5

const BUG_STAT_PANEL_TITLES = [
  '未根治的复发链',
  '待处理',
  '未关闭问题集中的类型',
] as const

function placeholderRows(anchor: WorkbenchBlockKind): ReactNode[] {
  return Array.from(
    { length: PLACEHOLDER_ROW_COUNT },
    (_, index): ReactNode => (
      <div
        key={index}
        className="dswf-ph-row"
        data-dswf-ph-row={`${anchor}-${index + 1}`}
      >
        <span>占位条目 {index + 1}</span>
        <span className="dswf-ph-trail">占位归属（后续任务接入真实读面）</span>
      </div>
    ),
  )
}

function placeholderList(
  anchor: WorkbenchBlockKind,
  emptyTitle: string,
): ReactElement {
  return (
    <ScrollableList
      items={placeholderRows(anchor)}
      emptyTitle={emptyTitle}
      anchor={anchor}
    />
  )
}

function bugsContent(): ReactElement {
  return (
    <div className="dswf-wb-bugsplit" data-dswf-bug-split="">
      {placeholderList('bugs', '无匹配缺陷——调整筛选或关键词')}
      <div className="dswf-wb-bugsplit-stats" data-dswf-bug-stats="">
        {BUG_STAT_PANEL_TITLES.map((title) => (
          <div key={title} className="dswf-ph-stat" data-dswf-ph-stat={title}>
            {title}（占位）
          </div>
        ))}
      </div>
    </div>
  )
}

export const MAIN_REGION_BLOCKS: readonly WorkbenchBlockSpec[] = [
  {
    kind: 'roadmap',
    title: 'Roadmap 全景',
    count: PLACEHOLDER_ROW_COUNT,
    content: placeholderList('roadmap', '无匹配 Roadmap——调整筛选或关键词'),
  },
  {
    kind: 'specs',
    title: 'Spec 列表',
    count: PLACEHOLDER_ROW_COUNT,
    content: placeholderList('specs', '无匹配 Spec——调整筛选或关键词'),
  },
  {
    kind: 'attention',
    title: '需关注',
    count: PLACEHOLDER_ROW_COUNT,
    content: placeholderList('attention', '无匹配条目——调整筛选或关键词'),
  },
  {
    kind: 'bugs',
    title: '缺陷',
    count: PLACEHOLDER_ROW_COUNT,
    content: bugsContent(),
  },
]
