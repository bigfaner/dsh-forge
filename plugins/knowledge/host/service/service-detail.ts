// 详情与召回面（service.ts detail 方法族）：readAbstract（准入三分支 + 召回落账）、
// getEntryDetail（项目域归属 + 权威版本文件派生列解析）、heatByEntry（全局热度聚合）、
// sessionRecall（会话 tab 归因行集分组）。
import { randomUUID } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import matter from 'gray-matter'
import type {
  EntryDetail,
  HeatByEntry,
  RecallGroup,
  SessionRecallQuery,
} from '@dsh-forge/lib-api/dto/knowledge'
import {
  isNonEmptyString,
  groupRecallRows,
  normalizeUpdated,
  type FrontmatterValue,
} from './internal.js'
import { EntryNotFoundError } from './errors.js'
import { splitKeywords, writeRecallLog } from './service-recall-log.js'
import { entryScopeIndex, requireProject } from './service-resolve.js'
import type { EntryAbstract, ReadAbstractQuery } from './types.js'
import type { ServiceContext } from './service-context.js'

async function readAbstract(
  ctx: ServiceContext,
  q: ReadAbstractQuery,
): Promise<EntryAbstract> {
  const startMs = Date.now()
  await requireProject(ctx, q.projectId)

  // slug 键（与 knowledge_read 同键——全工具身份面统一）
  const row = ctx.selectEntryBySlug.get(q.id)
  if (row === undefined) {
    throw new EntryNotFoundError({ projectId: q.projectId, entryId: q.id })
  }
  // 准入（CT-WG-14 O2 同口径）：unconfirmed 拒摘要且不露存在性（EntryNotFound 语义面）
  if (row.status === 'unconfirmed') {
    throw new EntryNotFoundError({ projectId: q.projectId, entryId: q.id })
  }

  writeRecallLog(ctx, {
    projectId: q.projectId,
    callId: randomUUID(),
    sessionId: q.sessionId ?? '',
    verb: 'read-abstract',
    hits: [
      {
        entryId: row.rid,
        frontmatterId: row.id,
        titleSnap: row.title,
        domainSnap: row.domain_path,
      },
    ],
    query: { entryId: row.rid },
    hitCount: 1,
    durationMs: Date.now() - startMs,
    ...(q.turnSeq !== undefined ? { turnSeq: q.turnSeq } : {}),
    ...(q.triggerText !== undefined ? { triggerText: q.triggerText } : {}),
  })
  return {
    entryId: row.rid,
    frontmatterId: row.id,
    title: row.title,
    summary: row.summary,
    keywords: splitKeywords(row.keywords),
    status: row.status,
    domainPath: row.domain_path,
  }
}

/** 条目详情（项目域归属 + 权威版本文件——confirmed 指针优先，缺省最新版本） */
async function getEntryDetail(
  ctx: ServiceContext,
  q: { projectId: string; entryId: number },
): Promise<EntryDetail> {
  const { knowledgeDir } = await requireProject(ctx, q.projectId)

  const row = ctx.selectEntryByRowid.get(q.entryId)
  if (row === undefined) {
    throw new EntryNotFoundError({
      projectId: q.projectId,
      entryId: q.entryId,
    })
  }
  // 项目域归属 + 权威版本文件（confirmed 指针优先，缺省最新版本）
  const versions = ctx.selectAuthorityFile.all(row.id)
  const authority =
    versions.find((v) => v.version_ts === row.confirmed_version_id) ??
    versions[0]
  if (authority === undefined) {
    throw new EntryNotFoundError({
      projectId: q.projectId,
      entryId: q.entryId,
    })
  }
  if (
    !authority.file_path.startsWith(`${knowledgeDir}/`) &&
    !authority.file_path.startsWith(`${knowledgeDir}\\`)
  ) {
    throw new EntryNotFoundError({
      projectId: q.projectId,
      entryId: q.entryId,
    })
  }

  let parsed: { data: Record<string, FrontmatterValue>; body: string }
  let mtimeMs: number
  try {
    mtimeMs = statSync(authority.file_path).mtimeMs
    const { data, content } = matter(readFileSync(authority.file_path, 'utf8'))
    parsed = {
      data: data as Record<string, FrontmatterValue>,
      body: content.trim(),
    }
  } catch (cause) {
    throw new EntryNotFoundError(
      {
        projectId: q.projectId,
        entryId: q.entryId,
        reason: `源文件不可读：${authority.file_path}`,
      },
      cause instanceof Error ? cause : new Error(String(cause)),
    )
  }

  return {
    entryId: row.rid,
    title: row.title,
    summary: row.summary,
    keywords: splitKeywords(row.keywords),
    status: row.status,
    domainPath: row.domain_path,
    authors: isNonEmptyString(parsed.data.authors) ? parsed.data.authors : null,
    updated: normalizeUpdated(parsed.data.updated, mtimeMs),
    body: parsed.body,
  }
}

async function sessionRecall(
  ctx: ServiceContext,
  q: SessionRecallQuery,
): Promise<RecallGroup[]> {
  const { knowledgeDir } = await requireProject(ctx, q.projectId)

  const rows = ctx.selectSessionRows.all(q.projectId, q.sessionId)
  if (rows.length === 0) return []

  const heatByEntry = new Map(
    ctx.selectHeatByEntry.all().map((r) => [r.entry_id, r.heat] as const),
  )
  const heatByFrontmatterId = new Map(
    ctx.selectHeatByFrontmatterId
      .all()
      .map((r) => [r.frontmatter_id, r.heat] as const),
  )
  // stage④ 1.7：hit scope 派生（registry 归属——每调用期现查禁缓存）
  return groupRecallRows(
    rows,
    heatByEntry,
    heatByFrontmatterId,
    entryScopeIndex(ctx, knowledgeDir),
  )
}

/** detail/recall 方法族服务方法组 */
export function detailMethods(ctx: ServiceContext): {
  readAbstract: (q: ReadAbstractQuery) => Promise<EntryAbstract>
  getEntryDetail: (q: {
    projectId: string
    entryId: number
  }) => Promise<EntryDetail>
  heatByEntry: (projectId: string) => Promise<HeatByEntry>
  sessionRecall: (q: SessionRecallQuery) => Promise<RecallGroup[]>
} {
  return {
    readAbstract: (q) => readAbstract(ctx, q),
    getEntryDetail: (q) => getEntryDetail(ctx, q),
    heatByEntry: async (projectId) => {
      await requireProject(ctx, projectId)
      return new Map(
        ctx.selectHeatByEntry.all().map((r) => [r.entry_id, r.heat]),
      )
    },
    sessionRecall: (q) => sessionRecall(ctx, q),
  }
}
