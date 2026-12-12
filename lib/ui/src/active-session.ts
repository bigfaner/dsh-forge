import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'

// 活跃会话解析单源：主视图在留行（retainedBy.mainView > 0）即当前会话正本；缺席/异常 = undefined。
export function activeSessionIdOf(
  list: ISessions['list'] | undefined,
): string | undefined {
  if (list === undefined) return undefined
  try {
    for (const row of Object.values(list.getSnapshot().byId)) {
      if (row.id !== '' && (row.retainedBy.mainView ?? 0) > 0) return row.id
    }
  } catch {
    return undefined
  }
  return undefined
}
