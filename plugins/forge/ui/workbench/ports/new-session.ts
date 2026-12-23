import { activeSessionIdOf } from '@dsh-forge/lib-ui/active-session'
import type { Context } from '@deepseek-ai/cordis'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import { workbenchAnchorServices } from './project-anchor.js'
import type { NewSessionPort } from './workbench-faces.js'

function activeWorkspaceIdOf(): string | undefined {
  const services = workbenchAnchorServices()
  const sessionId = activeSessionIdOf(services.sessions?.list)
  if (sessionId === undefined) return undefined
  try {
    return services.workspaces?.list
      .getSnapshot()
      .items.find(
        (row) =>
          Array.isArray(row.sessionIds) && row.sessionIds.includes(sessionId),
      )?.workspaceId
  } catch {
    return undefined
  }
}

export function lazyNewSessionOf(
  ctx: Context,
  emit: (payload: Omit<DiagEventPayload, 'process'>) => void,
): NewSessionPort {
  return {
    newSession: async () => {
      const service = ctx.desktopWorkbenches
      if (service === undefined || typeof service.newSession !== 'function') {
        emit({
          event: 'forge-workbench.new-session-absent',
          level: 'warn',
          message:
            'desktopWorkbenches.newSession 缺席——台内新会话不可用（诚实降级）',
        })
        return
      }
      try {
        await service.newSession(activeWorkspaceIdOf())
      } catch (error) {
        emit({
          event: 'forge-workbench.new-session-failed',
          level: 'error',
          message: `台内新会话创建失败：${
            error instanceof Error ? error.message : String(error)
          }`,
        })
      }
    },
  }
}
