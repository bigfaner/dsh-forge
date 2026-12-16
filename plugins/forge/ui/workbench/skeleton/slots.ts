// 骨架层类型单源：五插槽、宿主四元组属性、注册形状（宿主事实核销探针 desktop-workbench-mechanics §2/§3）。
import type { ComponentType, ReactNode } from 'react'

export const FORGE_WORKBENCH_TITLE = 'Forge'

export const WORKBENCH_SLOT_KEYS = [
  'header',
  'main',
  'pageViews',
  'session',
  'overlay',
] as const

export type WorkbenchSlotKey = (typeof WORKBENCH_SLOT_KEYS)[number]

export type WorkbenchSlots = Record<WorkbenchSlotKey, ReactNode>

export interface ForgeWorkbenchRegistration {
  readonly title: string
  readonly customFrame: boolean
  readonly headerLayout: 'default' | 'compact'
}

export interface ForgeWorkbenchServiceFace {
  register(
    registration: ForgeWorkbenchRegistration,
    component: ComponentType<ForgeWorkbenchProps>,
  ): () => void
}

export interface ForgeWorkbenchEntryFace {
  readonly id: string
}

export interface ForgeWorkbenchProps {
  readonly service: ForgeWorkbenchServiceFace
  readonly entry: ForgeWorkbenchEntryFace
  readonly active: boolean
  readonly conversation: ReactNode
}
