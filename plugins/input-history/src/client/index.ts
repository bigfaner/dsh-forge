// @dsh-forge/input-history —— client face（浏览器半；打包脚本根 scripts/plugin-bundle.mjs
// 按官方 clientBundle 配方产出 dist/client.js，经 exports["./client"] 以 classic
// <script> 装载）。
//
// 半完整 cordis 插件：组合 apply（{ inject, apply } 对象 + default 导出）——
// esbuild CJS namespace 会丢具名导出对象上的 inject（cordis 只在 unwrapExports
// 还原后的插件对象上读 plugin.inject），default 导出经 unwrapExports 还原本体；
// apply 具名导出为宿主判定面兜底。
//
// 接线全在本 apply 内（desktop 组合在 client root ctx 以服务键
// `sessions` 提供 ISessions，本包静态 inject 声明装配期注入边，运行期
// ctx.sessions.binding(id)?.eventSource 解包——非宿主 wiring 注入）：
//   ① readline 翻阅状态机（input-history.ts）；
//   ② DOM 键位源 + mention 菜单态守卫（composer-keys.ts——菜单开不抢键）；
//   ③ 会话事件历史源（event-source.ts binding.eventSource 解包 + 活跃会话跟随切源）。
// 全缝 fail-soft：conversation/inputTriggers/document 任一缺席只降本面，不炸组合。
import type { Context } from '@deepseek-ai/cordis'
import type {
  ISessions,
  SessionBinding,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionInput } from '@deepseek-ai/dsh-client-ui-conversation/client'
import {
  composerCaretOf,
  composerMenuGuardOf,
  createComposerDomKeySource,
  type ForgeComposerEventTarget,
  type ForgeComposerMenuDocument,
} from './composer-keys.js'
import { activeSessionIdOf, historyFeedOf } from './event-source.js'
import {
  createInputHistory,
  type HistoryDraftSeam,
  type HistoryKeySource,
  type InputHistoryHandle,
} from './input-history.js'

/** client face 激活产物（组合 apply 接线面）。 */
export interface InputHistoryClientFace {
  /** sessions 注入缝在场性（desktop 组合常态供给；缺席 = 空态降级，不炸组合） */
  readonly sessionsAvailable: boolean
  /** 已接线的输入历史 handle（sessions 缺席 = undefined） */
  readonly history: InputHistoryHandle | undefined
  /** 全量撤销（键源/会话源/list 订阅退订；幂等） */
  dispose(): void
}

/** sessions 具名服务读取（fail-soft：缺席/非 cordis ctx 异常 = undefined） */
function sessionsOf(ctx: Context): ISessions | undefined {
  try {
    return ctx.get('sessions', false)
  } catch {
    return undefined
  }
}

/**
 * dispose 挂官方 cordis 生命周期缝（ctx.effect——Context extends Pick<Fiber,'effect'>，
 * 产物 disposer 在 fiber unload 时自动执行，官方核销 @deepseek-ai/cordis fiber.d.ts）。
 * effect 缝缺席（非 cordis ctx，测试/直驱）= 只接线不挂卸载，语义同旧行为。
 */
function mountDisposeOnContext(ctx: Context, mount: () => () => void): void {
  const effect = ctx.effect
  if (typeof effect !== 'function') {
    mount()
    return
  }
  // dispose 必须挂 fiber effect 缝：wireSessions 产出的退订器若被丢弃，插件
  // 卸载/重组时 keydown 监听、list.subscribe、feed 订阅全量泄漏；挂缝随卸载自动退订。
  effect.call(ctx, mount)
}

/**
 * 组合 apply 插件对象（非裸 DI 库件——装载器物化后由 cordis 组合调用 apply）。
 * 必需服务 sessions 走静态 inject（cordis 装载期等待 provide），apply 直接消费
 * 类型化 ctx.sessions；可降级服务（conversation/inputTriggers）经 ctx.get 现查。
 */
export const inputHistoryClient = {
  /** cordis 装载契约：必需服务注入边声明（sessions 缺席 = 挂起等待 provide）。 */
  inject: ['sessions'] as const,
  // 返回值铁律：cordis 组合把 apply 返回值当 effect 消费（真机判例——返回任意
  // 非空对象 = TypeError「Invalid effect」→ entry failed → 壳整页 boot 失败），
  // apply 必须返回 undefined；接线面经 wireInputHistoryClient 显式取用。
  apply(ctx: Context): void {
    // 组合缝 fail-loud log + fail-soft 降级：接线面任一未捕获异常只降本面（console
    // 留痕供真机判读），不外溢炸 cordis 组合。
    try {
      mountDisposeOnContext(ctx, () => wireSessions(ctx, ctx.sessions).dispose)
    } catch (error) {
      console.error(
        '[dsh-forge/input-history] client apply failed——降级空态',
        error,
      )
    }
  },
}

export default inputHistoryClient

/** 装载器正门（client-modules 装载契约：module.exports 须为插件面——apply 兜底）。 */
export const apply = inputHistoryClient.apply.bind(inputHistoryClient)

/** 接线本体（测试与诊断显式取面；apply 的 try 体——异常归类由外层缝承担）。 */
export function wireInputHistoryClient(ctx: Context): InputHistoryClientFace {
  const sessions = sessionsOf(ctx)
  if (sessions === undefined) {
    return {
      sessionsAvailable: false,
      history: undefined,
      dispose: () => undefined,
    }
  }
  return wireSessions(ctx, sessions)
}

function wireSessions(
  ctx: Context,
  sessions: ISessions,
): InputHistoryClientFace {
  const disposes: (() => void)[] = []
  const history = createInputHistory()
  const doc = (
    globalThis as {
      document?: ForgeComposerMenuDocument & ForgeComposerEventTarget
    }
  ).document
  const activeIdOf = (): string => activeSessionIdOf(sessions.list) ?? ''
  const bindingOf = (sessionId: string): SessionBinding | undefined => {
    try {
      return sessions.binding(sessionId as SessionBinding['sessionId'])
    } catch {
      return undefined
    }
  }
  // 历史源（binding.eventSource 解包——binding 对未保留代返回 undefined = 不 attach）。
  // 初挂时新会话 eventSource 窗口为空（历史尚未装载）；
  // UI 开会话装载历史落在换绑后的新世代 binding 上——同 session id 换新对象。只按
  // session id 判重会持有旧世代孤儿 feed 恒空，翻阅恒不拦截。故以 binding 对象同一性
  // 判重：id 不变但 binding 换代（或首挂）即重挂，读新世代窗口。
  let lastBinding: SessionBinding | undefined
  const attachHistory = (sessionId: string): boolean => {
    const binding = bindingOf(sessionId)
    const feed = historyFeedOf(binding)
    if (feed === undefined) return false
    if (history.attachedSession() === sessionId && lastBinding === binding)
      return true
    history.attach(sessionId, feed)
    lastBinding = binding
    return true
  }
  // 真实按键接线 + 草稿缝（有 document 才接——Node/无 DOM 环境 = 跳过，单测可注入）
  if (doc !== undefined) {
    try {
      const menuOpen = composerMenuGuardOf(ctx, doc)
      const inputOf = (): SessionInput | undefined => {
        const actx = bindingOf(activeIdOf())?.ctx
        if (actx === undefined) return undefined
        return ctx.get('conversation', false)?.input.for(actx)
      }
      // conversation 缺席（inputOf = undefined）= 降级语义：草稿读空、按行首门
      // 翻阅（service-lifecycle 集成测试显式断言该形态）——不在此拦截吞键，否则
      // 降级面历史翻阅整体失灵；setDraft 失败仅冻结翻阅态，同属已断言降级面。
      const draftTextOfActive = (): string => {
        try {
          return inputOf()?.state.getSnapshot().draft ?? ''
        } catch {
          return ''
        }
      }
      const realKeys: HistoryKeySource = {
        subscribe: (handler) =>
          createComposerDomKeySource(
            doc,
            () => menuOpen(activeIdOf()),
            handler,
          ) ?? (() => undefined),
      }
      const realDraftSeam: HistoryDraftSeam = {
        getDraft: draftTextOfActive,
        getCaret: () => composerCaretOf(doc),
        setDraft: (text) => {
          try {
            inputOf()?.setDraft(text)
          } catch {
            // 官方面瞬态缺席——置稿失败不外溢（翻阅态自然冻结，menu 关后自洽重启）
          }
        },
      }
      disposes.push(history.bind(realKeys, realDraftSeam))
    } catch {
      // 键位接线失败不外溢（其余面保持）
    }
  }
  // 活跃会话跟随（会话切换即切历史源——list 订阅在场时订阅，缺席 = 仅初挂）
  let disposeList: (() => void) | undefined
  const followActive = (): void => {
    const active = activeSessionIdOf(sessions.list)
    if (active !== undefined) attachHistory(active)
  }
  try {
    disposeList = sessions.list.subscribe(followActive)
  } catch {
    disposeList = undefined
  }
  followActive()
  disposes.push(() => {
    disposeList?.()
    history.dispose()
  })
  return {
    sessionsAvailable: true,
    history,
    dispose(): void {
      for (const dispose of disposes.splice(0)) dispose()
    },
  }
}
