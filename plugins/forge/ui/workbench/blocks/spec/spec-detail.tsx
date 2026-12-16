// Spec 详情三卡装配壳：自上而下基本信息、目标与任务、复盘，卡间零独立小节标题；
// 后两卡由 Goal 9 / Goal 10 任务提供业务组件，就绪前以卡体占位承接装配顺序。
import type { ReactNode } from 'react'
import { BlockCardHeader } from '../../atomic/block-header.js'
import {
  BasicInfoCard,
  ensureSpecDetailStyles,
  type BasicInfoCardProps,
} from './basic-info-card.js'

export interface SpecDetailProps {
  readonly basic: BasicInfoCardProps
  readonly goalsTasks?: ReactNode
  readonly review?: ReactNode
}

function PlaceholderCard(props: {
  readonly title: string
  readonly anchor: string
}): ReactNode {
  return (
    <section
      className="dswf-wb-block"
      data-dswf-spec-placeholder={props.anchor}
    >
      <BlockCardHeader title={props.title} />
      <div className="dswf-wb-block-body" />
    </section>
  )
}

export function SpecDetail(props: SpecDetailProps): ReactNode {
  ensureSpecDetailStyles()
  return (
    <div className="dswf-spec-detail" data-dswf-spec-detail="">
      <BasicInfoCard {...props.basic} />
      {props.goalsTasks ?? (
        <PlaceholderCard title="目标与任务" anchor="goals-tasks" />
      )}
      {props.review ?? <PlaceholderCard title="复盘" anchor="review" />}
    </div>
  )
}
