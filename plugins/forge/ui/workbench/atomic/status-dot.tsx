import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ReactNode } from 'react'
import { dotStateOf, type WorkbenchStatusTone } from './status-tone.js'

export function StatusDot({
  status,
}: {
  readonly status: WorkbenchStatusTone
}): ReactNode {
  return (
    <StateDot state={dotStateOf(status)} size={8} className="dswf-status-dot" />
  )
}
