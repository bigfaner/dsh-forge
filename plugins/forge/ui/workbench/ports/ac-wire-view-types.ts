import type { ReactNode } from 'react'
import type { TaskStatus } from '@dsh-forge/lib-api/labels'

export type AcWireVariant = 'detail' | 'modal'

export interface AcWireGoalView {
  readonly goalKey: string
  readonly label: string
  readonly name: string
  readonly acs: readonly {
    readonly acKey: string
    readonly criterion: string
  }[]
  readonly defaultCollapsed?: boolean
}

export interface AcWireTaskView {
  readonly taskKey: string
  readonly localId: string
  readonly title: string
  readonly status: TaskStatus
  readonly criteria: readonly string[]
  readonly sessionIds: readonly string[]
}

export type GoalTaskView = 'wires' | 'dag' | 'swimlane'

export type OpenTaskCallback = (taskKey: string) => void
export type TaskViewBuilder = (openTask: OpenTaskCallback) => ReactNode

/** 任务详情按需 detail 取数面（装配期零 detail——展开/弹窗时调用；失败 = undefined 回落 list 行视图）。 */
export type TaskDetailLoader = (
  taskId: string,
) => Promise<AcWireTaskView | undefined>
