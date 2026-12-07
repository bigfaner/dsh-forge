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
import type { SpecDomainDb } from '../../db/connection.js'
import type { DocsRepo } from '../../db/repositories/docs-repo.js'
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
import { specMachine } from '../status-machines.js'
import { SPEC_STATUSES } from '../../db/row-types.js'
import { startSpecImpl } from './spec-lifecycle.js'
import type { SpecTransitionGuard } from './guards.js'

export { isSpecError, SpecError }
export type { SpecErrorCode, SpecErrorData } from './errors.js'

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

export interface CreateSpecInput {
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

export interface UpdateSpecInput {
  cwd: string
  slug: string
  title?: string
  tiers?: string[]
  docRelPath?: string
  /** 改挂链（plugin-spec-roadmaps 1.13）：改指 = 新 milestoneId（同守卫）；null = 摘链；undefined = 不动挂链 */
  milestoneId?: string | null
}

export interface TransitionSpecInput {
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
    docs: DocsRepo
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
  generateId?: () => string
  now?: () => string
  /** M4 专家门挂缝（guards.ts seam 单源） */
  transitionGuards?: SpecTransitionGuard[]
  /** git porcelain 探针缝（写侧主根归拢 lib 单源消费——测试注桩；缺省 = lib 真探针） */
  gitPorcelain?: GitPorcelainRunner
  /** 诊断缝（归属键归拢/回退留痕——缺席静默不阻载） */
  diag?: (line: string) => void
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
  /**
   * 机械段一：approved → in_progress 幂等开工（bug ec682458 生产触发点缝——task-loop
   * add_tasks 建卡径经 forgeSpecs 服务键消费）。薄委托 startSpecImpl（单事务两写 + 台账
   * 行；现值已 in_progress → null 零写；非法现值 → typed 拒绝）。服务缺席 = 消费侧
   * fail-soft，本面不承担降级语义。
   */
  startSpec(input: {
    cwd: string
    slug: string
    sessionId?: string
  }): { from: SpecStatus; to: 'in_progress' } | null
}

/** tiers 校验 + 归一（应用层单点——DDL CHECK 无法对 JSON 数组成员做封闭集判定）：
 *  值域接受六值或可换算的存量旧值（lib LEGACY_TIER_MAP），词表外拒写；
 *  输出统一经 normalizeTiers 归一（读侧换算与写侧归一共享同一函数）。 */
export function assertTiersValid(tiers: string[] | undefined): string[] {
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
    generateId = () => randomUUID(),
    now = () => new Date().toISOString(),
    transitionGuards = [],
    gitPorcelain,
    diag,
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

  function guardNotCompleted(spec: SpecRow): void {
    if (spec.specStatus === 'completed') {
      throw new SpecError(
        'ERR_SPEC_ARCHIVED_FROZEN',
        `完成态为冻结快照，写面拒绝：${spec.slug}`,
        { slug: spec.slug },
      )
    }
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
        '驳回/退回必须附理由（note 必填）',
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
      guardNotCompleted(spec)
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
      guardNotCompleted(spec)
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

    startSpec({ cwd, slug, sessionId }) {
      const projectKey = keyOf(cwd)
      const result = startSpecImpl(
        {
          db,
          // startSpecImpl 只消费 specs/transitions 两 repo（本服务 repos 为其同源超集的
          // 五 repo 形——reviews 仅 Goal 推进径消费，此处不触）
          repos: repos as SpecDomainDb['repos'],
          ...(diag !== undefined
            ? {
                onDiag: (payload: { event: string; message: string }) =>
                  diag(`[${payload.event}] ${payload.message}`),
              }
            : {}),
        },
        {
          projectKey,
          specSlug: slug,
          ...(sessionId !== undefined ? { sessionId } : {}),
        },
      )
      return result === null ? null : { from: result.from, to: 'in_progress' }
    },

    listSpecs({ cwd, statusFilter }) {
      const projectKey = keyOf(cwd)
      return repos.specs
        .list(projectKey, statusFilter)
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
