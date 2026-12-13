// chip-restore 重建缝消费的官方面切片（M11 官方服务取法改造——结构同型镜像退役）：
// 官方服务一律 type-only import 官方包取真实类型（ISessions/IConversation/SessionInput/
// InsertReferenceRequest），零本地镜像。事件名常量保持 lib-ui 单源再导出。
import type { Context } from '@deepseek-ai/cordis'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type {
  IConversation,
  InsertReferenceRequest,
  SessionInput,
  SessionInputResolver,
} from '@deepseek-ai/dsh-client-ui-conversation/client'

/** composer 输入 facade（官方 SessionInput——draft 缝 + 提交 + 聚焦 + state 快照店） */
export type ComposerInputFace = SessionInput

/** 会话/输入面消费切片（官方 IConversation 消费投影——input.for 会话寻址面） */
export type ReferenceConversation = Pick<IConversation, 'input'>

/** 引用插入依赖（会话寻址 + 输入面 + scoped 事件发射——测试注入面） */
export interface ReferenceInsertServices {
  readonly sessions: Pick<ISessions, 'binding'>
  readonly conversation: {
    readonly input: Pick<SessionInputResolver, 'for'>
  }
  /** scoped 事件发射（官方 Context.bail 切片——'slash/input-insert-reference'） */
  readonly bail: (
    actx: Context,
    name: typeof SLASH_INPUT_INSERT_REFERENCE_EVENT,
    payload: InsertReferenceRequest,
  ) => true | undefined
}

/** 官方 scoped 引用插入事件名（单源在 lib-ui plugin-events——本文件对 chip-restore 既有消费面保持再导出） */
import { SLASH_INPUT_INSERT_REFERENCE_EVENT } from '@dsh-forge/lib-ui/plugin-events'
export { SLASH_INPUT_INSERT_REFERENCE_EVENT }
