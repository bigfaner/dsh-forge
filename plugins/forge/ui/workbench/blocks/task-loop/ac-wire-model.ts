// AC 连线视图对齐投影（forge 工作台连线面）：规则单源在 lib ac-match-rules，本模块只做跨集合组合——前缀禁用按任务判据集判（规则④任务级），目标 = 全 Spec Goal AC 平铺集。
import {
  alignSettledCriterion,
  hasProperPrefixPair,
  normalizeCriterion,
} from '@dsh-forge/lib-api/ac-match-rules'

export interface AcWireGoalInput {
  readonly goalKey: string
  readonly label: string
  readonly name: string
  readonly acs: readonly {
    readonly acKey: string
    readonly criterion: string
  }[]
}

export interface AcWireTaskInput {
  readonly taskKey: string
  readonly criteria: readonly string[]
}

export interface AcWireAcRow {
  readonly acKey: string
  readonly criterion: string
  /** 承载该 AC 的任务键（去重保序——「×N 承载」计数 = 本清单长度） */
  readonly carrierTaskKeys: readonly string[]
}

export interface AcWireGoalPlan {
  readonly goalKey: string
  readonly label: string
  readonly name: string
  readonly acs: readonly AcWireAcRow[]
}

export interface AcWireTaskPlan {
  readonly taskKey: string
  /** false = 该任务全部判据都未对齐到任何 Goal AC（「不可对齐」徽标） */
  readonly aligned: boolean
}

export interface AcWireEdge {
  readonly acKey: string
  readonly taskKey: string
}

export interface AcWirePlan {
  readonly goals: readonly AcWireGoalPlan[]
  readonly tasks: readonly AcWireTaskPlan[]
  readonly edges: readonly AcWireEdge[]
}

interface FlatAc {
  readonly acKey: string
  readonly criterion: string
}

export function planAcWires( // 规则④：任务判据集互为真前缀 → 只走精确相等；目标集 = Goal AC 平铺
  goals: readonly AcWireGoalInput[],
  tasks: readonly AcWireTaskInput[],
): AcWirePlan {
  const flat: FlatAc[] = goals.flatMap((goal) =>
    goal.acs.map((ac) => ({ acKey: ac.acKey, criterion: ac.criterion })),
  )
  const flatCriteria = flat.map((ac) => ac.criterion)
  const carriers = new Map<string, Set<string>>()
  const edges: AcWireEdge[] = []
  const taskPlans = tasks.map((task) => {
    const allowPrefix = !hasProperPrefixPair(task.criteria)
    let aligned = false
    task.criteria.forEach((criterion, itemIndex) => {
      if (normalizeCriterion(criterion) === '') return
      const hit = alignSettledCriterion(criterion, flatCriteria, itemIndex, {
        allowPrefix,
      })
      if (hit === null) return
      aligned = true
      const acKey = flat[hit]!.acKey
      let set = carriers.get(acKey)
      if (set === undefined) {
        set = new Set()
        carriers.set(acKey, set)
      }
      if (!set.has(task.taskKey)) {
        set.add(task.taskKey)
        edges.push({ acKey, taskKey: task.taskKey })
      }
    })
    return { taskKey: task.taskKey, aligned }
  })
  const goalPlans = goals.map((goal) => ({
    goalKey: goal.goalKey,
    label: goal.label,
    name: goal.name,
    acs: goal.acs.map((ac) => ({
      acKey: ac.acKey,
      criterion: ac.criterion,
      carrierTaskKeys: [...(carriers.get(ac.acKey) ?? [])],
    })),
  }))
  return { goals: goalPlans, tasks: taskPlans, edges }
}
