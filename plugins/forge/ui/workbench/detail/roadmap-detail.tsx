import { Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactElement, ReactNode } from 'react'
import {
  statusLabelOf,
  statusesOf,
  StatusChip,
  type RoadmapStatusValue,
  type WorkbenchStatusTone,
} from '../atomic/index.js'
import { DetailModal } from './detail-modal.js'
import {
  ensureLinkColumnStyles,
  LinkColumn,
  type LinkColumnEdge,
  type LinkColumnRow,
} from './link-column.js'

export interface RoadmapDetailAc {
  readonly acKey: string
  readonly criterion: string
}

export interface RoadmapDetailMilestoneAcEntry {
  readonly acKey: string
  readonly address?: string
}

export interface RoadmapDetailMilestone {
  readonly milestoneId: string
  readonly seq: number
  readonly title: string
  readonly status: RoadmapStatusValue
  readonly acEntries: readonly RoadmapDetailMilestoneAcEntry[]
}

export interface RoadmapDetailProps {
  readonly open: boolean
  readonly onClose: () => void
  readonly roadmapSlug: string
  readonly title: string
  readonly status: RoadmapStatusValue
  readonly readPhase?: 'loading' | 'unavailable' | 'ready'
  readonly brief: string | null
  readonly acs: readonly RoadmapDetailAc[]
  readonly milestones: readonly RoadmapDetailMilestone[]
}

function roadmapToneOf(value: string): WorkbenchStatusTone {
  return (
    statusesOf('roadmap').find((entry) => entry.value === value)?.tone ??
    'neutral'
  )
}

export function carriedEdgesOf(
  milestones: readonly RoadmapDetailMilestone[],
): LinkColumnEdge[] {
  const edges: LinkColumnEdge[] = []
  for (const milestone of milestones) {
    for (const entry of milestone.acEntries) {
      if (entry.address === undefined) continue
      edges.push({ leftKey: entry.address, rightKey: milestone.milestoneId })
    }
  }
  return edges
}

export function RoadmapDetail(props: RoadmapDetailProps): ReactElement {
  ensureLinkColumnStyles()
  const emptyRowOf = (key: string, label: string): LinkColumnRow => ({
    key,
    content: <span className="dswf-lc-meta">{label}</span>,
  })
  const {
    open,
    onClose,
    roadmapSlug,
    title,
    status,
    readPhase = 'ready',
    brief,
    acs,
    milestones,
  } = props
  const edges = carriedEdgesOf(milestones)
  const carried = new Set(edges.map((edge) => edge.leftKey))
  const leftRows: readonly LinkColumnRow[] = acs.map((ac, index) => ({
    key: ac.acKey,
    content: (
      <>
        {/* 展示位用短序号标签，内部 acKey（UUID 形态）不直出给用户 */}
        <span className="dswf-lc-aid">{`AC ${String(index + 1)}`}</span>
        <span className="dswf-lc-tail">{ac.criterion}</span>
        {carried.has(ac.acKey) ? null : (
          <span data-dswf-rmd-un-carried="">
            <Tag tone="outline">未承载</Tag>
          </span>
        )}
      </>
    ),
  }))
  const rightRows: readonly LinkColumnRow[] = milestones.map((milestone) => ({
    key: milestone.milestoneId,
    content: (
      <>
        <span className="dswf-lc-aid">{milestone.seq}</span>
        <span className="dswf-lc-ti">{milestone.title}</span>
        <StatusChip
          status={roadmapToneOf(milestone.status)}
          label={statusLabelOf('roadmap', milestone.status)}
        />
        <span
          className="dswf-lc-meta"
          data-dswf-rmd-ms-ac-count={milestone.milestoneId}
        >
          AC {milestone.acEntries.length} 条
        </span>
      </>
    ),
  }))
  const map: ReactNode =
    readPhase === 'loading' ? (
      <div className="dswf-lc-empty" data-dswf-rmd-loading="">
        AC 清单与承载里程碑读取中…
      </div>
    ) : readPhase === 'unavailable' ? (
      <div className="dswf-lc-empty" data-dswf-rmd-unavailable="">
        AC 清单与承载里程碑读取失败——数据暂不可用，可关闭浮层后重试
      </div>
    ) : acs.length === 0 && milestones.length === 0 ? (
      <div className="dswf-lc-empty" data-dswf-rmd-empty="">
        该 Roadmap 未定义 AC，且未设里程碑
      </div>
    ) : (
      <LinkColumn
        leftRows={
          acs.length > 0
            ? leftRows
            : [emptyRowOf('rmd-left-empty', '该 Roadmap 未定义 AC')]
        }
        rightRows={
          milestones.length > 0
            ? rightRows
            : [emptyRowOf('rmd-right-empty', '未设里程碑')]
        }
        edges={edges}
      />
    )
  return (
    <DetailModal
      open={open}
      onClose={onClose}
      title={`Roadmap · ${roadmapSlug}`}
      closeLabel="关闭"
      width="wide"
    >
      <div data-dswf-rmd="">
        <div data-dswf-rmd-head="">
          <span className="dswf-lc-meta">归属：Roadmap</span>
          <span className="dswf-lc-ti">{title}</span>
          <StatusChip
            status={roadmapToneOf(status)}
            label={statusLabelOf('roadmap', status)}
          />
          {brief === null ? null : <div className="dswf-lc-note">{brief}</div>}
        </div>
        <div className="dswf-lc-meta" data-dswf-rmd-sec="">
          AC 清单与承载里程碑
        </div>
        {map}
      </div>
    </DetailModal>
  )
}
