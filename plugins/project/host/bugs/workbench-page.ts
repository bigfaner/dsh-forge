import type {
  BugCard,
  BugStatus,
  BugWorkbenchPage,
  BugWorkbenchQuery,
  BugChainRow,
  BugSourceOption,
} from '@dsh-forge/lib-api/dto/bugs'
import type { BugsServiceDeps } from './service.js'
import type { BugRow } from '../db/row-types.js'
import { bugSearchKeys } from './service-verbs.js'
import {
  projectBug,
  projectBugSummary,
  recurrenceChainsOf,
} from './recurrence.js'

export const BUG_WORKBENCH_STATUS_ORDER: readonly BugStatus[] = [
  'open',
  'unresolved',
  'fixed',
  'closed',
]

const statusRank = (s: BugStatus): number =>
  BUG_WORKBENCH_STATUS_ORDER.indexOf(s)

const isUnclosed = (s: BugStatus): boolean => s === 'open' || s === 'unresolved'

export function chainGroupsOf(rows: readonly BugRow[]): string[][] {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const groups = new Map<string, string[]>()
  for (const chain of recurrenceChainsOf(rows).values()) {
    const rootId = chain[0]!
    if (!groups.has(rootId)) groups.set(rootId, chain)
  }
  const covered = new Set<string>()
  for (const chain of groups.values()) {
    for (const id of chain) covered.add(id)
  }
  for (const r of rows) {
    if (!covered.has(r.id)) groups.set(r.id, [r.id])
  }
  const timeAsc = (a: BugRow, b: BugRow): number =>
    a.createdAt === b.createdAt
      ? a.id < b.id
        ? -1
        : 1
      : a.createdAt < b.createdAt
        ? -1
        : 1
  return [...groups.values()].map((ids) =>
    ids
      .map((id) => byId.get(id)!)
      .sort(timeAsc)
      .map((r) => r.id),
  )
}

interface WorkbenchFilter {
  readonly search?: string
  readonly status?: readonly BugStatus[]
  readonly errorType?: string
  readonly source?: string
}

export function bugWorkbenchMatches(
  card: BugCard,
  f: WorkbenchFilter,
): boolean {
  if (f.status !== undefined && f.status.length > 0) {
    if (!f.status.includes(card.bugStatus)) return false
  }
  const q = (f.search ?? '').trim().toLowerCase()
  if (q !== '' && !bugSearchKeys(card).some((h) => h.toLowerCase().includes(q)))
    return false
  if (f.errorType !== undefined && f.errorType !== '') {
    if ((card.errorType ?? '') !== f.errorType) return false
  }
  if (f.source !== undefined && f.source !== '') {
    if ((card.sourceTaskId ?? '') !== f.source) return false
  }
  return true
}

export interface BugWorkbenchReadCtx {
  readonly deps: BugsServiceDeps
  readonly keyOf: (projectId: string) => Promise<string>
}

type RowGroups = readonly (readonly string[])[]

function chainRowOf(
  ids: readonly string[],
  byId: Map<string, BugRow>,
): BugChainRow {
  const members = ids.map((id) => byId.get(id)!)
  const root = members[0]!
  return {
    root: projectBugSummary(root),
    chain: members.map(projectBugSummary),
    recurrenceCount: members.length - 1,
    unclosedCount: members.filter((m) => isUnclosed(m.bugStatus)).length,
    ...(root.sourceTaskId !== null ? { source: root.sourceTaskId } : {}),
  }
}

function sortChainGroups(
  groups: RowGroups,
  byId: Map<string, BugRow>,
): (readonly string[])[] {
  return [...groups].sort((a, b) => {
    const ra = byId.get(a[0]!)!
    const rb = byId.get(b[0]!)!
    const diff = statusRank(ra.bugStatus) - statusRank(rb.bugStatus)
    if (diff !== 0) return diff
    const rec = b.length - a.length
    if (rec !== 0) return rec
    if (ra.createdAt !== rb.createdAt)
      return ra.createdAt < rb.createdAt ? 1 : -1
    return ra.id < rb.id ? -1 : ra.id > rb.id ? 1 : 0
  })
}

function recurrenceChainPanel(
  groups: RowGroups,
  byId: Map<string, BugRow>,
): BugWorkbenchPage['stats']['recurrenceChains'] {
  return groups
    .filter((ids) => ids.length > 1)
    .map((ids) => {
      const members = ids.map((id) => byId.get(id)!)
      return {
        rootBugId: members[0]!.id,
        summary: members[0]!.summary,
        recurrenceCount: members.length - 1,
        unclosedCount: members.filter((m) => isUnclosed(m.bugStatus)).length,
      }
    })
    .filter((c) => c.unclosedCount > 0)
    .sort((a, b) =>
      a.recurrenceCount === b.recurrenceCount
        ? a.rootBugId < b.rootBugId
          ? -1
          : 1
        : b.recurrenceCount - a.recurrenceCount,
    )
}

function errorTypePanel(
  unclosedRows: readonly BugRow[],
): BugWorkbenchPage['stats']['errorTypes'] {
  const counts = new Map<string, number>()
  for (const m of unclosedRows) {
    const t = (m.errorType ?? '').trim()
    if (t === '') continue
    counts.set(t, (counts.get(t) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([errorType, count]) => ({ errorType, count }))
    .sort((a, b) =>
      a.count === b.count
        ? a.errorType < b.errorType
          ? -1
          : 1
        : b.count - a.count,
    )
}

function sourceOptionsOf(rows: readonly BugRow[]): BugSourceOption[] {
  const counts = new Map<string, number>()
  for (const r of rows) {
    if (r.sourceTaskId === null) continue
    counts.set(r.sourceTaskId, (counts.get(r.sourceTaskId) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([source, count]) => ({ source, count }))
    .sort((a, b) =>
      a.count === b.count ? (a.source < b.source ? -1 : 1) : b.count - a.count,
    )
}

export async function bugWorkbenchPageStep(
  ctx: BugWorkbenchReadCtx,
  q: BugWorkbenchQuery,
): Promise<BugWorkbenchPage> {
  const key = await ctx.keyOf(q.projectId)
  const rows = ctx.deps.bugs.listByProject(key)
  const byId = new Map(rows.map((r) => [r.id, r]))
  const filter: WorkbenchFilter = {
    search: q.search,
    status: q.status,
    errorType: q.errorType,
    source: q.source,
  }
  const matches = (id: string): boolean =>
    bugWorkbenchMatches(projectBug(byId.get(id)!), filter)
  const groups = chainGroupsOf(rows)
  const selected = groups.filter((ids) => ids.some(matches))
  const offset = Math.max(q.offset ?? 0, 0)
  const pageIds = sortChainGroups(groups, byId)
    .filter((ids) => ids.some(matches))
    .slice(
      offset,
      q.limit === undefined ? undefined : offset + Math.max(q.limit, 0),
    )
  const matchedRows = selected
    .flatMap((ids) => ids)
    .filter(matches)
    .map((id) => byId.get(id)!)
  const unclosedRows = matchedRows.filter((m) => isUnclosed(m.bugStatus))
  const multiMemberIds = new Set(
    selected.filter((ids) => ids.length > 1).flatMap((ids) => ids),
  )
  return {
    total: selected.length,
    unfilteredTotal: groups.length,
    rows: pageIds.map((ids) => chainRowOf(ids, byId)),
    sourceOptions: sourceOptionsOf(rows),
    stats: {
      recurrenceChains: recurrenceChainPanel(selected, byId),
      pending: {
        unclosed: unclosedRows.length,
        open: matchedRows.filter((m) => m.bugStatus === 'open').length,
        unresolved: matchedRows.filter((m) => m.bugStatus === 'unresolved')
          .length,
        recurrenceUnclosed: unclosedRows.filter((m) => multiMemberIds.has(m.id))
          .length,
      },
      errorTypes: errorTypePanel(unclosedRows),
    },
  }
}
