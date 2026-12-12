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

/** 打分产物 → SearchHit（摘要先行 + 四档 effective_rank——CT-WG-12） */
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

/**
 * 回流闸：0.4/0.2 档命中是否放行进召回。每对（id+档）窗内限 maxPerPair 次，
 * 冷却窗内超额 → 拒并记 warn（震荡回流——supersedes 判定需人工复核提示）；
 * 放行记 info（误判回流——回流命中即观测点）。
 */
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

/** 全域检索行集（SC-1 改判：search 不按调用方库收窄——全注册域 id 集并集，每调用期现查） */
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

/** MATCH 语法异常（空词面等）= 词面通道零候选，不硬拒 */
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

/** 打分面（统一加法计分 + 1.17 精度调优：keywords 直查线性加权 + 词元碎片收敛） */
function scoreRows(
  ctx: Pick<ServiceContext, 'selectHeatByEntry'>,
  args: {
    rows: readonly EntryRow[]
    text: string
    substringTerms: readonly string[]
    combinedBm25: ReadonlyMap<string, number>
    textBm25: ReadonlyMap<string, number>
  },
): { entry: EntryRow; score: number; weakFragment: boolean }[] {
  const { rows, text, substringTerms } = args
  const heatByEntry = new Map(
    ctx.selectHeatByEntry.all().map((r) => [r.entry_id, r.heat] as const),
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
    // 准入通道（缺省通道维度恒过；keywords AND 准入分支随参数退役移除）
    if (
      text !== '' &&
      !args.textBm25.has(r.id) &&
      !textSubstringHit(r.title, r.summary, text)
    )
      continue
    // 三因子：bm25 取整查询（keywords∧text）命中面；仅子串通道命中行缺位 → 中性分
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

/** 准入面（碎片收敛 + 条件式召回排除 + 回流滞回闸——admitted 保序） */
function admitScored(
  ctx: Pick<ServiceContext, 'backflow' | 'emit'>,
  scored: readonly { entry: EntryRow; score: number; weakFragment: boolean }[],
): { entry: HitSource; score: number }[] {
  const admitted: { entry: HitSource; score: number }[] = []
  const hasStrong = scored.some((s) => !s.weakFragment)
  for (const { entry, score, weakFragment } of scored) {
    // 1.17 碎片收敛：强候选在场时单碎片弱命中不进召回（兜底语义 = 全弱则保留）
    if (weakFragment && hasStrong) continue
    // 条件式召回排除（裁决 #10）：同 id 有 confirmed 版时 unconfirmed 权威投影不进召回
    if (entry.status === 'unconfirmed' && entry.confirmed_version_id !== null)
      continue
    // 0.4/0.2 两档 = 回流对象（滞回闸放行才进召回；分阈跨内核校准见 DEFAULT_BACKFLOW 注）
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
  // 零命中静默重建判定保持逐注册行计数（roundtable2 B1）：对调用方项目行单独
  // countProjectEntries——全局库有条目不掩蔽项目库空索引信号。
  let rows = queryRows(ctx, prefix)
  if (rows.length === 0 && countProjectEntries(ctx, knowledgeDir) === 0) {
    await rebuildMissingIndex(ctx, q.projectId, wsPath)
    rows = queryRows(ctx, prefix)
  }

  // ── stage③ C1：FTS5 BM25 三因子排序（裁决 #2/#10——内核切换，准入语义原样） ──
  // 通道语义（stage④ 1.4 keywords 退役）：keywords 调用参数退役——词面统一经
  // buildSearchFtsMatch 全列 MATCH（keywords 列仍为 BM25 匹配面元数据，query 词元
  // 照常命中）；text = FTS 词元 AND ∪ JS 子串补充通道（internal.ts 注释）。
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
  // OR 容错准入后的中性层细分（bug db58e1c4 修复配对）：子串通道 OR 并集把单词元
  // 弱命中行也放进无词面证据的中性分层——按词元覆盖度微升序（覆盖多者居前，1e-3
  // 步进远小于 bm25Norm 区分度），免单 bigram 弱命中淹没整 run 强覆盖行。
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

/** search 服务方法（search 方法族入口） */
export function searchMethod(ctx: ServiceContext) {
  return (q: SearchQuery) => search(ctx, q)
}
