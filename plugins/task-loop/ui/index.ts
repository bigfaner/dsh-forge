// @dsh-forge/task-loop client UI 出口（1.13 六组件迁批落位——ui-slots.md §② 六组件×缝
// 映射正本）：装配 = apply 插件面（官方 client-modules classic script 装载正门——
// module.exports 本身须为含 apply 的 cordis 插件面，esbuild CJS namespace 丢 inject
// 声明 → default 导出走 unwrapExports，expert-squad 实证配方）。
//
// 六组件映射（迁后注册面全归本包——fix-13 判例：组件迁包而注册代码留壳 = 官方宿主 UI
// 静默缺失；壳 plugin.ts 零 task-loop 六键注册行残留[机检 = tests/ui/ui-machine-checks]）：
//   ① DispatchToolRow       → tool.call.toolview keyed 'dispatchTask'（conversation-views-face）
//   ② ForgeEventEntries     → uiConversation.events ×2 + conversation.chat.node keyed
//                             'forge-event-group' 三段（conversation-views-face）
//   ③ DispatchEventsPanel   → conversation.session.header.utilities list（改缝注册——
//                             壳 ShellHost overlay 直挂退役；dispatch-events-face）
//   ④ 概览 dock tab         → sidebarRightTabs 类型 + sidebar.right.pane.tab keyed 概览键
//                             （双形态注册切换 + 主指标 AC 核销进度；dock-tabs-face）
//   ⑤ tasks-changed 订阅    → forgeTasks follow 流 + 快照镜像（tasks-hub——50ms 合并窗
//                             latest-wins 判例沿用；降级终态 = 静默重取）
//   ⑥ forge:tasks/* 读通道  → forgeTasks Typert namespace 快照方法族（tasks-rpc——键名
//                             沿用、transport 改型；./remote 生成工件锁两半形状）
//
// inject 声明（官方同型先例——slots 为槽注册唯一必需服务；uiConversation 静态边 =
// entry fiber 依赖表 Loader 级等待 + 后到补激活[bug 2dde7c9e 候选 A 配方]；'remote' 边
// 主面不消费——namespace 边由 apply 期 ctx.inject 子 fiber 声明，主插件声明 = 等待自身
// apply 产物自锁死锁，project w33 真机实证；sessions/uiWorkspace/sidebarRightTabs 消费
// 点现查不经静态边——官方服务惰性实例化，apply 点 undefined 闭包缓存判例 fba7913c）。
// fix-5（bug d731b785）：locale 入 inject 名单——官方缝声明边（knowledge fix-9 同型判例：
// 缺声明 = apply 期 cannot get property "locale" without inject → 注册链中断）；缺席
// fail-soft 不阻断（label 回退 NS 键名）。
import { registerConversationToolFaces } from './conversation-views-face.js'
import { registerDockTabsFace } from './dock-tabs-face.js'
import { registerDispatchEventsFace } from './dispatch-events-face.js'
import type { Context, Effect } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { SectionSlotsFace } from '@dsh-forge/lib-ui/keyed-section-component'
import {
  FORGE_TASK_LOOP_LOCALE_DICTS,
  FORGE_TASK_LOOP_LOCALE_NS,
  type ClientFiberCtxFace,
  type ForgeRemoteMountFace,
  type LocaleServiceFace,
} from './official-seams.js'
import { TYPERT_REMOTE as FORGE_TASKS_REMOTE_CONTRIBUTION } from '../dist/typert.remote-client.js'
import { installForgeTasksFace } from './tasks-rpc.js'
import { installSelfAnchorFiber } from './self-anchor.js'
import {
  forgeFaceOf,
  installForgeRemoteFace,
  markForgeRemoteMountSettled,
} from './rpc.js'
import { ScheduleChip } from './schedule-chip.js'
import type { ForgeTasksNamespaceFace } from './tasks-rpc.js'

/** client 组合插件面（官方宿主 apply 消费形态——ctx 为官方 cordis Context） */
export interface TaskLoopClientPlugin {
  inject: readonly string[]
  apply: (ctx: Context) => void
}

/** 官方 ctx.remote 窄形（fiber ctx——forgeTasks namespace 归一取法：Map → 对象 → 顶层） */
function forgeTasksFaceFromFiber(
  fiberCtx: ClientFiberCtxFace | Context | undefined,
): ForgeTasksNamespaceFace | undefined {
  const remote = (fiberCtx as ClientFiberCtxFace | undefined)?.remote
  if (remote === undefined || remote === null || typeof remote !== 'object')
    return undefined
  const namespaces = remote.namespaces
  if (namespaces instanceof Map) {
    const service = namespaces.get('forgeTasks')?.service
    return typeof service === 'object' && service !== null ? service : undefined
  }
  const recordNamespaces = namespaces as
    | Record<string, ForgeTasksNamespaceFace>
    | undefined
  if (recordNamespaces !== undefined && recordNamespaces !== null) {
    const ns = recordNamespaces['forgeTasks']
    return typeof ns === 'object' && ns !== null ? ns : undefined
  }
  const ns = remote.forgeTasks
  return typeof ns === 'object' && ns !== null ? ns : undefined
}

export const taskLoopClient: TaskLoopClientPlugin = {
  inject: ['slots', 'remote', 'uiConversation', 'locale'],
  apply(ctx: Context): void {
    const slots = ctx.get('slots') as SectionSlotsFace | undefined
    if (slots === undefined || typeof slots.inject !== 'function') {
      // 官方 slots 面缺席（宿主形状漂移）——fail-soft：UI 静默缺失优于 boot 崩溃。
      console.warn(
        '[dsh-forge/task-loop] ctx.slots.inject absent; ui faces not mounted',
      )
      return
    }
    // forgeTasks Typert namespace 解析缝（apply 期 ctx.inject 子 fiber——官方 client-ui-forge
    // mount.ts:339 同型：子 fiber 停驻至 host 半 namespace 服务在场后激活；remote 缺席宿主
    // = 缝不安装，调用期诚实降级[投影快照单源 + 静默重取]）。
    // fix-6（bug b0569de6）：$mount 前置挂载段——project 正典配方承袭（project ui/index.ts
    // $mount 段）：generator 产 forgeTasks 贡献（dist/typert.remote-client.js 投影）经
    // remote.$mount 进调用方 fiber，gateway client 半 namespace 才物化，下方子 fiber 停驻
    // 至 namespace 在场后激活——注册先于首个探测（bug 253b8265 同族判据），unmount 撤回随
    // 包 fiber 生命周期级联，mount 重试 = promise settle 事件驱动（零固定短窗）。mount
    // settle 三分支各发布一次页内终态锚（fix-2 竞速分类钉——rpc.ts 键注）。
    try {
      const remote = ctx.get('remote') as ForgeRemoteMountFace | undefined
      if (remote !== undefined && typeof remote.$mount === 'function') {
        void Promise.resolve(remote.$mount(FORGE_TASKS_REMOTE_CONTRIBUTION))
          .then(() => {
            markForgeRemoteMountSettled()
            console.info(
              '[dsh-forge/task-loop] forgeTasks remote contribution mounted',
            )
          })
          .catch((error) => {
            markForgeRemoteMountSettled()
            console.warn(
              '[dsh-forge/task-loop] forgeTasks remote contribution mount failed——调用期诚实降级',
              error,
            )
          })
      } else {
        markForgeRemoteMountSettled()
        console.warn(
          '[dsh-forge/task-loop] ctx.remote.$mount absent——forgeTasks 贡献不挂载（诚实降级）',
        )
      }
    } catch (error) {
      markForgeRemoteMountSettled()
      console.warn(
        '[dsh-forge/task-loop] forgeTasks remote mount seam failed——调用期诚实降级',
        error,
      )
    }
    try {
      const injectFn = ctx.inject
      if (typeof injectFn === 'function') {
        injectFn.call(ctx, ['remote', 'remote.forgeTasks'], (fiberCtx) => {
          installForgeTasksFace(
            () => forgeTasksFaceFromFiber(fiberCtx),
            (line) => console.warn(`[dsh-forge/task-loop] ${line}`),
          )
          // dock tab 族数据通道解析缝（必选族 + 可选族归一——forgeTasks 自供族入归一面、
          // 在场并入缺席不门控；docs tab 等消费面缺席族 = 调用期 typed 降级）。
          installForgeRemoteFace(
            () => forgeFaceOf(fiberCtx),
            (line) => console.warn(`[dsh-forge/task-loop] ${line}`),
          )
          return undefined
        })
        // 概览自解析缝正门（sessions/workspaces 具名服务边——project 正典同型：跨 realm
        // reflect 拿不到顶层实现形态下，reflect 回退恒 undefined → self-anchor 恒未解析；
        // 子 fiber 激活即装持有位，消费点双通道现查（self-anchor.ts 收口）。缺席宿主 =
        // 子 fiber 停驻，reflect 回退语义不变）。
        injectFn.call(ctx, ['sessions', 'workspaces'], (fiberCtx) => {
          installSelfAnchorFiber(fiberCtx)
          return undefined
        })
      } else {
        console.warn(
          '[dsh-forge/task-loop] ctx.inject absent——forgeTasks remote face fiber 不开（诚实降级）',
        )
      }
    } catch (error) {
      console.warn(
        '[dsh-forge/task-loop] forgeTasks remote face install failed——调用期诚实降级',
        error,
      )
    }
    // 缺席 = label 回退 NS 键名呈现，注册面不阻断）。
    try {
      const locale = ctx.get('locale') as LocaleServiceFace | undefined
      if (
        locale !== undefined &&
        typeof locale.register === 'function' &&
        typeof locale.bind === 'function'
      ) {
        // disposer 经 ctx.effect 承接（官方 dsh-client-locale 自用同型）——裸调丢弃
        // disposer = fiber reload 重跑 apply 时旧登记残留，恒抛 already has locale。
        const register = (): Effect => {
          for (const [dictLocale, dict] of Object.entries(
            FORGE_TASK_LOOP_LOCALE_DICTS,
          )) {
            locale.register(FORGE_TASK_LOOP_LOCALE_NS, dictLocale, dict)
          }
          return (function* () {})()
        }
        const effect = ctx.effect
        if (typeof effect === 'function') effect.call(ctx, register)
        else register()
      } else {
        console.warn(
          '[dsh-forge/task-loop] ctx.locale absent; labels fall back to ns keys',
        )
      }
    } catch (error) {
      console.warn(
        '[dsh-forge/task-loop] locale dict registration failed——label 回退呈现',
        error,
      )
    }
    // Schedule 进度钮注册（forge-schedule-chain-edit-and-chip——design/ui.md §六）：
    // conversation.input.left 列表槽（官方 dsh-client-ui-conversation 声明，kind list，
    // scope session），id `@dsh-forge/task-loop`（≠ spec 的注册 id）、order: 1（官方 list
    // 槽 order 升序、缺省 0——SpecChip 未声明 order = 0，order:1 即稳定落其右）。inject
    // 闭包返回空记录——ScheduleChip 零动作零回调（对比 SpecChip 的 onExit/remote.commands）；
    // 投影读取走渲染器标准 kit useProjection，不占 inject 名额，故客户端 inject 名单不扩。
    try {
      if (typeof slots.register === 'function') {
        slots.inject('conversation.input.left', () => {
          const disposer = slots.register!(
            {
              name: 'conversation.input.left',
              id: '@dsh-forge/task-loop',
              order: 1,
              inject: () => ({}),
            },
            ScheduleChip,
          )
          return typeof disposer === 'function' ? disposer : undefined
        })
        console.info(
          '[dsh-forge/task-loop] schedule chip registered into conversation.input.left',
        )
      } else {
        console.warn(
          '[dsh-forge/task-loop] ctx.slots.register absent; schedule chip not mounted',
        )
      }
    } catch (error) {
      console.warn(
        '[dsh-forge/task-loop] schedule chip registration interrupted——诚实降级',
        error,
      )
    }
    // ①② 对话面（dispatchTask 工具行 + 事件折叠组三段）。
    try {
      const toolFaces = registerConversationToolFaces(ctx, slots)
      console.info(
        `[dsh-forge/task-loop] conversation tool faces registered=[${toolFaces.registered.join(', ')}]`,
      )
    } catch (error) {
      console.warn(
        '[dsh-forge/task-loop] conversation tool faces registration interrupted',
        error,
      )
    }
    // ④ 概览 dock tab 族（页型类型 + keyed body）。
    try {
      const dock = registerDockTabsFace(
        ctx,
        slots,
        ctx.get('locale') as LocaleServiceFace | undefined,
      )
      console.info(
        `[dsh-forge/task-loop] dock tab faces registered=[${dock.registered.join(', ')}]`,
      )
    } catch (error) {
      console.warn(
        '[dsh-forge/task-loop] dock tab faces registration interrupted',
        error,
      )
    }
    // ③ DispatchEventsPanel 改缝注册（壳 overlay 直挂退役替代面）。
    try {
      const panel = registerDispatchEventsFace(ctx, slots)
      console.info(
        `[dsh-forge/task-loop] dispatch events face registered=[${panel.registered.join(', ')}]`,
      )
    } catch (error) {
      console.warn(
        '[dsh-forge/task-loop] dispatch events face registration interrupted',
        error,
      )
    }
  },
}

/** 装载器正门（client-modules 装载契约——default 导出经 unwrapExports 还原插件对象本体） */
export default taskLoopClient
export const apply = taskLoopClient.apply.bind(taskLoopClient)
