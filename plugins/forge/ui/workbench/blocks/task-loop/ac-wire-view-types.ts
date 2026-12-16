// AC 连线视图视图模型类型（组件 props 面——cards 与 view 共享，避免互相 import 成环）。
import type { TaskStatus } from '@dsh-forge/lib-api/labels'

export interface AcWireGoalView {
  readonly goalKey: string
  readonly label: string
  readonly name: string
  readonly acs: readonly {
    readonly acKey: string
    readonly criterion: string
  }[]
}

export interface AcWireTaskView {
  readonly taskKey: string
  readonly localId: string
  readonly title: string
  readonly status: TaskStatus
  readonly criteria: readonly string[]
  readonly sessionIds: readonly string[]
}
