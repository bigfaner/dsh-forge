// 浏览面（service.ts browse 方法族）：listEntries 底表（browse 聚合与通道面共用——
// 底表口径不漂移）、browse 域树聚合（条目聚合 ∪ 现盘目录并集）、browseDomains 简介联查、
// browseEntries 分页页内条目锚落账。
import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import matter from 'gray-matter'
import type {
  DomainNode,
  KnowledgeCard,
  ListEntriesQuery,
} from '@dsh-forge/lib-api/dto/knowledge'
import { FRONTMATTER_DOMAIN_MAX_DEPTH } from '@dsh-forge/lib-api/frontmatter'
import type {
  BrowseEntriesQuery,
  BrowseEntryItem,
  BrowseKnowledgeService,
  DomainBrowseRow,
} from './types.js'
import type { BrowseEntryRow, ServiceContext } from './service-context.js'
import {
  aggregateDomainTree,
  applyStatusFilter,
  byDomainTreeOrder,
  escapeLike,
  heatByEntryIds,
  normalizeUpdated,
} from './internal.js'
import { splitKeywords, writeRecallLog } from './service-recall-log.js'
import {
  countProjectEntries,
  entryScopeIndex,
  projectEntryIds,
  rebuildMissingIndex,
  requireProject,
  selectRows,
} from './service-resolve.js'

function browseRows(
  ctx: Pick<
    ServiceContext,
    'browseAllStmt' | 'browseByDomainStmt' | 'selectVersionPaths'
  >,
  knowledgeDir: string,
  prefix: string | undefined,
): BrowseEntryRow[] {
  return prefix === undefined
    ? selectRows(ctx, ctx.browseAllStmt, knowledgeDir)
    : selectRows(
        ctx,
        ctx.browseByDomainStmt,
        knowledgeDir,
        prefix,
        `${escapeLike(prefix)}/%`,
      )
}

function listDomainDirs(knowledgeDir: string, maxDepth: number): string[] {
  const out: string[] = []
  const walk = (rel: string[], depth: number): void => {
    if (depth > maxDepth) return
    let entries: import('node:fs').Dirent[]
    try {
      entries = readdirSync(join(knowledgeDir, ...rel), {
        withFileTypes: true,
      })
    } catch {
      return
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      const child = [...rel, entry.name]
      out.push(child.join('/'))
      walk(child, depth + 1)
    }
  }
  walk([], 1)
  return out
}

function readCardUpdated(
  ctx: Pick<ServiceContext, 'selectAuthorityFile'>,
  row: BrowseEntryRow,
): string {
  const versions = ctx.selectAuthorityFile.all(row.id)
  const authority =
    versions.find((v) => v.version_ts === row.confirmed_version_id) ??
    versions[0]
  if (authority === undefined) return new Date().toISOString()
  try {
    const mtimeMs = statSync(authority.file_path).mtimeMs
    const content = readFileSync(authority.file_path, 'utf8')
    return normalizeUpdated(matter(content).data.updated, mtimeMs)
  } catch {
    return new Date().toISOString()
  }
}

const listEntries = async (
  ctx: ServiceContext,
  q: ListEntriesQuery,
): Promise<KnowledgeCard[]> => {
  const { wsPath, knowledgeDir } = await requireProject(ctx, q.projectId)

  const prefix =
    q.domainPrefix === undefined
      ? undefined
      : q.domainPrefix.replace(/\/+$/, '')
  let rows: BrowseEntryRow[] = browseRows(ctx, knowledgeDir, prefix)
  if (rows.length === 0 && countProjectEntries(ctx, knowledgeDir) === 0) {
    await rebuildMissingIndex(ctx, q.projectId, wsPath)
    rows = browseRows(ctx, knowledgeDir, prefix)
  }
  let scopeBySlug: ReadonlyMap<string, 'project' | 'global'> = new Map()
  if (q.scopeFilter === 'global') {
    scopeBySlug = entryScopeIndex(ctx, knowledgeDir)
    const globalIds = new Set(
      [...scopeBySlug].filter(([, s]) => s === 'global').map(([id]) => id),
    )
    const base =
      prefix === undefined
        ? ctx.browseAllStmt.all()
        : ctx.browseByDomainStmt.all(prefix, `${escapeLike(prefix)}/%`)
    rows = base.filter((r) => globalIds.has(r.id))
  }
  rows = applyStatusFilter(rows, q.statusFilter)

  const keyword = q.keyword?.trim().toLowerCase() ?? ''
  const filtered = rows.filter((row) => {
    if (keyword === '') return true
    const keywords = splitKeywords(row.keywords)
    return keywords.some((k) => k.toLowerCase().includes(keyword))
  })
  // 热度按请求行集限定（N-6——只装饰最终行集，idx_krl_entry 索引驱动，不全表 GROUP BY）
  const heatByEntry = heatByEntryIds(
    ctx.db,
    filtered.map((r) => r.rid),
  )

  return filtered.map((row) => ({
    entryId: row.rid,
    title: row.title,
    summary: row.summary,
    keywords: splitKeywords(row.keywords),
    status: row.status,
    domainPath: row.domain_path,
    updated: readCardUpdated(ctx, row),
    heat: heatByEntry.get(row.rid) ?? 0,
    scope: scopeBySlug.get(row.id) ?? 'project',
  }))
}

async function browseNodes(
  ctx: ServiceContext,
  projectId: string,
): Promise<DomainNode[]> {
  const { wsPath, knowledgeDir } = await requireProject(ctx, projectId)
  // 域树只吃 domain/status 两标量列（N-6——实体表窄行直读，零 FTS JOIN 零逐卡
  // updated/heat 派生）；行空且盘面无条目 = 索引缺失，静默重建后重读（listEntries 同径）。
  let treeRows = ctx.selectTreeRows.all()
  if (treeRows.length === 0 && countProjectEntries(ctx, knowledgeDir) === 0) {
    await rebuildMissingIndex(ctx, projectId, wsPath)
    treeRows = ctx.selectTreeRows.all()
  }
  const nodes = aggregateDomainTree(
    treeRows.map((r) => ({ domainPath: r.domain_path, status: r.status })),
  )
  const byPath = new Map(nodes.map((node) => [node.domainPath, node]))
  for (const domain of listDomainDirs(
    knowledgeDir,
    FRONTMATTER_DOMAIN_MAX_DEPTH,
  )) {
    const segments = domain.split('/')
    for (let i = 1; i <= segments.length; i++) {
      const path = segments.slice(0, i).join('/')
      if (byPath.has(path)) continue
      const node: DomainNode = {
        domainPath: path,
        label: segments[i - 1] ?? '',
        depth: i,
        entryCount: 0,
        unconfirmedCount: 0,
      }
      byPath.set(path, node)
      nodes.push(node)
    }
  }
  return nodes.sort(byDomainTreeOrder)
}

async function browseDomains(
  ctx: ServiceContext,
  q: { projectId: string },
): Promise<DomainBrowseRow[]> {
  const { wsPath } = await requireProject(ctx, q.projectId)
  const descriptions = new Map(
    ctx.domainDescStmt
      .all(wsPath)
      .map((r) => [r.domain, r.description] as const),
  )
  return (await browseNodes(ctx, q.projectId))
    .map((node) => ({
      domainPath: node.domainPath,
      depth: node.depth,
      entryCount: node.entryCount,
      description: descriptions.get(node.domainPath) ?? null,
    }))
    .sort((a, b) => (a.domainPath < b.domainPath ? -1 : 1))
}

async function browseEntries(
  ctx: ServiceContext,
  q: BrowseEntriesQuery,
): Promise<BrowseEntryItem[]> {
  const { knowledgeDir } = await requireProject(ctx, q.projectId)
  const prefix = q.domain.replace(/\/+$/, '')
  const ids = projectEntryIds(ctx, knowledgeDir)
  const rows = ctx.selectByDomain
    .all(prefix, `${escapeLike(prefix)}/%`)
    .filter((r) => ids.has(r.id))
  const statusRank = (s: string): number =>
    s === 'confirmed' ? 0 : s === 'unconfirmed' ? 1 : 2
  const sorted = rows.toSorted((a, b) =>
    q.order === 'created'
      ? a.rid - b.rid
      : statusRank(a.status) - statusRank(b.status) || a.rid - b.rid,
  )
  const offset = Math.max(0, q.offset ?? 0)
  const limit = Math.min(Math.max(1, q.limit ?? 5), 50)
  const page = sorted.slice(offset, offset + limit)
  writeRecallLog(ctx, {
    projectId: q.projectId,
    callId: randomUUID(),
    sessionId: q.sessionId ?? '',
    verb: 'browse',
    hits: page.map((r) => ({
      entryId: r.rid,
      frontmatterId: r.id,
      titleSnap: r.title,
      domainSnap: r.domain_path,
    })),
    query: {
      domain: q.domain,
      offset,
      ...(q.limit !== undefined ? { limit } : {}),
      ...(q.order !== undefined ? { order: q.order } : {}),
    },
    hitCount: page.length,
    durationMs: 0,
    ...(q.turnSeq !== undefined ? { turnSeq: q.turnSeq } : {}),
    ...(q.triggerText !== undefined ? { triggerText: q.triggerText } : {}),
  })
  return page.map((r) => ({
    frontmatterId: r.id,
    title: r.title,
    summary: r.summary,
    keywords: splitKeywords(r.keywords),
    status: r.status,
    domainPath: r.domain_path,
  }))
}

export function browseMethods(
  ctx: ServiceContext,
): Pick<
  BrowseKnowledgeService,
  'listEntries' | 'browse' | 'browseDomains' | 'browseEntries'
> {
  return {
    listEntries: (q) => listEntries(ctx, q),
    browse: (q) => browseNodes(ctx, q.projectId),
    browseDomains: (q) => browseDomains(ctx, q),
    browseEntries: (q) => browseEntries(ctx, q),
  }
}
