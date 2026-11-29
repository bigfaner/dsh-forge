// e2e 支撑链自持种行器（task-loop-expert-carried-tasks Goal #3——e2e 不再引用
// packages/core 任务域副本；插入函数迁入本文件自持）。直写受控初值，行形状对齐
// 工作区 forge.db 迁移终态；本文件不进生产 import 图。
import type Database from '@dsh-forge/lib-db'
import type { TaskEdgeOrigin } from '@dsh-forge/lib-api/dto/forge'
import type { TaskStatus, TaskType } from '@dsh-forge/lib-api/labels'

/** 种 feature 行（直写库——受控初值：漂移/相位场景） */
export function seedFeature(
  db: Database.Database,
  o: { slug: string; status?: string; createdAt?: string; summary?: string | null },
): string {
  const id = `f-${o.slug}`
  const ts = o.createdAt ?? '2026-01-01T00:00:00.000Z'
  db.prepare(
    `INSERT INTO features (id, slug, title, feature_status, summary, proposal_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`,
  ).run(id, o.slug, `特性 ${o.slug}`, o.status ?? 'prd', o.summary ?? null, ts, ts)
  return id
}

/** 种 task 行（同域直写——受控初值：状态/类型/谱系；slug ≡ 容器 slug 不变量沿袭） */
export function seedTask(
  db: Database.Database,
  containerSlug: string,
  localId: string,
  o: {
    status?: TaskStatus
    type?: TaskType
    sourceTaskId?: string | null
    createdAt?: string
    kind?: 'feature' | 'proposal'
    mode?: string | null
  } = {},
): string {
  const id = `t-${containerSlug}-${localId}`
  const ts = o.createdAt ?? '2026-01-01T00:00:00.000Z'
  const kind = o.kind ?? 'feature'
  const sourceTable = kind === 'feature' ? 'features' : 'proposals'
  const mode = kind === 'feature' ? 'expedition' : (o.mode ?? null)
  db.prepare(
    `INSERT INTO tasks (id, slug, local_id, title, task_type, task_status, source_task_id,
       source_kind, source_id, mode, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, (SELECT id FROM ${sourceTable} WHERE slug = ?), ?, ?, ?)`,
  ).run(
    id,
    containerSlug,
    localId,
    `任务 ${localId}`,
    o.type ?? 'coding-feature',
    o.status ?? 'pending',
    o.sourceTaskId ?? null,
    kind,
    containerSlug,
    mode,
    ts,
    ts,
  )
  return id
}

/** 种边行（task_id=等待方 ← prerequisite_id=前置方；直写受控初态——环构造/双源场景） */
export function seedEdge(
  db: Database.Database,
  waiterId: string,
  prerequisiteId: string,
  origin: TaskEdgeOrigin = 'manual',
): void {
  db.prepare(
    `INSERT INTO task_edges (task_id, prerequisite_id, origin, created_at, updated_at)
     VALUES (?, ?, ?, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
  ).run(waiterId, prerequisiteId, origin)
}

/** 种挂接行（task_session_links——claim 唯一写源未落地，读面直写受控初态） */
export function seedLink(
  db: Database.Database,
  taskId: string,
  sessionId: string,
  o: { createdAt?: string } = {},
): void {
  const ts = o.createdAt ?? '2026-01-01T00:00:00.000Z'
  db.prepare(
    `INSERT INTO task_session_links (task_id, session_id, created_at, updated_at)
     VALUES (?, ?, ?, ?)`,
  ).run(taskId, sessionId, ts, ts)
}

/** 种 record 行（append-only 审计——files/gate JSON 受控负载；verb 开放传参） */
export function seedRecord(
  db: Database.Database,
  taskId: string,
  o: {
    verb?: string
    from?: string
    to?: string
    reason?: string
    summary?: string
    filesJson?: string
    acJson?: string
    recordFieldsJson?: string
    gateJson?: string
    digest?: string
    commitHash?: string
    loopSourced?: boolean
    actor?: string
    sessionId?: string
    createdAt?: string
  } = {},
): void {
  const ts = o.createdAt ?? '2026-01-01T00:00:00.000Z'
  db.prepare(
    `INSERT INTO task_records (task_id, verb, from_status, to_status, reason, summary, files_json,
       ac_json, record_fields_json, gate_json, commit_hash, dispatch_digest, loop_sourced, actor, session_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    taskId,
    o.verb ?? 'add',
    o.from ?? null,
    o.to ?? null,
    o.reason ?? null,
    o.summary ?? null,
    o.filesJson ?? null,
    o.acJson ?? null,
    o.recordFieldsJson ?? null,
    o.gateJson ?? null,
    o.commitHash ?? null,
    o.digest ?? null,
    o.loopSourced === true ? 1 : 0,
    o.actor ?? 'plugin-tool',
    o.sessionId ?? null,
    ts,
    ts,
  )
}
