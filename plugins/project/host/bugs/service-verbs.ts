// bugs 服务动词步骤拆分（createBugsService 私有步骤——依赖单向、deps/协作缝显式传参，
// 服务本体归 service.ts；导出签名不变，行为零改动）。步骤覆盖：registerBug / updateBug /
// listBugs / findRecurrenceCandidates / aggregateByErrorType / getBug / commitFiles / fileDiff
// （resolveBug 三径既归 resolve-verbs.ts，service.ts 内保持薄分发）。
// list 纯助手（三小域列表面共用口径——core list-utils 承袭，bug 域局部承载）随 list 步骤迁移。
import { randomUUID } from 'node:crypto'
import type {
  BugCard,
  BugCommitFile,
  BugCommitFilesQuery,
  BugFileDiffQuery,
  BugRecurrenceScope,
  BugRevision,
  GetBugQuery,
  GetBugResponse,
  ListBugsQuery,
  RegisterBugInput,
  RegisterBugResult,
  UpdateBugInput,
} from '@dsh-forge/lib-api/dto/bugs'
import type {
  BugErrorTypeAggregate,
  BugRecurrenceCandidate,
} from '@dsh-forge/lib-api/dto/forge'
import { BUG_STATUS_LABELS } from '@dsh-forge/lib-api/labels'
import type { BugRevisionRow, BugsRepo } from '../db/repositories/bugs.js'
import type { BugRow } from '../db/row-types.js'
import type { GitExecFile } from './git-lookup.js'
import {
  COMMIT_HASH_RE,
  GIT_IDENTITY_FALLBACK,
  resolveGitIdentity,
  runGit,
} from './git-lookup.js'
import {
  BugAlreadyResolvedError,
  BugRecurrenceDanglingError,
  BugRecurrenceInvalidError,
  BugSummaryTooLongError,
  ReasonRequiredError,
} from './errors.js'
import type { BugsServiceDeps } from './service.js'
import {
  buildBugChainContext,
  findRecurrenceCandidatesOf,
  parseBugRef,
  projectBug,
} from './recurrence.js'
import { assertNoRecurrenceCycle, buildUpdatePatch } from './resolve-verbs.js'
import { BUG_SUMMARY_MAX_CHARS } from './revision-section.js'

/** bug 卡 search 键集（九字段任一命中——summary/bugDesc/triggerDesc/expected/actual/
 * errorType/suspected 位置/closeReason/duplicateOf；另携状态中英标签——列表标签命中同构） */
export function bugSearchKeys(card: BugCard): readonly string[] {
  return [
    card.summary,
    card.bugDesc,
    card.triggerDesc,
    card.expected,
    card.actual,
    ...(card.errorType !== undefined ? [card.errorType] : []),
    ...(card.suspected !== undefined ? [card.suspected] : []),
    ...(card.closeReason !== undefined ? [card.closeReason] : []),
    ...(card.duplicateOf !== undefined ? [card.duplicateOf] : []),
    BUG_STATUS_LABELS[card.bugStatus].zh,
    BUG_STATUS_LABELS[card.bugStatus].en,
  ]
}

/** search 匹配：大小写不敏感子串；空/纯空白 = 全量放行。 */
function matchesSearch(
  search: string | undefined,
  haystacks: readonly string[],
): boolean {
  const q = (search ?? '').trim().toLowerCase()
  if (q === '') return true
  return haystacks.some((h) => h.toLowerCase().includes(q))
}

/** active/created 排序（纯函数，返回新数组）：created = created_at 降序 id 决胜；
 * active = 非终态在前、终态在后，两组内各按 created 降序 + id 决胜。 */
function sortByActiveThenCreated<T>(
  cards: readonly T[],
  keys: {
    active: 'active' | 'created'
    isTerminal: (c: T) => boolean
    createdAt: (c: T) => string
    id: (c: T) => string
  },
): T[] {
  const byCreatedDesc = (a: T, b: T): number => {
    const ca = keys.createdAt(a)
    const cb = keys.createdAt(b)
    if (ca !== cb) return ca < cb ? 1 : -1 // 降序（字符串 ISO 比较）
    const ia = keys.id(a)
    const ib = keys.id(b)
    return ia < ib ? -1 : ia > ib ? 1 : 0
  }
  const copy = [...cards]
  if (keys.active === 'created') return copy.sort(byCreatedDesc)
  return copy.sort((a, b) => {
    const ta = keys.isTerminal(a) ? 1 : 0
    const tb = keys.isTerminal(b) ? 1 : 0
    if (ta !== tb) return ta - tb // 非终态（0）在前
    return byCreatedDesc(a, b)
  })
}

/** BugRevisionRow → BugRevision 投影（sessionId NULL = 键缺席——lossless JSON 合规） */
function toRevision(r: BugRevisionRow): BugRevision {
  return {
    bugId: r.bugId,
    revisedAt: r.revisedAt,
    revisionSeq: r.revisionSeq,
    fieldsChangedJson: r.fieldsChangedJson,
    note: r.note,
    ...(r.sessionId !== null ? { sessionId: r.sessionId } : {}),
  }
}

/** 动词步骤协作缝（createBugsService 一次性装配——deps/report/keyOf/locate/suggestions 显式传参） */
export interface BugServiceCtx {
  readonly deps: BugsServiceDeps
  readonly execFile: GitExecFile
  /** 失败路径 warn 留痕（git 解析径 fail-soft 吞错面统一诊断出口；fire-and-forget） */
  readonly report: (
    event: 'bug-git-identity' | 'bug-git-evidence',
    message: string,
  ) => void
  /** 归属圈定（I5）：projectId → project_key；派生失败拒写/拒读（行级归属键 NOT NULL） */
  readonly keyOf: (projectId: string) => Promise<string>
  /** 定位本行（404 + 归属圈定守卫——单库多项目下他项目 bugId 不穿透） */
  readonly locate: (
    projectId: string,
    bugId: string,
  ) => Promise<{ key: string; row: BugRow }>
  /** errorType 参考集合（词表收敛 T1） */
  readonly suggestions: (projectKey: string) => readonly string[]
}

/** diff 载荷上限（200KB——超大 diff 截断防护，UI 侧滚动呈现） */
export const BUG_DIFF_MAX_CHARS = 200_000

export const ERROR_TYPE_SUGGESTIONS_LIMIT = 20

export function errorTypeSuggestionsOf(
  bugs: Pick<BugsRepo, 'listByProject'>,
  projectKey: string,
): readonly string[] {
  const counts = new Map<string, number>()
  for (const r of bugs.listByProject(projectKey)) {
    const t = (r.errorType ?? '').trim()
    if (t === '') continue
    counts.set(t, (counts.get(t) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => (a[1] === b[1] ? (a[0] < b[0] ? -1 : 1) : b[1] - a[1]))
    .slice(0, ERROR_TYPE_SUGGESTIONS_LIMIT)
    .map(([t]) => t)
}

export async function registerBugStep(
  ctx: BugServiceCtx,
  input: RegisterBugInput,
): Promise<RegisterBugResult> {
  const { deps } = ctx
  const summary = input.summary.trim()
  if (Array.from(summary).length > BUG_SUMMARY_MAX_CHARS) {
    throw new BugSummaryTooLongError({
      summary,
      max: BUG_SUMMARY_MAX_CHARS,
    })
  }
  const projectKey = await ctx.keyOf(input.projectId)
  const cwd = deps.resolveMainPath(input.projectId)
  const reporter = await resolveGitIdentity(ctx.execFile, cwd)
  if (reporter === GIT_IDENTITY_FALLBACK) {
    ctx.report(
      'bug-git-identity',
      `git 身份双缺席（config user.name/user.email 皆不可用）——reporter 落占位 ${GIT_IDENTITY_FALLBACK}：projectId=${input.projectId}`,
    )
  }
  const recurrenceOfRaw = input.recurrenceOf?.trim() || undefined
  if (recurrenceOfRaw !== undefined) {
    // 弱引用格式校验先于在场性预检（非法形制直接拒写——零 IO）；悬空引用事务外预检拒写
    //（bugs 无删除动词无 TOCTOU 窗口——校验先于写零副作用）
    const ref = parseBugRef(recurrenceOfRaw)
    if (ref === null)
      throw new BugRecurrenceInvalidError({ recurrenceOf: recurrenceOfRaw })
    if (!deps.bugs.exists(ref))
      throw new BugRecurrenceDanglingError({ recurrenceOf: ref })
  }
  const bugId = randomUUID()
  const now = new Date().toISOString()
  const row: BugRow = {
    id: bugId,
    projectKey,
    summary,
    bugDesc: input.bugDesc,
    triggerDesc: input.triggerDesc,
    expected: input.expected,
    actual: input.actual,
    suspected: input.suspected ?? null,
    errorType: input.errorType ?? null,
    bugStatus: 'open',
    commitHash: null,
    worktree: null,
    branch: null,
    unresolvedReason: null,
    fixApproach: null,
    closeKind: null,
    closeReason: null,
    duplicateOf: null,
    sourceTaskId: input.sourceTaskId?.trim() || null,
    recurrenceOf: recurrenceOfRaw ?? null,
    // container_slug：project.db 无 tasks 表（两表制）——登记径反查缺席列留空（投影降级，
    // standalone 同语义；候选检索走迁移回填的列直比）
    containerSlug: null,
    reportSessionId: input.reportSessionId ?? null,
    fixSessionId: null,
    fixer: null,
    reporter,
    createdAt: now,
    updatedAt: now,
  }
  deps.bugs.insert(row)
  deps.notify?.(input.projectId)
  return {
    card: projectBug(deps.bugs.get(bugId)!),
    errorTypeSuggestions: ctx.suggestions(projectKey),
  }
}

export async function updateBugStep(
  ctx: BugServiceCtx,
  input: UpdateBugInput,
  session?: { readonly sessionId?: string },
): Promise<BugCard> {
  const { deps } = ctx
  const note = input.note.trim()
  if (note === '') throw new ReasonRequiredError({ verb: 'updateBug' })
  const { key, row } = await ctx.locate(input.projectId, input.bugId)
  if (row.bugStatus !== 'open') {
    throw new BugAlreadyResolvedError({
      projectId: input.projectId,
      bugId: input.bugId,
      current: row.bugStatus,
    })
  }
  const now = new Date().toISOString()
  const changed: Record<
    string,
    { before: string | null; after: string | null }
  > = {}
  const record = (
    field: string,
    before: string | null,
    after: string | null,
  ): void => {
    changed[field] = { before, after }
  }
  // patch 构建步骤归 resolve-verbs.ts（整段替换/追加/摘链改向全字段口径）
  const { patch, cycleTarget } = buildUpdatePatch(deps, row, input, now, record)
  const commit = (): void => {
    // 并发窗口收口：零行更新 = 他方已终态——按库内现值拒绝（留痕仅在成功写后落行）
    if (!deps.bugs.updateIfOpen(input.bugId, patch)) {
      throw new BugAlreadyResolvedError({
        projectId: input.projectId,
        bugId: input.bugId,
        current: deps.bugs.get(input.bugId)?.bugStatus ?? row.bugStatus,
      })
    }
    const sessionId = session?.sessionId
    deps.bugs.insertRevision({
      bugId: input.bugId,
      revisedAt: now,
      revisionSeq: deps.bugs.listRevisions(input.bugId).length + 1,
      fieldsChangedJson: JSON.stringify(changed),
      note,
      ...(sessionId !== undefined && sessionId !== '' ? { sessionId } : {}),
    })
  }
  if (cycleTarget !== undefined) {
    // 环检测与写入同事务（环检测步骤归 resolve-verbs.ts——检测带 visited 集与深度上限）
    deps.bugs.runInTransaction(() => {
      assertNoRecurrenceCycle(deps, key, input.bugId, cycleTarget)
      commit()
    })
  } else {
    // 非环径主行写与留痕写同事务（与环检测径同款机械——三径事务口径统一）
    deps.bugs.runInTransaction(commit)
  }
  deps.notify?.(input.projectId)
  return projectBug(deps.bugs.get(input.bugId)!)
}

/** 列表读面（服务端承载：search + status 过滤 + active|created 排序——三既有子 tab 同构） */
export async function listBugsStep(
  ctx: BugServiceCtx,
  q: ListBugsQuery,
): Promise<BugCard[]> {
  const key = await ctx.keyOf(q.projectId)
  const cards = ctx.deps.bugs.listByProject(key).map(projectBug)
  const filtered = cards.filter(
    (c) =>
      (q.status === undefined ||
        q.status.length === 0 ||
        q.status.includes(c.bugStatus)) &&
      matchesSearch(q.search, bugSearchKeys(c)),
  )
  return sortByActiveThenCreated(filtered, {
    active: q.sort ?? 'active',
    isTerminal: (c) => c.bugStatus !== 'open', // fixed|unresolved 均终态——open 活跃优先
    createdAt: (c) => c.createdAt,
    id: (c) => c.bugId,
  }).slice(
    Math.max(q.offset ?? 0, 0),
    q.limit === undefined ? undefined : Math.max(q.offset ?? 0, 0) + q.limit,
  )
}

/** 台账 recurrence 候选只读聚合（claim 同缝守卫 / T2 交叉校验 / triage 两信号 / add-fix
 * vars 共同消费 face——container_slug 列直比口径，纯算法归 recurrence.ts） */
export async function findRecurrenceCandidatesStep(
  ctx: BugServiceCtx,
  projectId: string,
  scope: BugRecurrenceScope,
): Promise<readonly BugRecurrenceCandidate[]> {
  const key = await ctx.keyOf(projectId)
  return findRecurrenceCandidatesOf(ctx.deps.bugs.listByProject(key), scope)
}

/**
 * errorType 聚合读法（recurrence-signal-tiering 聚合统计）：按 errorType 分组全史计数
 * {total, open, fixed, lastSeenAt}（unresolved 计入 total 不入单列）；lastSeenAt = 组内
 * 最新 updated_at。排序 = total 降序、同频词面升序。空/纯空白 errorType 不入组。
 */
export async function aggregateByErrorTypeStep(
  ctx: BugServiceCtx,
  projectId: string,
): Promise<readonly BugErrorTypeAggregate[]> {
  const key = await ctx.keyOf(projectId)
  const groups = new Map<
    string,
    { total: number; open: number; fixed: number; lastSeenAt: string }
  >()
  for (const r of ctx.deps.bugs.listByProject(key)) {
    const t = (r.errorType ?? '').trim()
    if (t === '') continue
    const g = groups.get(t) ?? {
      total: 0,
      open: 0,
      fixed: 0,
      lastSeenAt: r.updatedAt,
    }
    g.total += 1
    if (r.bugStatus === 'open') g.open += 1
    if (r.bugStatus === 'fixed') g.fixed += 1
    if (r.updatedAt > g.lastSeenAt) g.lastSeenAt = r.updatedAt
    groups.set(t, g)
  }
  return [...groups.entries()]
    .map(([errorType, g]) => ({
      errorType,
      total: g.total,
      open: g.open,
      fixed: g.fixed,
      lastSeenAt: g.lastSeenAt,
    }))
    .sort((a, b) =>
      a.total === b.total
        ? a.errorType < b.errorType
          ? -1
          : 1
        : b.total - a.total,
    )
}

/**
 * 单条全卡读法（主 + worker 面）：BugCard 全量 + 链上下文 + bug_revisions 全量留痕
 * （修正序号升序）；链上下文纯算法归 recurrence.ts buildBugChainContext；孤条 chain
 * 缺席（单条 bug 弹框语言不变）。
 */
export async function getBugStep(
  ctx: BugServiceCtx,
  q: GetBugQuery,
): Promise<GetBugResponse> {
  const key = await ctx.keyOf(q.projectId)
  const res = buildBugChainContext(ctx.deps.bugs.listByProject(key), q)
  return {
    ...res,
    revisions: ctx.deps.bugs.listRevisions(q.bugId).map(toRevision),
  }
}

/** commit 变更文件清单（fixed 证据读面——git show --name-status；git 缺席/失败/hash 形脏
 * = 空集 fail-soft——呈现面降级不炸） */
export async function commitFilesStep(
  ctx: BugServiceCtx,
  q: BugCommitFilesQuery,
): Promise<BugCommitFile[]> {
  if (!COMMIT_HASH_RE.test(q.commitHash)) return []
  const out = await runGit(
    ctx.execFile,
    ctx.deps.resolveMainPath(q.projectId),
    ['show', '--name-status', '--format=', q.commitHash],
  )
  if (out === null) {
    ctx.report(
      'bug-git-evidence',
      `git show --name-status 失败——变更文件清单归空 fail-soft：projectId=${q.projectId} commitHash=${q.commitHash}`,
    )
    return []
  }
  return out
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const parts = line.split('\t')
      return {
        status: (parts[0] ?? '').trim(),
        path: (parts[parts.length - 1] ?? '').trim(),
      }
    })
    .filter((f) => f.path !== '')
}

/** 单文件 unified diff（git show -- <path>；200KB 截断防护；fail-soft 空串同上） */
export async function fileDiffStep(
  ctx: BugServiceCtx,
  q: BugFileDiffQuery,
): Promise<{ diff: string }> {
  if (
    !COMMIT_HASH_RE.test(q.commitHash) ||
    q.path.includes('..') ||
    q.path.startsWith('/')
  ) {
    return { diff: '' }
  }
  const out = await runGit(
    ctx.execFile,
    ctx.deps.resolveMainPath(q.projectId),
    ['show', '--format=', q.commitHash, '--', q.path],
  )
  if (out === null) {
    ctx.report(
      'bug-git-evidence',
      `git show（单文件 diff）失败——diff 归空 fail-soft：projectId=${q.projectId} commitHash=${q.commitHash} path=${q.path}`,
    )
    return { diff: '' }
  }
  return {
    diff:
      out.length > BUG_DIFF_MAX_CHARS
        ? `${out.slice(0, BUG_DIFF_MAX_CHARS)}\n…（已截断）`
        : out,
  }
}
