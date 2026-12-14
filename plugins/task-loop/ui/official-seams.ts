// 官方服务缝窄面（task-loop 迁移批）：官方服务消费面 = 官方包类型 Pick 投影 / 消费切片
// （AGENTS §1.12 零手写 ctx 镜像；可降级服务 ctx.get 现查——AGENTS 1.6）；槽名出自 lib-ui。
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { IWorkspaces } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type {
  LocaleDict,
  Translate,
} from '@deepseek-ai/dsh-client-locale/client'
import type { KeyedSectionFaceOptions } from '@dsh-forge/lib-ui/keyed-section-component'
import {
  SIDEBAR_RIGHT_PANE_TAB_SLOT,
  SIDEBAR_RIGHT_PANE_TAB_TITLE_SLOT,
} from '@dsh-forge/lib-ui'
import type { ForgeMessageEventLike } from './event-node/forge-event-node.js'
import type { TYPERT_REMOTE } from '../dist/typert.remote-client.js'
import type { ForgeTasksNamespaceFace } from './tasks-rpc.js'

export { SIDEBAR_RIGHT_PANE_TAB_SLOT, SIDEBAR_RIGHT_PANE_TAB_TITLE_SLOT }

/** 官方会话头 utilities 带（list 槽 scope session——「右对齐会话 utilities 升序」，ui-conversation 槽面核销 2026-11：kind list / scope session / owner ConversationHeaderActionOwnerProps） */
export const SESSION_HEADER_UTILITIES_SLOT =
  'conversation.session.header.utilities'

export type SessionsServiceFace = Pick<ISessions, 'list'>

export type WorkspacesServiceFace = Pick<IWorkspaces, 'list'>

/** 官方 locale 服务消费投影（官方 LocaleRuntime 消费子集——knowledge 同型先例） */
export interface LocaleServiceFace {
  register(ns: string, locale: string, dict: LocaleDict): () => void
  bind(ns: string): Translate
}

/** keyed section 注册面参数（单源 lib/ui——本包语义 pin：settled 返回 + task-loop 日志前缀） */
export const TASK_LOOP_KEYED_FACE_OPTIONS: KeyedSectionFaceOptions = {
  logPrefix: '[dsh-forge/task-loop]',
  injectReturnsSettled: true,
}

/** task-loop 插件侧词典登记键（与 project 'dsh-forge.project' NS 分立——各 bundle 各持 NS） */
export const FORGE_TASK_LOOP_LOCALE_NS = 'dsh-forge.task-loop'

/** 插件侧词典（迁移面词条归集单源——dispatchTask 工具行族；概览页型 + guide 入口卡） */
export const FORGE_TASK_LOOP_LOCALE_DICTS = {
  zh: {
    // dispatchTask 对话工具行（toolview 行内 t 座——文案对齐官方通用行用词）
    'tool.dispatchTask.title': '工具调用',
    'tool.dispatchTask.preparing': '正在准备调用',
    'tool.dispatchTask.running': '运行中',
    'tool.dispatchTask.failed': '失败',
    'tool.dispatchTask.input': '输入',
    'tool.dispatchTask.output': '输出',
    'tool.dispatchTask.inspect': '查看',
    // 概览 dock tab（页型标题 + guide 入口卡描述——提案/feature 子块已摘，任务域接管）
    'tab.overview': '任务概览',
    'guide.overview.desc': '任务与文档——任务环接管工作台',
  },
  en: {
    'tool.dispatchTask.title': 'Tool call',
    'tool.dispatchTask.preparing': 'Preparing call',
    'tool.dispatchTask.running': 'Running',
    'tool.dispatchTask.failed': 'Failed',
    'tool.dispatchTask.input': 'Input',
    'tool.dispatchTask.output': 'Output',
    'tool.dispatchTask.inspect': 'Inspect',
    'tab.overview': 'Task Overview',
    'guide.overview.desc': 'Tasks and docs — task-loop workbench',
  },
} as const

export interface ForgeRemoteMountFace {
  readonly $mount?: (contribution: typeof TYPERT_REMOTE) => Promise<void>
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

/** 官方 uiConversation 服务消费切片（events.register 注册正门——窄切片消费） */
export interface UiConversationEventsFace {
  readonly events?: {
    readonly register?: (definition: ForgeEventRegistration) => void
  }
}
