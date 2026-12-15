import type { WorkbenchBlockSpec, WorkbenchPhase } from '../layout/index.js'

export interface MainRegionProps {
  readonly phase?: WorkbenchPhase
  readonly stateMessage?: string
  readonly onRetry?: () => void
}

export const MAIN_REGION_BLOCKS: readonly WorkbenchBlockSpec[] = [
  {},
  {},
  {},
  {},
]
