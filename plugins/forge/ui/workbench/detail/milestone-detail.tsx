import { Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactElement, ReactNode } from 'react'
import {
  statusLabelOf,
  statusesOf,
  StatusChip,
  StatusDot,
  type RoadmapStatusValue,
  type SpecStatusValue,
  type WorkbenchStatusTone,
} from '../atomic/index.js'
import { DetailModal } from './detail-modal.js'
import {
  ensureLinkColumnStyles,
  LinkColumn,
  type LinkColumnEdge,
  type LinkColumnRow,
} from './link-column.js'

export type MilestoneAcAlignmentStatus = 'covered' | 'uncovered' | 'no-goal-acs'

export interface MilestoneDetailAcEntry {
  readonly acKey: string
  readonly criterion: string
  readonly status: MilestoneAcAlignmentStatus
  readonly alignedSpecSlugs: readonly string[]
}

export interface MilestoneDetailSpec {
  readonly slug: string
  readonly title: string
  readonly status: SpecStatusValue
  readonly hasGoalAcs: boolean
}

export interface MilestoneDetailProps {
  readonly open: boolean
  readonly onClose: () => void
  readonly roadmapSlug: string
  readonly seq: number
  readonly title: string
  readonly status: RoadmapStatusValue
  readonly acEntries: readonly MilestoneDetailAcEntry[]
  readonly specs: readonly MilestoneDetailSpec[]
}

function statusToneOf(
  kind: 'roadmap' | 'spec',
  value: string,
): WorkbenchStatusTone {
  return (
    statusesOf(kind).find((entry) => entry.value === value)?.tone ?? 'neutral'
  )
}

export function alignedEdgesOf(
  acEntries: readonly MilestoneDetailAcEntry[],
): LinkColumnEdge[] {
  const edges: LinkColumnEdge[] = []
  for (const entry of acEntries) {
    if (entry.status !== 'covered') continue
    for (const slug of entry.alignedSpecSlugs) {
      edges.push({ leftKey: entry.acKey, rightKey: slug })
    }
  }
  return edges
}

export function MilestoneDetail(props: MilestoneDetailProps): ReactElement {
  ensureLinkColumnStyles()
  const { open, onClose, roadmapSlug, seq, title, status, acEntries, specs } =
    props
  const edges = alignedEdgesOf(acEntries)
  const leftRows: readonly LinkColumnRow[] = acEntries.map((entry) => ({
    key: entry.acKey,
    content: (
      <>
        <span className="dswf-lc-aid">{entry.acKey}</span>
        <span className="dswf-lc-tail">{entry.criterion}</span>
        {entry.status === 'uncovered' ? (
          <span data-dswf-msd-uncovered={entry.acKey}>
            <Tag tone="outline">未覆盖</Tag>
          </span>
        ) : null}
      </>
    ),
  }))
  const rightRows: readonly LinkColumnRow[] = specs.map((spec) => ({
    key: spec.slug,
    content: (
      <>
        <StatusDot status={statusToneOf('spec', spec.status)} />
        <span className="dswf-lc-ti">{spec.title}</span>
        <span className="dswf-lc-slug">{spec.slug}</span>
        {spec.hasGoalAcs ? null : (
          <span data-dswf-msd-no-goal-acs={spec.slug}>
            <Tag tone="outline">暂无 Goal AC</Tag>
          </span>
        )}
        <StatusChip
          status={statusToneOf('spec', spec.status)}
          label={statusLabelOf('spec', spec.status)}
        />
      </>
    ),
  }))
  const anyGoalAcs = specs.some((spec) => spec.hasGoalAcs)
  const hasMap = acEntries.length > 0 && specs.length > 0
  const map: ReactNode = hasMap ? (
    <LinkColumn leftRows={leftRows} rightRows={rightRows} edges={edges} />
  ) : (
    <div className="dswf-lc-empty" data-dswf-msd-empty="">
      {acEntries.length > 0 ? '未挂 Spec' : '暂无 AC 条目'}
    </div>
  )
  return (
    <DetailModal
      open={open}
      onClose={onClose}
      title={`里程碑 · ${roadmapSlug} #${seq} ${title}`}
      closeLabel="关闭"
      width="wide"
    >
      <div data-dswf-msd="">
        <div data-dswf-msd-head="">
          <span className="dswf-lc-meta">归属：Roadmap {roadmapSlug}</span>
          <span className="dswf-lc-aid">#{seq}</span>
          <span className="dswf-lc-ti">{title}</span>
          <StatusChip
            status={statusToneOf('roadmap', status)}
            label={statusLabelOf('roadmap', status)}
          />
        </div>
        <div className="dswf-lc-meta" data-dswf-msd-sec="">
          AC 清单与承载 Spec
        </div>
        {map}
        {hasMap && !anyGoalAcs ? (
          <div className="dswf-lc-note" data-dswf-msd-note="">
            所挂 Spec 尚无 Goal AC，暂无法按判据对齐
          </div>
        ) : null}
      </div>
    </DetailModal>
  )
}
