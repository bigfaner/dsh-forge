// 弹窗内非 dialog 层（下拉/行内展开/时间线）的 Esc 捕获缝：官方 Modal 保护集合只认 dialog/menu（useModalLayer 源码核销），须经 Modal.onKeyDownCapture 键序捕获缝先吃 Esc——消费后 preventDefault 使官方 document 监听短路，弹窗不关。
import { createContext, useContext, useLayoutEffect, useRef } from 'react'

export interface EscSeamEvent {
  readonly key: string
  preventDefault: () => void
}

export type EscSeamHandler = (event: EscSeamEvent) => boolean

interface EscSeamRegistry {
  readonly handlers: EscSeamHandler[]
}

const EscSeamContext = createContext<EscSeamRegistry | null>(null)

export const EscSeamProvider = EscSeamContext.Provider

export function useEscSeam(handler: EscSeamHandler, active: boolean): void {
  const seam = useContext(EscSeamContext)
  const handlerRef = useRef(handler)
  handlerRef.current = handler
  useLayoutEffect(() => {
    if (seam === null || !active) return
    const entry = (event: EscSeamEvent): boolean => handlerRef.current(event)
    seam.handlers.push(entry)
    return () => {
      const index = seam.handlers.indexOf(entry)
      if (index >= 0) seam.handlers.splice(index, 1)
    }
  }, [seam, active])
}
