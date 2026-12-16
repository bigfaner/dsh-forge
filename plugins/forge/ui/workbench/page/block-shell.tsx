import type { ReactElement, ReactNode } from 'react'

const BLOCK_SHELL_CSS = `
.dswf-wb .dswf-blk-shell { position: relative; display: flex; flex-direction: column; min-height: 0; flex: 1 1 auto; }
.dswf-wb .dswf-blk-load { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: color-mix(in srgb, var(--dsw-alias-bg-base) 60%, transparent); font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-secondary); z-index: 2; pointer-events: none; }
.dswf-wb .dswf-blk-unavail { flex: 1 1 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 18px 14px; font: var(--dsw-font-xs-13); color: var(--dsw-alias-label-caption); }
.dswf-wb .dswf-blk-retry { height: 22px; padding: 0 10px; border-radius: 999px; border: 0.5px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dswf-wb .dswf-blk-retry:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-target-flash { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: -2px; border-radius: var(--dsw-radius-sm); transition: outline-color 0.6s ease; }
`

export function ensureBlockShellStyles(): void {
  if (typeof document === 'undefined') return
  if (document.querySelector('style[data-dswf-forge-block-shell]') !== null)
    return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-block-shell', '')
  style.textContent = BLOCK_SHELL_CSS
  document.head.append(style)
}

function LoadingOverlay(): ReactElement {
  return (
    <div className="dswf-blk-load" data-dswf-block-loading="">
      加载中…
    </div>
  )
}

export function BlockUnavailable(props: {
  readonly title: string
  readonly onRetry?: () => void
}): ReactElement {
  return (
    <div className="dswf-blk-unavail" data-dswf-block-unavailable={props.title}>
      <span>{props.title}暂不可用</span>
      {props.onRetry === undefined ? null : (
        <button
          type="button"
          className="dswf-blk-retry"
          data-dswf-block-retry={props.title}
          onClick={props.onRetry}
        >
          重试
        </button>
      )}
    </div>
  )
}

export function BlockShell(props: {
  readonly loading: boolean
  readonly unavailable: boolean
  readonly title: string
  readonly onRetry?: () => void
  readonly children: ReactNode
}): ReactElement {
  ensureBlockShellStyles()
  if (props.unavailable) {
    return <BlockUnavailable title={props.title} onRetry={props.onRetry} />
  }
  return (
    <div className="dswf-blk-shell" data-dswf-block-shell={props.title}>
      {props.children}
      {props.loading ? <LoadingOverlay /> : null}
    </div>
  )
}

const FLASH_MS = 1200

export function scrollContainerOf(el: Element | null): HTMLElement | null {
  let current: Element | null = el
  while (current !== null) {
    if (current.classList.contains('dswf-wb-scroll')) {
      return current instanceof HTMLElement ? current : null
    }
    current = current.parentElement
  }
  return null
}

export function scrollToAnchor(
  container: HTMLElement | null,
  anchor: string,
): boolean {
  if (container === null) return false
  const escaped = CSS.escape(anchor)
  let target =
    container.querySelector(`[data-dswf-acw-ac="${escaped}"]`) ??
    container.querySelector(`[data-dswf-acw-task="${escaped}"]`)
  if (target === null) return false
  const goal = target.closest('.dswf-acw-goal.is-collapsed')
  if (goal !== null) {
    const head = goal.querySelector('[data-dswf-acw-goal-head]')
    if (head instanceof HTMLElement) head.click()
    target =
      container.querySelector(`[data-dswf-acw-ac="${escaped}"]`) ??
      container.querySelector(`[data-dswf-acw-task="${escaped}"]`)
    if (target === null) return false
  }
  target.scrollIntoView({ block: 'center' })
  if (target instanceof HTMLElement) {
    target.classList.add('dswf-target-flash')
    window.setTimeout(() => {
      target.classList.remove('dswf-target-flash')
    }, FLASH_MS)
  }
  return true
}

export function captureScroll(container: HTMLElement | null): number {
  return container?.scrollTop ?? 0
}

export function restoreScroll(
  container: HTMLElement | null,
  scrollTop: number,
): void {
  if (container !== null) container.scrollTop = scrollTop
}

export const TARGET_FLASH_MS = FLASH_MS
