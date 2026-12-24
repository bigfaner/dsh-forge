// bugs 域 resolve/update 动词步骤拆分（createBugsService 私有步骤——依赖单向：
// service → 本件；deps/locate/report 经 BugVerbCtx 显式传参，零回指 service 运行时）。
// 三个终态 outcome 各自独立步骤函数 + updateBug 的 patch 构建步骤。
import { BUG_CLOSE_KINDS } from '@dsh-forge/lib-api/dto/bugs'
import type {
  BugCard,
  ResolveBugInput,
  UpdateBugInput,
} from '@dsh-forge/lib-api/dto/bugs'
import type {
  BugsRepo,
  BugResolvePatch,
  BugUpdatePatch,
} from '../db/repositories/bugs.js'
import type { BugRow } from '../db/row-types.js'
import {
  BugAlreadyResolvedError,
  BugCloseKindRequiredError,
  BugCoverageDeclarationRequiredError,
  BugDuplicateOfInvalidError,
  BugRecurrenceCycleError,
  BugRecurrenceDanglingError,
  BugRecurrenceInvalidError,
  BugSummaryTooLongError,
  CommitHashRequiredError,
  ReasonRequiredError,
} from './errors.js'
import {
  detectRecurrenceCycle,
  parseBugCoverageDeclaration,
  parseBugRef,
  projectBug,
} from './recurrence.js'
import {
  GIT_IDENTITY_FALLBACK,
  resolveFixEvidence,
  resolveGitIdentity,
  type GitExecFile,
} from './git-lookup.js'
import {
  BUG_SUMMARY_MAX_CHARS,
  appendRevisionSection,
} from './revision-section.js'
import type { BugsServiceDeps } from './service.js'

/** 动词步骤协作面（service 装配一次传入——deps 显式传参缝） */
export interface BugVerbCtx {
  readonly deps: BugsServiceDeps
  readonly execFile: GitExecFile
  /** 定位本行（404 + 归属圈定守卫——service 闭包单点） */
  locate(
    projectId: string,
    bugId: string,
  ): Promise<{ key: string; row: BugRow }>
  /** 失败路径 warn 留痕（service report 单出口） */
  report(event: 'bug-git-identity' | 'bug-git-evidence', message: string): void
}

/** unresolved 终态（open→unresolved 单向；reason 必填；resolveIfOpen 单语句守卫收口并发窗口） */
export async function resolveUnresolvedOutcome(
  ctx: BugVerbCtx,
  input: ResolveBugInput,
): Promise<BugCard> {
  const { deps, locate } = ctx
  const reason = (input.unresolvedReason ?? '').trim()
  if (reason === '') throw new ReasonRequiredError({ verb: 'resolveBug' })
  const { row } = await locate(input.projectId, input.bugId)
  if (row.bugStatus !== 'open') {
    throw new BugAlreadyResolvedError({
      projectId: input.projectId,
      bugId: input.bugId,
      current: row.bugStatus,
    })
  }
  const patch: BugResolvePatch = {
    bugStatus: 'unresolved',
    unresolvedReason: reason,
    updatedAt: new Date().toISOString(),
  }
  if (!deps.bugs.resolveIfOpen(input.bugId, patch)) {
    // 并发窗口收口：零行更新 = 他方已终态——按库内现值拒绝
    throw new BugAlreadyResolvedError({
      projectId: input.projectId,
      bugId: input.bugId,
      current: deps.bugs.get(input.bugId)?.bugStatus ?? 'open',
    })
  }
  deps.notify?.(input.projectId)
  return projectBug(deps.bugs.get(input.bugId)!)
}

/** closed 终态（非代码缺陷｜不修｜重复——修正面 v2）：close_reason 必填（服务层校验，
 * 同 unresolved_reason 先例）；close_kind 词表校验；duplicate 另必带 duplicate_of
 *（存在、非 closed、非自指——目标后续 closed 不级联）；不要求 commit_hash；
 * close 动作写一条 bug_revisions（bug_status: open → closed，note = close_reason）。 */
export async function resolveClosedOutcome(
  ctx: BugVerbCtx,
  input: ResolveBugInput,
): Promise<BugCard> {
  const { deps, locate } = ctx
  const closeReason = (input.closeReason ?? '').trim()
  if (closeReason === '') throw new ReasonRequiredError({ verb: 'resolveBug' })
  const closeKind = input.closeKind
  if (
    closeKind === undefined ||
    !(BUG_CLOSE_KINDS as readonly string[]).includes(closeKind)
  ) {
    throw new BugCloseKindRequiredError(
      closeKind !== undefined ? { closeKind } : {},
    )
  }
  const { key, row } = await locate(input.projectId, input.bugId)
  if (row.bugStatus !== 'open') {
    throw new BugAlreadyResolvedError({
      projectId: input.projectId,
      bugId: input.bugId,
      current: row.bugStatus,
    })
  }
  let duplicateOf: string | undefined
  if (closeKind === 'duplicate') {
    duplicateOf = requireDuplicateTarget(deps.bugs, key, input)
  }
  const now = new Date().toISOString()
  const patch: BugResolvePatch = {
    bugStatus: 'closed',
    closeKind,
    closeReason,
    ...(duplicateOf !== undefined ? { duplicateOf } : {}),
    updatedAt: now,
  }
  // 主行写与留痕写同事务（留痕写失败一并回滚主行——三径事务口径统一，update_bug 环检测径同款机械）
  deps.bugs.runInTransaction(() => {
    if (!deps.bugs.resolveIfOpen(input.bugId, patch)) {
      // 并发窗口收口：零行更新 = 他方已终态——按库内现值拒绝
      throw new BugAlreadyResolvedError({
        projectId: input.projectId,
        bugId: input.bugId,
        current: deps.bugs.get(input.bugId)?.bugStatus ?? 'open',
      })
    }
    deps.bugs.insertRevision({
      bugId: input.bugId,
      revisedAt: now,
      revisionSeq: deps.bugs.listRevisions(input.bugId).length + 1,
      fieldsChangedJson: JSON.stringify({
        bugStatus: { before: 'open', after: 'closed' },
        closeKind: { before: null, after: closeKind },
        closeReason: { before: null, after: closeReason },
        ...(duplicateOf !== undefined
          ? { duplicateOf: { before: null, after: duplicateOf } }
          : {}),
      }),
      note: closeReason,
    })
  })
  deps.notify?.(input.projectId)
  return projectBug(deps.bugs.get(input.bugId)!)
}

/** duplicate 目标预检（存在、非 closed、非自指——同 project_key 圈定） */
function requireDuplicateTarget(
  deps: BugsRepo,
  key: string,
  input: ResolveBugInput,
): string {
  const raw = (input.duplicateOf ?? '').trim()
  if (raw === '')
    throw new BugDuplicateOfInvalidError({
      duplicateOf: '',
      reason: 'missing',
    })
  if (raw === input.bugId)
    throw new BugDuplicateOfInvalidError({
      duplicateOf: raw,
      reason: 'self',
    })
  const target = deps.get(raw)
  if (target === undefined || target.projectKey !== key) {
    throw new BugDuplicateOfInvalidError({
      duplicateOf: raw,
      reason: 'dangling',
    })
  }
  if (target.bugStatus === 'closed') {
    throw new BugDuplicateOfInvalidError({
      duplicateOf: raw,
      reason: 'target-closed',
    })
  }
  return raw
}

/** fixed 终态（open→fixed 单向；hash 必带 + T4 覆盖声明闸门 + hash 锚定证据反查；
 * 并发窗口由 repo.resolveIfOpen 单语句守卫收口——非 open 零行更新即拒） */
export async function resolveFixedOutcome(
  ctx: BugVerbCtx,
  input: ResolveBugInput,
): Promise<BugCard> {
  const { deps, locate, execFile, report } = ctx
  const commitHash = (input.commitHash ?? '').trim()
  if (commitHash === '')
    throw new CommitHashRequiredError({ bugId: input.bugId })
  const { row } = await locate(input.projectId, input.bugId)
  if (row.bugStatus !== 'open') {
    throw new BugAlreadyResolvedError({
      projectId: input.projectId,
      bugId: input.bugId,
      current: row.bugStatus,
    })
  }
  // T4 覆盖声明闸门：复发家族（recurrence_of 在场）fixed 必携协议两段——presence + 锚
  // 字符串登记（零文件 IO；锚有效性预检归 tool 旁挂侧）。校验先于证据反查与写——缺席
  // 拒写零副作用。
  if (row.recurrenceOf !== null) {
    const parsed = parseBugCoverageDeclaration(input.fixApproach)
    const missing: ('declaration' | 'anchor')[] = []
    if (parsed.declaration === undefined) missing.push('declaration')
    if (parsed.anchor === undefined) missing.push('anchor')
    if (missing.length > 0) {
      throw new BugCoverageDeclarationRequiredError({
        bugId: input.bugId,
        missing,
      })
    }
  }
  // 证据反查在写前（git 解析径 async——零事务内 IO）
  const evidence = await resolveFixEvidence(execFile, {
    cwd: deps.resolveMainPath(input.projectId),
    commitHash,
  })
  if (Object.keys(evidence).length === 0) {
    report(
      'bug-git-evidence',
      `fixed 证据反查双径全败（worktree porcelain + branch --contains）——fixed 行照落、证据双缺：bugId=${input.bugId} commitHash=${commitHash}`,
    )
  }
  const fixer = await resolveGitIdentity(
    execFile,
    deps.resolveMainPath(input.projectId),
  )
  if (fixer === GIT_IDENTITY_FALLBACK) {
    report(
      'bug-git-identity',
      `git 身份双缺席（config user.name/user.email 皆不可用）——fixer 落占位 ${GIT_IDENTITY_FALLBACK}：bugId=${input.bugId}`,
    )
  }
  const patch: BugResolvePatch = {
    bugStatus: 'fixed',
    commitHash,
    worktree: evidence.worktree,
    branch: evidence.branch,
    fixApproach: input.fixApproach?.trim() || undefined,
    fixer,
    fixSessionId: input.fixSessionId,
    updatedAt: new Date().toISOString(),
  }
  if (!deps.bugs.resolveIfOpen(input.bugId, patch)) {
    // 并发窗口收口：零行更新 = 他方已终态——按库内现值拒绝
    throw new BugAlreadyResolvedError({
      projectId: input.projectId,
      bugId: input.bugId,
      current: deps.bugs.get(input.bugId)?.bugStatus ?? 'open',
    })
  }
  deps.notify?.(input.projectId)
  return projectBug(deps.bugs.get(input.bugId)!)
}

/**
 * updateBug patch 构建步骤（整段替换/追加/摘链改向全字段口径）：
 * 返回 patch + cycleTarget（recurrence_of 改向目标——环检测与写入同事务收口）。
 */
export function buildUpdatePatch(
  deps: BugsServiceDeps,
  row: BugRow,
  input: UpdateBugInput,
  now: string,
  record: (field: string, before: string | null, after: string | null) => void,
): { patch: BugUpdatePatch; cycleTarget: string | undefined } {
  const patch: BugUpdatePatch = { updatedAt: now }
  // 整段替换字段（summary/bug_desc/trigger_desc/expected——「定义」类）
  if (input.summary !== undefined) {
    const v = input.summary.trim()
    if (Array.from(v).length > BUG_SUMMARY_MAX_CHARS) {
      throw new BugSummaryTooLongError({
        summary: input.summary,
        max: BUG_SUMMARY_MAX_CHARS,
      })
    }
    patch.summary = v
    record('summary', row.summary, v)
  }
  for (const [field, before, value] of [
    ['bugDesc', row.bugDesc, input.bugDesc],
    ['triggerDesc', row.triggerDesc, input.triggerDesc],
    ['expected', row.expected, input.expected],
  ] as const) {
    if (value === undefined) continue
    patch[field] = value
    record(field, before, value)
  }
  // 追加字段（actual/suspected——「观察」类；空白 suspected = 置空）
  if (input.actual !== undefined) {
    const after = appendRevisionSection(row.actual, input.actual, now)
    patch.actual = after
    record('actual', row.actual, after)
  }
  if (input.suspected !== undefined) {
    const v = input.suspected.trim()
    if (v === '') {
      if (row.suspected !== null) {
        patch.suspected = null
        record('suspected', row.suspected, null)
      }
    } else {
      const after = appendRevisionSection(row.suspected, v, now)
      patch.suspected = after
      record('suspected', row.suspected, after)
    }
  }
  if (input.errorType !== undefined) {
    const v = input.errorType.trim()
    const after = v === '' ? null : v
    if (after !== row.errorType) {
      patch.errorType = after
      record('errorType', row.errorType, after)
    }
  }
  // recurrence_of：置空（摘链）或改向（格式 + 悬空校验先于写——与登记径同款弱引用口径）
  let cycleTarget: string | undefined
  if (input.recurrenceOf !== undefined) {
    const raw = input.recurrenceOf
    if (raw === null || raw.trim() === '') {
      if (row.recurrenceOf !== null) {
        patch.recurrenceOf = null
        record('recurrenceOf', row.recurrenceOf, null)
      }
    } else {
      const ref = parseBugRef(raw)
      if (ref === null)
        throw new BugRecurrenceInvalidError({ recurrenceOf: raw })
      if (!deps.bugs.exists(ref))
        throw new BugRecurrenceDanglingError({ recurrenceOf: ref })
      cycleTarget = ref // 环检测与写入同事务收口（写前预检读面与写入面并发隔离）
      patch.recurrenceOf = ref
      record('recurrenceOf', row.recurrenceOf, ref)
    }
  }
  return { patch, cycleTarget }
}

/** updateBug 环检测径（recurrence_of 是关系字段——预检读面与写入面可被并发写打破；
 * db.transaction 既有机械，projects/workspaces repo 先例）。检测带 visited 集与深度
 * 上限——不依赖库中无环的回溯（recurrenceChainsOf 有环即死循环，不复用）。 */
export function assertNoRecurrenceCycle(
  deps: BugsServiceDeps,
  key: string,
  bugId: string,
  cycleTarget: string,
): void {
  if (detectRecurrenceCycle(deps.bugs.listByProject(key), bugId, cycleTarget)) {
    throw new BugRecurrenceCycleError({
      bugId,
      recurrenceOf: cycleTarget,
    })
  }
}
