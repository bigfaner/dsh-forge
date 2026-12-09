// 工具返回标题行的中文状态名单源（spec-stage-handoff 23）：标题里的状态一律写成
// 「中文（英文）」，不再出现方括号包裹的裸状态。Spec 七态复用 collab/projection 的
// SPEC_STAGE_LABELS（状态钮/提示词段/工具标题同一份）；Goal 五态与 Objective 四态在此建表。
import { SPEC_STAGE_LABELS } from '../collab/projection.js'
import type { EntityKind, ObjectiveStatus } from '../db/row-types.js'

/** Goal 五态的中文状态名 */
export const GOAL_STATUS_LABELS: Readonly<Record<string, string>> = {
  pending: '待开始',
  in_progress: '进行中',
  auto_reviewing: '自动复核中',
  awaiting_confirmation: '待确认',
  completed: '已完成',
}

/** Roadmap / Milestone 四态的中文状态名 */
export const OBJECTIVE_STATUS_LABELS: Readonly<
  Record<ObjectiveStatus, string>
> = {
  pending: '待开始',
  in_progress: '进行中',
  awaiting_acceptance: '待验收',
  completed: '已完成',
}

/** 复核报告的实体中文类型 */
export const REVIEW_ENTITY_LABELS: Readonly<Record<EntityKind, string>> = {
  spec: 'Spec',
  goal: 'Goal',
  milestone: '里程碑',
  roadmap: '路线图',
}

/** 「中文（英文）」；表外状态值原样回传 */
export function stageLabel(
  labels: Readonly<Record<string, string>>,
  status: string,
): string {
  const label = labels[status]
  return label === undefined ? status : `${label}（${status}）`
}

/** ［中文（英文）］——标题里紧跟标识的状态 */
export function bracketedStage(
  labels: Readonly<Record<string, string>>,
  status: string,
): string {
  return `［${stageLabel(labels, status)}］`
}

export const specStage = (status: string): string =>
  stageLabel(SPEC_STAGE_LABELS, status)
export const bracketedSpec = (status: string): string =>
  bracketedStage(SPEC_STAGE_LABELS, status)
export const goalStage = (status: string): string =>
  stageLabel(GOAL_STATUS_LABELS, status)
export const objectiveStage = (status: string): string =>
  stageLabel(OBJECTIVE_STATUS_LABELS, status)
export const bracketedObjective = (status: string): string =>
  bracketedStage(OBJECTIVE_STATUS_LABELS, status)

/**
 * 流转标题：从「A」流转到「B」（退回边写「退回到」）。流转前状态随返回值本身传递
 * （输出顶层 from_status 键，执行期写、渲染期读）——返回值跨边界被复制后仍可读。
 */
export function transitionHeadline(
  kind: string,
  id: string,
  labels: Readonly<Record<string, string>>,
  from: string | undefined,
  to: string,
): string {
  const target = stageLabel(labels, to)
  if (from === undefined) return `${kind} ${id}：已流转到「${target}」`
  // 退回边：送审驳回（待评审 → 草稿）与验收退回（待验收 → 实现中/进行中）
  const isReturn =
    (from === 'awaiting_approval' && to === 'draft') ||
    (from === 'awaiting_acceptance' && to === 'in_progress')
  return `${kind} ${id}：从「${stageLabel(labels, from)}」${isReturn ? '退回到' : '流转到'}「${target}」`
}
