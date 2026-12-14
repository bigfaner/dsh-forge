// 官方服务缝窄面（task-loop 迁移批——镜像自 project ui/official-seams.ts 消费切片，
// 只保留六组件注册面所需的 ctx 窄面与槽名常量；Bug 台账 tab 等注册面留 project 包）。
// 服务面取法：官方服务 type-only import 官方包取真实类型（ISessions/IWorkspaces），
// 可降级服务 ctx.get / reflect.get 现查 + 消费点在场检查（AGENTS 1.6 检测永不缓存）；
// 槽名常量出自 @dsh-forge/lib-ui（本 bundle esbuild 内联——自含审计口径不变）。
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { IWorkspaces } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { ForgeWorkbenchBridge } from '@dsh-forge/lib-ui/workbench-service'
import type {
  KeyedSectionFaceOptions,
  SectionSlotsFace,
} from '@dsh-forge/lib-ui/keyed-section-component'
import {
  SIDEBAR_RIGHT_PANE_TAB_SLOT,
  SIDEBAR_RIGHT_PANE_TAB_TITLE_SLOT,
} from '@dsh-forge/lib-ui'
import type { ForgeMessageEventLike } from './event-node/forge-event-node.js'
import type { ForgeTasksRemoteContribution } from './remote.js'
import type { ForgeTasksNamespaceFace } from './tasks-rpc.js'
import type { LocaleServiceFace } from './locale.js'

export { SIDEBAR_RIGHT_PANE_TAB_SLOT, SIDEBAR_RIGHT_PANE_TAB_TITLE_SLOT }

export { asRecord } from '@dsh-forge/lib-util/as-record'

/** 官方会话头 utilities 带（list 槽 scope session——「右对齐会话 utilities 升序」，ui-conversation 槽面核销 2026-11：kind list / scope session / owner ConversationHeaderActionOwnerProps） */
export const SESSION_HEADER_UTILITIES_SLOT =
  'conversation.session.header.utilities'

export type SessionsServiceFace = Pick<ISessions, 'list'>

export type WorkspacesServiceFace = Pick<IWorkspaces, 'list'>

/** keyed section 注册面参数（单源 lib/ui——本包语义 pin：settled 返回 + task-loop 日志前缀） */
export const TASK_LOOP_KEYED_FACE_OPTIONS: KeyedSectionFaceOptions = {
  logPrefix: '[dsh-forge/task-loop]',
  injectReturnsSettled: true,
}

export interface UiWorkspaceOpenFace {
  openSession(target: string): void
}

export interface SidebarRightTabsFace {
  register(definition: {
    readonly id: string
    readonly kind: string
    readonly title: (address: string) => string
    readonly multiple?: boolean
    readonly patterns?: readonly string[]
    readonly canOpen?: (address: string) => boolean
    readonly guide?: readonly {
      readonly id: string
      readonly order: number
      readonly title: (address: string) => string
      readonly description?: () => string
    }[]
  }): () => void
}

export interface ForgeRemoteMountFace {
  readonly $mount?: (
    contribution: ForgeTasksRemoteContribution,
  ) => Promise<void>
}

export interface ForgeTasksFiberRemote {
  readonly namespaces?:
    | ReadonlyMap<string, { readonly service?: ForgeTasksNamespaceFace }>
    | Record<string, ForgeTasksNamespaceFace>
  readonly forgeTasks?: ForgeTasksNamespaceFace
}

/** inject 子 fiber ctx 窄面（sessions/workspaces/remote 具名服务属性——声明边内可读） */
export interface ClientFiberCtxFace {
  readonly remote?: ForgeTasksFiberRemote
  readonly sessions?: SessionsServiceFace
  readonly workspaces?: WorkspacesServiceFace
}

export interface ClientInjectFace {
  (
    deps: readonly string[],
    mixin: (
      fiberCtx: ClientFiberCtxFace | undefined,
    ) => (() => void) | undefined,
  ): (() => void) | undefined
}

export interface ForgeEventRegistration {
  readonly kind: string
  readonly match: (
    event: ForgeMessageEventLike,
  ) => { id: string; role: 'start' } | null
}

export interface UiConversationEventsFace {
  readonly events?: {
    readonly register?: (definition: ForgeEventRegistration) => void
  }
}

export interface ReflectServices {
  readonly sessions: SessionsServiceFace
  readonly workspaces: WorkspacesServiceFace
  readonly remote: ForgeRemoteMountFace
}

/** apply ctx 窄面（cordis Context 消费切片——get 解析注入服务 + reflect 反射读 + effect 级联） */
export interface OfficialSeamCtx {
  get?(name: 'sessions'): SessionsServiceFace | undefined
  get?(name: 'uiWorkspace'): UiWorkspaceOpenFace | undefined
  get?(name: 'sidebarRightTabs'): SidebarRightTabsFace | undefined
  get?(name: 'forgeWorkbench'): ForgeWorkbenchBridge | undefined
  effect?(factory: () => void, name?: string): void
  reflect?: {
    get<K extends keyof ReflectServices>(
      name: K,
      strict?: boolean,
    ): ReflectServices[K] | undefined
  }
  on?(event: 'internal/service', listener: (name: string) => void): () => void
  readonly uiConversation?: UiConversationEventsFace
}

/** client 组合插件 apply ctx 消费切片（官方惰性实例化服务缺席 = undefined fail-soft） */
export interface ClientApplyCtxFace extends OfficialSeamCtx {
  readonly slots?: SectionSlotsFace
  readonly remote?: ForgeRemoteMountFace
  readonly inject?: ClientInjectFace
  readonly locale?: LocaleServiceFace
}

/** reflect 只读反射（缺席/异常 = undefined——fail-soft） */
export function reflectGet<K extends keyof ReflectServices>(
  ctx: OfficialSeamCtx | undefined,
  name: K,
  strict = true,
): ReflectServices[K] | undefined {
  try {
    return ctx?.reflect?.get(name, strict)
  } catch {
    return undefined
  }
}
