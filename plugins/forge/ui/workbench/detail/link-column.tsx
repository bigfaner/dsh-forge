import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'

export interface LinkColumnEdge {
  readonly leftKey: string
  readonly rightKey: string
}

export interface LinkColumnRow {
  readonly key: string
  readonly content: ReactNode
}

export interface LinkColumnProps {
  readonly leftRows: readonly LinkColumnRow[]
  readonly rightRows: readonly LinkColumnRow[]
  readonly edges: readonly LinkColumnEdge[]
}

export interface LinkWire {
  readonly leftKey: string
  readonly rightKey: string
  readonly d: string
}

const WIRE_START_GAP = 6
const WIRE_END_GAP = 6
const WIRE_MIN_CURVE = 24

export function measureLinkWires(
  container: HTMLElement,
  edges: readonly LinkColumnEdge[],
): LinkWire[] {
  const rect = container.getBoundingClientRect()
  const centerOf = (el: Element): { x: number; y: number } => {
    const r = el.getBoundingClientRect()
    return {
      x: r.left - rect.left + r.width / 2,
      y: r.top - rect.top + r.height / 2,
    }
  }
  const rowAt = (attr: string, key: string): Element | undefined => {
    const el = container.querySelector(
      `[data-dswf-lc-${attr}="${CSS.escape(key)}"]`,
    )
    return el ?? undefined
  }
  const startXOf = (row: Element): number => {
    const tail = row.querySelector('.dswf-lc-tail')
    const el = tail ?? row
    return el.getBoundingClientRect().right - rect.left + WIRE_START_GAP
  }
  const wires: LinkWire[] = []
  for (const edge of edges) {
    const left = rowAt('left', edge.leftKey)
    const right = rowAt('right', edge.rightKey)
    if (left === undefined || right === undefined) continue
    const x1 = startXOf(left)
    const y1 = centerOf(left).y
    const x2 = right.getBoundingClientRect().left - rect.left - WIRE_END_GAP
    const y2 = centerOf(right).y
    const c = Math.max(WIRE_MIN_CURVE, (x2 - x1) / 2)
    wires.push({
      leftKey: edge.leftKey,
      rightKey: edge.rightKey,
      d: `M ${x1} ${y1} C ${x1 + c} ${y1}, ${x2 - c} ${y2}, ${x2} ${y2}`,
    })
  }
  return wires
}

type LinkHover = {
  readonly kind: 'left' | 'right'
  readonly key: string
} | null

function hoveredKeyOf(
  target: EventTarget | null,
  attr: 'left' | 'right',
): string | null {
  if (!(target instanceof Element)) return null
  const row = target.closest(`[data-dswf-lc-${attr}]`)
  return row?.getAttribute(`data-dswf-lc-${attr}`) ?? null
}

export function LinkColumn(props: LinkColumnProps): ReactElement {
  const { leftRows, rightRows, edges } = props
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [wires, setWires] = useState<readonly LinkWire[]>([])
  const [hovered, setHovered] = useState<LinkHover>(null)
  useLayoutEffect(() => {
    const container = containerRef.current
    if (container === null) return
    const measure = (): void => {
      setWires(measureLinkWires(container, edges))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    return () => observer.disconnect()
  }, [edges])

  const highlight = useMemo(() => {
    if (hovered === null) return undefined
    const matched = edges.filter(
      (edge) =>
        (hovered.kind === 'left' && edge.leftKey === hovered.key) ||
        (hovered.kind === 'right' && edge.rightKey === hovered.key),
    )
    if (matched.length === 0) return undefined
    return {
      edges: matched,
      peerKeys: new Set(
        matched.map((edge) =>
          hovered.kind === 'left' ? edge.rightKey : edge.leftKey,
        ),
      ),
    }
  }, [hovered, edges])
  const hasActive = highlight !== undefined
  const rowClassOf = (kind: 'left' | 'right', key: string): string => {
    const classes = ['dswf-lc-row']
    if (hovered?.kind === kind && hovered.key === key) classes.push('is-active')
    if (highlight?.peerKeys.has(key) === true) classes.push('is-peer')
    return classes.join(' ')
  }
  const wireIsActive = (edge: LinkColumnEdge): boolean =>
    highlight?.edges.some(
      (matched) =>
        matched.leftKey === edge.leftKey && matched.rightKey === edge.rightKey,
    ) === true

  const renderRows = (
    kind: 'left' | 'right',
    rows: readonly LinkColumnRow[],
  ): ReactNode =>
    rows.map((row) => (
      <div
        key={row.key}
        className={rowClassOf(kind, row.key)}
        {...{ [`data-dswf-lc-${kind}`]: row.key }}
        onMouseOver={(event) => {
          const key = hoveredKeyOf(event.target, kind)
          if (!(hovered?.kind === kind && hovered.key === key)) {
            setHovered(key === null ? null : { kind, key })
          }
        }}
        onMouseLeave={() => setHovered(null)}
      >
        {row.content}
      </div>
    ))

  return (
    <div
      className={hasActive ? 'dswf-lc has-active' : 'dswf-lc'}
      data-dswf-lc=""
      ref={containerRef}
    >
      <svg className="dswf-lc-wires" aria-hidden="true">
        {wires.map((wire) => (
          <path
            key={`${wire.leftKey}→${wire.rightKey}`}
            className={
              wireIsActive({ leftKey: wire.leftKey, rightKey: wire.rightKey })
                ? 'is-active'
                : undefined
            }
            d={wire.d}
          />
        ))}
      </svg>
      <div className="dswf-lc-col" data-dswf-lc-cols="left">
        {renderRows('left', leftRows)}
      </div>
      <div className="dswf-lc-col dswf-lc-col-right" data-dswf-lc-cols="right">
        {renderRows('right', rightRows)}
      </div>
    </div>
  )
}

const LC_CSS = `
.dswf-lc { position: relative; display: grid; grid-template-columns: minmax(0, 10fr) minmax(0, 11fr); /* dsw-raw 原型 .am-map 两列刻度 */ column-gap: 64px; /* dsw-raw 原型 .am-map 列距 */ align-items: start; }
.dswf-lc-wires { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }
.dswf-lc-wires path { fill: none; stroke: var(--dsw-alias-label-tertiary); stroke-width: 1px; transition: opacity 0.15s var(--ds-ease-in-out), stroke 0.15s var(--ds-ease-in-out); }
.dswf-lc.has-active .dswf-lc-wires path:not(.is-active) { opacity: 0.25; }
.dswf-lc-wires path.is-active { stroke: var(--dsw-alias-state-business-primary); }
.dswf-lc-col { display: flex; flex-direction: column; min-width: 0; }
.dswf-lc-col-right { justify-content: space-evenly; }
.dswf-lc-row { position: relative; display: flex; align-items: center; gap: var(--dsw-radius-sm); min-height: 34px; /* dsw-raw 原型 .am-ac 行刻度 */ padding: var(--dsw-radius-xs) var(--dsw-radius-sm); border-radius: var(--dsw-radius-sm); }
.dswf-lc-row:hover, .dswf-lc-row.is-active, .dswf-lc-row.is-peer { background: var(--dsw-alias-interactive-bg-hover); }
.dswf-lc-aid { flex: none; font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-caption); font-family: var(--ds-font-family-code, monospace); /* dsw-raw 官方主题无等宽族令牌（layout/styles.ts 同款豁免） */ }
.dswf-lc-tail { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xs-13); line-height: 20px; /* dsw-raw 原型 AC 行行高 */ color: var(--dsw-alias-label-primary); }
.dswf-lc-ti { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xs-13); color: var(--dsw-alias-label-primary); }
.dswf-lc-slug { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-caption); font-family: var(--ds-font-family-code, monospace); }
.dswf-lc-meta { flex: none; font: var(--dsw-font-xxxs-11); color: var(--dsw-alias-label-tertiary); }
.dswf-lc-note { font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-caption); margin-top: var(--dsw-radius-xs); }
.dswf-lc-empty { border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-2); padding: var(--dsw-radius-sm); font: var(--dsw-font-xs-13); color: var(--dsw-alias-label-secondary); display: flex; align-items: center; justify-content: center; min-height: calc(var(--dsw-font-m-18-line-height) * 3); }
`

export function ensureLinkColumnStyles(): void {
  if (typeof document === 'undefined') return
  if (document.querySelector('style[data-dswf-forge-lc]') !== null) return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-lc', '')
  style.textContent = LC_CSS
  document.head.append(style)
}
