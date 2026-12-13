// spec 写动词域（service 拆分）：createSpec 单事务原子落库（校验门 → withTransaction 四表 INSERT + 文档写缝）、updateSpec 守卫族、replaceGoals 删插同事务、deleteSpecByKey 删除编排。
import { withTransaction } from '@dsh-forge/lib-db'
import {
  isDeliveryTier,
  legacyTierToDeliveryTier,
  normalizeTiers,
} from '@dsh-forge/lib-api/delivery-tiers'
import type { SpecRow } from '../../db/row-types.js'
import { assertMilestoneLinkable } from './milestone-link.js'
import { specProjectKeyOf } from './project-key.js'
import {
  assertNoContainerTaskCards,
  assertSpecDeletable,
  removeDocsAfterCommit,
  type SpecDeleteDeps,
} from './spec-delete.js'
import { insertGoalTree, locate } from './spec-hydrate.js'
import { assertSpecWritable } from './guards.js'
import { SpecError } from './errors.js'
import type { GoalInput, SpecVerbDeps } from './service.js'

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

export interface SpecWriteDeps {
  db: SpecVerbDeps['db']
  repos: SpecVerbDeps['repos']
  writeSpecDoc: SpecVerbDeps['writeSpecDoc']
  generateId: () => string
  now: () => string
  gitPorcelain?: SpecVerbDeps['gitPorcelain']
  diag?: SpecVerbDeps['diag']
}

// tiers 校验 + 归一（应用层单点——DDL CHECK 无法对 JSON 数组成员做封闭集判定；值域接受六值或可换算的存量旧值，词表外拒写）。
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

// createSpec：① 校验门（事务外，零落库拒收）→ ② 单事务四表 INSERT + ③ 同事务内文档文件写缝（写失败整体回滚）。
export function createSpecRow(
  deps: SpecWriteDeps,
  input: CreateSpecInput,
): SpecRow {
  const { repos, generateId, now } = deps
  const projectKey = specProjectKeyOf(input.cwd, deps.gitPorcelain, deps.diag)
  assertGoalsValid(input.goals)
  const tiers = assertTiersValid(input.tiers)
  if (repos.specs.getBySlug(projectKey, input.slug)) {
    throw new SpecError('ERR_SPEC_DUPLICATE_SLUG', `slug 重复：${input.slug}`, {
      slug: input.slug,
    })
  }
  if (repos.docs.relPathTaken(input.docRelPath, projectKey)) {
    throw new SpecError(
      'ERR_SPEC_DUPLICATE_DOC_PATH',
      `文档路径已登记：${input.docRelPath}`,
      { docRelPath: input.docRelPath },
    )
  }
  // 挂链守卫（plugin-spec-roadmaps 1.13 校验门追加一门）：缺席 → MILESTONE_UNKNOWN；跨 project → PROJECT_MISMATCH
  if (input.milestoneId !== undefined) {
    assertMilestoneLinkable(repos, projectKey, input.milestoneId)
  }
  const ts = now()
  const id = generateId()
  const content = input.docContent ?? renderDefaultSpecDoc(input)
  return withTransaction(deps.db, () => {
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
    insertGoalTree(repos, generateId, id, input.goals, ts)
    repos.docs.upsert({
      specId: id,
      relPath: input.docRelPath,
      createdAt: ts,
      updatedAt: ts,
    })
    deps.writeSpecDoc(input.docRelPath, content, projectKey, input.cwd)
    return row
  })
}

// updateSpec：守卫族（可写态 / docRelPath 跨 spec 重复 / 改挂链守卫——createSpec 同径）→ 单事务更新。
export function updateSpecRow(
  deps: SpecWriteDeps,
  input: UpdateSpecInput,
): SpecRow {
  const { repos, now } = deps
  const projectKey = specProjectKeyOf(input.cwd, deps.gitPorcelain, deps.diag)
  const spec = locate(repos, projectKey, input.slug)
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
  if (input.milestoneId !== undefined && input.milestoneId !== null) {
    assertMilestoneLinkable(repos, projectKey, input.milestoneId)
  }
  const ts = now()
  return withTransaction(deps.db, () => {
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
    return locate(repos, projectKey, input.slug)
  })
}

export function replaceGoalsRows(
  deps: SpecWriteDeps,
  input: { cwd: string; slug: string; goals: GoalInput[] },
): SpecRow {
  const { repos, generateId, now } = deps
  const projectKey = specProjectKeyOf(input.cwd, deps.gitPorcelain, deps.diag)
  const spec = locate(repos, projectKey, input.slug)
  assertSpecWritable(spec)
  assertGoalsValid(input.goals)
  const ts = now()
  return withTransaction(deps.db, () => {
    repos.specs.deleteAcsBySpec(spec.id)
    repos.specs.deleteGoalsBySpec(spec.id)
    insertGoalTree(repos, generateId, spec.id, input.goals, ts)
    repos.specs.updateFields(spec.id, {}, ts)
    return locate(repos, projectKey, input.slug)
  })
}

export async function deleteSpecRows(
  deps: SpecWriteDeps,
  deleteDeps: SpecDeleteDeps,
  input: {
    projectKey: string
    slug: string
    mainRootKey: string
    cwd?: string
  },
): Promise<{ docRelPaths: readonly string[] }> {
  const { repos } = deps
  const { projectKey, slug, mainRootKey, cwd } = input
  const spec = locate(repos, projectKey, slug)
  assertSpecDeletable(spec)
  await assertNoContainerTaskCards(deleteDeps, mainRootKey, slug)
  // 提交前任务卡复查（任务 31——同守卫再查一次）：置于 BEGIN 之前而非事务体内——withTransaction
  // 同步窗口禁 await（bug 46f106c5）；复查后新卡入容器的残余窗口按 formal-verifier 建议明示接受。
  await assertNoContainerTaskCards(deleteDeps, mainRootKey, slug)
  const { docRelPaths } = withTransaction(deps.db, () => {
    // 事务内重查守卫（竞窗①，架构 §6.1 第 4 条）：现值仍在开放集才继续，否则同码抛错整体回滚。
    const current = repos.specs.getBySlug(projectKey, slug)
    if (current === undefined) {
      throw new SpecError(
        'ERR_SPEC_NOT_FOUND',
        `事务内重查：spec 行已消失：${slug}`,
        { slug },
      )
    }
    assertSpecDeletable(current)
    // 删除序（架构 §6.2）：子表先行（docs → acs → goals → specs）；transitions/reviews append-only 不进删除面。
    const doc = repos.docs.deleteBySpec(current.id)
    repos.specs.deleteAcsBySpec(current.id)
    repos.specs.deleteGoalsBySpec(current.id)
    repos.specs.deleteById(current.id)
    return { docRelPaths: doc?.relPath ? [doc.relPath] : [] }
  })
  removeDocsAfterCommit(deleteDeps, projectKey, slug, cwd ?? '', docRelPaths)
  return { docRelPaths }
}
