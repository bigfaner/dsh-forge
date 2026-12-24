// 页面框架：四插槽组装成业务面板（顶栏壳、主区、页内视图位、覆盖层宿主）；只消费插槽，不取数、不含业务语义；会话区归宿主标准分栏，框架零自绘会话槽。
// 排布以业务容器实际宽度为准：纯函数判定经容器观察（ResizeObserver）落 data-dswf-arrange（堆叠态不折叠——用户裁决 2026-12-17 A）。
import { useEffect, useRef, useState } from 'react'
import type { ReactElement, ReactNode, RefObject } from 'react'
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import { arrangeModeOf } from './arrange.js'
import type { WorkbenchArrangeMode } from './arrange.js'
import { readCollapsed, writeCollapsed } from './collapse.js'
import { ensureWorkbenchStyles } from './styles.js'
import { WorkbenchOverlay } from './overlay.js'
import type { WorkbenchPhase } from './overlay.js'
import { WorkbenchTopbar } from './topbar.js'
import { BlockCardHeader } from '../atomic/index.js'
import {
  IconNewChatOutlineRegular,
  IconPanelLeftOutlineRegular,
} from '../atomic/icons.js'
import type { ForgeWorkbenchProps, WorkbenchSlots } from '../skeleton/slots.js'

export type WorkbenchBlockKind = 'roadmap' | 'specs' | 'attention' | 'bugs'

/** 主区块位区块槽：并排排通栏｜两列｜通栏，堆叠纵向单列（各块按内容高呈现，不折叠）。 */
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
  readonly onNewSession?: () => void
}

const WORKBENCH_DEFAULT_BLOCKS: readonly WorkbenchBlockSpec[] = [{}, {}, {}, {}]

/** 排布判定以业务容器实际宽度为准（ResizeObserver 现查——测试经夹具容器尺寸驱动，无测试驱动 props）。 */
function useArrangeMode(
  rootRef: RefObject<HTMLDivElement | null>,
): WorkbenchArrangeMode {
  const [width, setWidth] = useState(0)
  useEffect(() => {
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
  }, [rootRef])
  return arrangeModeOf(width)
}

export function WorkbenchFrame(props: WorkbenchFrameProps): ReactElement {
  ensureWorkbenchStyles()
  const rootRef = useRef<HTMLDivElement>(null)
  const arrangeMode = useArrangeMode(rootRef)
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const blocks = props.blocks ?? WORKBENCH_DEFAULT_BLOCKS
  const toggleCollapsed = (): void => {
    const next = !collapsed
    writeCollapsed(next)
    setCollapsed(next)
  }
  return (
    <div
      ref={rootRef}
      className="dswf-wb"
      data-dswf-workbench-frame={props.entry.id}
      data-dswf-arrange={arrangeMode}
      data-dswf-collapsed={collapsed ? '' : undefined}
      data-dswf-active={props.active === false ? undefined : ''}
    >
      <WorkbenchTopbar
        leading={
          props.onNewSession === undefined ? null : (
            <Tooltip label="新会话" side="bottom" delayMs={500}>
              <button
                type="button"
                className="dswf-wb-icon-btn dswf-wb-new-session"
                data-dswf-new-session=""
                aria-label="新会话"
                onClick={props.onNewSession}
              >
                <IconNewChatOutlineRegular size={16} />
                {collapsed ? '新会话' : null}
              </button>
            </Tooltip>
          )
        }
        trailing={
          <Tooltip
            label={collapsed ? '展开 Forge 面板' : '收起 Forge 面板'}
            side="bottom"
            delayMs={500}
          >
            <button
              type="button"
              className="dswf-wb-icon-btn dswf-wb-collapse-toggle"
              data-dswf-collapse-toggle={collapsed ? 'expand' : 'collapse'}
              aria-label={collapsed ? '展开 Forge 面板' : '收起 Forge 面板'}
              aria-expanded={!collapsed}
              onClick={toggleCollapsed}
            >
              <IconPanelLeftOutlineRegular size={16} />
            </button>
          </Tooltip>
        }
      >
        {props.slots.header}
      </WorkbenchTopbar>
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
      </div>
    </div>
  )
}
