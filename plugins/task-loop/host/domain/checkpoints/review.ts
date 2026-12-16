import type Database from '@dsh-forge/lib-db'
import type {
  CheckpointReadDto,
  ReviewBugRow,
  ReviewCheckpointMark,
  ReviewFlowCounts,
  ReviewTimelineDto,
  ReviewTimelineEntry,
} from '@dsh-forge/lib-api/dto/forge'
import { computeMetrics } from './metrics.js'
import { CHECKPOINT_COLUMNS, type CheckpointMark } from './service.js'
import {
  createSettlementRepo,
  type SettlementRow,
} from '../../db/repositories/settlement-repo.js'
import { decodeJson } from '../../domain/tasks/json-decode.js'
import { z } from 'zod'

export function truncateToSecond(iso: string): string {
  const head = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})/.exec(iso)?.[1]
  return head === undefined ? iso : `${head}Z`
}

interface BlockClassificationDecoded {
  readonly kind: string
  readonly recurrenceOf?: string
}

interface ReviewEvidenceDecoded {
  readonly summary?: string
  readonly reason?: string
  readonly fields?: {
    readonly blockClassification?: BlockClassificationDecoded
  }
}

const BLOCK_CLASSIFICATION_SCHEMA: z.ZodType<BlockClassificationDecoded> =
  z.object({
    kind: z.string(),
    recurrenceOf: z.string().optional(),
  })

const REVIEW_EVIDENCE_SCHEMA: z.ZodType<ReviewEvidenceDecoded> = z.object({
  summary: z.string().optional(),
  reason: z.string().optional(),
  fields: z
    .object({
      blockClassification: BLOCK_CLASSIFICATION_SCHEMA.optional(),
    })
    .optional(),
})

interface ReviewEvidence {
  readonly summary?: string
  readonly reason?: string
  readonly rootCause?: string
}

function evidenceOf(raw: string | null): ReviewEvidence {
  if (raw === null) return {}
  const decoded = decodeJson(raw, REVIEW_EVIDENCE_SCHEMA)
  if (decoded === undefined) return {}
  return {
    ...(decoded.summary !== undefined ? { summary: decoded.summary } : {}),
    ...(decoded.reason !== undefined ? { reason: decoded.reason } : {}),
    ...(decoded.fields?.blockClassification !== undefined
      ? { rootCause: decoded.fields.blockClassification.kind }
      : {}),
  }
}

interface ContainerTaskRow {
  readonly id: string
  readonly slug: string
  readonly local_id: string
  readonly title: string
  readonly created_at: string
}

const TASK_COLUMNS = 'id, slug, local_id, title, created_at'

interface CheckpointStorageRow {
  readonly mark: CheckpointMark
  readonly wave_seq: number | null
  readonly created_at: string
  readonly base_commit_hash: string
  readonly tasks_total: number
  readonly commits_total: number
  readonly fixes_total: number
  readonly evidence_debts_total: number
}

export function reviewBugsOf(
  bugs: readonly ReviewBugRow[],
  containerTaskIds: ReadonlySet<string>,
): ReviewBugRow[] {
  return bugs.filter(
    (b) => b.sourceTaskId !== undefined && containerTaskIds.has(b.sourceTaskId),
  )
}

export interface ReviewReadDeps {
  readonly db: Database.Database
}

export interface ReviewReadFace {
  readonly timeline: (input: {
    readonly projectKey: string
    readonly slug: string
    readonly bugs: readonly ReviewBugRow[]
  }) => ReviewTimelineDto
  readonly checkpointRead: (input: {
    readonly projectKey: string
    readonly slug: string
    readonly bugs: readonly ReviewBugRow[]
  }) => CheckpointReadDto
}

function settlementEntryOf(
  row: SettlementRow,
  tasksById: ReadonlyMap<string, ContainerTaskRow>,
): ReviewTimelineEntry {
  const task = tasksById.get(row.task_id)
  const evidence = evidenceOf(row.evidence_json)
  const base = {
    at: truncateToSecond(row.created_at),
    taskId: row.task_id,
    slug: task?.slug ?? '',
    localId: task?.local_id ?? '',
    title: task?.title ?? '',
    result: row.result,
  }
  if (row.result === 'blocked') {
    return {
      kind: 'settlement',
      ...base,
      result: 'blocked',
      ...(evidence.reason !== undefined
        ? { blockedReason: evidence.reason }
        : {}),
      ...(evidence.rootCause !== undefined
        ? { rootCause: evidence.rootCause }
        : {}),
    }
  }
  return {
    kind: 'settlement',
    ...base,
    result: 'success',
    ...(evidence.summary !== undefined ? { summary: evidence.summary } : {}),
  }
}

export function mergeReviewTimeline(
  entries: readonly ReviewTimelineEntry[],
): ReviewTimelineEntry[] {
  const sorted = [...entries].sort((a, b) =>
    a.at < b.at ? -1 : a.at > b.at ? 1 : 0,
  )
  const merged: ReviewTimelineEntry[] = []
  const createdIndexBySecond = new Map<string, number>()
  for (const entry of sorted) {
    if (entry.kind !== 'task-created') {
      merged.push(entry)
      continue
    }
    const existingIndex = createdIndexBySecond.get(entry.at)
    if (existingIndex === undefined) {
      createdIndexBySecond.set(entry.at, merged.length)
      merged.push(entry)
      continue
    }
    const existing = merged[existingIndex]
    if (existing === undefined || existing.kind !== 'task-created') continue
    const seen = new Set(existing.tasks.map((t) => t.taskId))
    const additions = entry.tasks.filter((t) => !seen.has(t.taskId))
    merged[existingIndex] = {
      kind: 'task-created',
      at: existing.at,
      tasks: [...existing.tasks, ...additions],
    }
  }
  return merged
}

function marksOf(
  rows: readonly CheckpointStorageRow[],
): ReviewCheckpointMark[] {
  return rows.map((r) => ({
    mark: r.mark,
    ...(r.wave_seq !== null ? { waveSeq: r.wave_seq } : {}),
    createdAt: truncateToSecond(r.created_at),
    baseCommitHash: r.base_commit_hash,
    tasksTotal: r.tasks_total,
    commitsTotal: r.commits_total,
    fixesTotal: r.fixes_total,
    evidenceDebtsTotal: r.evidence_debts_total,
  }))
}

function countsOf(
  taskCount: number,
  settlements: readonly SettlementRow[],
  bugCount: number,
): ReviewFlowCounts {
  return {
    tasks: taskCount,
    settled: new Set(settlements.map((s) => s.task_id)).size,
    blocked: settlements.filter((s) => s.result === 'blocked').length,
    bugs: bugCount,
  }
}

export function createReviewReadFace(deps: ReviewReadDeps): ReviewReadFace {
  const { db } = deps

  const containerTasks = (
    projectKey: string,
    slug: string,
  ): ContainerTaskRow[] =>
    db
      .prepare<
        [string, string],
        ContainerTaskRow
      >(`SELECT ${TASK_COLUMNS} FROM task_tasks WHERE project_key = ? AND slug = ? ORDER BY created_at, local_id, id`)
      .all(projectKey, slug)

  const checkpointRows = (
    projectKey: string,
    slug: string,
  ): CheckpointStorageRow[] =>
    db
      .prepare<[string, string], CheckpointStorageRow>(
        `SELECT ${CHECKPOINT_COLUMNS} FROM task_checkpoints
         WHERE project_key = ? AND slug = ? ORDER BY created_at, id`,
      )
      .all(projectKey, slug)

  const buildEntries = (
    projectKey: string,
    slug: string,
    bugs: readonly ReviewBugRow[],
  ): ReviewTimelineEntry[] => {
    const tasks = containerTasks(projectKey, slug)
    const tasksById = new Map(tasks.map((t) => [t.id, t]))
    const checkpointEntries: ReviewTimelineEntry[] = checkpointRows(
      projectKey,
      slug,
    ).map((r) => ({
      kind: 'checkpoint',
      at: truncateToSecond(r.created_at),
      mark: r.mark,
      ...(r.wave_seq !== null ? { waveSeq: r.wave_seq } : {}),
      baseCommitHash: r.base_commit_hash,
      tasksTotal: r.tasks_total,
      commitsTotal: r.commits_total,
      fixesTotal: r.fixes_total,
      evidenceDebtsTotal: r.evidence_debts_total,
    }))
    const settlementEntries = createSettlementRepo(db)
      .listByContainer(projectKey, slug)
      .map((s) => settlementEntryOf(s, tasksById))
    const createdEntries: ReviewTimelineEntry[] = tasks.map((t) => ({
      kind: 'task-created',
      at: truncateToSecond(t.created_at),
      tasks: [
        { taskId: t.id, slug: t.slug, localId: t.local_id, title: t.title },
      ],
    }))
    const containerTaskIds = new Set(tasks.map((t) => t.id))
    const bugEntries: ReviewTimelineEntry[] = reviewBugsOf(
      bugs,
      containerTaskIds,
    ).map((b) => ({
      kind: 'bug',
      at: truncateToSecond(b.createdAt),
      bugId: b.bugId,
      summary: b.summary,
      status: b.bugStatus,
      ...(b.errorType !== undefined ? { errorType: b.errorType } : {}),
      ...(b.recurrenceOf !== undefined ? { recurrenceOf: b.recurrenceOf } : {}),
    }))
    return [
      ...checkpointEntries,
      ...settlementEntries,
      ...createdEntries,
      ...bugEntries,
    ]
  }

  return {
    timeline: ({ projectKey, slug, bugs }) => ({
      entries: mergeReviewTimeline(buildEntries(projectKey, slug, bugs)),
    }),
    checkpointRead: ({ projectKey, slug, bugs }) => {
      const tasks = containerTasks(projectKey, slug)
      const bugsInContainer = reviewBugsOf(
        bugs,
        new Set(tasks.map((t) => t.id)),
      )
      return {
        marks: marksOf(checkpointRows(projectKey, slug)),
        metrics: computeMetrics(db, { projectKey, slug }),
        counts: countsOf(
          tasks.length,
          createSettlementRepo(db).listByContainer(projectKey, slug),
          bugsInContainer.length,
        ),
      }
    },
  }
}
