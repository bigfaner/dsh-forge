import type { ReactElement } from 'react'

const BLOCK_LOADING_CSS = `
.dswf-wb .dswf-blk-load { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: color-mix(in srgb, var(--dsw-alias-bg-base) 60%, transparent); font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-secondary); z-index: 2; pointer-events: none; }
`

function ensureBlockLoadingStyles(): void {
  if (typeof document === 'undefined') return
  if (document.querySelector('style[data-dswf-forge-block-loading]') !== null)
    return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-block-loading', '')
  style.textContent = BLOCK_LOADING_CSS
  document.head.append(style)
}

export function BlockLoadingOverlay(): ReactElement {
  ensureBlockLoadingStyles()
  return (
    <div className="dswf-blk-load" data-dswf-block-loading="">
      加载中…
    </div>
  )
}
