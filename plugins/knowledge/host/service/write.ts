// 写入门：write（严契约 + 三问闸 + 查重归并建议 + slug id
// 生成链 + 版本化复用）/ read（准入三分支）/ confirm（CAS + 事务内旧版降级 + 指针前移）。
// 正本权威 = 文件 frontmatter：write 产物 = `<id>-<version_ts>.md` + frontmatter
// 回写元数据；DB（entries 投影 + 版本行 + FTS）同事务维护派生列。严契约三拒收
// （路径非法 / YAML round-trip 失真 / 缺字段）逐例 knowledge-write-reject 埋点零残留
//（INV-B）。查重三通道：title_norm 精确 + FTS5 归一分 ≥0.8 近似 + keywords Jaccard 缩围
// ——只给归并建议不拒收；「同 id 版本化」与 candidate_of 挂起互斥。
import type { SQLInputValue } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import matter from 'gray-matter'
import type Database from '@dsh-forge/lib-db'
import { withImmediateTransaction } from '../storage/concurrency.js'
import { parseKnowledgeFile } from '../storage/index.js'
import { deriveEffectiveRank, normalizeTitleNorm } from '../storage/rebuild.js'
import {
  KNOWLEDGE_CONFIRM_EVENT,
  KNOWLEDGE_WRITE_EVENT,
  KNOWLEDGE_WRITE_REJECT_EVENT,
  emitStorageDiag,
  storageDiag,
  type DiagEmitter,
} from '../storage/diag.js'
import { deepEqual, type FrontmatterValue } from './internal.js'
import { validateDomainPath } from './internal.js'
import type {
  KnowledgeConfirmOutcome,
  KnowledgeConfirmQuery,
  KnowledgeReadOutcome,
  KnowledgeReadQuery,
  KnowledgeType,
  KnowledgeWriteOutcome,
  KnowledgeWriteQuery,
  MergeSuggestion,
} from './types.js'
import { KNOWLEDGE_TYPES } from './types.js'

/** 写入门依赖（service 工厂注入） */
export interface WriteGatewayDeps {
  readonly db: Database.Database
  readonly emit?: DiagEmitter
  /** git status 探针缝（覆写保护——缺省 = 生产探针） */
  readonly gitStatusProbe?: GitStatusProbe
}

// ── 覆写保护：覆写已跟踪文件前查主检出
//    工作区该文件是否有未提交改动——git status --porcelain -- <file> 探针缝。
//    有未提交改动 → 拒绝并抛 typed 错误 ERR_KNOWLEDGE_DIRTY_WORKTREE（提示人审）；

/** git status 探针缝（测试注入桩；生产 = probeGitStatus 真探针） */
export type GitStatusProbe = (filePath: string) => string

/** 生产探针：git status --porcelain -- <file>（只读查询，零 git 变更操作）；git 不可用抛错 */
export function probeGitStatus(filePath: string): string {
  const result = spawnSync('git', ['status', '--porcelain', '--', filePath], {
    cwd: dirname(filePath),
    windowsHide: true,
    timeout: 5000,
    encoding: 'utf8',
  })
  if (result.error !== undefined || result.status !== 0) {
    throw new Error(
      `git status 探针失败：${result.error !== undefined ? String(result.error) : `退出码 ${String(result.status)} ${(result.stderr ?? '').trim()}`}`,
    )
  }
  return result.stdout ?? ''
}

/** 覆写拒绝 typed 错误（RPC 边界序列化 { code, message, data }——ERR_KNOWLEDGE_DIRTY_WORKTREE 409） */
export class KnowledgeDirtyWorktreeError extends Error {
  readonly code = 'ERR_KNOWLEDGE_DIRTY_WORKTREE' as const
  readonly data: { filePath: string; statusOutput: string }

  constructor(filePath: string, statusOutput: string) {
    super(
      `主检出工作区该文件存在未提交改动，拒绝覆写（请人工审阅后提交或还原）：${filePath}`,
    )
    this.name = 'KnowledgeDirtyWorktreeError'
    this.data = { filePath, statusOutput }
  }
}

/**
 * 覆写守卫（write/supersede/review 三面共用）：真实覆写语句前调用。porcelain 非空
 * → 抛 KnowledgeDirtyWorktreeError；探针抛错（git 不可用）→ 放行并记 warn（禁静默）。
 */
export function guardOverwriteClean(args: {
  filePath: string
  event: string
  emit?: DiagEmitter
  probe?: GitStatusProbe
}): void {
  let output: string
  try {
    output = (args.probe ?? probeGitStatus)(args.filePath)
  } catch (cause) {
    emitStorageDiag(
      args.emit,
      storageDiag(
        'warn',
        args.event,
        `覆写前未提交改动检查不可用（git 探针失败），放行覆写：${args.filePath}（${String(cause)}）`,
        { cwd: args.filePath },
      ),
    )
    return
  }
  if (output.trim() === '') return
  emitStorageDiag(
    args.emit,
    storageDiag(
      'warn',
      args.event,
      `覆写拒绝（主检出有未提交改动）：${args.filePath}`,
      { cwd: args.filePath },
    ),
  )
  throw new KnowledgeDirtyWorktreeError(args.filePath, output)
}

/** 覆写守卫网关形态（deps.gitStatusProbe 探针缝展开单点——write/review/supersede 共用） */
export function guardOverwriteOf(deps: {
  readonly emit?: DiagEmitter
  readonly gitStatusProbe?: GitStatusProbe
}): (filePath: string, event: string) => void {
  return (filePath, event) => {
    guardOverwriteClean({
      filePath,
      event,
      ...(deps.emit !== undefined ? { emit: deps.emit } : {}),
      ...(deps.gitStatusProbe !== undefined
        ? { probe: deps.gitStatusProbe }
        : {}),
    })
  }
}

// ── slug id 生成链（身份层） ──

/** slug 规范化：小写 + 空白折叠为连字符 + 非法字符（非英文数字连字符）转连字符 + 折叠 */
export function slugify(input: string): string {
  const slug = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug
}

/** id 合法字符集（英文+数字+连字符——§2.2） */
export function isValidSlugId(id: string): boolean {
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)
}

/** title 是否含 CJK 表意文字（含 CJK 的 title 不走 ASCII 抽词——中英混排标题不再单抽英文词） */
function containsCjk(s: string): boolean {
  return /[\u3400-\u9fff]/.test(s)
}

/** 短 hash 兜底（title+keywords sha256 前 8 位） */
function hashFallback(seed: string): string {
  return createHash('sha256').update(seed, 'utf8').digest('hex').slice(0, 8)
}

export type SlugSource = 'title' | 'slug-hint' | 'keywords' | 'fallback'

/** slug 生成链：无 CJK title 规范化 → slug_hint → keywords → 域前缀短哈希兜底；
 * 含 CJK 的 title 不抽词（混排标题经 slugify 会塌缩成单个英文泛化词，丢 title 全貌）；每级产物空落下一级。 */
export function generateSlugBase(q: {
  title: string
  slugHint?: string
  keywords: readonly string[]
  domain?: string
}): { base: string; source: SlugSource } {
  if (!containsCjk(q.title)) {
    const fromTitle = slugify(q.title)
    if (fromTitle !== '') return { base: fromTitle, source: 'title' }
  }
  if (q.slugHint !== undefined) {
    const fromHint = slugify(q.slugHint)
    if (fromHint !== '') return { base: fromHint, source: 'slug-hint' }
  }
  const fromKeywords = slugify(q.keywords.join('-'))
  if (fromKeywords !== '') return { base: fromKeywords, source: 'keywords' }
  const segments = (q.domain ?? '').split('/').filter((s) => s !== '')
  const prefix = slugify(segments[segments.length - 1] ?? '') || 'kb'
  return {
    base: `${prefix}-${hashFallback(`${q.title}\u0000${q.keywords.join(',')}`)}`,
    source: 'fallback',
  }
}

// ── 五类 type 机器预判（五句判定式——结构化加权） ──
//
// 结构化加权：五类各一路主证据（规范性密度/失败叙事链/复盘归纳/决策论证/
// 机制陈述），词频 ×2 + 小节头结构性证据 ×2，并列按重要性序断序。
// 判定式是入闸预判非语义终审：低置信/与 agent 申报不符 → procedure 默认 + 待定
// 标记（升格审核面消费），存量收编最终归类以人工定标为准（台账留痕）。

/** 全局匹配计数（g 标志归一） */
function countMatches(pattern: RegExp, text: string): number {
  return (
    text.match(
      new RegExp(
        pattern.source,
        pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`,
      ),
    ) ?? []
  ).length
}

/** 判定式词面（每类一句——五句主证据） */
const TYPE_SIGNALS: ReadonlyArray<readonly [KnowledgeType, readonly RegExp[]]> =
  [
    [
      'conventions',
      [
        /必须|禁止|不允许|不得|一律|禁用|铁律|红线|先于|违反即错|唯一正道|正门|规范|守则|硬约束|纪律|白名单|判据/,
      ],
    ],
    [
      'pitfalls',
      [
        /坑|误诊|误判|复发|根因|症状|排查|崩溃|强杀|污染|漂移|失效|阻断|漏网|翻车|中招|踩|bug|缺陷|故障|意外|误伤|弯路|反例|盲区/,
      ],
    ],
    [
      'lessons',
      [
        /复盘|归纳|事后|总结|经验|教训|方法论|范式|沉淀|对照|闭环验证|最小形态|可复用|判例对照/,
      ],
    ],
    [
      'decisions',
      [
        /为什么|为何|取舍|裁决|选型|定案|终局|推翻|改用|决策|设计考量|方案[AB12二一]/,
      ],
    ],
    [
      'facts',
      [
        /当前为|事实上|现状|机制为|结构为|字段|生命周期|落位|位于|存储在|承载|进程名|目录为|路径为|版本|表结构|数据模型|架构/,
      ],
    ],
  ]

/** 判定式次级词面（机制行为陈述 / 设计论证措辞——facts/decisions 词面稀疏的补强） */
const FACT_EXTRA =
  /生效条件|语义为|定义为|表现为|时序|行为|机制上|实质上|事实上是|落盘|触发的|才会|仅在|上限|配额|限制为|落定|定格|时点|触发一轮|环境为|当前环境/
const DECISION_EXTRA =
  /全序|排序|镜像|增量化|key 前缀|设计为|此设计|该方案|这样设计|权衡|定位为|界定为|口径为/

/** 结构性小节头证据（失败叙事链「现象→避免方式/处置」与复盘/规范小节） */
const PITFALL_SECTION = /^#{2,3}\s*(现象|避免方式|处置|排查|根因|症状)/m
const AVOIDANCE_SECTION = /^#{2,3}\s*(避免方式|处置)\s*$/m
const CASE_SECTION = /^#{2,3}\s*(现象|判例)/m
const LESSON_SECTION = /^#{2,3}\s*(复盘|总结|归纳|经验|教训|方法论|判例)/m
const NORM_SECTION = /^#{2,3}\s*(规范|约束|要求|规则|约定|做法|纪律)/m
const FACT_SECTION = /^#{2,3}\s*(事实|现状|环境|机制|结构|架构|行为|语义)/m
const DECISION_SECTION = /^#{2,3}\s*(决策|选型|取舍|方案|设计)/m

/** 并列断序（重要性参考序：conventions > pitfalls > decisions > lessons > facts） */
const TYPE_PRIORITY: readonly KnowledgeType[] = [
  'conventions',
  'pitfalls',
  'decisions',
  'lessons',
  'facts',
]

/** type 预判产物：判定值 + 置信（零分/并列 = 低置信） */
export interface TypeJudgement {
  readonly type: KnowledgeType | undefined
  readonly confident: boolean
}

/** 五句判定式执行面（title + summary + body 结构化加权——确定性纯函数） */
export function predictType(text: string): TypeJudgement {
  const scores = new Map<KnowledgeType, number>()
  for (const [type, patterns] of TYPE_SIGNALS) {
    scores.set(type, countMatches(patterns[0]!, text) * 2)
  }
  scores.set('facts', scores.get('facts')! + countMatches(FACT_EXTRA, text) * 2)
  // decisions 词面语义密度高（词少而专）——1.5× + 次级词面补强
  scores.set(
    'decisions',
    Math.round(scores.get('decisions')! * 1.5) +
      countMatches(DECISION_EXTRA, text) * 2,
  )
  if (NORM_SECTION.test(text))
    scores.set('conventions', scores.get('conventions')! + 6)
  if (PITFALL_SECTION.test(text))
    scores.set('pitfalls', scores.get('pitfalls')! + 8)
  if (AVOIDANCE_SECTION.test(text) && CASE_SECTION.test(text))
    scores.set('pitfalls', scores.get('pitfalls')! + 6)
  if (LESSON_SECTION.test(text))
    scores.set('lessons', scores.get('lessons')! + 6)
  if (FACT_SECTION.test(text)) scores.set('facts', scores.get('facts')! + 6)
  if (DECISION_SECTION.test(text))
    scores.set('decisions', scores.get('decisions')! + 4)
  const max = Math.max(...scores.values())
  if (max === 0) return { type: undefined, confident: false }
  const top = TYPE_PRIORITY.filter((t) => scores.get(t) === max)
  return { type: top[0], confident: top.length === 1 }
}

// ── 查重三通道（给归并建议不拒收） ──

/** FTS5 MATCH 查询构造（title 词面 OR——引号防注入） */
function ftsMatchOf(title: string): string | undefined {
  const terms = [
    ...new Set(
      title
        .toLowerCase()
        .split(/[^a-z0-9\u4e00-\u9fff]+/)
        .filter((t) => t.length >= 2),
    ),
  ]
  if (terms.length === 0) return undefined
  return terms.map((t) => `"${t.replace(/"/g, '""')}"`).join(' OR ')
}

/** FTS 归一分（bm25 越负越相关 → 1/(1+max(0,bm25)) 归一到 (0,1]） */
export function ftsRankOf(bm25Score: number): number {
  return 1 / (1 + Math.max(0, bm25Score))
}

/** Jaccard 相似度（keywords 集合——小写规范化受控词表口径） */
export function jaccardOf(a: readonly string[], b: readonly string[]): number {
  const sa = new Set(
    a.map((k) => k.trim().toLowerCase()).filter((k) => k !== ''),
  )
  const sb = new Set(
    b.map((k) => k.trim().toLowerCase()).filter((k) => k !== ''),
  )
  if (sa.size === 0 || sb.size === 0) return 0
  let inter = 0
  for (const k of sa) if (sb.has(k)) inter += 1
  return inter / (sa.size + sb.size - inter)
}

const FTS_APPROX_THRESHOLD = 0.8 // FTS5 近似 rank 阈值
const JACCARD_THRESHOLD = 0.6 // Jaccard 缩围阈（缩围通道——候选确认）

/** 查重归并建议（三通道并集；排除 versionOf 自身——版本化不走 candidate_of） */
export function findMergeSuggestions(
  db: Database.Database,
  q: { title: string; keywords: readonly string[]; excludeId?: string },
): MergeSuggestion[] {
  const out = new Map<string, MergeSuggestion>()
  const add = (s: MergeSuggestion): void => {
    if (q.excludeId !== undefined && s.id === q.excludeId) return
    const prev = out.get(s.id)
    if (prev === undefined) out.set(s.id, s)
  }
  // ① title_norm 精确
  const exact = db
    .prepare<
      [string],
      { id: string; title: string }
    >(`SELECT id, title FROM knowledge_entries WHERE title_norm = ?`)
    .all(normalizeTitleNorm(q.title))
  for (const row of exact)
    add({ id: row.id, title: row.title, basis: 'title-norm' })
  // ② FTS5 近似（归一分 ≥0.8）
  const match = ftsMatchOf(q.title)
  if (match !== undefined) {
    try {
      const approx = db
        .prepare<
          [string],
          { id: string; title: string; keywords: string; rank: number }
        >(`SELECT id, title, keywords, bm25(knowledge_fts) AS rank FROM knowledge_fts WHERE knowledge_fts MATCH ?`)
        .all(match)
      for (const row of approx) {
        if (ftsRankOf(row.rank) < FTS_APPROX_THRESHOLD) continue
        add({
          id: row.id,
          title: row.title,
          basis: 'fts-approx',
          similarity: Number(ftsRankOf(row.rank).toFixed(4)),
        })
      }
    } catch {
      // MATCH 语法异常（空词面等）= 近似通道零候选，不硬拒
    }
  }
  // ③ keywords Jaccard 缩围（在 ①② 候选域上确认——全集小表直算）
  const allFts = db.prepare<
    SQLInputValue | undefined,
    { id: string; title: string; keywords: string }
  >(`SELECT id, title, keywords FROM knowledge_fts`)
  for (const row of allFts.all()) {
    const sim = jaccardOf(q.keywords, row.keywords.split(/\s+/))
    if (sim < JACCARD_THRESHOLD) continue
    add({
      id: row.id,
      title: row.title,
      basis: 'jaccard',
      similarity: Number(sim.toFixed(4)),
    })
  }
  return [...out.values()]
}

// ── 写入门实现（语句集一次构造 + 模块级分步实现——工厂只装配） ──

interface EntryProjectionRow {
  id: string
  status: string
  effective_rank: number
  confirmed_version_id: string | null
  merged_into: string | null
  domain: string
}

/** 写门语句集与依赖（工厂一次构造——各步零再准备） */
interface WriteGatewayCtx {
  readonly db: Database.Database
  readonly emit?: DiagEmitter
  readonly guardOverwrite: (filePath: string, event: string) => void
  readonly selectEntry: Database.Statement<[string], EntryProjectionRow>
  readonly selectVersions: Database.Statement<
    [string],
    { version_ts: string; file_path: string }
  >
  readonly selectIdExists: Database.Statement<[string], { c: number }>
  readonly selectDomainDesc: Database.Statement<
    [string, string],
    { description: string | null }
  >
  readonly upsertDomainDescription: Database.Statement<
    [string, string, string, string]
  >
}

/** 严契约字段缺失检测（缺 title/正文/type/三问结论任一项——CT-WG-05 逐例） */
function missingFieldOf(q: KnowledgeWriteQuery): string | undefined {
  if (typeof q.title !== 'string' || q.title.trim() === '') return 'title'
  if (typeof q.summary !== 'string' || q.summary.trim() === '') return 'summary'
  if (!Array.isArray(q.keywords) || q.keywords.length === 0) return 'keywords'
  if (typeof q.body !== 'string' || q.body.trim() === '') return 'body'
  if (q.necessity === undefined || q.necessity === null) return 'necessity'
  if (typeof q.necessity.stable !== 'boolean') return 'necessity.stable'
  if (typeof q.necessity.nonTrivial !== 'boolean')
    return 'necessity.non_trivial'
  if (typeof q.necessity.value !== 'boolean') return 'necessity.value'
  return undefined
}

/** 域路径校验（缺省根域合法；非空域走 stage③ 共享校验 validateDomainPath——与
 *  setDomainDescription 同一校验函数，≤3 层/≤500/字符集同口径） */
function validDomain(domain: string | undefined): boolean {
  if (domain === undefined || domain === '') return true
  return validateDomainPath(domain) === undefined
}

/** version_ts → 文件名时间戳段（Windows 保留字符剥除，毫秒粒度保留） */
function fileTsOf(versionTs: string): string {
  return versionTs.replace(/[-:]/g, '').replace(/\./g, '')
}

function rejectWrite(
  ctx: Pick<WriteGatewayCtx, 'emit'>,
  reason:
    | 'illegal-path'
    | 'roundtrip'
    | 'missing-field'
    | 'illegal-description',
  detail: string,
  field?: string,
): KnowledgeWriteOutcome {
  emitStorageDiag(
    ctx.emit,
    storageDiag(
      'info',
      KNOWLEDGE_WRITE_REJECT_EVENT,
      `写入拒收（${reason}）：${detail}`,
      {},
    ),
  )
  return {
    outcome: 'rejected',
    reason,
    ...(field !== undefined ? { field } : {}),
    detail,
  }
}

export function yamlRoundtripOk(
  serialized: string,
  fm: Record<string, FrontmatterValue>,
  body: string,
): boolean {
  try {
    const reparsed = matter(serialized)
    return (
      deepEqual(reparsed.data, fm) && reparsed.content.trim() === body.trim()
    )
  } catch {
    return false
  }
}

function validateWriteContract(
  ctx: Pick<WriteGatewayCtx, 'emit'>,
  q: KnowledgeWriteQuery,
): KnowledgeWriteOutcome | undefined {
  // ① 严契约：缺字段逐例拒收（零残留——CT-WG-05）
  const missing = missingFieldOf(q)
  if (missing !== undefined)
    return rejectWrite(
      ctx,
      'missing-field',
      `必填缺失或类型不符：${missing}`,
      missing,
    )
  // ② 严契约：路径非法（CT-WG-03）
  if (!validDomain(q.domain))
    return rejectWrite(ctx, 'illegal-path', `域路径非法：${String(q.domain)}`)
  // ②' 域简介校验（与 setDomainDescription 同源口径——validateDomainPath 管路径层级/长度，
  //    简介本体只查非空一句；契约边界：三问门只约束条目，domain_description 走描述校验）
  const descInput = q.domainDescription
  if (descInput !== undefined) {
    if (q.domain === undefined || q.domain === '') {
      return rejectWrite(
        ctx,
        'illegal-description',
        'domain_description 须与非根域 domain 同现（根域无简介行）',
        'domain_description',
      )
    }
    if (descInput.trim() === '')
      return rejectWrite(
        ctx,
        'illegal-description',
        'domain_description 简介缺失（非空一句）',
        'domain_description',
      )
  }
  // ③ 必要性三问（agent 自判闸——不过不写）
  const n = q.necessity
  if (!n.stable || !n.nonTrivial || !n.value) {
    return {
      outcome: 'not-written',
      reason: 'necessity-failed',
      detail: `必要性三问未通过（长期稳定=${String(n.stable)} 非常识=${String(n.nonTrivial)} 本域价值=${String(n.value)}）${n.reason !== undefined ? `：${n.reason}` : ''}`,
    }
  }
  return undefined
}

interface TypePlan {
  readonly typeFinal: KnowledgeType | undefined
  readonly typePending: boolean
  readonly procedureDefault: boolean
}

function judgeType(
  ctx: Pick<WriteGatewayCtx, 'emit'>,
  q: KnowledgeWriteQuery,
): TypePlan | { outcome: KnowledgeWriteOutcome } {
  const judged = predictType(`${q.title}\n${q.summary}\n${q.body}`)
  const declared =
    q.type !== undefined &&
    (KNOWLEDGE_TYPES as readonly string[]).includes(q.type)
      ? (q.type as KnowledgeType)
      : undefined
  if (q.type !== undefined && !declared)
    return {
      outcome: rejectWrite(
        ctx,
        'missing-field',
        `type 非五类枚举（${q.type}）`,
        'type',
      ),
    }
  const typePending =
    judged.type === undefined ||
    !judged.confident ||
    (declared !== undefined && judged.type !== declared)
  return {
    typeFinal: declared ?? judged.type,
    typePending,
    procedureDefault: typePending, // 低置信 → procedure 默认
  }
}

/** 版本化前置解析（⑤ versionOf 悬空 = 缺字段拒收面） */
function resolveVersioning(
  ctx: Pick<WriteGatewayCtx, 'emit' | 'selectEntry' | 'selectVersions'>,
  q: KnowledgeWriteQuery,
):
  | { reuseId?: string; supersedes?: string }
  | { outcome: KnowledgeWriteOutcome } {
  if (q.versionOf === undefined) return {}
  if (!isValidSlugId(q.versionOf))
    return {
      outcome: rejectWrite(
        ctx,
        'missing-field',
        `version_of 非法 id：${q.versionOf}`,
        'version_of',
      ),
    }
  const row = ctx.selectEntry.get(q.versionOf)
  if (row === undefined)
    return {
      outcome: rejectWrite(
        ctx,
        'missing-field',
        `version_of 未命中既有条目：${q.versionOf}`,
        'version_of',
      ),
    }
  const versions = ctx.selectVersions.all(q.versionOf)
  if (versions.length === 0)
    return {
      outcome: rejectWrite(
        ctx,
        'missing-field',
        `条目无版本行：${q.versionOf}`,
        'version_of',
      ),
    }
  return {
    reuseId: q.versionOf,
    supersedes: versions[versions.length - 1]!.version_ts, // 锚旧版本 version_ts（非文件名）
  }
}

function disambiguateId(
  ctx: Pick<WriteGatewayCtx, 'selectIdExists'>,
  base: string,
): string {
  if (ctx.selectIdExists.get(base)!.c === 0) return base
  for (let n = 2; n < 100; n += 1) {
    const candidate = `${base}-${n}`
    if (ctx.selectIdExists.get(candidate)!.c === 0) return candidate
  }
  return `${base}-${hashFallback(base)}`
}

function composeFrontmatter(
  q: KnowledgeWriteQuery,
  plan: TypePlan,
  id: string,
  supersedes: string | undefined,
  candidateOf: string | undefined,
): Record<string, FrontmatterValue> {
  const versionTs = new Date().toISOString()
  const fm: Record<string, FrontmatterValue> = {
    title: q.title,
    summary: q.summary,
    keywords: [...q.keywords],
    id,
    status: 'unconfirmed',
    version_ts: versionTs,
    updated: versionTs,
  }
  if (plan.typeFinal !== undefined) fm.type = plan.typeFinal
  if (q.procedure === true || plan.procedureDefault) fm.procedure = true
  if (supersedes !== undefined) fm.supersedes = supersedes
  if (candidateOf !== undefined) fm.candidate_of = candidateOf
  if (q.slugHint !== undefined) fm.slug_hint = q.slugHint
  return fm
}

async function allocateTargetFile(
  knowledgeDir: string,
  domainDir: string,
  id: string,
  versionTs: string,
): Promise<{ fileTs: string; finalVersionTs: string; filePath: string }> {
  const targetDir = join(
    knowledgeDir,
    ...domainDir.split('/').filter((s) => s !== ''),
  )
  let fileTs = fileTsOf(versionTs)
  let finalVersionTs = versionTs
  let filePath = join(targetDir, `${id}-${fileTs}.md`)
  for (let attempt = 0; existsSync(filePath) && attempt < 20; attempt += 1) {
    await sleep(2) // 毫秒粒度推进（双会话同秒并发不撞名——CT-WG-09）
    finalVersionTs = new Date().toISOString()
    fileTs = fileTsOf(finalVersionTs)
    filePath = join(targetDir, `${id}-${fileTs}.md`)
  }
  mkdirSync(targetDir, { recursive: true })
  return { fileTs, finalVersionTs, filePath }
}

interface WriteProjectionArgs {
  q: KnowledgeWriteQuery
  id: string
  plan: TypePlan
  domainDir: string
  wsPath: string
  supersedes: string | undefined
  finalVersionTs: string
  filePath: string
  serialized: string
  hasDesc: boolean
  descInput: string
}

/** 写入产物 DB 投影（⑩ 同事务：版本行 + entries 投影 + FTS 权威面 + 域简介三态） */
function projectWrittenEntry(
  ctx: Pick<
    WriteGatewayCtx,
    | 'db'
    | 'selectEntry'
    | 'selectVersions'
    | 'selectDomainDesc'
    | 'upsertDomainDescription'
  >,
  args: WriteProjectionArgs,
): { domainDesc: 'created' | 'unchanged' | 'updated' | undefined } {
  const digest = createHash('sha256')
    .update(args.serialized, 'utf8')
    .digest('hex')
  const conflict =
    args.supersedes !== undefined &&
    args.supersedes !== '' &&
    ctx.selectVersions
      .all(args.id)
      .every((v) => v.version_ts !== args.supersedes)
  // 权威投影规则（rebuild pickAuthority 同口径）：confirmed 在场 → 旧权威不动（CT-WG-13：
  // unconfirmed 新稿不污染 entries 投影）；否则新版本即权威（unconfirmed 0.6）。
  const existing = ctx.selectEntry.get(args.id)
  const keepOldAuthority =
    existing !== undefined && existing.confirmed_version_id !== null
  let domainDesc: 'created' | 'unchanged' | 'updated' | undefined
  withImmediateTransaction(ctx.db, () => {
    ctx.db
      .prepare(
        `INSERT INTO knowledge_entry_versions (id, version_ts, file_path, content_hash, recorded_at) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        args.id,
        args.finalVersionTs,
        args.filePath,
        digest,
        args.finalVersionTs,
      )
    const rank = deriveEffectiveRank(
      keepOldAuthority ? 'confirmed' : 'unconfirmed',
      undefined,
      conflict,
    )
    if (existing === undefined) {
      ctx.db
        .prepare(
          `INSERT INTO knowledge_entries (id, title, title_norm, type, procedure_tag, status, effective_rank, confirmed_version_id, merged_into, domain, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
        )
        .run(
          args.id,
          args.q.title,
          normalizeTitleNorm(args.q.title),
          args.plan.typeFinal ?? null,
          args.q.procedure === true || args.plan.procedureDefault ? 1 : 0,
          'unconfirmed',
          rank,
          args.domainDir,
          args.finalVersionTs,
        )
      ctx.db
        .prepare(
          `INSERT INTO knowledge_fts (id, title, keywords, summary) VALUES (?, ?, ?, ?)`,
        )
        .run(args.id, args.q.title, args.q.keywords.join(' '), args.q.summary)
    } else if (!keepOldAuthority) {
      ctx.db
        .prepare(
          `UPDATE knowledge_entries SET title = ?, title_norm = ?, type = ?, procedure_tag = ?, status = 'unconfirmed',
             effective_rank = ?, merged_into = NULL, domain = ?, updated_at = ? WHERE id = ?`,
        )
        .run(
          args.q.title,
          normalizeTitleNorm(args.q.title),
          args.plan.typeFinal ?? null,
          args.q.procedure === true || args.plan.procedureDefault ? 1 : 0,
          rank,
          args.domainDir,
          args.finalVersionTs,
          args.id,
        )
      ctx.db.prepare(`DELETE FROM knowledge_fts WHERE id = ?`).run(args.id)
      ctx.db
        .prepare(
          `INSERT INTO knowledge_fts (id, title, keywords, summary) VALUES (?, ?, ?, ?)`,
        )
        .run(args.id, args.q.title, args.q.keywords.join(' '), args.q.summary)
    } else {
      ctx.db
        .prepare(`UPDATE knowledge_entries SET updated_at = ? WHERE id = ?`)
        .run(args.finalVersionTs, args.id)
    }
    if (args.hasDesc) {
      const prev =
        ctx.selectDomainDesc.get(args.wsPath, args.domainDir)?.description ??
        null
      domainDesc =
        prev === null || prev.trim() === ''
          ? 'created'
          : prev.trim() === args.descInput.trim()
            ? 'unchanged'
            : 'updated'
      ctx.upsertDomainDescription.run(
        args.wsPath,
        args.domainDir,
        args.descInput,
        new Date().toISOString(),
      )
    }
  })
  return { domainDesc }
}

/** ⑥⑦ 查重归并建议 + slug id 生成链 + 创建时占用检查消歧（版本化路径排除自身且不挂
 */
function resolveEntryIdentity(
  ctx: Pick<WriteGatewayCtx, 'db' | 'emit' | 'selectIdExists'>,
  q: KnowledgeWriteQuery,
  domainDir: string,
  reuseId: string | undefined,
):
  | {
      id: string
      suggestions: MergeSuggestion[]
      candidateOf: string | undefined
      /** 回退提示（slug_hint 缺席且生成链落到域前缀短哈希兜底层时在场） */
      slugFallbackNotice: string | undefined
    }
  | { outcome: KnowledgeWriteOutcome } {
  const suggestions = findMergeSuggestions(ctx.db, {
    title: q.title,
    keywords: q.keywords,
    ...(reuseId !== undefined ? { excludeId: reuseId } : {}),
  })
  const candidateOf =
    reuseId === undefined && suggestions.length > 0
      ? suggestions[0]!.id
      : undefined
  const generated =
    reuseId === undefined
      ? generateSlugBase({
          title: q.title,
          slugHint: q.slugHint,
          keywords: q.keywords,
          domain: domainDir,
        })
      : undefined
  const id = reuseId ?? disambiguateId(ctx, generated!.base)
  if (!isValidSlugId(id))
    return {
      outcome: rejectWrite(ctx, 'illegal-path', `id 生成链产物非法：${id}`),
    }
  const slugFallbackNotice =
    generated?.source === 'fallback' && q.slugHint === undefined
      ? `title 无可用 slug 产物（含中文且未携 slug_hint）——id 已回退为域前缀短哈希「${id}」；下次写入可携 slug_hint 指定可读 id（id 生成一次不可改）`
      : undefined
  return { id, suggestions, candidateOf, slugFallbackNotice }
}

/** knowledge_write 主径（严契约 → type 判定 → 版本化 → 查重 → 落盘 → DB 投影） */
async function writeEntry(
  ctx: WriteGatewayCtx,
  q: KnowledgeWriteQuery,
  knowledgeDir: string,
  wsPath: string,
): Promise<KnowledgeWriteOutcome> {
  const contract = validateWriteContract(ctx, q)
  if (contract !== undefined) return contract
  const plan = judgeType(ctx, q)
  if ('outcome' in plan) return plan.outcome
  // ⑤ 版本化前置（悬空 versionOf = 缺字段拒收面）
  const versioning = resolveVersioning(ctx, q)
  if ('outcome' in versioning) return versioning.outcome
  const { reuseId, supersedes } = versioning
  const domainDir = q.domain !== undefined && q.domain !== '' ? q.domain : ''
  // ⑥⑦ 查重归并建议 + slug id 生成链
  const identity = resolveEntryIdentity(ctx, q, domainDir, reuseId)
  if ('outcome' in identity) return identity.outcome
  const { id, suggestions, candidateOf, slugFallbackNotice } = identity
  // ⑧ frontmatter 回写元数据 + YAML round-trip 自证（CT-WG-04）
  const fm = composeFrontmatter(q, plan, id, supersedes, candidateOf)
  const serialized = matter.stringify(q.body, fm)
  if (!yamlRoundtripOk(serialized, fm, q.body))
    return rejectWrite(ctx, 'roundtrip', `YAML round-trip 不等值：${id}`)
  // ⑨ 落盘（`<id>-<version_ts>.md`）+ ⑩ DB 投影（同事务）
  const descInput = q.domainDescription
  const hasDesc = descInput !== undefined
  const allocated = await allocateTargetFile(
    knowledgeDir,
    domainDir,
    id,
    new Date().toISOString(),
  )
  writeFileSync(allocated.filePath, serialized, 'utf8')
  // 写入产物按 frontmatter 契约自证（解析失败 = 落盘内容不合格——fail-loud 撤面）
  const selfCheck = parseKnowledgeFile({
    relPath:
      domainDir === ''
        ? `${id}-${allocated.fileTs}.md`
        : `${domainDir}/${id}-${allocated.fileTs}.md`,
    domainPath: domainDir,
    domainDepth: domainDir === '' ? 0 : domainDir.split('/').length,
    content: serialized,
    mtime: new Date(),
  })
  if (!selfCheck.ok) {
    throw new Error(
      `knowledge write: 落盘产物 frontmatter 契约自证失败（${selfCheck.reason}）：${allocated.filePath}`,
    )
  }
  const { domainDesc } = projectWrittenEntry(ctx, {
    q,
    id,
    plan,
    domainDir,
    wsPath,
    supersedes,
    finalVersionTs: allocated.finalVersionTs,
    filePath: allocated.filePath,
    serialized,
    hasDesc,
    ...(hasDesc ? { descInput } : { descInput: '' }),
  })
  // 子域简介缺失提醒（域细分 2026-11-05）：仅当本次未携带 domain_description 且非根域
  // 写入、knowledge_domains 无该域简介行 → 回执携带 domainUnbound（renderWrite HINT
  // 提示下次可携参补齐——检索按语义路由；扩参后提醒闭环闭合）
  let domainUnbound: string | undefined
  if (domainDir !== '' && !hasDesc) {
    // 一项目一行口径：域简介行以本注册行
    // ws_path 为键（knowledgeDir 与 ws_path 同源主检出行）
    const bound = ctx.db
      .prepare<
        [string, string],
        { c: number }
      >(`SELECT COUNT(*) AS c FROM knowledge_domains WHERE ws_path = ? AND domain = ?`)
      .get(wsPath, domainDir)
    if ((bound?.c ?? 0) === 0) domainUnbound = domainDir
  }
  emitStorageDiag(
    ctx.emit,
    storageDiag(
      'info',
      KNOWLEDGE_WRITE_EVENT,
      `条目写入：${id}@${allocated.finalVersionTs}${supersedes !== undefined ? `（supersedes ${supersedes}）` : ''}${candidateOf !== undefined ? `（candidate_of ${candidateOf}）` : ''}${domainDesc !== undefined ? `（domain_desc ${domainDesc}）` : ''}`,
      { cwd: allocated.filePath },
    ),
  )
  return {
    outcome: 'written',
    id,
    versionTs: allocated.finalVersionTs,
    filePath: allocated.filePath,
    // typeJudged 键缺席式（lossless JSON：显式 undefined 属性值
    // 会被 harness 输出边界整值拒绝「value is not lossless JSON」）
    ...(plan.typeFinal !== undefined ? { typeJudged: plan.typeFinal } : {}),
    typePending: plan.typePending,
    mergeSuggestions: suggestions,
    ...(candidateOf !== undefined ? { candidateOf } : {}),
    ...(supersedes !== undefined ? { supersedes } : {}),
    ...(slugFallbackNotice !== undefined ? { slugFallbackNotice } : {}),
    ...(domainDesc !== undefined ? { domainDesc } : {}),
    ...(domainUnbound !== undefined ? { domainUnbound } : {}),
  }
}

/** 项目域归属（版本文件须在本项目知识目录下——跨项目 id 不可读） */
function inProjectDomain(
  authority: { file_path: string },
  knowledgeDir: string,
): boolean {
  return (
    authority.file_path.startsWith(`${knowledgeDir}\\`) ||
    authority.file_path.startsWith(`${knowledgeDir}/`)
  )
}

/** knowledge_read 准入三分支（CT-WG-14） */
function readEntry(
  ctx: Pick<WriteGatewayCtx, 'selectEntry' | 'selectVersions'>,
  q: KnowledgeReadQuery,
  knowledgeDir: string,
): KnowledgeReadOutcome {
  const row = ctx.selectEntry.get(q.id)
  if (row === undefined) return denied()
  const versions = ctx.selectVersions.all(q.id)
  const authority =
    versions.length > 0 ? versions[versions.length - 1]! : undefined
  if (authority === undefined || !inProjectDomain(authority, knowledgeDir))
    return denied()
  let status = row.status
  let confirmedAt: string | undefined
  let title: string | undefined
  try {
    const raw = readFileSync(authority.file_path, 'utf8')
    const fm = matter(raw).data as Record<string, FrontmatterValue>
    // frontmatter 正本权威：状态/曾审标记以文件为准
    if (typeof fm.status === 'string') status = fm.status
    confirmedAt =
      typeof fm.confirmed_at === 'string' ? fm.confirmed_at : undefined
    title = typeof fm.title === 'string' ? fm.title : undefined
    // 准入（用户裁决——search 已召回 unconfirmed，read 链路对齐放开）：
    // confirmed 全开 / superseded 曾审可读（confirmed_at 在场 = 曾 confirmed）
    // / unconfirmed 可读（不再拒且不露存在性）/ merged redirect 承载可回看正文
    if (
      status === 'confirmed' ||
      status === 'superseded' ||
      status === 'unconfirmed'
    ) {
      if (status === 'superseded' && confirmedAt === undefined) return denied()
      return {
        outcome: 'read',
        id: q.id,
        title: title ?? q.id,
        status,
        versionTs: authority.version_ts,
        body: raw,
      }
    }
    if (row.merged_into !== null && row.merged_into !== '') {
      return {
        outcome: 'read',
        id: q.id,
        title: title ?? q.id,
        status: 'superseded',
        versionTs: authority.version_ts,
        body: raw,
      }
    }
    return denied()
  } catch {
    return denied() // 文件亡/不可读：不暴露存在性（无孤儿态由 rebuild 对账清理）
  }
}

function denied(): KnowledgeReadOutcome {
  return {
    outcome: 'denied',
    message:
      'knowledge_read denied: entry not found or its source file is not readable',
  }
}

function confirmCasFailed(
  q: KnowledgeConfirmQuery,
  detail: string,
): KnowledgeConfirmOutcome {
  return {
    outcome: 'cas-failed',
    id: q.id,
    reason: 'merged',
    detail,
  }
}

function pickConfirmTarget(
  q: KnowledgeConfirmQuery,
  versions: { version_ts: string; file_path: string }[],
): { version_ts: string; file_path: string } | undefined {
  return q.versionTs !== undefined
    ? versions.find((v) => v.version_ts === q.versionTs)
    : versions[versions.length - 1]
}

/** confirm 文件面升格（正本权威——目标版升 confirmed + confirmed_at；其余 confirmed 版降
 * superseded 保留 confirmed_at「曾审」标记）；文件不可读 = cas-failed 回执 */
function rewriteConfirmFiles(
  ctx: Pick<WriteGatewayCtx, 'emit' | 'guardOverwrite'>,
  q: KnowledgeConfirmQuery,
  versions: { version_ts: string; file_path: string }[],
  target: { version_ts: string; file_path: string },
  confirmedAt: string,
): { demoted: string[] } | { outcome: KnowledgeConfirmOutcome } {
  const demoted: string[] = []
  for (const v of versions) {
    let raw: string
    try {
      raw = readFileSync(v.file_path, 'utf8')
    } catch (cause) {
      return {
        outcome: confirmCasFailed(
          q,
          `版本文件不可读：${v.file_path}（${String(cause)}）`,
        ),
      }
    }
    const parsed = matter(raw)
    const data = { ...parsed.data } as Record<string, FrontmatterValue>
    if (v.version_ts === target.version_ts) {
      data.status = 'confirmed'
      data.confirmed_at = confirmedAt
    } else if (data.status === 'confirmed') {
      data.status = 'superseded'
      demoted.push(v.version_ts)
    } else {
      continue
    }
    // 覆写保护：升格产物写回已跟踪文件前查未提交改动
    ctx.guardOverwrite(v.file_path, KNOWLEDGE_CONFIRM_EVENT)
    writeFileSync(v.file_path, matter.stringify(parsed.content, data), 'utf8')
  }
  return { demoted }
}

/** confirm DB 面（同事务：权威指针前移 + rank 派生 + FTS 权威面刷新） */
function projectConfirm(
  ctx: Pick<WriteGatewayCtx, 'db'>,
  q: KnowledgeConfirmQuery,
  target: { version_ts: string; file_path: string },
  confirmedAt: string,
): void {
  const targetRaw = readFileSync(target.file_path, 'utf8')
  const tf = matter(targetRaw).data as Record<string, FrontmatterValue>
  const title = typeof tf.title === 'string' ? tf.title : q.id
  withImmediateTransaction(ctx.db, () => {
    ctx.db
      .prepare(
        `UPDATE knowledge_entries SET status = 'confirmed', effective_rank = 1.0, confirmed_version_id = ?,
           title = ?, title_norm = ?, updated_at = ? WHERE id = ?`,
      )
      .run(
        target.version_ts,
        title,
        normalizeTitleNorm(title),
        confirmedAt,
        q.id,
      )
    ctx.db.prepare(`DELETE FROM knowledge_fts WHERE id = ?`).run(q.id)
    ctx.db
      .prepare(
        `INSERT INTO knowledge_fts (id, title, keywords, summary) VALUES (?, ?, ?, ?)`,
      )
      .run(
        q.id,
        title,
        Array.isArray(tf.keywords) ? (tf.keywords as string[]).join(' ') : '',
        typeof tf.summary === 'string' ? tf.summary : '',
      )
  })
}

/** confirm 升格（CAS 前置 + 事务内旧版降 superseded + 权威指针前移——CT-WG-15） */
async function confirmEntry(
  ctx: WriteGatewayCtx,
  q: KnowledgeConfirmQuery,
): Promise<KnowledgeConfirmOutcome> {
  const row = ctx.selectEntry.get(q.id)
  if (row === undefined) return confirmCasFailed(q, `条目未命中：${q.id}`)
  // CAS 前置：已被归并（merged_into 非空）→ 后到者失败回执
  if (row.merged_into !== null && row.merged_into !== '')
    return confirmCasFailed(
      q,
      `条目已归并至 ${row.merged_into}——confirm 拒绝（CAS 前置）`,
    )
  const versions = ctx.selectVersions.all(q.id)
  if (versions.length === 0) return confirmCasFailed(q, `条目无版本行：${q.id}`)
  const target = pickConfirmTarget(q, versions)
  if (target === undefined)
    return confirmCasFailed(q, `目标版本未命中：${q.id}@${String(q.versionTs)}`)
  const confirmedAt = new Date().toISOString()
  // 文件面先行（正本权威），DB 面同事务随后
  const rewritten = rewriteConfirmFiles(ctx, q, versions, target, confirmedAt)
  if ('outcome' in rewritten) return rewritten.outcome
  projectConfirm(ctx, q, target, confirmedAt)
  emitStorageDiag(
    ctx.emit,
    storageDiag(
      'info',
      KNOWLEDGE_CONFIRM_EVENT,
      `confirm 升格：${q.id}@${target.version_ts}${rewritten.demoted.length > 0 ? `（旧版降 superseded：${rewritten.demoted.join(', ')}）` : ''}`,
      { cwd: target.file_path },
    ),
  )
  return {
    outcome: 'confirmed',
    id: q.id,
    versionTs: target.version_ts,
    demoted: rewritten.demoted,
  }
}

export function createWriteGateway(deps: WriteGatewayDeps) {
  const { db, emit } = deps
  const ctx: WriteGatewayCtx = {
    db,
    ...(emit !== undefined ? { emit } : {}),
    guardOverwrite: guardOverwriteOf(deps),
    selectEntry: db.prepare<[string], EntryProjectionRow>(
      `SELECT id, status, effective_rank, confirmed_version_id, merged_into, domain FROM knowledge_entries WHERE id = ?`,
    ),
    selectVersions: db.prepare<
      [string],
      { version_ts: string; file_path: string }
    >(
      `SELECT version_ts, file_path FROM knowledge_entry_versions WHERE id = ? ORDER BY version_ts`,
    ),
    selectIdExists: db.prepare<[string], { c: number }>(
      `SELECT COUNT(*) AS c FROM knowledge_entries WHERE id = ?`,
    ),
    // 域简介 upsert 面（knowledge-domain-desc-write-param：write 扩参 domain_description
    // ——SQL 与 service.ts setDomainDescription 同源同形；状态判定先读旧行再落）
    selectDomainDesc: db.prepare<
      [string, string],
      { description: string | null }
    >(
      `SELECT description FROM knowledge_domains WHERE ws_path = ? AND domain = ?`,
    ),
    upsertDomainDescription: db.prepare<[string, string, string, string]>(
      `INSERT INTO knowledge_domains (ws_path, domain, description, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(ws_path, domain) DO UPDATE SET description = excluded.description, updated_at = excluded.updated_at`,
    ),
  }
  return {
    write: (q: KnowledgeWriteQuery, knowledgeDir: string, wsPath: string) =>
      writeEntry(ctx, q, knowledgeDir, wsPath),
    read: (q: KnowledgeReadQuery, knowledgeDir: string) =>
      readEntry(ctx, q, knowledgeDir),
    confirm: (q: KnowledgeConfirmQuery) => confirmEntry(ctx, q),
  }
}
