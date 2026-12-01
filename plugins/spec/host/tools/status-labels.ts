// 工具返回标题行的中文状态名单源（spec-stage-handoff 23）：标题里的状态一律写成
// 「中文（英文）」，不再出现方括号包裹的裸状态。Spec 六态复用 collab/projection 的
// SPEC_STAGE_LABELS（状态钮/提示词段/工具标题同一份）；Goal 五态与 Objective 四态在此建表。
import { SPEC_STAGE_LABELS } from "../collab/projection.js";
import type { EntityKind, ObjectiveStatus } from "../db/row-types.js";

/** Goal 五态的中文状态名 */
export const GOAL_STATUS_LABELS: Readonly<Record<string, string>> = {
  pending: "待开始",
  in_progress: "进行中",
  auto_reviewing: "自动复核中",
  awaiting_confirmation: "待确认",
  completed: "已完成",
};

/** Roadmap / Milestone 四态的中文状态名 */
export const OBJECTIVE_STATUS_LABELS: Readonly<Record<ObjectiveStatus, string>> = {
  pending: "待开始",
  in_progress: "进行中",
  awaiting_acceptance: "待验收",
  completed: "已完成",
};

/** 复核报告的实体中文类型 */
export const REVIEW_ENTITY_LABELS: Readonly<Record<EntityKind, string>> = {
  spec: "Spec",
  goal: "Goal",
  milestone: "里程碑",
  roadmap: "路线图",
};

/** 「中文（英文）」；表外状态值原样回传 */
export function stageLabel(labels: Readonly<Record<string, string>>, status: string): string {
  const label = labels[status];
  return label === undefined ? status : `${label}（${status}）`;
}

/** ［中文（英文）］——标题里紧跟标识的状态 */
export function bracketedStage(labels: Readonly<Record<string, string>>, status: string): string {
  return `［${stageLabel(labels, status)}］`;
}

export const specStage = (status: string): string => stageLabel(SPEC_STAGE_LABELS, status);
export const bracketedSpec = (status: string): string => bracketedStage(SPEC_STAGE_LABELS, status);
export const goalStage = (status: string): string => stageLabel(GOAL_STATUS_LABELS, status);
export const objectiveStage = (status: string): string => stageLabel(OBJECTIVE_STATUS_LABELS, status);
export const bracketedObjective = (status: string): string => bracketedStage(OBJECTIVE_STATUS_LABELS, status);

/**
 * 流转标题：从「A」流转到「B」（退回边写「退回到」）。流转前状态由工具执行期经
 * rememberTransitionFrom 记在返回行的侧表——输出 DTO 与 schema 不变（顶层
 * additionalProperties:false、键集合契约照旧），渲染期只读。
 */
const TRANSITION_FROM = new WeakMap<object, string>();

export function rememberTransitionFrom<T extends object>(row: T, from: string | undefined): T {
  if (from !== undefined) TRANSITION_FROM.set(row, from);
  return row;
}

/** 未流转回执的目标状态（「停在 A，未到 B」的 B）——执行期记在返回值侧表，渲染期读 */
const UNREACHED_TARGET = new WeakMap<object, string>();

export function rememberUnreachedTarget<T extends object>(value: T, target: string): T {
  UNREACHED_TARGET.set(value, target);
  return value;
}

export function unreachedTargetOf(value: object): string | undefined {
  return UNREACHED_TARGET.get(value);
}

export function transitionHeadline(kind: string, id: string, labels: Readonly<Record<string, string>>, row: object, to: string): string {
  const from = TRANSITION_FROM.get(row);
  const target = stageLabel(labels, to);
  if (from === undefined) return `${kind} ${id}：已流转到「${target}」`;
  // 退回边：送审驳回（待评审 → 草稿）与验收退回（待验收 → 实现中/进行中）
  const isReturn = (from === "awaiting_approval" && to === "draft") || (from === "awaiting_acceptance" && to === "in_progress");
  return `${kind} ${id}：从「${stageLabel(labels, from)}」${isReturn ? "退回到" : "流转到"}「${target}」`;
}
