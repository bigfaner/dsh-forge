// schedule · 问询候选的过滤与分组排列（forge-schedule-command 架构设计 §3；任务 5）：
// 候选 = 已批准状态（forge/spec-list-query serial 事件现查——plugin-interaction-contract M1）
// ∧ 检查点表无 retro-done 行（真实域服务现查）；排列为纯函数：roadmap 标题字典序 →
// milestone seq 升序 → 无 roadmap 归属排后，组内保持列表既有序。多选问询经
// EscalationAskFace 同构收束（multiSelect 标记透传官方问询项多选能力——escalation-ask.ts
// 单选语义零触碰，多选收束单点落本模块）。
// 查询事件无应答（undefined）= 取数路降级（unavailable/failed，不静默）；`[]` = 正常空候选。
// 依赖方向：本模块只收注入面（querySpecList / querySpecAnchor / checkpoints /
// resolveProjectKey / ask），不触 ctx、不 import spec 插件。
import type {
  SpecAnchorQueryInput,
  SpecAnchorSnapshot,
  SpecListQueryInput,
  SpecListRow,
} from '@dsh-forge/lib-api/plugin-events'
import type { TaskCard, TaskStatus } from '../domain/tasks/types.js'
import type { ForgeDiagEmitFace } from '../faces.js'
import { emitForgeDiag } from '../faces.js'

/** 问询选项（分组排列后的 spec 候选——slug 即选项 label） */
export interface ForgeSpecOption {
  readonly slug: string
  /** roadmap 标题（spec 锚点快照；null = 无 roadmap 归属——排列排后） */
  readonly roadmapTitle: string | null
  /** milestone 序号（spec 锚点快照；null = 无归属——排列排后） */
  readonly milestoneSeq: number | null
}

/** 检查点读面窄面（真实域服务签名镜像——listCheckpoints 标记过滤） */
export interface ScheduleCheckpointsFace {
  listCheckpoints(q: {
    readonly projectKey: string
    readonly slug: string
    readonly marks?: readonly string[]
  }): Promise<readonly unknown[]>
}

/** 任务读面窄面（task-loop 自己的任务域 listTasks 签名镜像——按容器 slug 列任务及状态，
 * 不跨插件；latestClaimLoopSourced = 循环来源判据子集查询——域查询键直通）。可选字段
 * 均缺席兼容（结构超集实现——TasksService 直满足）。 */
export interface ScheduleTasksFace {
  listTasks(q: {
    readonly projectKey: string
    readonly slug: string
    readonly statusFilter?: readonly TaskStatus[]
    readonly latestClaimLoopSourced?: boolean
  }): Promise<readonly TaskCard[]>
}

/** 任务卡消费鸭子面（questions 只读三字段——测试桩最小实现形） */
export type TaskCardLike = Pick<
  TaskCard,
  | 'taskId'
  | 'slug'
  | 'localId'
  | 'title'
  | 'taskType'
  | 'taskStatus'
  | 'prerequisites'
  | 'sessionCount'
  | 'containerSlug'
>

/** 多选问询收束面（EscalationAskFace 同构——问询项支持 multiSelect 标记） */
export interface MultiSelectAskFace {
  ask(request: {
    readonly questions: readonly {
      readonly id: string
      readonly header: string
      readonly question: string
      readonly detail?: string
      readonly multiSelect?: boolean
      readonly options?: readonly {
        readonly label: string
        readonly description?: string
      }[]
    }[]
    readonly agent?: unknown
    readonly signal?: AbortSignal
  }): Promise<unknown>
}

/** questions 依赖（装配方注入；查询事件无应答 = 取数路降级） */
export interface ScheduleQuestionsDeps {
  /**
   * 已批准 spec 清单查询闭包（forge/spec-list-query serial 发射——plugin-interaction-
   * contract M1；undefined = 取数不可用，消费侧按既有 unavailable 口径降级）
   */
  readonly querySpecList: (
    input: SpecListQueryInput,
  ) => Promise<readonly SpecListRow[] | undefined>
  /**
   * spec 锚点快照查询闭包（forge/spec-anchor-query serial 发射——同上；undefined =
   * 取数不可用，同口径降级）
   */
  readonly querySpecAnchor: (
    input: SpecAnchorQueryInput,
  ) => Promise<SpecAnchorSnapshot | undefined>
  /** 检查点域服务（retro-done 行现查；缺席 = 取数路降级） */
  readonly checkpoints: ScheduleCheckpointsFace | undefined
  /**
   * 任务读面（task-loop 自己的任务域服务——实现中候选按容器可续跑任务判定；
   * 缺席 = 实现中候选不可判定 → unavailable，不静默当无候选——AC 一.14）
   */
  readonly tasks?: ScheduleTasksFace | undefined
  /** 归属键派生单点（lib-path resolveProjectKey——检查点查询键） */
  readonly resolveProjectKey: (cwd: string) => string
  /** 诊断发射缝（降级 warn 留痕——缺席 = emitForgeDiag 兜底） */
  readonly diag?: ForgeDiagEmitFace
}

/** 多选问询 id（answers 回读键） */
export const SPEC_SELECTION_QUESTION_ID = 'forge-schedule-spec-selection'

/** remove 问询 id（独立问询 id——answers 回读键） */
export const REMOVE_SELECTION_QUESTION_ID = 'forge-schedule-remove-selection'

/** add 问询 id（独立问询 id——answers 回读键） */
export const APPEND_SELECTION_QUESTION_ID = 'forge-schedule-append-selection'

/** 终态谓词（claim.ts READY_PREDICATE 同口径——前置 completed/skipped 视为已满足） */
const TERMINAL_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set([
  'completed',
  'skipped',
])

/** 容器可续跑判定视图（四桶——供实现中候选过滤与后继编排卡消费） */
export interface ContainerResumableView {
  /** 就绪的待处理：pending ∧ 前置均已终态（claim READY_PREDICATE 同口径） */
  readonly readyPending: readonly TaskCard[]
  /** 已中断（循环每轮定向领取对象） */
  readonly interrupted: readonly TaskCard[]
  /** 循环来源的挂起：suspended ∧ 最新 claim 行 loop_sourced=1 */
  readonly loopSourcedSuspended: readonly TaskCard[]
  /** 其它：被阻塞、手工挂起、未就绪待处理、进行中、终态等——均不可续跑 */
  readonly other: readonly TaskCard[]
}

/**
 * 容器可续跑判定纯函数（单测锚）：任务卡按四桶分类。循环来源挂起的判据在取数侧
 * （listTasks latestClaimLoopSourced 子集查询的 taskId 集合），本函数只按集合归属分桶。
 * 零副作用：不改动入参。
 */
export function resumableViewOf(
  cards: readonly TaskCard[],
  loopSourcedSuspendedTaskIds: ReadonlySet<string>,
): ContainerResumableView {
  const view: {
    readyPending: TaskCard[]
    interrupted: TaskCard[]
    loopSourcedSuspended: TaskCard[]
    other: TaskCard[]
  } = { readyPending: [], interrupted: [], loopSourcedSuspended: [], other: [] }
  for (const card of cards) {
    if (card.taskStatus === 'pending') {
      const ready = card.prerequisites.every((p) =>
        TERMINAL_TASK_STATUSES.has(p.taskStatus),
      )
      ;(ready ? view.readyPending : view.other).push(card)
    } else if (card.taskStatus === 'interrupted') {
      view.interrupted.push(card)
    } else if (
      card.taskStatus === 'suspended' &&
      loopSourcedSuspendedTaskIds.has(card.taskId)
    ) {
      view.loopSourcedSuspended.push(card)
    } else {
      view.other.push(card)
    }
  }
  return view
}

/** 可续跑判定（三类任一在场即真——实现中候选准入谓词，AC 一.2/3/4） */
export function hasResumableTask(view: ContainerResumableView): boolean {
  return (
    view.readyPending.length > 0 ||
    view.interrupted.length > 0 ||
    view.loopSourcedSuspended.length > 0
  )
}

/**
 * 排列纯函数（单测锚）：roadmap 标题字典序 → milestone seq 升序 → 无 roadmap 归属排后；
 * 组内按列表既有序稳定（index 决胜显式稳定，不依赖排序实现稳定性）。
 * 零副作用：不改动入参数组。
 */
export function orderSpecOptions(
  options: readonly ForgeSpecOption[],
): ForgeSpecOption[] {
  const decorated = options.map((option, index) => ({ option, index }))
  decorated.sort((a, b) => {
    // 无 roadmap 归属排后（roadmapTitle 缺失或 milestone 缺失均计无归属）
    const unlinkedOf = (o: ForgeSpecOption): boolean =>
      o.roadmapTitle === null || o.milestoneSeq === null
    if (unlinkedOf(a.option) !== unlinkedOf(b.option))
      return unlinkedOf(a.option) ? 1 : -1
    if (unlinkedOf(a.option)) return a.index - b.index // 无归属组内保持既有序
    const titleA = a.option.roadmapTitle as string
    const titleB = b.option.roadmapTitle as string
    const byRoadmap = titleA < titleB ? -1 : titleA > titleB ? 1 : 0
    if (byRoadmap !== 0) return byRoadmap
    const bySeq =
      (a.option.milestoneSeq as number) - (b.option.milestoneSeq as number)
    if (bySeq !== 0) return bySeq
    return a.index - b.index
  })
  return decorated.map((entry) => entry.option)
}

/**
 * 候选过滤：已批准 + 实现中 spec 清单（forge/spec-list-query 现查——statusFilter 状态集合）
 * 逐个查 retro-done 行（检查点现查），有行的剔除；实现中 spec 另按容器可续跑任务判定
 * （任务读面现查——就绪待处理/已中断/循环来源挂起三类任一在场才进候选；读面缺席 = 不可
 * 判定 → unavailable，不静默当无候选——AC 一.14）。锚快照（forge/spec-anchor-query 现查）
 * 携 roadmap/milestone 供分组排列。查询无应答 / checkpoints 缺席 = unavailable（降级不
 * 静默，diag warn 留痕）。
 */
export async function candidateSpecOptions(
  deps: ScheduleQuestionsDeps,
  cwd: string,
): Promise<
  | {
      readonly kind: 'candidates'
      readonly options: readonly ForgeSpecOption[]
    }
  | { readonly kind: 'unavailable'; readonly reason: string }
> {
  const specRows = await deps.querySpecList({
    cwd,
    statusFilter: ['approved', 'in_progress'],
  })
  if (specRows === undefined) {
    emitForgeDiag(deps.diag, {
      level: 'warn',
      event: 'forge-schedule',
      message:
        '问询候选取数降级：forge/spec-list-query 无应答（cwd=' + cwd + '）',
    })
    return {
      kind: 'unavailable',
      reason: 'spec 清单查询无应答——spec 清单不可查',
    }
  }
  const checkpoints = deps.checkpoints
  if (
    checkpoints === undefined ||
    typeof checkpoints.listCheckpoints !== 'function'
  ) {
    emitForgeDiag(deps.diag, {
      level: 'warn',
      event: 'forge-schedule',
      message: '问询候选取数降级：检查点服务缺席（cwd=' + cwd + '）',
    })
    return { kind: 'unavailable', reason: '检查点服务缺席——retro-done 不可查' }
  }
  const projectKey = deps.resolveProjectKey(cwd)
  const options: ForgeSpecOption[] = []
  for (const spec of specRows) {
    const slug = spec?.slug
    if (typeof slug !== 'string' || slug === '') continue
    if (spec.status === 'in_progress') {
      // 实现中候选：任务读面缺席 = 不可判定 → unavailable（不静默当无候选——AC 一.14）
      const tasks = deps.tasks
      if (tasks === undefined || typeof tasks.listTasks !== 'function') {
        emitForgeDiag(deps.diag, {
          level: 'warn',
          event: 'forge-schedule',
          message: `问询候选取数降级：任务读面缺席，实现中候选不可判定（slug=${slug}）`,
        })
        return {
          kind: 'unavailable',
          reason: `任务读面缺席——实现中候选不可判定（slug=${slug}）`,
        }
      }
      let view: ContainerResumableView
      try {
        const cards = await tasks.listTasks({ projectKey, slug })
        const loopSuspended = await tasks.listTasks({
          projectKey,
          slug,
          statusFilter: ['suspended'],
          latestClaimLoopSourced: true,
        })
        view = resumableViewOf(
          cards,
          new Set(loopSuspended.map((c) => c.taskId)),
        )
      } catch (cause) {
        emitForgeDiag(deps.diag, {
          level: 'warn',
          event: 'forge-schedule',
          message: `问询候选取数降级：任务读面查询失败（slug=${slug}）${cause instanceof Error ? cause.message : String(cause)}`,
        })
        return {
          kind: 'unavailable',
          reason: `任务读面查询失败（slug=${slug}）`,
        }
      }
      if (!hasResumableTask(view)) continue // 不可续跑的实现中 spec 不进候选
    }
    let rows: readonly unknown[] = []
    try {
      rows = await checkpoints.listCheckpoints({
        projectKey,
        slug,
        marks: ['retro-done'],
      })
    } catch (cause) {
      emitForgeDiag(deps.diag, {
        level: 'warn',
        event: 'forge-schedule',
        message: `问询候选取数降级：retro-done 现查失败（slug=${slug}）${cause instanceof Error ? cause.message : String(cause)}`,
      })
      return {
        kind: 'unavailable',
        reason: `retro-done 现查失败（slug=${slug}）`,
      }
    }
    if (rows.length > 0) continue // 已记 retro-done 的 spec 不进选项
    const anchor = await deps.querySpecAnchor({ cwd, slug })
    if (anchor === undefined) {
      emitForgeDiag(deps.diag, {
        level: 'warn',
        event: 'forge-schedule',
        message: `问询候选取数降级：forge/spec-anchor-query 无应答（slug=${slug}）`,
      })
      return {
        kind: 'unavailable',
        reason: `spec 锚点查询无应答（slug=${slug}）`,
      }
    }
    const milestone = anchor.milestone ?? null
    options.push({
      slug,
      roadmapTitle: milestone === null ? null : milestone.roadmapTitle,
      milestoneSeq: milestone === null ? null : milestone.seq,
    })
  }
  return { kind: 'candidates', options: orderSpecOptions(options) }
}

/**
 * remove 候选纯函数（单测锚）：链内且待执行——不是当前链头、不在 done 里；
 * 链头由 done 推导（chainHeadOf 同口径）。按编排顺序原样排列，不分组、不过
 * orderSpecOptions（AC 二.3/4）。零副作用：不改动入参。
 */
export function removableSlugsOf(state: {
  readonly slugs: readonly string[]
  readonly done: readonly string[]
}): string[] {
  const head = state.slugs.find((slug) => !state.done.includes(slug)) ?? null
  return state.slugs.filter(
    (slug) => slug !== head && !state.done.includes(slug),
  )
}

/**
 * add 候选（单测锚）：复用建链候选（已批准 ∧ 检查点无 retro-done——candidateSpecOptions，
 * 排列已走 orderSpecOptions），追加一道「不在当前链 slugs 内」过滤（AC 一.3）；排列即建链
 * 排列（AC 一.4）。链内清单由调用方从投影态传入。过滤后为空 = candidates 空清单（空分支
 * 由问询收束与 handler 回执承接）。
 */
export async function appendSpecOptions(
  deps: ScheduleQuestionsDeps,
  cwd: string,
  state: { readonly slugs: readonly string[] },
): Promise<
  | {
      readonly kind: 'candidates'
      readonly options: readonly ForgeSpecOption[]
    }
  | { readonly kind: 'unavailable'; readonly reason: string }
> {
  const base = await candidateSpecOptions(deps, cwd)
  if (base.kind === 'unavailable') return base
  return {
    kind: 'candidates',
    options: base.options.filter((o) => !state.slugs.includes(o.slug)),
  }
}

/** 选项描述文案（roadmap · milestone 归属标注——建链与 add 问询共用） */
function linkedLabelOf(o: ForgeSpecOption): string {
  return o.roadmapTitle !== null && o.milestoneSeq !== null
    ? `${o.roadmapTitle} · milestone ${String(o.milestoneSeq)}`
    : '未挂链'
}

/** 用户取消判别（escalation-ask isAskAborted 同判据——防双实现漂移的镜像口径） */
function isAskAborted(cause: unknown): boolean {
  const text =
    cause instanceof Error ? `${cause.name} ${cause.message}` : String(cause)
  return /ASK_ABORTED|AbortError/i.test(text)
}

/** askSpecSelection 收束结果（全量 selected → 分组排列序 slugs；none-selected = 应答零选中，与候选空分值） */
export type SpecSelectionOutcome =
  | { readonly kind: 'selected'; readonly slugs: readonly string[] }
  | { readonly kind: 'empty' }
  | { readonly kind: 'none-selected' }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly reason: string }

/** 问询应答的选中 label 读回（answers 按 id 定位 + string 过滤——两问询收束共用） */
function selectedLabelsOf(
  answer: unknown,
  questionId: string,
): readonly string[] {
  const item = (
    answer as
      | { answers?: readonly { id?: unknown; selected?: unknown }[] }
      | undefined
  )?.answers?.find((entry) => entry?.id === questionId)
  return Array.isArray(item?.selected)
    ? (item.selected as unknown[]).filter(
        (s): s is string => typeof s === 'string',
      )
    : []
}

/** 问询投递 + 应答读回（取消/通道故障收束——两问询共用） */
async function askAndReadSelected(
  question: {
    readonly id: string
    readonly header: string
    readonly question: string
    readonly detail?: string
    readonly multiSelect?: boolean
    readonly options?: readonly {
      readonly label: string
      readonly description?: string
    }[]
  },
  input: {
    readonly ask: MultiSelectAskFace['ask']
    readonly agent?: unknown
    readonly signal?: AbortSignal
  },
): Promise<
  | { readonly kind: 'selected'; readonly selected: readonly string[] }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly reason: string }
> {
  let answer: unknown
  try {
    answer = await input.ask({
      questions: [question],
      ...(input.agent !== undefined ? { agent: input.agent } : {}),
      ...(input.signal !== undefined ? { signal: input.signal } : {}),
    })
  } catch (cause) {
    if (isAskAborted(cause)) return { kind: 'cancelled' }
    const reason = cause instanceof Error ? cause.message : String(cause)
    return { kind: 'failed', reason: reason === '' ? '问询通道异常' : reason }
  }
  return { kind: 'selected', selected: selectedLabelsOf(answer, question.id) }
}

/**
 * 多选问询收束（建链）：候选过滤 + 分组排列 → 问询项（multiSelect 标记 + 排列序选项）→ 全量
 * selected 收束——slugs 跟随分组排列（编排的执行顺序跟随排列，与点选序无关）。
 * 候选空 = empty（不发起问询）；应答零选中 = none-selected；取消 = cancelled；通道故障 = failed。
 */
export async function askSpecSelection(
  deps: ScheduleQuestionsDeps,
  input: {
    readonly cwd: string
    readonly ask: MultiSelectAskFace['ask']
    readonly agent?: unknown
    readonly signal?: AbortSignal
  },
): Promise<SpecSelectionOutcome> {
  const candidates = await candidateSpecOptions(deps, input.cwd)
  if (candidates.kind === 'unavailable')
    return { kind: 'failed', reason: candidates.reason }
  if (candidates.options.length === 0) return { kind: 'empty' }
  const linkedOf = linkedLabelOf
  const question = {
    id: SPEC_SELECTION_QUESTION_ID,
    header: '编排建链',
    question:
      '选择要串成自动编排链的 spec（可多选，执行顺序按 roadmap/milestone 分组排列）',
    detail: candidates.options
      .map((o) => `- ${o.slug}（${linkedOf(o)}）`)
      .join('\n'),
    multiSelect: true,
    options: candidates.options.map((o) => ({
      label: o.slug,
      description: linkedOf(o),
    })),
  }
  const outcome = await askAndReadSelected(question, input)
  if (outcome.kind !== 'selected') return outcome
  if (outcome.selected.length === 0) return { kind: 'none-selected' }
  // slugs 跟随分组排列：按排列序过滤出被选中的候选（点选序不参与执行顺序）
  const chosen = candidates.options
    .filter((o) => outcome.selected.includes(o.slug))
    .map((o) => o.slug)
  return { kind: 'selected', slugs: chosen }
}

/**
 * 多选问询收束（remove）：选项 = 链内全部待执行节点（removableSlugsOf——编排顺序原样、
 * 不分组），独立问询 id（REMOVE_SELECTION_QUESTION_ID）。候选空 = empty（不发起问询）；
 * 应答零选中 = none-selected；取消 = cancelled；通道故障 = failed；slugs 跟随编排顺序
 * （点选序不参与移除序——整体拒绝语义无需顺序，回执按编排序展示）。
 */
export async function askNodeRemovalSelection(input: {
  readonly state: {
    readonly slugs: readonly string[]
    readonly done: readonly string[]
  }
  readonly ask: MultiSelectAskFace['ask']
  readonly agent?: unknown
  readonly signal?: AbortSignal
}): Promise<SpecSelectionOutcome> {
  const candidates = removableSlugsOf(input.state)
  if (candidates.length === 0) return { kind: 'empty' }
  const question = {
    id: REMOVE_SELECTION_QUESTION_ID,
    header: '编排移除',
    question: '选择要从编排链移除的节点（可多选；链头与已收口节点不可移除）',
    detail: candidates.map((slug) => `- ${slug}`).join('\n'),
    multiSelect: true,
    options: candidates.map((slug) => ({ label: slug })),
  }
  const outcome = await askAndReadSelected(question, input)
  if (outcome.kind !== 'selected') return outcome
  if (outcome.selected.length === 0) return { kind: 'none-selected' }
  const chosen = candidates.filter((slug) => outcome.selected.includes(slug))
  return { kind: 'selected', slugs: chosen }
}

/**
 * 多选问询收束（add）：候选 = appendSpecOptions（建链候选 ∧ 不在链内，排列同建链），
 * 独立问询 id（APPEND_SELECTION_QUESTION_ID）。追加顺序跟随选项排列（点选序不参与——
 * AC 一.4）。候选空 = empty（不发起问询）；应答零选中 = none-selected；取消 = cancelled；
 * 通道故障 = failed。
 */
export async function askNodeAppendSelection(input: {
  readonly deps: ScheduleQuestionsDeps
  readonly cwd: string
  readonly state: { readonly slugs: readonly string[] }
  readonly ask: MultiSelectAskFace['ask']
  readonly agent?: unknown
  readonly signal?: AbortSignal
}): Promise<SpecSelectionOutcome> {
  const candidates = await appendSpecOptions(input.deps, input.cwd, input.state)
  if (candidates.kind === 'unavailable')
    return { kind: 'failed', reason: candidates.reason }
  if (candidates.options.length === 0) return { kind: 'empty' }
  const question = {
    id: APPEND_SELECTION_QUESTION_ID,
    header: '编排追加',
    question:
      '选择要追加到编排链的 spec（可多选，追加顺序按 roadmap/milestone 分组排列）',
    detail: candidates.options
      .map((o) => `- ${o.slug}（${linkedLabelOf(o)}）`)
      .join('\n'),
    multiSelect: true,
    options: candidates.options.map((o) => ({
      label: o.slug,
      description: linkedLabelOf(o),
    })),
  }
  const outcome = await askAndReadSelected(question, input)
  if (outcome.kind !== 'selected') return outcome
  if (outcome.selected.length === 0) return { kind: 'none-selected' }
  const chosen = candidates.options
    .filter((o) => outcome.selected.includes(o.slug))
    .map((o) => o.slug)
  return { kind: 'selected', slugs: chosen }
}
