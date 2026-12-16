import { EmptyState } from '@dsh-forge/lib-ui'
import type { ReactNode } from 'react'

export function emptyListTitleOf(objectName: string): string {
  return `无匹配${objectName}——调整筛选或关键词`
}

export interface EmptyListProps {
  readonly objectName: string
  readonly onClearFilters?: () => void
  readonly anchor?: string
}

export function EmptyList({
  objectName,
  onClearFilters,
  anchor,
}: EmptyListProps): ReactNode {
  return (
    <div
      className="dswf-scroll-list is-empty"
      data-dswf-empty-list={anchor}
      data-dswf-scroll-list={anchor}
    >
      <EmptyState
        title={emptyListTitleOf(objectName)}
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
