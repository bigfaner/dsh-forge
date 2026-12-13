// spec 行读侧水化（service 拆分）：父链追溯 + 文档登记水化 + 挂链水化 + Goal 树插写。
import { normalizeTiers } from '@dsh-forge/lib-api/delivery-tiers'
import type { SpecRow } from '../../db/row-types.js'
import { SpecError } from './errors.js'
import type {
  ForgeSpecsService,
  GoalInput,
  SpecAnchorSnapshot,
  SpecVerbDeps,
} from './service.js'

type SpecRepos = SpecVerbDeps['repos']

export function withNormalizedTiers(row: SpecRow): SpecRow {
  return { ...row, tiers: normalizeTiers(row.tiers) }
}

export function locate(
  repos: SpecRepos,
  projectKey: string,
  slug: string,
): SpecRow {
  const spec = repos.specs.getBySlug(projectKey, slug)
  if (!spec) {
    throw new SpecError('ERR_SPEC_NOT_FOUND', `spec 不存在：${slug}`, {
      slug,
    })
  }
  return withNormalizedTiers(spec)
}

// Goal/AC 两级树插写（createSpec 与 replaceGoals 删插同事务共用流水；查无 spec = typed NOT_FOUND 由 locate 单点承担）
export function insertGoalTree(
  repos: SpecRepos,
  generateId: () => string,
  specId: string,
  goals: readonly GoalInput[],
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

// 父链追溯 + 文档登记水化（cwd 动词与纯键通道共用流水）
export function hydrateChain(
  repos: SpecRepos,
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

// 挂链水化：roadmap 标题随 milestone 的 roadmapId 取；行缺失属库内数据不一致——按独立 Spec 呈现。
export function milestoneOf(
  repos: SpecRepos,
  spec: SpecRow,
): SpecAnchorSnapshot['milestone'] {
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
