import type { ReactNode } from 'react'
import type { ReactElement } from 'react'

export interface PageViewsProps {
  readonly overview?: ReactNode
  readonly detail?: ReactNode
}

export function PageViewsSegment(props: PageViewsProps): ReactElement {
  return (
    <>
      <div data-dswf-page-view="overview">{props.overview ?? null}</div>
      <div
        data-dswf-page-view="spec-detail"
        hidden={props.detail === undefined ? true : undefined}
      >
        {props.detail ?? null}
      </div>
    </>
  )
}
