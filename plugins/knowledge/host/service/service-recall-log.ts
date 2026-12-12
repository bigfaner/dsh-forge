// 召回流写入（service.ts recall 方法族）：writeRecallLog 单事务原子写入（N 命中 N 行、
// 零命中单哨兵行）+ trigger_snap 单点截断 + query_json 快照键派生。
import { withImmediateTransaction } from '../storage/concurrency.js'
import type { RecallQuerySnapshot } from '@dsh-forge/lib-api/dto/knowledge'
import type { SearchQuery } from './types.js'
import type {
  RecallLogParams,
  RecallWriteVerb,
  ServiceContext,
} from './service-context.js'

export const TRIGGER_SNAP_MAX_CHARS = 2000
const TRIGGER_SNAP_MARKER = '…[trigger truncated]'

export function truncateTriggerSnap(text: string): string {
  if (text.length <= TRIGGER_SNAP_MAX_CHARS) return text
  return (
    text.slice(0, TRIGGER_SNAP_MAX_CHARS - TRIGGER_SNAP_MARKER.length) +
    TRIGGER_SNAP_MARKER
  )
}

export function searchSnapshot(q: SearchQuery): RecallQuerySnapshot {
  const snap: RecallQuerySnapshot = {}
  if (q.domainPrefix !== undefined) snap.domainPrefix = q.domainPrefix
  if (q.keywords !== undefined) snap.keywords = q.keywords
  if (q.text !== undefined) snap.text = q.text
  return snap
}

export function splitKeywords(stored: string): string[] {
  return stored.split(/\s+/).filter((k) => k !== '')
}

export function writeRecallLog(
  ctx: Pick<ServiceContext, 'db' | 'insertRecallLog'>,
  write: {
    projectId: string
    callId: string
    sessionId: string
    verb: RecallWriteVerb
    hits: readonly {
      entryId: number | null
      frontmatterId: string | null
      titleSnap: string
      domainSnap: string
      score?: number
      contentSnap?: string
    }[]
    query: RecallQuerySnapshot
    hitCount: number
    durationMs: number
    turnSeq?: number
    triggerText?: string
  },
): void {
  const createdAt = new Date().toISOString()
  const queryJson = JSON.stringify(write.query)
  const triggerSnap =
    write.triggerText !== undefined
      ? truncateTriggerSnap(write.triggerText)
      : null
  const turnSeq = write.turnSeq ?? null
  withImmediateTransaction(ctx.db, () => {
    if (write.hits.length === 0) {
      const row: RecallLogParams = [
        write.projectId,
        write.callId,
        write.sessionId,
        write.verb,
        null,
        null,
        null,
        null,
        queryJson,
        0,
        write.durationMs,
        createdAt,
        turnSeq,
        triggerSnap,
        null,
        null,
      ]
      ctx.insertRecallLog.run(...row)
      return
    }
    for (const hit of write.hits) {
      const row: RecallLogParams = [
        write.projectId,
        write.callId,
        write.sessionId,
        write.verb,
        hit.entryId,
        hit.frontmatterId,
        hit.titleSnap,
        hit.domainSnap,
        queryJson,
        write.hitCount,
        write.durationMs,
        createdAt,
        turnSeq,
        triggerSnap,
        hit.score ?? null,
        hit.contentSnap ?? null,
      ]
      ctx.insertRecallLog.run(...row)
    }
  })
}
