// 泳道列投影纯函数（D14 上提 lib 单源——列序 = contracts TASK_STATUSES 行序单源）。
import { TASK_STATUSES, type TaskStatus } from '@dsh-forge/lib-api/labels'
import type { TaskCard } from '@dsh-forge/lib-api/dto/forge'

/** 泳道列投影（AC3：七态行序——TASK_STATUSES 单源；0 计数列 = 空卡列，折叠归组件） */
export interface SwimColumn {
  readonly status: TaskStatus
  readonly cards: readonly TaskCard[]
}

export function swimColumnsOf(
  cards: readonly TaskCard[],
): readonly SwimColumn[] {
  return TASK_STATUSES.map((status) => ({
    status,
    cards: cards.filter((t) => t.taskStatus === status),
  }))
}
