// forgeSpecs 服务域（plugin-spec 1.3，code-design §1/§2）——域逻辑唯一事实源：
// createSpec 单事务原子落库（校验门 → withTransaction 四表 INSERT + 文档写缝）、
// updateSpec 守卫族（必含 Goal / 归档冻结 / rel_path 跨 spec 重复）、transitionSpec
// 状态机两写（现值 UPDATE + 台账 append 同事务）。
// 依赖注入形态：SpecVerbDeps（db 动词零裸开；writeSpecDoc 文件写缝——装配面注真实现、
// 测试注桩）；归属键 = cwd 派生 + worktree 归拢主根键（lib-path resolveProjectKey 单源，
// 写读动词全量经此——marker 不命中零 git 调用，派生失败抛 ProjectKeyDerivationError 拒写）。
import { randomUUID } from 'node:crypto'
import type Database from '@dsh-forge/lib-db'
import { resolveProjectKey } from '@dsh-forge/lib-path'
import type { GitPorcelainRunner } from '@dsh-forge/lib-path/project-root'
import { withTransaction } from '@dsh-forge/lib-db'
import {
  DELIVERY_TIERS,
  DELIVERY_TIER_MEANINGS,
  isDeliveryTier,
  legacyTierToDeliveryTier,
  normalizeTiers,
} from '@dsh-forge/lib-api/delivery-tiers'
import type { SpecStatus as ApiSpecStatus } from '@dsh-forge/lib-api/plugin-events'
import type { TaskCard } from '@dsh-forge/lib-api/dto/forge'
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
import { isSpecError, SpecError } from './errors.js'
import { assertMilestoneLinkable } from './milestone-link.js'
import { emitDiagOrFallback, type DiagEventPayload } from '@dsh-forge/lib-diag'
import type { ForgeTasksContainerCardsFace } from '../../assembly/task-cards-face.js'
import { specMachine } from '../status-machines.js'
import { SPEC_STATUSES } from '../../db/row-types.js'
import { assertSpecWritable, type SpecTransitionGuard } from './guards.js'
import {
  goalsAllCompleted,
  writeSpecHop,
  type SpecHopContext,
} from './goal-advance.js'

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

/** tiers 交付档位词表单源再导出（正本 = @dsh-forge/lib-api/delivery-tiers 六值；本地四值词表退役） */
export const SPEC_TIERS = DELIVERY_TIERS

/**
 * tiers 六档含义的程序生成文本（每档一行：`  - ui：交付物是…；交付做法是…；验证方式是…。`）。
 * 含义单源 = lib 的 DELIVERY_TIER_MEANINGS——协作总纲占位符 <交付档位说明> 的注入值与
 * 工具描述共用本函数，档位说明文本不手抄（delivery-tiers-unification 2.2）。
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

interface CreateSpecInput {
  cwd: string
  slug: string
  title: string
  tiers?: string[]
  goals: GoalInput[]
  /** Spec 文档登记路径（相对项目根，随参显式——.forge/specs/{slug}/spec.md 惯例） */
  docRelPath: string
  docContent?: string
  /** 挂链 milestone（plugin-spec-roadmaps 1.13：缺席 = 未挂链；可挂链性经 assertMilestoneLinkable 守卫） */
  milestoneId?: string
}

interface UpdateSpecInput {
  cwd: string
  slug: string
  title?: string
  tiers?: string[]
  docRelPath?: string
  /** 改挂链（plugin-spec-roadmaps 1.13）：改指 = 新 milestoneId（同守卫）；null = 摘链；undefined = 不动挂链 */
  milestoneId?: string | null
}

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
    /** 挂链守卫查询面（plugin-spec-roadmaps 1.13——assertMilestoneLinkable 单源消费） */
    milestones: MilestoneRepo
    roadmaps: RoadmapRepo
  }
  /** 文件写缝（code-design 替身位置①）：装配面注入真实现（tmp+rename），测试注入桩。
   *  第三参 projectKey = 归属键（plugin-spec 1.4：装配面真实现按键解析项目检出根落盘）；
   *  第四参 cwd = 本次调用会话检出根（缺省装配缝的键守卫回退锚——bug fefd5149 缝②）。 */
  writeSpecDoc: (
    relPath: string,
    content: string,
    projectKey: string,
    cwd: string,
  ) => void
  /** 文件移除缝（写缝 writeSpecDoc 的对称位，spec-discard-and-delete §6.4）：
   *  装配面注真实现（按 projectKey 解析检出根 + fs.rm），测试注桩。缺席 = 跳过移除
   *  并按 error 级诊断留痕（诚实降级）；移除抛错不回滚（spec 行已删），error 留痕。 */
  removeSpecDoc?: (relPath: string, projectKey: string, cwd: string) => void
  generateId?: () => string
  now?: () => string
  /** M4 专家门挂缝（guards.ts seam 单源） */
  transitionGuards?: SpecTransitionGuard[]
  /** git porcelain 探针缝（写侧主根归拢 lib 单源消费——测试注桩；缺省 = lib 真探针） */
  gitPorcelain?: GitPorcelainRunner
  /** 诊断缝（归属键归拢/回退留痕——缺席静默不阻载） */
  diag?: (line: string) => void
  /** 结构化诊断发射缝（emitDiagOrFallback 语义——守卫拒绝等失败路径按级留痕，
   *  缺席 console 兜底；process 进程位由装配桥接层补齐） */
  onDiag?: (payload: Omit<DiagEventPayload, 'process'>) => void
  /**
   * 任务卡守卫现查缝（spec-discard-and-delete §7.1——装配期注入 taskCardsFaceOf(ctx)
   * 闭包，取数经 forge/task-cards-query 查询事件，服务域零 reflect.get、零 task-loop
   * import；每个消费点调用期现发零缓存，AGENTS 1.6）。face.listTasks 回 undefined =
   * 守卫按 service-absent fail-closed。
   */
  taskCardsOf?: () => ForgeTasksContainerCardsFace | undefined
}

/**
 * 状态段查询切片（spec-stage-handoff 12）：按锚现查的状态头原料——当前状态、挂链、进入时间。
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

/** tiers 校验 + 归一（应用层单点——DDL CHECK 无法对 JSON 数组成员做封闭集判定）：
 *  值域接受六值或可换算的存量旧值（lib LEGACY_TIER_MAP），词表外拒写；
 *  输出统一经 normalizeTiers 归一（读侧换算与写侧归一共享同一函数）。 */
function assertTiersValid(tiers: string[] | undefined): string[] {
  const value = tiers ?? []
  if (!Array.isArray(value)) {
    throw new SpecError('ERR_SPEC_TIERS_INVALID', 'tiers 必须为数组', {
      tiers: value,
    })
  }
  for (const tier of value) {
    if (!isDeliveryTier(tier) && legacyTierToDeliveryTier(tier) === undefined) {
      throw new SpecError('ERR_SPEC_TIERS_INVALID', `tiers 越界值：${tier}`, {
        tiers: value,
      })
    }
  }
  return normalizeTiers(value)
}

/** 读侧存量换算：spec 库不迁移，行 tiers 经 normalizeTiers 归一后出服务面（与写侧同口径）。 */
function withNormalizedTiers(row: SpecRow): SpecRow {
  return { ...row, tiers: normalizeTiers(row.tiers) }
}

function assertGoalsValid(goals: GoalInput[]): void {
  if (!Array.isArray(goals) || goals.length < 1) {
    throw new SpecError('ERR_SPEC_GOALS_EMPTY', 'Spec 必含至少一个 Goal', {
      goals,
    })
  }
  for (const goal of goals) {
    if (!goal.title || !goal.title.trim()) {
      throw new SpecError('ERR_SPEC_GOALS_EMPTY', 'Goal title 缺失', { goal })
    }
    if (!Array.isArray(goal.acs)) {
      throw new SpecError('ERR_SPEC_CRITERION_EMPTY', 'Goal AC 清单缺失', {
        goal,
      })
    }
    for (const criterion of goal.acs) {
      if (!criterion || !criterion.trim()) {
        throw new SpecError('ERR_SPEC_CRITERION_EMPTY', 'AC 判据文本缺失', {
          goal,
        })
      }
    }
  }
}

function renderDefaultSpecDoc(input: {
  slug: string
  title: string
  goals: GoalInput[]
}): string {
  const lines = [`# ${input.title}`, '', `## Goals`, '']
  input.goals.forEach((goal, i) => {
    lines.push(`${i + 1}. ${goal.title}`)
    for (const criterion of goal.acs) lines.push(`   - AC: ${criterion}`)
  })
  return `${lines.join('\n')}\n`
}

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

  // 归属键派生单点（M3 写侧归拢——写读动词全量经此，worktree cwd 归拢主根键；
  // 归拢发生/回退经诊断面留痕，零 git 调用常态零噪声）
  // 回退原因由调用方经诊断面留痕；空 cwd 派生拒绝上抛 ProjectKeyDerivationError
  // （ERR_PROJECT_KEY_DERIVATION——lib-path typed 码）。
  const keyOf = (cwd: string): string => {
    const rollup = resolveProjectKey(cwd, {
      registryQuery: () => undefined,
      ...(gitPorcelain !== undefined ? { gitRunner: gitPorcelain } : {}),
    })
    if (rollup.rolledUp) {
      diag?.(
        `[spec] 归属键归拢：worktree cwd 归拢主根键 cwd=${cwd} key=${rollup.key}`,
      )
    } else if (rollup.fallbackReason !== undefined) {
      diag?.(
        `[spec] 归属键归拢 fail-soft 回退 cwd 键：${rollup.fallbackReason}（cwd=${cwd}）`,
      )
    }
    return rollup.key
  }

  /** 删除开放状态集（spec-discard-and-delete §6.1）：仅 draft 与 discarded 可硬删。 */
  const SPEC_DELETABLE_STATUSES: readonly SpecStatus[] = ['draft', 'discarded']

  /** 删除状态守卫单点：开放集之外抛 ERR_SPEC_DELETE_NOT_ALLOWED（data 携 slug 与 status）。 */
  function assertSpecDeletable(spec: SpecRow): void {
    if (!SPEC_DELETABLE_STATUSES.includes(spec.specStatus)) {
      throw new SpecError(
        'ERR_SPEC_DELETE_NOT_ALLOWED',
        `状态 ${spec.specStatus} 不允许删除：${spec.slug}（仅 draft 与 discarded 可删）`,
        { slug: spec.slug, status: spec.specStatus },
      )
    }
  }

  /** 任务卡守卫拒绝值（三分支同码 ERR_SPEC_TASK_CARDS_PRESENT，data.reason 区分——
   *  架构 §7.3：拒绝语义同质「不可删」，reason 供诊断与测试断言）。 */
  type TaskCardsRejectReason =
    | 'service-absent'
    | 'query-failed'
    | 'cards-present'

  /** 拒绝单点：emitDiag warn 留痕（fail-closed 不静默，AGENTS §7）+ typed 抛错。 */
  function rejectTaskCards(
    projectKey: string,
    slug: string,
    reason: TaskCardsRejectReason,
    cardCount?: number,
  ): never {
    emitDiagOrFallback(onDiag, {
      event: 'spec-delete-rejected',
      level: 'warn',
      message: `删除拒绝（任务卡守卫 fail-closed）：slug=${slug} reason=${reason}${
        cardCount !== undefined ? ` cardCount=${String(cardCount)}` : ''
      }`,
      projectId: projectKey,
    })
    throw new SpecError(
      'ERR_SPEC_TASK_CARDS_PRESENT',
      `容器下存在任务卡或守卫不可判定，拒绝删除：${slug}（reason=${reason}）`,
      {
        slug,
        reason,
        ...(cardCount !== undefined ? { cardCount } : {}),
      },
    )
  }

  /**
   * 任务卡守卫（spec-discard-and-delete §7.3——三分支一律 fail-closed）：
   *   ① 服务不在场或劣形（face undefined，含 face 在场但查询回 undefined）→ service-absent；
   *   ② 查询抛错 → query-failed（原因留诊断 message，reason 仍归 query-failed）；
   *   ③ 结果非空 → cards-present（卡数随 data 携带）。
   * 缝缺席同分支 ①——守卫不可判定时宁拒勿删（fail-closed），空数组 = 无卡放行。
   */
  async function assertNoContainerTaskCards(
    projectKey: string,
    slug: string,
  ): Promise<void> {
    const face = taskCardsOf?.()
    if (face === undefined) {
      rejectTaskCards(projectKey, slug, 'service-absent')
    }
    let cards: readonly TaskCard[] | undefined
    try {
      cards = await face.listTasks({ projectKey, slug })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      diag?.(
        `[spec] 任务卡查询抛错（fail-closed 拒绝删除）：slug=${slug} ${message}`,
      )
      rejectTaskCards(projectKey, slug, 'query-failed')
    }
    if (cards === undefined) {
      rejectTaskCards(projectKey, slug, 'service-absent')
    }
    if (cards.length > 0) {
      rejectTaskCards(projectKey, slug, 'cards-present', cards.length)
    }
  }

  /**
   * 提交后盘上文档移除（spec-discard-and-delete §6.4 / INV-12 / INV-22b）：调用时点在
   * 删除事务提交之后、spec 行已删——本段只做文件移除与诊断留痕，零 DB 写、不抛错、
   * 不回滚（移除失败不是 SpecError，架构 §6.5）。
   *   ① 移除缝缺席 → error 留痕跳过（诚实降级，不静默）；
   *   ② 移除前以登记路径重查 docs 行（竞窗②）：已被同 projectKey 新登记占用（同 slug
   *      重建场景 B）→ warn 留痕跳过，不删新 spec 的文件；
   *   ③ 移除抛错 → error 留痕（spec-doc-remove-failed，携 slug/relPath/原因），单路径
   *      失败不中断其余路径。
   * 成功路径末尾统一发 info 'spec-deleted' 埋点。
   */
  function removeDocsAfterCommit(
    projectKey: string,
    slug: string,
    cwd: string,
    docRelPaths: readonly string[],
  ): void {
    for (const relPath of docRelPaths) {
      if (removeSpecDoc === undefined) {
        emitDiagOrFallback(onDiag, {
          event: 'spec-doc-remove-failed',
          level: 'error',
          message: `盘上文档移除缝缺席（removeSpecDoc）——跳过移除：slug=${slug} relPath=${relPath}`,
          projectId: projectKey,
        })
        continue
      }
      if (repos.docs.relPathTaken(relPath, projectKey)) {
        emitDiagOrFallback(onDiag, {
          event: 'spec-doc-remove-skipped',
          level: 'warn',
          message: `盘上文档登记路径已被新 spec 占用——跳过移除：slug=${slug} relPath=${relPath}`,
          projectId: projectKey,
        })
        continue
      }
      try {
        removeSpecDoc(relPath, projectKey, cwd)
      } catch (cause) {
        const reason = cause instanceof Error ? cause.message : String(cause)
        emitDiagOrFallback(onDiag, {
          event: 'spec-doc-remove-failed',
          level: 'error',
          message: `盘上文档移除失败（spec 行已删不回滚）：slug=${slug} relPath=${relPath} ${reason}`,
          projectId: projectKey,
        })
      }
    }
    emitDiagOrFallback(onDiag, {
      event: 'spec-deleted',
      level: 'info',
      message: `spec 已删除：slug=${slug} docRelPaths=${
        docRelPaths.length > 0 ? docRelPaths.join(', ') : '(无登记文档)'
      }`,
      projectId: projectKey,
    })
  }

  function locate(projectKey: string, slug: string): SpecRow {
    const spec = repos.specs.getBySlug(projectKey, slug)
    if (!spec) {
      throw new SpecError('ERR_SPEC_NOT_FOUND', `spec 不存在：${slug}`, {
        slug,
      })
    }
    return withNormalizedTiers(spec)
  }

  function insertGoalTree(
    specId: string,
    goals: GoalInput[],
    ts: string,
  ): void {
    goals.forEach((goal, i) => {
      const goalId = generateId()
      repos.specs.insertGoal({
        id: goalId,
        specId,
        sortKey: i + 1,
        title: goal.title,
        brief: goal.brief ?? null,
        createdAt: ts,
        updatedAt: ts,
      })
      goal.acs.forEach((criterion, j) => {
        repos.specs.insertAc({
          id: generateId(),
          goalId,
          sortKey: j + 1,
          criterion,
          createdAt: ts,
          updatedAt: ts,
        })
      })
    })
  }

  /** 父链追溯 + 文档登记水化（cwd 动词与纯键通道共用流水） */
  function hydrateChain(
    projectKey: string,
    slug: string,
  ): ReturnType<ForgeSpecsService['getSpec']> {
    const chain = repos.specs.parentChain(projectKey, slug)
    if (!chain) return undefined
    const doc = repos.docs.getBySpec(chain.spec.id)
    return {
      spec: withNormalizedTiers(chain.spec),
      goals: chain.goals.map(({ goal, acs }) => ({
        goal,
        acs: acs.map((a) => ({
          id: a.id,
          criterion: a.criterion,
          sortKey: a.sortKey,
        })),
      })),
      doc: doc ? { relPath: doc.relPath } : undefined,
      transitions: repos.transitions.listBySpec(chain.spec.id),
    }
  }

  /**
   * 挂链水化：所属 roadmap 标题随 milestone 的 roadmapId 取。milestone / roadmap 均无删除径，
   * 挂了即应有行；行缺失属库内数据不一致——按独立 Spec 呈现（不凭空造标题）。
   */
  function milestoneOf(spec: SpecRow): SpecAnchorSnapshot['milestone'] {
    const { milestoneId } = spec
    if (milestoneId === null || milestoneId === undefined) return null
    const milestone = repos.milestones.findById(milestoneId)
    if (!milestone) return null
    const roadmap = repos.roadmaps.findById(milestone.roadmapId)
    if (!roadmap) return null
    return {
      title: milestone.title,
      seq: milestone.seq,
      roadmapTitle: roadmap.title,
    }
  }

  /** 状态机两写单源（现值 UPDATE + 台账 append 同事务——cwd 动词与纯键通道共用） */
  function transitionByKey(
    projectKey: string,
    slug: string,
    input: { to: SpecStatus; note?: string; actor: TransitionActor },
  ): SpecRow {
    // actor 值域守卫：仅用户动作通道（plugin-tool / ui）——completed human-only 纪律锚
    if (input.actor !== 'plugin-tool' && input.actor !== 'ui') {
      throw new SpecError(
        'ERR_SPEC_ACTOR_INVALID',
        `非法动作者通道：${input.actor}`,
        {
          actor: input.actor,
        },
      )
    }
    const spec = locate(projectKey, slug)
    // 迁移判定单源 specMachine（status-machine.md §4 条目 3）——非法边转 SpecError（错误码保留）
    try {
      specMachine.assertTransition(spec.specStatus, input.to)
    } catch {
      throw new SpecError(
        'ERR_SPEC_ILLEGAL_TRANSITION',
        `非法状态流转：${spec.specStatus} → ${input.to}`,
        { fromStatus: spec.specStatus, toStatus: input.to },
      )
    }
    // note 必填守卫单点 = edgeMeta(...).noteRequired（条目 7——驳回/退回边数据化，错误码保留）
    if (
      specMachine.edgeMeta(spec.specStatus, input.to)?.noteRequired === true &&
      (!input.note || !input.note.trim())
    ) {
      throw new SpecError(
        'ERR_SPEC_REJECT_NOTE_REQUIRED',
        '驳回/退回/废弃/恢复必须附理由（note 必填）',
        {
          slug,
        },
      )
    }
    for (const guard of transitionGuards) {
      guard({
        fromStatus: spec.specStatus,
        toStatus: input.to,
        actor: input.actor,
        note: input.note,
      })
    }
    const ts = now()
    const unlinking = input.to === 'discarded' && spec.milestoneId != null
    // 两写同事务：现值 UPDATE + 台账 append（台账 append-only 由双触发器兜底）
    return withTransaction(db, () => {
      repos.specs.updateStatus(spec.id, input.to, ts)
      repos.transitions.append({
        id: generateId(),
        specId: spec.id,
        fromStatus: spec.specStatus,
        toStatus: input.to,
        note: input.note ?? null,
        actor: input.actor,
        createdAt: ts,
      })
      // 废弃摘链（INV-8）：挂链 spec 流转到 discarded 时同事务第三写置空 milestone_id，
      // 摘链失败随事务整体回滚；未挂链（null/undefined）零额外写，恢复边不触发本写（INV-9）。
      if (unlinking) {
        repos.specs.updateFields(spec.id, { milestoneId: null }, ts)
      }
      // 批准边沿链式收口（spec-discard-and-delete §11.A / INV-19、INV-20）：Goals 全
      // completed 的 spec 被批准时（approved 起边唯一——每批准周期至多一次），同事务机械
      // 两跳 approved → in_progress → awaiting_acceptance（两次 updateStatus + 两条台账行，
      // note null，actor 沿用输入），与批准两写同一事务提交——无任务容器没有 loop-started
      // 回调，恢复径的收口只能挂批准边沿。判定单源 = goalsAllCompleted（goal-advance
      // 链式收口共用，不写第二份判定）。
      if (input.to === 'approved') {
        const statuses = repos.specs
          .listGoalsBySpec(spec.id)
          .map((g) => g.goalStatus)
        if (goalsAllCompleted(statuses)) {
          const hopCtx: SpecHopContext = {
            repos,
            generateId,
            ts,
            actor: input.actor,
          }
          writeSpecHop(hopCtx, spec.id, 'approved', 'in_progress', null)
          writeSpecHop(
            hopCtx,
            spec.id,
            'in_progress',
            'awaiting_acceptance',
            null,
          )
        }
      }
      return locate(projectKey, slug)
    })
  }

  return {
    createSpec(input) {
      // ① 校验门（事务外，零落库拒收）
      const projectKey = keyOf(input.cwd)
      assertGoalsValid(input.goals)
      const tiers = assertTiersValid(input.tiers)
      if (repos.specs.getBySlug(projectKey, input.slug)) {
        throw new SpecError(
          'ERR_SPEC_DUPLICATE_SLUG',
          `slug 重复：${input.slug}`,
          {
            slug: input.slug,
          },
        )
      }
      if (repos.docs.relPathTaken(input.docRelPath, projectKey)) {
        throw new SpecError(
          'ERR_SPEC_DUPLICATE_DOC_PATH',
          `文档路径已登记：${input.docRelPath}`,
          { docRelPath: input.docRelPath },
        )
      }
      // 挂链守卫（plugin-spec-roadmaps 1.13 校验门追加一门，其余序列零改动）：
      // milestone 缺席 → ERR_SPEC_MILESTONE_UNKNOWN；跨 project → ERR_SPEC_MILESTONE_PROJECT_MISMATCH
      if (input.milestoneId !== undefined) {
        assertMilestoneLinkable(repos, projectKey, input.milestoneId)
      }
      const ts = now()
      const id = generateId()
      const content = input.docContent ?? renderDefaultSpecDoc(input)
      // ② 单事务：specs → goals → acs → docs 登记 + ③ 同事务内文档文件写缝（写失败整体回滚）
      return withTransaction(db, () => {
        const row: SpecRow = {
          id,
          slug: input.slug,
          title: input.title,
          specStatus: 'draft',
          tiers,
          projectKey,
          milestoneId: input.milestoneId ?? null,
          createdAt: ts,
          updatedAt: ts,
        }
        repos.specs.insert(row)
        insertGoalTree(id, input.goals, ts)
        repos.docs.upsert({
          specId: id,
          relPath: input.docRelPath,
          createdAt: ts,
          updatedAt: ts,
        })
        writeSpecDoc(input.docRelPath, content, projectKey, input.cwd)
        return row
      })
    },

    updateSpec(input) {
      const projectKey = keyOf(input.cwd)
      const spec = locate(projectKey, input.slug)
      assertSpecWritable(spec)
      const tiers =
        input.tiers !== undefined ? assertTiersValid(input.tiers) : undefined
      if (
        input.docRelPath !== undefined &&
        repos.docs.relPathTaken(input.docRelPath, projectKey, spec.id)
      ) {
        throw new SpecError(
          'ERR_SPEC_DUPLICATE_DOC_PATH',
          `文档路径已登记：${input.docRelPath}`,
          { docRelPath: input.docRelPath },
        )
      }
      // 改挂链走同一守卫单源（createSpec 同径；null = 摘链免守卫）
      if (input.milestoneId !== undefined && input.milestoneId !== null) {
        assertMilestoneLinkable(repos, projectKey, input.milestoneId)
      }
      const ts = now()
      return withTransaction(db, () => {
        repos.specs.updateFields(
          spec.id,
          {
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(tiers !== undefined ? { tiers } : {}),
            ...(input.milestoneId !== undefined
              ? { milestoneId: input.milestoneId }
              : {}),
          },
          ts,
        )
        if (input.docRelPath !== undefined) {
          repos.docs.upsert({
            specId: spec.id,
            relPath: input.docRelPath,
            createdAt: spec.createdAt,
            updatedAt: ts,
          })
        }
        return locate(projectKey, input.slug)
      })
    },

    replaceGoals({ cwd, slug, goals }) {
      const projectKey = keyOf(cwd)
      const spec = locate(projectKey, slug)
      assertSpecWritable(spec)
      assertGoalsValid(goals) // 必含 Goal 不变式：删至零行拒写（服务层单点守卫）
      const ts = now()
      return withTransaction(db, () => {
        repos.specs.deleteAcsBySpec(spec.id)
        repos.specs.deleteGoalsBySpec(spec.id)
        insertGoalTree(spec.id, goals, ts)
        repos.specs.updateFields(spec.id, {}, ts)
        return locate(projectKey, slug)
      })
    },

    transitionSpec(input) {
      const projectKey = keyOf(input.cwd)
      return transitionByKey(projectKey, input.slug, {
        to: input.to,
        ...(input.note !== undefined ? { note: input.note } : {}),
        actor: input.actor,
      })
    },

    transitionSpecByKey({ projectKey, slug, to, note, actor }) {
      return transitionByKey(projectKey, slug, {
        to,
        ...(note !== undefined ? { note } : {}),
        actor,
      })
    },

    async deleteSpecByKey({ projectKey, slug, mainRootKey, cwd }) {
      const spec = locate(projectKey, slug)
      assertSpecDeletable(spec)
      // 任务卡守卫（架构 §6.1 第 3 条，三分支 fail-closed 见 §7.3）：查询键 = 归拢
      // 主根键（§7.2 主根键取法——spec 行按命中键删，卡按主根键查；worktree 检出下
      // 发起删除时主根键下的任务卡同样导致拒绝）。
      await assertNoContainerTaskCards(mainRootKey, slug)
      // 提交前任务卡复查（任务 31——同守卫再查一次，查到即拒绝、零删除）。置于
      // BEGIN 之前而非事务体内：withTransaction 同步窗口禁 await（lib/db
      // transaction.ts，bug 46f106c5），任务卡在 task-loop 自持库无法进 spec 同步
      // 事务；复查后、提交前新卡入容器的残余窗口按 formal-verifier 建议明示接受。
      await assertNoContainerTaskCards(mainRootKey, slug)
      const { docRelPaths } = withTransaction(db, () => {
        // 事务内重查守卫（竞窗①，架构 §6.1 第 4 条）：现值仍在开放集才继续，
        // 否则同码抛错整体回滚——关闭「守卫通过后、事务执行前 spec 被并发流转」窗口。
        const current = repos.specs.getBySlug(projectKey, slug)
        if (current === undefined) {
          throw new SpecError(
            'ERR_SPEC_NOT_FOUND',
            `事务内重查：spec 行已消失：${slug}`,
            { slug },
          )
        }
        assertSpecDeletable(current)
        // 删除序（架构 §6.2）：子表先行（docs → acs → goals → specs），真 FK 无 CASCADE
        // 下避开违例；transitions / reviews 为 append-only 表，不进删除面（触发器机械保证）。
        const doc = repos.docs.deleteBySpec(current.id)
        repos.specs.deleteAcsBySpec(current.id)
        repos.specs.deleteGoalsBySpec(current.id)
        repos.specs.deleteById(current.id)
        return { docRelPaths: doc?.relPath ? [doc.relPath] : [] }
      })
      // 提交后按事务内读出的登记路径快照移除盘上文档（INV-12 时序）——提交后重查不到
      // 登记行（行已删），移除段零 DB 写、失败只留痕不回滚。
      removeDocsAfterCommit(projectKey, slug, cwd ?? '', docRelPaths)
      return { docRelPaths }
    },

    // startSpec 已随 plugin-interaction-contract M1 服务面收窄移除——开工触发改由
    // M1 首次派发的 forge/loop-started 事件（spec 装配层监听体调 startSpecImpl），服务面不再携带写动词。

    // 默认过滤单点（spec-discard-and-delete INV-15/16）：statusFilter 缺省或空 = 全部
    // 状态去掉 discarded；工具、GUI list 端点与 follow 卡片清单三处经此同源。签名不变、
    // 不设第二开关——显式传 ['discarded'] 即可达废弃视图。
    listSpecs({ cwd, statusFilter }) {
      const projectKey = keyOf(cwd)
      const effective =
        statusFilter !== undefined && statusFilter.length > 0
          ? statusFilter
          : SPEC_STATUSES.filter((s) => s !== 'discarded')
      return repos.specs
        .list(projectKey, effective)
        .map(withNormalizedTiers)
        .sort(compareSpecListing)
    },

    getSpec({ cwd, slug }) {
      return hydrateChain(keyOf(cwd), slug)
    },

    getSpecByKey({ projectKey, slug }) {
      return hydrateChain(projectKey, slug)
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
        milestone: milestoneOf(spec),
        enteredAt: entered?.createdAt ?? spec.createdAt,
      }
    },
  }
}
