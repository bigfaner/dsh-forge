// 骨架层根组件：宿主四元组属性原样下传（会话节点进会话位、零条件渲染——三态由宿主决定）；骨架层中唯一引 page/ 的文件。
import type { ReactElement } from 'react'
import { ForgeWorkbenchPage } from '../page/index.js'
import type { ForgeWorkbenchProps, WorkbenchSlots } from './slots.js'

export function ForgeWorkbenchEntry(props: ForgeWorkbenchProps): ReactElement {
  const slots: WorkbenchSlots = {
    header: null,
    main: null,
    pageViews: null,
    session: props.conversation,
    overlay: null,
  }
  return <ForgeWorkbenchPage {...props} slots={slots} />
}
