// @dsh-forge/quote-reference —— client face（浏览器半；打包链 scripts/bundle.config.mjs
// 经仓级 scripts/plugin-bundle.mjs 按官方 clientBundle 配方产出 dist/client.js，经
// exports["./client"] 以 classic <script> 装载）。
//
// 必需服务 sessions 走静态 inject（cordis 装载期等待 provide）+ default 导出（esbuild
// CJS namespace 会丢具名导出对象上的 inject，default 经 unwrapExports 还原本体；
// input-history 判例同构）。可降级服务 conversation / inputTriggers 与跨插件可选服务
// superComposer 经 ctx.get 每消费点现查，缺席 = 降级不炸 cordis 组合。
import type { Context } from '@deepseek-ai/cordis'
import type {
  ConversationController,
  IConversation,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InputTriggerServiceContract } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import { activeSessionIdOf } from '@dsh-forge/lib-ui/active-session'
import { installQuoteReferenceStyles, type StyleDocument } from './styles.js'
import { resolveSelectionScope } from './scope.js'
import {
  mountSelectionMenu,
  type QuoteInsertServices,
  type SelectionMenuHandle,
} from './selection-menu.js'
import {
  createQuoteReferenceSource,
  normalizeQuoteMessageText,
  type QuoteReferenceSource,
} from './quote-source.js'

/** client face 激活产物（组合 apply 接线面）。 */
export interface QuoteReferenceClientFace {
  /** sessions 注入缝在场性（desktop 组合常态供给；缺席 = 空态降级，不炸组合） */
  readonly sessionsAvailable: boolean
  /** 全量撤销（监听/弹层卸载 disposer 聚合点；幂等） */
  dispose(): void
}

/**
 * super-composer 全屏替身桥（跨插件可选服务，AGENTS §1.6）：每点击时点
 * ctx.get('superComposer', false) 现查、检测不缓存——服务缺席/方法漂移只降反馈面。
 */
export interface SuperComposerBridgeFace {
  /** true = 替身输入区已聚焦；false/异常 = 回落主 composer face */
  focusFullscreenInput(): boolean
  /** 引用落稿现身反馈（super-composer 悬浮球表面化信号） */
  surfaceOnReference(): void
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    superComposer?: SuperComposerBridgeFace
  }
}

/**
 * sendSession 位于官方具体类 ConversationController（不在 IConversation 接口上，
 * 官方 service.d.ts 核销）——极简扩展面承担方法 wrap 类型（AGENTS §1.1 合法缝：
 * 方法 wrap），消费前以 'sendSession' in + typeof 守卫核验。
 */
interface ConversationWithSendSession extends IConversation {
  sendSession: ConversationController['sendSession']
}

/** 引用插入服务组装（真实 ctx 服务切片；conversation 每操作时点现查——provide
 * 晚于 apply，挂载期捕获 = 恒 undefined）。 */
function quoteInsertServicesOf(ctx: Context): QuoteInsertServices {
  return {
    sessions: {
      binding: (sessionId) => ctx.sessions.binding(sessionId),
    },
    conversation: {
      input: {
        for: (actx) => ctx.get('conversation', false)?.input.for(actx),
      },
    },
  }
}

/**
 * dispose 挂官方 cordis 生命周期缝（ctx.effect——Context extends Pick<Fiber,'effect'>，
 * 产物 disposer 在 fiber unload 时自动执行）。effect 缝缺席（非 cordis ctx，测试/直驱）
 * = 只接线不挂卸载。
 */
function mountDisposeOnContext(ctx: Context, mount: () => () => void): void {
  const effect = ctx.effect
  if (typeof effect !== 'function') {
    mount()
    return
  }
  effect.call(ctx, mount)
}

// 样式 factory 同步段注入：官方 modules 在模块 factory 物化同步返回后清点未打标
// <style>（claimStyles）打 data-plugin 标，停用时随卸载移除；Node/无 DOM 求值环境
// 由 styles.ts 静默跳过。
installQuoteReferenceStyles(
  (globalThis as { document?: StyleDocument }).document,
)

/**
 * 选区浮出菜单装配（sessions + document 在场前提）：mouseup → scope 过滤 →
 * primitives Menu 弹层 → insertReferenceAtTail 同径落 chip → 自动聚焦对应面。
 * 任一前提缺席 = 不装配。
 */
export function mountQuoteSelectionMenu(
  ctx: Context,
  quoteSource?: QuoteReferenceSource,
): SelectionMenuHandle | undefined {
  if (typeof document === 'undefined') return undefined
  const sessions = ctx.get('sessions', false)
  if (sessions === undefined) return undefined
  const services = quoteInsertServicesOf(ctx)
  // 全屏替身聚焦缝 + 引用现身反馈缝：每点击时点读 cordis `superComposer` 服务
  //（super-composer 晚于本包 provide 也可达——挂载期一次性捕获会把缺席焊死）。
  const superComposerFace = (): SuperComposerBridgeFace | undefined =>
    ctx.get('superComposer', false)
  const focusFullscreenInput = (): boolean => {
    try {
      return superComposerFace()?.focusFullscreenInput() === true
    } catch {
      return false
    }
  }
  const surfaceReplacement = (): void => {
    try {
      superComposerFace()?.surfaceOnReference()
    } catch {
      // best effort
    }
  }
  return mountSelectionMenu({
    doc: document,
    roots: resolveSelectionScope().selectionRoots,
    resolveSessionId: () => activeSessionIdOf(sessions.list),
    services,
    source: quoteSource ?? createQuoteReferenceSource(),
    focusFullscreenInput,
    surfaceReplacement,
  })
}

/**
 * quote chip source 挂官方 inputTriggers 名册 + conversation.sendSession 方法 wrap
 *（块间空行归一化——含 quote 块消息的连续 ≥3 换行收敛为恰一空行，无 quote 块文本
 * 原样透传）。两服务 provide 均可晚于 apply——有界重试（2s × 30）直至生效
 *（registered / sinkWrapped 幂等判据）；缺席 = 降级不炸。
 */
export function wireQuoteReferenceServices(
  ctx: Context,
  quoteSource: QuoteReferenceSource,
): void {
  let registered = false
  let sinkWrapped = false
  let disposedFlag = false
  let tries = 0
  let disposeSource: () => void = () => {}
  const wrapSink = (): void => {
    if (sinkWrapped) return
    const conversation = ctx.get('conversation', false)
    if (conversation === undefined) return
    const target = conversation as ConversationWithSendSession
    if (!('sendSession' in target) || typeof target.sendSession !== 'function')
      return
    const original = target.sendSession.bind(target)
    target.sendSession = (session, text, ...rest) =>
      original(session, normalizeQuoteMessageText(text), ...rest)
    sinkWrapped = true
  }
  const registerTriggerSource = (): boolean => {
    if (registered) return true
    const service: InputTriggerServiceContract | undefined = ctx.get(
      'inputTriggers',
      false,
    )
    if (service === undefined) return false
    try {
      disposeSource = service.registerSource(quoteSource)
      registered = true
      return true
    } catch (error) {
      // duplicate trigger/name = 重复注册（前次已生效）——视同成功
      if (/duplicate/i.test(String(error))) {
        registered = true
        return true
      }
      console.error(
        '[dsh-forge/quote-reference] trigger source register failed——降级空态',
        error,
      )
      return false
    }
  }
  const registrationTimer = setInterval(() => {
    tries += 1
    wrapSink()
    if ((registered && sinkWrapped) || disposedFlag || tries > 30) {
      clearInterval(registrationTimer)
      return
    }
    if (registerTriggerSource() && sinkWrapped) {
      clearInterval(registrationTimer)
    }
  }, 2_000)
  // registrationTimer 泄漏缝兜底——wire 只在 sessions 到达后挂卸载，sessions 恒不
  // provide + fiber 早 unload 时轮询定时器随顶层 ctx.effect 清算（clearInterval 幂等）；
  // 非 cordis ctx（直驱/测试）不注册，由 30 次上界自然收敛。
  mountDisposeOnContext(ctx, () => () => {
    disposedFlag = true
    clearInterval(registrationTimer)
    disposeSource()
  })
  wrapSink()
  registerTriggerSource()
}

/**
 * 组合 apply 插件对象（装载器物化后由 cordis 组合调用 apply）。返回值铁律：cordis
 * 组合把 apply 返回值当 effect 消费（真机判例——返回任意非空对象 = TypeError
 * 「Invalid effect」→ entry failed → 壳整页 boot 失败），apply 必须返回 undefined。
 */
export const quoteReferenceClient = {
  /** cordis 装载契约：必需服务注入边声明（sessions 缺席 = 挂起等待 provide）。 */
  inject: ['sessions'] as const,
  // 组合缝 fail-loud log + fail-soft 降级：接线面任一未捕获异常只降本面（console
  // 留痕供真机判读），不外溢炸 cordis 组合。
  apply(ctx: Context): void {
    try {
      const quoteSource = createQuoteReferenceSource()
      mountDisposeOnContext(
        ctx,
        () => wireQuoteReferenceClient(ctx, quoteSource).dispose,
      )
      wireQuoteReferenceServices(ctx, quoteSource)
    } catch (error) {
      console.error(
        '[dsh-forge/quote-reference] client apply failed——降级空态',
        error,
      )
    }
  },
}

export default quoteReferenceClient

/** 装载器正门（client-modules 装载契约：module.exports 须为插件面——apply 兜底）。 */
export const apply = quoteReferenceClient.apply.bind(quoteReferenceClient)

/** 接线本体（测试与诊断显式取面；sessions 在场性判读 + 选区菜单装配/撤销聚合）。 */
export function wireQuoteReferenceClient(
  ctx: Context,
  quoteSource?: QuoteReferenceSource,
): QuoteReferenceClientFace {
  const sessionsAvailable = ctx.get('sessions', false) !== undefined
  const menu = sessionsAvailable
    ? mountQuoteSelectionMenu(ctx, quoteSource)
    : undefined
  let disposed = false
  return {
    sessionsAvailable,
    dispose(): void {
      if (disposed) return
      disposed = true
      menu?.dispose()
    },
  }
}
