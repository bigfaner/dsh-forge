// 顶栏壳：标记 data-dsh-workbench-toolbar 在同一文档内恰好一个（缺失或重复时宿主静默回退默认顶栏）；只做壳，内容由插槽填。
import type { ReactElement, ReactNode } from 'react'

export interface WorkbenchTopbarProps {
  readonly children?: ReactNode
  readonly leading?: ReactNode
  readonly trailing?: ReactNode
}

export function WorkbenchTopbar({
  children,
  leading,
  trailing,
}: WorkbenchTopbarProps): ReactElement {
  return (
    <header
      className="dswf-wb-toolbar"
      data-dsh-workbench-toolbar=""
      data-dsh-no-drag=""
    >
      {leading}
      {children}
      {trailing}
    </header>
  )
}
