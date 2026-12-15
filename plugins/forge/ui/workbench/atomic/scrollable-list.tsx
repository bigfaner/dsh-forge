import { useState } from 'react'
import type { ReactNode } from 'react'
import { EmptyState } from '@dsh-forge/lib-ui'

export const SCROLL_LIST_DEFAULT_PAGE_SIZE = 10

export function moreLabelOf(total: number, shown: number): string {
  return `展开更多（还有 ${total - shown} 条）`
}

export interface ScrollableListProps {
  readonly items: readonly ReactNode[]
  readonly className?: string
  readonly pageSize?: number
  readonly emptyTitle: string
  readonly emptyDescription?: string
  readonly onClearFilters?: () => void
  readonly anchor?: string
}

export function ScrollableList({
  items,
  className,
  pageSize = SCROLL_LIST_DEFAULT_PAGE_SIZE,
  emptyTitle,
  emptyDescription,
  onClearFilters,
  anchor,
}: ScrollableListProps): ReactNode {
  const [visible, setVisible] = useState(pageSize)
  const shown = Math.min(visible, items.length)
  const remaining = items.length - shown

  if (items.length === 0) {
    return (
      <div
        className={
          className === undefined
            ? 'dswf-scroll-list is-empty'
            : `dswf-scroll-list is-empty ${className}`
        }
        data-dswf-scroll-list={anchor}
      >
        <EmptyState
          title={emptyTitle}
          description={emptyDescription}
          action={
            onClearFilters === undefined ? undefined : (
              <button
                type="button"
                className="dswf-scroll-list-clear"
                data-dswf-clear-filters=""
                onClick={onClearFilters}
              >
                清除过滤
              </button>
            )
          }
        />
      </div>
    )
  }

  return (
    <div
      className={
        className === undefined
          ? 'dswf-scroll-list'
          : `dswf-scroll-list ${className}`
      }
      data-dswf-scroll-list={anchor}
    >
      <div className="dswf-scroll-list-body">{items.slice(0, shown)}</div>
      {remaining > 0 ? (
        <button
          type="button"
          className="dswf-scroll-list-more"
          data-dswf-expand-more=""
          onClick={() => setVisible(visible + pageSize)}
        >
          {moreLabelOf(items.length, shown)}
        </button>
      ) : null}
    </div>
  )
}
