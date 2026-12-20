// 会话读取接口与官方适配（audit-efficiency 2.2）：读面依赖参数消费 SessionReaderFace——正式装配由组合根注入官方实现、集成测试在测试侧组合根注入接口级替身；错误码定谳（官方 0.2.2-rc.5 src/config.ts）缺席 = SESSION_QUERY_SESSION_NOT_FOUND、其余持久化/回放失败族归 read-failed 并携带消息；官方包 type-only import（运行时不引 session-query，读面结构 pin 放行面）。
import { HarnessError } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import type {
  SessionLogSnapshot,
  SessionQueryEngine,
  SessionQueryErrorCode,
} from '@deepseek-ai/dsh-session-query'

export type SessionReadOutcome =
  | { readonly status: 'ok'; readonly snapshot: SessionLogSnapshot }
  | { readonly status: 'not-found'; readonly sessionId: string }
  | {
      readonly status: 'read-failed'
      readonly sessionId: string
      readonly reason: string
    }

export interface SessionReaderFace {
  readSessionById(sessionId: string): Promise<SessionReadOutcome>
}

const SESSION_NOT_FOUND_CODE: SessionQueryErrorCode =
  'SESSION_QUERY_SESSION_NOT_FOUND'

export function sessionReaderOf(
  engine: Pick<SessionQueryEngine, 'readSession'>,
): SessionReaderFace {
  return {
    async readSessionById(sessionId) {
      try {
        return {
          status: 'ok',
          snapshot: await engine.readSession(SessionId(sessionId)),
        }
      } catch (cause) {
        if (
          cause instanceof HarnessError &&
          cause.code === SESSION_NOT_FOUND_CODE
        ) {
          return { status: 'not-found', sessionId }
        }
        return {
          status: 'read-failed',
          sessionId,
          reason: cause instanceof Error ? cause.message : String(cause),
        }
      }
    },
  }
}
