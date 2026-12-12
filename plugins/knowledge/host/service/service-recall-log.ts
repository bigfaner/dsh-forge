// 召回流水写入（service.ts recall 方法族）：writeRecallLog 单事务原子写入（N 命中 N 行、
// 零命中单哨兵行）+ trigger_snap 单点截断 + query_json 快照键派生。
import { withImmediateTransaction } from '../storage/concurrency.js'
import type { RecallQuerySnapshot } from '@dsh-forge/lib-api/dto/knowledge'
import type { SearchQuery } from './types.js'
import type {
  RecallLogParams,
  RecallWriteVerb,
  ServiceContext,
} from './service-context.js'

/** trigger_snap 单点截断上界（应用层——DB 无长度约束；超长尾部加截断标记，总长 ≤2000 含标记） */
export const TRIGGER_SNAP_MAX_CHARS = 2000
const TRIGGER_SNAP_MARKER = '…[trigger truncated]'

/** trigger_snap 单点截断（writeRecallLog 内唯一施用点——调用方传派生原文） */
export function truncateTriggerSnap(text: string): string {
  if (text.length <= TRIGGER_SNAP_MAX_CHARS) return text
  return (
    text.slice(0, TRIGGER_SNAP_MAX_CHARS - TRIGGER_SNAP_MARKER.length) +
    TRIGGER_SNAP_MARKER
  )
}

/** 调用参数快照（query_json 形状 = RecallQuerySnapshot；仅记在位的过滤维度） */
export function searchSnapshot(q: SearchQuery): RecallQuerySnapshot {
  const snap: RecallQuerySnapshot = {}
  if (q.domainPrefix !== undefined) snap.domainPrefix = q.domainPrefix
  if (q.keywords !== undefined) snap.keywords = q.keywords
  if (q.text !== undefined) snap.text = q.text
  return snap
}

/** FTS keywords 列解码（空格连接受控词表 → string[]——写入面单一来源保证形状可解析） */
export function splitKeywords(stored: string): string[] {
  return stored.split(/\s+/).filter((k) => k !== '')
}

/**
 * 一次调用的事务原子写入：N 命中 N 行；零命中 = 单哨兵行（entry_id NULL / hit_count 0 /
 * 快照 NULL）。stage④ 1.5 扩：turn_seq（会话归因派生）/ trigger_snap（单点截断 2000
 * 含尾部标记）/ score（search 命中行检索分）/ content_snap（read 全文快照不截断）——
 * 全列可空，派生失败/非命中行自然 NULL。
 */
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
