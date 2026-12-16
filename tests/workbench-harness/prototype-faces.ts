// 原型数据集读面适配器（仅测试目录——替身不进 plugins/forge 产物）：
// 把 fixtures/prototype-dataset.ts 的原型样例数据投影成 WorkbenchHandles 各读面 DTO，
// 供独立壳以「原型同一数据集」渲染，与 design/prototype/index.html 逐像素比对（契约 §2 单源双向）。
// 投影规则 = 原型渲染逻辑的数据等价物：排序（活跃优先终态垫底）、复发链沿 rec 指针成链、
// 统计三面板聚合、时间线归并（检查点 + 任务事件 + 缺陷、同刻批量创建合并）。
import type {
  BugCard,
  BugWorkbenchPage,
  BugWorkbenchQuery,
  BugChainRow,
  BugStatus,
  ListBugsQuery,
} from '@dsh-forge/lib-api/dto/bugs'
import type {
  CheckpointReadDto,
  ReviewTimelineEntry,
  TaskCard,
  TaskDetail,
  TaskGraphEdge,
  TaskRecordEntry,
} from '@dsh-forge/lib-api/dto/forge'
import type { WorkbenchHandles } from '../../plugins/forge/ui/workbench/ports/workbench-faces.js'
import type { SessionSummaryPort } from '../../plugins/forge/ui/workbench/ports/session-summary.js'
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
  const rows: BugChainRow[] = filteredChains.map((chain) => ({
    root: bugCardOf(chain[0]!),
    chain: chain.map(bugCardOf),
    recurrenceCount: chain.length - 1,
    unclosedCount: chain.filter(
      (bug) => bug.st === 'open' || bug.st === 'unresolved',
    ).length,
    source: chain[0]!.slug,
  }))
  const sourceOptions = [...new Set(BUGS_FORGE.map((bug) => bug.slug))].map(
    (source) => ({
      source,
      count: chains.filter((chain) => chain[0]!.slug === source).length,
    }),
  )
  const isUnclosed = (bug: ProtoBug): boolean =>
    bug.st === 'open' || bug.st === 'unresolved'
  const recurrenceChains = chains
    .filter((chain) => chain.length > 1)
    .map((chain) => ({
      rootBugId: chain[0]!.id,
      summary: chain[0]!.summary,
      recurrenceCount: chain.length - 1,
      unclosedCount: chain.filter(isUnclosed).length,
    }))
    .sort((a, b) => b.recurrenceCount - a.recurrenceCount)
  const errorTypes = [...new Set(BUGS_FORGE.map((bug) => bug.et))].map(
    (errorType) => ({
      errorType,
      count: BUGS_FORGE.filter((bug) => bug.et === errorType).length,
    }),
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

function taskCardOf(task: (typeof TASKS)[number]): TaskCard {
  const durMs =
    task.dur === undefined
      ? undefined
      : Number.parseInt(task.dur.replace('m', ''), 10) * 60_000
  return {
    taskId: task.id,
    slug: SPEC_META.slug,
    localId: task.id,
    title: task.title,
    taskType: task.fix === true ? 'fix' : 'feature',
    taskStatus: task.status as TaskCard['taskStatus'],
    ...(durMs === undefined ? {} : { actualDurationMs: durMs }),
    prerequisites: [],
    sessionCount: 1,
  }
}

function taskCardsOfSlug(slug: string): readonly TaskCard[] {
  if (slug === SPEC_META.slug) return TASKS.map(taskCardOf)
  const extra = SPEC_EXTRA_DATA[slug]
  if (extra === undefined) return []
  return extra.tasks.map((task) => ({
    ...taskCardOf(task),
    slug,
  }))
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
  const records: TaskRecordEntry[] = task.tl.map(([at, text], index) => {
    const isLast = index === task.tl.length - 1
    return {
      verb: index === 0 ? ('add' as const) : ('transition' as const),
      toStatus: isLast ? (task.status as TaskCard['taskStatus']) : undefined,
      reason: text,
      summary: text,
      actor: 'plugin-tool' as const,
      createdAt: `${at.replace(' ', 'T')}+08:00`,
      ...(isLast && task.criteria.length > 0
        ? {
            acceptanceCriteria: task.criteria.map((criterion) => ({
              criterion:
                criterion.settle?.aligned === null
                  ? (criterion.settle.text ?? '')
                  : (AC_TEXT_BY_ID.get(criterion.ac) ?? criterion.ac),
              met: criterion.settle?.met === true,
            })),
          }
        : {}),
    }
  })
  return {
    ...taskCardOf(task),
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

function timelineOf(slug: string): ReviewTimelineEntry[] {
  if (slug !== SPEC_META.slug) return []
  const entries: ReviewTimelineEntry[] = []
  // 检查点（已到达的 marks 进时间线）
  for (const ckpt of PROTO_CHECKPOINTS) {
    if (!ckpt.ok || ckpt.d === '') continue
    entries.push({
      kind: 'checkpoint',
      at: `${ckpt.d.replace(' ', 'T')}+08:00`,
      mark: ckpt.k,
      baseCommitHash: '0000000',
      tasksTotal: TASKS.length,
      commitsTotal: TASKS.filter((task) => task.status === 'completed').length,
      fixesTotal: TASKS.filter((task) => task.fix === true).length,
      evidenceDebtsTotal: 0,
    })
  }
  // 同刻批量创建归并（原型「创建 N 个任务」同一规则）
  const batch = new Map<string, string[]>()
  const taskIds = taskIdsOfM1()
  for (const task of TASKS) {
    for (const [at, text] of task.tl) {
      const atIso = `${at.replace(' ', 'T')}+08:00`
      if (/创建(修复)?任务/.test(text) && task.fix !== true) {
        const ids = batch.get(at) ?? []
        ids.push(task.id)
        batch.set(at, ids)
        continue
      }
      if (/阻塞/.test(text)) {
        entries.push({
          kind: 'settlement',
          at: atIso,
          taskId: task.id,
          slug: SPEC_META.slug,
          localId: task.id,
          title: task.title,
          result: 'blocked',
          blockedReason: task.blockedInfo?.reason,
          rootCause: task.blockedInfo?.kind,
        })
        continue
      }
      entries.push({
        kind: 'settlement',
        at: atIso,
        taskId: task.id,
        slug: SPEC_META.slug,
        localId: task.id,
        title: task.title,
        result: /结算/.test(text) ? 'success' : 'blocked',
        summary: text,
      })
    }
  }
  for (const [at, ids] of batch) {
    entries.push({
      kind: 'task-created',
      at: `${at.replace(' ', 'T')}+08:00`,
      tasks: ids.map((id) => ({
        taskId: id,
        slug: SPEC_META.slug,
        localId: id,
        title: TASKS.find((task) => task.id === id)?.title ?? id,
      })),
    })
  }
  // 本次任务循环出现的缺陷（容器 + 来源任务 ∈ M1 任务集）
  for (const bug of BUGS_FORGE) {
    if (bug.container !== 'forge · M1 执行容器') continue
    if (bug.task === undefined || !taskIds.has(bug.task)) continue
    entries.push({
      kind: 'bug',
      at: `${(bug.at.length === 16 ? `${bug.at}:00` : bug.at).replace(' ', 'T')}+08:00`,
      bugId: bug.id,
      summary: bug.summary,
      status: bug.st,
      errorType: bug.et,
    })
  }
  return entries.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
}

function checkpointReadOf(slug: string): CheckpointReadDto {
  const marks = PROTO_CHECKPOINTS.filter((ckpt) => ckpt.ok && ckpt.d !== '')
  const waveSeqOf = (mark: string): number | undefined => {
    const match = /^review-wave-(\d+)$/.exec(mark)
    return match === null ? undefined : Number.parseInt(match[1]!, 10)
  }
  return {
    marks: marks.map((ckpt) => ({
      mark: ckpt.k,
      ...(waveSeqOf(ckpt.k) === undefined
        ? {}
        : { waveSeq: waveSeqOf(ckpt.k) }),
      createdAt: `${ckpt.d.replace(' ', 'T')}+08:00`,
      baseCommitHash: '0000000',
      tasksTotal: TASKS.length,
      commitsTotal: TASKS.filter((task) => task.status === 'completed').length,
      fixesTotal: TASKS.filter((task) => task.fix === true).length,
      evidenceDebtsTotal: 0,
    })),
    metrics: { ...PROTO_METRICS },
    counts: {
      tasks: TASKS.length,
      settled: TASKS.filter((task) => task.status === 'completed').length,
      blocked: timelineOf(slug).filter(
        (entry) => entry.kind === 'settlement' && entry.result === 'blocked',
      ).length,
      bugs: BUGS_FORGE.filter(
        (bug) =>
          bug.container === 'forge · M1 执行容器' &&
          bug.task !== undefined &&
          taskIdsOfM1().has(bug.task),
      ).length,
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
            specStatus: spec.st,
            goalCount: 0,
            acCount: spec.slug === SPEC_META.slug ? 45 : spec.total,
            updatedAt: `${SPEC_META.updatedAt}T00:00:00+08:00`,
            ...(milestone === undefined ? {} : { milestone }),
          }
        }),
      roadmaps: async () =>
        project.roadmaps.map((roadmap) => ({
          slug: roadmap.slug,
          title: roadmap.title,
          brief: roadmap.brief,
          roadmapStatus: roadmap.st,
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
            roadmapStatus: roadmap.st,
          },
          milestones: roadmap.milestones.map((milestone, index) => ({
            id: `${roadmap.slug}:${milestone.no}`,
            seq: index + 1,
            title: milestone.title,
            acJson: milestoneAcEntries(roadmap, milestone),
            milestoneStatus: milestone.st,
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
              milestoneStatus: milestone.st,
            },
            specs: milestone.specs.map((spec) => ({
              slug: spec.slug,
              title: spec.name,
              specStatus: spec.st,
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
          specTitle: '里程碑与 Roadmap 流转',
        },
        {
          kind: 'milestone' as const,
          roadmapSlug: 'project-management-officialization',
          milestoneId: 'project-management-officialization:M2',
          milestoneSeq: 2,
          milestoneTitle: 'M2 worktree 分支管理',
        },
      ],
      docTree: async () => ({
        root: SPEC_DOCS.map((doc) => ({
          name: doc.name,
          kind: 'file' as const,
          dangling: doc.missing,
        })),
        registered: SPEC_DOCS.filter((doc) => !doc.missing).length,
        dangling: SPEC_DOCS.filter((doc) => doc.missing).length,
        countLabel: `${SPEC_DOCS.filter((doc) => !doc.missing).length} 篇在册 · ${SPEC_DOCS.filter((doc) => doc.missing).length} 篇悬空`,
      }),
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
        const detailGoals = GOALS.filter((goal) =>
          (SHOW_GOALS as readonly string[]).includes(goal.id),
        )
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
            roadmapTitle: SPEC_META.roadmap,
          },
          goals: detailGoals.map((goal) => ({
            title: `${goal.id} ${goal.name}`,
            acs: goal.acs.map((ac) => ({ criterion: ac.text })),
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
    },
    sessionSummary,
  }
}

// 状态词表导出（STATUS_ENUM 仅供夹具/断言对照使用——词汇面消费走实现侧单源）
export const PROTO_STATUS_ENUM = STATUS_ENUM
