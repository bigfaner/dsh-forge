// 服务面共享装配上下文（service.ts 工厂一次构造——语句集/网关/回流账一次备齐，
// 各方法族子模块零再准备；外部行为与单一工厂形态逐项等价）。
import type { SQLInputValue } from 'node:sqlite'
import type Database from '@dsh-forge/lib-db'
import type { RecallVerb } from '@dsh-forge/lib-api/dto/knowledge'
import { createKnowledgeRegistry } from '../storage/registry.js'
import {
  prepareHeatByEntry,
  prepareRecallDigest,
  type RecallRow,
} from './internal.js'
import { createWriteGateway } from './write.js'
import { createSupersedeGateway } from './supersede.js'
import { createScanRegister } from './scan-register.js'
import { createReviewGateway } from './review.js'
import { createRecallFeedbackGateway } from './feedback.js'
import type { KnowledgeServiceDeps } from './service.js'

export interface EntryRow {
  rid: number
  id: string
  title: string
  summary: string
  keywords: string
  status: string
  domain_path: string
  effective_rank: number
  confirmed_version_id: string | null
}

export interface BrowseEntryRow {
  rid: number
  id: string
  title: string
  summary: string
  keywords: string
  status: string
  domain_path: string
  effective_rank: number
  confirmed_version_id: string | null
}

export type RecallLogParams = readonly [
  projectId: string,
  callId: string,
  sessionId: string,
  verb: RecallWriteVerb,
  entryId: number | null,
  frontmatterId: string | null,
  titleSnap: string | null,
  domainSnap: string | null,
  queryJson: string,
  hitCount: number,
  durationMs: number,
  createdAt: string,
  turnSeq: number | null,
  triggerSnap: string | null,
  score: number | null,
  contentSnap: string | null,
]

export type RecallWriteVerb = RecallVerb

export interface BackflowPairState {
  count: number
  windowStart: number
}

export interface ServiceContext {
  readonly db: Database.Database
  readonly emit?: DiagEmitterLike
  readonly deps: KnowledgeServiceDeps
  readonly registry: ReturnType<typeof createKnowledgeRegistry>
  readonly gateways: {
    readonly write: ReturnType<typeof createWriteGateway>
    readonly supersedes: ReturnType<typeof createSupersedeGateway>
    readonly review: ReturnType<typeof createReviewGateway>
    readonly scanRegister: ReturnType<typeof createScanRegister>
    readonly feedback: ReturnType<typeof createRecallFeedbackGateway>
  }
  readonly backflow: {
    readonly cfg: Record<
      'maxPerPair' | 'cooldownMs' | 'conflictThreshold' | 'supersededThreshold',
      number
    >
    readonly ledger: Map<string, BackflowPairState>
  }
  readonly selectRegistryRow: Database.Statement<
    SQLInputValue | undefined,
    { ws_path: string; knowledge_dir: string }
  >
  readonly selectWsPathByProjectId: Database.Statement<
    [string],
    { ws_path: string }
  >
  readonly selectRegistryWsPaths: Database.Statement<
    SQLInputValue | undefined,
    { ws_path: string }
  >
  readonly selectRegistryDirs: Database.Statement<
    SQLInputValue | undefined,
    { knowledge_dir: string; scope: string }
  >
  readonly selectVersionPaths: Database.Statement<
    SQLInputValue | undefined,
    { id: string; file_path: string }
  >
  readonly selectAll: Database.Statement<SQLInputValue | undefined, EntryRow>
  readonly selectByDomain: Database.Statement<[string, string], EntryRow>
  readonly browseAllStmt: Database.Statement<
    SQLInputValue | undefined,
    BrowseEntryRow
  >
  readonly browseByDomainStmt: Database.Statement<
    [string, string],
    BrowseEntryRow
  >
  readonly domainDescStmt: Database.Statement<
    [string],
    { domain: string; description: string | null }
  >
  readonly selectEntryByRowid: Database.Statement<[number], BrowseEntryRow>
  readonly selectEntryBySlug: Database.Statement<[string], EntryRow>
  readonly selectAuthorityFile: Database.Statement<
    [string],
    { version_ts: string; file_path: string }
  >
  readonly selectHeatByEntry: Database.Statement<
    SQLInputValue | undefined,
    { entry_id: number; heat: number }
  >
  /** 召回账 digest（heatByEntry 全表动词有界缓存失效锚——internal prepareRecallDigest 单源） */
  readonly selectRecallDigest: ReturnType<typeof prepareRecallDigest>
  /**
   * heatByEntry 全表动词的有界缓存（单槽——digest 未变直接复用上次全表聚合；
   * 召回账写入改 digest 即失效，N-6）。
   */
  heatCache: { digest: string; map: ReadonlyMap<number, number> | undefined }
  /** 域树窄行（browse 树聚合——实体表两标量列，零 FTS JOIN 零逐卡派生，N-6） */
  readonly selectTreeRows: Database.Statement<
    SQLInputValue | undefined,
    { domain_path: string; status: string }
  >
  readonly insertRecallLog: Database.Statement
  readonly selectSessionRows: Database.Statement<[string, string], RecallRow>
  readonly selectFtsBm25: Database.Statement<
    [string],
    { id: string; bm25: number }
  >
  readonly upsertDomainDescription: Database.Statement<
    [string, string, string, string]
  >
  readonly selectGlobalRow: Database.Statement<
    SQLInputValue | undefined,
    { ws_path: string; knowledge_dir: string }
  >
}

type DiagEmitterLike = import('../storage/diag.js').DiagEmitter

function createServiceGateways(
  db: ServiceContext['db'],
  emit: DiagEmitterLike | undefined,
  deps: KnowledgeServiceDeps,
): ServiceContext['gateways'] {
  return {
    write: createWriteGateway({ db, emit }),
    supersedes: createSupersedeGateway({ db, emit }),
    scanRegister: createScanRegister({
      db,
      emit,
      resolveDefaultKnowledgeDir: deps.resolveDefaultKnowledgeDir,
      resolveMainWsPath: deps.resolveMainWsPath,
    }),
    review: createReviewGateway({ db, emit }),
    feedback: createRecallFeedbackGateway({ db, emit }),
  }
}

export function createServiceContext(
  deps: KnowledgeServiceDeps,
): ServiceContext {
  const { db } = deps
  const emit = deps.emit
  const ENTRY_COLUMNS = `e.rowid AS rid, e.id, e.title, e.status, e.domain AS domain_path, e.effective_rank, e.confirmed_version_id, f.summary, f.keywords`
  const DEFAULT_BACKFLOW = {
    maxPerPair: 2,
    cooldownMs: 24 * 60 * 60 * 1000,
    conflictThreshold: 0.25,
    supersededThreshold: 0.25,
  }
  return {
    db,
    ...(emit !== undefined ? { emit } : {}),
    deps,
    registry: createKnowledgeRegistry(db),
    gateways: createServiceGateways(db, emit, deps),
    backflow: {
      cfg: { ...DEFAULT_BACKFLOW, ...deps.backflow },
      ledger: new Map(),
    },
    selectRegistryRow: db.prepare(
      `SELECT ws_path, knowledge_dir FROM knowledge_registry WHERE ws_path = ?`,
    ),
    selectWsPathByProjectId: db.prepare<[string], { ws_path: string }>(
      `SELECT ws_path FROM knowledge_registry WHERE project_id = ?`,
    ),
    selectRegistryWsPaths: db.prepare(`SELECT ws_path FROM knowledge_registry`),
    selectRegistryDirs: db.prepare(
      `SELECT knowledge_dir, scope FROM knowledge_registry`,
    ),
    selectVersionPaths: db.prepare(
      `SELECT id, file_path FROM knowledge_entry_versions`,
    ),
    selectAll: db.prepare(
      `SELECT ${ENTRY_COLUMNS} FROM knowledge_entries e JOIN knowledge_fts f ON f.id = e.id`,
    ),
    selectByDomain: db.prepare<[string, string], EntryRow>(
      `SELECT ${ENTRY_COLUMNS} FROM knowledge_entries e JOIN knowledge_fts f ON f.id = e.id
       WHERE (e.domain = ? OR e.domain LIKE ? ESCAPE '\\')`,
    ),
    browseAllStmt: db.prepare(
      `SELECT ${ENTRY_COLUMNS} FROM knowledge_entries e JOIN knowledge_fts f ON f.id = e.id ORDER BY e.domain, e.id`,
    ),
    browseByDomainStmt: db.prepare<[string, string], BrowseEntryRow>(
      `SELECT ${ENTRY_COLUMNS} FROM knowledge_entries e JOIN knowledge_fts f ON f.id = e.id
       WHERE (e.domain = ? OR e.domain LIKE ? ESCAPE '\\') ORDER BY e.domain, e.id`,
    ),
    domainDescStmt: db.prepare(
      `SELECT domain, description FROM knowledge_domains WHERE ws_path = ?`,
    ),
    selectEntryByRowid: db.prepare(
      `SELECT ${ENTRY_COLUMNS} FROM knowledge_entries e JOIN knowledge_fts f ON f.id = e.id WHERE e.rowid = ?`,
    ),
    selectEntryBySlug: db.prepare(
      `SELECT ${ENTRY_COLUMNS} FROM knowledge_entries e JOIN knowledge_fts f ON f.id = e.id WHERE e.id = ?`,
    ),
    selectAuthorityFile: db.prepare(
      `SELECT version_ts, file_path FROM knowledge_entry_versions WHERE id = ? ORDER BY version_ts DESC`,
    ),
    selectHeatByEntry: prepareHeatByEntry(db),
    selectRecallDigest: prepareRecallDigest(db),
    heatCache: { digest: '', map: undefined },
    selectTreeRows: db.prepare(
      `SELECT domain AS domain_path, status FROM knowledge_entries`,
    ),
    insertRecallLog: db.prepare(
      `INSERT INTO knowledge_recall_logs (
         project_id, call_id, session_id, verb, entry_id, frontmatter_id, title_snap, domain_snap,
         query_json, hit_count, duration_ms, created_at, turn_seq, trigger_snap, score, content_snap
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    selectSessionRows: db.prepare<[string, string], RecallRow>(
      `SELECT id AS row_id, call_id, verb, entry_id, frontmatter_id, title_snap, domain_snap, query_json, hit_count, duration_ms, created_at,
              turn_seq, trigger_snap, score, content_snap
        FROM knowledge_recall_logs WHERE project_id = ? AND session_id = ? ORDER BY created_at, id`,
    ),
    selectFtsBm25: db.prepare(
      `SELECT id, bm25(knowledge_fts) AS bm25 FROM knowledge_fts WHERE knowledge_fts MATCH ?`,
    ),
    upsertDomainDescription: db.prepare<[string, string, string, string]>(
      `INSERT INTO knowledge_domains (ws_path, domain, description, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(ws_path, domain) DO UPDATE SET description = excluded.description, updated_at = excluded.updated_at`,
    ),
    selectGlobalRow: db.prepare(
      `SELECT ws_path, knowledge_dir FROM knowledge_registry WHERE scope = 'global' ORDER BY ws_path LIMIT 1`,
    ),
  }
}
