// task-loop 对话面注册面（1.13 自 @dsh-forge/project ui/conversation-views-face.ts 迁包——
// fix-13 判例：组件迁包而注册代码留壳 = 官方宿主 UI 静默缺失，注册面同批随迁）。
// ① dispatchTask 工具行（tool.call.toolview keyed 'dispatchTask'）② 事件折叠组三段
// （uiConversation.events.register ×2 + conversation.chat.node keyed 'forge-event-group'）。
// ③ worktree 切换闸标记（conversation.input.overlay）属 project 域——留 project 包不迁。
// uiConversation 缺席/定义注册被拒 = 事件组全跳 fail-soft（工具行不受影响）。
// bundle 自含纪律：官方 uiConversation 服务 = 结构同型镜像消费切片（official-seams 同型）。
import { ForgeDispatchToolRow } from './dispatch-tool-row/DispatchToolRow.js'
import { ForgeEventEntries } from './event-node/ForgeEventEntries.js'
import {
  FORGE_EVENT_NODE_KIND,
  FORGE_EVENT_NODE_SLOT,
  forgeEventGroupDefinition,
  forgeEventStreamDefinition,
  setForgeEventNodeDiag,
  type ForgeMessageEventLike,
} from './event-node/forge-event-node.js'
import { tapForgeProgressEvent } from './event-node/progress-log-tap.js'
import {
  registerKeyedSection,
  KEYED_SHADOW_PRIORITY,
  type SectionSlotsFace,
} from '@dsh-forge/lib-ui/keyed-section-component'
import type { Context } from '@deepseek-ai/cordis'
import {
  FORGE_TASK_LOOP_LOCALE_NS,
  TASK_LOOP_KEYED_FACE_OPTIONS,
  type UiConversationEventsFace,
} from './official-seams.js'

/** 官方 ui-tool 原子工具行 keyed 槽名（按 wire 工具名分发——未注册名走官方通用行 fallback） */
export const TOOL_CALL_TOOLVIEW_SLOT = 'tool.call.toolview'
/** dispatchTask 工具行 keyed 键（= 官方宿主 snake_case wire 注册名——ctx.tools.register 落
 * 座名官方归一 snake_case（1.18-a 判例同源），keyed 分发值 = 会话 tool.call wire 名；
 * camelCase 字面量 'dispatchTask' 在官方宿主永不命中——业务行静默落官方通用行，
 * fix-12 真机判例 2026-11-16：通用行呈现「dispatch_task · slug」实证键漂移） */
export const DISPATCH_TASK_TOOL_KEY = 'dispatch_task'

/** 注册面诊断（registered = 实际落座面；e2e/排障锚） */
export interface ConversationToolFacesDiagnostics {
  readonly registered: string[]
}

/**
 * task-loop 对话面注册（apply 编排）：① dispatchTask 工具行；② 事件折叠组三段
 * （stream 状态机[match 旁路 tap] + 组节点定义 + keyed body）。
 * 逐面 try/catch fail-soft（单面异常只降本面，console.warn 留痕不炸装配）。
 */
export function registerConversationToolFaces(
  ctx: Context | undefined,
  slots: SectionSlotsFace,
): ConversationToolFacesDiagnostics {
  const registered: string[] = []
  const face = (name: string, registerFace: () => void): void => {
    try {
      registerFace()
      registered.push(name)
    } catch (error) {
      console.warn(
        `[dsh-forge/task-loop] conversation tool face '${name}' registration failed——降级不注册`,
        error,
      )
    }
  }

  // ① dispatchTask 对话工具行（keyed 最小面：key = wire 工具名；locale = 行文案 NS）
  face(DISPATCH_TASK_TOOL_KEY, () => {
    if (
      registerKeyedSection(
        slots,
        {
          slot: TOOL_CALL_TOOLVIEW_SLOT,
          key: DISPATCH_TASK_TOOL_KEY,
          locale: FORGE_TASK_LOOP_LOCALE_NS,
          priority: KEYED_SHADOW_PRIORITY,
          component: ForgeDispatchToolRow,
        },
        TASK_LOOP_KEYED_FACE_OPTIONS,
      ) === undefined
    )
      throw new Error('slots face unavailable')
  })

  // ② 事件折叠组三段（fail-visible 诊断注入面——client 束豁免面 console.warn）。
  // keyed body = slots 缝，与 uiConversation 服务无依赖，apply 期一次登记；
  // stream 状态机注册经回放录取薄包装（match 纯观察旁路——fold 语义零改动）。
  // registered 诊断 = 定义注册落座事实；uiConversation 属性缺席 = 劣形宿主 fail-soft。
  try {
    setForgeEventNodeDiag((message) => console.warn(message))
    if (
      registerKeyedSection(
        slots,
        {
          slot: FORGE_EVENT_NODE_SLOT,
          key: FORGE_EVENT_NODE_KIND,
          locale: FORGE_TASK_LOOP_LOCALE_NS,
          priority: KEYED_SHADOW_PRIORITY,
          component: ForgeEventEntries,
        },
        TASK_LOOP_KEYED_FACE_OPTIONS,
      ) === undefined
    )
      throw new Error('slots face unavailable')
    const streamWithTap = {
      ...forgeEventStreamDefinition,
      match: (
        event: ForgeMessageEventLike,
      ): { id: string; role: 'start' } | null => {
        tapForgeProgressEvent(event)
        return forgeEventStreamDefinition.match(event)
      },
    }
    const events = (
      ctx?.get('uiConversation') as UiConversationEventsFace | undefined
    )?.events
    if (events?.register === undefined) {
      throw new Error(
        'ctx.uiConversation.events.register absent（静态边缺席 = 劣形宿主 fail-soft）',
      )
    }
    events.register(streamWithTap)
    events.register(forgeEventGroupDefinition)
    registered.push(FORGE_EVENT_NODE_KIND)
  } catch (error) {
    console.warn(
      `[dsh-forge/task-loop] conversation tool face '${FORGE_EVENT_NODE_KIND}' registration failed——降级不注册`,
      error,
    )
  }

  return { registered }
}
