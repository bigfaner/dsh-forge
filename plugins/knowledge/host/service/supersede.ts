// stage② distill 归并执行面（提案 §2.6 裁决 #8：自动执行 + 全程可回滚；
// 裁决 #1 修订 2026-11-05：随开 agent tool——执行仍由本面单点承载；
// followups #1 重命名 2026-11-05：merge/revert → supersedeEntry/reinstateEntry）。
// 归并四件套经服务面单点承载（fix 6ca979cf：台账落账无通道、hash 中止/驳回逆向
// 无实现——此前仅 SKILL 组装、测试手工合成台账行）：
// ① loser 正本回写 merged_into（frontmatter 写径——文件为正本权威，rebuild 可再生；
//    merged_into 字段名保留不改名——与版本链 supersedes 异名消歧，用户裁决 2026-11-05）；
// ② KNOWLEDGE_SUPERSEDE_LEDGER 落行 actor=agent（生产写径）；
// ③ reinstateEntry 驳回逆向（actor=human）：loser 解除 redirect 恢复检索地位，
//    winner 融合正文不回退；逆向不可凭空回滚（台账行缺失拒绝）；
// ④ 写前 content_hash 校验中止（失配即中止该项，INV-F——绝不基于陈旧内容归并；
//    逆向 hash 失配同口径 aborted/hash-mismatch——fix-评审2 Minor 对称）。
// 跨项目校验（spec P3，fix-评审2）：v4 实体表全局无项目键——winner/loser 的版本
// 文件须同落 q.projectId 的 knowledge_dir 下，否则 cas-failed/cross-project 拒。
// CAS 与 confirm 交错防护：loser 已带 merged_into → supersede 拒（cas-failed）；
// supersede 先到 → confirm 侧既有 merged CAS 拒（write.ts confirm 前置）。loser 权威版
// 为 confirmed 时归并同笔降 superseded（保留 confirmed_at 曾审标记）——终态无
// confirmed+redirect 并存（INV-D），且「已审面意外缺失」的 warn purge 口径成立（CT-DI-07）。
// 两步写非原子（fix-评审2 Minor 点明）：正本文件写（writeFileSync）与 DB 投影/台账
// 落行（withImmediateTransaction）是两个独立步——进程在两步之间崩溃时文件面已带
// merged_into 而 entries 行/台账行滞后。失败窗口自愈路径：rebuild 以文件为正本权威
// 再生 entries 投影（merged_into 随 frontmatter 再生）；台账行缺失侧的后果由
// reinstateEntry 的 ledger-missing 拒收兜底（不可凭空回滚），不产生半成品检索态。
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import matter from 'gray-matter'
import type Database from '@dsh-forge/lib-db'
import { withImmediateTransaction } from '../storage/concurrency.js'
import { deriveEffectiveRank, type EntryStatus } from '../storage/rebuild.js'
import {
  KNOWLEDGE_SUPERSEDE_EVENT,
  emitStorageDiag,
  storageDiag,
  type DiagEmitter,
} from '../storage/diag.js'
import { guardOverwriteOf, type GitStatusProbe } from './write.js'
import { pickAuthority, type FrontmatterValue } from './internal.js'
import type {
  KnowledgeMergeOutcome,
  KnowledgeMergeQuery,
  KnowledgeRevertOutcome,
  KnowledgeRevertQuery,
} from './types.js'

/** 归并面依赖（service 工厂注入） */
export interface SupersedeGatewayDeps {
  readonly db: Database.Database
  readonly emit?: DiagEmitter
  /** git status 探针缝（knowledge-worktree-multi-checkout §3.2 覆写保护——缺省 = 生产探针） */
  readonly gitStatusProbe?: GitStatusProbe
}

/** 归并面语句集与依赖（工厂一次构造——各步零再准备） */
interface SupersedeGatewayCtx {
  readonly db: Database.Database
  readonly emit?: DiagEmitter
  readonly guardOverwrite: (filePath: string, event: string) => void
  readonly selectEntry: Database.Statement<[string], SupersedeEntryRow>
  readonly selectVersions: Database.Statement<[string], VersionRow>
  readonly selectLatestAgentLedger: Database.Statement<
    [string],
    { seq: number; winner_id: string }
  >
  readonly insertLedger: Database.Statement<
    [string, string | null, string | null, string, string]
  >
}

/** entries 投影行（supersede 面消费列） */
interface SupersedeEntryRow {
  id: string
  status: string
  confirmed_version_id: string | null
  merged_into: string | null
}

/** 版本行 */
interface VersionRow {
  version_ts: string
  file_path: string
}

/** 正本文件读取（亡/不可读 = cas-failed 回执面，非裸错） */
function readAuthority(
  ctx: Pick<SupersedeGatewayCtx, 'selectVersions'>,
  loserId: string,
  confirmedVersionId: string | null,
): { raw: string; authority: VersionRow } | undefined {
  const versions = ctx.selectVersions.all(loserId)
  if (versions.length === 0) return undefined
  const authority = pickAuthority(versions, confirmedVersionId)
  try {
    return { raw: readFileSync(authority.file_path, 'utf8'), authority }
  } catch {
    return undefined
  }
}

/** ④ 写前 content_hash 校验（评估期快照 vs 当前文件 sha256——失配中止该项） */
function hashMatches(raw: string, expected: string | undefined): boolean {
  if (expected === undefined) return true
  return createHash('sha256').update(raw, 'utf8').digest('hex') === expected
}

/** supersede 预检（自归并/命中/CAS/跨项目/权威可读/hash 五闸——任一失配即出 aborted 回执） */
function supersedePrecheck(
  ctx: SupersedeGatewayCtx,
  q: KnowledgeMergeQuery,
  knowledgeDir: string | undefined,
):
  | { loser: SupersedeEntryRow; read: { raw: string; authority: VersionRow } }
  | { outcome: KnowledgeMergeOutcome } {
  const casFailed = (
    detail: string,
    reason: 'merged' | 'not-found' | 'cross-project' = 'merged',
  ): { outcome: KnowledgeMergeOutcome } => {
    emitStorageDiag(
      ctx.emit,
      storageDiag('warn', KNOWLEDGE_SUPERSEDE_EVENT, `归并 CAS 拒：${detail}`, {
        cwd: q.loserId,
      }),
    )
    return {
      outcome: { outcome: 'cas-failed', loserId: q.loserId, reason, detail },
    }
  }
  if (q.loserId === q.winnerId)
    return casFailed('winner 与 loser 同 id——自归并拒绝')
  const loser = ctx.selectEntry.get(q.loserId)
  if (loser === undefined)
    return casFailed(`loser 未命中：${q.loserId}`, 'not-found')
  if (loser.merged_into !== null && loser.merged_into !== '') {
    return casFailed(
      `loser 已归并至 ${loser.merged_into}——重复归并拒（CAS 前置）`,
    )
  }
  const winner = ctx.selectEntry.get(q.winnerId)
  if (winner === undefined)
    return casFailed(`winner 未命中：${q.winnerId}`, 'not-found')
  // 跨项目校验（spec P3）：v4 实体表全局无项目键——以版本文件是否同落该项目
  // knowledge_dir 判定域归属（service.ts projectEntryIds 同口径前缀匹配）
  if (knowledgeDir !== undefined) {
    const dir = knowledgeDir.replace(/[\\/]+$/, '')
    const inDir = (id: string): boolean =>
      ctx.selectVersions
        .all(id)
        .some(
          (v) =>
            v.file_path.startsWith(`${dir}/`) ||
            v.file_path.startsWith(`${dir}\\`),
        )
    if (!inDir(q.loserId) || !inDir(q.winnerId)) {
      return casFailed(
        `winner/loser 不同属项目域（${q.winnerId}/${q.loserId} 有版本文件落在 knowledge_dir 之外）——跨项目归并拒`,
        'cross-project',
      )
    }
  }
  const read = readAuthority(ctx, q.loserId, loser.confirmed_version_id)
  if (read === undefined)
    return casFailed(`loser 权威文件不可读/无版本行：${q.loserId}`)
  // ④ INV-F：写前 content_hash 校验——失配即中止该项（评估期间被手改）
  if (!hashMatches(read.raw, q.expectedLoserHash)) {
    const detail = `content_hash 失配（评估期快照 ≠ 当前文件）——中止该项，绝不基于陈旧内容归并：${q.loserId}`
    emitStorageDiag(
      ctx.emit,
      storageDiag('warn', KNOWLEDGE_SUPERSEDE_EVENT, `归并中止：${detail}`, {
        cwd: read.authority.file_path,
      }),
    )
    return {
      outcome: {
        outcome: 'aborted',
        loserId: q.loserId,
        reason: 'hash-mismatch',
        detail,
      },
    }
  }
  return { loser, read }
}

/** supersede 文件面回写：merged_into + confirmed 降 superseded（保 confirmed_at）+ 覆写守卫 */
function rewriteLoserMergedInto(
  ctx: Pick<SupersedeGatewayCtx, 'guardOverwrite'>,
  q: KnowledgeMergeQuery,
  read: { raw: string; authority: VersionRow },
): { serialized: string; wasConfirmed: boolean } {
  // ① 正本回写（文件面先行——正本权威）
  const parsed = matter(read.raw)
  const data = { ...parsed.data } as Record<string, FrontmatterValue>
  const wasConfirmed = data.status === 'confirmed'
  data.merged_into = q.winnerId
  if (wasConfirmed) data.status = 'superseded'
  const serialized = matter.stringify(parsed.content, data)
  // 覆写保护（knowledge-worktree-multi-checkout §3.2）：merged_into 正本回写前查未提交改动
  ctx.guardOverwrite(read.authority.file_path, KNOWLEDGE_SUPERSEDE_EVENT)
  writeFileSync(read.authority.file_path, serialized, 'utf8')
  return { serialized, wasConfirmed }
}

/** supersede DB 面（② 台账落行同事务随 entries 投影更新——业务账，rebuild 永不波及） */
function projectSupersede(
  ctx: SupersedeGatewayCtx,
  q: KnowledgeMergeQuery,
  loser: SupersedeEntryRow,
  wasConfirmed: boolean,
): void {
  const newStatus: EntryStatus = wasConfirmed
    ? 'superseded'
    : loser.status === 'confirmed'
      ? 'superseded'
      : (loser.status as EntryStatus)
  const mergedAt = new Date().toISOString()
  withImmediateTransaction(ctx.db, () => {
    ctx.db
      .prepare(
        `UPDATE knowledge_entries SET status = ?, effective_rank = ?, merged_into = ?, updated_at = ? WHERE id = ?`,
      )
      .run(
        newStatus,
        deriveEffectiveRank(newStatus, q.winnerId, false),
        q.winnerId,
        mergedAt,
        q.loserId,
      )
    ctx.insertLedger.run(
      q.winnerId,
      q.loserId,
      q.reason ?? null,
      'agent',
      mergedAt,
    )
  })
}

/** supersede 归并执行（预检 → 正本回写 → 投影/台账 → diag） */
async function supersede(
  ctx: SupersedeGatewayCtx,
  q: KnowledgeMergeQuery,
  knowledgeDir?: string,
): Promise<KnowledgeMergeOutcome> {
  const prechecked = supersedePrecheck(ctx, q, knowledgeDir)
  if ('outcome' in prechecked) return prechecked.outcome
  const { loser, read } = prechecked
  const { wasConfirmed } = rewriteLoserMergedInto(ctx, q, read)
  projectSupersede(ctx, q, loser, wasConfirmed)
  emitStorageDiag(
    ctx.emit,
    storageDiag(
      'info',
      KNOWLEDGE_SUPERSEDE_EVENT,
      `归并执行：${q.loserId} → ${q.winnerId}${wasConfirmed ? '（loser 曾 confirmed，同笔降 superseded）' : ''}（actor=agent）`,
      { cwd: read.authority.file_path },
    ),
  )
  return {
    outcome: 'merged',
    winnerId: q.winnerId,
    loserId: q.loserId,
    demotedFromConfirmed: wasConfirmed,
  }
}

/** reinstate 预检（归并态/指向/台账行/hash 四闸——逆向不可凭空回滚） */
function reinstatePrecheck(
  ctx: SupersedeGatewayCtx,
  q: KnowledgeRevertQuery,
):
  | { loser: SupersedeEntryRow; read: { raw: string; authority: VersionRow } }
  | { outcome: KnowledgeRevertOutcome } {
  const rejected = (
    reason: 'not-merged' | 'ledger-missing',
    detail: string,
  ): { outcome: KnowledgeRevertOutcome } => {
    emitStorageDiag(
      ctx.emit,
      storageDiag('warn', KNOWLEDGE_SUPERSEDE_EVENT, `驳回逆向拒：${detail}`, {
        cwd: q.loserId,
      }),
    )
    return {
      outcome: { outcome: 'rejected', loserId: q.loserId, reason, detail },
    }
  }
  const loser = ctx.selectEntry.get(q.loserId)
  if (
    loser === undefined ||
    loser.merged_into === null ||
    loser.merged_into === ''
  ) {
    return rejected(
      'not-merged',
      `条目未处归并态（merged_into 空/未命中）：${q.loserId}`,
    )
  }
  if (q.winnerId !== undefined && loser.merged_into !== q.winnerId) {
    return rejected(
      'not-merged',
      `归并指向不符：当前 ${loser.merged_into} ≠ ${q.winnerId}`,
    )
  }
  // 台账行在场校验（CT-DI-06 O2：逆向不可凭空回滚——由行重建全程）
  const ledgerRow = ctx.selectLatestAgentLedger.get(q.loserId)
  if (ledgerRow === undefined || ledgerRow.winner_id !== loser.merged_into) {
    return rejected(
      'ledger-missing',
      `无对应 actor=agent 台账行——拒绝逆向：${q.loserId} → ${loser.merged_into}`,
    )
  }
  const read = readAuthority(ctx, q.loserId, loser.confirmed_version_id)
  if (read === undefined)
    return rejected('not-merged', `loser 权威文件不可读/无版本行：${q.loserId}`)
  if (!hashMatches(read.raw, q.expectedLoserHash)) {
    const detail = `content_hash 失配——中止逆向（文件已被外部改动）：${q.loserId}`
    emitStorageDiag(
      ctx.emit,
      storageDiag('warn', KNOWLEDGE_SUPERSEDE_EVENT, `逆向中止：${detail}`, {
        cwd: read.authority.file_path,
      }),
    )
    // fix-评审2 Minor：与 supersede 侧对称的 aborted/hash-mismatch 口径（原 rejected/not-merged）
    return {
      outcome: {
        outcome: 'aborted',
        loserId: q.loserId,
        reason: 'hash-mismatch',
        detail,
      },
    }
  }
  return { loser, read }
}

/** ③ 驳回逆向文件面：loser 解除 redirect（winner 融合正文不回退——零触碰）+ 覆写守卫 */
function rewriteLoserReinstated(
  ctx: Pick<SupersedeGatewayCtx, 'guardOverwrite'>,
  read: { raw: string; authority: VersionRow },
): { restoredStatus: EntryStatus } {
  const parsed = matter(read.raw)
  const data = { ...parsed.data } as Record<string, FrontmatterValue>
  delete data.merged_into
  let restoredStatus: EntryStatus = 'unconfirmed'
  if (data.status === 'superseded' && typeof data.confirmed_at === 'string') {
    data.status = 'confirmed' // 曾审标记在场 → 恢复 confirmed 档（rank 1.0）
    restoredStatus = 'confirmed'
  } else if (
    data.status === 'confirmed' ||
    data.status === 'unconfirmed' ||
    data.status === 'superseded'
  ) {
    restoredStatus = data.status
  }
  // 覆写保护（knowledge-worktree-multi-checkout §3.2）：驳回逆向正本回写前查未提交改动
  ctx.guardOverwrite(read.authority.file_path, KNOWLEDGE_SUPERSEDE_EVENT)
  writeFileSync(
    read.authority.file_path,
    matter.stringify(parsed.content, data),
    'utf8',
  )
  return { restoredStatus }
}

/** reinstate DB 面（entries 投影恢复 + 台账落行 actor=human——同事务） */
function projectReinstate(
  ctx: SupersedeGatewayCtx,
  q: KnowledgeRevertQuery,
  loser: SupersedeEntryRow,
  restoredStatus: EntryStatus,
): void {
  const revertedAt = new Date().toISOString()
  withImmediateTransaction(ctx.db, () => {
    ctx.db
      .prepare(
        `UPDATE knowledge_entries SET status = ?, effective_rank = ?, merged_into = NULL, updated_at = ? WHERE id = ?`,
      )
      .run(
        restoredStatus,
        deriveEffectiveRank(restoredStatus, undefined, false),
        revertedAt,
        q.loserId,
      )
    ctx.insertLedger.run(
      loser.merged_into,
      q.loserId,
      q.reason ?? null,
      'human',
      revertedAt,
    )
  })
}

/** reinstate 驳回逆向（预检 → redirect 解除 → 投影/台账 → diag） */
async function reinstate(
  ctx: SupersedeGatewayCtx,
  q: KnowledgeRevertQuery,
): Promise<KnowledgeRevertOutcome> {
  const prechecked = reinstatePrecheck(ctx, q)
  if ('outcome' in prechecked) return prechecked.outcome
  const { loser, read } = prechecked
  const { restoredStatus } = rewriteLoserReinstated(ctx, read)
  projectReinstate(ctx, q, loser, restoredStatus)
  emitStorageDiag(
    ctx.emit,
    storageDiag(
      'info',
      KNOWLEDGE_SUPERSEDE_EVENT,
      `驳回逆向：${q.loserId} 解除 redirect（rank 回 ${restoredStatus} 档）→ ${loser.merged_into} 正文保留（actor=human）`,
      { cwd: read.authority.file_path },
    ),
  )
  return {
    outcome: 'reverted',
    loserId: q.loserId,
    winnerId: loser.merged_into!, // 预检已保证归并态（merged_into 非空）
    restoredStatus,
  }
}

/** 归并/逆向面工厂（service.ts 注入 db/emit；条目解析每调用期现查——无缓存快照） */
export function createSupersedeGateway(deps: SupersedeGatewayDeps) {
  const { db, emit } = deps
  const ctx: SupersedeGatewayCtx = {
    db,
    ...(emit !== undefined ? { emit } : {}),
    guardOverwrite: guardOverwriteOf(deps),
    selectEntry: db.prepare<[string], SupersedeEntryRow>(
      `SELECT id, status, confirmed_version_id, merged_into FROM knowledge_entries WHERE id = ?`,
    ),
    selectVersions: db.prepare<[string], VersionRow>(
      `SELECT version_ts, file_path FROM knowledge_entry_versions WHERE id = ?`,
    ),
    selectLatestAgentLedger: db.prepare<
      [string],
      { seq: number; winner_id: string }
    >(
      `SELECT seq, winner_id FROM knowledge_supersede_ledger WHERE loser_id = ? AND actor = 'agent' ORDER BY seq DESC LIMIT 1`,
    ),
    insertLedger: db.prepare(
      `INSERT INTO knowledge_supersede_ledger (winner_id, loser_id, reason, actor, merged_at) VALUES (?, ?, ?, ?, ?)`,
    ),
  }
  return {
    supersede: (q: KnowledgeMergeQuery, knowledgeDir?: string) =>
      supersede(ctx, q, knowledgeDir),
    reinstate: (q: KnowledgeRevertQuery) => reinstate(ctx, q),
  }
}
