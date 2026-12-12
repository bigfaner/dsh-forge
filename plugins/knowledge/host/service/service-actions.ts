// 写门/裁决/注册方法族（service.ts action 方法族）：write（scope='global' 全局注册行
// 解析）、read/confirm、scan/register、域简介写径、entryAction 通道面（entryId→slug
// 门面解析）、召回反馈与 search hint 回填。
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { joinDirSegment } from '@dsh-forge/lib-path'
import { z } from 'zod'
import { canonicalWsPath } from '../storage/registry.js'
import { withImmediateTransaction } from '../storage/concurrency.js'
import {
  KNOWLEDGE_CONFIRM_EVENT,
  KNOWLEDGE_DOMAIN_UPDATE_EVENT,
  KNOWLEDGE_ENTRY_MOVE_EVENT,
  KNOWLEDGE_META_EDIT_EVENT,
  KNOWLEDGE_REJECT_EVENT,
  KNOWLEDGE_REGISTER_EVENT,
  emitStorageDiag,
  storageDiag,
} from '../storage/diag.js'
import { validateDomainPath } from './internal.js'
import type { KnowledgeScanReport } from './types.js'
import {
  resolveEntrySlugs,
  runRebuild,
  requireProject,
} from './service-resolve.js'
import { writeRecallLog } from './service-recall-log.js'
import type {
  EntryActionResult,
  KnowledgeConfirmBatchQuery,
  KnowledgeConfirmOutcome,
  KnowledgeConfirmQuery,
  KnowledgeCreateDomainOutcome,
  KnowledgeCreateDomainQuery,
  KnowledgeMoveEntryQuery,
  KnowledgeReadOutcome,
  KnowledgeReadQuery,
  KnowledgeRejectBatchQuery,
  KnowledgeUpdateEntryQuery,
  KnowledgeWriteOutcome,
  KnowledgeWriteQuery,
  RecallFeedbackOutcome,
  RecallFeedbackRequest,
  RegisterProjectWrite,
  SetDomainDescriptionQuery,
} from './types.js'
import type { ServiceContext } from './service-context.js'

const queryJsonHintSchema = z.looseObject({
  hint: z.string().nullable().optional(),
})

async function registerProjectRow(
  ctx: ServiceContext,
  input: RegisterProjectWrite,
): Promise<void> {
  const dir =
    input.knowledgeDir ??
    ctx.deps.resolveDefaultKnowledgeDir?.(input.wsPath) ??
    joinDirSegment(input.wsPath, '.knowledge')
  if (input.skipMaterialize !== true) {
    try {
      mkdirSync(dir, { recursive: true })
    } catch (cause) {
      emitStorageDiag(
        ctx.emit,
        storageDiag(
          'error',
          KNOWLEDGE_REGISTER_EVENT,
          `知识目录建失败，注册行未落：${dir}：${String(cause)}`,
          {
            cwd: input.wsPath,
            projectId: input.projectId,
            stack: cause instanceof Error ? cause.stack : undefined,
          },
        ),
      )
      throw cause
    }
  }
  const row = ctx.registry.upsert(input.wsPath, dir, input.projectId)
  emitStorageDiag(
    ctx.emit,
    storageDiag(
      'info',
      KNOWLEDGE_REGISTER_EVENT,
      `注册行落表：${row.wsPath} → ${row.knowledgeDir}`,
      {
        cwd: input.wsPath,
        projectId: row.projectId ?? input.projectId,
      },
    ),
  )
  try {
    runRebuild(ctx, ctx.deps.rebuild, input.wsPath, {
      emit: ctx.emit,
      silent: true,
    })
  } catch (cause) {
    emitStorageDiag(
      ctx.emit,
      storageDiag(
        'error',
        KNOWLEDGE_REGISTER_EVENT,
        `注册后入库重建失败（首 turn 兜底转 listEntries 静默重建）：${row.wsPath}（${String(cause)}）`,
        {
          cwd: row.wsPath,
          projectId: input.projectId,
          stack: cause instanceof Error ? cause.stack : undefined,
        },
      ),
    )
  }
}

async function writeEntry(
  ctx: ServiceContext,
  q: KnowledgeWriteQuery,
): Promise<KnowledgeWriteOutcome> {
  if (q.scope === 'global') {
    const global = ctx.selectGlobalRow.get()
    if (global === undefined) {
      throw new Error(
        `write(global)：全局知识库未注册（scope='global' 注册行缺席）`,
      )
    }
    return ctx.gateways.write.write(q, global.knowledge_dir, global.ws_path)
  }
  const { knowledgeDir, wsPath } = await requireProject(ctx, q.projectId)
  return ctx.gateways.write.write(q, knowledgeDir, wsPath)
}

async function readEntry(
  ctx: ServiceContext,
  q: KnowledgeReadQuery,
): Promise<KnowledgeReadOutcome> {
  const startMs = Date.now()
  const { knowledgeDir } = await requireProject(ctx, q.projectId)
  const entry = ctx.selectEntryBySlug.get(q.id)
  const outcome = ctx.gateways.write.read(q, knowledgeDir)
  if (outcome.outcome === 'read' && entry !== undefined) {
    writeRecallLog(ctx, {
      projectId: q.projectId,
      callId: randomUUID(),
      sessionId: q.sessionId ?? '',
      verb: 'read',
      hits: [
        {
          entryId: entry.rid,
          frontmatterId: entry.id,
          titleSnap: entry.title,
          domainSnap: entry.domain_path,
          contentSnap: outcome.body,
        },
      ],
      query: { entryId: entry.rid },
      hitCount: 1,
      durationMs: Date.now() - startMs,
      ...(q.turnSeq !== undefined ? { turnSeq: q.turnSeq } : {}),
      ...(q.triggerText !== undefined ? { triggerText: q.triggerText } : {}),
    })
  }
  return outcome
}

async function runEntryBatch(
  ctx: ServiceContext,
  entryIds: readonly number[],
  event: string,
  run: (ids: readonly string[]) => Promise<Map<string, EntryActionResult>>,
): Promise<EntryActionResult[]> {
  const { slugs, slugByEntry } = resolveEntrySlugs(ctx, entryIds)
  const gatewayResults = await run(slugs)
  return entryIds.map((eid): EntryActionResult => {
    const slug = slugByEntry.get(eid)
    if (slug === undefined) {
      emitStorageDiag(
        ctx.emit,
        storageDiag('warn', event, `entryId 未命中：${eid}（actor=human）`),
      )
      return {
        entryId: eid,
        outcome: 'failure',
        code: 'not-found',
        message: `entryId 未命中：${eid}`,
      }
    }
    return (
      gatewayResults.get(slug) ?? {
        entryId: eid,
        outcome: 'failure',
        code: 'not-found',
        message: `条目未回执：${slug}`,
      }
    )
  })
}

async function runEntryAction(
  ctx: ServiceContext,
  q: { projectId: string; entryId: number },
  event: string,
  rejectLabel: string,
  run: (id: string) => Promise<EntryActionResult>,
): Promise<EntryActionResult> {
  const row = ctx.selectEntryByRowid.get(q.entryId)
  if (row === undefined) {
    emitStorageDiag(
      ctx.emit,
      storageDiag(
        'warn',
        event,
        `${rejectLabel}：entryId 未命中 ${q.entryId}（actor=human）`,
        { projectId: q.projectId },
      ),
    )
    return {
      entryId: q.entryId,
      outcome: 'failure',
      code: 'not-found',
      message: `entryId 未命中：${q.entryId}`,
    }
  }
  const result = await run(row.id)
  return result.outcome === 'success'
    ? result
    : { ...result, entryId: q.entryId }
}

async function setDomainDescription(
  ctx: ServiceContext,
  q: SetDomainDescriptionQuery,
): Promise<void> {
  const rejectMsg = (detail: string): never => {
    emitStorageDiag(
      ctx.emit,
      storageDiag(
        'warn',
        KNOWLEDGE_DOMAIN_UPDATE_EVENT,
        `域简介写入拒收：${detail}`,
        { cwd: q.wsPath },
      ),
    )
    throw new Error(`setDomainDescription 拒收：${detail}`)
  }
  const invalid = validateDomainPath(q.domain)
  if (invalid !== undefined) rejectMsg(invalid)
  if (typeof q.description !== 'string' || q.description.trim() === '') {
    rejectMsg('简介缺失（非空一句）')
  }
  const ws = canonicalWsPath(q.wsPath)
  const row = ctx.selectRegistryRow.get(ws)
  if (row === undefined) rejectMsg(`工作区未注册：${ws}`)
  const updatedAt = new Date().toISOString()
  withImmediateTransaction(ctx.db, () => {
    ctx.upsertDomainDescription.run(ws, q.domain, q.description, updatedAt)
  })
  emitStorageDiag(
    ctx.emit,
    storageDiag(
      'info',
      KNOWLEDGE_DOMAIN_UPDATE_EVENT,
      `域简介落表：${ws} / ${q.domain}`,
      { cwd: ws },
    ),
  )
}

function annotateSearchHint(
  ctx: Pick<ServiceContext, 'db'>,
  q: { callId: string; hint: string | null },
): void {
  withImmediateTransaction(ctx.db, () => {
    const rows = ctx.db
      .prepare<
        [string],
        { id: number; query_json: string | null }
      >(`SELECT id, query_json FROM knowledge_recall_logs WHERE call_id = ?`)
      .all(q.callId)
    const update = ctx.db.prepare<[string, number]>(
      `UPDATE knowledge_recall_logs SET query_json = ? WHERE id = ?`,
    )
    for (const row of rows) {
      if (row.query_json === null) continue
      let obj: z.infer<typeof queryJsonHintSchema>
      try {
        const parsed = queryJsonHintSchema.safeParse(JSON.parse(row.query_json))
        if (!parsed.success) continue
        obj = parsed.data
      } catch {
        continue
      }
      if (q.hint === null) delete obj.hint
      else obj.hint = q.hint
      update.run(JSON.stringify(obj), row.id)
    }
  })
}

export function actionMethods(ctx: ServiceContext): {
  registerProject: (input: RegisterProjectWrite) => Promise<void>
  write: (q: KnowledgeWriteQuery) => Promise<KnowledgeWriteOutcome>
  read: (q: KnowledgeReadQuery) => Promise<KnowledgeReadOutcome>
  confirm: (q: KnowledgeConfirmQuery) => Promise<KnowledgeConfirmOutcome>
  scanKnowledge: (q: { projectId: string }) => Promise<KnowledgeScanReport>
  registerKnowledge: ServiceContext['gateways']['scanRegister']['registerKnowledge']
  setDomainDescription: (q: SetDomainDescriptionQuery) => Promise<void>
  supersedeEntry: ServiceContext['gateways']['supersedes']['supersede']
  reinstateEntry: ServiceContext['gateways']['supersedes']['reinstate']
  confirmBatch: (q: KnowledgeConfirmBatchQuery) => Promise<EntryActionResult[]>
  rejectBatch: (q: KnowledgeRejectBatchQuery) => Promise<EntryActionResult[]>
  moveEntry: (q: KnowledgeMoveEntryQuery) => Promise<EntryActionResult>
  updateEntry: (q: KnowledgeUpdateEntryQuery) => Promise<EntryActionResult>
  createDomain: (
    q: KnowledgeCreateDomainQuery,
  ) => Promise<KnowledgeCreateDomainOutcome>
  recallFeedback: (q: RecallFeedbackRequest) => Promise<RecallFeedbackOutcome>
  annotateSearchHint: (q: { callId: string; hint: string | null }) => void
} {
  return {
    registerProject: (input) => registerProjectRow(ctx, input),
    write: (q) => writeEntry(ctx, q),
    read: (q) => readEntry(ctx, q),
    confirm: async (q) => {
      await requireProject(ctx, q.projectId)
      return ctx.gateways.write.confirm(q)
    },
    scanKnowledge: async (q) => {
      const { knowledgeDir } = await requireProject(ctx, q.projectId)
      return ctx.gateways.scanRegister.scanKnowledge(knowledgeDir)
    },
    registerKnowledge: (q) => ctx.gateways.scanRegister.registerKnowledge(q),
    setDomainDescription: (q) => setDomainDescription(ctx, q),
    supersedeEntry: async (q) => {
      const { knowledgeDir } = await requireProject(ctx, q.projectId)
      return ctx.gateways.supersedes.supersede(q, knowledgeDir)
    },
    reinstateEntry: async (q) => {
      await requireProject(ctx, q.projectId)
      return ctx.gateways.supersedes.reinstate(q)
    },
    confirmBatch: async (q) => {
      await requireProject(ctx, q.projectId)
      return runEntryBatch(ctx, q.entryIds, KNOWLEDGE_CONFIRM_EVENT, (ids) =>
        ctx.gateways.review.confirmBatch(ids),
      )
    },
    rejectBatch: async (q) => {
      await requireProject(ctx, q.projectId)
      return runEntryBatch(ctx, q.entryIds, KNOWLEDGE_REJECT_EVENT, (ids) =>
        ctx.gateways.review.rejectBatch(ids),
      )
    },
    moveEntry: async (q) => {
      const { wsPath, knowledgeDir } = await requireProject(ctx, q.projectId)
      return runEntryAction(
        ctx,
        q,
        KNOWLEDGE_ENTRY_MOVE_EVENT,
        '改域拒收',
        (id) =>
          ctx.gateways.review.moveEntry({
            id,
            targetDomain: q.targetDomain,
            wsPath,
            knowledgeDir,
          }),
      )
    },
    updateEntry: async (q) => {
      const { knowledgeDir } = await requireProject(ctx, q.projectId)
      return runEntryAction(
        ctx,
        q,
        KNOWLEDGE_META_EDIT_EVENT,
        '元数据编辑拒收',
        (id) =>
          ctx.gateways.review.updateEntry({
            id,
            title: q.title,
            keywords: q.keywords,
            summary: q.summary,
            body: q.body,
            knowledgeDir,
          }),
      )
    },
    createDomain: async (q) => {
      const { wsPath, knowledgeDir } = await requireProject(ctx, q.projectId)
      return ctx.gateways.review.createDomain({
        domain: q.domain,
        wsPath,
        knowledgeDir,
      })
    },
    recallFeedback: async (q) => ctx.gateways.feedback.apply(q),
    annotateSearchHint: (q) => annotateSearchHint(ctx, q),
  }
}
