// queryTask——任务域读动词（core forge/tasks/query.ts 直迁——plugin-task-loop 1.7 内联 +
// v1 schema 列面适配）。定位：任务域只读 prepared statements，零事务零事件（写后事件归写动词）。
// 身份解析：agent 面 TaskRef = { slug; localId } 两显式参 + project_key 归属谓词（共享单库
// ——uq_task_tasks_project_slug_local 查捞），未命中 ERR_TASK_NOT_FOUND。
// include 四节（prerequisites/waitingOnMe/records/sessions）按门控呈现。
// 容器语义 slug 化退役面：hydrateTaskContainer 双轨水化退役（无容器主表——容器摘要 =
// slug 本身）；resolvePhaseGuardFeature 随相位域一并退役（新线零 features 表）。
import type { SQLInputValue } from 'node:sqlite'
import type Database from '@dsh-forge/lib-db'
import { z } from 'zod'
import {
  decodeJson,
  STRING_ARRAY_SCHEMA,
  STRING_JSON_RECORD_SCHEMA,
  STRING_RECORD_SCHEMA,
  type JsonDecodeDiag,
} from './json-decode.js'
import { taskFilesUnion } from './files.js'
import { TaskNotFoundError } from './errors.js'
import {
  createSettlementRepo,
  parseAcResults,
} from '../../db/repositories/settlement-repo.js'
import {
  alignAcResultsToDefinition,
  alignSettledCriterion,
  hasProperPrefixPair,
  parseAcCriteriaJson,
  type AcPrefixHit,
} from './ac-match.js'
import { emitDiagOrFallback } from './errors.js'
import type {
  SessionTaskLinkCard,
  TaskAcResult,
  TaskActor,
  TaskPrerequisiteSummary,
  TaskRecordEntry,
  TaskRef,
  TaskSnapshot,
  TaskStatus,
  TasksVerbDeps,
} from './types.js'

/** task_tasks 行存储形状（v2 17 列 snake_case → TaskSnapshot 映射唯一落点；写动词同域复用） */
export interface TaskStorageRow {
  id: string
  slug: string
  local_id: string
  title: string
  /** task_type 列原值（只读历史词表——新任务恒空串占位，列保留 NOT NULL） */
  task_type: string
  /** 专家指派键（v3 加性列；NULL = 旧任务） */
  expert: string | null
  task_status: TaskStatus
  brief: string | null
  ac_json: string | null
  priority: string | null
  scope_json: string | null
  context_json: string | null
  tiers: string | null
  fix_of_task_id: string | null
  complexity: string
  project_key: string
  created_at: string
  updated_at: string
}

/** task_records 行存储形状（v1 列面——note/payload_json 融合形） */
export interface TaskRecordStorageRow {
  verb: string
  from_status: TaskStatus | null
  to_status: TaskStatus | null
  note: string | null
  payload_json: string | null
  dispatch_digest: string | null
  loop_sourced: number
  actor: TaskActor
  session_id: string | null
  created_at: string
}

export const TASK_COLUMNS = `id, slug, local_id, title, task_type, expert, task_status, brief, ac_json, priority,
  scope_json, context_json, tiers, fix_of_task_id, complexity,
  project_key, created_at, updated_at`

/**
 * 类型标签位口径单源（task-loop-expert-carried-tasks Goal #3）：有 expert 取 expert 键，
 * 无 expert 的旧任务取原 task_type 词表值。一切读面 DTO/进度卡/结算消息同此口径。
 */
export function taskTypeLabelOf(row: {
  task_type: string
  expert: string | null
}): string {
  return row.expert !== null && row.expert !== '' ? row.expert : row.task_type
}

/**
 * tasks 行 → TaskSnapshot（INTEGER 0/1 → boolean；*_json → 解码形；NULL → 键缺席——
 * agent tool 输出面 lossless JSON：显式 undefined 属性值拒绝整个工具结果，缺省可选字段
 * 必须「键缺席」）。
 */
export function toTaskSnapshot(
  row: TaskStorageRow,
  onDiag?: JsonDecodeDiag,
): TaskSnapshot {
  const scope =
    row.scope_json !== null ? parseScopeJson(row.scope_json, onDiag) : undefined
  const context =
    row.context_json !== null
      ? decodeJson(
          row.context_json,
          STRING_RECORD_SCHEMA,
          onDiag,
          'context_json',
        )
      : undefined
  const acceptanceCriteria =
    row.ac_json !== null
      ? decodeJson(row.ac_json, STRING_ARRAY_SCHEMA, onDiag, 'ac_json')
      : undefined
  const tiers =
    row.tiers !== null
      ? decodeJson(row.tiers, STRING_ARRAY_SCHEMA, onDiag, 'tiers')
      : undefined
  return {
    taskId: row.id,
    slug: row.slug,
    localId: row.local_id,
    title: row.title,
    taskType: taskTypeLabelOf(row),
    ...(row.expert !== null && row.expert !== '' ? { expert: row.expert } : {}),
    taskStatus: row.task_status,
    ...(row.brief !== null ? { brief: row.brief } : {}),
    ...(row.priority !== null
      ? { priority: row.priority as TaskSnapshot['priority'] }
      : {}),
    ...(scope !== undefined ? { scope } : {}),
    ...(context !== undefined ? { context } : {}),
    ...(acceptanceCriteria !== undefined ? { acceptanceCriteria } : {}),
    ...(row.fix_of_task_id !== null ? { fixOfTaskId: row.fix_of_task_id } : {}),
    ...(tiers !== undefined ? { tiers } : {}),
    breaking: false, // v2 列退役——三列删除后读取面恒 false（spec 取值表）
    complexity: row.complexity as TaskSnapshot['complexity'],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** scope_json 解码（畸形/劣形负载 → 键缺席——降级不炸读面） */
const TASK_SCOPE_SCHEMA = z.object({
  created: z.array(z.string()).optional(),
  modified: z.array(z.string()).optional(),
  removed: z.array(z.string()).optional(),
})

function parseScopeJson(
  raw: string,
  onDiag?: JsonDecodeDiag,
): TaskSnapshot['scope'] | undefined {
  return decodeJson(raw, TASK_SCOPE_SCHEMA, onDiag, 'scope_json')
}

/** evidence_json runtimeEvidence.tiers 声明形（fields.runtimeEvidence.tiers——缺省组归空）。 */
const EVIDENCE_TIERS_SCHEMA = z.object({
  fields: z
    .object({
      runtimeEvidence: z
        .object({
          tiers: z
            .object({
              integration: z.array(z.string()).optional(),
              unit: z.array(z.string()).optional(),
            })
            .optional(),
        })
        .optional(),
    })
    .optional(),
})

/**
 * evidence_json → 运行期取证的 evidence.tiers 声明投影（fields.runtimeEvidence.tiers——
 * 缺省组归空；结算未申报 runtimeEvidence / 畸形负载 = 键缺席，读面单点不炸）。
 */
function evidenceTiersDeclarationOf(
  raw: string | null,
  onDiag?: JsonDecodeDiag,
):
  | {
      readonly integration: readonly string[]
      readonly unit: readonly string[]
    }
  | undefined {
  const parsed = decodeJson(
    raw ?? '',
    EVIDENCE_TIERS_SCHEMA,
    onDiag,
    'evidence_json',
  )
  if (parsed === undefined) return undefined
  const tiers = parsed.fields?.runtimeEvidence?.tiers
  if (tiers === undefined) return undefined
  return { integration: tiers.integration ?? [], unit: tiers.unit ?? [] }
}

/** 容器摘要（slug 化终态——无容器主表，容器 = slug 本身；zero 水化查询）。 */
export function taskContainerSummary(row: TaskStorageRow): { slug: string } {
  return { slug: row.slug }
}

/**
 * task_records 行 → TaskRecordEntry（note/payload JSON 解码；缺省键缺席——lossless 同
 * toTaskSnapshot 口径）。append-only 读面排序锚 = created_at（id 仅 tiebreaker——机检门）。
 */
export function toTaskRecordEntry(row: TaskRecordStorageRow): TaskRecordEntry {
  const payload =
    row.payload_json !== null
      ? decodeJson(
          row.payload_json,
          STRING_JSON_RECORD_SCHEMA,
          undefined,
          'payload_json',
        )
      : undefined
  return {
    verb: row.verb,
    ...(row.from_status !== null ? { fromStatus: row.from_status } : {}),
    ...(row.to_status !== null ? { toStatus: row.to_status } : {}),
    ...(row.note !== null ? { note: row.note } : {}),
    ...(payload !== undefined ? { payload } : {}),
    loopSourced: row.loop_sourced === 1,
    ...(row.dispatch_digest !== null ? { digest: row.dispatch_digest } : {}),
    actor: row.actor,
    ...(row.session_id !== null ? { sessionId: row.session_id } : {}),
    createdAt: row.created_at,
  }
}

/** files 两形制 schema（历史行旧扁平 string[] / 新行 {created, modified}）。 */
const RECORD_FILES_SCHEMA = z.union([
  z.array(z.string()),
  z.object({
    created: z.array(z.string()).optional(),
    modified: z.array(z.string()).optional(),
  }),
])

/**
 * files 两形制归一解码（历史行旧扁平 string[] / 新行 {created, modified}）：
 * 对象形 → filesCreated/filesModified + files = 平铺并集（taskFilesUnion 单源）；数组形 → files。
 * 畸形/劣形负载 → {}（键全缺席——降级不炸读面）。
 */
export function decodeRecordFiles(raw: string): {
  files?: string[]
  filesCreated?: string[]
  filesModified?: string[]
} {
  const parsed = decodeJson(raw, RECORD_FILES_SCHEMA, undefined, 'payload_json')
  if (parsed === undefined) return {}
  if (Array.isArray(parsed)) return { files: parsed }
  const created = parsed.created
  const modified = parsed.modified
  if (created === undefined && modified === undefined) return {}
  return {
    files: taskFilesUnion({ created, modified }),
    ...(created !== undefined ? { filesCreated: created } : {}),
    ...(modified !== undefined ? { filesModified: modified } : {}),
  }
}

/** 身份解析（TaskRef → 行）：project_key + slug + local_id 三键查捞，未命中 ERR_TASK_NOT_FOUND */
export function resolveTaskRef(
  db: Database.Database,
  projectKey: string,
  taskRef: TaskRef,
): TaskStorageRow {
  const row = db
    .prepare<
      SQLInputValue | undefined,
      TaskStorageRow
    >(`SELECT ${TASK_COLUMNS} FROM task_tasks WHERE project_key = ? AND slug = ? AND local_id = ?`)
    .get(projectKey, taskRef.slug, taskRef.localId)
  if (row === undefined) {
    throw new TaskNotFoundError({ projectKey, taskRef })
  }
  return row
}

/** 身份解析（taskId → 行）：id 代理主键直查，未命中 ERR_TASK_NOT_FOUND（data.taskId 附载） */
export function resolveTaskById(
  db: Database.Database,
  projectKey: string,
  taskId: string,
): TaskStorageRow {
  const row = db
    .prepare<
      SQLInputValue | undefined,
      TaskStorageRow
    >(`SELECT ${TASK_COLUMNS} FROM task_tasks WHERE id = ? AND project_key = ?`)
    .get(taskId, projectKey)
  if (row === undefined) {
    throw new TaskNotFoundError({ projectKey, taskId })
  }
  return row
}

/** isFixTask——fix 判别单源谓词（圆桌处方 5）；实现单点在 fix-predicate.ts（db 层运行时消费不形成 domain⇄db 环），此处 re-export 保持四消费点 import 面不变 */
export { isFixTask } from './fix-predicate.js'

/** 启动对账全域键枚举（task_tasks 去重 project_key，升序稳定——读面 DAO 单点，调用方零裸 SQL） */
export function listDistinctProjectKeys(db: Database.Database): string[] {
  return db
    .prepare<SQLInputValue | undefined, { k: string }>(
      `SELECT DISTINCT project_key AS k FROM task_tasks ORDER BY project_key`,
    )
    .all()
    .map((row) => row.k)
}

/** Interface 1 queryTask 出参（include 四节门控——缺席键缺席） */
export interface QueryTaskResult {
  task: TaskSnapshot
  container: { slug: string }
  prerequisites?: TaskPrerequisiteSummary[]
  waitingOnMe?: TaskPrerequisiteSummary[]
  records?: TaskRecordEntry[]
  sessions?: SessionTaskLinkCard[]
  /**
   * 最新结算的逐条 AC 状态（plugin-task-loop/1.18-b 判例——读面缺口补齐）：有结算史即带出
   * （seq/result/acResults/createdAt），主会话核验 AC 逐条完成状态不再需要直查库。
   */
  latestSettlement?: {
    seq: number
    result: 'success' | 'blocked'
    acResults: TaskAcResult[]
    createdAt: string
    /**
     * 最新结算中不可对齐结算项原文（ac-match 对齐函数判定——ac-criteria-drift 告警与
     * 收口「AC 对账」节同源；全对齐或无定义判据 = 键缺席）。
     */
    unmatchedSettled?: string[]
    /** 卡的交付档位（task_tasks.tiers——未声明 NULL = 键缺席，lossless 同快照口径） */
    tiers?: readonly string[]
    /**
     * 最新结算 evidence.tiers 声明（fields.runtimeEvidence.tiers——缺省组归空；结算未申报
     * 运行期取证或畸形负载 = 键缺席）。
     */
    evidenceTiers?: {
      readonly integration: readonly string[]
      readonly unit: readonly string[]
    }
  }
}

/** Interface 1 queryTask：身份解析 + 容器摘要 + include 四节门控读 */
export async function queryTask(
  deps: TasksVerbDeps,
  input: {
    projectKey: string
    taskRef: TaskRef
    include?: {
      prerequisites?: boolean
      waitingOnMe?: boolean
      records?: boolean
      sessions?: boolean
    }
  },
): Promise<QueryTaskResult> {
  const db = deps.db
  const row = resolveTaskRef(db, input.projectKey, input.taskRef)
  const result: QueryTaskResult = {
    task: toTaskSnapshot(row, deps.onDiag),
    container: taskContainerSummary(row),
  }
  const include = input.include ?? {}

  if (include.prerequisites === true) {
    result.prerequisites = db
      .prepare<SQLInputValue | undefined, TaskPrerequisiteSummary>(
        `SELECT t.slug AS slug, t.local_id AS localId, t.task_status AS taskStatus, e.origin AS origin
         FROM task_edges e JOIN task_tasks t ON t.id = e.prerequisite_id
         WHERE e.task_id = ? ORDER BY t.slug, t.local_id`,
      )
      .all(row.id)
  }

  if (include.waitingOnMe === true) {
    result.waitingOnMe = db
      .prepare<SQLInputValue | undefined, TaskPrerequisiteSummary>(
        `SELECT t.slug AS slug, t.local_id AS localId, t.task_status AS taskStatus
         FROM task_edges e JOIN task_tasks t ON t.id = e.task_id
         WHERE e.prerequisite_id = ? ORDER BY t.slug, t.local_id`,
      )
      .all(row.id)
  }

  if (include.records === true) {
    result.records = readTaskRecords(db, row.id)
  }

  if (include.sessions === true) {
    result.sessions = readTaskSessions(db, row)
  }

  // 最新结算逐条 AC 状态（1.18-b 判例——恒带出，无结算史键缺席）：输出 = 结算项对任务
  // 定义判据（ac_json）的对齐投影（与 spec 投影同一 ac-match 对齐函数——读面无平行实现）；
  // 前缀命中发 aligned-by-prefix 诊断事件（onDiag 注入缝，投影照常）。
  const settlements = createSettlementRepo(db).listByTask(row.id)
  const latest = settlements[settlements.length - 1]
  if (latest !== undefined) {
    const onPrefixAlign =
      deps.onDiag === undefined
        ? undefined
        : (hit: AcPrefixHit) =>
            emitDiagOrFallback(deps.onDiag, {
              level: 'info',
              event: 'aligned-by-prefix',
              message:
                'AC 前缀对齐命中（非相等）：结算项按前缀对齐任务定义判据——投影照常',
              slug: row.slug,
              localId: row.local_id,
              criterion: hit.criterion,
              settledCriterion: hit.settledCriterion,
            })
    // 不可对齐结算项原文（spec §2.2「AC 对账」节读面——与投影同一 ac-match 对齐函数单源；
    // 无定义判据 = 无对齐目标，键缺席）
    const definition = parseAcCriteriaJson(row.ac_json, deps.onDiag)
    const settledItems = parseAcResults(
      latest.ac_results_json ?? '[]',
      deps.onDiag,
    )
    const unmatchedSettled =
      definition.length === 0
        ? []
        : settledItems
            .filter(
              (item, itemIndex) =>
                alignSettledCriterion(item.criterion, definition, itemIndex, {
                  allowPrefix: !hasProperPrefixPair(definition),
                }) === null,
            )
            .map((item) => item.criterion)
    // 档位回显（delivery-tiers-unification——卡的档位与 evidence.tiers 声明；键缺席 lossless）
    const cardTiers =
      row.tiers !== null
        ? decodeJson(row.tiers, STRING_ARRAY_SCHEMA, deps.onDiag, 'tiers')
        : undefined
    const evidenceTiers = evidenceTiersDeclarationOf(
      latest.evidence_json,
      deps.onDiag,
    )
    result.latestSettlement = {
      seq: latest.seq,
      result: latest.result,
      acResults: alignAcResultsToDefinition(
        definition,
        settledItems,
        onPrefixAlign,
      ),
      createdAt: latest.created_at,
      ...(unmatchedSettled.length > 0 ? { unmatchedSettled } : {}),
      ...(cardTiers !== undefined ? { tiers: cardTiers } : {}),
      ...(evidenceTiers !== undefined ? { evidenceTiers } : {}),
    }
  }

  return result
}

/**
 * 记录时间线读（verb/from→to/note/payload/digest——append-only 排序锚 created_at，
 * id 仅 tiebreaker）。2.6 导出：queryTask include.records 与 taskDetail.records 同源单份。
 */
export const RECORDS_BY_TASK_SQL = `SELECT verb, from_status, to_status, note, payload_json,
  dispatch_digest, loop_sourced, actor, session_id, created_at
FROM task_records WHERE task_id = ? ORDER BY created_at, id`

/** 记录时间线读（行 → TaskRecordEntry 映射含 JSON 解码） */
export function readTaskRecords(
  db: Database.Database,
  taskId: string,
): TaskRecordEntry[] {
  return db
    .prepare<
      SQLInputValue | undefined,
      TaskRecordStorageRow
    >(RECORDS_BY_TASK_SQL)
    .all(taskId)
    .map(toTaskRecordEntry)
}

/**
 * 挂接会话双源分型读（单任务面）：links（派发会话——claim upsert-ignore 写）∪
 * records.session_id（执行会话——submit/transition 记录），同会话双侧参与两卡并存。
 */
export function readTaskSessions(
  db: Database.Database,
  row: TaskStorageRow,
): SessionTaskLinkCard[] {
  const base = db.prepare<SQLInputValue | undefined, { session_id: string }>(
    `SELECT session_id FROM task_session_links WHERE task_id = ? ORDER BY created_at, id`,
  )
  const cards: SessionTaskLinkCard[] = base.all(row.id).map((l) => ({
    taskId: row.id,
    slug: row.slug,
    localId: row.local_id,
    title: row.title,
    taskStatus: row.task_status,
    sessionId: l.session_id,
    source: 'link' as const,
  }))
  const recordSessions = db.prepare<
    SQLInputValue | undefined,
    { session_id: string }
  >(
    `SELECT session_id FROM task_records
     WHERE task_id = ? AND session_id IS NOT NULL GROUP BY session_id ORDER BY MIN(created_at), MIN(id)`,
  )
  for (const r of recordSessions.all(row.id)) {
    cards.push({
      taskId: row.id,
      slug: row.slug,
      localId: row.local_id,
      title: row.title,
      taskStatus: row.task_status,
      sessionId: r.session_id,
      source: 'record' as const,
    })
  }
  return cards
}
