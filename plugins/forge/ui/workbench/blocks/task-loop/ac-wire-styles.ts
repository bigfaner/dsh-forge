// AC 连线视图令牌样式（.dswf-wb 作用域 + 零裸值令牌纪律与 layout/styles.ts 同一；堆叠态祖先 data-dswf-arrange='stacked' 单列并隐藏连线与锚点——spec L113）。

const STROKE = '0.5px solid' // dsw-raw 官方 0.5px 描边语言（layout/styles.ts 同款）

export const AC_WIRE_CSS = `
.dswf-wb .dswf-acw { position: relative; display: grid; grid-template-columns: minmax(360px, 7fr) minmax(340px, 5fr); /* dsw-raw 原型 .map 两列刻度（原型 L467） */ column-gap: 56px; /* dsw-raw 原型列距 */ align-items: start; }
[data-dswf-arrange='stacked'] .dswf-wb .dswf-acw { grid-template-columns: minmax(0, 1fr); row-gap: 10px; /* dsw-raw 原型 .col 纵向间距 10px（原型 L472，官方无 10px 尺度令牌） */ }
.dswf-wb .dswf-acw-wires { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
[data-dswf-arrange='stacked'] .dswf-wb .dswf-acw-wires,
[data-dswf-arrange='stacked'] .dswf-wb .dswf-acw .dswf-acw-anchor { display: none; }

.dswf-wb .dswf-acw-goals { display: flex; flex-direction: column; gap: 10px; /* dsw-raw 原型 .col 纵向间距 10px（原型 L472，官方无 10px 尺度令牌） */ min-width: 0; }
.dswf-wb .dswf-acw-goal { border: ${STROKE} var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-2); box-shadow: var(--dsw-elevation-soft); min-width: 0; overflow: hidden; /* dsw-raw 原型 .goal-box（原型 L473） */ }
.dswf-wb .dswf-acw-goal-head { display: flex; align-items: center; gap: var(--dsw-radius-sm); width: 100%; padding: calc(var(--dsw-radius-sm) + 1px) var(--dsw-radius-md); /* dsw-raw 原型 .goal-title 9px 12px（原型 L476） */ border: none; border-bottom: ${STROKE} var(--dsw-alias-border-l1); /* dsw-raw 原型 .goal-title 下分隔（原型 L476） */ border-radius: 0; background: transparent; cursor: pointer; text-align: left; }
.dswf-wb .dswf-acw-goal-head:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dswf-wb .dswf-acw-goal-lead { flex: none; font: var(--dsw-font-xs-13); font-weight: 500; line-height: var(--dsw-font-s-14-line-height); /* dsw-raw 原型 .card-lb 行高继承 body 22px（原型 L479/L493） */ color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-acw-goal-label { flex: none; font: var(--dsw-font-xxs-12); line-height: var(--dsw-font-s-14-line-height); /* dsw-raw 原型 .gid 行高继承 body 22px（原型 L480） */ color: var(--dsw-alias-label-caption); font-family: var(--ds-font-family-code, monospace); /* dsw-raw 官方主题无等宽族令牌（layout/styles.ts 同款豁免） */ }
.dswf-wb .dswf-acw-goal-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xs-13); font-weight: 500; line-height: var(--dsw-font-s-14-line-height); /* dsw-raw 原型 .gnm 行高继承 body 22px（原型 L481） */ color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-acw-goal-caret { flex: none; color: var(--dsw-alias-label-secondary); line-height: var(--dsw-font-s-14-line-height); /* dsw-raw 原型 .tri 行高继承 body 22px（原型 L483） */ transition: transform 0.15s ease; }
.dswf-wb .dswf-acw-goal.is-collapsed .dswf-acw-goal-caret { transform: rotate(-90deg); }
.dswf-wb .dswf-acw-goal-head .dswf-acw-anchor { flex: none; }

.dswf-wb .dswf-acw-acs { display: flex; flex-direction: column; padding: var(--dsw-radius-xs) 0 var(--dsw-radius-sm); /* dsw-raw 原型 .goal-bd 4px 0 8px（原型 L475） */ }
.dswf-wb .dswf-acw-ac { display: flex; align-items: flex-start; gap: var(--dsw-radius-sm); margin: 0 var(--dsw-radius-xs); padding: calc(var(--dsw-radius-sm) - 1px) 26px calc(var(--dsw-radius-sm) - 1px) var(--dsw-radius-md); /* dsw-raw 原型 .ac-row 7px 26px 7px 12px（原型 L493，官方无 26px 尺度令牌——右缘留锚点位） */ border-radius: var(--dsw-radius-sm); box-sizing: border-box; min-height: calc(var(--dsw-font-xs-13-line-height) + var(--dsw-radius-sm) * 2 + 2px); /* dsw-raw 原型 .ac-row 行高 38px：内容 24px = .aid 行高 22px + margin-top 2px（原型 L493/496/500），文本行高 20px 不等于行高 */ }
.dswf-wb .dswf-acw-ac-id { flex: none; width: 26px; margin-top: 2px; font: var(--dsw-font-xxxs-11); line-height: var(--dsw-font-s-14-line-height); /* dsw-raw 原型 .aid 行高继承 body 22px（原型 L496，官方无 26px 尺度令牌） */ color: var(--dsw-alias-label-caption); font-family: var(--ds-font-family-code, monospace); /* dsw-raw 官方主题无等宽族令牌（layout/styles.ts 同款豁免） */ }
.dswf-wb .dswf-acw-ac-text { flex: 1 1 auto; min-width: 0; font: var(--dsw-font-xs-13); line-height: 20px; /* dsw-raw 原型 AC 行行高（原型 L493/500） */ color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-acw-ac-badges { display: inline-flex; gap: var(--dsw-radius-xs); margin-left: calc(var(--dsw-radius-xs) + 2px); vertical-align: 2px; /* dsw-raw 原型 .badges margin-left 6px（原型 L501） */ }
.dswf-wb .dswf-acw-ac-badges .dswf-status-chip { height: 18px; padding: 0 7px; font: var(--dsw-font-xxxs-11); /* dsw-raw 原型 AC 行徽标 chip mut 内联 h18/11px/7px（原型 L2702），行内徽标按原型刻度收敛以免判据行假换行 */ }

.dswf-wb .dswf-acw-anchor { flex: none; display: inline-block; width: 8px; height: 8px; /* dsw-raw 原型锚点圆点刻度（原型 L486） */ border-radius: 999px; background: var(--dsw-alias-label-caption); }

.dswf-wb .dswf-acw-tasks { display: flex; flex-direction: column; gap: 10px; /* dsw-raw 原型 .col 纵向间距 10px（原型 L472，官方无 10px 尺度令牌） */ min-width: 0; }
.dswf-wb .dswf-acw-task { display: flex; flex-direction: column; border: ${STROKE} var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-2); box-shadow: var(--dsw-elevation-soft); min-width: 0; }
.dswf-wb .dswf-acw-task-main { display: flex; align-items: center; gap: var(--dsw-radius-sm); width: 100%; padding: var(--dsw-radius-sm) var(--dsw-radius-md) var(--dsw-radius-sm) 24px; /* dsw-raw 原型 .tc-h 8px 12px 8px 24px（原型 L511，左 24px 留任务锚点位） */ border: none; border-radius: inherit; background: transparent; cursor: pointer; text-align: left; font: inherit; color: inherit; min-width: 0; }
.dswf-wb .dswf-acw-task-main:hover .dswf-acw-task-title { color: var(--dsw-alias-state-business-primary); }
.dswf-wb .dswf-acw-task-main:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }
.dswf-wb .dswf-acw-task-lead { flex: none; font: var(--dsw-font-xs-13); font-weight: 500; line-height: var(--dsw-font-s-14-line-height); /* dsw-raw 原型 .card-lb 行高继承 body 22px（原型 L479/L511） */ color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-acw-task-local { flex: none; font: var(--dsw-font-xxs-12); line-height: var(--dsw-font-s-14-line-height); /* dsw-raw 原型 .tc-id 行高继承 body 22px（原型 L512） */ color: var(--dsw-alias-label-caption); font-family: var(--ds-font-family-code, monospace); }
.dswf-wb .dswf-acw-task-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xs-13); font-weight: 500; line-height: var(--dsw-font-s-14-line-height); /* dsw-raw 原型 .tc-ti 行高继承 body 22px（原型 L513） */ color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-acw-task-count { flex: none; font: var(--dsw-font-xxxs-11); line-height: var(--dsw-font-s-14-line-height); /* dsw-raw 原型 .tc-acn 行高继承 body 22px（原型 L517） */ color: var(--dsw-alias-label-caption); }
.dswf-wb .dswf-acw-task-main .dswf-acw-anchor { flex: none; margin-left: calc(var(--dsw-radius-xs) / 2); }
.dswf-wb .dswf-acw-task-meta { display: flex; align-items: center; gap: var(--dsw-radius-sm); flex-wrap: wrap; padding: 0 var(--dsw-radius-md) var(--dsw-radius-sm) 24px; /* dsw-raw 原型 .tc-meta 0 12px 8px 24px（原型 L516） */ font: var(--dsw-font-xxxs-11); line-height: var(--dsw-font-s-14-line-height); /* dsw-raw 原型 .tc-meta 行高继承 body 22px（原型 L516）；置于 font 简写后不被复位 */ color: var(--dsw-alias-label-tertiary); }
.dswf-wb .dswf-acw-task-meta .is-muted { color: var(--dsw-alias-label-caption); }

.dswf-wb .dswf-acw-empty { border: ${STROKE} var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-2); padding: var(--dsw-radius-sm); font: var(--dsw-font-xs-13); color: var(--dsw-alias-label-secondary); display: flex; align-items: center; justify-content: center; min-height: calc(var(--dsw-font-m-18-line-height) * 3); }
`

export function ensureAcWireStyles(): void {
  if (typeof document === 'undefined') return
  if (document.querySelector('style[data-dswf-forge-ac-wire]') !== null) return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-ac-wire', '')
  style.textContent = AC_WIRE_CSS
  document.head.append(style)
}
