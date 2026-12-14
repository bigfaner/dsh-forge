// Bug 引用 source 纯模型（定位：模型——@ 补全菜单 Bug 组的候选投影 / 原子引用插入 /
// 结构化 serialize codec / 快照缓存 / 状态口径过滤——composer-bug-reference 提案 1.1）。
//
// bundle 自含纪律（client-plugin 经典 script 形状，open-session.ts 先例）：本文件零外部
// **运行期** import——官方 input-trigger 契约面与 @dsh-forge/lib-api 的 BugCard/ListBugsQuery
// 以结构同型镜像承载（结构化类型：contracts BugCard 直接赋形兼容）；官方 conversation
// 契约面（DraftReference）type-only import 编译期擦除，不产生运行期边。
//
// 快照语义（提案共存约束③）：pick 时落 BugCard 快照；serialize 快照优先、现查回退、
// 末级回退 id+摘要最小块——永不抛错，规避官方「serialize 失败阻断发送」语义在 bug 已
// resolve、查询落空时的误伤。
//
// quoted=true（@" 引号路径态）一律空候选——引号态是文件路径专属语义（提案共存约束①）。
// 状态面包屑口径（all/open/fixed/unresolved/closed）作为纯参数参与候选过滤（对应 bugs.list
// status 入参；默认 all + open 优先排序）。
import type { DraftReference } from '@deepseek-ai/dsh-client-ui-conversation/client'

/** BugStatus 词汇（镜像 contracts BugStatus） */
export type BugStatusMirror = 'open' | 'fixed' | 'unresolved' | 'closed'

/** BugCard 结构同型镜像（字段名 = contracts BugCard 投影键——serialize 键名单源） */
export interface BugCardSource {
  bugId: string
  summary: string
  bugDesc: string
  triggerDesc: string
  expected: string
  actual: string
  suspected?: string
  errorType?: string
  bugStatus: BugStatusMirror
  commitHash?: string
  worktree?: string
  branch?: string
  unresolvedReason?: string
  fixApproach?: string
  sourceTaskId?: string
  reportSessionId?: string
  fixSessionId?: string
  reporter: string
  fixer?: string
  createdAt: string
  updatedAt: string
}

/** listBugs 查询参镜像（镜像 contracts ListBugsQuery） */
export interface BugListQuerySource {
  projectId: string
  search?: string
  status?: BugStatusMirror[]
}

/** RPC 取数缝（注入函数递达——不直连 client.ts） */
export type BugListFn = (
  query: BugListQuerySource,
) => Promise<readonly BugCardSource[]>

/** 慢取数诊断载荷（bug 2a284e9d——候选取数超阈值落诊断面，时长/查询在场） */
export interface BugSlowRpcDiag {
  readonly event: 'bug-candidates-rpc'
  readonly message: string
  readonly durationMs: number
}

/** 慢取数阈值缺省（超此值落诊断——正常取数零噪音） */
export const BUG_SLOW_RPC_MS = 1000

/** 状态面包屑口径（all = 全部四态） */
export type BugStatusScope = 'all' | BugStatusMirror

/** 状态口径全集（面包屑顺序 = all/open/fixed/unresolved/closed） */
export const BUG_STATUS_SCOPES: readonly BugStatusScope[] = [
  'all',
  'open',
  'fixed',
  'unresolved',
  'closed',
]

/** 面包屑口径 → 显示名 */
export const BUG_SCOPE_LABELS: Readonly<Record<BugStatusScope, string>> = {
  all: '全部',
  open: 'open',
  fixed: 'fixed',
  unresolved: 'unresolved',
  closed: 'closed',
}

/** 菜单候选行结构同型镜像（镜像 InputTriggerCandidate 消费切片） */
export interface BugTriggerCandidate {
  readonly name: string
  readonly label?: string
  readonly description?: string
  readonly hint?: string
  readonly value?: string
}

/** 面包屑行结构同型镜像（镜像 InputTriggerCrumb） */
export interface BugTriggerCrumb {
  readonly label: string
  readonly value: string
  readonly current?: boolean
}

/** 原子引用插入结构同型镜像（镜像 ReferenceInsert） */
export interface BugReferenceInsert {
  readonly source: string
  readonly ref: string
  readonly label: string
  readonly clipboardText: string
}

/** pick 载荷结构同型镜像（镜像 InputTriggerPick 消费切片） */
export interface BugTriggerPick {
  readonly candidate: BugTriggerCandidate
  readonly session: { readonly sessionId: string }
  readonly position: 'leading' | 'inline'
  readonly via: 'menu' | 'space' | 'enter'
  readonly action: 'pick' | 'drill'
}

/** 候选请求结构同型镜像（镜像 CandidateRequest 消费切片） */
export interface BugCandidateRequest {
  readonly query: string
  readonly quoted?: boolean
  readonly position: 'leading' | 'inline'
  readonly drilled: boolean
  readonly signal: AbortSignal
}

/** source 产物结构同型镜像（镜像 InputTriggerSource 的 Bug 组实现面） */
export interface BugReferenceSource {
  readonly trigger: '@'
  readonly name: string
  readonly order?: number
  candidates(
    session: { readonly sessionId: string },
    req: BugCandidateRequest,
  ): Promise<readonly BugTriggerCandidate[]>
  header?(
    session: { readonly sessionId: string },
    req: { readonly query: string; readonly drilled: boolean },
  ): readonly BugTriggerCrumb[] | undefined
  onPick(
    pick: BugTriggerPick,
  ):
    | { readonly insert: BugReferenceInsert }
    | { readonly text: string }
    | 'handled'
    | undefined
  /** 当前状态口径（受控读口——测试与调用面） */
  bugStatusScope(): BugStatusScope
  /** 切换状态口径（crumb pick / 调用面） */
  setBugStatusScope(scope: BugStatusScope): void
  /**
   * 外部插入径快照落缓存（bug 27ab222b——按钮快速路径等不经 onPick 的插入面）：
   * 全卡（bugDesc 非空）即被 serialize 全卡门命中；最小切片（仅 id+摘要）不冒充全卡，
   * serialize 照走现查/回退链。
   */
  cacheBugSnapshot(card: BugSnapshotInput): void
  /**
   * warm 预取全量台账种快照（bug 476b2d3d——持久化还原径无插入事件，快照恒空）：
   * 只补缺席、不覆盖既有快照（pick/按钮径的卡优先）；仅种全卡（bugDesc 真值）。
   */
  seedSnapshots(cards: readonly BugCardSource[]): void
  /**
   * 项目台账种底（bug 2a284e9d——本地优先筛选）：warm 全量预取种项目级台账缓存，
   * candidates 据此本地过滤即时出候选（RPC 降级为后台刷新）；后种覆盖同项目整表。
   */
  seedLedger(projectId: string, cards: readonly BugCardSource[]): void
  /** 引用 codec（clipboardText + serialize——官方 ReferenceCodec 同签名） */
  readonly codec: {
    clipboardText(ref: string): string
    serialize(ref: string, signal: AbortSignal): Promise<string>
  }
}

/** 引用前缀（ref = bug:<bugId>） */
export const BUG_REF_PREFIX = 'bug:'

/** bugId → ref */
export function bugRefOf(bugId: string): string {
  return `${BUG_REF_PREFIX}${bugId}`
}

/** ref → bugId（非 bug 引用 = undefined） */
export function bugIdOfRef(ref: string): string | undefined {
  return ref.startsWith(BUG_REF_PREFIX)
    ? ref.slice(BUG_REF_PREFIX.length)
    : undefined
}

/** 剪贴板投影：@[摘要](bug:<bugId>) */
export function clipboardTextOf(summary: string, bugId: string): string {
  return `@[${summary}](bug:${bugId})`
}

/**
 * Bug 引用 chip 构造单一事实源（1.4 快速路径——@ 菜单 pick 与 Bug 子 tab 行「添加到
 * 会话中」按钮经此同径产出：同 ref/codec/serialize 路由、同 clipboardText 投影）。
 * sourceName 缺省 'bug'（FORGE_BUG_SOURCE_NAME 由装配面显式传入）。
 */
export function bugReferenceInsertOf(
  bug: { readonly bugId: string; readonly summary: string },
  sourceName?: string,
): BugReferenceInsert {
  return {
    source: sourceName ?? 'bug',
    ref: bugRefOf(bug.bugId),
    label: bug.summary,
    clipboardText: clipboardTextOf(bug.summary, bug.bugId),
  }
}

/** 状态口径纯过滤（all = 原样全列） */
export function filterBugsByScope(
  bugs: readonly BugCardSource[],
  scope: BugStatusScope,
): readonly BugCardSource[] {
  if (scope === 'all') return bugs
  return bugs.filter((bug) => bug.bugStatus === scope)
}

/**
 * BugCard → 结构化字段块（提案示例逐字段序：summary/bugStatus/errorType?/bugDesc/
 * triggerDesc/expected/actual/suspected?；可空字段缺席整行不出键；两空格缩进）。
 */
export function serializeBugCard(bug: BugCardSource): string {
  const lines: string[] = [`<bug bugId="${bug.bugId}">`]
  const field = (key: string, value: string | undefined): void => {
    if (value !== undefined && value !== '') lines.push(`  ${key}: ${value}`)
  }
  field('summary', bug.summary)
  field('bugStatus', bug.bugStatus)
  field('errorType', bug.errorType)
  field('bugDesc', bug.bugDesc)
  field('triggerDesc', bug.triggerDesc)
  field('expected', bug.expected)
  field('actual', bug.actual)
  field('suspected', bug.suspected)
  lines.push('</bug>')
  return lines.join('\n')
}

/** 末级回退最小块（id + 摘要——快照有真摘要用真值，无快照占位；永不抛错口径的兜底形态） */
export function minimalBugBlock(bugId: string, summary?: string): string {
  const label =
    summary !== undefined && summary !== '' ? summary : '（bug 详情不可用）'
  return `<bug bugId="${bugId}">\n  summary: ${label}\n</bug>`
}

/** 登记相对时间（分级：刚刚/分钟/小时/天/月/年；非法时刻回退原串） */
export function relativeTime(iso: string, nowMs: number): string {
  const then = Date.parse(iso)
  if (Number.isNaN(then)) return iso
  const diff = nowMs - then
  if (diff < 60_000) return '刚刚'
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days} 天前`
  const months = Math.floor(days / 30)
  if (months < 12) return `${months} 个月前`
  return `${Math.floor(months / 12)} 年前`
}

/** BugCard → 候选行投影（name=bugId / label=summary / description=状态·错误类型 / hint=相对时间） */
export function bugCandidateFrom(
  bug: BugCardSource,
  nowMs: number,
): BugTriggerCandidate {
  const description =
    bug.errorType !== undefined && bug.errorType !== ''
      ? `${bug.bugStatus} · ${bug.errorType}`
      : bug.bugStatus
  return {
    name: bug.bugId,
    label: bug.summary,
    description,
    hint: relativeTime(bug.createdAt, nowMs),
    value: bugRefOf(bug.bugId),
  }
}

/**
 * 候选集投影：状态口径过滤 + open 优先排序（stable——组内保持原序）+ 行投影。
 * 摘要关键词过滤走服务端 search 透传（非前端全量筛），此处不重复筛。
 */
export function bugCandidates(
  bugs: readonly BugCardSource[],
  options: { statusScope: BugStatusScope; nowMs: number },
): BugTriggerCandidate[] {
  const scoped = filterBugsByScope(bugs, options.statusScope)
  const open = scoped.filter((bug) => bug.bugStatus === 'open')
  const rest = scoped.filter((bug) => bug.bugStatus !== 'open')
  return [...open, ...rest].map((bug) => bugCandidateFrom(bug, options.nowMs))
}

/** 本地搜索文本面（服务端 search 六文本字段同口径——漏字段即漏候选） */
const BUG_SEARCH_FIELDS: readonly (keyof BugCardSource)[] = [
  'summary',
  'bugDesc',
  'triggerDesc',
  'expected',
  'actual',
  'errorType',
]

/**
 * 本地关键词过滤（bug 2a284e9d——缓存面筛选）：六文本字段大小写不敏感子串，
 * 与服务端 listBugs search 判定同面（结果差仅时延窗口内的数据新鲜度）。
 */
export function searchBugs(
  bugs: readonly BugCardSource[],
  query: string,
): readonly BugCardSource[] {
  if (query === '') return bugs
  const q = query.toLowerCase()
  return bugs.filter((bug) =>
    BUG_SEARCH_FIELDS.some((field) => {
      const value = bug[field]
      return (
        typeof value === 'string' &&
        value !== '' &&
        value.toLowerCase().includes(q)
      )
    }),
  )
}

/** 快照缓存（pick 时落 Map——serialize/clipboardText 快照优先） */
export type BugSnapshotCache = Map<string, BugCardSource>

/** 外部插入径快照入参（全卡或最小切片——全卡判据 = bugDesc 非空，serialize 门同据） */
export type BugSnapshotInput = Pick<BugCardSource, 'bugId' | 'summary'> &
  Partial<Omit<BugCardSource, 'bugId' | 'summary'>>

/** 工厂依赖（projectId 解析 + RPC 注入缝 + 时钟注入——纯函数可测） */
export interface BugSourceDeps {
  /** 当前会话所属项目（接线面递达会话锚；未绑定 = undefined——Bug 组空候选 fail-soft。
   * 1.2 起 sessionId 可选入参：candidates 锚定会话精确解析，serialize 无会话位 = '' 走唯一项目兜底） */
  readonly projectId: (sessionId?: string) => string | undefined
  /** 注册项目全集（serialize 跨项目有界回退——锚定/唯一项目兜底落空时按缓存遍历现查；
   * 缺席 = 不遍历，退回最小块） */
  readonly projectIds?: () => readonly string[]
  readonly listBugs: BugListFn
  /** 时钟（缺省 Date.now） */
  readonly now?: () => number
  /** 菜单组名（注册唯一性由官方 duplicate throw 守卫；缺省 'bug'） */
  readonly name?: string
  /** 慢取数阈值 ms（缺省 BUG_SLOW_RPC_MS；超阈取数落 onDiag） */
  readonly slowRpcMs?: number
  /** 慢取数诊断缝（缺省 console.warn——client bundle 诊断豁免面，serialize 回退先例同径） */
  readonly onDiag?: (payload: BugSlowRpcDiag) => void
}

interface BugSourceRuntime {
  scope: BugStatusScope
  fetchSeq: number
  lastFetched: readonly BugCardSource[]
}

type SlowRpcDiagFn = (
  startMs: number,
  query: BugListQuerySource,
  projectId: string,
) => void

const defaultSlowRpcDiagSink = (payload: BugSlowRpcDiag): void => {
  try {
    console.warn(`[dswf-bug] ${payload.event}`, {
      message: payload.message,
      durationMs: payload.durationMs,
    })
  } catch {
    // 诊断面零风险
  }
}

function createSlowRpcDiag(deps: BugSourceDeps): SlowRpcDiagFn {
  const now = deps.now ?? (() => Date.now())
  const slowMs = deps.slowRpcMs ?? BUG_SLOW_RPC_MS
  const onDiag = deps.onDiag ?? defaultSlowRpcDiagSink
  return (startMs, query, projectId) => {
    const durationMs = now() - startMs
    if (durationMs < slowMs) return
    onDiag({
      event: 'bug-candidates-rpc',
      message: `slow candidates rpc: project=${projectId} search=${query.search ?? ''} status=${query.status?.join('|') ?? 'all'}`,
      durationMs,
    })
  }
}

function scopeQueryOf(scope: BugStatusScope): { status?: BugStatusMirror[] } {
  return scope === 'all' ? {} : { status: [scope] }
}

/**
 * 后台全量刷新（bug 2a284e9d）：缓存面即时出候选后异步拉全量台账（无 search/status，
 * 可整表替换缓存）；按键风暴按项目合流；lastFetched 快照底守竞态（仅当前代更新）。
 */
function refresherOf(
  deps: BugSourceDeps,
  runtime: BugSourceRuntime,
  ledger: Map<string, readonly BugCardSource[]>,
  diag: SlowRpcDiagFn,
): (projectId: string, seq: number, signal: AbortSignal) => Promise<void> {
  const now = deps.now ?? (() => Date.now())
  const inflight = new Map<string, Promise<void>>()
  return (projectId, seq, signal) => {
    const running = inflight.get(projectId)
    if (running !== undefined) return running
    const run = (async (): Promise<void> => {
      const startMs = now()
      try {
        const bugs = await deps.listBugs({ projectId })
        ledger.set(projectId, bugs)
        if (seq === runtime.fetchSeq && !signal.aborted)
          runtime.lastFetched = bugs
        diag(startMs, { projectId }, projectId)
      } catch {
        // fail-soft——缓存保旧值，菜单不受累
      } finally {
        inflight.delete(projectId)
      }
    })()
    inflight.set(projectId, run)
    return run
  }
}

/**
 * candidates：quoted=true 空候选；projectId 缺席/listBugs 失败空候选 fail-soft；
 * query 透传 search、状态口径映射 status 入参；缓存底即时本地过滤 + 竞态守卫（27ab222b）。
 */
function candidatesOf(
  deps: BugSourceDeps,
  runtime: BugSourceRuntime,
  ledger: ReadonlyMap<string, readonly BugCardSource[]>,
  refresh: (
    projectId: string,
    seq: number,
    signal: AbortSignal,
  ) => Promise<void>,
  diag: SlowRpcDiagFn,
): BugReferenceSource['candidates'] {
  const now = deps.now ?? (() => Date.now())
  return async (session, req) => {
    if (req.quoted === true) return []
    const projectId = deps.projectId(session.sessionId)
    if (projectId === undefined) return []
    const seq = ++runtime.fetchSeq
    const cached = ledger.get(projectId)
    if (cached !== undefined) {
      // 本地优先（bug 2a284e9d）：缓存底即时过滤返回，RPC 降级后台刷新——主进程拥塞时筛选零等待
      runtime.lastFetched = cached
      void refresh(projectId, seq, req.signal)
      return bugCandidates(searchBugs(cached, req.query), {
        statusScope: runtime.scope,
        nowMs: now(),
      })
    }
    // 零缓存回退（原语义）：现查等待 + 竞态守卫；带查询口径取数不整表入缓存（防漏行），
    // 触发一次后台全量刷新把缓存填上——此后按键全部走本地优先
    let bugs: readonly BugCardSource[]
    const startMs = now()
    try {
      const query: BugListQuerySource = {
        projectId,
        ...scopeQueryOf(runtime.scope),
      }
      if (req.query !== '') query.search = req.query
      bugs = await deps.listBugs(query)
      diag(startMs, query, projectId)
    } catch {
      return []
    }
    // 竞态守卫：已被更新的查询取代（或官方 signal 已弃置）= 本代结果作废——既不出候选
    // 也不污染 lastFetched 快照底（bug 27ab222b：旧慢返回覆盖新结果致 pick 落最小卡）
    if (seq !== runtime.fetchSeq || req.signal.aborted) return []
    runtime.lastFetched = bugs
    void refresh(projectId, seq, req.signal)
    return bugCandidates(bugs, { statusScope: 'all', nowMs: now() })
  }
}

/** onPick：drill = 状态口径切换；pick = 快照落缓存 + chip 构造单一事实源（1.4） */
function onPickOf(
  runtime: BugSourceRuntime,
  snapshots: BugSnapshotCache,
  name: string,
): BugReferenceSource['onPick'] {
  return (pick) => {
    if (pick.action === 'drill') {
      const scopeValue = pick.candidate.value
      if (scopeValue !== undefined && scopeValue.startsWith('scope:')) {
        const next = scopeValue.slice('scope:'.length)
        if ((BUG_STATUS_SCOPES as readonly string[]).includes(next))
          runtime.scope = next as BugStatusScope
      }
      return 'handled'
    }
    const bugId = pick.candidate.name
    const summary = pick.candidate.label ?? bugId
    snapshots.set(
      bugId,
      runtime.lastFetched.find((bug) => bug.bugId === bugId) ?? {
        bugId,
        summary,
        bugDesc: '',
        triggerDesc: '',
        expected: '',
        actual: '',
        bugStatus: 'open',
        reporter: '',
        createdAt: '',
        updatedAt: '',
      },
    )
    return { insert: bugReferenceInsertOf({ bugId, summary }, name) }
  }
}

async function listBugsAndSnapshot(
  deps: BugSourceDeps,
  snapshots: BugSnapshotCache,
  projectId: string,
  bugId: string,
): Promise<string | undefined> {
  const bugs = await deps.listBugs({ projectId })
  const found = bugs.find((bug) => bug.bugId === bugId)
  if (found === undefined) return undefined
  snapshots.set(bugId, found)
  return serializeBugCard(found)
}

/**
 * serialize（快照优先、现查回退、末级回退 id+摘要最小块——永不抛错，规避官方
 * 「serialize 失败阻断发送」语义在 bug 已 resolve、查询落空时的误伤）；末级命中即打
 * 三段链取证（2d5434d1）。
 */
function serializerOf(
  deps: BugSourceDeps,
  snapshots: BugSnapshotCache,
): BugReferenceSource['codec']['serialize'] {
  return async (ref, _signal) => {
    const bugId = bugIdOfRef(ref)
    if (bugId === undefined) return ''
    try {
      // 快照优先（全量卡——bugDesc 真值在即视为全卡；undefined/空串均不冒充，bug 27ab222b）
      const snapshotted = snapshots.get(bugId)
      if (snapshotted !== undefined && snapshotted.bugDesc)
        return serializeBugCard(snapshotted)
      const tried = new Set<string>()
      const projectId = deps.projectId('')
      if (projectId !== undefined) {
        tried.add(projectId)
        const block = await listBugsAndSnapshot(
          deps,
          snapshots,
          projectId,
          bugId,
        )
        if (block !== undefined) return block
      }
      for (const candidateId of deps.projectIds?.() ?? []) {
        if (tried.has(candidateId)) continue
        tried.add(candidateId)
        const block = await listBugsAndSnapshot(
          deps,
          snapshots,
          candidateId,
          bugId,
        )
        if (block !== undefined) return block
      }
      // 末级回退：id + 摘要最小块（摘要来自快照的 summary 或占位——bug 27ab222b）
      // 诊断（2d5434d1 指纹裁决补落）：末级命中即打三段链取证——哪段断了一看便知
      try {
        console.warn('[dswf-bug] serialize minimal fallback', {
          bugId,
          hasSnapshot: snapshots.has(bugId),
          anchoredProjectId: deps.projectId('') ?? null,
          traversalProjectIds: deps.projectIds?.() ?? null,
        })
      } catch {
        // 诊断面零风险
      }
      return minimalBugBlock(bugId, snapshots.get(bugId)?.summary)
    } catch (error) {
      // 诊断：现查链中途抛错（传输/信封）同样取证
      try {
        console.warn('[dswf-bug] serialize error fallback', {
          bugId,
          error: String(error),
        })
      } catch {
        // 诊断面零风险
      }
      return minimalBugBlock(bugId, snapshots.get(bugId)?.summary)
    }
  }
}

/**
 * Bug 引用 source 工厂（纯模型——RPC 取数经 deps.listBugs 注入递达）。
 * candidates：quoted=true 空候选；projectId 缺席/listBugs 失败空候选 fail-soft；
 * query 透传 search、状态口径映射 status 入参。
 */
export function createBugReferenceSource(
  deps: BugSourceDeps,
): BugReferenceSource {
  const name = deps.name ?? 'bug'
  const snapshots: BugSnapshotCache = new Map()
  const runtime: BugSourceRuntime = {
    scope: 'all',
    fetchSeq: 0,
    lastFetched: [],
  }
  /** 项目台账缓存（bug 2a284e9d——本地优先筛选底；warm/candidates 刷新填充） */
  const ledger = new Map<string, readonly BugCardSource[]>()
  const diag = createSlowRpcDiag(deps)
  const refresh = refresherOf(deps, runtime, ledger, diag)
  return {
    trigger: '@',
    name,
    order: 30,
    candidates: candidatesOf(deps, runtime, ledger, refresh, diag),
    header(_session, _req) {
      return BUG_STATUS_SCOPES.map((value) => ({
        label: BUG_SCOPE_LABELS[value],
        value: `scope:${value}`,
        ...(value === runtime.scope ? { current: true } : {}),
      }))
    },
    onPick: onPickOf(runtime, snapshots, name),
    bugStatusScope() {
      return runtime.scope
    },
    setBugStatusScope(next) {
      runtime.scope = next
    },
    cacheBugSnapshot(card) {
      // Root cause: 按钮径直插 ReferenceInsert 不经 onPick，快照恒空致 serialize 落占位块——外部插入面以同一缓存补齐。
      snapshots.set(card.bugId, card as BugCardSource)
    },
    seedSnapshots(cards) {
      // Root cause: 持久化还原 chip 无插入事件（bug 476b2d3d）——warm 全量预取种底，
      // 会话项目内任意 bug 的 serialize 恒命中全卡；只补缺席，pick 径快照优先。
      for (const card of cards) {
        if (card.bugDesc && !snapshots.has(card.bugId))
          snapshots.set(card.bugId, card)
      }
    },
    seedLedger(projectId, cards) {
      // bug 2a284e9d：项目台账整表种底（warm 径）——candidates 首键即本地优先。
      ledger.set(projectId, cards)
    },
    codec: {
      clipboardText(ref) {
        const bugId = bugIdOfRef(ref)
        if (bugId === undefined) return ''
        const summary = snapshots.get(bugId)?.summary
        return clipboardTextOf(
          summary !== undefined && summary !== '' ? summary : bugId,
          bugId,
        )
      },
      serialize: serializerOf(deps, snapshots),
    },
  }
}

// ─────────────────────────── 纯文本草稿重建 span（bug 4b34e5d8） ───────────────────────────

/** 未 chip 化 bug 引用投影（官方草稿搬迁/持久化种子只搬文本——重建缝的命中物） */
export interface BugChipRestoreSpan {
  /** clipboard 投影坐标 [start, end) */
  readonly start: number
  readonly end: number
  readonly bugId: string
  readonly label: string
  /** 逐字等于命中文本——重建后投影不变（收敛零环路的承重不变量） */
  readonly clipboardText: string
}

/** 草稿剪贴板投影中的 bug 引用 wire 形态（clipboardTextOf 产物逐字） */
export const BUG_WIRE_RE = /@\[([^\]\n]+)\]\(bug:([^)\s]+)\)/gu

/** occurrence 覆盖面消费切片（offset/length 数值有效才参与覆盖——形状漂移防御） */
interface OccurrenceSpan {
  readonly offset: number
  readonly length: number
}

function occurrenceSpansOf(
  occurrences: readonly DraftReference[] | undefined,
): readonly OccurrenceSpan[] {
  if (occurrences === undefined) return []
  const spans: OccurrenceSpan[] = []
  for (const item of occurrences) {
    if (!item || typeof item !== 'object') continue
    if (typeof item.offset !== 'number' || typeof item.length !== 'number')
      continue
    spans.push({ offset: item.offset, length: item.length })
  }
  return spans
}

/**
 * 纯文本草稿中未 chip 化的 bug 引用重建 span（bug 4b34e5d8）：官方草稿搬迁/持久化种子
 * 两缝都只落 clipboard 投影纯文本（@[摘要](bug:<id>)），chip 节点不随迁——本函数扫出
 * 未被 occurrence 覆盖的命中段，交重建缝逐段还原为 chip。已被 chip 覆盖的投影段不重建
 * （收敛零环路：重建后投影逐字不变、occurrences 覆盖命中段）。
 */
export function pendingBugChipRestores(state: {
  readonly draft: string
  readonly occurrences?: readonly DraftReference[]
}): readonly BugChipRestoreSpan[] {
  const covered = occurrenceSpansOf(state.occurrences)
  const spans: BugChipRestoreSpan[] = []
  const re = new RegExp(BUG_WIRE_RE.source, 'gu')
  let match: RegExpExecArray | null
  while ((match = re.exec(state.draft)) !== null) {
    const start = match.index
    const end = start + match[0].length
    const bugId = match[2] ?? ''
    if (bugId === '') continue
    if (covered.some((o) => start < o.offset + o.length && o.offset < end))
      continue
    spans.push({
      start,
      end,
      bugId,
      label: match[1] ?? bugId,
      clipboardText: match[0],
    })
  }
  return spans
}
