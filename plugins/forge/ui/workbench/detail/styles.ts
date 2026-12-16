// 官方 Modal 卡面之外的宽档与焦点壳样式；官方 portal 在 document.body（裁剪容器外），类用独立 .dswf-ovl 前缀；宽档 = 原型 1120/720/520 上限，按官方卡面 padding box（100%）收口。

export const DETAIL_CSS = `
.dswf-ovl.dswf-ovl-wide { width: min(1120px, 100%); }
.dswf-ovl.dswf-ovl-regular { width: min(720px, 100%); }
.dswf-ovl.dswf-ovl-compact { width: min(520px, 100%); }
.dswf-ovl-focus { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.dswf-ovl:focus-visible { outline: none; }
/* 浮层小节与键值行（原型 .ovl-sec/.ovl-kv，原型 L369-373） */
.dswf-ovl-sec { border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-layer-2); padding: 8px 10px; font: var(--dsw-font-xxs-12); line-height: 19px; color: var(--dsw-alias-label-primary); }
.dswf-ovl-sec-t { display: block; font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-caption); margin-bottom: 4px; }
.dswf-ovl-kv { display: flex; gap: 8px; font: var(--dsw-font-xxs-12); line-height: 19px; color: var(--dsw-alias-label-primary); }
.dswf-ovl-kv-k { flex: none; width: 92px; /* dsw-raw 原型键列定宽（原型 L372） */ color: var(--dsw-alias-label-caption); }
.dswf-ovl-kv-v { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.dswf-ovl-mono { font-family: var(--ds-font-family-code, monospace); /* dsw-raw 官方主题无等宽族令牌（layout/styles.ts 同款豁免） */ }
.dswf-ovl-warn { color: var(--dsw-alias-state-warn-primary); }
.dswf-ovl-recflag { display: inline-flex; align-items: center; gap: 4px; margin-left: 6px; font-size: var(--dsw-font-xxxs-11-font-size); color: var(--dsw-alias-state-error-primary); }
.dswf-ovl-recflag i { width: 6px; height: 6px; border-radius: 999px; background: var(--dsw-alias-state-error-primary); }
.dswf-ovl-chain-row { overflow-wrap: anywhere; }
.dswf-ovl-bugd { position: static; height: auto; min-height: 0; background: transparent; display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; }
`

export function ensureWorkbenchDetailStyles(): void {
  if (typeof document === 'undefined') return // 无 DOM 求值环境静默跳过
  if (
    document.querySelector('style[data-dswf-forge-workbench-detail]') !== null
  )
    return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-workbench-detail', '')
  style.textContent = DETAIL_CSS
  document.head.append(style)
}
