import type { ReactNode } from 'react'

export interface BlockCardHeaderProps {
  readonly title: string
  readonly count?: number
  readonly trailing?: ReactNode
  readonly className?: string
  readonly anchor?: string
}

export function BlockCardHeader({
  title,
  count,
  trailing,
  className,
  anchor,
}: BlockCardHeaderProps): ReactNode {
  return (
    <div
      className={
        className === undefined
          ? 'dswf-block-head'
          : `dswf-block-head ${className}`
      }
      data-dswf-block-head={anchor}
    >
      <h3 className="dswf-block-head-title">
        {title}
        {count === undefined ? null : (
          <span className="dswf-block-head-count">{count} 条</span>
        )}
      </h3>
      {trailing === undefined ? null : (
        <div className="dswf-block-head-trailing">{trailing}</div>
      )}
    </div>
  )
}
