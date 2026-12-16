// AC 连线交互层：悬停/点击任一端高亮对应连线与对端、其余变淡；端点实体经 data-dswf-acw-ac / data-dswf-acw-task 锚指认。
import type { ReactElement } from 'react'
import type { WireLink } from './ac-wire-geometry.js'

export type { AcWireVariant } from '../../ports/ac-wire-view-types.js'

export interface AcWireEndpoint {
  readonly kind: 'ac' | 'task'
  readonly key: string
}

export interface AcWireHighlight {
  readonly acKeys: ReadonlySet<string>
  readonly taskKeys: ReadonlySet<string>
  readonly edges: ReadonlySet<string>
}

export function edgeKeyOf(acKey: string, taskKey: string): string {
  return `${acKey}\u0000${taskKey}`
}

/** 由端点推导高亮集合：对应连线 = 该端的全部边；对端 = 这些边的另一端实体。 */
export function highlightOf(
  endpoint: AcWireEndpoint,
  edges: readonly { readonly acKey: string; readonly taskKey: string }[],
): AcWireHighlight {
  const acKeys = new Set<string>()
  const taskKeys = new Set<string>()
  const edgeKeys = new Set<string>()
  for (const edge of edges) {
    const hit =
      endpoint.kind === 'ac'
        ? edge.acKey === endpoint.key
        : edge.taskKey === endpoint.key
    if (!hit) continue
    acKeys.add(edge.acKey)
    taskKeys.add(edge.taskKey)
    edgeKeys.add(edgeKeyOf(edge.acKey, edge.taskKey))
  }
  return { acKeys, taskKeys, edges: edgeKeys }
}

export const AC_LINKS_CSS = `
.dswf-wb .dswf-acw-wires path { stroke: var(--dsw-alias-label-tertiary); stroke-width: 1; transition: opacity 0.12s ease; }
.dswf-wb .dswf-acw.has-active .dswf-acw-wires path:not(.is-active) { opacity: 0.25; /* dsw-raw 原型详情页 dim 透明度（原型 L471） */ }
.dswf-wb .dswf-acw.has-active[data-dswf-acw-variant='modal'] .dswf-acw-wires path:not(.is-active) { opacity: 0.22; /* dsw-raw 原型任务弹窗 dim 透明度（原型 L591-594） */ }
.dswf-wb .dswf-acw[data-dswf-acw-variant='detail'] .dswf-acw-wires path.is-active { stroke: var(--dsw-alias-label-secondary); }
.dswf-wb .dswf-acw[data-dswf-acw-variant='modal'] .dswf-acw-wires path.is-active { stroke: var(--dsw-alias-state-business-primary); stroke-width: 1.4; }
.dswf-wb .dswf-acw .dswf-acw-ac.is-active,
.dswf-wb .dswf-acw .dswf-acw-ac.is-peer { background: var(--dsw-alias-interactive-bg-hover); border-radius: var(--dsw-radius-xs); }
.dswf-wb .dswf-acw .dswf-acw-task.is-active,
.dswf-wb .dswf-acw .dswf-acw-task.is-peer { border-color: var(--dsw-alias-state-business-primary); }
`

export function ensureAcWireLinkStyles(): void {
  if (typeof document === 'undefined') return
  if (document.querySelector('style[data-dswf-forge-ac-wire-links]') !== null)
    return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-ac-wire-links', '')
  style.textContent = AC_LINKS_CSS
  document.head.append(style)
}

/** 交互连线层：高亮边 is-active，其余在高亮态下整体变淡。 */
export function AcWireLinksLayer(props: {
  readonly links: readonly WireLink[]
  readonly highlight?: AcWireHighlight
}): ReactElement {
  const { links, highlight } = props
  return (
    <svg className="dswf-acw-wires" aria-hidden="true">
      {links.map((link) => {
        const active =
          highlight !== undefined &&
          highlight.edges.has(edgeKeyOf(link.acKey, link.taskKey))
        return (
          <path
            key={edgeKeyOf(link.acKey, link.taskKey)}
            className={active ? 'dswf-acw-wire is-active' : 'dswf-acw-wire'}
            d={link.d}
            fill="none"
          />
        )
      })}
    </svg>
  )
}
