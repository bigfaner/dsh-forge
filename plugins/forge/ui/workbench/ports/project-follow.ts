import {
  createWorkbenchBridgeStore,
  type WorkbenchBridgeStoreCtxFace,
} from '@dsh-forge/lib-ui/workbench-service'

export interface ProjectFollowPort {
  current(): { readonly projectId: string | null } | undefined
  subscribe(listener: () => void): () => void
}

export function officialProjectFollow(
  ctx: WorkbenchBridgeStoreCtxFace,
): ProjectFollowPort | undefined {
  if (typeof ctx.on !== 'function') return undefined
  const store = createWorkbenchBridgeStore(ctx)
  return {
    current(): { readonly projectId: string | null } | undefined {
      const bridge = store.getSnapshot()
      if (bridge === undefined) return { projectId: null }
      return { projectId: bridge.getSnapshot().overview.projectId }
    },
    subscribe(listener: () => void): () => void {
      return store.subscribe(listener)
    },
  }
}
