// mini-composer —— 底部一体卡替身（proposal §UI/UX 交互规格终态）。
//
// 四态状态机：S0 输入卡（简易 composer）/ S1 标题栏态（标题栏 + 简易 composer）/
// S2 对话态（消息流 + 完整控件行）/ C 悬浮球。视觉派生（derivePhase）：collapsed =
// C；展开 ∧ 有消息 = S2；active（chip ∨ 草稿 ∨ 消息）= S1；否则 S0。
//
// 转换表（proposal 转换表逐条）：标题栏热区开合（可展开判定 = 消息流非空）/
//「—」收球 /「⧉」退全屏 / Esc 逐层（S2→S1→C）/ 发送自动展开 / 流式钉死（一切自动
// 收起禁用）/ 30s 四条件空闲（无流式 ∧ 无草稿 ∧ 无焦点 ∧ 无 hover）→ 3s 预告
//（淡化 + 提示，任一条件恢复即取消）→ 收球 / 点球：未读直达 S2 否则回 S1/S0 /
// 鼠标离开不收起（鼠标位置 ≠ 注意力归属）。
//
// 球面信号（1.35 用户裁决）：流式中 = 官方 StateDot ongoing spinner（同源动效
// 词汇）；流式停止 ∧ 未读 = 右上角官方 warning 圆点（官方 unread 指示词汇——
// sidebar pendingInteraction→warning 同源），查看（点球/展开）即消失；未读面
// 流式增量与非流式补账合并记账。
//
// 标题栏：左「—」+ 会话 title（1.41 用户裁决——header 左侧当前会话标题，官方
// sessions.list title/displayTitle 口径，切换/重命名经既有订阅实时更新；单行溢出
// 裁剪按 DESIGN.md PathLabel 规格）、中热区（承载开合 affordance）、右「⧉」；热区
// 光标 = 应用风格 chevron
// 自定义光标（styles.ts 注入的 svg data-uri cursor，随主题暗色锚切换），tooltip =
// 应用风格浮层（跟随光标，非原生 title）。样式令牌化（--dsw-alias-*）随主题。
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives'
import { SurrogateComposer } from './official-input/surrogate-composer.js'
import { FactoryChatView, GROW_RESERVE_PX } from './factory-bridge.js'
import type { SuperComposerDataFace } from './data-face.js'

export type MiniComposerPhase = 's0' | 's1' | 's2' | 'ball'

declare const __DSH_FORGE_BUILD_REV__: string | undefined

/**
 * 构建版本戳解析（data-dscf-rev，供用户/排查者肉眼对账当前构建）：
 * ① 壳掌舵装载的 bundle URL ?rev=（= apps/web 构建期 __DSH_FORGE_BUILD_REV__ 缓存戳
 * ——脚本标签常驻 DOM，真机装载必命中）；② 同名全局（若宿主以 define 注入）；
 * ③ 兜底 "unknown"（单测等无装载链环境——属性仍在场非空）。
 */
function resolveBuildRev(): string {
  const src = document.querySelector<HTMLScriptElement>(
    'script[src*="super-composer-client.js"]',
  )?.src
  const fromUrl = src?.match(/[?&]rev=([^&]+)/)?.[1]
  if (fromUrl !== undefined && fromUrl !== '')
    return decodeURIComponent(fromUrl)
  if (
    typeof __DSH_FORGE_BUILD_REV__ === 'string' &&
    __DSH_FORGE_BUILD_REV__ !== ''
  ) {
    return __DSH_FORGE_BUILD_REV__
  }
  return 'unknown'
}

/** 会话消息投影（同 binding eventSource 快照切片——宿主任务注入数据渠道）。 */
export interface MiniComposerMessage {
  readonly id: string
  readonly role: 'user' | 'assistant'
  readonly content: string
}

/** 替身属性面（状态输入全部注入——组件不感知 cordis 服务与数据渠道装配）。 */
export interface MiniComposerProps {
  /** 会话 title（标题栏左侧展示——官方 sessions.list title/displayTitle 口径） */
  readonly title: string
  /** 共享草稿（同草稿机投影；空串 = 无草稿） */
  readonly draft: string
  /** 草稿内引用 chip 数量（occurrences 投影；>0 = active 判据之一） */
  readonly chipCount: number
  /** 当前会话消息流（非空 = 可展开判定 + active 判据） */
  readonly messages: readonly MiniComposerMessage[]
  /** 流式进行中（钉死一切自动收起） */
  readonly streaming: boolean
  /** 草稿变更（同草稿机 setDraft 同径；caret = 光标偏移——mention 官方检测入口） */
  readonly onDraftChange: (text: string, caret?: number) => void
  /** 发送（官方发送链 submit 同径；空草稿不触发） */
  readonly onSend: (text: string) => void
  /**
   * mention 菜单同壳面（官方 inputTriggers controller 模型投影——data-face
   * mentionMenuOf 组装；菜单闭/服务缺席 = undefined 不渲染）。候选与开合全在
   * 官方 controller：↑↓/Enter/Esc 走 arbitrate，点击走 pick——替身零自造源。
   */
  readonly mention?: MiniMentionMenu
  /**「⧉」退出全屏（恢复常规模式视图） */
  readonly onExitFullscreen: () => void
  /**
   * 替身 composer 数据面（官方 InputBar/DraftEditor 复制件宿主——挂载方为替身
   * 创建的专用实例，单订阅者契约；缺席 = 不渲染输入区）。
   */
  readonly composer?: SuperComposerDataFace
  /**
   * 挂载层草稿同步信号扇出（fix-19 单一数据面收敛：复制件模型经此取官方机器
   * 变更，不再私挂第二份数据面订阅；缺席 = 复制件直订 composer face）。
   */
  readonly subscribeSync?: (listener: () => void) => () => void
  /** 空闲阈值 ms（默认 30_000；测试注入缩短） */
  readonly idleMs?: number
  /** 预告时长 ms（默认 3_000；测试注入缩短） */
  readonly previewMs?: number
  /**
   * 1.47 引用自动展开：expandRequest 计数变化 = 选区菜单「添加到对话」插入成功
   * （挂载层 surfaceOnReference 触发）——替身收起时直接回卡片输入态（chip 落稿
   * 可见），计数值不变不动作（不重复展开）。
   */
  readonly expandRequest?: number
  /** 展开卡体收回球态（「—」/Esc/idle 收球——挂载层现身豁免解除，恢复常规门控） */
  readonly onCollapseFromCard?: () => void
  /** 折叠态读数上报（挂载层现身判据探测——门控隐藏期视同收起；每次渲染同步） */
  readonly reportCollapsed?: (collapsed: boolean) => void
  /**
   * fix-21（bug 0cf1818b）：S2 对话态收起（FactoryChatView 卸载）信号——挂载层
   * 据此重绑 shell editor root（S2 官方 composer 副本卸载置 null 后主视图官方
   * composer 空白）。
   */
  readonly onS2FactoryUnmount?: () => void
}

/** 视觉态（collapsed = C 球；expanded = 消息流展开） */
interface MiniComposerView {
  collapsed: boolean
  expanded: boolean
  preview: boolean
}

/** 视图状态补丁器（状态机收敛出口——全部转换经此落账）。 */
type ViewPatcher = (patch: Partial<MiniComposerView>) => void

/** 热区 tooltip 状态（跟随光标的应用风格浮层）。 */
interface HotzoneTooltipState {
  x: number
  y: number
  label: string
}

/** mention 菜单同壳面（官方 inputTriggers controller 模型投影——data-face 组装）。 */
export interface MiniMentionMenu {
  readonly open: boolean
  readonly groups: readonly {
    readonly source: string
    readonly items: readonly {
      readonly name: string
      readonly label?: string
      readonly description?: string
    }[]
  }[]
  readonly highlight: { readonly source: string; readonly index: number } | null
  onArbitrate(
    key: 'up' | 'down' | 'enter' | 'escape',
  ): 'consumed' | 'pick-highlighted' | 'pass'
  onPick(source: string, index: number): void
}

/**
 * 草稿分段（bug 49368004）：quote 引用 token（`〔引用：label〕`——quote-reference
 * mentionTextOf 序列化形状同形镜像，bug aced6f28 形状改判：旧 `@[label](quote:uuid)`
 * 与官方 projectUserText file-chip 投影形状集碰撞且 uuid 明面暴露）与普通明文拆开，
 * 供叠加层把明文段替换为原子 chip 渲染。
 * 官方 file mention `@"path"` / session wire `@[..](dsh-session:..)` 语法不误伤（新
 * 形状不含 `@`，形状集零交集）。
 */
export type QuoteSegment =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'quote'; readonly raw: string; readonly label: string }

const QUOTE_TOKEN_RE = /〔引用：([^〕\n]*)〕/g

export function splitQuoteSegments(draft: string): readonly QuoteSegment[] {
  const segments: QuoteSegment[] = []
  let cursor = 0
  for (const match of draft.matchAll(QUOTE_TOKEN_RE)) {
    const start = match.index
    if (start > cursor)
      segments.push({ kind: 'text', text: draft.slice(cursor, start) })
    segments.push({ kind: 'quote', raw: match[0], label: match[1] ?? '' })
    cursor = start + match[0].length
  }
  if (cursor < draft.length)
    segments.push({ kind: 'text', text: draft.slice(cursor) })
  return segments
}

/** active 判据：加 chip ∨ 草稿非空 ∨ 有消息（proposal 状态机表 S1 进入条件）。 */
export function isCardActive(
  props: Pick<MiniComposerProps, 'draft' | 'chipCount' | 'messages'>,
): boolean {
  return (
    props.chipCount > 0 ||
    props.draft.trim() !== '' ||
    props.messages.length > 0
  )
}

/** 可展开判定：标题栏开合热区仅在替身消息流非空（发过消息）时激活。 */
export function isExpandable(
  props: Pick<MiniComposerProps, 'messages'>,
): boolean {
  return props.messages.length > 0
}

/** 四条件空闲判据：无流式 ∧ 无草稿 ∧ 无焦点 ∧ 无 hover（proposal 转换表空闲行）。 */
export function isIdleEligible(
  props: Pick<MiniComposerProps, 'draft' | 'streaming'>,
  focus: boolean,
  hover: boolean,
): boolean {
  return !props.streaming && props.draft.trim() === '' && !focus && !hover
}

/** 四态派生（纯函数——状态机表逐条映射）。 */
export function derivePhase(
  props: Pick<MiniComposerProps, 'draft' | 'chipCount' | 'messages'>,
  view: MiniComposerView,
): MiniComposerPhase {
  if (view.collapsed) return 'ball'
  if (isExpandable(props) && view.expanded) return 's2'
  if (isCardActive(props)) return 's1'
  return 's0'
}

/** 30s 空闲 / 3s 预告默认时序（proposal 转换表）。 */
export const DEFAULT_IDLE_MS = 30_000
export const DEFAULT_PREVIEW_MS = 3_000

/** 悬浮球 glyph（官方图标清单无独立 chat-bubble 语义件——按 DESIGN.md 自绘刻度：16px、1px 描边、currentColor）。 */
function BallGlyph(): React.JSX.Element {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M2.5 3.5h11v7h-6l-3 2.8v-2.8h-2z"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** 标题栏实测高 + S2 增高上限锚 hook（1.34 尺寸锚——dscf-header 底缘，DOM 锚核销后
 * 定值；happy-dom 等无布局环境回落 40px 定值。增高上限 = 100dvh - 底部留白 - 标题栏
 * 高——再减 factory-bridge 的 GROW_RESERVE 顶缘留白，不顶格；fix-22 数值面 = 同源
 * 数值锚，实测内容高 ≥ 上限时展开高度一次钳到上限，不经 .25s 渐进中间值）。 */
function useHeaderHeight(phase: MiniComposerPhase): {
  headerRef: React.MutableRefObject<HTMLDivElement | null>
  headerH: number
  grownMaxHeight: string
  maxHeightPx: number | undefined
} {
  const headerRef = useRef<HTMLDivElement | null>(null)
  const [headerH, setHeaderH] = useState(40)
  useLayoutEffect(() => {
    if (phase === 's0') return
    const measure = (): void => {
      const measured = headerRef.current?.offsetHeight ?? 0
      if (measured > 0) setHeaderH(measured)
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [phase])
  return {
    headerRef,
    headerH,
    grownMaxHeight: `calc(100dvh - var(--dsw-space-6, 24px) - ${headerH}px)`,
    maxHeightPx:
      typeof window !== 'undefined' && Number.isFinite(window.innerHeight)
        ? Math.max(0, window.innerHeight - 24 - headerH - GROW_RESERVE_PX)
        : undefined,
  }
}

/** 发送触发增高追踪：S2 展开期间消息流增长（发送落账/流式回复）→ grown；收起复位，
 * 再展开（无新消息）回初始块。热区展开既有消息流不误触发（离开展开态时同步基线）。 */
function useGrownTracking(args: {
  expanded: boolean
  messageCount: number
  manualExpandSeq: number
}): boolean {
  const { expanded, messageCount, manualExpandSeq } = args
  const [grown, setGrown] = useState(false)
  const seenMessagesRef = useRef(0)
  useEffect(() => {
    if (!expanded) {
      seenMessagesRef.current = messageCount
      setGrown(false)
      return
    }
    if (messageCount > seenMessagesRef.current) setGrown(true)
    seenMessagesRef.current = messageCount
  }, [expanded, messageCount])
  // fix-22：手动展开即增高（grown 置位）——历史消息内容自然高 ≥ 上限时经
  // maxHeightPx 数值钳制直达最大高度，不经渐进增长（1.40 渐进语义不回归）。
  useEffect(() => {
    if (manualExpandSeq > 0 && expanded) setGrown(true)
  }, [manualExpandSeq, expanded])
  return grown
}

/** 未读追踪（1.35 合并语义）：球态期间消息流增长（流式增量 ∨ 非流式补账）= 未读；
 * 卡体在场即清账（seen = 当前消息数）。圆点面 = 未读 ∧ 非流式（流式期间球面由
 * spinner 动效承担，停止后未读转圆点提示——查看（点球/展开）即消失）。 */
function useUnreadTracking(collapsed: boolean, messageCount: number): boolean {
  const [unread, setUnread] = useState(false)
  const seenCountRef = useRef(0)
  useEffect(() => {
    if (collapsed) {
      if (messageCount > seenCountRef.current) setUnread(true)
      return
    }
    seenCountRef.current = messageCount
    setUnread(false)
  }, [collapsed, messageCount])
  return unread
}

/** 折叠态读数上报 + 收球转段上报（挂载层现身判据/豁免解除探测——1.45 语义保留）。 */
function useCollapseReporting(
  collapsed: boolean,
  reportCollapsed: ((collapsed: boolean) => void) | undefined,
  onCollapseFromCard: (() => void) | undefined,
): void {
  const wasCollapsedRef = useRef(true)
  useEffect(() => {
    reportCollapsed?.(collapsed)
    if (!wasCollapsedRef.current && collapsed) onCollapseFromCard?.()
    wasCollapsedRef.current = collapsed
  })
}

/** 空闲时序：四条件连续满足 idleMs → 预告；预告期间任一条件恢复即取消；预告满
 * previewMs → 收球。流式钉死 = streaming 使四条件恒不满足，两条链全停。 */
function useIdleCollapse(args: {
  collapsed: boolean
  preview: boolean
  idle: boolean
  idleMs: number
  previewMs: number
  setViewSafe: ViewPatcher
}): void {
  const { collapsed, preview, idle, idleMs, previewMs, setViewSafe } = args
  useEffect(() => {
    if (collapsed || preview || !idle) return
    const timer = setTimeout(() => setViewSafe({ preview: true }), idleMs)
    return () => clearTimeout(timer)
  }, [idle, collapsed, preview, idleMs, setViewSafe])

  useEffect(() => {
    if (!preview) return
    if (!idle) {
      // 任一条件恢复即取消预告（可拦截）
      setViewSafe({ preview: false })
      return
    }
    const timer = setTimeout(
      () => setViewSafe({ preview: false, collapsed: true }),
      previewMs,
    )
    return () => clearTimeout(timer)
  }, [preview, idle, previewMs, setViewSafe])
}

/** Esc 逐层退：S2 → S1（只留标题栏 + 输入区）→ C；球态不再动作。mention 菜单开 =
 * 菜单 Esc 优先（复制件 keymap 内官方 arbitrate 消费）——状态机不动作。 */
function useEscapeCollapse(args: {
  collapsed: boolean
  expanded: boolean
  mentionOpen: boolean
  setViewSafe: ViewPatcher
}): void {
  const { collapsed, expanded, mentionOpen, setViewSafe } = args
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || collapsed) return
      if (mentionOpen) return
      event.preventDefault()
      if (expanded) setViewSafe({ expanded: false, preview: false })
      else setViewSafe({ collapsed: true, preview: false })
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [collapsed, expanded, mentionOpen, setViewSafe])
}

/** C 悬浮球（1.35 用户裁决）：流式 = 官方 StateDot ongoing spinner（同源动效词汇）；
 * 流式停止 ∧ 未读 = 官方 warning 圆点；点球——未读直达 S2，否则回 S1/S0。 */
function MiniComposerBall(props: {
  streaming: boolean
  unread: boolean
  expandable: boolean
  onOpen: (openExpanded: boolean) => void
}): React.JSX.Element {
  const showUnreadDot = props.unread && !props.streaming
  return (
    <div
      data-testid="dscf-root"
      data-phase="ball"
      data-dscf-rev={resolveBuildRev()}
    >
      <button
        type="button"
        data-testid="dscf-ball"
        data-streaming={props.streaming ? 'true' : undefined}
        data-unread={showUnreadDot ? 'true' : undefined}
        aria-label={
          props.streaming
            ? '回复生成中，展开对话'
            : props.unread
              ? '有新回复，展开对话'
              : '展开对话'
        }
        onClick={(): void => props.onOpen(props.expandable && props.unread)}
        style={{
          position: 'fixed',
          right: 'var(--dsw-space-6, 24px)',
          bottom: 'var(--dsw-space-6, 24px)',
          // 层叠修正（bug ba885f7d ③ + fix-8）：fixed 球/卡须浮出 dock pane 层叠上下文
          //——常规 doc pane 族之上，且全屏呈现态 dock layer 升至 40（官方 sidebar-right
          // panel [data-sidebar-right-panel=fullscreen] --dsh-dockkit-dock-layer:40），
          // 取 50 盖过全屏内容（float 层 60 仍在其上，官方弹层不被压）。
          zIndex: 50,
          width: 44,
          height: 44,
          borderRadius: 'var(--dsw-radius-panel, 28px)',
          border: '0.5px solid var(--dsw-alias-border-l2)',
          background: 'var(--dsw-alias-bg-layer-1)',
          color: 'var(--dsw-alias-label-primary)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          boxShadow: 'var(--dsw-alias-shadow-menu, 0 4px 16px rgba(0,0,0,.08))',
        }}
      >
        {props.streaming ? (
          <StateDot state="ongoing" size={20} />
        ) : (
          <BallGlyph />
        )}
        {showUnreadDot ? (
          <span
            data-testid="dscf-ball-unread"
            style={{
              position: 'absolute',
              top: 3,
              right: 3,
              display: 'flex',
              padding: 1.5,
              borderRadius: '50%',
              background: 'var(--dsw-alias-bg-layer-1)',
            }}
          >
            <StateDot state="warning" size={9} />
          </span>
        ) : null}
      </button>
    </div>
  )
}

/** 标题栏（「—」/ 会话 title / 中热区（承载开合 affordance + tooltip）/「⧉」）。 */
function MiniComposerHeader(props: {
  title: string
  headerRef: React.MutableRefObject<HTMLDivElement | null>
  expanded: boolean
  expandable: boolean
  onHotzoneClick: () => void
  onHotzoneMove: (x: number, y: number, label: string) => void
  onHotzoneLeave: () => void
  onMinimize: () => void
  onExitFullscreen: () => void
}): React.JSX.Element {
  const hotzoneClass =
    'dscf-hotzone' +
    (props.expandable
      ? props.expanded
        ? ' dscf-hotzone-collapse'
        : ' dscf-hotzone-expand'
      : '')
  const tooltipLabel = props.expanded ? '收起对话' : '展开对话'
  return (
    <div
      ref={props.headerRef}
      data-testid="dscf-header"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        padding: '4px 8px',
      }}
    >
      <button
        type="button"
        data-testid="dscf-minimize"
        aria-label="收成悬浮球"
        onClick={props.onMinimize}
        style={headerBtnStyle}
      >
        —
      </button>
      <span
        data-testid="dscf-title"
        style={{
          flex: '0 1 auto',
          minWidth: 0,
          maxWidth: '40%',
          fontSize: 13,
          lineHeight: '20px',
          fontWeight: 500,
          color: 'var(--dsw-alias-label-primary)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          userSelect: 'none',
        }}
      >
        {props.title}
      </span>
      <div
        data-testid="dscf-hotzone"
        className={hotzoneClass}
        onClick={props.onHotzoneClick}
        onMouseMove={(event): void => {
          if (!props.expandable) return
          props.onHotzoneMove(event.clientX, event.clientY, tooltipLabel)
        }}
        onMouseLeave={props.onHotzoneLeave}
        style={{
          flex: 1,
          display: 'flex',
          justifyContent: 'center',
          padding: '6px 0',
          userSelect: 'none',
        }}
      />
      <button
        type="button"
        data-testid="dscf-fullscreen"
        aria-label="退出全屏"
        onClick={props.onExitFullscreen}
        style={headerBtnStyle}
      >
        ⧉
      </button>
    </div>
  )
}

/** 热区 tooltip 浮层（应用风格——跟随光标，非原生 title）。 */
function HotzoneTooltip(props: HotzoneTooltipState): React.JSX.Element {
  return (
    <div
      data-testid="dscf-tooltip"
      style={{
        position: 'fixed',
        left: props.x + 12,
        top: props.y + 14,
        padding: '3px 8px',
        fontSize: 12,
        lineHeight: '18px',
        borderRadius: 'var(--dsw-radius-sm, 8px)',
        border: '0.5px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-layer-1)',
        color: 'var(--dsw-alias-label-primary)',
        boxShadow: 'var(--dsw-alias-shadow-menu, 0 4px 16px rgba(0,0,0,.08))',
        pointerEvents: 'none',
        zIndex: 10,
      }}
    >
      {props.label}
    </div>
  )
}

/** mention 同壳菜单视图（官方 controller 模型——替身零自造候选源）。 */
function MiniMentionList(props: {
  mention: MiniMentionMenu
}): React.JSX.Element {
  const mention = props.mention
  return (
    <div
      data-testid="dscf-mention"
      role="listbox"
      style={{
        margin: '0 16px',
        maxHeight: '30vh',
        overflowY: 'auto',
        borderRadius: 'var(--dsw-radius-md, 12px)',
        border: '0.5px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-layer-1)',
        boxShadow: 'var(--dsw-alias-shadow-menu, 0 4px 16px rgba(0,0,0,.08))',
      }}
    >
      {mention.groups.map((group) => (
        <div key={group.source}>
          {group.items.map((item, index) => {
            const highlighted =
              mention.highlight !== null &&
              mention.highlight?.source === group.source &&
              mention.highlight?.index === index
            return (
              <div
                key={item.name}
                role="option"
                aria-selected={highlighted}
                data-testid={`dscf-mention-item-${group.source}-${index}`}
                onClick={(): void => mention.onPick(group.source, index)}
                style={{
                  padding: '4px 10px',
                  fontSize: 13,
                  lineHeight: '20px',
                  cursor: 'pointer',
                  background: highlighted
                    ? 'var(--dsw-alias-bg-layer-2, rgba(0,0,0,.04))'
                    : 'transparent',
                  color: 'var(--dsw-alias-label-primary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {item.label ?? item.name}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

/** S2 工厂对话区（官方 conversation.content 工厂宿主——slots 复用裁决 1.30——经
 * shell.overlay 桥 portal 渲染，消息流/composer bar 官方子槽自供；1.28 复制件消息
 * 渲染与 S2 复制件输入区退役。1.34 布局融合：composer 与 chat-view 同一平面，上限 =
 * 标题栏底部分隔线锚减顶缘留白（grownMaxHeight + factory-bridge GROW_RESERVE））。 */
function MiniComposerFactorySeat(props: {
  card: MiniComposerProps
  grown: boolean
  grownMaxHeight: string
  maxHeightPx: number | undefined
}): React.JSX.Element {
  return (
    <FactoryChatView
      streaming={props.card.streaming}
      grown={props.grown}
      grownMaxHeight={props.grownMaxHeight}
      maxHeightPx={props.maxHeightPx}
      onFactoryUnmount={props.card.onS2FactoryUnmount}
    />
  )
}

/** S0/S1 简易态输入区（官方 InputBar/DraftEditor 复制件宿主——fix-12 用户裁决
 * 源码复制径：quote chip 原生原子渲染（Lexical ReferenceChipNode 装饰器 portal），
 * 发送钮/输入形态与官方同源；官方工厂无裁剪缝——declaring-is-claiming 红线）。 */
function MiniComposerInputSeat(props: {
  card: MiniComposerProps
  onComposerSubmitted: () => void
  onFocusChange: (focused: boolean) => void
}): React.JSX.Element {
  const card = props.card
  if (card.composer === undefined) return <></>
  return (
    <SurrogateComposer
      face={card.composer}
      subscribeSync={card.subscribeSync}
      streaming={card.streaming}
      onSubmitted={props.onComposerSubmitted}
      onFocusChange={props.onFocusChange}
    />
  )
}

/** 展开卡体视图（S0/S1/S2——标题栏 + 预告条 + 工厂对话 + mention 菜单 + 输入区）。 */
function MiniComposerCardBody(props: {
  card: MiniComposerProps
  phase: MiniComposerPhase
  expanded: boolean
  preview: boolean
  grown: boolean
  grownMaxHeight: string
  maxHeightPx: number | undefined
  headerRef: React.MutableRefObject<HTMLDivElement | null>
  tooltip: HotzoneTooltipState | null
  onHoverStart: () => void
  onHoverOut: (event: React.MouseEvent<HTMLDivElement>) => void
  onHotzoneClick: () => void
  onHotzoneMove: (x: number, y: number, label: string) => void
  onHotzoneLeave: () => void
  onMinimize: () => void
  onComposerSubmitted: () => void
  onFocusChange: (focused: boolean) => void
}): React.JSX.Element {
  const card = props.card
  return (
    <div
      data-testid="dscf-root"
      data-phase={props.phase}
      data-dscf-rev={resolveBuildRev()}
      data-previewing={props.preview ? 'true' : 'false'}
      onMouseOver={props.onHoverStart}
      onMouseOut={props.onHoverOut}
      style={{
        position: 'fixed',
        left: '50%',
        bottom: 'var(--dsw-space-6, 24px)',
        transform: 'translateX(-50%)',
        zIndex: 50,
        width: 'min(860px, 94vw)',
        borderRadius: 'var(--dsw-radius-lg, 16px)',
        border: '0.5px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-layer-1)',
        color: 'var(--dsw-alias-label-primary)',
        boxShadow:
          'var(--dsw-alias-shadow-menu, 0 4px 16px rgba(0,0,0,.08)), 0 12px 32px rgba(0,0,0,.08)',
        opacity: props.preview ? 0.3 : 1,
        transition: 'opacity .2s var(--ds-ease-in-out, ease)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {props.phase !== 's0' ? (
        <MiniComposerHeader
          title={card.title}
          headerRef={props.headerRef}
          expanded={props.expanded}
          expandable={isExpandable(card)}
          onHotzoneClick={props.onHotzoneClick}
          onHotzoneMove={props.onHotzoneMove}
          onHotzoneLeave={props.onHotzoneLeave}
          onMinimize={props.onMinimize}
          onExitFullscreen={card.onExitFullscreen}
        />
      ) : null}

      {props.tooltip !== null ? (
        <HotzoneTooltip
          x={props.tooltip.x}
          y={props.tooltip.y}
          label={props.tooltip.label}
        />
      ) : null}

      {props.preview ? (
        <div
          data-testid="dscf-preview"
          style={{
            textAlign: 'center',
            fontSize: 12,
            lineHeight: '18px',
            color: 'var(--dsw-alias-label-tertiary)',
            padding: '2px 0',
          }}
        >
          即将收起 · 移入即保留
        </div>
      ) : null}

      {props.expanded ? (
        <MiniComposerFactorySeat
          card={card}
          grown={props.grown}
          grownMaxHeight={props.grownMaxHeight}
          maxHeightPx={props.maxHeightPx}
        />
      ) : null}

      {card.mention?.open === true ? (
        <MiniMentionList mention={card.mention} />
      ) : null}

      {!props.expanded ? (
        <div style={{ padding: '0 16px 12px' }}>
          <MiniComposerInputSeat
            card={card}
            onComposerSubmitted={props.onComposerSubmitted}
            onFocusChange={props.onFocusChange}
          />
        </div>
      ) : null}
    </div>
  )
}

/** 一体卡替身组件（状态机本体——四态渲染子组件与交互 hooks 见下方拆分件）。 */
export function MiniComposerCard(props: MiniComposerProps): React.JSX.Element {
  const idleMs = props.idleMs ?? DEFAULT_IDLE_MS
  const previewMs = props.previewMs ?? DEFAULT_PREVIEW_MS
  const [view, setView] = useState<MiniComposerView>({
    collapsed: false,
    expanded: false,
    preview: false,
  })
  const [focused, setFocused] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [tooltip, setTooltip] = useState<HotzoneTooltipState | null>(null)

  const phase = derivePhase(props, view)
  const expandable = isExpandable(props)
  const expanded = phase === 's2'

  const { headerRef, grownMaxHeight, maxHeightPx } = useHeaderHeight(phase)

  const [manualExpandSeq, setManualExpandSeq] = useState(0)
  const manualExpand = useCallback((): void => {
    setManualExpandSeq((seq) => seq + 1)
  }, [])
  const grown = useGrownTracking({
    expanded,
    messageCount: props.messages.length,
    manualExpandSeq,
  })
  const unread = useUnreadTracking(view.collapsed, props.messages.length)
  const collapsedNow = view.collapsed
  useCollapseReporting(
    collapsedNow,
    props.reportCollapsed,
    props.onCollapseFromCard,
  )

  // 1.47 引用自动展开：expandRequest 计数变化（收起替身收到「添加到会话」插入成功
  // 信号）→ 直接回卡片输入态（跳过球态中间步，chip 落稿可见）；计数不变不动作。
  const expandSeq = props.expandRequest ?? 0

  const setViewSafe = useCallback<ViewPatcher>((patch) => {
    setView((prev) => ({ ...prev, ...patch }))
  }, [])

  useEffect(() => {
    if (expandSeq > 0)
      setViewSafe({ collapsed: false, expanded: false, preview: false })
  }, [expandSeq, setViewSafe])

  const idle = isIdleEligible(props, focused, hovered)
  useIdleCollapse({
    collapsed: view.collapsed,
    preview: view.preview,
    idle,
    idleMs,
    previewMs,
    setViewSafe,
  })
  useEscapeCollapse({
    collapsed: view.collapsed,
    expanded: view.expanded,
    mentionOpen: props.mention?.open === true,
    setViewSafe,
  })

  // 标题栏热区点击（可展开判定 = 消息流非空；不可展开纯展示零动作）。
  const onHotzoneClick = useCallback((): void => {
    if (!expandable) return
    if (!view.expanded) manualExpand()
    setViewSafe({ expanded: !view.expanded, preview: false })
  }, [expandable, view.expanded, manualExpand, setViewSafe])

  if (collapsedNow) {
    return (
      <MiniComposerBall
        streaming={props.streaming}
        unread={unread}
        expandable={expandable}
        onOpen={(openExpanded): void =>
          setViewSafe({
            collapsed: false,
            expanded: openExpanded,
            preview: false,
          })
        }
      />
    )
  }

  return (
    <MiniComposerCardBody
      card={props}
      phase={phase}
      expanded={expanded}
      preview={view.preview}
      grown={grown}
      grownMaxHeight={grownMaxHeight}
      maxHeightPx={maxHeightPx}
      headerRef={headerRef}
      tooltip={tooltip}
      onHoverStart={(): void => setHovered(true)}
      onHoverOut={(event): void => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null))
          return
        setHovered(false)
      }}
      onHotzoneClick={onHotzoneClick}
      onHotzoneMove={(x, y, label): void => setTooltip({ x, y, label })}
      onHotzoneLeave={(): void => setTooltip(null)}
      onMinimize={(): void => setViewSafe({ collapsed: true, preview: false })}
      onComposerSubmitted={(): void =>
        setViewSafe({ expanded: true, preview: false })
      }
      onFocusChange={setFocused}
    />
  )
}

const headerBtnStyle: React.CSSProperties = {
  flex: 'none',
  width: 26,
  height: 26,
  border: 'none',
  background: 'transparent',
  color: 'var(--dsw-alias-label-tertiary)',
  borderRadius: 'var(--dsw-radius-xs, 4px)',
  cursor: 'pointer',
  fontSize: 13,
  lineHeight: '20px',
}
