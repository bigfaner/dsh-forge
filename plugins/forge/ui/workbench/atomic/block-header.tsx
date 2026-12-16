import type { ReactNode } from 'react'

export interface BlockCardHeaderFiltered {
  readonly hit: number
  readonly total: number
}

export interface BlockCardHeaderProps {
  readonly title: string
  readonly count?: number
  readonly filtered?: BlockCardHeaderFiltered
  readonly trailing?: ReactNode
  readonly className?: string
  readonly anchor?: string
}

export function blockCardCountText(
  count: number | undefined,
  filtered: BlockCardHeaderFiltered | undefined,
): string | undefined {
  if (filtered !== undefined) return `${filtered.hit} / ${filtered.total} 条`
  return count === undefined ? undefined : `${count} 条`
}

export function BlockCardHeader({
  title,
  count,
  filtered,
  trailing,
  className,
  anchor,
}: BlockCardHeaderProps): ReactNode {
  const countText = blockCardCountText(count, filtered)
  return (
    <div
      className={
        className === undefined
          ? 'dswf-block-head'
          : `dswf-block-head ${className}`
      }
      data-dswf-block-head={anchor}
      data-dswf-block-head-filtered={filtered === undefined ? undefined : ''}
    >
      <h3 className="dswf-block-head-title">
        {title}
        {countText === undefined ? null : (
          <span className="dswf-block-head-count" data-dswf-block-head-count="">
            {countText}
          </span>
        )}
      </h3>
      {trailing === undefined ? null : (
        <div className="dswf-block-head-trailing">{trailing}</div>
      )}
    </div>
  )
}
