import { statusesOf } from '../../atomic/status-enum.js'
import type { WorkbenchStatusTone } from '../../atomic/status-tone.js'
import type { BugStatusValue } from '../../atomic/status-enum.js'

export function bugToneOf(status: string): WorkbenchStatusTone {
  return statusesOf('bug').find((e) => e.value === status)?.tone ?? 'neutral'
}

export function bugStatusLabelOf(status: string): string {
  return statusesOf('bug').find((e) => e.value === status)?.label ?? status
}

export function recurrenceBadgeText(recurrenceCount: number): string {
  return `复发 ${recurrenceCount} 次`
}

export function recurrenceBadgeTone(unclosedCount: number): 'err' | 'mut' {
  return unclosedCount > 0 ? 'err' : 'mut'
}

export function locatorWordOf(chainIndex: number): string {
  return chainIndex === 0 ? '链根' : `复发${chainIndex}`
}

export interface BugFilterState {
  readonly statuses: readonly BugStatusValue[]
  readonly keyword: string
  readonly source: string
  readonly errorType: string
}

export function bugFilterActive(f: BugFilterState): boolean {
  return (
    f.statuses.length > 0 ||
    f.keyword.trim() !== '' ||
    f.source !== '' ||
    f.errorType !== ''
  )
}

export function errorTypeChipText(
  errorType: string | null | undefined,
): string | null {
  const text = (errorType ?? '').trim()
  return text === '' ? null : text
}

export function hasMoreChains(returnedCount: number, total: number): boolean {
  return returnedCount > 0 && returnedCount < total
}
