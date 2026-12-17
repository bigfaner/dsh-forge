// 连线几何测量：锚点矩形中心相对容器取坐标，C 曲线中点控制（原型 L2802-2826 同构）；连线携带边标识供交互层指认。
export interface WireLink {
  readonly acKey: string
  readonly taskKey: string
  readonly d: string
}

export function measureWires(
  container: HTMLElement,
  collapsed: ReadonlySet<string>,
  acToGoal: ReadonlyMap<string, string>,
  edges: readonly { readonly acKey: string; readonly taskKey: string }[],
): WireLink[] {
  const rect = container.getBoundingClientRect()
  const centerOf = (el: Element): { x: number; y: number } => {
    const r = el.getBoundingClientRect()
    return {
      x: r.left - rect.left + r.width / 2,
      y: r.top - rect.top + r.height / 2,
    }
  }
  const acAnchorOf = (acKey: string): { x: number; y: number } | undefined => {
    const el = container.querySelector(
      `[data-dswf-acw-ac="${CSS.escape(acKey)}"] .dswf-acw-anchor`,
    )
    if (el === null) return undefined
    const r = el.getBoundingClientRect()
    return { x: r.right - rect.left, y: centerOf(el).y }
  }
  const goalAnchorOf = (
    goalKey: string,
  ): { x: number; y: number } | undefined => {
    const el = container.querySelector(
      `[data-dswf-acw-goal="${CSS.escape(goalKey)}"] .dswf-acw-goal-head .dswf-acw-anchor`,
    )
    if (el === null) return undefined
    const r = el.getBoundingClientRect()
    return { x: r.right - rect.left, y: centerOf(el).y }
  }
  const taskAnchorOf = (
    taskKey: string,
  ): { x: number; y: number } | undefined => {
    const el = container.querySelector(
      `[data-dswf-acw-task="${CSS.escape(taskKey)}"] .dswf-acw-task-main .dswf-acw-anchor`,
    )
    if (el === null) return undefined
    const r = el.getBoundingClientRect()
    return { x: r.left - rect.left, y: centerOf(el).y }
  }
  const links: WireLink[] = []
  for (const edge of edges) {
    const goalKey = acToGoal.get(edge.acKey)
    const from =
      goalKey !== undefined && collapsed.has(goalKey)
        ? goalAnchorOf(goalKey)
        : acAnchorOf(edge.acKey)
    const to = taskAnchorOf(edge.taskKey)
    if (from === undefined || to === undefined) continue
    const mx = (from.x + to.x) / 2
    links.push({
      acKey: edge.acKey,
      taskKey: edge.taskKey,
      d: `M ${from.x} ${from.y} C ${mx} ${from.y}, ${mx} ${to.y}, ${to.x} ${to.y}`,
    })
  }
  return links
}
