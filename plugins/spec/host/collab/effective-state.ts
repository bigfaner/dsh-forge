// effective-state（spec-review-and-design 2.3）——协作状态「叠加读」：
// 挂起意图优先，否则会话日志投影折叠态。提示词段渲染与工具判定共用本读法
//（5.x 的 exit_spec 与 3.x 的渲染函数都依赖它）。
// 挂起意图是进程内单槽值，由调用方传入——本模块是纯函数，不触会话日志、
// 不持久化任何状态：挂起意图不写入会话日志由「读法只消费内存值」的结构保证。

/** 协作状态投影（forge/spec 事件折叠态）：active + 可空锚 slug。 */
export interface CollabState {
  readonly active: boolean
  readonly slug: string | null
}

/**
 * 叠加读：挂起意图优先，否则投影折叠态。
 * 纯函数——不修改入参，不产生副作用。
 */
export function effectiveState(
  pending: CollabState | null,
  logged: CollabState,
): CollabState {
  return pending ?? logged
}

/**
 * 段求值适配器（3.x 在其上填内容）：对协作段与阶段段各取一个求值函数，
 * 按叠加读结果决定是否求值——非协作态两段均为空串，协作态原样委托。
 * 求值函数在协作态才被调用：挂起中的进入使两段按已进入求值，
 * 挂起中的退出使两段均为空串。
 */
export function evaluateSections(
  pending: CollabState | null,
  logged: CollabState,
  sections: { readonly collab: () => string; readonly stage: () => string },
): { readonly collab: string; readonly stage: string } {
  if (!effectiveState(pending, logged).active) {
    return { collab: '', stage: '' }
  }
  return { collab: sections.collab(), stage: sections.stage() }
}
