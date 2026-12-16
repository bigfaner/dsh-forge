// 页面框架：五插槽组装成整页（顶栏壳、主区、页内视图位、会话位、覆盖层宿主）；只消费插槽，不取数、不含业务语义。
// 排布以业务容器实际宽度为准：纯函数判定经容器观察（ResizeObserver）落 data-dswf-arrange，折叠以 data-collapsed 表达。
import { useEffect, useRef, useState } from 'react'
import type { ReactElement, ReactNode, RefObject } from 'react'
import { arrangeModeOf } from './arrange.js'
import type { WorkbenchArrangeMode } from './arrange.js'
import { ensureWorkbenchStyles } from './styles.js'
import { WorkbenchOverlay } from './overlay.js'
import type { WorkbenchPhase } from './overlay.js'
import { WorkbenchTopbar } from './topbar.js'
import { BlockCardHeader } from '../atomic/index.js'
import type { ForgeWorkbenchProps, WorkbenchSlots } from '../skeleton/slots.js'

export type WorkbenchBlockKind = 'roadmap' | 'specs' | 'attention' | 'bugs'

/** 主区块位区块槽：并排排通栏｜两列｜通栏，堆叠纵向且次要块折叠。 */
export interface WorkbenchBlockSpec {
  readonly title?: string
  readonly count?: number
  readonly kind?: WorkbenchBlockKind
  readonly secondary?: boolean
  readonly content?: ReactNode
}

export interface WorkbenchFrameProps extends ForgeWorkbenchProps {
  readonly slots: WorkbenchSlots
  readonly phase?: WorkbenchPhase
  readonly stateMessage?: string
  readonly onRetry?: () => void
  readonly blocks?: readonly WorkbenchBlockSpec[]
  /** 容器宽度显式覆盖（测试与壳底座宽度预设）；缺省经 ResizeObserver 观察实际容器。 */
  readonly containerWidth?: number
}

const WORKBENCH_DEFAULT_BLOCKS: readonly WorkbenchBlockSpec[] = [{}, {}, {}, {}]

function useArrangeMode(
  rootRef: RefObject<HTMLDivElement | null>,
  override: number | undefined,
): WorkbenchArrangeMode {
  const [width, setWidth] = useState(override ?? 0)
  useEffect(() => {
    if (override !== undefined) {
      setWidth(override)
      return
    }
    const el = rootRef.current
    if (el === null) return
    setWidth(el.clientWidth)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width
      if (next !== undefined) setWidth(next)
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
    }
  }, [override, rootRef])
  return arrangeModeOf(width)
}

export function WorkbenchFrame(props: WorkbenchFrameProps): ReactElement {
  ensureWorkbenchStyles()
  const rootRef = useRef<HTMLDivElement>(null)
  const arrangeMode = useArrangeMode(rootRef, props.containerWidth)
  const blocks = props.blocks ?? WORKBENCH_DEFAULT_BLOCKS
  return (
    <div
      ref={rootRef}
      className="dswf-wb"
      data-dswf-workbench-frame={props.entry.id}
      data-dswf-arrange={arrangeMode}
      data-dswf-active={props.active ? '' : undefined}
    >
      <WorkbenchTopbar>{props.slots.header}</WorkbenchTopbar>
      <div className="dswf-wb-body">
        <main className="dswf-wb-main" data-dswf-workbench-main="">
          <WorkbenchOverlay
            phase={props.phase}
            message={props.stateMessage}
            onRetry={props.onRetry}
          >
            <div className="dswf-wb-scroll">
              <div
                className="dswf-wb-pageviews"
                data-dswf-workbench-pageviews=""
              >
                {props.slots.pageViews}
              </div>
              <div className="dswf-wb-blocks" data-dswf-workbench-blocks="">
                {blocks.map((block, index) => (
                  <section
                    key={index}
                    className="dswf-wb-block"
                    data-dswf-block={index}
                    data-dswf-block-kind={block.kind}
                    data-collapsed={
                      arrangeMode === 'stacked' && block.secondary === true
                        ? ''
                        : undefined
                    }
                  >
                    {block.title === undefined ? null : (
                      <BlockCardHeader
                        title={block.title}
                        count={block.count}
                      />
                    )}
                    <div className="dswf-wb-block-body">
                      {block.content ?? null}
                    </div>
                  </section>
                ))}
              </div>
            </div>
          </WorkbenchOverlay>
          <div
            className="dswf-wb-overlays"
            data-dswf-workbench-overlays=""
            data-dsh-no-drag=""
          >
            {props.slots.overlay}
          </div>
        </main>
        {props.slots.session === null ? null : (
          <aside className="dswf-wb-session" data-dswf-workbench-session="">
            {props.slots.session}
          </aside>
        )}
      </div>
    </div>
  )
}
