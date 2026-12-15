import type { ReactElement } from 'react'

export function PageViewsSegment(): ReactElement {
  return (
    <>
      <div data-dswf-page-view="overview" />
      <div data-dswf-page-view="spec-detail" />
    </>
  )
}
