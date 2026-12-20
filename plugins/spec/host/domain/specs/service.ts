// forgeSpecs 服务域——域逻辑唯一事实源：
// createSpec 单事务原子落库（校验门 → withTransaction 四表 INSERT + 文档写缝）、
// updateSpec 守卫族（必含 Goal / 归档冻结 / rel_path 跨 spec 重复）、transitionSpec
// 状态机两写（现值 UPDATE + 台账 append 同事务）。
// 依赖注入形态：SpecVerbDeps（db 动词零裸开；writeSpecDoc 文件写缝——装配面注真实现、
// 测试注桩）；归属键 = cwd 派生 + worktree 归拢主根键（project-key.ts 单源，写读动词
// 全量经此）。子域拆分：spec-hydrate（读侧水化）/ spec-write（写动词）/ spec-delete
// （删除域）/ spec-transition-write（状态机两写）——显式 deps 参模块函数，组合根只装配。
import { randomUUID } from 'node:crypto'
import type Database from '@dsh-forge/lib-db'
import {
  DELIVERY_TIERS,
  DELIVERY_TIER_MEANINGS,
} from '@dsh-forge/lib-api/delivery-tiers'
import type { SpecStatus as ApiSpecStatus } from '@dsh-forge/lib-api/plugin-events'
import type { GitPorcelainRunner } from '@dsh-forge/lib-path/project-root'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import type { DocsRepoFace } from '../../db/repositories/docs-repo.js'
import type { MilestoneRepo } from '../../db/repositories/milestone-repo.js'
import type { RoadmapRepo } from '../../db/repositories/roadmap-repo.js'
import type { SpecRepo } from '../../db/repositories/spec-repo.js'
import type { TransitionsRepo } from '../../db/repositories/transitions-repo.js'
import type {
  GoalRow,
  SpecRow,
  SpecStatus,
  TransitionActor,
} from '../../db/row-types.js'
import { SPEC_STATUSES } from '../../db/row-types.js'
import { effectiveListStatuses } from './list-statuses.js'
import { isSpecError, SpecError } from './errors.js'
import { specProjectKeyOf } from './project-key.js'
import { type SpecDeleteDeps } from './spec-delete.js'
import {
  hydrateChain,
  milestoneOf,
  withNormalizedTiers,
} from './spec-hydrate.js'
import {
  transitionSpecByKey,
  type SpecTransitionDeps,
} from './spec-transition-write.js'
import {
  createSpecRow,
  deleteSpecRows,
  replaceGoalsRows,
  updateSpecRow,
  type CreateSpecInput,
  type SpecWriteDeps,
  type UpdateSpecInput,
} from './spec-write.js'
import type { SpecTransitionGuard } from './guards.js'
import type { ForgeTasksContainerCardsFace } from '../../assembly/task-cards-face.js'

export { isSpecError, SpecError }
export type { SpecErrorCode, SpecErrorDataMap } from './errors.js'

/** Spec 清单排序（工具面与 UI 卡片清单同口径）：先按状态序（SPEC_STATUSES 声明序），
 *  同状态按 updatedAt 降序（最近更新在前），再以 slug 定序保稳定。 */
export function compareSpecListing(
  a: {
    readonly specStatus: SpecStatus
    readonly updatedAt: string
    readonly slug: string
  },
  b: {
    readonly specStatus: SpecStatus
    readonly updatedAt: string
    readonly slug: string
  },
): number {
  const rankOf = (s: SpecStatus) => {
    const i = SPEC_STATUSES.indexOf(s)
    return i < 0 ? SPEC_STATUSES.length : i
  }
  const byStatus = rankOf(a.specStatus) - rankOf(b.specStatus)
  if (byStatus !== 0) return byStatus
  // updatedAt 为 ISO 串：同格式下字典序即时间序；任一侧非法（NaN）跳过时间比较退回 slug 序
  const ta = Date.parse(a.updatedAt)
  const tb = Date.parse(b.updatedAt)
  if (ta !== tb && !Number.isNaN(ta) && !Number.isNaN(tb)) return tb - ta
  return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0
}

/** tiers 交付档位词表单源再导出（正本 = @dsh-forge/lib-api/delivery-tiers 六值） */
export const SPEC_TIERS = DELIVERY_TIERS

/**
 * tiers 六档含义的程序生成文本（每档一行：`  - ui：交付物是…；交付做法是…；验证方式是…。`）。
 * 含义单源 = lib 的 DELIVERY_TIER_MEANINGS——协作总纲占位符 <交付档位说明> 的注入值与
 * 工具描述共用本函数，档位说明文本不手抄。
 */
export function specTiersDescription(): string {
  return DELIVERY_TIERS.map((tier) => {
    const m = DELIVERY_TIER_MEANINGS[tier]
    return `  - ${tier}：交付物是${m.deliverable}；交付做法是${m.practice}；验证方式是${m.verification}。`
  }).join('\n')
}

export interface GoalInput {
  title: string
  brief?: string
  /** AC 判据文本清单（逐字精确存储，归一化仅匹配层） */
  acs: string[]
}

export type { CreateSpecInput, UpdateSpecInput }

interface TransitionSpecInput {
  cwd: string
  slug: string
  to: SpecStatus
  /** 驳回（→draft）必填理由；其余流转可空 */
  note?: string
  actor: TransitionActor
}

export interface SpecVerbDeps {
  db: Database.Database
  repos: {
    specs: SpecRepo
    transitions: TransitionsRepo
    /** docs 能力面（依赖倒置收窄——测试组合根注桩，真实现 DocsRepo 结构化实现零分支） */
    docs: DocsRepoFace
    /** 挂链守卫查询面（assertMilestoneLinkable 单源消费） */
    milestones: MilestoneRepo
    roadmaps: RoadmapRepo
  }
  /** 文件写缝（替身注入位）：装配面注入真实现（tmp+rename），测试注入桩。
   *  第三参 projectKey = 归属键（装配面真实现按键解析项目检出根落盘）；
   *  第四参 cwd = 本次调用会话检出根（缺省装配缝的键守卫回退锚）。 */
  writeSpecDoc: (
    relPath: string,
    content: string,
    projectKey: string,
    cwd: string,
  ) => void
  /** 文件移除缝（写缝 writeSpecDoc 的对称位）：
   *  装配面注真实现（按 projectKey 解析检出根 + fs.rm），测试注桩。缺席 = 跳过移除
   *  并按 error 级诊断留痕（诚实降级）；移除抛错不回滚（spec 行已删），error 留痕。 */
  removeSpecDoc?: (relPath: string, projectKey: string, cwd: string) => void
  generateId?: () => string
  now?: () => string
  /** 专家门挂缝（guards.ts seam 单源） */
  transitionGuards?: SpecTransitionGuard[]
  /** git porcelain 探针缝（写侧主根归拢 lib 单源消费——测试注桩；缺省 = lib 真探针） */
  gitPorcelain?: GitPorcelainRunner
  /** 诊断缝（归属键归拢/回退留痕——缺席静默不阻载） */
  diag?: (line: string) => void
  /** 结构化诊断发射缝（emitDiagOrFallback 语义——守卫拒绝等失败路径按级留痕，
   *  缺席 console 兜底；process 进程位由装配桥接层补齐） */
  onDiag?: (payload: Omit<DiagEventPayload, 'process'>) => void
  /**
   * 任务卡守卫现查缝（装配期注入 taskCardsFaceOf(ctx)
   * 闭包，取数经 forge/task-cards-query 查询事件，服务域零 reflect.get、零 task-loop
   * import；每个消费点调用期现发零缓存，AGENTS 1.6）。face.listTasks 回 undefined =
   * 守卫按 service-absent fail-closed。
   */
  taskCardsOf?: () => ForgeTasksContainerCardsFace | undefined
}

/**
 * 状态段查询切片：按锚现查的状态头原料——当前状态、挂链、进入时间。
 */
export interface SpecAnchorSnapshot {
  readonly specStatus: SpecStatus
  /** 所属 milestone（带序号与所属 roadmap 标题）；null = 未挂链（独立 Spec）。 */
  readonly milestone: {
    readonly title: string
    readonly seq: number
    readonly roadmapTitle: string
  } | null
  /** 进入当前状态的时间：台账最近一条目标态为当前状态者；无记录（未流转过）= spec 创建时间。 */
  readonly enteredAt: string
}

/** Spec 卡片指纹行（slug + 全字段行源摘要——digest 相同 ⇒ SpecCardDto 相同） */
export interface SpecCardFingerprintRow {
  readonly slug: string
  readonly digest: string
}

/** Spec 项目指纹（follow 廉价变更判断行源）：cards 逐 slug 摘要 + 挂链共享尾
 * （milestone/roadmap 行——卡 milestone 字段的变更源）。 */
export interface SpecProjectFingerprint {
  readonly cards: readonly SpecCardFingerprintRow[]
  readonly shared: string
}

export interface ForgeSpecsService {
  createSpec(input: CreateSpecInput): SpecRow
  updateSpec(input: UpdateSpecInput): SpecRow
  /** Goal/AC 全集批量增改（删插同事务；必含 Goal 不变式服务层单点守卫） */
  replaceGoals(input: {
    cwd: string
    slug: string
    goals: GoalInput[]
  }): SpecRow
  transitionSpec(input: TransitionSpecInput): SpecRow
  /** 集合入参（lib/api SpecStatus 词表——空集合与未传同义 = 不过滤）。 */
  listSpecs(input: {
    cwd: string
    statusFilter?: readonly ApiSpecStatus[]
  }): SpecRow[]
  /** 状态段查询切片：按锚现查状态 / 挂链 / 进入时间——查不到返回 undefined（锚失效）。 */
  getSpecAnchor(input: {
    cwd: string
    slug: string
  }): SpecAnchorSnapshot | undefined
  /**
   * follow 卡片指纹（廉价变更判断行源——可选面：测试桩缺席时消费方回退逐 tick
   * 全量水化，行为不回归）。digest 覆盖 SpecCardDto 全字段行源：spec 行标量 +
   * goal/AC 聚合 + 挂链 id；shared 覆盖 milestone/roadmap 行（挂链卡展示字段）。
   */
  listSpecFingerprints?(input: { cwd: string }): SpecProjectFingerprint
  /**
   * follow 卡片指纹纯键通道（projectKey 直查——键族解析已派生的 projectKey 复用，
   * 零逐成员 keyOf git spawn；可选面语义同 listSpecFingerprints：缺席回退全量重估）。
   */
  listSpecFingerprintsByKey?(input: {
    projectKey: string
  }): SpecProjectFingerprint
  /** 父链追溯（spec→goals→acs 三跳）+ 文档登记 + 流转台账 */
  getSpec(input: { cwd: string; slug: string }):
    | {
        spec: SpecRow
        goals: Array<{
          goal: GoalRow
          acs: Array<{ id: string; criterion: string; sortKey: number }>
        }>
        doc: { relPath: string } | undefined
        transitions: ReturnType<TransitionsRepo['listBySpec']>
      }
    | undefined
  /**
   * 不归拢纯键读通道（键族兼容读专用——projectKey 直查 repo，零 keyOf）：族成员查询以
   * family[i].projectKey 精确键寻径——worktree 成员查询键不再被 keyOf 主根归拢自我中和
   * （评审 H-P1：存量 worktree 键行 detail/query 可达）。
   */
  getSpecByKey(input: { projectKey: string; slug: string }):
    | {
        spec: SpecRow
        goals: Array<{
          goal: GoalRow
          acs: Array<{ id: string; criterion: string; sortKey: number }>
        }>
        doc: { relPath: string } | undefined
        transitions: ReturnType<TransitionsRepo['listBySpec']>
      }
    | undefined
  /** 不归拢纯键写通道（键族寻径命中后的流转——projectKey 直查，写面不再 NOT_FOUND） */
  transitionSpecByKey(input: {
    projectKey: string
    slug: string
    to: SpecStatus
    note?: string
    actor: TransitionActor
  }): SpecRow
  /** GUI 径专用删除（不进 cwd 动词面，架构 §6.1）：状态守卫 → 任务卡守卫（§7.3
   *  fail-closed 三分支，查询键 = mainRootKey 归拢主根键 §7.2）→ 提交前任务卡复查
   *  → 单事务删除（事务体内重查 spec 现值 §6.1 第 4 条；docs → acs → goals → specs
   *  行级级联），返回被移除文档的登记路径列表；事务提交后按登记路径移除盘上文档
   *  （INV-12 提交后时序 / INV-22b 移除前重查，失败经诊断留痕不回滚）。异步（任务卡
   *  查询面为 Promise）。 */
  deleteSpecByKey(input: {
    projectKey: string
    slug: string
    /** 任务卡守卫查询键：locateInFamily 返回的归拢主根键——spec 行按命中键删，卡按主根键查 */
    mainRootKey: string
    /** 调用会话检出根（可选——文件移除缝检出根解析的回退锚，写缝 cwd 同位） */
    cwd?: string
  }): Promise<{
    docRelPaths: readonly string[]
  }>
}

/** tiers 校验 + 归一与写动词体已迁 spec-write.ts（单源委派——本文件只装配）。 */

/** 组合根：子域模块装配（hydrate/write/delete/transition 单源委派）+ 动词表收口。 */
export function createForgeSpecsService(deps: SpecVerbDeps): ForgeSpecsService {
  const {
    db,
    repos,
    writeSpecDoc,
    removeSpecDoc,
    generateId = () => randomUUID(),
    now = () => new Date().toISOString(),
    transitionGuards = [],
    gitPorcelain,
    diag,
    onDiag,
    taskCardsOf,
  } = deps

  // 归属键派生单点（project-key.ts 单源——worktree cwd 归拢主根键；归拢发生/回退经
  // 诊断面留痕，零 git 调用常态零噪声；空 cwd 派生拒绝上抛 ProjectKeyDerivationError）
  const keyOf = (cwd: string): string =>
    specProjectKeyOf(cwd, gitPorcelain, diag)

  const writeDeps: SpecWriteDeps = {
    db,
    repos,
    writeSpecDoc,
    generateId,
    now,
    gitPorcelain,
    diag,
  }
  const deleteDeps: SpecDeleteDeps = {
    repos,
    removeSpecDoc,
    diag,
    onDiag,
    taskCardsOf,
  }
  const transitionDeps: SpecTransitionDeps = {
    db,
    repos,
    generateId,
    now,
    transitionGuards,
  }

  // 默认过滤经 list-statuses 单源（INV-15/16）——工具、GUI list 端点与 follow 卡片清单三处同源，
  // 纯键读径（listRowsByKey）与 cwd 动词径（listSpecRows）共用同一过滤与排序流水。
  const listRowsByKey = (projectKey: string): SpecRow[] =>
    repos.specs
      .list(projectKey, effectiveListStatuses())
      .map(withNormalizedTiers)
      .sort(compareSpecListing)

  const listSpecRows = (cwd: string): SpecRow[] => listRowsByKey(keyOf(cwd))

  return {
    createSpec(input) {
      return createSpecRow(writeDeps, input)
    },

    updateSpec(input) {
      return updateSpecRow(writeDeps, input)
    },

    replaceGoals(input) {
      return replaceGoalsRows(writeDeps, input)
    },

    transitionSpec(input) {
      const projectKey = keyOf(input.cwd)
      return transitionSpecByKey(transitionDeps, projectKey, input.slug, {
        to: input.to,
        ...(input.note !== undefined ? { note: input.note } : {}),
        actor: input.actor,
      })
    },

    transitionSpecByKey({ projectKey, slug, to, note, actor }) {
      return transitionSpecByKey(transitionDeps, projectKey, slug, {
        to,
        ...(note !== undefined ? { note } : {}),
        actor,
      })
    },

    async deleteSpecByKey(input) {
      return deleteSpecRows(writeDeps, deleteDeps, input)
    },

    // startSpec 已移除——开工触发改由 forge/loop-started 事件（装配层监听体调 startSpecImpl）。

    listSpecs({ cwd, statusFilter }) {
      return repos.specs
        .list(keyOf(cwd), effectiveListStatuses(statusFilter))
        .map(withNormalizedTiers)
        .sort(compareSpecListing)
    },

    getSpec({ cwd, slug }) {
      return hydrateChain(repos, keyOf(cwd), slug)
    },

    getSpecByKey({ projectKey, slug }) {
      return hydrateChain(repos, projectKey, slug)
    },

    getSpecAnchor({ cwd, slug }) {
      const spec = repos.specs.getBySlug(keyOf(cwd), slug)
      if (!spec) return undefined
      // 台账按 created_at 升序出——倒序找第一条目标态为当前状态者
      const ledger = repos.transitions.listBySpec(spec.id)
      const entered = [...ledger]
        .reverse()
        .find((row) => row.toStatus === spec.specStatus)
      return {
        specStatus: spec.specStatus,
        milestone: milestoneOf(repos, spec),
        enteredAt: entered?.createdAt ?? spec.createdAt,
      }
    },

    listSpecFingerprints({ cwd }) {
      return specFingerprintsOf(repos, listSpecRows(cwd), keyOf(cwd))
    },

    listSpecFingerprintsByKey({ projectKey }) {
      return specFingerprintsOf(repos, listRowsByKey(projectKey), projectKey)
    },
  }
}

/**
 * follow 指纹装配（goal 摘要逐 spec 折叠 + 挂链共享尾——digest 相同 ⇒ SpecCardDto
 * 相同；行源 = goal/AC 聚合单查询 + milestone/roadmap 行清单）。
 */
function specFingerprintsOf(
  repos: SpecVerbDeps['repos'],
  rows: readonly SpecRow[],
  projectKey: string,
): SpecProjectFingerprint {
  const goalBySpec = new Map<string, string>()
  for (const goal of repos.specs.digestGoalStatusBySpec(projectKey)) {
    const digest = `${goal.goalStatus}:${goal.updatedAt}:${goal.acCount}`
    const previous = goalBySpec.get(goal.specId)
    goalBySpec.set(
      goal.specId,
      previous === undefined ? digest : `${previous}|${digest}`,
    )
  }
  return {
    cards: rows.map((row) => ({
      slug: row.slug,
      digest: [
        row.title,
        row.specStatus,
        row.tiers.join(','),
        row.updatedAt,
        row.milestoneId ?? '',
        goalBySpec.get(row.id) ?? '',
      ].join('\u0000'),
    })),
    shared: JSON.stringify([
      repos.milestones.listByProject(projectKey),
      repos.roadmaps.listByProject(projectKey),
    ]),
  }
}
