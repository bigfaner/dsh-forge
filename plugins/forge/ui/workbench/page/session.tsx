import type { ReactElement, ReactNode } from 'react'
import { EmptyState } from '@dsh-forge/lib-ui'

export interface SessionSlotProps {
  readonly conversation: ReactNode
}

export function SessionSlotSegment(props: SessionSlotProps): ReactElement {
  if (props.conversation !== null) {
    return <>{props.conversation}</>
  }
  return (
    <div data-dswf-session-guide="">
      <EmptyState
        title="暂无会话"
        description="依赖会话的功能将在创建会话后可用"
      />
    </div>
  )
}
