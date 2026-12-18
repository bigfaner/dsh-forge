// 里程碑 AC × 所挂 Spec Goal AC 判据对齐纯函数（D4/D7）——规则单源在 lib（对应关系不落字段）。
import {
  alignCriterionAgainstSet,
  normalizeCriterion,
} from '@dsh-forge/lib-api/ac-match-rules'

export interface MilestoneAcAlignmentEntry {
  readonly criterion: string
  /** covered / uncovered / no-goal-acs（所挂 Spec 全无 Goal AC） */
  readonly status: 'covered' | 'uncovered' | 'no-goal-acs'
  readonly specSlug?: string
  readonly goalTitle?: string
}

export interface AlignmentTargetSpec {
  readonly slug: string
  readonly goals: readonly {
    readonly title: string
    readonly acs: readonly { readonly criterion: string }[]
  }[]
}

export interface AcEntryLike {
  readonly id: string
  readonly criterion: string
  readonly address?: string
}

export function hydrateMilestoneAcAddresses(
  milestoneAcs: readonly AcEntryLike[],
  roadmapAcs: readonly AcEntryLike[],
): AcEntryLike[] {
  const criteria = roadmapAcs.map((ac) => ac.criterion)
  return milestoneAcs.map((entry, index) => {
    if (entry.address !== undefined) return entry
    const aligned = alignCriterionAgainstSet(entry.criterion, criteria, index)
    if (aligned === null) return entry
    return { ...entry, address: roadmapAcs[aligned]!.id }
  })
}

export function alignMilestoneAcs(
  milestoneAcs: readonly { readonly criterion: string }[],
  linkedSpecs: readonly AlignmentTargetSpec[],
): MilestoneAcAlignmentEntry[] {
  const hasGoalAcs = linkedSpecs.some((spec) =>
    spec.goals.some((goal) => goal.acs.length > 0),
  )
  return milestoneAcs.map((entry, entryIndex) => {
    if (!hasGoalAcs) {
      return { criterion: entry.criterion, status: 'no-goal-acs' as const }
    }
    if (normalizeCriterion(entry.criterion) === '') {
      return { criterion: entry.criterion, status: 'uncovered' as const }
    }
    for (const spec of linkedSpecs) {
      const criteria = spec.goals.flatMap((goal) =>
        goal.acs.map((ac) => ac.criterion),
      )
      const aligned = alignCriterionAgainstSet(
        entry.criterion,
        criteria,
        entryIndex,
      )
      if (aligned === null) continue
      const goal = spec.goals.find((g) =>
        g.acs.some((ac) => ac.criterion === criteria[aligned]),
      )
      return {
        criterion: entry.criterion,
        status: 'covered' as const,
        specSlug: spec.slug,
        ...(goal !== undefined ? { goalTitle: goal.title } : {}),
      }
    }
    return { criterion: entry.criterion, status: 'uncovered' as const }
  })
}
