import {
  createWorkbenchBridgeStore,
  type WorkbenchBridgeStoreCtxFace,
} from '@dsh-forge/lib-ui/workbench-service'
import {
  resolveWorkbenchAnchor,
  subscribeStoreOf,
  type WorkbenchAnchorServices,
} from './project-anchor.js'

export interface ProjectFollowFace {
  current(): { readonly projectId: string | null } | undefined
  subscribe(listener: () => void): () => void
}

export function officialProjectFollow(
  ctx: WorkbenchBridgeStoreCtxFace,
  fallback?: WorkbenchAnchorServices,
): ProjectFollowFace | undefined {
  if (typeof ctx.on !== 'function') return undefined
  const store = createWorkbenchBridgeStore(ctx)
  const listeners = new Set<() => void>()
  let fallbackProjectId: string | null = null
  let resolveSeq = 0

  const bridgeProjectId = (): string | null => {
    const bridge = store.getSnapshot()
    if (bridge === undefined) return null
    const projectId = bridge.getSnapshot().overview.projectId
    return typeof projectId === 'string' && projectId !== '' ? projectId : null
  }

  const notify = (): void => {
    for (const listener of listeners) listener()
  }

  const recompute = (): void => {
    const token = ++resolveSeq
    if (bridgeProjectId() !== null || fallback === undefined) return
    void resolveWorkbenchAnchor(
      fallback.sessions,
      fallback.workspaces,
      fallback.resolveProjectId,
    )
      .then((anchor) => {
        if (token !== resolveSeq || bridgeProjectId() !== null) return
        const next = anchor?.projectId ?? null
        if (next !== fallbackProjectId) {
          fallbackProjectId = next
          notify()
        }
      })
      .catch(() => {})
  }

  return {
    current(): { readonly projectId: string | null } | undefined {
      return { projectId: bridgeProjectId() ?? fallbackProjectId }
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      const offBridge = store.subscribe(() => {
        recompute()
        listener()
      })
      const unsubscribes = [
        subscribeStoreOf(fallback?.sessions?.list, recompute),
        subscribeStoreOf(fallback?.workspaces?.list, recompute),
      ]
      recompute()
      return () => {
        listeners.delete(listener)
        offBridge()
        for (const unsubscribe of unsubscribes) unsubscribe?.()
      }
    },
  }
}
