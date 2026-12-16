// detail/detail-modal —— 四个详情浮层与任务弹窗共用的官方 Modal 壳（能力边界经官方
// src/Modal.tsx + useModalLayer.ts 源码核销）：portal 到 document.body 天然挂在 M1 裁剪
// 容器之外；官方 per-document 层栈只关栈顶——多层叠开 Esc 逐层关闭零自建机械；焦点经
// [data-modal-autofocus] 落浮层本身、关闭还焦点；onKeyDownCapture 捕获缝消费 Esc 后
// preventDefault 使官方 document 监听短路；backdropBlur=false 置 inline none。
import { useLayoutEffect, useMemo, useReducer, useRef } from 'react'
import type {
  KeyboardEvent as ReactKeyboardEvent,
  ReactElement,
  ReactNode,
} from 'react'
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { EscSeamProvider } from './esc-seam.js'
import type { EscSeamHandler } from './esc-seam.js'
import { acquireDetailLayer, subscribeDetailLayers } from './layer-stack.js'
import type { DetailLayerHandle } from './layer-stack.js'
import { ensureWorkbenchDetailStyles } from './styles.js'

export type DetailLayerWidth = 'wide' | 'regular' | 'compact'

const WIDTH_CLASS = {
  wide: 'dswf-ovl-wide',
  regular: 'dswf-ovl-regular',
  compact: 'dswf-ovl-compact',
} as const

export interface DetailModalProps {
  readonly open: boolean
  readonly onClose: () => void
  readonly title: string
  readonly closeLabel: string
  readonly width?: DetailLayerWidth
  readonly children?: ReactNode
}

interface ScrollSnapshot {
  readonly element: Element
  readonly top: number
  readonly left: number
}

const SCROLLABLE_OVERFLOW = new Set(['auto', 'scroll'])

function isScrollable(element: Element): boolean {
  const style = getComputedStyle(element)
  const scrollsY =
    SCROLLABLE_OVERFLOW.has(style.overflowY) &&
    element.scrollHeight > element.clientHeight
  const scrollsX =
    SCROLLABLE_OVERFLOW.has(style.overflowX) &&
    element.scrollWidth > element.clientWidth
  return scrollsY || scrollsX
}

function scrollSnapshotsFrom(origin: Element | null): ScrollSnapshot[] {
  const snapshots: ScrollSnapshot[] = []
  let node: Element | null = origin
  while (node !== null) {
    if (isScrollable(node)) {
      snapshots.push({
        element: node,
        top: node.scrollTop,
        left: node.scrollLeft,
      })
    }
    node = node.parentElement
  }
  const root = document.scrollingElement
  if (root !== null) {
    snapshots.push({
      element: root,
      top: root.scrollTop,
      left: root.scrollLeft,
    })
  }
  return snapshots
}

/** 叠层 blur 收敛：只有最底层保留官方 mask blur（层栈变化经订阅同步重渲）。 */
function useDetailLayerBlur(open: boolean): boolean {
  const [, rerender] = useReducer((count: number) => count + 1, 0)
  const handle = useRef<DetailLayerHandle | undefined>(undefined)
  useLayoutEffect(() => {
    if (!open) {
      handle.current?.release()
      handle.current = undefined
      rerender()
      return
    }
    handle.current = acquireDetailLayer()
    rerender()
    return subscribeDetailLayers(rerender)
  }, [open, rerender])
  useLayoutEffect(
    () => () => {
      handle.current?.release()
      handle.current = undefined
    },
    [],
  )
  return !(handle.current?.hasLayerBelow() ?? false)
}

export function DetailModal({
  open,
  onClose,
  title,
  closeLabel,
  width = 'regular',
  children,
}: DetailModalProps): ReactElement {
  ensureWorkbenchDetailStyles()
  const blur = useDetailLayerBlur(open)
  const seam = useMemo(() => ({ handlers: [] as EscSeamHandler[] }), [])
  const trigger = useRef<HTMLElement | null>(null)
  const scrollSnapshots = useRef<ScrollSnapshot[]>([])
  const wasOpen = useRef(false)
  // 触发元素与滚动位置必须在渲染期快照：官方焦点层 layout effect（子先于父）先移焦点入弹窗
  if (open && !wasOpen.current) {
    wasOpen.current = true
    const active = document.activeElement
    trigger.current = active instanceof HTMLElement ? active : null
    scrollSnapshots.current = scrollSnapshotsFrom(active)
  } else if (!open) {
    wasOpen.current = false
  }
  useLayoutEffect(() => {
    if (open) return
    const origin = trigger.current
    if (
      origin?.isConnected === true &&
      !origin.contains(document.activeElement) &&
      document.activeElement !== origin
    ) {
      // 官方层只在焦点留在弹窗内时还焦点；点遮罩等路径焦点落 body——壳兜底还回触发元素
      origin.focus({ preventScroll: true })
    }
    for (const snapshot of scrollSnapshots.current) {
      if (snapshot.element.isConnected) {
        snapshot.element.scrollTo({ top: snapshot.top, left: snapshot.left })
      }
    }
    scrollSnapshots.current = []
  }, [open])

  const onKeyDownCapture = (
    event: ReactKeyboardEvent<HTMLDivElement>,
  ): void => {
    const top = seam.handlers.at(-1)
    if (top !== undefined && top(event)) event.preventDefault()
  }

  return (
    <EscSeamProvider value={seam}>
      <Modal
        open={open}
        onClose={onClose}
        title={title}
        closeLabel={closeLabel}
        backdropBlur={blur}
        onKeyDownCapture={onKeyDownCapture}
        className={`dswf-ovl ${WIDTH_CLASS[width]}`}
      >
        <div
          tabIndex={-1}
          data-modal-autofocus=""
          data-dswf-detail-body=""
          className="dswf-ovl-focus"
        >
          {children}
        </div>
      </Modal>
    </EscSeamProvider>
  )
}
