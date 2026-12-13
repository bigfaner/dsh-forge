// tool-service（plugin-spec-roadmaps 1.8，tools.md 入参纪律）——工具面组合根：
// 归属键 = project-key.ts specProjectKeyOf 单源（worktree cwd 归拢主根键）；actor 由调用径
// 判定（对话 tool 径 = plugin-tool——agent 从不手填，防伪装人类径缝）；milestone 寻径 =
// roadmapSlug + milestoneId（id = UUID 稳定锚，调序/改名不变；seq 不作寻址入参）；goal
// 寻径 = specSlug + goalSeq（goal 不重排 seq 稳定）。域逻辑零重复——全部薄委托
// 1.5/1.6/1.7 service 动词与 M3 forgeSpecs 服务；本文件只做动词族装配收口
// （tool-verbs/* 显式 deps 参模块函数），include 封闭枚举校验单点在 tool-verbs/resolve。
import type { DiagEventPayload } from '@dsh-forge/lib-diag'
import type { GitPorcelainRunner } from '@dsh-forge/lib-path/project-root'
import type { SpecDomainDb } from '../../db/connection.js'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type {
  GoalRow,
  MilestoneRow,
  ObjectiveStatus,
  RoadmapRow,
  SpecRow,
  SpecStatus,
  TransitionActor,
  TransitionRow,
} from '../../db/row-types.js'
import { SPEC_STATUSES } from '../../db/row-types.js'
import type { AcSettlementsFace } from '../../tools/projection.js'
import type { advanceGoalsIfDue } from './goal-advance.js'
import type * as milestones from './milestone-service.js'
import type { ObjectiveWrite } from './objective-lifecycle.js'
import type { RoadmapAchievementDto } from './roadmap-service.js'
import type { ForgeSpecsService, GoalInput } from './service.js'
import type { SpecStatsPayload } from './spec-stats.js'
import { milestoneVerbs } from './tool-verbs/milestone-verbs.js'
import {
  queryVerbs,
  TRANSITION_TAIL,
  type QuerySpecGoalRow,
} from './tool-verbs/query-verbs.js'
import {
  assertInclude,
  goalBySeq,
  requireMilestoneOfRoadmap,
  TOOL_ACTOR,
} from './tool-verbs/resolve.js'
import { roadmapVerbs } from './tool-verbs/roadmap-verbs.js'
import { reviewVerbs } from './tool-verbs/review-verbs.js'
import { specVerbs } from './tool-verbs/spec-verbs.js'

/** 组合依赖（SpecVerbDeps/GoalVerbDeps 同形注入——装配面/测试同径组合）。 */
export interface ToolVerbDeps {
  db: SpecDomainDb['db']
  repos: SpecDomainDb['repos']
  /** M3 forgeSpecs 服务（域逻辑单一事实源——createSpec/updateSpec/replaceGoals/transitionSpec/listSpecs 薄透传） */
  specs: ForgeSpecsService
  generateId?: () => string
  now?: () => string
  onDiag?: (payload: Omit<DiagEventPayload, 'process'>) => void
  /** AC 投影现查缝（task-loop matchAcSettlements 窄面；缺席 = no-task-data 降级） */
  acSettlementsOf?: () => AcSettlementsFace | undefined
  /** 动作者通道覆写（plugin-spec-roadmaps 1.9——Typert UI 径组装第二实例注入 'ui'；
   *  缺席 = 对话 tool 径缺省 'plugin-tool'，1.8 语义零变化） */
  actor?: TransitionActor
  /** git porcelain 探针缝（归属键主根归拢 lib 单源消费——测试注桩；缺省 = lib 真探针） */
  gitPorcelain?: GitPorcelainRunner
}

export interface ForgeToolServices {
  // ── Roadmap 族 ──
  createRoadmap(i: {
    cwd: string
    slug: string
    title: string
    brief?: string
    acEntries?: readonly JsonValue[]
  }): RoadmapRow
  updateRoadmap(i: {
    cwd: string
    slug: string
    title?: string
    brief?: string
    acEntries?: readonly JsonValue[]
  }): RoadmapRow
  transitionRoadmap(i: {
    cwd: string
    roadmapSlug: string
    to: ObjectiveStatus
    note?: string
  }): RoadmapRow
  queryRoadmap(i: { cwd: string; slug: string; include?: string[] }): {
    roadmap: RoadmapRow
    milestones: MilestoneRow[]
    achievement?: RoadmapAchievementDto
  }
  listRoadmaps(i: { cwd: string }): RoadmapRow[]
  // ── Milestone 族 ──
  createMilestone(i: {
    cwd: string
    roadmapSlug: string
    title: string
    brief?: string
    acEntries?: readonly JsonValue[]
  }): MilestoneRow
  updateMilestone(i: {
    cwd: string
    roadmapSlug: string
    milestoneId: string
    title?: string
    brief?: string
    acEntries?: readonly JsonValue[]
  }): MilestoneRow
  moveMilestone(i: {
    cwd: string
    roadmapSlug: string
    milestoneId: string
    before?: string
    after?: string
  }): milestones.MoveMilestoneResult
  transitionMilestone(i: {
    cwd: string
    roadmapSlug: string
    milestoneId: string
    to: ObjectiveStatus
    note?: string
  }): { milestone: MilestoneRow; edgeWrites: readonly ObjectiveWrite[] }
  queryMilestone(i: {
    cwd: string
    roadmapSlug: string
    milestoneId: string
    include?: string[]
  }): {
    milestone: MilestoneRow
    /** 挂链 spec 卡片（specsByMilestone partial 圈行——slug/specStatus 判定列 + goalCount） */
    specs?: Array<{
      spec: { id: string; slug: string; specStatus: SpecStatus }
      goalCount: number
    }>
    achievement?: {
      completed: boolean
      specCount: number
      allCompleted: boolean
    }
  }
  listMilestones(i: { cwd: string; roadmapSlug: string }): MilestoneRow[]
  // ── Spec 增量 / Goal 终审 / 复核 / 诊断 / 详情查询 ──
  acceptSpec(i: {
    cwd: string
    slug: string
    decision: 'completed' | 'return'
    note?: string
  }): { spec: SpecRow; from: string; to: string }
  finalizeGoal(i: {
    cwd: string
    slug: string
    goalSeq: number
    decision: 'completed' | 'rejected'
    note?: string
  }): { goal: GoalRow; from: string; to: string }
  reviewGoal(i: {
    cwd: string
    slug: string
    goalSeq: number
    verdict: 'passed' | 'failed'
    content: string
    gapNote?: string
  }): {
    review: import('../../db/row-types.js').ReviewRow
    goal: GoalRow
    from: string
    to: string
  }
  reviewObjective(i: {
    cwd: string
    targetKind: 'milestone' | 'roadmap'
    roadmapSlug: string
    milestoneId?: string
    verdict: 'passed' | 'failed'
    content: string
    gapNote?: string
  }): import('../../db/row-types.js').ReviewRow
  specStats(i: { cwd: string }): Promise<SpecStatsPayload>
  querySpec(i: {
    cwd: string
    slug: string
    include?: string[]
    sessionId?: string
  }): Promise<{
    spec: SpecRow
    goalCount: number
    goals?: QuerySpecGoalRow[]
    transitions?: TransitionRow[]
    doc?: { relPath: string }
  }>
  /** M3 六动词薄透传（createSpec/updateSpec 挂链扩展随服务层签名） */
  specs: ForgeSpecsService
  /** Goal 推进写动词（写侧触发点单源：transition_spec 尾部——M1 服务面收窄后 forgeSpecs
   *  服务键面不再叠加本写动词，task-loop 建卡/结算径改经 forge/loop-started、
   *  forge/task-settled 事件由 spec 装配层监听体推进）。推进失败 emitDiag warn、返回 []。
   *  读动词零写点（bug 41632974）。 */
  advanceGoals(i: {
    cwd: string
    slug: string
    sessionId?: string
  }): Promise<Awaited<ReturnType<typeof advanceGoalsIfDue>>>
  /** updateSpec 族（1.17 触发点收口——code-design §模块⒞「触发点收敛服务域两处」：
   *  写动词提交后尾部触发 Goal 推进（advanceGoals 单源）；
   *  推进失败 emitDiag warn 留痕、写动词返回照常，零补偿） */
  updateSpec(i: {
    cwd: string
    slug: string
    title?: string
    tiers?: string[]
    docRelPath?: string
    milestoneId?: string | null
  }): Promise<SpecRow>
  replaceGoals(i: {
    cwd: string
    slug: string
    goals: GoalInput[]
  }): Promise<SpecRow>
}

/** 组合根：寻径前置与降级语义全部在 tool-verbs/* 单源——本根只做 spread 装配。 */
export function createForgeToolServices(deps: ToolVerbDeps): ForgeToolServices {
  return {
    specs: deps.specs,
    ...specVerbs(deps),
    ...roadmapVerbs(deps),
    ...milestoneVerbs(deps),
    ...reviewVerbs(deps),
    ...queryVerbs(deps),
  }
}

// 寻径单点与词表再导出（工具面/测试复用）
export {
  assertInclude,
  goalBySeq,
  requireMilestoneOfRoadmap,
  TOOL_ACTOR,
  TRANSITION_TAIL,
  SPEC_STATUSES,
}
export type { QuerySpecGoalRow }
