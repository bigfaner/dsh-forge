// knowledge-review-ui 1.4 人工裁决写面（提案 §2.1/§2.2——分文件惯例同 supersede/scan-register）：
// confirmBatch/rejectBatch 批量集合操作（单事务 set-based + IN(...)，非门面循环调用——裁决 #8）、
// moveEntry/updateEntry 单条原语、createDomain 树级操作。
// · confirm 批量：文件面正本升格先行（target 最新版 confirmed + 旧 confirmed 版降 superseded，
//   同 write.ts confirm 口径）→ 单 BEGIN IMMEDIATE 事务集合 UPDATE（WHERE id IN(...) AND
//   status='unconfirmed' 条件式——TOCTOU 防线）→ 逐条回执由行集差分取得（already-confirmed
//   = 幂等成功等价，零重复记账）。
// · reject 批量：文件前置逐例预检（失败条目不入 SQL 批、逐条失败回执）→ 文件先删 → 单事务
//   条件式删版本行+FTS+主行（事务序「文件先删→DB 删」，崩溃窗口唯一方向 = 文件亡记录亡，
//   与现役同步删除口径自愈兼容）；recall_logs 热度史保留（事实流水非条目附属物）。
// · moveEntry：文件 rename 先行 → 事务内 upsert（domain 由文件落点推导——崩溃自愈收敛到
//   文件实际位置）；updateEntry：新版本文件落盘 + 旧权威降 superseded（版本链前进 +
//   confirmed_version_id 指针前移）、status 不变、DB 派生列从重写后文件重新解析（不信任
//   入参副本）；createDomain：mkdir + 域行 upsert（description NULL，≤3 层校验共用 write
//   严契约 validateDomainPath）。
// 诊断：四事件域成败两径 emit（knowledge-confirm 复用 / knowledge-reject=warn /
// knowledge-entry-move / knowledge-meta-edit；createDomain 沿用 knowledge-domain-update），
// 经装配期注入发射面——零直落 console。回执 code 封闭字面量联合（contracts
// EntryActionFailureCode 单源；'stale' 码载荷无版本锚，CAS 锚待通道层扩展，暂不触发）。
import type { SQLInputValue } from 'node:sqlite'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import matter from 'gray-matter'
import { z } from 'zod'
import type Database from '@dsh-forge/lib-db'
import type {
  EntryActionFailureCode,
  EntryActionResult,
} from '@dsh-forge/lib-api/dto/knowledge'
import { withImmediateTransaction } from '../storage/concurrency.js'
import { normalizeTitleNorm } from '../storage/rebuild.js'
import {
  KNOWLEDGE_CONFIRM_EVENT,
  KNOWLEDGE_DOMAIN_UPDATE_EVENT,
  KNOWLEDGE_ENTRY_MOVE_EVENT,
  KNOWLEDGE_META_EDIT_EVENT,
  KNOWLEDGE_REJECT_EVENT,
  emitStorageDiag,
  storageDiag,
  type DiagEmitter,
} from '../storage/diag.js'
import { pickAuthority, type FrontmatterValue } from './internal.js'
import { validateDomainPath } from './internal.js'
import {
  guardOverwriteOf,
  yamlRoundtripOk,
  type GitStatusProbe,
} from './write.js'

const matterMetaSchema = z.looseObject({})

/** 裁决面依赖（service 工厂注入） */
export interface ReviewGatewayDeps {
  readonly db: Database.Database
  readonly emit?: DiagEmitter
  /** git status 探针缝（knowledge-worktree-multi-checkout §3.2 覆写保护——缺省 = 生产探针） */
  readonly gitStatusProbe?: GitStatusProbe
}

/** 裁决面语句集与依赖（工厂一次构造——各步零再准备） */
interface ReviewGatewayCtx {
  readonly db: Database.Database
  readonly emit?: DiagEmitter
  readonly guardOverwrite: (filePath: string, event: string) => void
  readonly selectEntry: Database.Statement<[string], ReviewEntryRow>
  readonly selectVersions: Database.Statement<[string], ReviewVersionRow>
  readonly selectDomainRow: Database.Statement<
    [string, string],
    { domain: string }
  >
}

/** entries 行（裁决面消费列——rid 供逐条回执 entryId） */
interface ReviewEntryRow {
  rid: number
  id: string
  status: string
  merged_into: string | null
  confirmed_version_id: string | null
  domain: string
}

/** 版本行 */
interface ReviewVersionRow {
  version_ts: string
  file_path: string
}

/** 单条 slug id 回执集（门面按 entryId 序合并——review.ts 内以 slug id 为工作键） */
type SlugResults = Map<string, EntryActionResult>

/** IN(...) 占位符串（n>0——调用方保证非空） */
function placeholders(n: number): string {
  return `?${',?'.repeat(n - 1)}`
}

/** 失败回执构造 */
function failure(
  entryId: number,
  code: EntryActionFailureCode,
  message: string,
): EntryActionResult {
  return { entryId, outcome: 'failure', code, message }
}

/** 批内 id → status 现查（行集差分回执的事实源——每批现查禁缓存） */
function selectStatusByIds(
  db: Database.Database,
  ids: readonly string[],
): Map<string, string> {
  const rows = db
    .prepare<
      SQLInputValue | undefined,
      { id: string; status: string }
    >(`SELECT id, status FROM knowledge_entries WHERE id IN (${placeholders(ids.length)})`)
    .all(...ids)
  return new Map(rows.map((r) => [r.id, r.status]))
}

/** 批量回执失败集 diag 汇总（warn 单点——confirm/reject 同形） */
function emitBatchFailureDiag(
  emit: DiagEmitter | undefined,
  event: string,
  out: SlugResults,
  label: string,
): void {
  const failedIds = [...out.entries()].filter(
    ([, r]) => r.outcome === 'failure',
  )
  if (failedIds.length > 0) {
    emitStorageDiag(
      emit,
      storageDiag(
        'warn',
        event,
        `${label}：${failedIds.map(([id]) => id).join(', ')}（actor=human）`,
      ),
    )
  }
}

// ── confirm 批量（集合升格 + CAS + 幂等等价） ──

/** confirm 预检（CAS/幂等/版本行三闸——失败逐条回执，成功入 eligible 批；already-confirmed
 *  幂等成功计入 idempotentRids——与升格命中同入 info 汇总计数） */
function collectConfirmEligible(
  ctx: Pick<ReviewGatewayCtx, 'selectEntry' | 'selectVersions'>,
  deduped: readonly string[],
  out: SlugResults,
): {
  eligible: {
    id: string
    rid: number
    target: ReviewVersionRow
    versions: ReviewVersionRow[]
  }[]
  idempotentRids: number[]
} {
  const eligible: {
    id: string
    rid: number
    target: ReviewVersionRow
    versions: ReviewVersionRow[]
  }[] = []
  const idempotentRids: number[] = []
  for (const id of deduped) {
    const row = ctx.selectEntry.get(id)
    if (row === undefined) continue // 门面按 entryId 序兜底 not-found 回执
    if (row.merged_into !== null && row.merged_into !== '') {
      out.set(
        id,
        failure(
          row.rid,
          'cas-failed',
          `条目已归并至 ${row.merged_into}——confirm 拒绝（CAS 前置）`,
        ),
      )
      continue
    }
    if (row.status === 'confirmed') {
      // already-confirmed = 幂等成功等价（零副作用——不进文件面与 SQL 批）
      out.set(id, { entryId: row.rid, outcome: 'success' })
      idempotentRids.push(row.rid)
      continue
    }
    if (row.status !== 'unconfirmed') {
      out.set(
        id,
        failure(
          row.rid,
          'cas-failed',
          `条目状态为 ${row.status}——仅 unconfirmed 可升格`,
        ),
      )
      continue
    }
    const versions = ctx.selectVersions.all(id)
    if (versions.length === 0) {
      out.set(id, failure(row.rid, 'not-found', `条目无版本行：${id}`))
      continue
    }
    eligible.push({
      id,
      rid: row.rid,
      target: versions[versions.length - 1]!,
      versions,
    })
  }
  return { eligible, idempotentRids }
}

/** confirm 文件面先行（正本权威——write.ts confirm 同口径）：target 升 confirmed + confirmed_at；
 *  其余 confirmed 版降 superseded（保 confirmed_at 曾审标记）。文件不可读 = 该条 cas-failed 出批。 */
function rewriteConfirmVersionFiles(
  ctx: Pick<ReviewGatewayCtx, 'emit' | 'guardOverwrite'>,
  eligible: readonly {
    id: string
    rid: number
    target: ReviewVersionRow
    versions: ReviewVersionRow[]
  }[],
  now: string,
  out: SlugResults,
): {
  id: string
  rid: number
  target: ReviewVersionRow
  versions: ReviewVersionRow[]
}[] {
  const batched: {
    id: string
    rid: number
    target: ReviewVersionRow
    versions: ReviewVersionRow[]
  }[] = []
  for (const item of eligible) {
    let ok = true
    for (const v of item.versions) {
      let raw: string
      try {
        raw = readFileSync(v.file_path, 'utf8')
      } catch {
        out.set(
          item.id,
          failure(item.rid, 'cas-failed', `版本文件不可读：${v.file_path}`),
        )
        ok = false
        break
      }
      const parsed = matter(raw)
      const data = { ...parsed.data } as Record<string, FrontmatterValue>
      if (v.version_ts === item.target.version_ts) {
        data.status = 'confirmed'
        data.confirmed_at = now
      } else if (data.status === 'confirmed') {
        data.status = 'superseded'
      } else {
        continue
      }
      // 覆写保护（knowledge-worktree-multi-checkout §3.2）：批量升格正本回写前查未提交改动
      ctx.guardOverwrite(v.file_path, KNOWLEDGE_CONFIRM_EVENT)
      writeFileSync(v.file_path, matter.stringify(parsed.content, data), 'utf8')
    }
    if (ok) batched.push(item)
  }
  return batched
}

/** confirm 单事务集合升格（IN(...) + status='unconfirmed' 条件式——TOCTOU 防线；
 *  权威指针前移逐行值不同不能并入集合语句；FTS 权威面从 target 文件重解析） */
function applyConfirmBatch(
  ctx: Pick<ReviewGatewayCtx, 'db'>,
  batched: readonly { id: string; target: ReviewVersionRow }[],
  now: string,
): void {
  if (batched.length === 0) return
  const batchIds = batched.map((b) => b.id)
  withImmediateTransaction(ctx.db, () => {
    ctx.db
      .prepare(
        `UPDATE knowledge_entries SET status = 'confirmed', effective_rank = 1.0, updated_at = ?
         WHERE id IN (${placeholders(batchIds.length)}) AND status = 'unconfirmed'
           AND (merged_into IS NULL OR merged_into = '')`,
      )
      .run(now, ...batchIds)
    for (const item of batched) {
      ctx.db
        .prepare(
          `UPDATE knowledge_entries SET confirmed_version_id = ? WHERE id = ?`,
        )
        .run(item.target.version_ts, item.id)
      // FTS 权威面刷新（从 target 文件重解析）
      const tf = matter(readFileSync(item.target.file_path, 'utf8'))
        .data as Record<string, FrontmatterValue>
      ctx.db.prepare(`DELETE FROM knowledge_fts WHERE id = ?`).run(item.id)
      ctx.db
        .prepare(
          `INSERT INTO knowledge_fts (id, title, keywords, summary) VALUES (?, ?, ?, ?)`,
        )
        .run(
          item.id,
          typeof tf.title === 'string' ? tf.title : item.id,
          Array.isArray(tf.keywords) ? (tf.keywords as string[]).join(' ') : '',
          typeof tf.summary === 'string' ? tf.summary : '',
        )
    }
  })
}

/** confirm 逐条回执 = 行集差分（升格命中 → success；未命中 = 并发窗口漂移 → cas-failed） */
function collectConfirmReceipts(
  db: Database.Database,
  batched: readonly { id: string; rid: number }[],
  out: SlugResults,
): number[] {
  const succeeded: number[] = []
  if (batched.length === 0) return succeeded
  const statuses = selectStatusByIds(
    db,
    batched.map((b) => b.id),
  )
  for (const item of batched) {
    if (statuses.get(item.id) === 'confirmed') {
      out.set(item.id, { entryId: item.rid, outcome: 'success' })
      succeeded.push(item.rid)
    } else {
      out.set(
        item.id,
        failure(
          item.rid,
          'cas-failed',
          `升格未生效（勾选与执行间状态漂移——TOCTOU 条件式更新未命中）：${item.id}`,
        ),
      )
    }
  }
  return succeeded
}

/** confirmBatch 批量升格编排（预检 → 文件面 → 事务升格 → 行集差分回执 → diag 汇总） */
async function confirmBatch(
  ctx: ReviewGatewayCtx,
  ids: readonly string[],
): Promise<SlugResults> {
  const out: SlugResults = new Map()
  const deduped = [...new Set(ids)]
  const now = new Date().toISOString()
  const { eligible, idempotentRids } = collectConfirmEligible(ctx, deduped, out)
  const batched = rewriteConfirmVersionFiles(ctx, eligible, now, out)
  applyConfirmBatch(ctx, batched, now)
  const succeeded = [
    ...idempotentRids,
    ...collectConfirmReceipts(ctx.db, batched, out),
  ]
  if (succeeded.length > 0) {
    emitStorageDiag(
      ctx.emit,
      storageDiag(
        'info',
        KNOWLEDGE_CONFIRM_EVENT,
        `批量确认升格：${succeeded.length} 条（actor=human，单事务集合）`,
      ),
    )
  }
  emitBatchFailureDiag(ctx.emit, KNOWLEDGE_CONFIRM_EVENT, out, '批量确认失败')
  return out
}

// ── reject 批量（文件前置预检 + 文件先删 + 单事务条件式删除） ──

/** reject 文件前置逐例预检：任一版本文件不可删/不可读 → 该条 precheck-failed，不入 SQL 批 */
function collectRejectable(
  ctx: Pick<ReviewGatewayCtx, 'selectEntry' | 'selectVersions'>,
  deduped: readonly string[],
  out: SlugResults,
): { id: string; rid: number; files: string[] }[] {
  const deletable: { id: string; rid: number; files: string[] }[] = []
  for (const id of deduped) {
    const row = ctx.selectEntry.get(id)
    if (row === undefined) continue // 门面按 entryId 序兜底 not-found 回执
    if (row.status !== 'unconfirmed') {
      // 仅 unconfirmed 可驳回（confirmed 处置走既有 supersede/归档径；redirect/superseded 同拒）
      out.set(
        id,
        failure(
          row.rid,
          'rejected-confirmed',
          `条目状态为 ${row.status}——仅 unconfirmed 可驳回`,
        ),
      )
      continue
    }
    const versions = ctx.selectVersions.all(id)
    if (versions.length === 0) {
      out.set(id, failure(row.rid, 'not-found', `条目无版本行：${id}`))
      continue
    }
    const files: string[] = []
    let precheckOk = true
    for (const v of versions) {
      if (!existsSync(v.file_path)) {
        out.set(
          id,
          failure(row.rid, 'precheck-failed', `版本文件缺失：${v.file_path}`),
        )
        precheckOk = false
        break
      }
      try {
        readFileSync(v.file_path, 'utf8')
      } catch {
        out.set(
          id,
          failure(row.rid, 'precheck-failed', `版本文件不可读：${v.file_path}`),
        )
        precheckOk = false
        break
      }
      files.push(v.file_path)
    }
    if (precheckOk) deletable.push({ id, rid: row.rid, files })
  }
  return deletable
}

/** reject 单事务 set-based 删版本行 + FTS + 主行（主行条件式 status='unconfirmed'——TOCTOU
 *  防线；recall_logs 热度史不触碰——事实流水不篡改）。文件先删由调用方持有（事务序：
 *  文件先删 → DB 删——崩溃窗口唯一方向 = 文件亡记录亡）。 */
function applyRejectBatch(
  db: Database.Database,
  deletable: readonly { id: string }[],
): void {
  if (deletable.length === 0) return
  const batchIds = deletable.map((d) => d.id)
  withImmediateTransaction(db, () => {
    db.prepare(
      `DELETE FROM knowledge_fts WHERE id IN (${placeholders(batchIds.length)})`,
    ).run(...batchIds)
    db.prepare(
      `DELETE FROM knowledge_entry_versions WHERE id IN (${placeholders(batchIds.length)})`,
    ).run(...batchIds)
    db.prepare(
      `DELETE FROM knowledge_entries WHERE id IN (${placeholders(batchIds.length)}) AND status = 'unconfirmed'`,
    ).run(...batchIds)
  })
}

/** rejectBatch 批量驳回编排（预检 → 文件先删 → 事务删除 → 行集差分回执 → diag 汇总） */
async function rejectBatch(
  ctx: ReviewGatewayCtx,
  ids: readonly string[],
): Promise<SlugResults> {
  const out: SlugResults = new Map()
  const deduped = [...new Set(ids)]
  const deletable = collectRejectable(ctx, deduped, out)
  // 文件先删（事务序：文件先删 → DB 删——崩溃窗口唯一方向 = 文件亡记录亡）
  for (const item of deletable) {
    for (const f of item.files) unlinkSync(f)
  }
  applyRejectBatch(ctx.db, deletable)
  // 逐条回执 = 行集差分（主行亡 → success + warn 埋点；行存 = TOCTOU 状态漂移 → cas-failed）
  if (deletable.length > 0) {
    const remaining = selectStatusByIds(
      ctx.db,
      deletable.map((d) => d.id),
    )
    for (const item of deletable) {
      if (!remaining.has(item.id)) {
        out.set(item.id, { entryId: item.rid, outcome: 'success' })
        emitStorageDiag(
          ctx.emit,
          storageDiag(
            'warn',
            KNOWLEDGE_REJECT_EVENT,
            `驳回删除：${item.id}（文件+版本行+FTS 三处清，热度史保留；actor=human）`,
          ),
        )
      } else {
        out.set(
          item.id,
          failure(
            item.rid,
            'cas-failed',
            `驳回未生效（勾选与执行间状态漂移——TOCTOU 条件式删除未命中）：${item.id}`,
          ),
        )
      }
    }
  }
  emitBatchFailureDiag(ctx.emit, KNOWLEDGE_REJECT_EVENT, out, '批量驳回失败')
  return out
}

// ── moveEntry（文件 rename 先行 → 事务 upsert；domain 由文件落点推导） ──

/** 目标域校验（≤3 层 + 域行在场——domain-depth/not-found 逐例拒收） */
function validateMoveTarget(
  ctx: Pick<ReviewGatewayCtx, 'selectDomainRow'>,
  q: { id: string; targetDomain: string; wsPath: string },
): { code: EntryActionFailureCode; message: string } | undefined {
  const domain = q.targetDomain.replace(/\/+$/, '')
  if (domain === '') return undefined
  const invalid = validateDomainPath(domain)
  if (invalid !== undefined) {
    const code: EntryActionFailureCode = invalid.includes('层级超限')
      ? 'domain-depth'
      : 'not-found'
    return { code, message: `目标域非法（${invalid}）：${domain}` }
  }
  if (ctx.selectDomainRow.get(q.wsPath, domain) === undefined) {
    return { code: 'not-found', message: `目标域不存在：${domain}` }
  }
  return undefined
}

/** 文件 rename 先行（domain 唯一事实源 = 文件落点）+ 新落点反解派生域 */
function moveEntryFiles(
  versions: readonly ReviewVersionRow[],
  authority: ReviewVersionRow,
  knowledgeDir: string,
  domain: string,
):
  | { targetDir: string; authorityNew: string; derivedDomain: string }
  | { cause: string } {
  const targetDir = join(
    knowledgeDir,
    ...domain.split('/').filter((s) => s !== ''),
  )
  try {
    mkdirSync(targetDir, { recursive: true })
    for (const v of versions)
      renameSync(v.file_path, join(targetDir, basename(v.file_path)))
  } catch (cause) {
    return { cause: String(cause) }
  }
  // domain 由文件落点推导（不信任入参——authority 新落点反解）
  const authorityNew = join(targetDir, basename(authority.file_path))
  const relDir = dirname(relative(knowledgeDir, authorityNew))
  const derivedDomain = relDir === '.' ? '' : relDir.split(/[\\/]+/).join('/')
  return { targetDir, authorityNew, derivedDomain }
}

/** moveEntry 单条原语（预检 → 文件 rename → 事务投影版本行路径与 entries 域列） */
async function moveEntry(
  ctx: ReviewGatewayCtx,
  q: {
    id: string
    targetDomain: string
    wsPath: string
    knowledgeDir: string
  },
): Promise<EntryActionResult> {
  const failResult = (
    code: EntryActionFailureCode,
    message: string,
  ): EntryActionResult => {
    emitStorageDiag(
      ctx.emit,
      storageDiag('warn', KNOWLEDGE_ENTRY_MOVE_EVENT, `改域拒收：${message}`, {
        cwd: q.id,
      }),
    )
    return failure(0, code, message)
  }
  const invalidTarget = validateMoveTarget(ctx, q)
  if (invalidTarget !== undefined)
    return failResult(invalidTarget.code, invalidTarget.message)
  const row = ctx.selectEntry.get(q.id)
  if (row === undefined) return failResult('not-found', `条目未命中：${q.id}`)
  const versions = ctx.selectVersions.all(q.id)
  if (versions.length === 0)
    return failResult('not-found', `条目无版本行：${q.id}`)
  const authority = pickAuthority(versions, row.confirmed_version_id)
  const domain = q.targetDomain.replace(/\/+$/, '')
  const moved = moveEntryFiles(versions, authority, q.knowledgeDir, domain)
  if ('cause' in moved)
    return failResult('precheck-failed', `文件移动失败：${moved.cause}`)
  const movedAt = new Date().toISOString()
  withImmediateTransaction(ctx.db, () => {
    for (const v of versions) {
      ctx.db
        .prepare(
          `UPDATE knowledge_entry_versions SET file_path = ? WHERE id = ? AND version_ts = ?`,
        )
        .run(join(moved.targetDir, basename(v.file_path)), q.id, v.version_ts)
    }
    ctx.db
      .prepare(
        `UPDATE knowledge_entries SET domain = ?, updated_at = ? WHERE id = ?`,
      )
      .run(moved.derivedDomain, movedAt, q.id)
  })
  emitStorageDiag(
    ctx.emit,
    storageDiag(
      'info',
      KNOWLEDGE_ENTRY_MOVE_EVENT,
      `条目改域：${q.id} ${row.domain || '(根)'} → ${moved.derivedDomain || '(根)'}（文件落点推导；status 不变；actor=human）`,
      { cwd: moved.authorityNew },
    ),
  )
  return { entryId: row.rid, outcome: 'success' }
}

// ── updateEntry（元数据重写：版本链前进 + 指针前移；status 不变；派生列从重写后文件重解析） ──

/** 元数据重写文件面：frontmatter 重写（title/summary/keywords 换新；version_ts 前进 +
 *  supersedes 锚旧权威）→ round-trip 自证 → 覆写守卫 → 新版本落盘 + 旧权威降 superseded。
 *  （对象形态 stringify——matter.stringify(string, fm) 对 string 入参先 matter(body)
 *  解析：正文以 --- 开头时正文被误当 frontmatter，见同缝两处对象形态。） */
function rewriteEntryFiles(
  ctx: Pick<ReviewGatewayCtx, 'guardOverwrite'>,
  q: {
    id: string
    title: string
    keywords: readonly string[]
    summary: string
    body: string
  },
  authority: ReviewVersionRow,
):
  | { serialized: string; newPath: string; versionTs: string }
  | { fail: { code: EntryActionFailureCode; message: string } } {
  let raw: string
  try {
    raw = readFileSync(authority.file_path, 'utf8')
  } catch {
    return {
      fail: {
        code: 'not-found',
        message: `权威文件不可读：${authority.file_path}`,
      },
    }
  }
  const parsed = matter(raw)
  const fm = { ...parsed.data } as Record<string, FrontmatterValue>
  const versionTs = new Date().toISOString()
  fm.title = q.title
  fm.summary = q.summary
  fm.keywords = [...q.keywords]
  fm.version_ts = versionTs
  fm.updated = versionTs
  fm.supersedes = authority.version_ts
  const serialized = matter.stringify({ content: q.body }, fm)
  if (!yamlRoundtripOk(serialized, fm, q.body))
    return {
      fail: {
        code: 'yaml-invalid',
        message: `YAML round-trip 不等值（注入拒收）：${q.id}`,
      },
    }
  // 新版本文件落盘（同域目录）+ 旧权威降 superseded（保 confirmed_at 曾审标记）
  // 覆写保护（knowledge-worktree-multi-checkout §3.2）：authority 降级改写前查未提交改动
  //（守卫先于新版本文件落盘——拒绝时零落盘残留）
  ctx.guardOverwrite(authority.file_path, KNOWLEDGE_META_EDIT_EVENT)
  const fileTs = versionTs.replace(/[-:]/g, '').replace(/\./g, '')
  const newPath = join(dirname(authority.file_path), `${fileTs}.md`)
  writeFileSync(newPath, serialized, 'utf8')
  const oldFm = { ...parsed.data } as Record<string, FrontmatterValue>
  oldFm.status = 'superseded'
  // 同缝对象形态（旧正文可能以 --- 开头——string 形态误解析）
  writeFileSync(
    authority.file_path,
    matter.stringify({ content: parsed.content }, oldFm),
    'utf8',
  )
  return { serialized, newPath, versionTs }
}

/** 元数据编辑 DB 投影（派生列从重写后文件重新解析——不信任入参副本；frontmatter 入口经 schema 取型） */
function projectEntryUpdate(
  ctx: Pick<ReviewGatewayCtx, 'db'>,
  q: { id: string; title: string },
  rewritten: { serialized: string; newPath: string; versionTs: string },
): void {
  const digest = createHash('sha256')
    .update(rewritten.serialized, 'utf8')
    .digest('hex')
  const nf = matterMetaSchema
    .catch({})
    .parse(matter(readFileSync(rewritten.newPath, 'utf8')).data)
  const newTitle = typeof nf.title === 'string' ? nf.title : q.id
  const newKeywords = Array.isArray(nf.keywords)
    ? (nf.keywords as string[]).join(' ')
    : ''
  const newSummary = typeof nf.summary === 'string' ? nf.summary : ''
  const editedAt = new Date().toISOString()
  withImmediateTransaction(ctx.db, () => {
    ctx.db
      .prepare(
        `INSERT INTO knowledge_entry_versions (id, version_ts, file_path, content_hash, recorded_at) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        q.id,
        rewritten.versionTs,
        rewritten.newPath,
        digest,
        rewritten.versionTs,
      )
    // status 不变（人工裁决 = 终审当场完成）；confirmed_version_id 指针前移
    ctx.db
      .prepare(
        `UPDATE knowledge_entries SET title = ?, title_norm = ?, confirmed_version_id = ?, updated_at = ? WHERE id = ?`,
      )
      .run(
        newTitle,
        normalizeTitleNorm(newTitle),
        rewritten.versionTs,
        editedAt,
        q.id,
      )
    ctx.db.prepare(`DELETE FROM knowledge_fts WHERE id = ?`).run(q.id)
    ctx.db
      .prepare(
        `INSERT INTO knowledge_fts (id, title, keywords, summary) VALUES (?, ?, ?, ?)`,
      )
      .run(q.id, newTitle, newKeywords, newSummary)
  })
}

/** updateEntry 单条原语（文件面重写 → DB 投影 → diag） */
async function updateEntry(
  ctx: ReviewGatewayCtx,
  q: {
    id: string
    title: string
    keywords: readonly string[]
    summary: string
    body: string
    knowledgeDir: string
  },
): Promise<EntryActionResult> {
  const failResult = (
    code: EntryActionFailureCode,
    message: string,
  ): EntryActionResult => {
    emitStorageDiag(
      ctx.emit,
      storageDiag(
        'warn',
        KNOWLEDGE_META_EDIT_EVENT,
        `元数据编辑拒收：${message}`,
        { cwd: q.id },
      ),
    )
    return failure(0, code, message)
  }
  const row = ctx.selectEntry.get(q.id)
  if (row === undefined) return failResult('not-found', `条目未命中：${q.id}`)
  const versions = ctx.selectVersions.all(q.id)
  if (versions.length === 0)
    return failResult('not-found', `条目无版本行：${q.id}`)
  const authority = pickAuthority(versions, row.confirmed_version_id)
  const rewritten = rewriteEntryFiles(ctx, q, authority)
  if ('fail' in rewritten)
    return failResult(rewritten.fail.code, rewritten.fail.message)
  projectEntryUpdate(ctx, q, rewritten)
  emitStorageDiag(
    ctx.emit,
    storageDiag(
      'info',
      KNOWLEDGE_META_EDIT_EVENT,
      `元数据编辑：${q.id}@${rewritten.versionTs}（版本链前进 supersedes ${authority.version_ts}，status 保持 ${row.status}；actor=human）`,
      { cwd: rewritten.newPath },
    ),
  )
  return { entryId: row.rid, outcome: 'success' }
}

// ── createDomain（mkdir + 域行 upsert；description NULL；≤3 层校验与 write 严契约同函数） ──

/** createDomain 树级操作（校验 → mkdir → 域行 upsert（已存在域幂等，保留既有 description）） */
async function createDomain(
  ctx: ReviewGatewayCtx,
  q: { domain: string; wsPath: string; knowledgeDir: string },
): Promise<
  | { outcome: 'success' }
  | { outcome: 'failure'; code: EntryActionFailureCode; message: string }
> {
  const invalid = validateDomainPath(q.domain)
  if (invalid !== undefined) {
    const message = `域路径拒收（${invalid}）：${q.domain}`
    emitStorageDiag(
      ctx.emit,
      storageDiag(
        'warn',
        KNOWLEDGE_DOMAIN_UPDATE_EVENT,
        `新建域拒收：${message}`,
      ),
    )
    return { outcome: 'failure', code: 'domain-depth', message }
  }
  const domain = q.domain.replace(/\/+$/, '')
  try {
    mkdirSync(join(q.knowledgeDir, ...domain.split('/')), { recursive: true })
  } catch (cause) {
    const message = `目录创建失败：${q.domain}（${String(cause)}）`
    emitStorageDiag(
      ctx.emit,
      storageDiag(
        'warn',
        KNOWLEDGE_DOMAIN_UPDATE_EVENT,
        `新建域失败：${message}`,
      ),
    )
    return { outcome: 'failure', code: 'domain-depth', message }
  }
  const updatedAt = new Date().toISOString()
  withImmediateTransaction(ctx.db, () => {
    ctx.db
      .prepare(
        `INSERT INTO knowledge_domains (ws_path, domain, description, updated_at) VALUES (?, ?, NULL, ?)
         ON CONFLICT(ws_path, domain) DO UPDATE SET updated_at = excluded.updated_at`,
      )
      .run(q.wsPath, domain, updatedAt)
  })
  emitStorageDiag(
    ctx.emit,
    storageDiag(
      'info',
      KNOWLEDGE_DOMAIN_UPDATE_EVENT,
      `新建域落位：${q.wsPath} / ${domain}（description NULL）`,
      { cwd: q.wsPath },
    ),
  )
  return { outcome: 'success' }
}

/** 人工裁决面工厂（service.ts 注入 db/emit；wsPath/knowledgeDir 每调用期传入——无缓存快照） */
export function createReviewGateway(deps: ReviewGatewayDeps) {
  const { db, emit } = deps
  const ctx: ReviewGatewayCtx = {
    db,
    ...(emit !== undefined ? { emit } : {}),
    guardOverwrite: guardOverwriteOf(deps),
    selectEntry: db.prepare<[string], ReviewEntryRow>(
      `SELECT rowid AS rid, id, status, merged_into, confirmed_version_id, domain FROM knowledge_entries WHERE id = ?`,
    ),
    selectVersions: db.prepare<[string], ReviewVersionRow>(
      `SELECT version_ts, file_path FROM knowledge_entry_versions WHERE id = ? ORDER BY version_ts`,
    ),
    selectDomainRow: db.prepare<[string, string], { domain: string }>(
      `SELECT domain FROM knowledge_domains WHERE ws_path = ? AND domain = ?`,
    ),
  }
  return {
    confirmBatch: (ids: readonly string[]) => confirmBatch(ctx, ids),
    rejectBatch: (ids: readonly string[]) => rejectBatch(ctx, ids),
    moveEntry: (q: Parameters<typeof moveEntry>[1]) => moveEntry(ctx, q),
    updateEntry: (q: Parameters<typeof updateEntry>[1]) => updateEntry(ctx, q),
    createDomain: (q: {
      domain: string
      wsPath: string
      knowledgeDir: string
    }) => createDomain(ctx, q),
  }
}
