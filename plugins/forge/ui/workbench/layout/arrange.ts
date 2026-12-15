// 排布判定纯函数：业务容器宽度是唯一判定依据（读窗口宽度由 lint-imports 全域禁引）。
export type WorkbenchArrangeMode = 'side-by-side' | 'stacked'

export const SIDE_BY_SIDE_MIN_CONTAINER_WIDTH = 900 // 业务容器宽度下限：不小于该值输出并排，小于则纵向堆叠（design.md §2.1）

export function arrangeModeOf(containerWidth: number): WorkbenchArrangeMode {
  return containerWidth >= SIDE_BY_SIDE_MIN_CONTAINER_WIDTH
    ? 'side-by-side'
    : 'stacked'
}
