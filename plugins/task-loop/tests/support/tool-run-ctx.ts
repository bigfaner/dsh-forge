import { agentStubOf } from './assembly-ctx.js'
import type { TaskToolExecFace } from '../../host/tools/faces.js'

export function toolRunCtx(o: {
  readonly sessionId?: string
  readonly cwd?: string
}): TaskToolExecFace {
  if (o.sessionId === undefined && o.cwd === undefined) return {}
  const agent = agentStubOf({
    id: o.sessionId ?? '',
    ...(o.cwd !== undefined ? { cwd: o.cwd } : {}),
  })
  return {
    ...(o.sessionId !== undefined ? { sessionId: o.sessionId } : {}),
    agent,
  }
}
