import {
  Tag,
  Tooltip,
  relativeTime,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactNode } from 'react'

export interface ErrorBarProps {
  readonly className: string
  readonly message: ReactNode
  readonly retryClassName: string
  readonly onRetry?: () => void
  readonly anchor?: string
  readonly retryAnchor?: string
  readonly textClassName?: string
  readonly detail?: string
}

export function ErrorBar({
  className,
  message,
  retryClassName,
  onRetry,
  anchor,
  retryAnchor,
  textClassName,
  detail,
}: ErrorBarProps): ReactNode {
  return (
    <div
      className={className}
      role="alert"
      {...(anchor === undefined ? {} : { [anchor]: '' })}
      {...(detail === undefined ? {} : { title: detail })}
    >
      <span className={textClassName}>{message}</span>
      {onRetry === undefined ? null : (
        <button
          type="button"
          className={retryClassName}
          {...(retryAnchor === undefined ? {} : { [retryAnchor]: '' })}
          onClick={onRetry}
        >
          重试
        </button>
      )}
    </div>
  )
}

export interface SkeletonRowsProps {
  readonly className: string
  readonly rowClassName: string
  readonly rows: number
  readonly anchor: string
}

export function SkeletonRows({
  className,
  rowClassName,
  rows,
  anchor,
}: SkeletonRowsProps): ReactNode {
  return (
    <div className={className} {...{ [anchor]: '' }} aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={rowClassName} />
      ))}
    </div>
  )
}

export interface StateChipProps {
  readonly status: string
  readonly className?: string
}

export function StateChip({ status, className }: StateChipProps): ReactNode {
  const cls =
    className === undefined ? 'dswf-state-chip' : `dswf-state-chip ${className}`
  return (
    <Tag tone="neutral" className={cls}>
      {status}
    </Tag>
  )
}

export interface EmptyStateProps {
  readonly title: string
  readonly description?: string
  readonly action?: ReactNode
  readonly className?: string
}

export function EmptyState({
  title,
  description,
  action,
  className,
}: EmptyStateProps): ReactNode {
  const cls = className === undefined ? 'dswf-empty' : `dswf-empty ${className}`
  return (
    <div className={cls} data-dswf-empty="">
      <p className="dswf-empty-title">{title}</p>
      {description !== undefined ? (
        <p className="dswf-empty-description">{description}</p>
      ) : null}
      {action !== undefined ? (
        <div className="dswf-empty-action">{action}</div>
      ) : null}
    </div>
  )
}

export type ModeChipMode = 'expedition' | 'blitz'

export const MODE_CHIP_LABELS: Readonly<Record<ModeChipMode, string>> = {
  expedition: '远征',
  blitz: '突击',
}

export const MODE_CHIP_UNMARKED_LABEL = '未标记'

export const MODE_CHIP_UNMARKED_TITLE = '扫描吸收的旧提案无溯源'

export const MODE_CHIP_OPEN_TITLE = '打开模式更改对话框（同 ⋯ 菜单唯一正门）'

export interface ModeChipProps {
  readonly mode: ModeChipMode | undefined
  readonly onOpenChangeMode?: () => void
  readonly className?: string
}

export function ModeChip({
  mode,
  onOpenChangeMode,
  className,
}: ModeChipProps): ReactNode {
  const unmarked = mode === undefined
  const clickable = !unmarked && onOpenChangeMode !== undefined
  const cls = ['dswf-mode-chip', unmarked ? 'is-unset' : '', className ?? '']
    .filter(Boolean)
    .join(' ')
  return (
    <Tooltip
      label={
        unmarked
          ? MODE_CHIP_UNMARKED_TITLE
          : clickable
            ? MODE_CHIP_OPEN_TITLE
            : `模式溯源：${MODE_CHIP_LABELS[mode]}`
      }
      portal
    >
      <span className="dswf-tipwrap">
        <button
          type="button"
          className={cls}
          data-dswf-mode-chip={mode ?? 'unmarked'}
          disabled={!clickable}
          onClick={clickable ? onOpenChangeMode : undefined}
        >
          {unmarked ? null : (
            <span
              className="dswf-mode-chip-dot"
              data-mode={mode}
              aria-hidden="true"
            />
          )}
          <span className="dswf-mode-chip-label">
            {unmarked ? MODE_CHIP_UNMARKED_LABEL : MODE_CHIP_LABELS[mode]}
          </span>
        </button>
      </span>
    </Tooltip>
  )
}

export function timeLabelZh(ts: number, now: number): string {
  const bucket = relativeTime(ts, now)
  switch (bucket.unit) {
    case 'now':
      return '刚刚'
    case 'minutes':
      return `${bucket.n} 分钟前`
    case 'hours':
      return `${bucket.n} 小时前`
    case 'days':
      return `${bucket.n} 天前`
    case 'months':
      return `${bucket.n} 个月前`
    case 'years':
      return `${bucket.n} 年前`
    default: {
      const exhaustive: never = bucket.unit
      throw new Error(`未知相对时间桶：${String(exhaustive)}`)
    }
  }
}

export function isoTimeLabelZh(iso: string, now: number): string {
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) return iso
  return timeLabelZh(ts, now)
}
