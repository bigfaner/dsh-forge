import type { ComponentType, ReactNode } from 'react'

export const FORGE_WORKBENCH_TITLE = 'Forge'

export const WORKBENCH_SLOT_KEYS = [
  'header',
  'main',
  'pageViews',
  'overlay',
] as const

export type WorkbenchSlotKey = (typeof WORKBENCH_SLOT_KEYS)[number]

export type WorkbenchSlots = Record<WorkbenchSlotKey, ReactNode>

export interface WorkbenchRegistrationLayout {
  readonly businessSide?: 'left' | 'right'
  readonly businessWidth?: number
}

export interface ForgeWorkbenchRegistration {
  readonly title: string
  readonly headerLayout: 'default' | 'compact'
  readonly layout?: WorkbenchRegistrationLayout
}

export interface ForgeWorkbenchServiceFace {
  register(
    registration: ForgeWorkbenchRegistration,
    component: ComponentType<ForgeWorkbenchProps>,
  ): () => void
  newSession?(workspaceId?: string): Promise<string>
}

export interface ForgeWorkbenchEntryFace {
  readonly id: string
}

// 标准分栏宿主只传 { service, entry }（client.js:3243）；active 缺省 = 挂载即可见面板（宿主以 hidden 切换其他条目）；active 由必传改可选（行为变化）：标准分栏宿主不再下发激活布尔——面板以挂载即见语义承接，旧整页自绘形态才传 active。
export interface ForgeWorkbenchProps {
  readonly service: ForgeWorkbenchServiceFace
  readonly entry: ForgeWorkbenchEntryFace
  readonly active?: boolean
}
