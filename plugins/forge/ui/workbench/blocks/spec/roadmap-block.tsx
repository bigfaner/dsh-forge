// Roadmap 全景块（ui-usage §3 / Goal 3）：每条两行（首行 slug + 状态胶囊 + AC 条数 + 展开/收起，次行简介单行省略）；
// 展开区按序横排里程碑卡（标题行单行省略），卡内按 D10 直接关联列出所挂 Spec 行（点行进 Spec 详情回调）。
// 点首行开 Roadmap 详情浮层（任务 12 提供，经 onOpenRoadmap 回调预留）。
import { useEffect, useState } from 'react'
import { BLOCK_KIND } from '../../atomic/block-kind.js'
import { BlockLoadingOverlay } from '../../atomic/block-loading.js'
import type { MouseEvent, ReactNode } from 'react'
import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives'
import { BlockCardHeader } from '../../atomic/block-header.js'
import { ScrollableList, moreLabelOf } from '../../atomic/scrollable-list.js'
import { statusLabelOf, statusesOf } from '../../atomic/status-enum.js'
import { StatusChip } from '../../atomic/status-chip.js'
import type { WorkbenchStatusTone } from '../../atomic/status-tone.js'
import { MultiSelectDropdown } from '../../atomic/select-dropdown.js'
import { SearchInput } from '../../atomic/search-input.js'
import {
  LIST_ALL_VALUE,
  activeStatusesOf,
  listFilterActive,
  listKeywordHit,
  listStatusOptionsOf,
} from './list-filter.js'
import {
  sortedMilestonesOf,
  sortedRoadmapsOf,
  specDotStateOf,
  type RoadmapLinkedSpec,
  type RoadmapListItem,
} from './roadmap-model.js'

const STROKE = '0.5px solid' // dsw-raw 官方 0.5px 描边语言（layout/styles.ts 同款）
const MONO = 'var(--ds-font-family-code, monospace)' // dsw-raw 官方主题无等宽族令牌（layout/styles.ts 同款豁免）

const ROADMAP_BLOCK_CSS = `
.dswf-wb [data-dswf-roadmap] .dswf-block-head-title { align-items: center; /* dsw-raw 原型 .blk-h .n 为 flex 直接子项垂直居中（原型 L160/L166），基线对齐使计数文字整体下坠 ~2px */ }
.dswf-wb [data-dswf-roadmap] .dswf-select-btn,
.dswf-wb [data-dswf-roadmap] .dswf-search-input input { line-height: var(--dsw-font-s-14-line-height); /* dsw-raw 原型筛选工具行高继承 body 22px（原型 L161/L289 font:inherit），令牌缺省 20/18px 使钮内文字与占位文字上移 */ }
.dswf-wb [data-dswf-roadmap] .dswf-select-btn { gap: 0; /* dsw-raw 原型 .dd-lab 为单段文本（原型 L316），6px 间距把值文本顶开 */ }
.dswf-wb [data-dswf-roadmap] .dswf-select-value { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-right: auto; /* dsw-raw 原型值文本左聚、chevron 右贴（原型 L315-316 space-between 两子项），值中插弹会把它推向中部 */ }
.dswf-wb .dswf-rm-item { flex: none; border-bottom: ${STROKE} var(--dsw-alias-border-l1); }
.dswf-wb .dswf-rm-item:last-child { border-bottom: none; }
.dswf-wb .dswf-rm-h { display: flex; align-items: center; gap: 8px; /* dsw-raw 原型 .rm-h gap（原型 L186） */ padding: 9px 14px 4px; /* dsw-raw 原型行首行内距（原型 L186） */ cursor: pointer; }
@media (hover: hover) { .dswf-wb .dswf-rm-h:hover { background: var(--dsw-alias-interactive-bg-hover); } }
.dswf-wb .dswf-rm-slug { flex: none; font-size: var(--dsw-font-xxs-12-font-size); font-weight: 500; font-family: ${MONO}; color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-rm-acnt { flex: none; font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-tertiary); }
.dswf-wb .dswf-rm-xbtn { flex: none; height: 22px; /* dsw-raw 原型小钮刻度（原型 L192） */ padding: 0 10px; border-radius: 999px; border: ${STROKE} var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); font: var(--dsw-font-xxxs-11); line-height: var(--dsw-font-s-14-line-height); /* dsw-raw 原型 .xbtn 行高继承 body 22px（原型 L192 font 未设），令牌缺省 14px 使钮内文字上移 ~1px */ color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dswf-wb .dswf-rm-xbtn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-rm-brief { padding: 0 14px 9px; /* dsw-raw 原型简介行内距（原型 L190） */ overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xxs-12); line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dswf-wb .dswf-rm-bd { border-top: ${STROKE} var(--dsw-alias-border-l1); padding: 10px 14px 12px; }
.dswf-wb .dswf-rm-scroll { flex: 1 1 auto; min-height: 0; max-height: 380px; /* dsw-raw 原型 .rm-scroll 展开体内滚上限（原型 L178，官方无此尺度令牌）——展开体不被行数撑高，超出内部滚动 */ overflow: auto; }
.dswf-wb .dswf-rm-seq { display: flex; gap: 10px; align-items: stretch; min-width: max-content; /* dsw-raw 原型横排刻度（原型 L199） */ }
.dswf-wb .dswf-rm-ms { flex: 0 0 236px; /* dsw-raw 原型里程碑卡定宽（原型 L200） */ min-width: 0; border: ${STROKE} var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-layer-2); padding: 8px 10px; box-sizing: border-box; }
.dswf-wb .dswf-rm-ms.is-now { border-color: var(--dsw-alias-state-business-primary); background: var(--dsw-alias-bg-base); box-shadow: var(--dsw-shadow-lv2); /* dsw-raw 原型 now 态蓝描边 + elev2（原型 L201） */ }
.dswf-wb .dswf-rm-ms-h { display: flex; align-items: center; gap: 6px; width: calc(100% + 8px); margin: 0 -4px 4px; padding: 3px 4px; border: none; border-radius: var(--dsw-radius-xs); background: transparent; font: var(--dsw-font-xs-13); line-height: var(--dsw-font-s-14-line-height); /* dsw-raw 原型 .rm-ms-h 行高继承 body 22px（原型 L202 font:inherit），缺省令牌行高 20px 使卡体矮 2px 并整体上移卡内内容 */ font-weight: 500; color: var(--dsw-alias-label-primary); /* dsw-raw 原型标题色继承正文（原型 L202），button 缺省色 #000 偏深 */ text-align: left; cursor: pointer; white-space: nowrap; }
.dswf-wb .dswf-rm-ms-h:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dswf-wb .dswf-rm-ms-no { flex: none; font-size: var(--dsw-font-xxxs-11-font-size); font-family: ${MONO}; color: var(--dsw-alias-label-caption); }
.dswf-wb .dswf-rm-ms.is-now .dswf-rm-ms-no { color: var(--dsw-alias-state-business-primary); }
.dswf-wb .dswf-rm-ms-ti { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.dswf-wb .dswf-rm-ms-chip { flex: none; }
.dswf-wb .dswf-rm-ms-more { width: 100%; border: none; background: transparent; padding: var(--dsw-radius-sm) 0; font: var(--dsw-font-xs-13); color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dswf-wb .dswf-rm-ms-more:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-rm-spec { display: flex; align-items: center; gap: 6px; width: 100%; padding: 4px 6px; border: none; border-radius: var(--dsw-radius-sm); background: transparent; font: var(--dsw-font-xxs-12); line-height: 18px; text-align: left; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dswf-wb .dswf-rm-spec:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-rm-spec-dot { flex: none; }
.dswf-wb .dswf-rm-spec-t { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dswf-wb .dswf-rm-spec.is-none { cursor: default; color: var(--dsw-alias-label-caption); }
`

export function ensureRoadmapBlockStyles(): void {
  if (typeof document === 'undefined') return
  if (document.querySelector('style[data-dswf-forge-roadmap-block]') !== null)
    return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-roadmap-block', '')
  style.textContent = ROADMAP_BLOCK_CSS
  document.head.append(style)
}

export interface RoadmapBlockProps {
  readonly loading?: boolean
  readonly roadmaps: readonly RoadmapListItem[]
  /** D10 直接关联读面（任务 2）：里程碑唯一标识 → 所挂 Spec 清单；展开时按需现取 */
  readonly linkedSpecs?: (
    milestoneId: string,
  ) => Promise<readonly RoadmapLinkedSpec[]>
  /** Roadmap 详情浮层（任务 12 预留）：点首行回调 */
  readonly onOpenRoadmap?: (slug: string) => void
  /** 里程碑详情浮层（任务 12 预留）：点里程碑标题行回调 */
  readonly onOpenMilestone?: (roadmapSlug: string, milestoneId: string) => void
  /** 点 Spec 行进 Spec 详情 */
  readonly onOpenSpec?: (slug: string) => void
}

const MS_PAGE_SIZE = 10

function roadmapToneOf(value: string): WorkbenchStatusTone {
  return (
    statusesOf('roadmap').find((entry) => entry.value === value)?.tone ??
    'neutral'
  )
}

function MilestoneCard(props: {
  readonly roadmapSlug: string
  readonly milestone: RoadmapListItem['milestones'][number]
  readonly specs: readonly RoadmapLinkedSpec[] | undefined
  readonly onOpenMilestone?: RoadmapBlockProps['onOpenMilestone']
  readonly onOpenSpec?: RoadmapBlockProps['onOpenSpec']
}): ReactNode {
  const now = props.milestone.status === 'in_progress'
  const specs = props.specs
  return (
    <div
      className={now ? 'dswf-rm-ms is-now' : 'dswf-rm-ms'}
      data-dswf-rm-ms={props.milestone.milestoneId}
      data-dswf-rm-ms-now={now ? '' : undefined}
    >
      <button
        type="button"
        className="dswf-rm-ms-h"
        data-dswf-rm-ms-h={props.milestone.milestoneId}
        onClick={() =>
          props.onOpenMilestone?.(
            props.roadmapSlug,
            props.milestone.milestoneId,
          )
        }
      >
        <span className="dswf-rm-ms-no">{`M${props.milestone.seq}`}</span>
        <span className="dswf-rm-ms-ti">{props.milestone.title}</span>
        <StatusChip
          className="dswf-rm-ms-chip"
          status={roadmapToneOf(props.milestone.status)}
          label={statusLabelOf('roadmap', props.milestone.status)}
        />
      </button>
      {specs === undefined ? null : specs.length === 0 ? (
        <div className="dswf-rm-spec is-none" data-dswf-rm-spec-none="">
          暂无 Spec
        </div>
      ) : (
        specs.map((spec) => (
          <button
            key={spec.slug}
            type="button"
            className="dswf-rm-spec"
            data-dswf-rm-spec={spec.slug}
            onClick={() => props.onOpenSpec?.(spec.slug)}
          >
            <StateDot
              state={specDotStateOf(spec.status)}
              size={7}
              className="dswf-rm-spec-dot"
            />
            <span className="dswf-rm-spec-t">{spec.title}</span>
          </button>
        ))
      )}
    </div>
  )
}

function RoadmapRow(props: {
  readonly roadmap: RoadmapListItem
  readonly expanded: boolean
  readonly specsByMilestone: ReadonlyMap<
    string,
    readonly RoadmapLinkedSpec[] | undefined
  >
  readonly onToggle: (slug: string) => void
  readonly onOpenRoadmap?: RoadmapBlockProps['onOpenRoadmap']
  readonly onOpenMilestone?: RoadmapBlockProps['onOpenMilestone']
  readonly onOpenSpec?: RoadmapBlockProps['onOpenSpec']
}): ReactNode {
  const roadmap = props.roadmap
  const milestones = sortedMilestonesOf(roadmap.milestones)
  const [msLimit, setMsLimit] = useState(MS_PAGE_SIZE)
  const msShown = Math.min(msLimit, milestones.length)
  const msRemaining = milestones.length - msShown
  const open = props.expanded
  const toggle = (event: MouseEvent): void => {
    event.stopPropagation()
    props.onToggle(roadmap.slug)
  }
  return (
    <div
      className="dswf-rm-item"
      data-dswf-rm-item={roadmap.slug}
      data-dswf-rm-open={open ? '' : undefined}
    >
      <div
        className="dswf-rm-h"
        data-dswf-rm-row={roadmap.slug}
        onClick={() => props.onOpenRoadmap?.(roadmap.slug)}
      >
        <span className="dswf-rm-slug">{roadmap.slug}</span>
        <StatusChip
          status={roadmapToneOf(roadmap.status)}
          label={statusLabelOf('roadmap', roadmap.status)}
        />
        <span className="dswf-rm-acnt">{`AC ${roadmap.acCount} 条`}</span>
        <button
          type="button"
          className="dswf-rm-xbtn"
          data-dswf-rm-toggle={roadmap.slug}
          onClick={toggle}
        >
          {open ? '收起' : '展开'}
        </button>
      </div>
      <div className="dswf-rm-brief">{roadmap.brief ?? ''}</div>
      {open ? (
        <div className="dswf-rm-bd" data-dswf-rm-expanded={roadmap.slug}>
          <div className="dswf-rm-scroll">
            <div className="dswf-rm-seq">
              {milestones.slice(0, msShown).map((milestone) => (
                <MilestoneCard
                  key={milestone.milestoneId}
                  roadmapSlug={roadmap.slug}
                  milestone={milestone}
                  specs={props.specsByMilestone.get(milestone.milestoneId)}
                  onOpenMilestone={props.onOpenMilestone}
                  onOpenSpec={props.onOpenSpec}
                />
              ))}
            </div>
          </div>
          {msRemaining > 0 ? (
            <button
              type="button"
              className="dswf-rm-ms-more"
              data-dswf-rm-ms-more={roadmap.slug}
              onClick={() => setMsLimit(msLimit + MS_PAGE_SIZE)}
            >
              {moreLabelOf(milestones.length, msShown)}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function RoadmapFilterTools(props: {
  readonly statusValues: readonly string[]
  readonly onStatusValuesChange: (values: readonly string[]) => void
  readonly keyword: string
  readonly onKeywordChange: (keyword: string) => void
  readonly filterActive: boolean
  readonly onReset: () => void
}): ReactNode {
  return (
    <>
      <MultiSelectDropdown
        options={listStatusOptionsOf('roadmap')}
        selected={props.statusValues}
        onSelectionChange={props.onStatusValuesChange}
        allValue={LIST_ALL_VALUE}
        leading="状态："
        anchor="roadmap-status"
      />
      <SearchInput
        value={props.keyword}
        onValueChange={props.onKeywordChange}
        active={props.filterActive}
        onReset={props.onReset}
        placeholder="关键词：slug / 标题 / 简介 / 里程碑 / Spec"
        anchor="roadmap"
      />
    </>
  )
}

/** Roadmap 全景块：活跃优先终态垫底排序，展开按需取里程碑所挂 Spec（D10 读面） */
export function RoadmapBlock(props: RoadmapBlockProps): ReactNode {
  ensureRoadmapBlockStyles()
  const roadmaps = sortedRoadmapsOf(props.roadmaps)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [statusValues, setStatusValues] = useState<readonly string[]>([])
  const [keyword, setKeyword] = useState('')
  const [specsByMilestone, setSpecsByMilestone] = useState<
    ReadonlyMap<string, readonly RoadmapLinkedSpec[]>
  >(new Map())

  const activeStatuses = activeStatusesOf(statusValues)
  const filteredRoadmaps = roadmaps.filter(
    (roadmap) =>
      (activeStatuses.length === 0 ||
        activeStatuses.includes(roadmap.status)) &&
      listKeywordHit(keyword, [
        roadmap.slug,
        roadmap.brief,
        ...roadmap.milestones.map((milestone) => milestone.title),
      ]),
  )
  const filterActive = listFilterActive(statusValues, keyword)
  const clearFilters = (): void => {
    setStatusValues([])
    setKeyword('')
  }

  const expandedMilestoneIds = roadmaps
    .filter((roadmap) => expanded.has(roadmap.slug))
    .flatMap((roadmap) =>
      sortedMilestonesOf(roadmap.milestones).map(
        (milestone) => milestone.milestoneId,
      ),
    )

  useEffect(() => {
    if (expandedMilestoneIds.length === 0) return
    let cancelled = false
    for (const milestoneId of expandedMilestoneIds) {
      if (specsByMilestone.has(milestoneId)) continue
      const handle = props.linkedSpecs
      if (handle === undefined) continue
      void handle(milestoneId).then((specs) => {
        if (cancelled) return
        setSpecsByMilestone((prev) => {
          if (prev.has(milestoneId)) return prev
          return new Map(prev).set(milestoneId, specs)
        })
      })
    }
    return () => {
      cancelled = true
    }
  }, [expandedMilestoneIds, specsByMilestone, props.linkedSpecs])

  const toggle = (slug: string): void => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(slug)) next.delete(slug)
      else next.add(slug)
      return next
    })
  }

  return (
    <section
      className="dswf-wb-block"
      data-dswf-roadmap=""
      data-dswf-block-kind={BLOCK_KIND.roadmap}
    >
      {props.loading === true ? <BlockLoadingOverlay /> : null}
      <BlockCardHeader
        title="Roadmap 全景"
        count={roadmaps.length}
        filtered={
          filterActive
            ? { hit: filteredRoadmaps.length, total: roadmaps.length }
            : undefined
        }
        anchor="roadmap"
        trailing={
          <RoadmapFilterTools
            statusValues={statusValues}
            onStatusValuesChange={setStatusValues}
            keyword={keyword}
            onKeywordChange={setKeyword}
            filterActive={filterActive}
            onReset={clearFilters}
          />
        }
      />
      <div className="dswf-wb-block-body" data-dswf-roadmap-body="">
        <ScrollableList
          items={filteredRoadmaps.map((roadmap) => (
            <RoadmapRow
              key={roadmap.slug}
              roadmap={roadmap}
              expanded={expanded.has(roadmap.slug)}
              specsByMilestone={specsByMilestone}
              onToggle={toggle}
              onOpenRoadmap={props.onOpenRoadmap}
              onOpenMilestone={props.onOpenMilestone}
              onOpenSpec={props.onOpenSpec}
            />
          ))}
          emptyTitle="无匹配 Roadmap——调整筛选或关键词"
          onClearFilters={clearFilters}
          anchor="roadmap"
        />
      </div>
    </section>
  )
}
