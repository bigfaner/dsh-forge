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
/* 图标钮：逐位对齐官方侧栏收起钮（dsh-client-ui-sidebar HeaderLeadingControls .iconButton——28px 方、radius-sm、
   无边框透明底、label-secondary 色、hover bg-hover；dsw-raw） */
.dswf-wb .dswf-wb-icon-btn { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 28px; height: 28px; padding: 0; border: none; border-radius: ${T.sm}; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; } /* dsw-raw 官方侧栏图标钮 28px 方（注见上） */
.dswf-wb .dswf-wb-icon-btn:focus-visible { outline: ${FOCUS_RING} solid var(--dsw-alias-state-business-primary); }
@media (hover: hover) { .dswf-wb .dswf-wb-icon-btn:hover { background: var(--dsw-alias-interactive-bg-hover); } }
.dswf-wb-toolbar .dswf-wb-collapse-toggle { margin-left: auto; }
/* 收起态：正文不参与布局，顶栏脱流成单钮浮在会话区左上角（对齐官方顶栏 28px 钮在 top-clearance 内居中，dsw-raw） */
.dswf-wb[data-dswf-collapsed] .dswf-wb-body { display: none; }
.dswf-wb[data-dswf-collapsed] .dswf-wb-toolbar { flex-wrap: wrap; align-content: flex-start; justify-content: flex-start; gap: ${T.xs}; height: auto; padding: calc((var(--dsh-frame-top-clearance, 48px) - 28px) / 2) ${T.sm} 0; border: none; /* 顶距对齐官方顶栏 28px 钮在 top-clearance 内居中（dsw-raw） */ }
.dswf-wb[data-dswf-collapsed] .dswf-wb-toolbar > *:not(.dswf-wb-new-session):not(.dswf-wb-collapse-toggle):not(:has(.dswf-wb-collapse-toggle)) { display: none; }
.dswf-wb[data-dswf-collapsed] .dswf-wb-collapse-toggle { margin-left: 0; align-self: center; justify-self: center; }
/* 收起态「新会话」胶囊：对齐官方侧栏新会话钮观感（描边胶囊 + 图标 + 文字；dsw-raw 官方 Tag 胶囊刻度同值） */
.dswf-wb[data-dswf-collapsed] .dswf-wb-new-session { width: auto; height: ${T.row34}; padding: 0 10px; gap: 5px; border: ${STROKE} var(--dsw-alias-border-l2); border-radius: ${T.md}; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: var(--dsw-font-xs-13); white-space: nowrap; } /* dsw-raw 官方侧栏新会话钮内距 10px 与图文间距 5px（注见上） */
/* 宿主业务侧栏收成窄槽：官方标准分栏 .dshWbBusiness 宽由 --workbench-business-width 定且无收起接口——
   经 :has 命中本框架收起态收窄、去边框去内距（无可见竖条，仅浮钮占位；类名为官方 dsh-desktop-workbenches client 既有刻度，dsw-raw）；
   ≤640px 官方转纵向分栏，窄槽不收宽 */
.dshWbBusiness:has(.dswf-wb[data-dswf-collapsed]) { width: 104px; /* dsw-raw「新会话」胶囊 + 展开钮的窄槽宽（官方无此宽度令牌） */ min-width: 0; padding: 0; border: none; }
@media (max-width: 640px) { .dshWbBusiness:has(.dswf-wb[data-dswf-collapsed]) { width: 100%; max-height: 28px; } } /* dsw-raw 官方 ≤640px 纵向分栏与窄槽 28px 高（注见上） */
.dswf-wb-body { flex: 1 1 auto; display: flex; min-height: 0; }
/* 主区内距：水平 16px = --dsw-radius-lg 同刻度（原型页面容器 #page-overview/#page-detail 水平内距 16px，
   原型 L121/L123）；垂直为页面共享壳体单值 12px（--dsw-radius-md），概览页顶部对齐原型 #page-overview 10px
   （原型 L121，dsw-raw；详情页顶部 12px 与原型 #page-detail L123 一致） */
.dswf-wb-main { position: relative; flex: 1 1 auto; display: flex; flex-direction: column; min-width: 0; min-height: 0; padding: ${T.md} ${T.lg}; }
.dswf-wb-main:has(.dswf-wb-pageviews > [data-dswf-page-view='spec-detail']:empty) { padding-top: 10px; /* dsw-raw 原型概览页顶部 10px（原型 L121，官方无此尺度令牌）；以详情页签空载判定概览态（page-views 单源） */ }
.dswf-wb-overlays { position: absolute; inset: 0; z-index: 20; pointer-events: none; }
.dswf-wb-overlays > * { pointer-events: auto; }

/* 覆盖层宿主：容器带裁剪——详情类浮层须挂到 .dswf-wb-overlays（宿主之外）才不被裁切 */
.dswf-wb-overlay-host { position: relative; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.dswf-wb-scroll { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; overflow-x: hidden; }
.dswf-wb-pageviews { flex: none; min-height: 0; }
/* 块组与页视图之间不留壳侧间隔（原型两页容器内距即全部间隔：概览块组直接从页顶起，详情卡直接从页顶起） */
.dswf-wb-blocks { flex: none; display: grid; gap: ${T.md}; align-content: start; grid-template-columns: minmax(0, 1fr); }
/* 详情态 blocks=[] 时块组容器为空：显式行轨道（并排 388/388/444）仍会撑出 1244px 空盒，
   成为外层滚动尾的无意义空白——空容器整体不参与布局 */
.dswf-wb-blocks:empty { display: none; }
[data-dswf-arrange='side-by-side'] .dswf-wb-blocks { grid-template-columns: repeat(2, minmax(0, 1fr)); /* 三行轨道对齐原型 .ov-grid（原型 L154）：388/388/444，块体不随内容长高、列表内滚（原型 .blk-b overflow:hidden 同款） */ grid-template-rows: ${T.row388} ${T.row388} ${T.row444}; }
[data-dswf-arrange='side-by-side'] .dswf-wb-blocks > :nth-child(1),
[data-dswf-arrange='side-by-side'] .dswf-wb-blocks > :nth-child(4) { grid-column: 1 / -1; }
.dswf-wb-block { position: relative; display: flex; flex-direction: column; min-width: 0; min-height: ${T.blockMin}; border: ${STROKE} var(--dsw-alias-border-l4); border-radius: ${T.md}; background: var(--dsw-alias-bg-base); box-shadow: ${T.cardShadow}; overflow: hidden; }
/* 块组包装层不自绘卡面：块组格子恒承载自带卡面的业务块组件（frame 包装 section 与内层
   .dswf-wb-block 同类），包装层再画描边即双层卡——原型被比元素为单层卡本体。仅当格内确有
   嵌套块卡时托平（夹具占位块无嵌套卡，包装层仍是其卡面） */
.dswf-wb-blocks > .dswf-wb-block:has(> .dswf-wb-block-body .dswf-wb-block) { border: none; box-shadow: none; background: none; border-radius: 0; }
/* 概览块组内块卡：并排态行高由三行轨道承担（388/388/444）且承载块满行（原型 .blk 在 .ov-grid 内 align stretch）；
   堆叠态块按内容高（原型 .blk min-height:0，L156-158），1fr 类承载在无定高容器会塌缩故显式满高 */
/* 概览块组内块高全部由三行轨道承担（并排 388/388/444 定高、堆叠按内容）：块组内包装层与业务块
   一律归零 min-height——包装层（无 kind 的 .dswf-wb-block）携带 T.blockMin 基线（392px），越过
   388 行轨道把行撑高（卡 29 段 3/4/5 块体 392px 偏差根因）；详情页卡不经 .dswf-wb-blocks，
   其 blockMin 基线不受影响 */
.dswf-wb-blocks .dswf-wb-block { min-height: 0; }
[data-dswf-arrange='side-by-side'] .dswf-wb-blocks .dswf-blk-shell > .dswf-wb-block,
[data-dswf-arrange='stacked'] .dswf-wb-blocks .dswf-blk-shell > .dswf-wb-block { flex: 1 1 auto; }
/* 概览四块行最小高：三行 388/388/444（design.md §2；缺陷行含统计栏取 444）——业务块 kind 基线 */
/* 概览块定高收束：content-box 下 min-height 388 + 上下描边使块体外高越过 388 轨道、把块组行
   撑出定高（卡 29 段 3/4/5 块体 392px 偏差根因之一）——border-box 使描边计入 min-height，块体
   外高恒等于行轨道值（原型 .blk 由轨道 stretch 收束到 388 外高、描边计入同语义） */
.dswf-wb-block[data-dswf-block-kind] { box-sizing: border-box; }
${minHeightRule('row388')}
${minHeightRule('row444')}
.dswf-wb-block-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }

/* 缺陷块左右两栏：左列表（内滚）右统计栏（内滚），中间竖分隔线；堆叠态统计栏在上、列表在下 */
.dswf-wb-bugsplit { flex: 1 1 auto; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); overflow: hidden; }
.dswf-wb-bugsplit-stats { min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 12px; /* dsw-raw 原型 .bug-stats 12px 间距（原型 L275，--dsw-radius-md 同刻度） */ padding: 10px ${T.lg}; /* dsw-raw 原型 .bug-stats 上下 10px（原型 L275，官方无此尺度令牌） */ overflow-y: auto; overflow-x: hidden; /* 竖分隔线由列表侧 0.5px border-right 承担（原型 .bug-list-pane L252），统计栏不带左边框——内距基准与原型逐位一致 */ }
[data-dswf-arrange='stacked'] .dswf-wb-bugsplit { grid-template-columns: minmax(0, 1fr); grid-template-rows: none; /* 堆叠态两行均按内容高（原型 .bug-split stacked 只改列，L253）；1fr 行在无定高容器会塌缩 */ }
[data-dswf-arrange='stacked'] .dswf-wb-bugsplit-stats { order: -1; border-left: none; border-bottom: ${STROKE} var(--dsw-alias-border-l2); }
/* 堆叠态列表上限与缺陷列表分隔线：原型 #page-overview.stacked（L177/L253-254）——统计在上、列表在下（340px 上限内滚，顶部 0.5px 分隔线）；
   arrange 标记在 .dswf-wb 根元素上，此处直选后代小件 */
.dswf-wb[data-dswf-arrange='stacked'] .dswf-scroll-list { max-height: 340px; /* dsw-raw 原型 stacked .lst 上限（原型 L177，官方无此尺度令牌） */ }
.dswf-wb[data-dswf-arrange='stacked'] .dswf-bg-list { max-height: 340px; /* dsw-raw 原型 stacked .bug-list-pane 上限（原型 L254） */ border-top: ${STROKE} var(--dsw-alias-border-l2); }
.dswf-wb[data-dswf-arrange='stacked'] [data-dswf-roadmap] .dswf-scroll-list { max-height: 420px; /* dsw-raw 原型 .rm-acc 上限（原型 L178）——Roadmap 列表（含展开明细）不受 stacked .lst 340 上限约束，恒 420 帽 */ }
/* 堆叠态块体按内容高：原型 .ov-grid.stacked rows:none（L156-157）+ .blk min-height:0（L159）——
   388/444 行最小高是并排行轨道（minHeightRule 的并排语义），堆叠态概览四块随内容收放 */
[data-dswf-arrange='stacked'] .dswf-wb-blocks .dswf-wb-block[data-dswf-block-kind] { min-height: 0; }
.dswf-wb[data-dswf-arrange='stacked'] .dswf-block-head-title { line-height: var(--dsw-font-s-14-line-height); /* dsw-raw 原型 .blk-h 标题行继承 body 22px 行高（原型 L160-161/L43 无行高声明）——窄宽工具行落第二行的换行卡头逐位对齐；并排态卡头单行由 min-height 36 收束不受影响 */ }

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

/* 卡头对齐原型 .blk-h（原型 L160-161）：36px 含 3px 上下内距与 0.5px 底分隔线（box-sizing border-box），
   13px/500 标题、11px caption 计数；工具条 6px 间距（原型 .blk-tools L165） */
.dswf-wb .dswf-block-head { flex: none; display: flex; align-items: center; gap: ${T.sm}; min-height: ${T.head36}; padding: 3px ${T.pad14}; /* dsw-raw 原型 .blk-h 上下 3px（原型 L160，官方无此尺度令牌） */ box-sizing: border-box; flex-wrap: wrap; border-bottom: ${STROKE} var(--dsw-alias-border-l1); }
.dswf-wb .dswf-block-head-title { margin: 0; display: flex; align-items: baseline; gap: ${T.sm}; font: var(--dsw-font-xs-13); font-weight: 500; white-space: nowrap; }
.dswf-wb .dswf-block-head-count { flex: none; font: var(--dsw-font-xxxs-11); font-weight: 400; color: var(--dsw-alias-label-caption); white-space: nowrap; }
.dswf-wb .dswf-block-head-trailing { margin-left: auto; display: flex; align-items: center; gap: 6px; /* dsw-raw 原型 .blk-tools 6px 间距（原型 L165，官方无此尺度令牌） */ white-space: nowrap; }

.dswf-wb .dswf-scroll-list { flex: 1 1 auto; min-height: 0; box-sizing: border-box; /* 堆叠态 max-height 帽为外高口径（原型 .lst/.rm-acc 无底内距、帽即总高）——content-box 会把底部 12px 内距加到帽外（352 vs 340） */ display: flex; flex-direction: column; overflow-y: auto; overflow-x: hidden; padding: 0 0 ${T.md}; /* 水平内距归零：行自带 14px 内距（原型 .lst 无水平内距，L175） */ }
.dswf-wb .dswf-scroll-list.is-empty { justify-content: center; }
.dswf-wb .dswf-scroll-list-body { flex: none; display: flex; flex-direction: column; }
.dswf-wb .dswf-scroll-list-more { flex: none; display: block; width: 100%; border: none; background: transparent; font: var(--dsw-font-xs-13); color: var(--dsw-alias-label-secondary); padding: ${T.sm} 0; border-radius: ${T.sm}; cursor: pointer; }
.dswf-wb .dswf-scroll-list-more:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-scroll-list-clear { flex: none; border: ${STROKE} var(--dsw-alias-border-l2); background: transparent; font: var(--dsw-font-xs-13); color: var(--dsw-alias-label-secondary); height: ${T.lh22}; padding: 0 ${T.sm}; border-radius: ${T.sm}; cursor: pointer; }
.dswf-wb .dswf-scroll-list-clear:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }

.dswf-wb .dswf-select { position: relative; display: inline-flex; flex: none; min-width: 0; }
/* 触发钮对齐原型 .dd-btn（原型 L315-316）：26px 高、0 8px 内距、6px 间距、胶囊描边；定宽改最小宽（原型 .dd-txt min-width L167） */
.dswf-wb .dswf-select-btn { display: inline-flex; align-items: center; flex: none; gap: 6px; /* dsw-raw 原型 .dd-btn 6px 间距（官方无此尺度令牌） */ width: 132px; /* dsw-raw 原型状态多选触发钮定宽（ui-usage §6 原型 L167，官方无此宽度令牌；Goal 6 AC 触发钮宽度固定） */ height: ${T.ctrl26}; padding: 0 ${T.sm}; border: ${STROKE} var(--dsw-alias-border-l2); border-radius: ${PILL}; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: var(--dsw-font-xs-13); cursor: pointer; box-sizing: border-box; }
@media (hover: hover) { .dswf-wb .dswf-select-btn:hover { background: var(--dsw-alias-interactive-bg-hover); } }
.dswf-wb .dswf-select.is-wide .dswf-select-btn { min-width: 0; width: 280px; /* dsw-raw 原型「来源：」单选触发钮定宽（ui-usage §6 原型 L326） */ }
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

/* 关键词框（官方 Input 组合）对齐原型 .q-wrap/.bug-q（原型 L240-242）：24px 高、8px 圆角、右 28px 留重置位、12px 字 */
.dswf-wb .dswf-search { position: relative; display: inline-flex; align-items: center; flex: 0 1 280px; max-width: 280px; /* dsw-raw 原型关键词框宽度上限（ui-usage §6 原型 L240） */ min-width: 160px; /* dsw-raw 原型关键词框最小宽（原型 L240） */ }
.dswf-wb .dswf-search-input { flex: 1 1 auto; min-width: 0; height: 24px; /* dsw-raw 原型 .bug-q 24px 高（原型 L241，官方无此尺度令牌） */ gap: 0; padding: 0 28px 0 10px; /* dsw-raw 原型内距：右 28px 留重置图标位 */ border: ${STROKE} var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-base); box-sizing: border-box; }
.dswf-wb .dswf-search-input input { flex: 1 1 auto; min-width: 0; padding: 0; border: none; background: transparent; font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-search-reset { position: absolute; right: ${T.xs}; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; /* dsw-raw 原型 .q-reset 20px 命中区（原型 L245） */ padding: 0; border: none; border-radius: 6px; /* dsw-raw 原型 6px 圆角 */ background: transparent; color: var(--dsw-alias-label-caption); cursor: pointer; }
.dswf-wb .dswf-search-reset:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }

/* 状态 chip（官方 Tag 组合）几何对齐原型 .chip（原型 L126-127）：20px 高、0 10px 内距、12px/18px 字、彩调描边同字色 */
.dswf-wb .dswf-status-chip { gap: 5px; height: 20px; padding: 0 10px; box-sizing: border-box; font: var(--dsw-font-xxs-12); font-weight: 400; border: ${STROKE} currentColor; } /* dsw-raw 原型 .chip 刻度（原型 L126-127，注见上） */
.dswf-wb .dswf-status-chip[data-tone='outline'],
.dswf-wb .dswf-status-chip[data-tone='neutral'],
.dswf-wb .dswf-status-chip[data-tone='quiet'] { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); }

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
