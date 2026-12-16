// 官方 Modal 卡面之外的宽档与焦点壳样式；官方 portal 在 document.body（裁剪容器外），类用独立 .dswf-ovl 前缀；宽档 = 原型 1120/720/520 上限，按官方卡面 padding box（100%）收口。

export const DETAIL_CSS = `
.dswf-ovl.dswf-ovl-wide { width: min(1120px, 100%); }
.dswf-ovl.dswf-ovl-regular { width: min(720px, 100%); }
.dswf-ovl.dswf-ovl-compact { width: min(520px, 100%); }
.dswf-ovl-focus { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.dswf-ovl:focus-visible { outline: none; }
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
