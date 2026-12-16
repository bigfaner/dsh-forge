import type {
  ISessions,
  SessionTarget,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type { UiWorkspace } from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

export interface SessionSummary {
  readonly title: string
  readonly ended: boolean
}

export interface SessionSummaryPort {
  summaryOf(sessionId: string): SessionSummary | undefined
}

export function officialSessionSummary(
  sessions: Pick<ISessions, 'list'> | undefined,
): SessionSummaryPort | undefined {
  if (
    sessions === undefined ||
    typeof sessions.list.getSnapshot !== 'function'
  ) {
    return undefined
  }
  return {
    summaryOf: (sessionId) => {
      const row = sessions.list.getSnapshot().byId[sessionId as SessionId]
      if (row === undefined) return undefined
      return { title: row.displayTitle, ended: !row.running }
    },
  }
}

export interface OpenSessionPort {
  openSession(sessionId: string): void
}

export function officialSessionOpen(
  uiWorkspace: Pick<UiWorkspace, 'openSession'> | undefined,
): OpenSessionPort | undefined {
  if (
    uiWorkspace === undefined ||
    typeof uiWorkspace.openSession !== 'function'
  ) {
    return undefined
  }
  return {
    openSession: (sessionId) => {
      uiWorkspace.openSession(sessionId as SessionTarget)
    },
  }
}
