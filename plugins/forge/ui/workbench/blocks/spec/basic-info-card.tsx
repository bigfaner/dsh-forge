import { Tag } from '@deepseek-ai/dsh-client-ui-primitives' // Spec 详情 · 基本信息卡（ui-usage §8）：左字段区 54% + 右关联文档占位、卡体固定 248px；不显示文档路径与代码落位
import type { ReactNode } from 'react'
import { BLOCK_KIND } from '../../atomic/block-kind.js'
import { BlockCardHeader } from '../../atomic/block-header.js'
import { SPEC_STATUSES } from '../../atomic/status-enum.js'
import { StatusChip } from '../../atomic/status-chip.js'
import { formatStamp } from '../../atomic/format-stamp.js'
import type { SpecStatusValue } from '../../atomic/status-enum.js'
import type { WorkbenchStatusTone } from '../../atomic/status-tone.js'
import { DocTree } from './doc-tree.js'
import type { DocTreeDocsDto } from './doc-tree-model.js'

const STROKE = '0.5px solid' // dsw-raw 官方 0.5px 描边语言（layout/styles.ts 同款）
const MONO = 'var(--ds-font-family-code, monospace)' // dsw-raw 官方主题无等宽族令牌（layout/styles.ts 同款豁免）

const SPEC_DETAIL_CSS = `
/* 卡体固定 248px + 卡头在外（原型 #card-bi .blk-b height:248px，官方无此尺度令牌）；border-box */
/* 详情页卡不经 .dswf-wb-blocks（min-height 归零规则不覆盖），卡上 T.blockMin 基线需就地归零 */
.dswf-wb .dswf-bi-card { min-height: 0; }
.dswf-wb .dswf-bi-card > .dswf-wb-block-body { flex: none; height: 248px; min-height: 0; box-sizing: border-box; }
.dswf-wb .dswf-bi-split { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: 54% minmax(0, 1fr); overflow: hidden; }
/* 堆叠态转上下排列、高度自适应（原型 L455；arrange 属性落在 .dswf-wb 自身——frame.tsx 容器观测） */
.dswf-wb[data-dswf-arrange='stacked'] .dswf-bi-card > .dswf-wb-block-body { height: auto; }
.dswf-wb[data-dswf-arrange='stacked'] .dswf-bi-split { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, auto) minmax(0, auto); }

.dswf-wb .dswf-bi-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); flex: 1 1 auto; }
/* 字段区为 flex 列、主网格 flex:1 撑满卡体行高（原型 .bi-fields/.bi-grid 同款） */
.dswf-wb .dswf-bi-fields { min-width: 0; display: flex; flex-direction: column; }
.dswf-wb .dswf-bi-grid3 { flex: none; }
/* 横竖分隔线 = 格 border-right/border-bottom（0.5px）在网格间隙透出底色；每行第 2 格无右边线（原型 L445-450） */
.dswf-wb .dswf-bi-cell { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 6px 14px; border-right: ${STROKE} var(--dsw-alias-border-l2); border-bottom: ${STROKE} var(--dsw-alias-border-l2); overflow: hidden; }
.dswf-wb .dswf-bi-grid > .dswf-bi-cell:nth-child(2n) { border-right: none; }
.dswf-wb .dswf-bi-grid3 > .dswf-bi-cell { border-bottom: none; }
/* 名字行高 22px = 原型 body 14px/22px 的继承形态（原型 .bi-k 未置行高，官方无此尺度令牌） */
.dswf-wb .dswf-bi-name { flex: none; font: var(--dsw-font-xxxs-11); line-height: 22px; color: var(--dsw-alias-label-caption); }
/* 值文本折行语义对齐原型 .bi-v（overflow-wrap:anywhere，无 nowrap/ellipsis——长值折行撑高所在行，原型同款） */
.dswf-wb .dswf-bi-val { min-width: 0; overflow-wrap: anywhere; font: var(--dsw-font-xs-13); line-height: 20px; color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-bi-val-mono { font-size: var(--dsw-font-xxs-12-font-size); font-family: ${MONO}; }
.dswf-wb .dswf-bi-chips { display: flex; align-items: center; gap: var(--dsw-radius-xs); min-height: 20px; flex-wrap: wrap; }

/* 右关联文档栏：竖分隔线由栏 border-left 承载（原型 L457）；树面板占满栏体、超出列表内滚 */
.dswf-wb .dswf-bi-sub { display: flex; flex-direction: column; min-width: 0; min-height: 0; border-left: ${STROKE} var(--dsw-alias-border-l2); }
.dswf-wb .dswf-bi-sub-h { flex: none; padding: 6px 14px; font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-caption); }
.dswf-wb .dswf-bi-sub-body { flex: 1 1 auto; min-height: 0; }
.dswf-wb .dswf-bi-sub > .dswf-dt { flex: 1 1 auto; }

/* 三卡装配壳：自上而下纵向排列，卡间零独立小节标题 */
.dswf-wb .dswf-spec-detail { display: flex; flex-direction: column; gap: var(--dsw-radius-md); min-width: 0; }
/* 详情卡不承 392px 块基线（.dswf-wb-block 默认 min-height=T.blockMin，仅 .dswf-wb-blocks 内归零）：
   详情卡按内容高收放，内容少时不强行撑高留白（bug 台账 9eff40ac） */
.dswf-wb .dswf-spec-detail > .dswf-wb-block { min-height: 0; }
`

export function ensureSpecDetailStyles(): void {
  // 基本信息卡 + Spec 详情三卡装配壳令牌样式（.dswf-wb 作用域，与 layout/styles.ts 同一纪律）
  if (typeof document === 'undefined') return // 无 DOM 求值环境静默跳过
  if (document.querySelector('style[data-dswf-forge-spec-detail]') !== null)
    return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-spec-detail', '')
  style.textContent = SPEC_DETAIL_CSS
  document.head.append(style)
}

function stampDate(iso: string): string {
  return formatStamp(iso).slice(0, 10)
}

const MISSING = '—'

export interface BasicInfoCardProps {
  readonly title: string
  readonly slug: string
  readonly roadmap?: string
  readonly milestone?: string
  readonly status: SpecStatusValue
  readonly tiers?: readonly string[]
  readonly acCount?: number
  readonly updatedAt?: string
  readonly docs?: DocTreeDocsDto
  readonly onOpenDoc?: (absPath: string) => void
}

export function specStatusToneOf(status: SpecStatusValue): WorkbenchStatusTone {
  return (
    SPEC_STATUSES.find((entry) => entry.value === status)?.tone ?? 'neutral'
  )
}

export { formatStamp } from '../../atomic/format-stamp.js'

function FieldCell(props: {
  readonly name: string
  readonly children: ReactNode
}): ReactNode {
  return (
    <div className="dswf-bi-cell" data-dswf-bi-cell={props.name}>
      <span className="dswf-bi-name">{props.name}</span>
      {props.children}
    </div>
  )
}

function TextValue(props: {
  readonly value: string
  readonly mono?: boolean
}): ReactNode {
  return (
    <span
      className={
        props.mono === true ? 'dswf-bi-val dswf-bi-val-mono' : 'dswf-bi-val'
      }
      data-dswf-bi-val={props.mono === true ? 'mono' : undefined}
    >
      {props.value}
    </span>
  )
}

/** 基本信息卡：卡头「基本信息」+ 248px 两栏体（字段区两网格 + 关联文档占位栏） */
export function BasicInfoCard(props: BasicInfoCardProps): ReactNode {
  ensureSpecDetailStyles()
  const acText = props.acCount === undefined ? undefined : `${props.acCount} 条`
  const stamp =
    props.updatedAt === undefined
      ? undefined
      : `${MISSING} / ${stampDate(props.updatedAt)}`
  return (
    <section
      className="dswf-wb-block dswf-bi-card"
      data-dswf-bi=""
      data-dswf-block-kind={BLOCK_KIND.specBasic}
    >
      <BlockCardHeader title="基本信息" />
      <div className="dswf-wb-block-body">
        <div className="dswf-bi-split">
          <div className="dswf-bi-fields">
            <div className="dswf-bi-grid" data-dswf-bi-grid="main">
              <FieldCell name="标题">
                <TextValue value={props.title} />
              </FieldCell>
              <FieldCell name="标识（slug）">
                <TextValue value={props.slug} mono />
              </FieldCell>
              <FieldCell name="Roadmap">
                <TextValue value={props.roadmap ?? MISSING} />
              </FieldCell>
              <FieldCell name="里程碑">
                <TextValue value={props.milestone ?? MISSING} />
              </FieldCell>
              <FieldCell name="状态">
                <span className="dswf-bi-chips" data-dswf-bi-chips="">
                  <StatusChip
                    status={specStatusToneOf(props.status)}
                    label={
                      SPEC_STATUSES.find((e) => e.value === props.status)
                        ?.label ?? props.status
                    }
                  />
                </span>
              </FieldCell>
              <FieldCell name="档位">
                <span className="dswf-bi-chips" data-dswf-bi-chips="tiers">
                  {(props.tiers ?? []).map((tier) => (
                    <Tag key={tier} tone="neutral">
                      {tier}
                    </Tag>
                  ))}
                </span>
              </FieldCell>
            </div>
            <div className="dswf-bi-grid dswf-bi-grid3" data-dswf-bi-grid="aux">
              <FieldCell name="AC">
                <TextValue value={acText ?? MISSING} />
              </FieldCell>
              <FieldCell name="创建 / 更新">
                <TextValue value={stamp ?? MISSING} />
              </FieldCell>
            </div>
          </div>
          <div className="dswf-bi-sub" data-dswf-bi-docs="">
            {props.docs === undefined ? (
              <>
                <div className="dswf-bi-sub-h">关联文档</div>
                <div className="dswf-bi-sub-body" data-dswf-bi-docs-body="" />
              </>
            ) : (
              <DocTree
                docs={props.docs}
                onOpenFile={(absPath) => props.onOpenDoc?.(absPath)}
              />
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
