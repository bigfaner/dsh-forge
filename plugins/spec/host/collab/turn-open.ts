// 「是否存在进行中回合」的纯判定（spec-review-and-design「挂起」条 + 复用核销·回合边界）：
// 输入为回合边界查询的原始结果（官方 agents 服务 turnBoundaryOf(session) 的返回值，
// 官方 dsh-plan-mode lib/index.js hasOpenTurn 同径——turnBoundary 投影的
// openTurnStartSeq 非空即有开启回合），输出布尔。不依赖 cordis、不触达任何外部
// 服务，对相同输入恒给出相同输出。
//
// 注意：回合终止后的 post-turn 检查点期间投影仍为 open——官方 plan 模式同一折叠
// 口径，本函数照抄该口径，不做二次修正。

/** 回合边界查询的原始结果（官方 agents 服务 turnBoundaryOf 的最小切片）。 */
export interface TurnBoundary {
  readonly openTurnStartSeq: number | null;
}

/**
 * 纯判定：是否存在进行中的回合。
 * openTurnStartSeq 非空 ⇔ 有开启的回合（官方 plan 模式 hasOpenTurn 同口径）。
 */
export function hasOpenTurn(turnBoundary: TurnBoundary): boolean {
  return turnBoundary.openTurnStartSeq !== null;
}
