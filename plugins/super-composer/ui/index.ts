// @dsh-forge/super-composer —— client face（浏览器半；打包脚本根 scripts/plugin-bundle.mjs
// 按官方 clientBundle 配方产出 dist/client.js，经 exports["./client"] 以 classic
// <script> 装载）。
//
// 必需服务 sessions 走静态 inject（cordis 装载期等待 provide）+ default 导出（esbuild
// CJS namespace 会丢具名导出对象上的 inject，default 经 unwrapExports 还原本体；
// quote-reference / input-history 判例同构）。可降级服务 conversation / inputTriggers /
// sidebarRight 与 slots 缝经 ctx.get(..., false) 消费点现查（dsh 一切皆插件、可中途
// 装卸——检测结果不缓存），缺席 = undefined 空态降级；bail 为 ctx 自带事件缝。
//
// 接线本体：createFullscreenTracker（fullscreen.ts 纯逻辑）DOM 兜底源（watch =
// MutationObserver）门控替身挂载可见——非全屏呈现态 render(null) 不常驻（AC5）；
// ⧉ = sidebarRight.toggleFullscreen(commandTarget(pane)) 官方同径真实退全屏。
// 全缝 fail-soft：document 缺席（Node）= 不装配，不炸 cordis 组合。
import type { Context } from '@deepseek-ai/cordis'
import type { SessionInput } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import {
  createFullscreenTracker,
  type FullscreenTracker,
} from './fullscreen.js'
import {
  createDocumentActivityTracker,
  type DocumentActivityTracker,
} from './document-activity.js'
import { MiniComposerCard } from './mini-composer.js'
import {
  createSuperComposerDataFace,
  mentionMenuOf,
  miniComposerPropsOf,
  type DataFaceServices,
  type SuperComposerDataFace,
} from './data-face.js'
import { installFactoryBridge } from './factory-bridge.js'
import {
  installSuperComposerStyles,
  installOfficialInputStyles,
  type StyleDocument,
} from './styles.js'

/** client face 激活产物（组合 apply 接线面）。 */
export interface SuperComposerClientFace {
  /** 全屏感知 tracker（document 在场时装配；缺席 = undefined 空态） */
  readonly tracker: FullscreenTracker | undefined
  /** 文档活动 tracker（1.39：dockkit 布局面缺席 = 恒 true 降级） */
  readonly activity: DocumentActivityTracker | undefined
  /** 全量撤销（tracker 停 watch；幂等） */
  dispose(): void
}

/**
 * dispose 挂官方 cordis 生命周期缝（ctx.effect——Context extends Pick<Fiber,'effect'>，
 * 产物 disposer 在 fiber unload 时自动执行；input-history 判例同构）。effect 缝缺席
 * （非 cordis ctx，测试/直驱）= 只接线不挂卸载。
 */
function mountDisposeOnContext(ctx: Context, mount: () => () => void): void {
  const effect = ctx.effect
  if (typeof effect !== 'function') {
    mount()
    return
  }
  effect.call(ctx, mount)
}

/**
 * super-composer 跨插件服务面（quote-reference 全屏聚焦缝 + 引用现身缝——cordis
 * provide 正门装配，无全局变量/事件魔改）。
 */
export interface SuperComposerBridgeFace {
  /** true = 替身输入区已聚焦；false/异常 = 回落主 composer face */
  focusFullscreenInput(): boolean
  /** 引用落稿现身反馈（替身悬浮球表面化信号） */
  surfaceOnReference(): void
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    superComposer?: SuperComposerBridgeFace
  }
}

/**
 * 官方退全屏窄面（ISidebarRight.toggleFullscreen——chrome 按钮同径）：仅当真实右栏
 * 处于全屏（fullscreen panel 内的真实 dockkit pane 在场）时捕获该 pane 后 toggle；
 * 无真实全屏 pane = no-op（文档首个 [data-dockkit-pane] 可为注入式假标记/常规 pane
 * ——把常规视图翻进全屏即语义反转）。服务缺席 = no-op（fail-soft）。
 */
function exitFullscreenOf(ctx: Context, doc: Document): () => void {
  return () => {
    try {
      const sidebarRight = ctx.get('sidebarRight', false)
      if (sidebarRight === undefined) return
      const pane = doc.querySelector(
        '[data-sidebar-right-panel="fullscreen"] [data-dockkit-pane]',
      )
      if (pane === null) return
      // 官方公开命令径（sidebar-right client.js:9122 同型）：commandTarget() 无参捕获
      //（activeElement 在会话外 = 回落 active dock pane，布局自洽目标）。DOM pane 元素
      // 仅作方向门（真实全屏 pane 在场才动作）；捕获走官方径，避免 DOM 派生目标与
      // isTargetCurrent 的 occurrence/revision 校验错位。
      const target = sidebarRight.commandTarget()
      if (target != null) sidebarRight.toggleFullscreen(target)
    } catch {
      // fail-soft：官方面漂移只降本动作，不外溢
    }
  }
}

/**
 * 现身门——通用合取判定：全屏呈现 ∧ 文档活动。感知面缺席（undefined = 判据未知）
 * 不降级恒真，一律不现身；与 render 可见性门控同语义组合（两信号合取），无
 * per-scenario 分支。只管替身现身反馈，不管数据落点。
 */
export function surfaceGateOk(
  tracker: { isFullscreen(): boolean } | undefined,
  activity: { isActive(): boolean } | undefined,
): boolean {
  return (
    tracker !== undefined &&
    tracker.isFullscreen() &&
    activity !== undefined &&
    activity.isActive()
  )
}

/** mini-composer 替身挂载选项（全屏门控 + 退全屏动作可注入）。 */
export interface MountMiniComposerOptions {
  /** 全屏感知 tracker（在场 = 替身按全屏呈现门控挂载可见） */
  readonly tracker?: FullscreenTracker
  /** 文档活动 tracker（1.39：在场 = 替身按「全屏 ∧ 文档活动」合取门控挂载可见） */
  readonly activity?: DocumentActivityTracker
  /**「⧉」退全屏动作（缺省 = no-op） */
  readonly exitFullscreen?: () => void
}

/**
 * 全屏替身输入区聚焦缝（组合面）：替身容器内 dscf 输入锚在场（= 全屏替身已渲染，
 * 非全屏门控 render(null) 不常驻）→ 聚焦并返回 true；替身不在场/聚焦失败 = false
 *（quote-reference 回落主 composer face）。零 DOM 之外的全局态。
 */
function focusFullscreenInputOf(container: HTMLElement): () => boolean {
  return () => {
    // 复制件输入面（fix-12）：官方 DraftEditor 的 Lexical contenteditable（textarea
    // 旧径已退役）
    const input = container.querySelector(
      '[data-dscf-official-input] [data-composer-input]',
    ) as HTMLElement | null
    if (input === null) return false
    try {
      input.focus()
    } catch {
      return false
    }
    return true
  }
}

/**
 * 官方 shell editor root 窄面（结构读取——漂移/缺席 = undefined 语义 fail-soft）。
 * 核销：ui-conversation SessionInputShell 暴露 `get editor()`（shell-owned Lexical
 * editor）——SessionInput 接口不载它，组合层经载体窄面结构读取。
 */
export interface EditorRootFace {
  getRootElement(): HTMLElement | null
  setRootElement(el: HTMLElement | null): void
}

/** SessionInput 载体的 editor 缝窄面（SessionInput 契约不载 editor——结构读取）。 */
interface EditorCarrier {
  readonly editor?: EditorRootFace
}

/**
 * S2 卸载后 shell editor root 重绑主 composer（fix-21，根因修复落点）。
 * Root cause: 替身卡 S2 经工厂桥 portal 渲染第二个官方 InputBar occurrence——官方
 * ComposerContentEditable mount=editor.setRootElement(el)/cleanup=setRootElement(null)
 * 且每实例只绑一次；S2 卸载把 shell editor root 置 null 后，主视图官方 composer 的
 * contenteditable 已挂载不再重跑绑定 effect → 官方 composer 空白（草稿仍在 shell）。
 * 修法：检测「root 为空 ∧ 主 composer editable 在场」时以官方 setRootElement 正门
 * 重绑（语义同官方绑定 effect）；绑定健康（root 在场）零干预；替身复制件 editable
 *（data-dscf-official-input 子树）不作目标。全缝 fail-soft。
 */
export function rebindMainComposerRoot(
  doc: Document,
  editor: EditorRootFace | undefined,
): boolean {
  if (editor === undefined || typeof editor !== 'object') return false
  if (
    typeof editor.getRootElement !== 'function' ||
    typeof editor.setRootElement !== 'function'
  )
    return false
  let root: HTMLElement | null
  try {
    root = editor.getRootElement()
  } catch {
    return false
  }
  if (root != null) return false
  const inputs = doc.querySelectorAll<HTMLElement>('[data-composer-input]')
  for (let i = 0; i < inputs.length; i++) {
    const el = inputs[i]!
    if (el.closest('[data-dscf-official-input]') !== null) continue
    try {
      editor.setRootElement(el)
    } catch {
      return false
    }
    return true
  }
  return false
}

/** conversation.input.for 切片（消费点现查——服务缺席/形状漂移 = undefined）。 */
function conversationInputOf(
  ctx: Context,
): (actx: Context) => SessionInput | undefined {
  return (actx) => {
    try {
      return ctx.get('conversation', false)?.input.for(actx) ?? undefined
    } catch {
      return undefined
    }
  }
}

/**
 * inputTriggers 惰性切片（服务 provide 晚序可达分钟级——挂载期一次性捕获会把
 * undefined 永久焊死在数据面上；每调用时点经 ctx.get 现查，sessionOf 内 fail-soft）。
 */
function inputTriggersSliceOf(
  ctx: Context,
): NonNullable<DataFaceServices['inputTriggers']> {
  return {
    sessionOf: (actx) => {
      const service = ctx.get('inputTriggers', false)
      if (service === undefined) return undefined
      try {
        return service.sessionOf(actx)
      } catch {
        return undefined
      }
    },
  }
}

/** 草稿同步扇出聚合（face 单订阅者契约 → 多消费者分发；单监听者异常不外溢）。 */
function createSyncFanout(): {
  fanout(): void
  subscribeSync(listener: () => void): () => void
  add(listener: () => void): void
} {
  const listeners = new Set<() => void>()
  const fanout = (): void => {
    for (const listener of Array.from(listeners)) {
      try {
        listener()
      } catch {
        // 单监听者异常不外溢扇出
      }
    }
  }
  return {
    fanout,
    subscribeSync: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    add: (listener) => {
      listeners.add(listener)
    },
  }
}

/**
 * S2 卸载后 shell editor root 重绑缝（fix-21）：替身卡 S2 经工厂桥 portal 的官方
 * InputBar 卸载时把 shell editor root 置 null（官方 ComposerContentEditable 每实例
 * 只绑一次）→ 主视图官方 composer 空白。S2 卸载信号由卡片经 FactoryChatView unmount
 * 回传，此处有界重试重绑（0/100/300ms——官方子树卸载 cleanup 晚于回调时点也覆盖；
 * root 已在即零干预，幂等）。editor 经 composerFace 结构读取（SessionInputShell.editor）。
 */
function rootRepairOf(
  doc: Document,
  face: SuperComposerDataFace,
  composerFace: (actx: Context) => SessionInput | undefined,
): () => void {
  const officialEditorOf = (): EditorRootFace | undefined => {
    const binding = face.activeBinding()
    if (binding === undefined) return undefined
    const officialFace = composerFace(binding.ctx)
    return (officialFace as EditorCarrier | undefined)?.editor
  }
  return () => {
    for (const delay of [0, 100, 300]) {
      setTimeout(() => {
        try {
          rebindMainComposerRoot(doc, officialEditorOf())
        } catch {
          // fail-soft（官方面漂移只降本面）
        }
      }, delay)
    }
  }
}

/** 引用现身门控制器（off = 常规门控 / card = 现身持续，直至收球；现身不豁免全屏门）：
 *   ① 触发：插入成功（quote-reference applied=true 后回调，不重复插入）∧ 文档活动
 *      门控内（activity 判活跃；activity 缺席 = 恒真降级）→ card + expandRequest
 *      计数 +1（替身收起时直接回卡片输入态，chip 落稿可见）。文档活动门控
 *      优先于现身（非文档页/非 dockkit 文档触发 = 静默不展开不现身）。
 *   ② 已展开在场（collapsedProbe.collapsed===false）→ 不动作（用户看得见 chip
 *      落稿，无展开必要）。
 *   ③ 解除：「—」/Esc/idle 收球 → off（非全屏恢复门控隐藏）。
 *   ④ 门控翻非活动（切走文档/插件页）→ 常规门控隐藏（现身不豁免文档活动门控）。 */
interface SurfaceController {
  /** 折叠态探测（card 上报——门控隐藏期组件不在场，视同收起） */
  readonly collapsedProbe: { collapsed: boolean }
  expandRequest(): number
  surfaceOnReference(): void
  onCollapseFromCard(): void
}

function createSurfaceController(
  options: MountMiniComposerOptions,
  onExpand: () => void,
): SurfaceController {
  let surfaceState: 'off' | 'card' = 'off'
  let expandRequest = 0
  const collapsedProbe = { collapsed: true }
  const surfaceOnReference = (): void => {
    // 现身门 = 通用合取判定（全屏呈现 ∧ 文档活动），任一感知面缺席（判据未知）=
    // 不现身——门控只管替身可见性，不管数据落点（chip 始终落官方 composer 语义）。
    if (!surfaceGateOk(options.tracker, options.activity)) return
    if (surfaceState !== 'off') return
    if (!collapsedProbe.collapsed) return
    surfaceState = 'card'
    expandRequest += 1
    onExpand()
  }
  return {
    collapsedProbe,
    expandRequest: () => expandRequest,
    surfaceOnReference,
    onCollapseFromCard: () => {
      surfaceState = 'off'
      onExpand()
    },
  }
}

/** 替身卡渲染扇出（可见性门控两信号合取 + props 装配；render 幂等）。 */
function createCardRenderer(args: {
  root: ReturnType<typeof createRoot>
  face: SuperComposerDataFace
  options: MountMiniComposerOptions
  subscribeSync: (listener: () => void) => () => void
  surface: SurfaceController
  onS2FactoryUnmount: () => void
}): () => void {
  const { root, face, options, subscribeSync, surface, onS2FactoryUnmount } =
    args
  const render = (): void => {
    // 可见性门控（两信号合取；现身态不豁免任一门）：①文档活动（最高门控——非文档
    // 隐藏）；②全屏呈现（fullscreenMarkers>0，AC5）——全屏内现身展开可见，退出全屏
    // 一律隐藏，重进全屏恢复。
    if (options.activity !== undefined && !options.activity.isActive()) {
      surface.collapsedProbe.collapsed = true // 隐藏期视同收起（现身判据）
      root.render(null)
      return
    }
    const fullscreenOk =
      options.tracker === undefined || options.tracker.isFullscreen()
    // 全屏门不豁免现身态（Root cause: 现身豁免语义只扩球态现身；球态中间步退役后
    // 直接 card 态，豁免面被扩到 card 常驻——退出全屏卡片驻留）。退出全屏一律隐藏；
    // 重进全屏门控放行恢复可见。
    if (!fullscreenOk) {
      surface.collapsedProbe.collapsed = true // 隐藏期视同收起（现身判据）
      root.render(null)
      return
    }
    root.render(
      createElement(
        MiniComposerCard,
        // mention 同壳面随渲染组装（menu store 订阅扇出已到 render，props.mention
        // 组装点在此——菜单模型才进得了替身渲染）
        miniComposerPropsOf(face, {
          onExitFullscreen: options.exitFullscreen ?? (() => undefined),
          mention: mentionMenuOf(face),
          composer: face,
          subscribeSync,
          expandRequest: surface.expandRequest(),
          onS2FactoryUnmount,
          reportCollapsed: (collapsed: boolean) => {
            surface.collapsedProbe.collapsed = collapsed
          },
          onCollapseFromCard: surface.onCollapseFromCard,
        }),
      ),
    )
  }
  return render
}

/**
 * mini-composer 替身挂载（document 在场前提）：createRoot 替身容器渲染
 * MiniComposerCard——数据面 = createSuperComposerDataFace（真实服务切片：
 * sessions + conversation.input.for + bail + inputTriggers，同 quote-reference 模式；
 * conversation/inputTriggers 每操作时点经 ctx.get 现查）。
 * tracker 在场 = 替身仅在全屏呈现源激活时渲染（非全屏 render(null) 不常驻——AC5）。
 * face.subscribe（input state + eventSource + mention menu store）扇出重渲染。
 * 返回全量撤销（摘订阅 + root.unmount + 容器摘除 + face.dispose）。
 */
export function mountMiniComposer(
  doc: Document,
  ctx: Context,
  options: MountMiniComposerOptions = {},
): () => void {
  const container = doc.createElement('div')
  doc.body.appendChild(container)
  const composerFace = conversationInputOf(ctx)
  const face = createSuperComposerDataFace({
    sessions: ctx.sessions,
    conversation: { input: { for: composerFace } },
    // bail 窄面（官方 Context['bail'] 缝——缺席（非 cordis ctx）= 数据面写动词空态）
    bail: typeof ctx.bail === 'function' ? ctx.bail.bind(ctx) : undefined,
    inputTriggers: inputTriggersSliceOf(ctx),
  })
  const root = createRoot(container)
  // ── fix-19 草稿同步通用机制（用户架构裁决正本）──
  // 唯一数据面 = 上方单一 face（官方 conversation.input.for(actx) 草稿源镜像）；
  // 数据订阅单槽（data-face 单订阅者契约）由挂载层扇出聚合：face → fanout →
  // { render, 复制件模型同步 }。可见性门控（tracker/activity/surfaceState）只决定
  // 替身显不显示，永不承载草稿数据职责；替身对草稿的全部读取/回写都经同一 face
  // 投影与官方动词正门（bail insert-text / setDraft / submit）——无第二份各自为政
  // 的数据面实例（原 composerFace 独立实例退役）。
  const sync = createSyncFanout()
  let render: () => void = () => undefined
  const surface = createSurfaceController(options, () => render())
  // 1.30 slots 复用裁决：conversation.content 工厂桥（官方树内 shell.overlay 入口
  // 持 renderFactorySlot，portal 进替身卡 S2 宿主锚）。slots 服务晚序 provide 判例
  // 同构（sessions/inputTriggers）——立即尝试 + syncTimer 有界补挂；服务缺席 = 降级。
  let bridgeDisposers: Array<() => void> = []
  const tryInstallBridge = (): boolean => {
    const dispose = installFactoryBridge(ctx)
    if (dispose === undefined) return false
    bridgeDisposers.push(dispose)
    return true
  }
  render = createCardRenderer({
    root,
    face,
    options,
    subscribeSync: sync.subscribeSync,
    surface,
    onS2FactoryUnmount: rootRepairOf(doc, face, composerFace),
  })
  // 全屏聚焦缝跨包组合——cordis 具名服务注册（quote-reference 每点击时点经 ctx 读
  // `superComposer`；本包 provide 即正门装配，无全局变量/事件魔改）。引用现身缝：
  // surfaceOnReference 同服务承载——quote-reference 插入成功后触发替身悬浮球表面化
  //（只作表面化信号，插入径语义零联动）。注册在 render 装配之后（依赖 render）。
  try {
    ctx.provide('superComposer', {
      focusFullscreenInput: focusFullscreenInputOf(container),
      surfaceOnReference: surface.surfaceOnReference,
    })
  } catch {
    // fail-soft：服务注册失败只降本面
  }
  const off = face.subscribe(sync.fanout)
  sync.add(render)
  const offFullscreen = options.tracker?.subscribe(render)
  const offActivity = options.activity?.subscribe(render)
  let torn = false
  // 晚序服务补挂重试（conversation/inputTriggers/slots provide 晚于挂载——有界轮询
  // 直至全源挂上；真机判例 inputTriggers provide 晚序可达分钟级，上界 150 次 = 5 分钟）
  let syncTries = 0
  const syncTimer = setInterval(() => {
    syncTries += 1
    if (torn || syncTries > 150) {
      clearInterval(syncTimer)
      return
    }
    // 工厂桥晚序补挂（slots 服务 provide 晚于挂载——成功即不再尝试）
    if (bridgeDisposers.length === 0) tryInstallBridge()
    if (face.syncSubscriptions(render)) clearInterval(syncTimer)
  }, 2_000)
  render()
  return () => {
    if (torn) return
    torn = true
    clearInterval(syncTimer)
    offActivity?.()
    offFullscreen?.()
    off()
    for (const disposeBridge of bridgeDisposers) disposeBridge()
    bridgeDisposers = []
    root.unmount()
    container.remove()
    face.dispose()
  }
}
function mutationWatch(
  doc: Document,
): ((notify: () => void) => () => void) | undefined {
  const observerCtor = (
    globalThis as { MutationObserver?: typeof MutationObserver }
  ).MutationObserver
  if (typeof observerCtor !== 'function') return undefined
  return (notify) => {
    const observer = new observerCtor(() => notify())
    // Root cause：会话切换以 childList 摘/插文档锚——attributes-only observer 在
    // 中间态卸载替身后收不到新锚落位，卡死不回挂；补 childList 使结构变化同样扇出
    // notify（MutationObserver 回调按微任务合批，同步换装零闪卸）。
    observer.observe(doc, { attributes: true, childList: true, subtree: true })
    return () => observer.disconnect()
  }
}

/**
 * 全屏感知装配（document 在场前提）：DOM 兜底 tracker + MutationObserver watch。
 * 正门 tabInfo hook 快照 getter 由 mini-composer 任务在 React 组件树内回填
 * （hook 只可在 React 渲染期调用——本骨架先落兜底面，正门缝已预留）。
 */
export function mountFullscreenTracker(doc: Document): FullscreenTracker {
  return createFullscreenTracker({ doc, watch: mutationWatch(doc) })
}

/**
 * 文档活动感知装配（document 在场前提）：官方文档体锚读数 + MutationObserver watch。
 * 判据与降级语义见 document-activity.ts 文件头（官方源码核销注记）。
 */
export function mountDocumentActivityTracker(
  doc: Document,
): DocumentActivityTracker {
  return createDocumentActivityTracker({
    doc,
    watch: mutationWatch(doc),
  })
}

/**
 * 组合 apply 插件对象（装载器物化后由 cordis 组合调用 apply）。返回值铁律：cordis
 * 组合把 apply 返回值当 effect 消费（真机判例——返回任意非空对象 = TypeError
 * 「Invalid effect」→ entry failed → 壳整页 boot 失败），apply 必须返回 undefined。
 */
export const superComposerClient = {
  /** cordis 装载契约：必需服务注入边声明（sessions 缺席 = 挂起等待 provide）。 */
  inject: ['sessions'] as const,
  apply(ctx: Context): void {
    // 组合缝 fail-loud log + fail-soft 降级：接线面任一未捕获异常只降本面（console
    // 留痕供真机判读），不外溢炸 cordis 组合。
    try {
      const doc = (globalThis as { document?: Document }).document
      if (doc === undefined) return
      const tracker = mountFullscreenTracker(doc)
      const activity = mountDocumentActivityTracker(doc)
      // 静态 inject 契约：apply 进入即 sessions 已 provide——直接接线（cordis 组合
      // 对 inject 清单的服务缺席挂起等待，无装配序竞态）。
      const disposeCard = mountMiniComposer(doc, ctx, {
        tracker,
        activity,
        exitFullscreen: exitFullscreenOf(ctx, doc),
      })
      mountDisposeOnContext(ctx, () => () => {
        tracker.dispose()
        activity.dispose()
        disposeCard()
      })
    } catch (error) {
      console.error(
        '[dsh-forge/super-composer] client apply failed——降级空态',
        error,
      )
    }
  },
}

export default superComposerClient

/** 接线本体（测试与诊断显式取面；tracker 在场性判读 + 撤销聚合）。 */
export function wireSuperComposerClient(ctx: Context): SuperComposerClientFace {
  const doc = (globalThis as { document?: Document }).document
  const tracker = doc !== undefined ? mountFullscreenTracker(doc) : undefined
  const activity =
    doc !== undefined ? mountDocumentActivityTracker(doc) : undefined
  let disposed = false
  const dispose = (): void => {
    if (disposed) return
    disposed = true
    tracker?.dispose()
    activity?.dispose()
  }
  if (tracker !== undefined) mountDisposeOnContext(ctx, () => dispose)
  return { tracker, activity, dispose }
}

/**
 * 装载器正门（client-modules 装载契约）：materialize 后的 module.exports 须本身为
 * cordis 插件面——function 或含 apply 方法的对象（input-history 判例同型）；嵌套
 * 导出不被识别（真机「invalid plugin, expect function or object with an apply
 * method」判例）。
 */
export const apply = superComposerClient.apply.bind(superComposerClient)

// 样式 factory 同步段注入（§5 取一：bundle 顶层、apply 之外——官方 modules 在模块
// factory 物化同步返回后清点未打标 <style>（claimStyles）打 data-plugin 标，停用时
// 随卸载移除；Node/无 DOM 求值环境由 styles.ts 静默跳过）。复制件官方 CSS 同段注入
//（bundle 期 css-module 插件已把作用域化样式推入全局收集器——import 先于模块体求值）。
installSuperComposerStyles(
  (globalThis as { document?: StyleDocument }).document,
)
installOfficialInputStyles(
  (globalThis as { document?: StyleDocument }).document,
)
