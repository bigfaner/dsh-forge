// layout/styles —— 工作台令牌样式单源：布局壳 + 原子小件形态（.dswf-wb 祖先作用域限定，与其它插件 .dswf-empty 同名类零串扰）。
// 纪律：色/字/距零裸值——一律 var(--dsw-*) 令牌或由令牌组成的 calc()；无法令牌化的官方固有刻度逐行 dsw-raw 注记（行注出处）。
// 间距刻度：官方主题无间距标尺令牌——圆角令牌与排版行高承担标尺（expert-squad panel/styles 先例）；双主题经 --dsw-alias 随官方切换。

import { BLOCK_KIND, BLOCK_MIN_HEIGHT } from '../atomic/block-kind.js'
import type {
  BlockMinHeightToken,
  WorkbenchDomBlockKind,
} from '../atomic/block-kind.js'

const STROKE = '0.5px solid' // dsw-raw 官方 0.5px 描边语言（DESIGN.md「描边 0.5px + 微阴影表达层次」明文）
const PILL = '999px' // dsw-raw 官方 Tag 胶囊刻度同值（DESIGN.md Radius 标尺「胶囊 999px」）
const FOCUS_RING = '2px' // dsw-raw 官方 :focus-visible outline 刻度（DESIGN.md Inputs「outline 2px」）

const T = {
  xs: 'var(--dsw-radius-xs)',
  sm: 'var(--dsw-radius-sm)',
  md: 'var(--dsw-radius-md)',
  lg: 'var(--dsw-radius-lg)',
  lh14: 'var(--dsw-font-xxxs-11-line-height)',
  lh18: 'var(--dsw-font-xxs-12-line-height)',
  lh20: 'var(--dsw-font-xs-13-line-height)',
  lh22: 'var(--dsw-font-s-14-line-height)',
  lh28: 'var(--dsw-font-m-18-line-height)',
  pad14: 'calc(var(--dsw-font-xxs-12-line-height) - var(--dsw-radius-xs))',
  head36: 'calc(var(--dsw-font-m-18-line-height) + var(--dsw-radius-xs) * 2)',
  ctrl26: 'calc(var(--dsw-font-s-14-line-height) + var(--dsw-radius-xs))',
  row34:
    'calc(var(--dsw-font-s-14-line-height) + var(--dsw-radius-sm) + var(--dsw-radius-xs))',
  blockMin: 'calc(var(--dsw-font-m-18-line-height) * 14)',
  row388: '388px', // dsw-raw 原型 .ov-grid 行最小高（原型 L154，官方无此尺度令牌）
  row444: '444px', // dsw-raw 原型缺陷行最小高（原型 L154，官方无此尺度令牌）
  cardShadow: 'var(--dsw-shadow-lv2)', // dsw-raw 原型块卡 elev2 = 主题阴影阶 lv2（DESIGN.md Depth lv2「卡片」）
  panel336: 'calc(var(--dsw-font-m-18-line-height) * 12)',
} as const

const DOM_BLOCK_KINDS = Object.values(
  BLOCK_KIND,
) as readonly WorkbenchDomBlockKind[]

function kindsWithMinHeight(
  token: BlockMinHeightToken,
): readonly WorkbenchDomBlockKind[] {
  return DOM_BLOCK_KINDS.filter((kind) => BLOCK_MIN_HEIGHT[kind] === token)
}

export function minHeightSelectorsOf(): readonly string[] {
  return (['row388', 'row444'] as const).flatMap((token) =>
    kindsWithMinHeight(token).map(
      (kind) => `.dswf-wb-block[data-dswf-block-kind='${kind}']`,
    ),
  )
}

function minHeightRule(token: BlockMinHeightToken): string {
  const selectors = kindsWithMinHeight(token).map(
    (kind) => `.dswf-wb-block[data-dswf-block-kind='${kind}']`,
  )
  return `${selectors.join(',\n')} { min-height: ${T[token]}; }`
}

export const WORKBENCH_LAYOUT_CSS = `
.dswf-wb { position: relative; display: flex; flex-direction: column; height: 100%; min-height: 0; min-width: 0; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: var(--dsw-font-s-14); }
.dswf-wb-toolbar { flex: none; display: flex; align-items: center; gap: ${T.sm}; min-width: 0; height: ${T.head36}; padding: 0 ${T.lg}; border-bottom: ${STROKE} var(--dsw-alias-border-l2); }
.dswf-wb-body { flex: 1 1 auto; display: flex; min-height: 0; }
/* 主区内距：水平 16px = --dsw-radius-lg 同刻度（原型页面容器 #page-overview/#page-detail 水平内距 16px，
   原型 L121/L123）；垂直为页面共享壳体单值——取 12px（--dsw-radius-md，与原型详情页顶部及概览页底部一致，
   原型概览顶部 10px / 详情底部 40px 为逐页自绘刻度，单值壳不逐页改写） */
.dswf-wb-main { position: relative; flex: 1 1 auto; display: flex; flex-direction: column; min-width: 0; min-height: 0; padding: ${T.md} ${T.lg}; }
.dswf-wb-overlays { position: absolute; inset: 0; z-index: 20; pointer-events: none; }
.dswf-wb-overlays > * { pointer-events: auto; }
.dswf-wb-session { flex: 0 0 auto; display: flex; flex-direction: column; min-height: 0; width: ${T.panel336}; border-left: ${STROKE} var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); overflow: hidden; }
.dswf-wb-session > * { flex: 1 1 auto; min-height: 0; }

/* 覆盖层宿主：容器带裁剪——详情类浮层须挂到 .dswf-wb-overlays（宿主之外）才不被裁切 */
.dswf-wb-overlay-host { position: relative; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.dswf-wb-scroll { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: ${T.md}; overflow-y: auto; overflow-x: hidden; }
.dswf-wb-pageviews { flex: none; min-height: 0; }
.dswf-wb-blocks { flex: none; display: grid; gap: ${T.md}; align-content: start; grid-template-columns: minmax(0, 1fr); }
[data-dswf-arrange='side-by-side'] .dswf-wb-blocks { grid-template-columns: repeat(2, minmax(0, 1fr)); }
[data-dswf-arrange='side-by-side'] .dswf-wb-blocks > :nth-child(1),
[data-dswf-arrange='side-by-side'] .dswf-wb-blocks > :nth-child(4) { grid-column: 1 / -1; }
.dswf-wb-block { position: relative; display: flex; flex-direction: column; min-width: 0; min-height: ${T.blockMin}; border: ${STROKE} var(--dsw-alias-border-l4); border-radius: ${T.md}; background: var(--dsw-alias-bg-base); box-shadow: ${T.cardShadow}; overflow: hidden; }
/* 块组包装层不自绘卡面：块组格子恒承载自带卡面的业务块组件（frame 包装 section 与内层
   .dswf-wb-block 同类），包装层再画描边即双层卡——原型被比元素为单层卡本体。仅当格内确有
   嵌套块卡时托平（夹具占位块无嵌套卡，包装层仍是其卡面） */
.dswf-wb-blocks > .dswf-wb-block:has(> .dswf-wb-block-body .dswf-wb-block) { border: none; box-shadow: none; background: none; border-radius: 0; }
/* 概览四块行最小高：三行 388/388/444（design.md §2；缺陷行含统计栏取 444） */
${minHeightRule('row388')}
${minHeightRule('row444')}
.dswf-wb-block-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.dswf-wb-block[data-collapsed] .dswf-wb-block-body { max-height: ${T.panel336}; }

/* 缺陷块左右两栏：左列表（内滚）右统计栏（内滚），中间竖分隔线；堆叠态统计栏在上、列表在下 */
.dswf-wb-bugsplit { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); overflow: hidden; }
.dswf-wb-bugsplit-stats { min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: ${T.sm}; padding: ${T.sm} ${T.pad14}; overflow-y: auto; overflow-x: hidden; border-left: ${STROKE} var(--dsw-alias-border-l2); }
[data-dswf-arrange='stacked'] .dswf-wb-bugsplit { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, auto) minmax(0, 1fr); }
[data-dswf-arrange='stacked'] .dswf-wb-bugsplit-stats { order: -1; border-left: none; border-bottom: ${STROKE} var(--dsw-alias-border-l2); }

/* 主区占位条目（M2 布局卡：块内容后续任务接入真实读面时整体替换） */
.dswf-wb .dswf-ph-row { flex: none; display: flex; flex-direction: column; gap: ${T.xs}; padding: ${T.sm} 0; border-bottom: ${STROKE} var(--dsw-alias-border-l2); font: var(--dsw-font-xs-13); color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-ph-trail { font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-caption); }
.dswf-wb .dswf-ph-stat { flex: none; padding: ${T.sm}; border: ${STROKE} var(--dsw-alias-border-l2); border-radius: ${T.sm}; font: var(--dsw-font-xs-13); color: var(--dsw-alias-label-secondary); }

.dswf-wb-overlay { position: absolute; inset: 0; z-index: 10; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: ${T.sm}; background: var(--dsw-alias-bg-base); }
.dswf-wb-overlay-icon { width: ${T.lh22}; height: ${T.lh22}; color: var(--dsw-alias-label-secondary); animation: dswf-wb-spin 1s linear infinite; }
.dswf-wb-overlay-icon-error { color: var(--dsw-alias-state-error-primary); animation: none; }
.dswf-wb-overlay-text { font: var(--dsw-font-xs-13); color: var(--dsw-alias-label-secondary); }
@keyframes dswf-wb-spin { to { transform: rotate(360deg); } }

.dswf-wb .dswf-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: ${T.sm}; text-align: center; padding: ${T.lg}; color: var(--dsw-alias-label-secondary); }
.dswf-wb .dswf-empty-title { margin: 0; font: var(--dsw-font-m-18); font-weight: 500; color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-empty-description { margin: 0; font: var(--dsw-font-xs-13); color: var(--dsw-alias-label-secondary); }
.dswf-wb .dswf-empty-action { margin-top: ${T.sm}; }

.dswf-wb .dswf-block-head { flex: none; display: flex; align-items: center; gap: ${T.sm}; min-height: ${T.head36}; padding: 0 ${T.pad14}; }
.dswf-wb .dswf-block-head-title { margin: 0; display: flex; align-items: baseline; gap: ${T.sm}; font: var(--dsw-font-m-18); font-weight: 500; white-space: nowrap; }
.dswf-wb .dswf-block-head-count { flex: none; font: var(--dsw-font-xs-13); font-weight: 400; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.dswf-wb .dswf-block-head-trailing { margin-left: auto; display: flex; align-items: center; gap: ${T.sm}; white-space: nowrap; }

.dswf-wb .dswf-scroll-list { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; overflow-x: hidden; padding: 0 ${T.pad14} ${T.md}; }
.dswf-wb .dswf-scroll-list.is-empty { justify-content: center; }
.dswf-wb .dswf-scroll-list-body { flex: none; display: flex; flex-direction: column; }
.dswf-wb .dswf-scroll-list-more { flex: none; display: block; width: 100%; border: none; background: transparent; font: var(--dsw-font-xs-13); color: var(--dsw-alias-label-secondary); padding: ${T.sm} 0; border-radius: ${T.sm}; cursor: pointer; }
.dswf-wb .dswf-scroll-list-more:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-scroll-list-clear { flex: none; border: ${STROKE} var(--dsw-alias-border-l2); background: transparent; font: var(--dsw-font-xs-13); color: var(--dsw-alias-label-secondary); height: ${T.lh22}; padding: 0 ${T.sm}; border-radius: ${T.sm}; cursor: pointer; }
.dswf-wb .dswf-scroll-list-clear:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }

.dswf-wb .dswf-select { position: relative; display: inline-flex; flex: none; min-width: 0; }
.dswf-wb .dswf-select-btn { display: inline-flex; align-items: center; flex: none; gap: ${T.xs}; width: 132px; /* dsw-raw 原型状态多选触发钮定宽（ui-usage §6 原型 L326，官方无此宽度令牌） */ height: ${T.ctrl26}; padding: 0 ${T.sm}; border: ${STROKE} var(--dsw-alias-border-l2); border-radius: ${PILL}; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: var(--dsw-font-xs-13); cursor: pointer; min-width: 0; box-sizing: border-box; }
.dswf-wb .dswf-select.is-wide .dswf-select-btn { width: 280px; /* dsw-raw 原型「来源：」单选触发钮定宽（ui-usage §6 原型 L326） */ }
.dswf-wb .dswf-select-btn:focus-visible { outline: ${FOCUS_RING} solid var(--dsw-alias-state-business-primary); }
.dswf-wb .dswf-select-leading { flex: none; color: var(--dsw-alias-label-secondary); }
.dswf-wb .dswf-select-value { flex: 1 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dswf-wb .dswf-select-chevron { flex: none; color: var(--dsw-alias-label-caption); }
.dswf-wb .dswf-select-menu { position: absolute; left: 0; top: calc(100% + ${T.xs}); z-index: 30; display: flex; flex-direction: column; width: 100%; box-sizing: border-box; max-height: calc(${T.lh28} * 9); overflow-y: auto; overflow-x: hidden; padding: ${T.xs}; border: ${STROKE} var(--dsw-alias-border-l2); border-radius: ${T.md}; background: var(--dsw-alias-bg-layer-2); box-shadow: var(--dsw-elevation-soft); }
.dswf-wb .dswf-select-row { display: flex; align-items: center; gap: ${T.sm}; width: 100%; height: ${T.row34}; padding: 0 ${T.sm}; border: none; border-radius: ${T.xs}; background: transparent; color: var(--dsw-alias-label-primary); font: var(--dsw-font-xs-13); text-align: left; cursor: pointer; }
.dswf-wb .dswf-select-row.is-active { background: var(--dsw-alias-interactive-bg-hover); }
.dswf-wb .dswf-select-row[data-dswf-selected] { background: var(--dsw-alias-interactive-bg-active); }
.dswf-wb .dswf-select-row-label { flex: 1 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dswf-wb .dswf-select-row-count { flex: none; font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-caption); }
.dswf-wb .dswf-select-row-check { flex: none; display: inline-flex; align-items: center; }

.dswf-wb .dswf-search { position: relative; display: inline-flex; align-items: center; flex: 0 1 280px; max-width: 280px; /* dsw-raw 原型关键词框宽度上限（ui-usage §6 原型 L240） */ min-width: 160px; /* dsw-raw 原型关键词框最小宽（原型 L240） */ }
.dswf-wb .dswf-search-input { flex: 1 1 auto; min-width: 0; }
.dswf-wb .dswf-search-reset { position: absolute; right: ${T.xs}; display: inline-flex; align-items: center; justify-content: center; width: ${T.lh22}; height: ${T.lh22}; padding: 0; border: none; border-radius: ${T.xs}; background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; }
.dswf-wb .dswf-search-reset:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }

/* 顶栏面包屑：Forge › 项目名称 › Spec slug（ui-usage §1；刻度原型为唯一出处，无法令牌化处逐行 dsw-raw 注记） */
.dswf-wb .dswf-crumb { display: flex; align-items: center; gap: ${T.sm}; min-width: 0; }
.dswf-wb .dswf-crumb-root { flex: none; border: none; background: transparent; padding: 0; font: var(--dsw-font-xs-13); font-weight: 600; color: var(--dsw-alias-label-primary); }
.dswf-wb button.dswf-crumb-root { cursor: pointer; }
.dswf-wb .dswf-crumb-sep { flex: none; font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-tertiary); }
.dswf-wb .dswf-crumb-chip { display: inline-flex; align-items: center; min-width: 0; height: 24px; /* dsw-raw 原型 .crumb-chip 刻度（原型 L432，官方无 24px 尺度令牌） */ padding: 0 10px; /* dsw-raw 原型内距 */ border: ${STROKE} var(--dsw-alias-border-l2); border-radius: ${PILL}; background: transparent; color: var(--dsw-alias-label-primary); font: var(--dsw-font-xxs-12); font-family: var(--ds-font-family-code, monospace); /* dsw-raw 官方主题无等宽族令牌（docs.css 同款豁免） */ white-space: nowrap; }
.dswf-wb button.dswf-crumb-chip { cursor: pointer; }
@media (hover: hover) { .dswf-wb button.dswf-crumb-chip:hover { background: var(--dsw-alias-interactive-bg-hover); } }

/* 项目信息卡（官方 HoverCard compact 卡面）：深底白字、标签列 78px、值等宽、仅可达行带复制图标（原型 .proj-tip L104-118） */
.dswf-wb .dswf-crumb-tip { display: flex; flex-direction: column; gap: ${T.xs}; min-width: 280px; /* dsw-raw 原型 min-width */ color: var(--dsw-alias-hovercard-label-primary); font-size: var(--dsw-font-xxxs-11-font-size); line-height: 20px; /* dsw-raw 原型行高 */ white-space: nowrap; }
.dswf-wb .dswf-crumb-tip-head { flex: none; padding-bottom: ${T.xs}; border-bottom: ${STROKE} color-mix(in srgb, var(--dsw-alias-hovercard-label-primary) 18%, transparent); }
.dswf-wb .dswf-crumb-tip-row { display: flex; align-items: center; gap: ${T.sm}; min-width: 0; }
.dswf-wb .dswf-crumb-tip-label { flex: none; width: 78px; /* dsw-raw 原型标签列宽 */ color: var(--dsw-alias-hovercard-label-secondary); }
.dswf-wb .dswf-crumb-tip-value { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-family: var(--ds-font-family-code, monospace); }
.dswf-wb .dswf-crumb-tip-value.is-bad { color: var(--dsw-alias-hovercard-state-error); }
.dswf-wb .dswf-crumb-tip-bad { flex: none; color: var(--dsw-alias-hovercard-state-error); }
.dswf-wb .dswf-crumb-tip-copy { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; /* dsw-raw 原型命中区 */ padding: 0; border: none; border-radius: ${T.xs}; background: transparent; color: var(--dsw-alias-hovercard-label-secondary); cursor: pointer; }
.dswf-wb .dswf-crumb-tip-copy:hover { background: color-mix(in srgb, white 7%, transparent); /* dsw-raw 原型悬停白 7% 底 */ color: var(--dsw-alias-hovercard-label-primary); }
.dswf-wb .dswf-crumb-tip-foot { flex: none; color: var(--dsw-alias-hovercard-label-tertiary); }
`

export function ensureWorkbenchStyles(): void {
  if (typeof document === 'undefined') return // 无 DOM 求值环境静默跳过
  if (document.querySelector('style[data-dswf-forge-workbench]') !== null)
    return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-workbench', '')
  style.textContent = WORKBENCH_LAYOUT_CSS
  document.head.append(style)
}
