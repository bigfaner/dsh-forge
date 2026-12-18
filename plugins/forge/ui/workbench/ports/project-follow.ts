import {
  createWorkbenchBridgeStore,
  type WorkbenchBridgeStoreCtxFace,
} from '@dsh-forge/lib-ui/workbench-service'
import {
  resolveWorkbenchAnchor,
  subscribeStoreOf,
  type WorkbenchAnchorServices,
} from './project-anchor.js'
import type { WorkbenchDiagEmit } from './workbench-faces.js'

export interface ProjectFollowFace {
  current(): { readonly projectId: string | null } | undefined
  subscribe(listener: () => void): () => void
}

export function officialProjectFollow(
  ctx: WorkbenchBridgeStoreCtxFace,
  fallbackSource?: () => WorkbenchAnchorServices | undefined,
  emit?: WorkbenchDiagEmit,
): ProjectFollowFace | undefined {
  if (typeof ctx.on !== 'function') return undefined
  const store = createWorkbenchBridgeStore(ctx)
  const listeners = new Set<() => void>()
  let fallbackProjectId: string | null = null
  let resolveSeq = 0
  let servicesAbsentEmitted = false
  let anchorUnresolvedEmitted = false

  const bridgeProjectId = (): string | null => {
    const bridge = store.getSnapshot()
    if (bridge === undefined) return null
    const projectId = bridge.getSnapshot().overview.projectId
    return typeof projectId === 'string' && projectId !== '' ? projectId : null
  }

  const notify = (): void => {
    for (const listener of listeners) listener()
  }

  const emitServicesAbsent = (): void => {
    if (servicesAbsentEmitted || emit === undefined) return
    servicesAbsentEmitted = true
    emit({
      event: 'forge-workbench.project-follow-services-absent',
      level: 'warn',
      message:
        '项目锚回退服务缺席（sessions/workspaces 未装配）——项目锚现查不可用',
    })
  }

  const emitAnchorUnresolved = (): void => {
    if (anchorUnresolvedEmitted || emit === undefined) return
    anchorUnresolvedEmitted = true
    emit({
      event: 'forge-workbench.project-follow-anchor-unresolved',
      level: 'warn',
      message: '项目锚回退链走死（会话/工作区现查无锚）——项目锚保持 null',
    })
  }

  const recompute = (): void => {
    const token = ++resolveSeq
    if (bridgeProjectId() !== null) {
      servicesAbsentEmitted = false
      anchorUnresolvedEmitted = false
      return
    }
    const fallback = fallbackSource?.()
    if (
      fallback === undefined ||
      fallback.sessions === undefined ||
      fallback.workspaces === undefined
    ) {
      emitServicesAbsent()
      return
    }
    servicesAbsentEmitted = false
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
        if (next === null) {
          emitAnchorUnresolved()
        } else {
          anchorUnresolvedEmitted = false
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
      const fallback = fallbackSource?.()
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
