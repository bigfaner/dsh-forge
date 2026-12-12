// rebuild 再生（stage② A1：文档权威对账——提案 §2.2/§2.4/§2.8）。DB 两缓存表 + FTS5
// 纯派生：整库单事务 DELETE → 从各注册行知识目录 md frontmatter 逐行重建等价（含
// merged_into/redirect 再生与四档 effective_rank 派生）。作用域白名单 = knowledge_entries
// + knowledge_entry_versions + knowledge_fts + knowledge_domains（v6 域对账：补行/保简介/
// 超集清除——同事务）——业务账（knowledge_supersede_ledger /
// knowledge_recall_logs）永不在 rebuild 波及面。文件亡 → 记录亡：库内版本行对账文件缺失
// → 记录随整表重建同步消失，并按缺失前状态发 knowledge-entry-purge 埋点
// （unconfirmed=info / confirmed 与 superseded=warn——已审知识意外丢失应被看见），
// 无孤儿中间态。id 缺席的存量文件不入实体表（skipped 计数——存量收编任务补发 id 后入表）。
import type { SQLInputValue } from 'node:sqlite'
import { existsSync, readFileSync } from 'node:fs'
import type Database from '@dsh-forge/lib-db'
import { MARKER_PATTERN } from '@dsh-forge/lib-path'
import { withImmediateTransaction } from './concurrency.js'
import { parseKnowledgeFile } from './parser.js'
import { scanKnowledgeDir } from './scan.js'
import {
  KNOWLEDGE_PURGE_EVENT,
  KNOWLEDGE_REBUILD_EVENT,
  emitStorageDiag,
  storageDiag,
  type DiagEmitter,
} from './diag.js'

export const ENTRY_STATUS_VALUES = [
  'unconfirmed',
  'confirmed',
  'superseded',
] as const
export type EntryStatus = (typeof ENTRY_STATUS_VALUES)[number]

export type EffectiveRank = 0.2 | 0.4 | 0.6 | 1.0

export interface RebuildReport {
  readonly indexed: number
  readonly skipped: number
  readonly purged: number
}

export interface RebuildOptions {
  readonly emit?: DiagEmitter
  readonly silent?: boolean
}

/**
 * status 归一：stage② 三态外（stage① 遗留 draft/active 等）→ unconfirmed（缺省态——
 * 纯新条目口径；存量收编任务回写正本 status）。
 */
export function normalizeEntryStatus(raw: string): EntryStatus {
  return (ENTRY_STATUS_VALUES as readonly string[]).includes(raw)
    ? (raw as EntryStatus)
    : 'unconfirmed'
}

/** title_norm 归一：小写 + 空白折叠（查重检索索引口径） */
export function normalizeTitleNorm(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, ' ')
}

/**
 * effective_rank 派生优先级链（提案 §2.2，INV-D 机检同源）：
 * merged_into ≠ 空 → 0.2（redirect 沉底）＞ confirmed → 1.0 ＞ unconfirmed → 0.6
 * ＞ supersedes 语义冲突 → 0.4 ＞ superseded → 0.2。
 */
export function deriveEffectiveRank(
  status: EntryStatus,
  mergedInto: string | undefined,
  conflict: boolean,
): EffectiveRank {
  if (mergedInto !== undefined && mergedInto !== '') return 0.2
  if (status === 'confirmed') return 1.0
  if (status === 'unconfirmed') return 0.6
  if (conflict) return 0.4
  return 0.2
}

interface RebuiltVersion {
  readonly id: string
  readonly versionTs: string
  readonly filePath: string
  readonly contentHash: string
  readonly recordedAt: string
  readonly status: EntryStatus
  readonly title: string
  readonly titleNorm: string
  readonly type: string | undefined
  readonly procedureTag: boolean
  readonly mergedInto: string | undefined
  readonly supersedes: string | undefined
  readonly keywords: readonly string[]
  readonly summary: string
  readonly domain: string
  readonly updatedAt: string
}

interface RebuiltEntry {
  readonly id: string
  readonly versions: RebuiltVersion[]
}

/** 单文件解析产物（scan 逐文件 → 版本聚合输入；skipped = 容错跳过计数位） */
interface ParsedVersion {
  readonly version: RebuiltVersion
  readonly domainPath: string
}

/**
 * 权威版本选择：confirmed 版本（多个取最新 version_ts）优先；否则最新 version_ts。
 * （entries 行只投影权威版本——提案 §2.2；其余版本落版本表 + FTS 轻量索引。）
 */
function pickAuthority(versions: readonly RebuiltVersion[]): RebuiltVersion {
  const confirmed = versions.filter((v) => v.status === 'confirmed')
  const pool = confirmed.length > 0 ? confirmed : versions
  return pool.reduce((a, b) => (a.versionTs >= b.versionTs ? a : b))
}

/** supersedes 语义冲突判定：权威版本 supersedes 锚不在本条目版本链内（悬空锚） */
function isConflicting(auth: RebuiltVersion, entry: RebuiltEntry): boolean {
  return (
    auth.supersedes !== undefined &&
    !entry.versions.some((v) => v.versionTs === auth.supersedes)
  )
}

/** 单文件 → 版本产物（契约面通过后；canonical 双轨/id 缺席或非法/撞版本键 = undefined 跳过） */
function parseVersionFile(
  f: {
    absPath: string
    relPath: string
    domainPath: string
    domainDepth: number
    mtimeMs: number
  },
  content: string,
  recordedAt: string,
): ParsedVersion | undefined {
  const outcome = parseKnowledgeFile({
    relPath: f.relPath,
    domainPath: f.domainPath,
    domainDepth: f.domainDepth,
    content,
    mtime: new Date(f.mtimeMs),
  })
  if (!outcome.ok) return undefined
  const { frontmatter: fm, meta } = outcome.entry
  // 双轨归并降指向（1.6）：canonical 在场 = docs 正本承载权威，本条目出索引
  if (meta.canonical !== undefined && meta.canonical !== '') return undefined
  const id = meta.id
  if (id === undefined || id.trim() === '') return undefined // id 缺席：不入实体表（存量收编任务补发 id）
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) return undefined // id 字符集非法（英文+数字+连字符——§2.2）
  const versionTs = meta.versionTs ?? new Date(f.mtimeMs).toISOString() // version_ts 缺席回退 mtime
  const version: RebuiltVersion = {
    id,
    versionTs,
    filePath: f.absPath,
    contentHash: outcome.entry.digest,
    recordedAt,
    status: normalizeEntryStatus(fm.status),
    title: fm.title,
    titleNorm: normalizeTitleNorm(fm.title),
    type: meta.type,
    procedureTag: meta.procedure === true,
    mergedInto: meta.mergedInto,
    supersedes: meta.supersedes,
    keywords: fm.keywords,
    summary: fm.summary,
    domain: outcome.entry.domainPath,
    updatedAt: fm.updated ?? recordedAt,
  }
  return { version, domainPath: f.domainPath }
}

interface ScanAggregate {
  readonly entries: Map<string, RebuiltVersion[]>
  readonly liveFilePaths: Set<string>
  readonly liveDomains: Map<string, Set<string>>
  readonly skipped: number
}

/**
 * 逐注册行扫描 → 解析 → 版本聚合（(id, version_ts) 撞键后到者 skipped）。worktree 目录
 * 跳过（knowledge-worktree-multi-checkout §3.2——MARKER_PATTERN 判别，lib-path 单源）；
 * 目录缺席行 = 零条目（装载期回填径——bug d927e8dc：目录延迟至首次条目写入）。
 */
function collectRebuiltVersions(
  db: Database.Database,
  registryRows: readonly { ws_path: string; knowledge_dir: string }[],
  recordedAt: string,
): ScanAggregate {
  const entries = new Map<string, RebuiltVersion[]>()
  const seenVersionKeys = new Set<string>()
  const liveFilePaths = new Set<string>()
  // 域对账输入：ws_path → 在库条目（入实体表成功）的域集（v6 KNOWLEDGE_DOMAINS——
  // 空域（根文件 domainPath ''）不入域表）
  const liveDomains = new Map<string, Set<string>>()
  let skipped = 0
  for (const row of registryRows) {
    // worktree 目录跳过（knowledge-worktree-multi-checkout §3.2）：worktree 自己的
    // .knowledge/ 不注册、不索引、不读——存量迁移前的残留 worktree 行其目录内容零入索引
    if (
      MARKER_PATTERN.test(row.ws_path) ||
      MARKER_PATTERN.test(row.knowledge_dir)
    )
      continue
    // 目录缺席行 = 零条目（不可达非 ENOENT 仍 fail-loud 由 scanKnowledgeDir 收口）
    if (!existsSync(row.knowledge_dir)) continue
    for (const f of scanKnowledgeDir(row.knowledge_dir)) {
      try {
        const content = readFileSync(f.absPath, 'utf8')
        const parsed = parseVersionFile(f, content, recordedAt)
        if (parsed === undefined) {
          skipped += 1
          continue
        }
        const key = `${parsed.version.id}\u0000${parsed.version.versionTs}`
        if (seenVersionKeys.has(key)) {
          skipped += 1 // 同 (id, version_ts) 撞版本键：后到者跳过
          continue
        }
        seenVersionKeys.add(key)
        liveFilePaths.add(f.absPath)
        if (parsed.domainPath !== '') {
          const set = liveDomains.get(row.ws_path)
          if (set === undefined)
            liveDomains.set(row.ws_path, new Set([parsed.domainPath]))
          else set.add(parsed.domainPath)
        }
        const list = entries.get(parsed.version.id)
        if (list === undefined) entries.set(parsed.version.id, [parsed.version])
        else list.push(parsed.version)
      } catch {
        skipped += 1 // 读取失败（权限/编码）：容错跳过，不硬拒
      }
    }
  }
  return { entries, liveFilePaths, liveDomains, skipped }
}

/** 对账前置：库内版本行文件缺失 → knowledge-entry-purge 分级埋点（随重建同步消失）。
 *  分级口径：级位取自缺失前 entries 投影的 status（LEFT JOIN，entries 行缺席 = NULL）——
 *  unconfirmed = info（纯新稿未审，缺失预期内）；confirmed / superseded / NULL 均 = warn
 * （曾审或已出索引面的意外缺失应被看见——NULL = 版本在而投影行不在的边缘态，按已审面
 *  warn 从严，不静默）。 */
function purgeMissingVersions(
  db: Database.Database,
  opts: RebuildOptions,
  liveFilePaths: ReadonlySet<string>,
): number {
  const priorVersions = db
    .prepare<
      SQLInputValue | undefined,
      {
        id: string
        version_ts: string
        file_path: string
        status: string | null
      }
    >(
      `SELECT v.id, v.version_ts, v.file_path, e.status
         FROM knowledge_entry_versions v LEFT JOIN knowledge_entries e ON e.id = v.id`,
    )
    .all()
  let purged = 0
  for (const prior of priorVersions) {
    if (liveFilePaths.has(prior.file_path)) continue
    purged += 1
    emitStorageDiag(
      opts.emit,
      storageDiag(
        prior.status === 'unconfirmed' ? 'info' : 'warn',
        KNOWLEDGE_PURGE_EVENT,
        `条目版本文件缺失，记录同步删除：${prior.id}@${prior.version_ts}（${prior.file_path}）`,
        { cwd: prior.file_path },
      ),
    )
  }
  return purged
}

interface EntryProjection {
  id: string
  title: string
  titleNorm: string
  type: string | null
  procedureTag: number
  status: EntryStatus
  effectiveRank: EffectiveRank
  confirmedVersionId: string | null
  mergedInto: string | null
  domain: string
  updatedAt: string
  auth: RebuiltVersion
}

/** 权威投影 + 派生列（confirmed 指针 = 最新 confirmed 版——多版取最新 version_ts） */
function buildEntryRows(
  entries: ReadonlyMap<string, RebuiltVersion[]>,
): EntryProjection[] {
  const entryRows: EntryProjection[] = []
  for (const [id, versions] of entries) {
    const auth = pickAuthority(versions)
    const confirmedPool = versions.filter((v) => v.status === 'confirmed')
    const confirmed =
      confirmedPool.length > 0
        ? confirmedPool.reduce((a, b) => (a.versionTs >= b.versionTs ? a : b))
        : undefined
    entryRows.push({
      id,
      title: auth.title,
      titleNorm: auth.titleNorm,
      type: auth.type ?? null,
      procedureTag: auth.procedureTag ? 1 : 0,
      status: auth.status,
      effectiveRank: deriveEffectiveRank(
        auth.status,
        auth.mergedInto,
        isConflicting(auth, { id, versions }),
      ),
      confirmedVersionId: confirmed?.versionTs ?? null,
      mergedInto: auth.mergedInto ?? null,
      domain: auth.domain,
      updatedAt: auth.updatedAt,
      auth,
    })
  }
  return entryRows
}

/**
 * 整库事务重建（BEGIN IMMEDIATE——白名单 = 两缓存表 + FTS；业务账零波及）。
 * v6 域对账（与 entries 重建同事务——提案 §2.2 生命周期三径）：① 新域补行（description
 * NULL）；② 既有行一律不动（简介 upsert 保留——重建不清人工简介，含「有简介无条目」行
 * 保留）；③ 超集清除（无条目且无简介的行删）。对账面 = 注册行全集 ∪ 域表现存 ws_path
 * （注册行已删的悬空 ws_path 同径清算：无简介空行清除、有简介行保留为人工资产；正门
 * 注销径由 registry.remove 级联手删）。
 */
function applyRebuildTransaction(
  db: Database.Database,
  registryRows: readonly { ws_path: string }[],
  entries: ReadonlyMap<string, RebuiltVersion[]>,
  entryRows: readonly EntryProjection[],
  liveDomains: ReadonlyMap<string, Set<string>>,
  recordedAt: string,
): void {
  const insertEntry = db.prepare(
    `INSERT INTO knowledge_entries (
       id, title, title_norm, type, procedure_tag, status, effective_rank,
       confirmed_version_id, merged_into, domain, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  const insertVersion = db.prepare(
    `INSERT INTO knowledge_entry_versions (id, version_ts, file_path, content_hash, recorded_at)
     VALUES (?, ?, ?, ?, ?)`,
  )
  const insertFts = db.prepare(
    `INSERT INTO knowledge_fts (id, title, keywords, summary) VALUES (?, ?, ?, ?)`,
  )
  withImmediateTransaction(db, () => {
    db.prepare(`DELETE FROM knowledge_fts`).run()
    db.prepare(`DELETE FROM knowledge_entry_versions`).run()
    db.prepare(`DELETE FROM knowledge_entries`).run()
    for (const e of entryRows) {
      insertEntry.run(
        e.id,
        e.title,
        e.titleNorm,
        e.type,
        e.procedureTag,
        e.status,
        e.effectiveRank,
        e.confirmedVersionId,
        e.mergedInto,
        e.domain,
        e.updatedAt,
      )
      insertFts.run(e.id, e.title, e.auth.keywords.join(' '), e.auth.summary)
    }
    for (const versions of entries.values()) {
      for (const v of versions) {
        insertVersion.run(
          v.id,
          v.versionTs,
          v.filePath,
          v.contentHash,
          v.recordedAt,
        )
      }
    }
    reconcileDomains(db, registryRows, liveDomains, recordedAt)
  })
}

/** v6 域对账三径（补行/保留/超集清除——见 applyRebuildTransaction 注） */
function reconcileDomains(
  db: Database.Database,
  registryRows: readonly { ws_path: string }[],
  liveDomains: ReadonlyMap<string, Set<string>>,
  recordedAt: string,
): void {
  const selectDomains = db.prepare<
    [string],
    { domain: string; description: string | null }
  >(`SELECT domain, description FROM knowledge_domains WHERE ws_path = ?`)
  const insertDomain = db.prepare<[string, string, string]>(
    `INSERT INTO knowledge_domains (ws_path, domain, description, updated_at) VALUES (?, ?, NULL, ?)`,
  )
  const deleteDomain = db.prepare<[string, string]>(
    `DELETE FROM knowledge_domains WHERE ws_path = ? AND domain = ?`,
  )
  const wsPaths = new Set<string>([
    ...registryRows.map((r) => r.ws_path),
    ...db
      .prepare<SQLInputValue | undefined, { ws_path: string }>(
        `SELECT DISTINCT ws_path FROM knowledge_domains`,
      )
      .all()
      .map((r) => r.ws_path),
  ])
  for (const ws of wsPaths) {
    const existing = selectDomains.all(ws)
    const live = liveDomains.get(ws)
    for (const row of existing) {
      if (row.description === null && !(live?.has(row.domain) ?? false)) {
        deleteDomain.run(ws, row.domain)
      }
    }
    for (const domain of live ?? []) {
      if (!existing.some((row) => row.domain === domain)) {
        insertDomain.run(ws, domain, recordedAt)
      }
    }
  }
}

/**
 * rebuildKnowledgeIndex（整库再生）：注册行全集 → 各知识目录扫描解析 → 版本链聚合 →
 * 单事务 DELETE 两缓存表 + FTS 后全量重建。对账前置：库内版本行 file_path 缺失于盘上
 * 文件集 → purge 埋点（分级）后随重建消失。知识目录不可达 fail-loud 上抛。
 */
export function rebuildKnowledgeIndex(
  db: Database.Database,
  opts: RebuildOptions = {},
): RebuildReport {
  try {
    const registryRows = db
      .prepare<
        SQLInputValue | undefined,
        { ws_path: string; knowledge_dir: string }
      >(`SELECT ws_path, knowledge_dir FROM knowledge_registry ORDER BY ws_path`)
      .all()
    const recordedAt = new Date().toISOString()
    const aggregate = collectRebuiltVersions(db, registryRows, recordedAt)
    const purged = purgeMissingVersions(db, opts, aggregate.liveFilePaths)
    const entryRows = buildEntryRows(aggregate.entries)
    applyRebuildTransaction(
      db,
      registryRows,
      aggregate.entries,
      entryRows,
      aggregate.liveDomains,
      recordedAt,
    )
    emitStorageDiag(
      opts.emit,
      storageDiag(
        opts.silent === true ? 'warn' : 'info',
        KNOWLEDGE_REBUILD_EVENT,
        opts.silent === true
          ? `索引缺失触发静默重建：indexed=${entryRows.length} skipped=${aggregate.skipped} purged=${purged}`
          : `索引重建成功：indexed=${entryRows.length} skipped=${aggregate.skipped} purged=${purged}`,
        { cwd: registryRows.length > 0 ? registryRows[0]!.ws_path : undefined },
      ),
    )
    return { indexed: entryRows.length, skipped: aggregate.skipped, purged }
  } catch (cause) {
    emitStorageDiag(
      opts.emit,
      storageDiag(
        'error',
        KNOWLEDGE_REBUILD_EVENT,
        `索引重建失败：${String(cause)}`,
        {
          stack: cause instanceof Error ? cause.stack : undefined,
        },
      ),
    )
    throw cause
  }
}
