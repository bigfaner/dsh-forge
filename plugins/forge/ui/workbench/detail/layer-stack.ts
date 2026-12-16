// 详情浮层叠层注册表（自底向上打开序）：叠层 blur 收敛为只有最底层保留官方 mask blur（逐层 backdrop-filter 会叠加模糊）；官方 Modal 自身的 Esc/焦点层序不经此表。
export interface DetailLayerHandle {
  readonly id: number
  release: () => void
  hasLayerBelow: () => boolean
}

let sequence = 0
const stack: number[] = []
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of listeners) listener()
}

export function subscribeDetailLayers(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function acquireDetailLayer(): DetailLayerHandle {
  sequence += 1
  const id = sequence
  stack.push(id)
  notify()
  return {
    id,
    release: () => {
      const index = stack.indexOf(id)
      if (index >= 0) {
        stack.splice(index, 1)
        notify()
      }
    },
    hasLayerBelow: () => stack.indexOf(id) > 0,
  }
}
