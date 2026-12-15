// 骨架层根组件：宿主四元组属性原样下传页面装配（零条件渲染——会话节点三态由宿主决定）；骨架层中唯一引 page/ 的文件。
import type { ReactElement } from 'react'
import { ForgeWorkbenchPage } from '../page/index.js'
import type { ForgeWorkbenchProps } from './slots.js'

export function ForgeWorkbenchEntry(props: ForgeWorkbenchProps): ReactElement {
  return <ForgeWorkbenchPage {...props} />
}
