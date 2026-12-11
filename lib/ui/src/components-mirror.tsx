import {
  MarkdownText,
  type MarkdownLabels,
  type MarkdownPathImages,
  relativeTime,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactNode } from 'react'

export type MarkdownDocVariant = 'body' | 'compact'

export const DEFAULT_MARKDOWN_LABELS: MarkdownLabels = Object.freeze({
  code: Object.freeze({ copyLabel: '复制', copiedLabel: '已复制' }),
  footnotes: '脚注',
}) as MarkdownLabels

export const MD_PREVIEW_MARKDOWN_LABELS: MarkdownLabels = Object.freeze({
  code: Object.freeze({
    ...DEFAULT_MARKDOWN_LABELS.code,
    toolbarLabels: Object.freeze({
      codeLabel: '代码',
      wrapLabel: '换行',
      unwrapLabel: '不换行',
    }),
  }),
  footnotes: DEFAULT_MARKDOWN_LABELS.footnotes,
}) as MarkdownLabels

const FRONTMATTER_OPEN = /^---\r?\n/
const FRONTMATTER_CLOSE = /^(?:---|\.\.\.)\r?$/

export function stripMarkdownFrontmatter(text: string): string {
  if (!FRONTMATTER_OPEN.test(text)) return text
  const lines = text.split('\n')
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i] ?? ''
    if (FRONTMATTER_CLOSE.test(line)) {
      return lines
        .slice(i + 1)
        .join('\n')
        .replace(/^\r?\n/, '')
    }
  }
  return text
}

export interface MarkdownDocProps {
  readonly text: string
  readonly variant?: MarkdownDocVariant
  readonly className?: string
  readonly pathImages?: MarkdownPathImages
  readonly labels?: MarkdownLabels
  readonly streaming?: boolean
}

export function MarkdownDoc({
  text,
  variant = 'body',
  className,
  pathImages,
  labels,
  streaming,
}: MarkdownDocProps): ReactNode {
  const cls =
    className === undefined ? 'dswf-markdown' : `dswf-markdown ${className}`
  return (
    <div className={cls} data-dswf-markdown={variant}>
      <MarkdownText
        text={stripMarkdownFrontmatter(text)}
        labels={labels ?? DEFAULT_MARKDOWN_LABELS}
        variant={variant}
        {...(pathImages !== undefined ? { pathImages } : {})}
        {...(streaming !== undefined ? { streaming } : {})}
      />
    </div>
  )
}

export interface DswfIconProps {
  readonly size?: number
  readonly className?: string
}

export function IconFlameFillRegular({
  size = 13,
  className,
}: DswfIconProps): ReactNode {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="currentColor"
      fillRule="evenodd"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M8 8.6c-1.42 1.51-2.1 2.6-2.1 3.6 0 .99.83 1.8 1.77 1.8.94 0 1.77-.81 1.77-1.8 0-1-.68-2.09-1.44-3.6Z" />
      <path d="M8 1.33c1.6 2.45 4.25 4.41 4.25 7.11 0 2.63-1.97 4.56-4.25 4.56-2.28 0-4.25-1.93-4.25-4.56C3.75 5.74 6.4 3.78 8 1.33Z" />
    </svg>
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
