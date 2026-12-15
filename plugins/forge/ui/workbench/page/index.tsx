// 页面装配最小占位（任务 5 扩成按插槽分段）：五个插槽原样渲染为空壳 + 稳定 data-dswf-slot 锚，零布局决定。
import type { ReactElement } from 'react'
import {
  WORKBENCH_SLOT_KEYS,
  type ForgeWorkbenchProps,
  type WorkbenchSlots,
} from '../skeleton/slots.js'

export interface ForgeWorkbenchPageProps extends ForgeWorkbenchProps {
  readonly slots: WorkbenchSlots
}

export function ForgeWorkbenchPage(
  props: ForgeWorkbenchPageProps,
): ReactElement {
  return (
    <div data-dswf-workbench-page={props.entry.id}>
      {WORKBENCH_SLOT_KEYS.map((key) => (
        <div key={key} data-dswf-slot={key}>
          {props.slots[key]}
        </div>
      ))}
    </div>
  )
}
