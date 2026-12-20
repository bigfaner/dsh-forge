// 原型数据集读面适配器（仅测试目录——替身不进 plugins/forge 产物）：
// 把 fixtures/prototype-dataset.ts 的原型样例数据投影成 WorkbenchHandles 各读面 DTO，
// 供独立壳以「原型同一数据集」渲染，与 design/prototype/index.html 逐像素比对（契约 §2 单源双向）。
// 投影规则 = 原型渲染逻辑的数据等价物：排序（活跃优先终态垫底）、复发链沿 rec 指针成链、
// 统计三面板聚合、时间线归并（检查点 + 任务事件 + 缺陷、同刻批量创建合并）。
// 时间线投影为结构化推导：行语义取自数据集字段（task.fix / task.blocked / task.blockedInfo /
// PROTO_CHECKPOINTS），禁对时间线文本做正则反推。
import type {
  BugCard,
  BugWorkbenchPage,
  BugWorkbenchQuery,
  BugChainRow,
  BugStatus,
  GetBugQuery,
  GetBugResponse,
  ListBugsQuery,
} from '@dsh-forge/lib-api/dto/bugs'
import type {
  CheckpointReadDto,
  ReviewCheckpointMark,
  ReviewTimelineEntry,
  TaskCard,
  TaskDetail,
  TaskGraphEdge,
  TaskRecordEntry,
} from '@dsh-forge/lib-api/dto/forge'
import type { WorkbenchHandles } from '../../plugins/forge/ui/workbench/ports/workbench-faces.js'
import type { WorkbenchDocTreeDto } from '../../plugins/forge/ui/workbench/ports/workbench-faces.js'
import type { SessionSummaryPort } from '../../plugins/forge/ui/workbench/ports/session-summary.js'
import type {
  SpecObjectiveStatus,
  SpecStatus,
} from '@dsh-forge/lib-api/dto/spec-remote'
import {
  BUGS_FORGE,
  GOALS,
  PROJECTS,
  SESSIONS,
  SHOW_GOALS,
  SPEC_DOCS,
  SPEC_EXTRA_DATA,
  SPEC_META,
  STATUS_ENUM,
  TASKS,
  TASK_EDGES,
  PROTO_CHECKPOINTS,
  PROTO_METRICS,
  type ProtoBug,
  type ProtoMilestone,
  type ProtoRoadmap,
} from './fixtures/prototype-dataset.js'

/** 独立壳原型对照场景的项目 id（原型 PROJECTS.forge 的投影键） */
export const PROTO_PROJECT_ID = 'prototype-forge'

const BUG_STATUS_ORDER: Readonly<Record<BugStatus, number>> = {
  open: 0,
  unresolved: 1,
  fixed: 2,
  closed: 3,
}

function bugCardOf(bug: ProtoBug): BugCard {
  const at = `${bug.at.length === 16 ? bug.at : bug.at}:00+08:00`.replace(
    ' ',
    'T',
  )
  return {
    bugId: bug.id,
    summary: bug.summary,
    bugDesc: bug.desc,
    triggerDesc: bug.trig,
    expected: bug.exp,
    actual: bug.act,
    ...(bug.sus === undefined ? {} : { suspected: bug.sus }),
    errorType: bug.et,
    bugStatus: bug.st,
    ...(bug.fixApproach === undefined ? {} : { fixApproach: bug.fixApproach }),
    ...(bug.commitHash === undefined ? {} : { commitHash: bug.commitHash }),
    ...(bug.worktree === undefined ? {} : { worktree: bug.worktree }),
    ...(bug.fixer === undefined ? {} : { fixer: bug.fixer }),
    ...(bug.unresolvedReason === undefined
      ? {}
      : { unresolvedReason: bug.unresolvedReason }),
    ...(bug.closeKind === undefined
      ? {}
      : { closeKind: bug.closeKind as BugCard['closeKind'] }),
    ...(bug.closeReason === undefined ? {} : { closeReason: bug.closeReason }),
    ...(bug.rec === null ? {} : { recurrenceOf: bug.rec }),
    reporter: bug.fixer ?? 'lei',
    createdAt: at,
    updatedAt: at,
  }
}

const BUG_CARDS: readonly BugCard[] = BUGS_FORGE.map(bugCardOf)

/** getBug 单条全卡 + 链上下文（弹窗按需详情——链成员沿 rec 前驱指针现查，链根在前） */
function bugGetOf(bugId: string): GetBugResponse {
  const bug = BUGS_FORGE.find((entry) => entry.id === bugId)
  if (bug === undefined) throw new Error(`bug 缺席：${bugId}`)
  const chain = chainsOf(BUGS_FORGE).find((entry) =>
    entry.some((member) => member.id === bugId),
  ) ?? [bug]
  const entries = chain.map(bugCardOf)
  return {
    card: entries.find((entry) => entry.bugId === bugId)!,
    chain: {
      entries,
      currentIndex: entries.findIndex((entry) => entry.bugId === bugId),
      length: entries.length,
      rootBugId: entries[0]!.bugId,
    },
  }
}

/** 复发链沿 rec 前驱指针展开（链根在前的时间正序；孤条自成一链） */
function chainsOf(bugs: readonly ProtoBug[]): readonly ProtoBug[][] {
  const isRoot = (bug: ProtoBug): boolean => bug.rec === null
  const rows: ProtoBug[][] = []
  for (const bug of bugs) {
    if (!isRoot(bug)) continue
    // 链成员按子树收集（一条复发可有多个后继——前驱指针是树形，链长 = 全体成员数）
    const chain: ProtoBug[] = [bug]
    const queue: string[] = [bug.id]
    for (;;) {
      const next = queue.shift()
      if (next === undefined) break
      for (const child of bugs) {
        if (child.rec !== next) continue
        chain.push(child)
        queue.push(child.id)
      }
    }
    chain.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    rows.push(chain)
  }
  // 链行先于孤条、按复发数降序；孤条按活跃优先终态垫底（原型口径）
  return rows.sort((a, b) => {
    const chainDelta =
      Math.min(b.length - 1, 1) - Math.min(a.length - 1, 1) ||
      (b.length - 1 > 0 ? b.length - 1 : 0) -
        (a.length - 1 > 0 ? a.length - 1 : 0)
    if (chainDelta !== 0) return chainDelta
    return BUG_STATUS_ORDER[a[0]!.st] - BUG_STATUS_ORDER[b[0]!.st]
  })
}

function bugMatches(
  bug: ProtoBug,
  query: Pick<BugWorkbenchQuery, 'status' | 'errorType' | 'source' | 'search'>,
): boolean {
  if (query.status !== undefined && query.status.length > 0) {
    if (!query.status.includes(bug.st)) return false
  }
  if (query.errorType !== undefined && query.errorType !== '') {
    if (bug.et !== query.errorType) return false
  }
  if (
    query.source !== undefined &&
    query.source !== '' &&
    query.source !== 'all'
  ) {
    if (bug.slug !== query.source) return false
  }
  if (query.search !== undefined && query.search !== '') {
    const needle = query.search.toLowerCase()
    const haystack = [
      bug.summary,
      bug.desc,
      bug.trig,
      bug.exp,
      bug.act,
      bug.et,
      bug.sus ?? '',
    ]
      .join(' ')
      .toLowerCase()
    if (!haystack.includes(needle)) return false
  }
  return true
}

function bugWorkbenchPage(query: BugWorkbenchQuery): BugWorkbenchPage {
  const chains = chainsOf(BUGS_FORGE)
  const filteredChains = chains.filter((chain) => bugMatches(chain[0]!, query))
  const isUnclosed = (bug: ProtoBug): boolean =>
    bug.st === 'open' || bug.st === 'unresolved'
  /** 链行代表态（原型 bugItemStatus）：任一成员 open → open，否则末位成员状态 */
  const chainStatusOf = (chain: readonly ProtoBug[]): BugStatus =>
    chain.some((bug) => bug.st === 'open')
      ? 'open'
      : chain[chain.length - 1]!.st
  /** 原型 bugFilteredItems 排序：代表态 → 复发数降序 → 登记时间倒序 → id 升序（host 同口径） */
  const sortedChains = [...filteredChains].sort((a, b) => {
    const statusDelta =
      BUG_STATUS_ORDER[chainStatusOf(a)] - BUG_STATUS_ORDER[chainStatusOf(b)]
    if (statusDelta !== 0) return statusDelta
    const recDelta = b.length - 1 - (a.length - 1)
    if (recDelta !== 0) return recDelta
    if (a[0]!.at !== b[0]!.at) return a[0]!.at < b[0]!.at ? 1 : -1
    return a[0]!.id < b[0]!.id ? -1 : 1
  })
  const rows: BugChainRow[] = sortedChains.map((chain) => ({
    root: bugCardOf(chain[0]!),
    chain: chain.map(bugCardOf),
    recurrenceCount: chain.length - 1,
    unclosedCount: chain.filter(isUnclosed).length,
    source: chain[0]!.slug,
  }))
  const sourceOptions = [...new Set(BUGS_FORGE.map((bug) => bug.slug))].map(
    (source) => ({
      source,
      count: chains.filter((chain) => chain[0]!.slug === source).length,
    }),
  )
  const recurrenceChains = chains
    .filter((chain) => chain.length > 1)
    .map((chain) => ({
      rootBugId: chain[0]!.id,
      summary: chain[0]!.summary,
      recurrenceCount: chain.length - 1,
      unclosedCount: chain.filter(isUnclosed).length,
    }))
    .filter((entry) => entry.unclosedCount > 0)
    .sort((a, b) =>
      a.recurrenceCount === b.recurrenceCount
        ? a.rootBugId < b.rootBugId
          ? -1
          : 1
        : b.recurrenceCount - a.recurrenceCount,
    )
  // 原型 renderBugStats ③：只统计未关闭成员的错误类型，计数降序、同数按类型名升序（host 同口径）
  const unclosedCountByType = new Map<string, number>()
  for (const bug of BUGS_FORGE) {
    if (!isUnclosed(bug)) continue
    const type = bug.et.trim()
    if (type === '') continue
    unclosedCountByType.set(type, (unclosedCountByType.get(type) ?? 0) + 1)
  }
  const errorTypes = [...unclosedCountByType.entries()]
    .map(([errorType, count]) => ({ errorType, count }))
    .sort((a, b) =>
      a.count === b.count
        ? a.errorType < b.errorType
          ? -1
          : 1
        : b.count - a.count,
    )
  const offset = query.offset ?? 0
  const limit = query.limit ?? 10
  return {
    total: rows.length,
    unfilteredTotal: chains.length,
    rows: rows.slice(offset, offset + limit),
    sourceOptions,
    stats: {
      recurrenceChains,
      pending: {
        unclosed: BUGS_FORGE.filter(isUnclosed).length,
        open: BUGS_FORGE.filter((bug) => bug.st === 'open').length,
        unresolved: BUGS_FORGE.filter((bug) => bug.st === 'unresolved').length,
        recurrenceUnclosed: chains
          .filter((chain) => chain.length > 1)
          .reduce((n, chain) => n + chain.filter(isUnclosed).length, 0),
      },
      errorTypes,
    },
  }
}

function taskCardOf(task: (typeof TASKS)[number], slug: string): TaskCard {
  const durMs =
    task.dur === undefined
      ? undefined
      : Number.parseInt(task.dur.replace('m', ''), 10) * 60_000
  return {
    taskId: task.id,
    slug,
    localId: task.id,
    title: task.title,
    taskType: task.fix === true ? 'fix' : 'feature',
    taskStatus: task.status as TaskCard['taskStatus'],
    ...(durMs === undefined ? {} : { actualDurationMs: durMs }),
    prerequisites: [],
    sessionCount: 1,
    containerSlug: slug,
    // 装配零 detail 后连线视图会话行取 list 行加性字段——原型每任务恒挂一会话（task.sess）
    sessionIds: [task.sess],
  }
}

function taskCardsOfSlug(slug: string): readonly TaskCard[] {
  if (slug === SPEC_META.slug)
    return TASKS.map((task) => taskCardOf(task, slug))
  const extra = SPEC_EXTRA_DATA[slug]
  if (extra === undefined) return []
  return extra.tasks.map((task) => taskCardOf(task, slug))
}

function taskEdgesOfSlug(slug: string): readonly TaskGraphEdge[] {
  const source =
    slug === SPEC_META.slug ? TASK_EDGES : SPEC_EXTRA_DATA[slug]?.edges
  if (source === undefined) return []
  return source.map((edge) => ({
    taskId: edge.taskId,
    prerequisiteId: edge.prerequisiteId,
    origin: 'manual' as const,
  }))
}

/** 判据文本对齐源：AC 文本与结算文本同一（ac-match 精确相等——原型连线画满 t.acs） */
const AC_TEXT_BY_ID: ReadonlyMap<string, string> = new Map(
  GOALS.flatMap((goal) => goal.acs.map((ac) => [ac.id, ac.text] as const)),
)

function taskDetailOf(slug: string, taskId: string): TaskDetail {
  const pool =
    slug === SPEC_META.slug ? TASKS : (SPEC_EXTRA_DATA[slug]?.tasks ?? [])
  const task = pool.find((entry) => entry.id === taskId)
  if (task === undefined) throw new Error(`任务不存在：${taskId}`)
  const card = taskCardOf(task, slug)
  const records: TaskRecordEntry[] = task.tl.map(([at, text], index) => {
    const isLast = index === task.tl.length - 1
    return {
      verb: index === 0 ? ('add' as const) : ('transition' as const),
      loopSourced: true,
      toStatus: isLast ? (task.status as TaskCard['taskStatus']) : undefined,
      reason: text,
      summary: text,
      actor: 'plugin-tool' as const,
      createdAt: `${at.replace(' ', 'T')}+08:00`,
      ...(isLast && task.criteria.length > 0
        ? {
            acceptanceCriteria: task.criteria.map((criterion) => ({
              // 判据文本对齐源 = AC 文本（L286 口径：原型连线画满 t.acs）——
              // aligned:null 的结算文本不喂连线面，否则 AC 载体计数与连线相对原型缺行。
              criterion: AC_TEXT_BY_ID.get(criterion.ac) ?? criterion.ac,
              met: criterion.settle?.met === true,
            })),
          }
        : {}),
    }
  })
  return {
    ...card,
    container: {
      kind: 'feature',
      slug,
      title: SPEC_META.title,
      phase: 'tasks',
    },
    complexity: 'medium',
    breaking: false,
    createdAt: `${task.tl[0]![0]!.replace(' ', 'T')}+08:00`,
    updatedAt: `${task.tl[task.tl.length - 1]![0]!.replace(' ', 'T')}+08:00`,
    records,
    waitingOnMe: [],
    sessions: [
      {
        taskId: task.id,
        slug,
        localId: task.id,
        title: task.title,
        taskStatus: task.status as TaskCard['taskStatus'],
        sessionId: task.sess,
        source: 'record' as const,
        claimedAt: `${task.tl[0]![0]!.replace(' ', 'T')}+08:00`,
      },
    ],
    actualFiles: [],
    allowedTransitions: [],
    refs: [],
    ...(task.blocked === undefined ? {} : { blockedReason: task.blocked }),
  }
}

function taskIdsOfM1(): ReadonlySet<string> {
  return new Set(TASKS.map((task) => task.id))
}

/** 数据集时间戳（"YYYY-MM-DD HH:mm(:ss)"）→ ISO（+08:00；缺秒补 00） */
function isoAtOf(raw: string): string {
  const body = raw.length === 16 ? `${raw}:00` : raw
  return `${body.replace(' ', 'T')}+08:00`
}

/** review-wave-N 波序数（标识语法解析，非对时间线文本的语义反推） */
function waveSeqOf(mark: string): number | undefined {
  const match = /^review-wave-(\d+)$/.exec(mark)
  return match === null ? undefined : Number.parseInt(match[1]!, 10)
}

const M1_SETTLED_COUNT = TASKS.filter(
  (task) => task.status === 'completed',
).length
const M1_FIX_COUNT = TASKS.filter((task) => task.fix === true).length

function checkpointMarkOf(
  ckpt: (typeof PROTO_CHECKPOINTS)[number],
): ReviewCheckpointMark {
  const waveSeq = waveSeqOf(ckpt.k)
  return {
    mark: ckpt.k,
    ...(waveSeq === undefined ? {} : { waveSeq }),
    createdAt: isoAtOf(ckpt.d),
    // 数据集无 commit hash——置空（壳侧渲染「提交 —」），不伪造哈希
    baseCommitHash: '',
    tasksTotal: TASKS.length,
    commitsTotal: M1_SETTLED_COUNT,
    fixesTotal: M1_FIX_COUNT,
    evidenceDebtsTotal: 0,
  }
}

function timelineBugs(): readonly ProtoBug[] {
  return BUGS_FORGE.filter(
    (bug) =>
      bug.container === 'forge · M1 执行容器' &&
      bug.task !== undefined &&
      taskIdsOfM1().has(bug.task),
  )
}

/** 复盘时间线投影（结构化——行语义取自数据集字段，禁对时间线文本做正则反推）：
 *  - 检查点行：PROTO_CHECKPOINTS 已到达项（mark / at / waveSeq 直取，desc 无 lib DTO 字段）
 *  - 创建行：每任务首条时间线行即创建（数据集不变式）；非 fix 任务按创建时刻归并为批量创建
 *    （原型同刻归并同规则），fix 任务创建行按原型落为独立任务事件行
 *  - 阻塞行：task.blocked 字段在场 → 末条时间线行为阻塞结算，台账文本取 blockedInfo
 *  - 其余行：任务事件行（结算成功形态，summary = 数据集时间线文本） */
function timelineOf(slug: string): ReviewTimelineEntry[] {
  if (slug !== SPEC_META.slug) return []
  const entries: ReviewTimelineEntry[] = []
  for (const ckpt of PROTO_CHECKPOINTS) {
    if (!ckpt.ok || ckpt.d === '') continue
    const mark = checkpointMarkOf(ckpt)
    entries.push({
      kind: 'checkpoint',
      at: mark.createdAt,
      mark: mark.mark,
      ...(mark.waveSeq === undefined ? {} : { waveSeq: mark.waveSeq }),
      baseCommitHash: mark.baseCommitHash,
      tasksTotal: mark.tasksTotal,
      commitsTotal: mark.commitsTotal,
      fixesTotal: mark.fixesTotal,
      evidenceDebtsTotal: mark.evidenceDebtsTotal,
    })
  }
  const batch = new Map<string, string[]>()
  for (const task of TASKS) {
    task.tl.forEach(([at, text], index) => {
      if (index === 0 && task.fix !== true) {
        const ids = batch.get(at) ?? []
        ids.push(task.id)
        batch.set(at, ids)
        return
      }
      const atIso = isoAtOf(at)
      if (task.blocked !== undefined && index === task.tl.length - 1) {
        entries.push({
          kind: 'settlement',
          at: atIso,
          taskId: task.id,
          slug: SPEC_META.slug,
          localId: task.id,
          title: task.title,
          result: 'blocked',
          ...(task.blockedInfo === undefined
            ? {}
            : {
                blockedReason: task.blockedInfo.reason,
                rootCause: task.blockedInfo.kind,
              }),
        })
        return
      }
      entries.push({
        kind: 'settlement',
        at: atIso,
        taskId: task.id,
        slug: SPEC_META.slug,
        localId: task.id,
        title: task.title,
        result: 'success',
        summary: text,
      })
    })
  }
  for (const [at, ids] of batch) {
    entries.push({
      kind: 'task-created',
      at: isoAtOf(at),
      tasks: ids.map((id) => ({
        taskId: id,
        slug: SPEC_META.slug,
        localId: id,
        title: TASKS.find((task) => task.id === id)?.title ?? id,
      })),
    })
  }
  for (const bug of timelineBugs()) {
    entries.push({
      kind: 'bug',
      at: isoAtOf(bug.at),
      bugId: bug.id,
      summary: bug.summary,
      status: bug.st,
      errorType: bug.et,
    })
  }
  return entries.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
}

function checkpointReadOf(slug: string): CheckpointReadDto {
  const inScope = slug === SPEC_META.slug
  return {
    marks: inScope
      ? PROTO_CHECKPOINTS.filter((ckpt) => ckpt.ok && ckpt.d !== '').map(
          checkpointMarkOf,
        )
      : [],
    metrics: { ...PROTO_METRICS },
    counts: {
      tasks: inScope ? TASKS.length : 0,
      settled: inScope ? M1_SETTLED_COUNT : 0,
      blocked: inScope
        ? TASKS.filter((task) => task.blocked !== undefined).length
        : 0,
      bugs: inScope ? timelineBugs().length : 0,
    },
  }
}

/** Spec 卡片：spec 行 + 里程碑归属（承载里程碑 → 路线图映射） */
function specMilestoneOf(
  spec: Pick<(typeof PROJECTS)['forge']['specs'][number], 'slug'>,
):
  | {
      readonly title: string
      readonly seq: number
      readonly roadmapTitle: string
    }
  | undefined {
  for (const roadmap of PROJECTS.forge!.roadmaps) {
    const index = roadmap.milestones.findIndex((ms) =>
      ms.specs.some((msSpec) => msSpec.slug === spec.slug),
    )
    if (index !== -1) {
      const milestone = roadmap.milestones[index]!
      return {
        title: `${milestone.no} ${milestone.title}`,
        seq: index + 1,
        roadmapTitle: roadmap.title,
      }
    }
  }
  return undefined
}

function milestoneAcEntries(
  roadmap: ProtoRoadmap,
  milestone: ProtoMilestone,
): readonly { id: string; criterion: string }[] {
  return milestone.refs.map((addr, k) => ({
    id: `${milestone.no}-${k + 1}`,
    criterion: roadmap.acs[addr]!.text,
  }))
}

/** docTree 读面投影：rel 路径按层聚合目录树（每层文件在前、子目录在后——原型 renderDocTree 同构）；
 * file 节点 absPath = 夹具项目根 × 登记路径 full（宿主解析口径同构） */
const PROTO_WS_ROOT = 'Z:/fixture-proj'

function protoDocTree(): WorkbenchDocTreeDto {
  type MutableNode = {
    name: string
    kind: 'file' | 'dir'
    absPath?: string
    dangling?: boolean
    children: MutableNode[]
  }
  const root: MutableNode[] = []
  const dirByPath = new Map<string, MutableNode>()
  const dirOf = (path: string): MutableNode => {
    const existing = dirByPath.get(path)
    if (existing !== undefined) return existing
    const parts = path.split('/')
    const parentPath = parts.slice(0, -1).join('/')
    const parent = parentPath === '' ? undefined : dirOf(parentPath)
    const node: MutableNode = {
      name: parts[parts.length - 1]!,
      kind: 'dir',
      children: [],
    }
    dirByPath.set(path, node)
    if (parent === undefined) root.push(node)
    else parent.children.push(node)
    return node
  }
  for (const doc of SPEC_DOCS) {
    const parts = doc.rel.split('/')
    const file: MutableNode = {
      name: parts[parts.length - 1]!,
      kind: 'file',
      absPath: `${PROTO_WS_ROOT}/${doc.full}`,
      dangling: doc.missing,
      children: [],
    }
    if (parts.length === 1) root.push(file)
    else dirOf(parts.slice(0, -1).join('/')).children.push(file)
  }
  const registered = SPEC_DOCS.filter((doc) => !doc.missing).length
  const dangling = SPEC_DOCS.filter((doc) => doc.missing).length
  return {
    root,
    registered,
    dangling,
    countLabel: `${registered} 篇在册 · ${dangling} 篇悬空`,
  }
}

const sessionSummary: SessionSummaryPort = {
  summaryOf: (sessionId) => {
    const session = SESSIONS[sessionId]
    if (session === undefined) return undefined
    return { title: session.name, ended: session.state !== 'active' }
  },
}

/** 原型数据集读面（projectFollow 固定 prototype-forge；follow 流单帧收束） */
export function prototypeHandles(): WorkbenchHandles {
  const project = PROJECTS.forge!
  return {
    projectFollow: {
      current: () => ({ projectId: PROTO_PROJECT_ID }),
      subscribe: () => () => {},
    },
    projects: {
      list: async () => [{ id: PROTO_PROJECT_ID, name: project.name }],
    },
    dirs: {
      facts: async () =>
        project.info.map((row) => ({
          dirKey: row.label,
          label: row.label,
          path: row.value,
          reachable: !row.bad,
        })),
    },
    specs: {
      list: async () =>
        project.specs.map((spec) => {
          const milestone = specMilestoneOf(spec)
          return {
            slug: spec.slug,
            title: spec.name,
            specStatus: spec.st as SpecStatus,
            goalCount: 0,
            acCount: spec.slug === SPEC_META.slug ? 45 : spec.total,
            updatedAt: `${SPEC_META.updatedAt}T00:00:00+08:00`,
            ...(milestone === undefined ? {} : { milestone }),
          }
        }),
      roadmaps: async () =>
        // 清单行加性扩面（宿主水化层同源）：装配零逐行 roadmapDetail 后
        // 概览 Roadmap 块的简介/AC 数/里程碑取行字段——夹具同形
        project.roadmaps.map((roadmap) => ({
          slug: roadmap.slug,
          title: roadmap.title,
          brief: roadmap.brief,
          acJson: roadmap.acs.map((ac) => ({
            id: ac.id,
            criterion: ac.text,
          })),
          roadmapStatus: roadmap.st as SpecObjectiveStatus,
          milestones: roadmap.milestones.map((milestone, index) => ({
            id: `${roadmap.slug}:${milestone.no}`,
            seq: index + 1,
            title: milestone.title,
            milestoneStatus: milestone.st as SpecObjectiveStatus,
          })),
        })),
      roadmapDetail: async (q) => {
        const roadmap = project.roadmaps.find((entry) => entry.slug === q.slug)
        if (roadmap === undefined) throw new Error(`roadmap 不存在：${q.slug}`)
        return {
          roadmap: {
            slug: roadmap.slug,
            title: roadmap.title,
            brief: roadmap.brief,
            acJson: roadmap.acs.map((ac) => ({
              id: ac.id,
              criterion: ac.text,
            })),
            roadmapStatus: roadmap.st as SpecObjectiveStatus,
          },
          milestones: roadmap.milestones.map((milestone, index) => ({
            id: `${roadmap.slug}:${milestone.no}`,
            seq: index + 1,
            title: milestone.title,
            acJson: milestoneAcEntries(roadmap, milestone),
            milestoneStatus: milestone.st as SpecObjectiveStatus,
          })),
        }
      },
      milestoneDetail: async (q) => {
        for (const roadmap of project.roadmaps) {
          const index = roadmap.milestones.findIndex(
            (ms) => `${roadmap.slug}:${ms.no}` === q.milestoneId,
          )
          if (index === -1) continue
          const milestone = roadmap.milestones[index]!
          return {
            milestoneId: q.milestoneId,
            roadmapSlug: roadmap.slug,
            milestone: {
              seq: index + 1,
              title: `${milestone.no} ${milestone.title}`,
              milestoneStatus: milestone.st as SpecObjectiveStatus,
            },
            specs: milestone.specs.map((spec) => ({
              slug: spec.slug,
              title: spec.name,
              specStatus: spec.st as SpecStatus,
              goals: [],
            })),
            acAlignment: milestoneAcEntries(roadmap, milestone).map(
              (entry) => ({
                criterion: entry.criterion,
                status: 'covered' as const,
                specSlug: milestone.specs[0]?.slug,
              }),
            ),
          }
        }
        throw new Error(`milestone 不存在：${q.milestoneId}`)
      },
      pendingDecisions: async () => [
        {
          kind: 'spec' as const,
          specSlug: 'forge-workbench-milestone-ops',
          specTitle: 'milestone-ops',
        },
        {
          kind: 'milestone' as const,
          roadmapSlug: 'project-management-officialization',
          milestoneId: 'project-management-officialization:M2',
          milestoneSeq: 2,
          milestoneTitle: 'M2（worktree 分支管理）',
        },
      ],
      docTree: async () => protoDocTree(),
      detail: async (q) => {
        if (q.slug !== SPEC_META.slug) {
          const extra = SPEC_EXTRA_DATA[q.slug]
          if (extra === undefined) throw new Error(`spec 详情不存在：${q.slug}`)
          return {
            slug: q.slug,
            title: q.slug,
            specStatus: 'in_progress',
            tiers: [],
            goalCount: extra.goals.length,
            acCount: extra.goals.reduce((n, goal) => n + goal.acs.length, 0),
            updatedAt: '2026-12-12T00:00:00+08:00',
            goals: extra.goals.map((goal) => ({
              title: `${goal.id} ${goal.name}`,
              acs: goal.acs.map((ac) => ({ criterion: ac.text })),
            })),
          }
        }
        const detailGoals = GOALS.map((goal) => ({
          goal,
          // 原型 SHOW_GOALS 语义：连线视图只展开开放 Goal，其余 Goal 折叠成卡头（G6 有 AC 但未开放同折叠）
          defaultCollapsed: !(SHOW_GOALS as readonly string[]).includes(
            goal.id,
          ),
        }))
        const acsTotal = GOALS.reduce(
          (n, goal) =>
            n + (goal.acs.length > 0 ? goal.acs.length : (goal.count ?? 0)),
          0,
        )
        return {
          slug: SPEC_META.slug,
          title: SPEC_META.title,
          specStatus: SPEC_META.st,
          tiers: ['ui', 'function'],
          goalCount: GOALS.length,
          acCount: acsTotal,
          createdAt: `${SPEC_META.createdAt}T00:00:00+08:00`,
          updatedAt: `${SPEC_META.updatedAt}T00:00:00+08:00`,
          milestone: {
            title: SPEC_META.milestone,
            seq: 1,
            // 原型 Roadmap 格显示 roadmap 标题（rmOf.title 现查，L2630），非 slug
            roadmapTitle:
              PROJECTS.forge?.roadmaps.find(
                (roadmap) => roadmap.slug === SPEC_META.roadmap,
              )?.title ?? SPEC_META.roadmap,
          },
          goals: detailGoals.map(({ goal, defaultCollapsed }) => ({
            title: `${goal.id} ${goal.name}`,
            acs: goal.acs.map((ac) => ({ criterion: ac.text })),
            defaultCollapsed,
          })),
        }
      },
      follow: async function* (): AsyncGenerator<{ seq?: number }> {
        yield { seq: 0 }
      },
    },
    tasks: {
      list: async (q) => taskCardsOfSlug(q.slug ?? SPEC_META.slug),
      graph: async (q) => taskEdgesOfSlug(q.slug ?? SPEC_META.slug),
      reviewTimeline: async (q) => ({ entries: timelineOf(q.slug) }),
      checkpointRead: async (q) => checkpointReadOf(q.slug),
      detail: async (q) => taskDetailOf(q.slug, q.taskId),
      follow: async function* (): AsyncGenerator<{ seq?: number }> {
        yield { seq: 0 }
      },
    },
    bugs: {
      workbenchPage: async (query) => bugWorkbenchPage(query),
      list: async (q: ListBugsQuery) =>
        BUG_CARDS.filter(
          (bug) =>
            q.status === undefined ||
            q.status.length === 0 ||
            q.status.includes(bug.bugStatus),
        ),
      get: async (q: GetBugQuery) => bugGetOf(q.bugId),
    },
    sessionSummary,
    diag: () => undefined,
    openDocument: {
      openDocument: () => undefined,
    },
  }
}

// 状态词表导出（STATUS_ENUM 仅供夹具/断言对照使用——词汇面消费走实现侧单源）
export const PROTO_STATUS_ENUM = STATUS_ENUM
