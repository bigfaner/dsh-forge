// 页面装配入口：只做聚合——各插槽分段装进布局框架（M2 起业务组件同落此处），交骨架层根组件挂载。
import type { ReactElement } from 'react'
import { WorkbenchFrame } from '../layout/index.js'
import type { ForgeWorkbenchProps } from '../skeleton/slots.js'
import { HeaderSegment } from './header.js'
import { MAIN_REGION_BLOCKS } from './main.js'
import type { MainRegionProps } from './main.js'
import { OverlaySegment } from './overlay.js'
import { PageViewsSegment } from './page-views.js'
import { SessionSlotSegment } from './session.js'

export interface ForgeWorkbenchPageProps
  extends ForgeWorkbenchProps,
    MainRegionProps {}

export function ForgeWorkbenchPage(
  props: ForgeWorkbenchPageProps,
): ReactElement {
  return (
    <WorkbenchFrame
      {...props}
      blocks={MAIN_REGION_BLOCKS}
      slots={{
        header: <HeaderSegment />,
        main: null,
        pageViews: <PageViewsSegment />,
        session: <SessionSlotSegment conversation={props.conversation} />,
        overlay: <OverlaySegment />,
      }}
    />
  )
}
