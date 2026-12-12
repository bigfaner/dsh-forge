// 服务面共享装配上下文（service.ts 工厂一次构造——语句集/网关/回流账一次备齐，
// 各方法族子模块零再准备；外部行为与单一工厂形态逐项等价）。
import type { SQLInputValue } from 'node:sqlite'
import type Database from '@dsh-forge/lib-db'
import type { RecallVerb } from '@dsh-forge/lib-api/dto/knowledge'
import { createKnowledgeRegistry } from '../storage/registry.js'
import {
  prepareHeatByEntry,
  KNOWLEDGE_HEAT_TERM,
  type RecallRow,
} from './internal.js'
import { createWriteGateway } from './write.js'
import { createSupersedeGateway } from './supersede.js'
import { createScanRegister } from './scan-register.js'
import { createReviewGateway } from './review.js'
import { createRecallFeedbackGateway } from './feedback.js'
import type { KnowledgeServiceDeps } from './service.js'

/** entries 权威投影行（entries + FTS join——v4 行形状） */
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

/** 浏览面条目行 */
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

/** recall_logs 单行插入参数（列序——v7 八新列族：turn_seq/trigger_snap/score/content_snap） */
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

/**
 * 召回写入动词集（写径四值——v7 ck_krl_verb 口径；stage④ 1.7 contracts RecallVerb
 * 四值收口后与读面同一联合）。
 */
export type RecallWriteVerb = RecallVerb

/** 回流滞回账（每对（id, 版本档）限次 + 冷却窗——服务实例内存态；级次与阈值为 config 面） */
export interface BackflowPairState {
  count: number
  windowStart: number
}

/** 服务面装配上下文（语句集 + 网关 + 回流账——工厂一次构造） */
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
  readonly selectHeatByFrontmatterId: Database.Statement<
    SQLInputValue | undefined,
    { frontmatter_id: string; heat: number }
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

/** 服务面网关装配（createServiceContext 网关段——写门/归并/收编/裁决/反馈五面一次构造） */
function createServiceGateways(
  db: ServiceContext['db'],
  emit: DiagEmitterLike | undefined,
  deps: KnowledgeServiceDeps,
): ServiceContext['gateways'] {
  return {
    // ── 写门三法（write.ts 网关——knowledgeDir 每调用期传入） ──
    write: createWriteGateway({ db, emit }),
    // ── distill 归并执行面（supersede.ts——§2.6 裁决 #8 四件套） ──
    supersedes: createSupersedeGateway({ db, emit }),
    // ── 存量收编面（scan-register.ts——scan 只读体检 + register 幂等注册） ──
    scanRegister: createScanRegister({
      db,
      emit,
      resolveDefaultKnowledgeDir: deps.resolveDefaultKnowledgeDir,
      resolveMainWsPath: deps.resolveMainWsPath,
    }),
    // ── 人工裁决写面（review.ts——confirmBatch/rejectBatch/moveEntry/updateEntry/createDomain） ──
    review: createReviewGateway({ db, emit }),
    // ── stage④ 1.5 召回反馈面（feedback.ts——三值应用层校验 + 行级落账/撤销/事件批更） ──
    feedback: createRecallFeedbackGateway({ db, emit }),
  }
}

/**
 * 服务面上下文装配（createKnowledgeService 一次性构造段——语句/网关/回流缺省账）。
 */
export function createServiceContext(
  deps: KnowledgeServiceDeps,
): ServiceContext {
  const { db } = deps
  const emit = deps.emit
  const ENTRY_COLUMNS = `e.rowid AS rid, e.id, e.title, e.status, e.domain AS domain_path, e.effective_rank, e.confirmed_version_id, f.summary, f.keywords`
  // 回流滞回缺省（每对 2 次 / 24h 冷却——§2.4 裁决 9）。分阈跨内核校准（stage③ C1）：
  // 旧词面核 score 为整权词面计分（词命中 ≥2），旧缺省 1 即「词面命中」档；BM25 三因子
  // 核 score = norm(bm25)×rank 因子 + 热度加分（典型关键词命中行 norm≈0.3–0.7），0.25
  // 对应「词面命中且 rank≥0.4」档回流——闸位语义（限次+冷却）原样，仅分阈随核校准。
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
    // fix-11 B 方案·身份统一：派生 key 反查行集（注册行数零星——逐行现派生比对，键基准
    // 双侧 canonical 同域；project_id 列 core randomUUID/null 形态不阻派生键命中）
    selectRegistryWsPaths: db.prepare(`SELECT ws_path FROM knowledge_registry`),
    // SC-1 全域检索改判：registry 全行枚举语句（search 覆盖全部注册域的行集来源，
    // 每调用期现查禁缓存——判例 d24a4464 同口径）。
    // stage④ 1.7：scope 列同捞（entryScopeIndex 来源归属派生——global 行识别）。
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
    // 域简介联查（knowledge-browse-tool 1.1——KNOWLEDGE_DOMAINS 按域全路径，ws_path 键）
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
    selectHeatByFrontmatterId: db.prepare(
      `SELECT frontmatter_id, ${KNOWLEDGE_HEAT_TERM} AS heat FROM knowledge_recall_logs
       WHERE frontmatter_id IS NOT NULL GROUP BY frontmatter_id`,
    ),
    insertRecallLog: db.prepare(
      `INSERT INTO knowledge_recall_logs (
         project_id, call_id, session_id, verb, entry_id, frontmatter_id, title_snap, domain_snap,
         query_json, hit_count, duration_ms, created_at, turn_seq, trigger_snap, score, content_snap
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    // project 过滤豁免声明（roundtable2 M2 防误改）：sessionRecall 行集恒按调用方 project_id
    // 收窄（会话 tab 归因面）——与热度全局聚合（KNOWLEDGE_HEAT_TERM 零 project 维度）语义
    // 不同源，此 WHERE 不得随热度改判去除。
    selectSessionRows: db.prepare<[string, string], RecallRow>(
      `SELECT id AS row_id, call_id, verb, entry_id, frontmatter_id, title_snap, domain_snap, query_json, hit_count, duration_ms, created_at,
              turn_seq, trigger_snap, score, content_snap
        FROM knowledge_recall_logs WHERE project_id = ? AND session_id = ? ORDER BY created_at, id`,
    ),
    // stage③ C1：FTS5 BM25 检索面（仅元数据列——knowledge_fts 列面 = title/keywords/summary，
    // 裁决 #8 声明边界：正文不进检索面，缺失由 knowledge_read/grep 兜底）
    selectFtsBm25: db.prepare(
      `SELECT id, bm25(knowledge_fts) AS bm25 FROM knowledge_fts WHERE knowledge_fts MATCH ?`,
    ),
    // stage③ C2：域简介 upsert（KNOWLEDGE_DOMAINS——setDomainDescription 单写径）
    upsertDomainDescription: db.prepare<[string, string, string, string]>(
      `INSERT INTO knowledge_domains (ws_path, domain, description, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(ws_path, domain) DO UPDATE SET description = excluded.description, updated_at = excluded.updated_at`,
    ),
    // 全局注册行（write scope='global' 目标解析——v7 registry.scope 应用层二值）
    selectGlobalRow: db.prepare(
      `SELECT ws_path, knowledge_dir FROM knowledge_registry WHERE scope = 'global' ORDER BY ws_path LIMIT 1`,
    ),
  }
}
