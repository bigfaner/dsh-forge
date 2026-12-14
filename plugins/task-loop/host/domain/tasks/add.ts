// addTask / batchAddTasks——任务域写动词（core forge/tasks/add.ts 直迁——plugin-task-loop
// 1.7 内联 + 容器语义 slug 化改造，code-design §1）。
//
// 容器语义 slug 化改造面（source_kind/source_id/mode 退役）：
//   · 容器 = slug 本身（通用执行容器，project_key 内唯一——uq_task_tasks_project_slug_local）；
//     无容器主表 → 容器在场校验退役（弱引用）。
//   · fix 判别单源化（圆桌处方 5）：fix_of_task_id 列 + isFixTask 单源谓词；addTask 拒裸
//     `fix-%` 前缀容器 slug（ERR_CONTAINER_SLUG_INVALID）。
//   · 任务级去重判据（判例 fix-11 硬约束——禁回退旧判据）：同源（fix_of_task_id）
//     且未终态 + brief 相等 + context 键序无关规范化相等——三判据合取，异内容第二单正常建行。
//   · batchAddTasks（修订裁决 10）：dry-run 收集制全量校验器零 db 写点 → 全过后整批单事务
//     两遍式落库（①全量 INSERT → ②同事务连 task_edges + fix 链派生）；批内 dependsOn/before
//     互引解析为批内 localId；校验失败零落库、落库中途失败全批回滚零残留。
//   · 相位域随 features 表退役：相位守卫/重算整体摘除。
//
// 单事务全成全败（Hard Rule）：task_tasks 行 → task_edges 行 → task_records 行，任一步拒绝
// 整体回滚零残留；闭包尾部（提交后）emitTasksChanged。一律 prepared statements。
// actor 由通道推断：addTask/batchAddTasks = tool 专属动词，add 记录 actor 恒 'plugin-tool'；
// auto-block = 写路径内聚的系统效果，actor 'core'。
import type { SQLInputValue } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import type Database from '@dsh-forge/lib-db'
import type { TaskStatus } from '@dsh-forge/lib-api/labels'
import {
  BEFORE_SUCCESSOR_ALLOWED_STATUSES,
  FIX_CHAIN_DEPTH_LIMIT,
} from '@dsh-forge/lib-api/dto/forge'
import { withTransaction } from '@dsh-forge/lib-db'
import {
  decodeJson,
  JSON_VALUE_SCHEMA,
  STRING_ARRAY_SCHEMA,
  type JsonValue,
} from './json-decode.js'
import { acceptanceCriteriaIssue } from './ac-predicate.js'
import {
  AcceptanceCriteriaRequiredError,
  BeforeSuccessorInvalidError,
  BlockSourceInProgressError,
  BlockSourceRequiredError,
  BlockSourceTerminalError,
  BatchInvalidError,
  ChainDepthExceededError,
  ContainerSlugInvalidError,
  CycleDetectedError,
  TaskExistsError,
  TaskNotFoundError,
  isUniqueViolation,
  type BatchItemError,
} from './errors.js'
export type { BatchItemError, BatchInvalidData } from './errors.js'
import { assertActionAllowed } from './state-machine.js'
import type { TaskScope, TaskType, TasksVerbDeps } from './types.js'
import {
  DELIVERY_TIERS,
  DELIVERY_TIER_MEANINGS,
  normalizeTiers,
} from '@dsh-forge/lib-api/delivery-tiers'

/** ERR_TIERS_INVALID 修正指引（六值及含义三要素——DELIVERY_TIER_MEANINGS 单源派生） */
const TIERS_VOCAB_HINT =
  `tiers 词表（六值封闭）：` +
  DELIVERY_TIERS.map(
    (t) =>
      `${t}（交付物：${DELIVERY_TIER_MEANINGS[t].deliverable}；验证：${DELIVERY_TIER_MEANINGS[t].verification}）`,
  ).join('；')

export { isUniqueViolation }

/** 容器 slug 形制守卫：裸 `fix-%` 前缀拒收（fix 判别单源化——slug 前缀冒用即身份歧义） */
export function assertContainerSlugAllowed(slug: string): void {
  if (slug.startsWith('fix-')) {
    throw new ContainerSlugInvalidError({ projectKey: '', slug })
  }
}

/** 任务行最小定位形状（解析/去重/链计数消费；全列读面归 query/读动词） */
export interface TaskKeyRow {
  id: string
  slug: string
  local_id: string
  task_status: TaskStatus
  /** task_type 列原值（只读历史词表——新任务恒空串占位，列保留 NOT NULL） */
  task_type: string
  fix_of_task_id: string | null
}

const TASK_KEY_COLUMNS = `id, slug, local_id, task_status, task_type, fix_of_task_id`

/** context_json 规范形（键序无关——存储串/输入串两侧统一按键序排序后比较；null/非法串 → 原样区分） */
export function canonicalContext(contextJson: string | null): string | null {
  if (contextJson === null) return null
  try {
    const parsed = JSON_VALUE_SCHEMA.safeParse(JSON.parse(contextJson))
    if (!parsed.success) return contextJson
    return JSON.stringify(sortKeys(parsed.data))
  } catch {
    return contextJson
  }
}

function sortKeys(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, sortKeys(value[k]!)]),
    )
  }
  return value
}

/** 自然键复合呈现（'slug/localId'——dispatchPrompt TASK_ID / 环路径节点同口径） */
export function naturalKey(slug: string, localId: string): string {
  return `${slug}/${localId}`
}

/**
 * localId 混合分配：常规任务数值顺延（max(major, minor) 的 minor + 1，如 2.7 → 2.8；
 * 空库起点 1.1）+ 动态追加语义前缀 fix-N / disc-N（max(existing prefix-N) + 1）。
 * 计数作用域 = project_key + slug（uq_task_tasks_project_slug_local 同容器键空间）。
 */
export function allocateLocalId(
  db: Database.Database,
  projectKey: string,
  slug: string,
  prefix: 'numeric' | 'fix' | 'disc',
): string {
  const rows = db
    .prepare<
      SQLInputValue | undefined,
      { local_id: string }
    >(`SELECT local_id FROM task_tasks WHERE project_key = ? AND slug = ?`)
    .all(projectKey, slug)
  if (prefix === 'numeric') {
    let maxMajor = 0
    let maxMinor = 0
    let seen = false
    for (const { local_id } of rows) {
      const m = /^(\d+)(?:\.(\d+))?$/.exec(local_id)
      if (m === null) continue
      const major = Number(m[1])
      const minor = m[2] === undefined ? 0 : Number(m[2])
      if (
        !seen ||
        major > maxMajor ||
        (major === maxMajor && minor > maxMinor)
      ) {
        seen = true
        maxMajor = major
        maxMinor = minor
      }
    }
    return seen ? `${maxMajor}.${maxMinor + 1}` : '1.1'
  }
  const head = `${prefix}-`
  let maxN = 0
  for (const { local_id } of rows) {
    if (!local_id.startsWith(head)) continue
    const rest = local_id.slice(head.length)
    if (/^\d+$/.test(rest)) maxN = Math.max(maxN, Number(rest))
  }
  return `${head}${maxN + 1}`
}

/**
 * 可达性 DFS（新边 (S←T)+(T←D) 成环 ⟺ D 经既有出边可达 S）。出边方向 =
 * (task_id=等待方 → prerequisite_id=前置方)。命中返回路径 [from, …, target]。
 */
export function findPathThroughOutEdges(
  db: Database.Database,
  fromId: string,
  targetId: string,
): string[] | null {
  const next = db.prepare<
    SQLInputValue | undefined,
    { prerequisite_id: string }
  >(`SELECT prerequisite_id FROM task_edges WHERE task_id = ?`)
  const parent = new Map<string, string>()
  const visited = new Set<string>([fromId])
  const stack: string[] = [fromId]
  while (stack.length > 0) {
    const cur = stack.pop() as string
    if (cur === targetId) {
      const path: string[] = []
      let node: string | undefined = cur
      while (node !== undefined) {
        path.unshift(node)
        if (node === fromId) break
        node = parent.get(node)
      }
      return path
    }
    for (const row of next.all(cur)) {
      const n = row.prerequisite_id
      if (visited.has(n)) continue
      visited.add(n)
      parent.set(n, cur)
      stack.push(n)
    }
  }
  return null
}

/** 批量自然键水化（环路径/链诊断的节点呈现——'slug/localId' 复合） */
export function naturalKeysByIds(
  db: Database.Database,
  ids: readonly string[],
): Map<string, string> {
  const keys = new Map<string, string>()
  if (ids.length === 0) return keys
  const placeholders = ids.map(() => '?').join(', ')
  const rows = db
    .prepare<
      SQLInputValue | undefined,
      { id: string; slug: string; local_id: string }
    >(`SELECT id, slug, local_id FROM task_tasks WHERE id IN (${placeholders})`)
    .all(...ids)
  for (const r of rows) keys.set(r.id, naturalKey(r.slug, r.local_id))
  return keys
}

/** 修复任务 local_id 形制（循环按 fix-N / disc-N 前缀识别修复任务——task-tools-card-query） */
const FIX_LOCAL_ID_RE = /^fix-\d+$/
const DISC_LOCAL_ID_RE = /^disc-\d+$/

/**
 * 修复链深上溯（task-tools-card-query——沿 task_tasks.fix_of_task_id 列上溯，不读边：
 * 增删等待边不影响链深判定与修复任务复用判定）。仅 ^fix-\d+$ 形制的修复任务耗深——
 * disc 继任不耗深（遍历不中断、计数跳过）；上限判定 = fix 祖先数 + 1。
 * 返回 = 修复祖先链（近 → 远序）与 fix 祖先计数；fix_of 关系成环（数据漂移）fail-loud。
 */
function fixOfAncestry(
  db: Database.Database,
  sourceId: string,
): { ancestors: TaskKeyRow[]; fixCount: number } {
  const byId = db.prepare<SQLInputValue | undefined, TaskKeyRow>(
    `SELECT ${TASK_KEY_COLUMNS} FROM task_tasks WHERE id = ?`,
  )
  const ancestors: TaskKeyRow[] = []
  let cur = sourceId
  const seen = new Set<string>()
  for (;;) {
    const row = byId.get(cur)
    if (row === undefined) break
    ancestors.push(row) // 含源自身——fixCount = 源在 fix 链上的深度位（含头）
    if (row.fix_of_task_id === null) break
    if (seen.has(row.fix_of_task_id)) {
      throw new Error(
        `fix_of 修复关系成环（数据漂移）：${row.slug}/${row.local_id}`,
      )
    }
    seen.add(row.fix_of_task_id)
    const parent = byId.get(row.fix_of_task_id)
    if (parent === undefined) break
    cur = parent.id
  }
  return {
    ancestors,
    fixCount: ancestors.filter((r) => FIX_LOCAL_ID_RE.test(r.local_id)).length,
  }
}

/** 链深错误链呈现（远 → 近——'slug/localId' 复合；源自身含在 ancestors 内） */
function fixChainKeys(
  db: Database.Database,
  ancestors: readonly TaskKeyRow[],
): string[] {
  const keys = naturalKeysByIds(
    db,
    ancestors.map((t) => t.id),
  )
  return ancestors
    .slice()
    .reverse()
    .map((t) => keys.get(t.id) ?? t.id)
}

/** fix 链深守卫（上限判定单源——addTask 事务内与 batchAddTasks dry-run 共用） */
function assertChainDepthAllowed(
  db: Database.Database,
  projectKey: string,
  containerSlug: string,
  source: TaskKeyRow,
): void {
  const { ancestors, fixCount } = fixOfAncestry(db, source.id)
  const depth = fixCount + 1
  if (depth > FIX_CHAIN_DEPTH_LIMIT) {
    throw new ChainDepthExceededError({
      projectKey,
      containerSlug,
      chain: fixChainKeys(db, ancestors),
      depth,
      limit: FIX_CHAIN_DEPTH_LIMIT,
    })
  }
}

/** block_source 状态守卫：blockSource=true 对 in_progress / 终态源 fail-loud（事务内先于一切写） */
function assertBlockSourceAllowed(
  projectKey: string,
  source: TaskKeyRow,
  blockSource: boolean | undefined,
): void {
  if (blockSource !== true) return
  if (source.task_status === 'in_progress') {
    throw new BlockSourceInProgressError({
      projectKey,
      taskRef: { slug: source.slug, localId: source.local_id },
      taskStatus: 'in_progress',
    })
  }
  if (
    (['completed', 'skipped', 'rejected'] as readonly string[]).includes(
      source.task_status,
    )
  ) {
    throw new BlockSourceTerminalError({
      projectKey,
      taskRef: { slug: source.slug, localId: source.local_id },
      taskStatus: source.task_status as 'completed' | 'skipped' | 'rejected',
    })
  }
}

// ───────────── 单条 addTask 入参/出参（容器 slug 化终态——零 goal/spec 感知） ─────────────

export interface AddTaskInput {
  readonly projectKey: string
  /** 容器键（容器 = slug 本身） */
  readonly slug: string
  readonly title: string
  /** 任务类型（退役终态——task-loop-expert-carried-tasks Goal #3：类型值不再写入，
   *  task_type 列恒空串占位；本参数仅为旧调用方编译兼容保留，域动词忽略其值） */
  readonly type?: TaskType
  /** 专家指派键（expert 列写入；域动词不校验——必填与存在/启用校验只在工具层） */
  readonly expert?: string
  /** 任务简报正文内容源（brief 列） */
  readonly brief?: string
  /** AC 承担面（任务定义侧清单——task 唯一验收承接面） */
  readonly acceptanceCriteria?: readonly string[]
  readonly priority?: 'P0' | 'P1' | 'P2'
  /** 交付档位声明（task_tasks.tiers 列——域动词对循环内部调用方允许空；工具层必填校验） */
  readonly tiers?: readonly string[]
  readonly estimatedTime?: string
  /** 受影响文件范围（结构化对象三键） */
  readonly scope?: TaskScope
  /** 附加上下文注入（KEY=VALUE） */
  readonly context?: Readonly<Record<string, string>>
  /** 依赖前置（同容器 localId） */
  readonly dependsOn?: readonly string[]
  /** before 后继（单事务建任务 + 给后继补 dependsOn 新边） */
  readonly before?: readonly string[]
  /** fix 链源对（与 blockSource 配对使用） */
  readonly sourceTask?: { readonly slug: string; readonly localId: string }
  /** true = fix 链（挂等待边 + 源 auto-block）；false/缺席 = disc 径 */
  readonly blockSource?: boolean
  readonly breaking?: boolean
  /** 验收阈值期望值（0–1；coverage_threshold 列名实直对） */
  readonly coverageThreshold?: number
  readonly complexity?: 'low' | 'medium' | 'high'
}

export interface AddTaskResult {
  readonly taskId: string
  readonly slug: string
  readonly localId: string
  readonly reused: boolean
  /** 内部标记：fix 去重命中时补写了既有卡 AC（回执仍 reused=true；调用点据此发射任务变更事件） */
  readonly acBackfilled?: boolean
  readonly beforeSuccessors?: readonly string[]
}

/** 同容器行解析（project_key + slug + local_id 三键） */
function resolveContainerTask(
  db: Database.Database,
  projectKey: string,
  slug: string,
  localId: string,
): TaskKeyRow | undefined {
  return db
    .prepare<SQLInputValue | undefined, TaskKeyRow>(
      `SELECT ${TASK_KEY_COLUMNS} FROM task_tasks
       WHERE project_key = ? AND slug = ? AND local_id = ?`,
    )
    .get(projectKey, slug, localId)
}

/** 任务级去重查捞（判例 fix-11 硬约束——修复任务去重三判据合取：同修复来源且未终态 +
 *  brief 相等 + context 键序无关规范化相等；task_type 一支随类型退役摘除；命中即复用既有行，
 *  异内容正常建行） */
function findReusableTask(
  db: Database.Database,
  sourceId: string,
  brief: string | undefined,
  context: Readonly<Record<string, string>> | undefined,
):
  | { id: string; slug: string; local_id: string; ac_json: string | null }
  | undefined {
  const active = db
    .prepare<
      SQLInputValue | undefined,
      {
        id: string
        slug: string
        local_id: string
        brief: string | null
        context_json: string | null
        ac_json: string | null
      }
    >(
      `SELECT id, slug, local_id, brief, context_json, ac_json FROM task_tasks
       WHERE fix_of_task_id = ?
         AND task_status NOT IN ('completed', 'skipped', 'rejected')
       ORDER BY created_at, id LIMIT 1`,
    )
    .get(sourceId)
  if (
    active !== undefined &&
    active.brief === (brief ?? null) &&
    canonicalContext(active.context_json) ===
      canonicalContext(context === undefined ? null : JSON.stringify(context))
  ) {
    return active
  }
  return undefined
}

/** fix 去重命中时的 AC 补写（既有卡 AC 为空——判据单源谓词判；本次 AC 合格 → 同事务
 *  UPDATE ac_json + 追加 verb='update-ac' 审计行（actor='core'，写法照 update.ts）。
 *  回执 reused 保持为 true，调用点据此发射任务变更事件） */
function backfillReuseAc(
  db: Database.Database,
  now: string,
  hit: { id: string; ac_json: string | null },
  acceptanceCriteria: readonly string[] | undefined,
): boolean {
  if (
    acceptanceCriteria === undefined ||
    acceptanceCriteriaIssue(acceptanceCriteria) !== undefined
  )
    return false
  // 解析失败/劣形 = 既有 AC 不合格，照常走补写（劣形丢弃——schema 校验收窄）。
  const existing = decodeJson(
    hit.ac_json ?? '',
    STRING_ARRAY_SCHEMA,
    undefined,
    'ac_json',
  )
  if (acceptanceCriteriaIssue(existing) === undefined) return false
  db.prepare(
    `UPDATE task_tasks SET ac_json = ?, updated_at = ? WHERE id = ?`,
  ).run(JSON.stringify(acceptanceCriteria), now, hit.id)
  db.prepare(
    `INSERT INTO task_records (task_id, verb, payload_json, actor, created_at, updated_at)
     VALUES (?, 'update-ac', ?, 'core', ?, ?)`,
  ).run(hit.id, JSON.stringify(acceptanceCriteria), now, now)
  return true
}

/** task_tasks 行写入点（task_tasks 列面 v2——缺省 pending/medium 族；id 纯 UUID
 *  调用点生成。唯一键冲突原样上抛——错误映射归调用点语义，本 helper 零吞零转。
 *  退役三列（estimated_time/breaking/coverage_threshold）入参声明保留、值不落库） */
function insertTaskRow(
  db: Database.Database,
  now: string,
  projectKey: string,
  slug: string,
  localId: string,
  fields: Pick<
    AddTaskInput,
    | 'title'
    | 'type'
    | 'expert'
    | 'brief'
    | 'acceptanceCriteria'
    | 'priority'
    | 'tiers'
    | 'scope'
    | 'context'
    | 'complexity'
  >,
  sourceId: string | null,
): string {
  const taskId = randomUUID()
  db.prepare(
    `INSERT INTO task_tasks (id, slug, local_id, title, task_type, task_status, brief, ac_json, priority,
       scope_json, context_json, tiers, fix_of_task_id, complexity, expert, project_key, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    taskId,
    slug,
    localId,
    fields.title,
    '', // task_type 列保留只读 NOT NULL——类型退役终态（Goal #3）：恒空串占位，不再写词表值
    fields.brief ?? null,
    fields.acceptanceCriteria === undefined
      ? null
      : JSON.stringify(fields.acceptanceCriteria),
    fields.priority ?? null,
    fields.scope === undefined ? null : JSON.stringify(fields.scope),
    fields.context === undefined ? null : JSON.stringify(fields.context),
    fields.tiers === undefined
      ? null
      : JSON.stringify(normalizeTiers(fields.tiers)),
    sourceId,
    fields.complexity ?? 'medium',
    fields.expert ?? null,
    projectKey,
    now,
    now,
  )
  return taskId
}

/** add 记录行（actor='plugin-tool'） */
function insertAddRecord(
  db: Database.Database,
  now: string,
  taskId: string,
): void {
  db.prepare(
    `INSERT INTO task_records (task_id, verb, actor, created_at, updated_at)
     VALUES (?, 'add', 'plugin-tool', ?, ?)`,
  ).run(taskId, now, now)
}

/** block-source 写路径内聚效果：源同事务置 blocked + auto-block 记录（不经转移校验面；
 *  fix-chain 边插入语句由调用点注入——单条 INSERT vs INSERT OR IGNORE 幂等形态分叉保留原样） */
function appendAutoBlock(
  db: Database.Database,
  now: string,
  insertFixChainEdge: (sourceId: string) => void,
  source: TaskKeyRow,
): void {
  // 源已 blocked 时状态不变（自环不登记、不校验）；其余源态写入前经双键校验
  if (source.task_status !== 'blocked')
    assertActionAllowed(source.task_status, 'blocked', 'auto-block')
  insertFixChainEdge(source.id)
  db.prepare(
    `UPDATE task_tasks SET task_status = 'blocked', updated_at = ? WHERE id = ?`,
  ).run(now, source.id)
  db.prepare(
    `INSERT INTO task_records (task_id, verb, from_status, to_status, actor, created_at, updated_at)
     VALUES (?, 'auto-block', ?, 'blocked', 'core', ?, ?)`,
  ).run(source.id, source.task_status, now, now)
}

/**
 * Interface 1 addTask：task_tasks 行 → task_edges 行 → task_records 行单事务全成全败。
 * 顺序：sourceTask 解析 → 任务级去重（四判据合取）→ dependsOn 解析 → before 解析 + 状态守卫
 * → blocked 源建链守卫 → block_source 状态守卫 → localId 分配 → 链深 ≤6 → 增量环校验 →
 * 写入 → 边 → 记录 → auto-block。
 */
export async function addTask(
  deps: TasksVerbDeps,
  input: AddTaskInput,
): Promise<AddTaskResult> {
  assertContainerSlugAllowed(input.slug)
  // ⓪ AC 建卡门（判据单源谓词——零 AC 任务拒写，事务前拒绝即零落库）
  const acIssue = acceptanceCriteriaIssue(input.acceptanceCriteria)
  if (acIssue !== undefined) {
    throw new AcceptanceCriteriaRequiredError({
      verb: 'addTask',
      reason: acIssue,
    })
  }
  if (input.projectKey === '') {
    throw new Error('projectKey 派生失败（空归属键）——容器写点拒写')
  }
  const db = deps.db
  const now = new Date().toISOString()

  const result = withTransaction(db, (): AddTaskResult => {
    // ② sourceTask 解析（uq_task_tasks_project_slug_local 三键查捞）
    const source = resolveAddSource(db, input)

    // ③ 任务级去重（两级去重之一）：同源且未终态 + brief 相等 +
    //    context 键序无关规范化相等 → 复用既有行（reused=true；判例 fix-11 硬约束——
    //    判据四支合取，异内容第二单正常建行，禁回退「同源同型即吞并」旧判据）；
    //    既有卡 AC 为空而本次 AC 合格 → 同事务补写 ac_json + update-ac 审计行（回执仍 reused）
    if (source !== undefined) {
      const reused = reuseIfDuplicate(db, now, input, source)
      if (reused !== undefined) return reused
    }

    // ④ dependsOn / ④b before 后继解析（同容器三键查捞）
    const depends = resolveAddPrerequisites(db, input)
    const successors = resolveAddSuccessors(db, input)

    // ④c blocked 源建链守卫：源已 blocked ∧ blockSource 缺省 → ERR_BLOCK_SOURCE_REQUIRED
    if (
      source !== undefined &&
      source.task_status === 'blocked' &&
      input.blockSource !== true
    ) {
      throw new BlockSourceRequiredError({
        projectKey: input.projectKey,
        taskRef: {
          slug: source.slug,
          localId: source.local_id,
        },
        taskStatus: 'blocked',
      })
    }

    // ④d block_source 状态守卫（对 in_progress / 终态源 fail-loud）
    if (source !== undefined) {
      assertBlockSourceAllowed(input.projectKey, source, input.blockSource)
    }

    // ⑤ localId 分配（blockSource → fix-N / 携源未阻 → disc-N / 常规 → 数值顺延）
    const localId = allocateLocalId(
      db,
      input.projectKey,
      input.slug,
      input.sourceTask !== undefined
        ? input.blockSource === true
          ? 'fix'
          : 'disc'
        : 'numeric',
    )

    // ⑥ fix 链深 ≤6（沿 fix_of_task_id 列上溯——仅约束 blockSource 的 fix 任务，disc 继任不耗深）
    //    ⑦/⑦b 增量环校验（dependsOn × blockSource × before 后继组合）
    assertAddCycleSafety(db, input, source, depends, successors, localId)

    return insertAddRows(db, input, source, depends, successors, localId, now)
  })

  // 复用命中纯读不发射；去重补写 AC 时既有卡被更新（acBackfilled 标记），随事务提交发射
  if (!result.reused || result.acBackfilled === true)
    deps.events.emitTasksChanged(input.projectKey)
  return result
}

function resolveAddSource(
  db: Database.Database,
  input: AddTaskInput,
): TaskKeyRow | undefined {
  if (input.sourceTask === undefined) return undefined
  const source = resolveContainerTask(
    db,
    input.projectKey,
    input.sourceTask.slug,
    input.sourceTask.localId,
  )
  if (source === undefined) {
    throw new TaskNotFoundError({
      projectKey: input.projectKey,
      taskRef: input.sourceTask,
      containerSlug: input.slug,
    })
  }
  return source
}

function resolveAddPrerequisites(
  db: Database.Database,
  input: AddTaskInput,
): TaskKeyRow[] {
  const depends: TaskKeyRow[] = []
  for (const localId of input.dependsOn ?? []) {
    const dep = resolveContainerTask(db, input.projectKey, input.slug, localId)
    if (dep === undefined) {
      throw new TaskNotFoundError({
        projectKey: input.projectKey,
        taskRef: { slug: input.slug, localId },
        containerSlug: input.slug,
      })
    }
    depends.push(dep)
  }
  return depends
}

function resolveAddSuccessors(
  db: Database.Database,
  input: AddTaskInput,
): TaskKeyRow[] {
  const successors: TaskKeyRow[] = []
  for (const localId of input.before ?? []) {
    const succ = resolveContainerTask(db, input.projectKey, input.slug, localId)
    if (succ === undefined) {
      throw new TaskNotFoundError({
        projectKey: input.projectKey,
        taskRef: { slug: input.slug, localId },
        containerSlug: input.slug,
      })
    }
    if (
      !(BEFORE_SUCCESSOR_ALLOWED_STATUSES as readonly string[]).includes(
        succ.task_status,
      )
    ) {
      const action =
        succ.task_status === 'in_progress'
          ? ('pauseTask' as const)
          : succ.task_status === 'interrupted'
            ? ('human' as const)
            : ('terminal' as const)
      throw new BeforeSuccessorInvalidError({
        projectKey: input.projectKey,
        taskRef: { slug: succ.slug, localId: succ.local_id },
        taskStatus: succ.task_status,
        action,
      })
    }
    successors.push(succ)
  }
  return successors
}

/** ③ 任务级去重命中即复用（既有卡 AC 为空 → 同事务补写 ac_json + update-ac 审计行） */
function reuseIfDuplicate(
  db: Database.Database,
  now: string,
  input: AddTaskInput,
  source: TaskKeyRow,
): AddTaskResult | undefined {
  const hit = findReusableTask(db, source.id, input.brief, input.context)
  if (hit === undefined) return undefined
  const acBackfilled = backfillReuseAc(db, now, hit, input.acceptanceCriteria)
  return {
    taskId: hit.id,
    slug: hit.slug,
    localId: hit.local_id,
    reused: true,
    ...(acBackfilled ? { acBackfilled } : {}),
  }
}

/** ⑥ fix 链深 ≤6（沿 fix_of_task_id 列上溯）⑦/⑦b 增量环校验（dependsOn × blockSource
 *  × before 后继组合）：自各 D 沿既有出边可达性 DFS 找 S */
function assertAddCycleSafety(
  db: Database.Database,
  input: AddTaskInput,
  source: TaskKeyRow | undefined,
  depends: readonly TaskKeyRow[],
  successors: readonly TaskKeyRow[],
  localId: string,
): void {
  if (source !== undefined && input.blockSource === true) {
    assertChainDepthAllowed(db, input.projectKey, input.slug, source)
  }
  if (input.blockSource === true) {
    if (source === undefined) {
      throw new Error(
        'blockSource 需要 sourceTask（fix 链协议数据面——输入契约违例）',
      )
    }
    for (const d of depends) {
      const hopPath =
        d.id === source.id
          ? [d.id]
          : findPathThroughOutEdges(db, d.id, source.id)
      if (hopPath !== null) {
        const keys = naturalKeysByIds(db, [source.id, ...hopPath])
        const tKey = naturalKey(input.slug, localId)
        const cycle = [
          keys.get(source.id) ?? source.id,
          tKey,
          ...hopPath.map((id) => keys.get(id) ?? id),
        ]
        throw new CycleDetectedError({ cycle })
      }
    }
  }
  for (const s of successors) {
    for (const d of depends) {
      const hopPath =
        d.id === s.id ? [d.id] : findPathThroughOutEdges(db, d.id, s.id)
      if (hopPath !== null) {
        const keys = naturalKeysByIds(db, [s.id, ...hopPath])
        const tKey = naturalKey(input.slug, localId)
        throw new CycleDetectedError({
          cycle: [
            keys.get(s.id) ?? s.id,
            tKey,
            ...hopPath.map((id) => keys.get(id) ?? id),
          ],
        })
      }
    }
  }
}

/** ⑨⑩⑩b⑪⑫ 写入段：task_tasks 行 → edges 行 → records 行 → block-source auto-block */
function insertAddRows(
  db: Database.Database,
  input: AddTaskInput,
  source: TaskKeyRow | undefined,
  depends: readonly TaskKeyRow[],
  successors: readonly TaskKeyRow[],
  localId: string,
  now: string,
): AddTaskResult {
  // ⑨ task_tasks 行（id = 纯 UUID 写入点生成 + 缺省 pending/medium/false 族；v1 列面）
  let taskId: string
  try {
    taskId = insertTaskRow(
      db,
      now,
      input.projectKey,
      input.slug,
      localId,
      input,
      source?.id ?? null,
    )
  } catch (cause) {
    if (
      cause instanceof Error &&
      isUniqueViolation(cause, 'uq_task_tasks_project_slug_local')
    ) {
      throw new TaskExistsError({
        projectKey: input.projectKey,
        slug: input.slug,
        localId,
      })
    }
    throw cause
  }

  // ⑩ edges 行：dependsOn = manual（重复报错）；block-source = fix-chain（INSERT OR IGNORE 幂等）
  const insertEdge = db.prepare(
    `INSERT INTO task_edges (task_id, prerequisite_id, origin, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
  )
  const insertEdgeIgnore = db.prepare(
    `INSERT OR IGNORE INTO task_edges (task_id, prerequisite_id, origin, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
  )
  for (const dep of depends) {
    try {
      insertEdge.run(taskId, dep.id, 'manual', now, now)
    } catch (cause) {
      if (cause instanceof Error && isUniqueViolation(cause, 'task_edges')) {
        throw new TaskExistsError({
          projectKey: input.projectKey,
          edge: { taskId, prerequisiteId: dep.id },
        })
      }
      throw cause
    }
  }

  // ⑩b before 后继挂边（manual 边 后继 ← 新任务）
  for (const succ of successors) {
    try {
      insertEdge.run(succ.id, taskId, 'manual', now, now)
    } catch (cause) {
      if (cause instanceof Error && isUniqueViolation(cause, 'task_edges')) {
        throw new TaskExistsError({
          projectKey: input.projectKey,
          edge: { taskId: succ.id, prerequisiteId: taskId },
        })
      }
      throw cause
    }
  }

  // ⑪ records 行：add（actor='plugin-tool'）
  insertAddRecord(db, now, taskId)

  // ⑫ block-source 写路径内聚效果：源同事务置 blocked + auto-block 记录（不经转移校验面）
  if (input.blockSource === true && source !== undefined) {
    appendAutoBlock(
      db,
      now,
      (sourceId) =>
        insertEdgeIgnore.run(sourceId, taskId, 'fix-chain', now, now),
      source,
    )
  }

  return {
    taskId,
    slug: input.slug,
    localId,
    reused: false,
    ...(successors.length > 0
      ? {
          beforeSuccessors: successors.map((s) =>
            naturalKey(s.slug, s.local_id),
          ),
        }
      : {}),
  }
}

// ───────── batchAddTasks（修订裁决 10：dry-run 收集制校验 + 整批单事务两遍式落库） ─────────

/** 批量单项入参（批内互引锚 = localId；fix 链参数逐条生效） */
export interface BatchAddTaskItem {
  readonly localId: string
  readonly title: string
  /** 任务类型（退役过渡——工具层不再传；域动词不校验） */
  readonly type?: TaskType
  /** 专家指派键（expert 列写入；必填与存在/启用校验只在工具层——域动词零校验） */
  readonly expert?: string
  readonly brief?: string
  readonly acceptanceCriteria?: readonly string[]
  readonly priority?: 'P0' | 'P1' | 'P2'
  /** 交付档位声明（batch 工具面必填——collectItemErrors 校验单源） */
  readonly tiers?: readonly string[]
  readonly estimatedTime?: string
  readonly scope?: TaskScope
  readonly context?: Readonly<Record<string, string>>
  readonly dependsOn?: readonly string[]
  readonly before?: readonly string[]
  readonly sourceTask?: { readonly slug: string; readonly localId: string }
  readonly blockSource?: boolean
  readonly breaking?: boolean
  readonly coverageThreshold?: number
  readonly complexity?: 'low' | 'medium' | 'high'
}

export interface BatchAddTasksInput {
  readonly projectKey: string
  readonly slug: string
  readonly tasks: readonly BatchAddTaskItem[]
}

export interface BatchAddItemResult {
  readonly localId: string
  readonly status: 'added' | 'reused'
  readonly taskId: string
  readonly slug: string
}

export interface BatchAddTasksResult {
  readonly ok: boolean
  readonly results?: readonly BatchAddItemResult[]
  readonly summary?: { readonly added: number; readonly reused: number }
  readonly errors?: readonly BatchItemError[]
}

const SCOPE_KEYS = ['created', 'modified', 'removed'] as const

const RELATIVE_PATH_RE = /^[A-Za-z0-9_.\-/\\@[\](){} ]+$/

/** dry-run 单项字段校验（收集制——错误逐项累积，零 fail-fast；零 db 写点） */
function collectItemErrors(
  db: Database.Database,
  projectKey: string,
  slug: string,
  tasks: readonly BatchAddTaskItem[],
): BatchItemError[] {
  const errors: BatchItemError[] = []
  const seenLocalIds = new Map<string, number>()

  tasks.forEach((item, index) => {
    const fail = (
      field: string,
      code: string,
      message: string,
      fixHint: string,
    ): void => {
      errors.push({ index, field, code, message, fixHint })
    }
    checkItemBasics(item, index, fail, seenLocalIds)
    checkItemScope(item, fail)
    checkItemFixChain(db, projectKey, slug, tasks, item, fail)
  })

  // 6. 依赖关系（批内互引解析为批内 localId / 库内既有任务；悬空收集 + 环检测）
  checkBatchDependencies(db, projectKey, slug, tasks, errors)
  const cycleErr = findBatchCycle(tasks)
  if (cycleErr !== undefined) errors.push(cycleErr)
  return errors
}

type ItemFail = (
  field: string,
  code: string,
  message: string,
  fixHint: string,
) => void

function checkItemBasics(
  item: BatchAddTaskItem,
  index: number,
  fail: ItemFail,
  seenLocalIds: Map<string, number>,
): void {
  // 1. localId（批内重复拒全批）
  if (typeof item.localId !== 'string' || item.localId.trim() === '') {
    fail(
      'localId',
      'ERR_DUP_LOCAL_ID',
      'localId 缺席',
      "每条任务必带批内唯一 localId（如 '2.1'）",
    )
  } else if (seenLocalIds.has(item.localId)) {
    fail(
      'localId',
      'ERR_DUP_LOCAL_ID',
      `localId '${item.localId}' 批内重复（首现 #${seenLocalIds.get(item.localId)}）`,
      '批内 localId 唯一——批内互引用 localId 表达，重复即全批拒绝',
    )
  } else {
    seenLocalIds.set(item.localId, index)
  }
  // 2. title（type 词表校验随工具层 type 退役移除——新任务不再写 task_type 词表值）
  if (typeof item.title !== 'string' || item.title.trim() === '') {
    fail(
      'title',
      'ERR_FIELD_REQUIRED',
      'title 缺席或空白',
      'title 为必填非空字符串',
    )
  }
  // 2b. AC 建卡门（判据单源谓词——缺席/空数组/空白条目收集拒，与 addTask 单条同门；
  //     收集制保持一次报全，错误信封带该项 index + localId）
  const acIssue = acceptanceCriteriaIssue(item.acceptanceCriteria)
  if (acIssue !== undefined) {
    fail(
      'acceptanceCriteria',
      'ERR_AC_REQUIRED',
      acIssue,
      'acceptance_criteria 必填非空——缺席/空数组/含空白条目均拒，逐条写可验证的验收判据文本',
    )
  }
  // 2c. tiers（必填非空 + 封闭词表——交付档位判定的建卡约束面；词表正本 = lib-api delivery-tiers）
  if (!Array.isArray(item.tiers) || item.tiers.length === 0) {
    fail(
      'tiers',
      'ERR_TIERS_REQUIRED',
      'tiers 缺席或为空',
      'tiers 必填非空——声明交付档位（六值），取值限于封闭词表',
    )
  } else {
    const unknownTiers = item.tiers.filter(
      (f) => !(DELIVERY_TIERS as readonly string[]).includes(f),
    )
    if (unknownTiers.length > 0) {
      fail(
        'tiers',
        'ERR_TIERS_INVALID',
        `tiers 词表外取值：${unknownTiers.join(', ')}`,
        TIERS_VOCAB_HINT,
      )
    }
  }
  // 3. context KEY=VALUE 形制（重复键拒绝规则归装配方解析层——此处校验对象形值全字符串）
  if (item.context !== undefined) {
    for (const [k, v] of Object.entries(item.context)) {
      if (k.trim() === '')
        fail(
          'context',
          'ERR_CONTEXT_INVALID',
          'context 键空白',
          'context 键非空',
        )
      if (typeof v !== 'string') {
        fail(
          'context',
          'ERR_CONTEXT_INVALID',
          `context['${k}'] 值非字符串`,
          'context 值 = KEY=VALUE 字符串（如 SKIP_EVAL_GATE=1）',
        )
      }
    }
  }
}

function checkItemScope(item: BatchAddTaskItem, fail: ItemFail): void {
  if (item.scope === undefined) return
  const seen = new Map<string, string>()
  for (const key of SCOPE_KEYS) {
    const arr = item.scope[key]
    if (arr === undefined) continue
    for (const p of arr) {
      if (typeof p !== 'string') {
        fail(
          'scope',
          'ERR_SCOPE_INVALID',
          `scope.${key} 含非字符串元素`,
          "scope 元素 = 相对项目根路径字符串（如 'plugins/task-loop/host/index.ts'）",
        )
        continue
      }
      if (/^([A-Za-z]:)?[\\/]/.test(p) || p.includes('..')) {
        fail(
          'scope',
          'ERR_SCOPE_ABSOLUTE_PATH',
          `scope.${key} 路径非相对项目根：'${p}'`,
          'scope 元素 = 相对项目根路径，禁绝对路径与 .. 上跳',
        )
        continue
      }
      if (!RELATIVE_PATH_RE.test(p)) {
        fail(
          'scope',
          'ERR_SCOPE_INVALID',
          `scope.${key} 路径形制非法：'${p}'`,
          'scope 元素 = 相对项目根路径字符串',
        )
      }
      const owner = seen.get(p)
      if (owner !== undefined) {
        fail(
          'scope',
          'ERR_SCOPE_CROSS_ARRAY_DUP',
          `路径 '${p}' 跨数组重复（已见 scope.${owner}）`,
          '同一路径只能出现在一个数组中',
        )
      } else {
        seen.set(p, key)
      }
    }
  }
  for (const key of Object.keys(item.scope)) {
    if (!(SCOPE_KEYS as readonly string[]).includes(key)) {
      fail(
        'scope',
        'ERR_SCOPE_UNKNOWN_KEY',
        `未知 scope 键 '${key}'`,
        'scope 键 ∈ 封闭枚举 {created, modified, removed}',
      )
    }
  }
}

function checkItemFixChain(
  db: Database.Database,
  projectKey: string,
  slug: string,
  tasks: readonly BatchAddTaskItem[],
  item: BatchAddTaskItem,
  fail: ItemFail,
): void {
  if (item.sourceTask === undefined) {
    if (item.blockSource === true) {
      fail(
        'blockSource',
        'ERR_INPUT_CONTRACT',
        'blockSource=true 需要 sourceTask 成对出现',
        'fix 链参数 sourceTask.slug + sourceTask.localId 必须成对',
      )
    }
    return
  }
  if (item.sourceTask.slug !== slug) {
    fail(
      'sourceTask',
      'ERR_TASK_NOT_FOUND',
      `fix 链源容器 '${item.sourceTask.slug}' ≢ 本批容器 '${slug}'`,
      'fix 链源须与本批同容器（sourceTask.slug = slug）',
    )
  }
  const hit = resolveContainerTask(
    db,
    projectKey,
    slug,
    item.sourceTask.localId,
  )
  const inBatch = tasks.some((t) => t.localId === item.sourceTask?.localId)
  if (hit === undefined && !inBatch) {
    fail(
      'sourceTask',
      'ERR_TASK_NOT_FOUND',
      `fix 链源未命中：${slug}/${item.sourceTask.localId}`,
      'sourceTask.slug + sourceTask.localId 必须成对且命中库内既有任务',
    )
  }
  if (hit !== undefined) {
    // 状态守卫按径归属：blocked 源必须走 fix 径（挂等待边承接）；in_progress / 终态源不可走
    // fix 径（挂不了等待边）；disc 径不触源（零等待边、不 auto-block），源状态不限。
    // Root cause: 守卫曾按 blockSource !== true 归到 disc 径——fix 径在 dry-run 零守卫且
    // 落库遍无事务内复核，终态源被建成 fix 并被 auto-block；disc 径反被拒。
    if (hit.task_status === 'blocked' && item.blockSource !== true) {
      fail(
        'blockSource',
        'ERR_BLOCK_SOURCE_REQUIRED',
        `源任务 ${slug}/${item.sourceTask.localId} 已 blocked——block_source 缺省或为 false`,
        '源已 blocked 必带 block_source=true（建 fix 链等待边，fix 完成即恢复源）',
      )
    }
    if (item.blockSource === true) {
      if (hit.task_status === 'in_progress') {
        fail(
          'blockSource',
          'ERR_BLOCK_SOURCE_IN_PROGRESS',
          `源任务 ${slug}/${item.sourceTask.localId} 正在执行——不可阻塞挂接`,
          '先 transition_task(源任务, to_status=suspended) → 经 add_tasks 以 fix_of（block_source 为 true）建修复任务 → resume',
        )
      }
      if (
        (['completed', 'skipped', 'rejected'] as readonly string[]).includes(
          hit.task_status,
        )
      ) {
        fail(
          'blockSource',
          'ERR_BLOCK_SOURCE_TERMINAL',
          `源任务 ${slug}/${item.sourceTask.localId} 已终态`,
          '源已终态——改用 disc 径（fix_of 带 block_source=false，local_id disc-<n>）或改选未终态源',
        )
      }
    }
  }
  // 5b. 带 fix_of 的任务项 local_id 形制（循环按 fix-N / disc-N 前缀识别修复任务）
  const formRe = item.blockSource === true ? FIX_LOCAL_ID_RE : DISC_LOCAL_ID_RE
  const formName =
    item.blockSource === true ? 'fix-<n>（如 fix-1）' : 'disc-<n>（如 disc-1）'
  if (!formRe.test(item.localId)) {
    fail(
      'localId',
      'ERR_FIX_LOCAL_ID_FORM',
      `带 fix_of 的任务项 local_id '${item.localId}' 不符合形制 ${formName}`,
      `带 fix_of 的任务项 local_id 形制：block_source 为 true 时 fix-<n>，否则 disc-<n>——循环按该形制识别修复任务`,
    )
  }
  // 5c. 修复链深上限（沿 fix_of_task_id 列上溯——仅约束 block_source 为 true 的修复任务）
  if (hit !== undefined && item.blockSource === true) {
    try {
      assertChainDepthAllowed(db, projectKey, slug, hit)
    } catch (cause) {
      if (cause instanceof ChainDepthExceededError) {
        const d = cause.data
        fail(
          'fix_of',
          'ERR_CHAIN_DEPTH_EXCEEDED',
          `fix 链深超限：新任务将处第 ${d.depth} 级（上限 ${d.limit}）——链 ${d.chain.join(' → ')}`,
          '链深到顶请人工介入（判废旧修复任务或改派他径），不在该链继续派生修复任务',
        )
      } else {
        throw cause
      }
    }
  }
}

function checkBatchDependencies(
  db: Database.Database,
  projectKey: string,
  slug: string,
  tasks: readonly BatchAddTaskItem[],
  errors: BatchItemError[],
): void {
  const batchIds = new Set(tasks.map((t) => t.localId))
  tasks.forEach((item, index) => {
    for (const refField of ['dependsOn', 'before'] as const) {
      for (const localId of item[refField] ?? []) {
        if (!batchIds.has(localId)) {
          const hit = resolveContainerTask(db, projectKey, slug, localId)
          if (hit === undefined) {
            errors.push({
              index,
              field: refField,
              code: 'ERR_DEPENDENCY_DANGLING',
              message: `${refField} 引用悬空：'${localId}'（批内/库内均无）`,
              fixHint:
                'dependsOn/before 引批内 localId 或同容器库内既有任务 localId',
            })
          }
        }
      }
    }
  })
}

/** 批内环检测（A↔B 即环；批内互引全在批内集合上判——库内既有拓扑已无环，写点增量校验承担） */
function findBatchCycle(
  tasks: readonly BatchAddTaskItem[],
): BatchItemError | undefined {
  const adjacency = new Map<string, string[]>()
  const batchIds = new Set(tasks.map((t) => t.localId))
  for (const item of tasks) {
    const deps = new Set<string>()
    for (const d of item.dependsOn ?? []) deps.add(d)
    adjacency.set(item.localId, [...deps])
  }
  // before 反转：item.before=[x] 意为 x 依赖 item——边 x→item
  for (const item of tasks) {
    for (const x of item.before ?? []) {
      const list = adjacency.get(x) ?? []
      if (!list.includes(item.localId)) list.push(item.localId)
      adjacency.set(x, list)
    }
  }
  const WHITE = 0
  const GRAY = 1
  const BLACK = 2
  const color = new Map<string, number>()
  const stack: string[] = []
  let cycle: string[] | undefined
  const dfs = (id: string): void => {
    color.set(id, GRAY)
    stack.push(id)
    for (const next of adjacency.get(id) ?? []) {
      const c = color.get(next) ?? WHITE
      if (c === GRAY) {
        const start = stack.indexOf(next)
        cycle = [...stack.slice(start), next]
        return
      }
      if (c === WHITE && batchIds.has(next)) {
        dfs(next)
        if (cycle !== undefined) return
      }
    }
    stack.pop()
    color.set(id, BLACK)
  }
  for (const id of batchIds) {
    if ((color.get(id) ?? WHITE) === WHITE) {
      dfs(id)
      if (cycle !== undefined) break
    }
  }
  if (cycle === undefined) return undefined
  return {
    index: tasks.findIndex((t) => t.localId === cycle?.[0]),
    field: 'dependsOn',
    code: 'ERR_DEPENDENCY_CYCLE',
    message: `批内依赖环：${cycle.join(' → ')}`,
    fixHint: '批内 A↔B 即环——调整 dependsOn/before 方向消除环后整批重提',
  }
}

/** dry-run 校验器单点导出（tool 层收集制合并面——解析层错与域层错一次报全且保证零写点） */
export function validateBatchAddTasks(
  deps: Pick<TasksVerbDeps, 'db'>,
  input: Pick<BatchAddTasksInput, 'projectKey' | 'slug' | 'tasks'>,
): BatchItemError[] {
  return collectItemErrors(deps.db, input.projectKey, input.slug, input.tasks)
}

/**
 * Interface 1 batchAddTasks：dry-run 收集制全量校验（零 db 写点）→ 全过后整批单事务两遍式
 * 落库（①全量 INSERT task_tasks → ②同事务连 task_edges（批内互引解析为批内 localId）+
 * fix 链派生（blockSource 逐条锁源置 blocked））。校验失败零落库；落库中途失败全批回滚零残留。
 */
export async function batchAddTasks(
  deps: TasksVerbDeps,
  input: BatchAddTasksInput,
): Promise<BatchAddTasksResult> {
  assertContainerSlugAllowed(input.slug)
  const db = deps.db
  const now = new Date().toISOString()

  // dry-run 收集制校验（零写点）
  const errors = collectItemErrors(
    db,
    input.projectKey,
    input.slug,
    input.tasks,
  )
  if (errors.length > 0) {
    throw new BatchInvalidError({
      projectKey: input.projectKey,
      slug: input.slug,
      errors,
    })
  }

  const results = withTransaction(db, (): BatchAddItemResult[] => {
    const out: BatchAddItemResult[] = []
    // ① 全量 INSERT（批内 localId 唯一已校验；任务级去重按条命中 reused 不阻断他条）
    const inserted = new Map<
      string,
      { id: string; status: 'added' | 'reused' }
    >()
    for (const item of input.tasks) {
      // 批内去重判据同 addTask 单条（fix 链源 + type + brief + context 规范化）
      const source = item.sourceTask
        ? resolveContainerTask(
            db,
            input.projectKey,
            item.sourceTask.slug,
            item.sourceTask.localId,
          )
        : undefined
      if (source !== undefined) {
        const hit = findReusableTask(db, source.id, item.brief, item.context)
        if (hit !== undefined) {
          // 命中复用同 addTask 单条：既有卡 AC 为空而本次 AC 合格 → 同事务补写（批面本就整批发射）
          backfillReuseAc(db, now, hit, item.acceptanceCriteria)
          inserted.set(item.localId, { id: hit.id, status: 'reused' })
          out.push({
            localId: item.localId,
            status: 'reused',
            taskId: hit.id,
            slug: hit.slug,
          })
          continue
        }
      }
      const localId = item.localId
      const taskId = insertTaskRow(
        db,
        now,
        input.projectKey,
        input.slug,
        localId,
        item,
        source?.id ?? null,
      )
      inserted.set(localId, { id: taskId, status: 'added' })
      insertAddRecord(db, now, taskId)
      out.push({ localId, status: 'added', taskId, slug: input.slug })
    }

    // ② 同事务连 task_edges（批内互引解析为批内 localId）+ fix 链派生（blockSource 逐条）
    const insertEdge = db.prepare(
      `INSERT OR IGNORE INTO task_edges (task_id, prerequisite_id, origin, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    const resolveId = (localId: string): string | undefined =>
      inserted.get(localId)?.id ??
      resolveContainerTask(db, input.projectKey, input.slug, localId)?.id
    for (const item of input.tasks) {
      const selfId = resolveId(item.localId) as string
      for (const d of item.dependsOn ?? []) {
        const depId = resolveId(d)
        if (depId !== undefined)
          insertEdge.run(selfId, depId, 'manual', now, now)
      }
      // before：item 是 x 的前置 → 边 (x ← item)
      for (const x of item.before ?? []) {
        const succId = resolveId(x)
        if (succId !== undefined)
          insertEdge.run(succId, selfId, 'manual', now, now)
      }
      // fix 链派生（blockSource 逐条同事务锁源任务置 blocked + auto-block 记录）
      if (item.blockSource === true && item.sourceTask !== undefined) {
        const source = resolveContainerTask(
          db,
          input.projectKey,
          item.sourceTask.slug,
          item.sourceTask.localId,
        )
        if (source !== undefined) {
          appendAutoBlock(
            db,
            now,
            (sourceId) =>
              insertEdge.run(sourceId, selfId, 'fix-chain', now, now),
            source,
          )
        }
      }
    }
    return out
  })

  const added = results.filter((r) => r.status === 'added').length
  const reused = results.length - added
  deps.events.emitTasksChanged(input.projectKey)
  return { ok: true, results, summary: { added, reused } }
}
