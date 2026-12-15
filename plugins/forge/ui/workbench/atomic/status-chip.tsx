import { Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactNode } from 'react'
import { chipTagTone, type WorkbenchStatusTone } from './status-tone.js'

export interface StatusChipProps {
  readonly status: WorkbenchStatusTone
  readonly label: string
  readonly onClick?: () => void
  readonly className?: string
}

export function StatusChip({
  status,
  label,
  onClick,
  className,
}: StatusChipProps): ReactNode {
  const cls = className === undefined ? undefined : className
  const tag = (
    <Tag tone={chipTagTone(status)} className="dswf-status-chip">
      {label}
    </Tag>
  )
  if (onClick === undefined) {
    return <span className={cls}>{tag}</span>
  }
  return (
    <button
      type="button"
      className={
        cls === undefined
          ? 'dswf-status-chip-btn'
          : `dswf-status-chip-btn ${cls}`
      }
      data-dswf-status-chip={status}
      onClick={onClick}
    >
      {tag}
    </button>
  )
}
