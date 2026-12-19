// 检索面（service.ts search 方法族）：FTS5 BM25 三因子排序 + JS 子串补充通道 + 回流
// 滞回闸（0.4/0.2 两档轻量召回出口——每对限次 + 冷却）。排序内核与准入语义见 internal.ts。
import { randomUUID } from 'node:crypto'
import type { SearchHit, SearchQuery } from './types.js'
import {
  KNOWLEDGE_BACKFLOW_EVENT,
  emitStorageDiag,
  storageDiag,
} from '../storage/diag.js'
import {
  buildSearchFtsMatch,
  composeSearchScore,
  escapeLike,
  heatByEntryIds,
  keywordDirectHitCount,
  termCoverageOf,
  textSubstringHit,
  tokenizeSearchTerms,
  unionEntryIds,
} from './internal.js'
import {
  splitKeywords,
  searchSnapshot,
  writeRecallLog,
} from './service-recall-log.js'
import {
  countProjectEntries,
  rebuildMissingIndex,
  requireProject,
} from './service-resolve.js'
import type { EntryRow, ServiceContext } from './service-context.js'

type HitSource = {
  rid: number
  id: string
  title: string
  summary: string
  domain_path: string
  effective_rank: number
}

function rankedToHits(
  ranked: readonly { entry: HitSource; score: number }[],
): SearchHit[] {
  return ranked.map(({ entry, score }) => ({
    entryId: entry.rid,
    frontmatterId: entry.id,
    title: entry.title,
    summary: entry.summary,
    domainPath: entry.domain_path,
    score,
    effectiveRank: entry.effective_rank,
  }))
}

function backflowGate(
  ctx: Pick<ServiceContext, 'backflow' | 'emit'>,
  id: string,
  rank: number,
  score: number,
): boolean {
  const { cfg, ledger } = ctx.backflow
  const threshold =
    rank <= 0.2 ? cfg.supersededThreshold : cfg.conflictThreshold
  if (score < threshold) return false
  const pairKey = `${id}@${rank}`
  const now = Date.now()
  const state = ledger.get(pairKey)
  if (state !== undefined && now - state.windowStart < cfg.cooldownMs) {
    if (state.count >= cfg.maxPerPair) {
      emitStorageDiag(
        ctx.emit,
        storageDiag(
          'warn',
          KNOWLEDGE_BACKFLOW_EVENT,
          `震荡回流拦截：${id}（rank ${rank}）冷却窗内已回流 ${state.count} 次——supersedes 判定建议人工复核`,
          { cwd: id },
        ),
      )
      return false
    }
    state.count += 1
  } else {
    ledger.set(pairKey, { count: 1, windowStart: now })
  }
  emitStorageDiag(
    ctx.emit,
    storageDiag(
      'info',
      KNOWLEDGE_BACKFLOW_EVENT,
      `回流命中：${id}（rank ${rank}，score ${score}）——疑似 supersedes 误判回流`,
      { cwd: id },
    ),
  )
  return true
}

function queryRows(
  ctx: Pick<
    ServiceContext,
    'selectAll' | 'selectByDomain' | 'selectRegistryDirs' | 'selectVersionPaths'
  >,
  prefix: string | undefined,
): EntryRow[] {
  const ids = unionEntryIds(
    ctx.selectVersionPaths.all(),
    ctx.selectRegistryDirs.all(),
  )
  const base =
    prefix === undefined
      ? ctx.selectAll.all()
      : ctx.selectByDomain.all(prefix, `${escapeLike(prefix)}/%`)
  return base.filter((r) => ids.has(r.id))
}

function ftsBm25Map(
  ctx: Pick<ServiceContext, 'selectFtsBm25'>,
  match: string,
): ReadonlyMap<string, number> {
  try {
    return new Map(
      ctx.selectFtsBm25.all(match).map((r) => [r.id, r.bm25] as const),
    )
  } catch {
    return new Map()
  }
}

function scoreRows(
  ctx: Pick<ServiceContext, 'db'>,
  args: {
    rows: readonly EntryRow[]
    text: string
    substringTerms: readonly string[]
    combinedBm25: ReadonlyMap<string, number>
    textBm25: ReadonlyMap<string, number>
  },
): { entry: EntryRow; score: number; weakFragment: boolean }[] {
  const { rows, text, substringTerms } = args
  // 热度按候选行集限定（N-6——idx_krl_entry 索引驱动，不做全表 GROUP BY）
  const heatByEntry = heatByEntryIds(
    ctx.db,
    rows.map((r) => r.rid),
  )
  const keywordsOf = (r: EntryRow): string[] => splitKeywords(r.keywords)
  const coverageOf = (r: EntryRow): number =>
    termCoverageOf(substringTerms, r.title, r.summary, keywordsOf(r))
  const KEYWORD_DIRECT_BONUS = 1
  const weakFragmentOf = (r: EntryRow, bm25: number | undefined): boolean =>
    substringTerms.length > 1 &&
    keywordDirectHitCount(keywordsOf(r), substringTerms) === 0 &&
    bm25 === undefined &&
    coverageOf(r) * 2 < substringTerms.length
  const scored: { entry: EntryRow; score: number; weakFragment: boolean }[] = []
  for (const r of rows) {
    if (
      text !== '' &&
      !args.textBm25.has(r.id) &&
      !textSubstringHit(r.title, r.summary, text)
    )
      continue
    const bm25 = args.combinedBm25.get(r.id)
    const base = composeSearchScore({
      ...(bm25 !== undefined ? { bm25 } : {}),
      effectiveRank: r.effective_rank,
      heat: heatByEntry.get(r.rid) ?? 0,
    })
    const kwBonus =
      keywordDirectHitCount(keywordsOf(r), substringTerms) *
      KEYWORD_DIRECT_BONUS
    const score =
      base + kwBonus + (bm25 === undefined ? coverageOf(r) * 1e-3 : 0)
    scored.push({ entry: r, score, weakFragment: weakFragmentOf(r, bm25) })
  }
  scored.sort((a, b) => b.score - a.score || a.entry.rid - b.entry.rid)
  return scored
}

function admitScored(
  ctx: Pick<ServiceContext, 'backflow' | 'emit'>,
  scored: readonly { entry: EntryRow; score: number; weakFragment: boolean }[],
): { entry: HitSource; score: number }[] {
  const admitted: { entry: HitSource; score: number }[] = []
  const hasStrong = scored.some((s) => !s.weakFragment)
  for (const { entry, score, weakFragment } of scored) {
    if (weakFragment && hasStrong) continue
    if (entry.status === 'unconfirmed' && entry.confirmed_version_id !== null)
      continue
    if (entry.effective_rank <= 0.4) {
      if (!backflowGate(ctx, entry.id, entry.effective_rank, score)) continue
    }
    admitted.push({ entry, score })
  }
  return admitted
}

async function search(
  ctx: ServiceContext,
  q: SearchQuery,
): Promise<SearchHit[]> {
  const startMs = Date.now()
  const { wsPath, knowledgeDir } = await requireProject(ctx, q.projectId)

  const prefix =
    q.domainPrefix === undefined
      ? undefined
      : q.domainPrefix.replace(/\/+$/, '')
  let rows = queryRows(ctx, prefix)
  if (rows.length === 0 && countProjectEntries(ctx, knowledgeDir) === 0) {
    await rebuildMissingIndex(ctx, q.projectId, wsPath)
    rows = queryRows(ctx, prefix)
  }

  const text = q.text?.trim() ?? ''
  const combined = buildSearchFtsMatch({
    keywords: q.keywords,
    text: q.text,
  })
  const combinedBm25 =
    combined === undefined
      ? new Map<string, number>()
      : ftsBm25Map(ctx, combined)
  const textMatch =
    text === '' ? undefined : buildSearchFtsMatch({ text: q.text })
  const textBm25 =
    textMatch === undefined
      ? new Map<string, number>()
      : ftsBm25Map(ctx, textMatch)
  const substringTerms = text === '' ? [] : tokenizeSearchTerms(text)
  const scored = scoreRows(ctx, {
    rows,
    text,
    substringTerms,
    combinedBm25,
    textBm25,
  })
  const admitted = admitScored(ctx, scored)
  const limited =
    q.limit !== undefined && q.limit > 0 ? admitted.slice(0, q.limit) : admitted
  const hits = rankedToHits(limited)

  writeRecallLog(ctx, {
    projectId: q.projectId,
    callId: q.callId ?? randomUUID(),
    sessionId: q.sessionId ?? '',
    verb: 'search',
    hits: hits.map((h) => ({
      entryId: h.entryId,
      frontmatterId: h.frontmatterId,
      titleSnap: h.title,
      domainSnap: h.domainPath,
      score: h.score,
    })),
    query: searchSnapshot(q),
    hitCount: hits.length,
    durationMs: Date.now() - startMs,
    ...(q.turnSeq !== undefined ? { turnSeq: q.turnSeq } : {}),
    ...(q.triggerText !== undefined ? { triggerText: q.triggerText } : {}),
  })
  return hits
}

export function searchMethod(ctx: ServiceContext) {
  return (q: SearchQuery) => search(ctx, q)
}
