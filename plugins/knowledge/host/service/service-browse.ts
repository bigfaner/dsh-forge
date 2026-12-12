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

/** 浏览底表行集（全域/域前缀——项目域归属过滤后交调用方） */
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

/** 目录即域（≤3 层）——knowledgeDir 现盘目录枚举（隐藏目录跳过；每调用期实时对账） */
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

/** 卡片 updated 展示位：权威版本文件 frontmatter.updated（缺省 mtime）；不可读回退当前时间 */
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
  // stage④ 1.7 scopeFilter（审核入口承载——服务端执行，零客户端过滤语义铁律维持）：
  // 'global' = 仅全局库条目（registry scope='global' 行 id 集过滤；待审核视图经此可见
  // unconfirmed 全局条目）；'all'/'project'/缺省 = 现役行为零变化（调用方项目库）。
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
  // statusFilter 服务端执行（1.4——零客户端过滤语义铁律维持）
  rows = applyStatusFilter(rows, q.statusFilter)

  const keyword = q.keyword?.trim().toLowerCase() ?? ''
  const heatByEntry = new Map(
    ctx.selectHeatByEntry.all().map((r) => [r.entry_id, r.heat] as const),
  )

  return rows
    .filter((row) => {
      if (keyword === '') return true
      const keywords = splitKeywords(row.keywords)
      return keywords.some((k) => k.toLowerCase().includes(keyword))
    })
    .map((row) => ({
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

/** browse 节点聚合（browse 通道与 browseDomains 同底表——徽记口径 1.4：恒走未过滤
 *  listEntries 独立查询面 + 现盘目录并集；序 = depth 升序再路径升序） */
async function browseNodes(
  ctx: ServiceContext,
  projectId: string,
): Promise<DomainNode[]> {
  const { knowledgeDir } = await requireProject(ctx, projectId)
  const nodes = aggregateDomainTree(await listEntries(ctx, { projectId }))
  // 目录即域并集（H2 新目录即时在场）：knowledgeDir 现盘目录树（≤3 层，目录即域）
  // 含零条目域/带外 mkdir 目录——条目聚合不含即补入（计数 0）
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

// knowledge-browse-tool 1.1：只读导航动词（零 recall_logs 写入）——browse 同底表
// 聚合 + KNOWLEDGE_DOMAINS 简介全路径联查；输出序 = 域路径字典序（tool 渲染同序）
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

/** browseEntries 域内分页（status = confirmed 优先、同状态按创建序——rid 即插入序） */
async function browseEntries(
  ctx: ServiceContext,
  q: BrowseEntriesQuery,
): Promise<BrowseEntryItem[]> {
  const { knowledgeDir } = await requireProject(ctx, q.projectId)
  // 域语义与 search.domainPrefix 同构：精确域或子树前缀；项目域归属过滤（id 集对账）
  const prefix = q.domain.replace(/\/+$/, '')
  const ids = projectEntryIds(ctx, knowledgeDir)
  const rows = ctx.selectByDomain
    .all(prefix, `${escapeLike(prefix)}/%`)
    .filter((r) => ids.has(r.id))
  // 排序：status = confirmed 优先、同状态按创建序（rid 即插入序）；created = 纯创建序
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
  // stage④ 1.5 召回写入点（verb browse）：页内条目锚（rowid/slug/title/domain）落账；
  // domain/offset/limit/order 落 query_json 快照键（零新列）——browse 入账不计热
  //（热度终式 read=1.0 其余 0），标记只作正样本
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

/** browse 方法族服务方法组（listEntries/browse/browseDomains/browseEntries） */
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
