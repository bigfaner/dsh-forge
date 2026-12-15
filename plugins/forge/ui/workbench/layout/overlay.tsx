// 覆盖层宿主：三态叠在内容之上——既有内容恒挂载零重排；宿主容器带裁剪（styles 载体）。
// 三态小件复用官方件：官方 Loading/WarningTriangle 图标 + Button 重试 + lib-ui EmptyState。
import type { ReactElement, ReactNode } from 'react'
import {
  Button,
  IconLoadingOutlineRegular,
  IconRefreshOutlineRegular,
  IconWarningTriangleOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { EmptyState } from '@dsh-forge/lib-ui'

export type WorkbenchPhase = 'loading' | 'empty' | 'error' | 'ready'

export interface WorkbenchOverlayProps {
  readonly phase?: WorkbenchPhase
  readonly message?: string
  readonly onRetry?: () => void
  readonly children: ReactNode
}

const LOADING_LABEL = '加载中…'
const EMPTY_TITLE = '暂无内容'
const ERROR_TITLE = '加载失败'

export function WorkbenchOverlay({
  phase = 'ready',
  message,
  onRetry,
  children,
}: WorkbenchOverlayProps): ReactElement {
  return (
    <div className="dswf-wb-overlay-host" data-dswf-overlay-host={phase}>
      {children}
      {phase === 'ready' ? null : (
        <div
          className="dswf-wb-overlay"
          data-dswf-overlay={phase}
          data-dsh-no-drag=""
        >
          {phase === 'loading' ? (
            <>
              <IconLoadingOutlineRegular className="dswf-wb-overlay-icon" />
              <span className="dswf-wb-overlay-text">{LOADING_LABEL}</span>
            </>
          ) : null}
          {phase === 'empty' ? (
            <EmptyState title={EMPTY_TITLE} description={message} />
          ) : null}
          {phase === 'error' ? (
            <>
              <IconWarningTriangleOutlineRegular className="dswf-wb-overlay-icon dswf-wb-overlay-icon-error" />
              <span className="dswf-wb-overlay-text">
                {message ?? ERROR_TITLE}
              </span>
              {onRetry === undefined ? null : (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<IconRefreshOutlineRegular />}
                  onClick={onRetry}
                  data-dswf-overlay-retry=""
                >
                  重试
                </Button>
              )}
            </>
          ) : null}
        </div>
      )}
    </div>
  )
}
