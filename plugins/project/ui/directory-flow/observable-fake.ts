// 测试树替身（替身铁律：只落测试目录——tsconfig.client.json exclude 同
// ui/locale/fake-client-context.ts 先例）：官方 ctx.workspaces.list observable fake。
// 形态（test-strategy §2a）：最小 observable——`{ getSnapshot, subscribe }` 与官方
// WorkspaceSourceLike 同形；夹具持 emit 控制器按 WorkspaceSnapshot 消费形状
// （{items, state, phase}，行含 path/title）发快照。注入缝 = AttachDeps.workspacesSource
// 工厂 prop（makeClient 同型先例——use-forge-projects-mount-race:48-55）。
import type {
  DirectoryFlowWorkspaceRow,
  DirectoryFlowWorkspaceSnapshot,
  WorkspaceSourceLike,
} from './attach.js'

/** 官方 WorkspaceSnapshot 消费形状 fake 快照（attach 判据消费 phase + items.path 全字段在场）。 */
export interface FakeWorkspaceSnapshot extends DirectoryFlowWorkspaceSnapshot {
  readonly state?: unknown
}

/** emit 控制器（夹具驱动面——快照发射 + 订阅计数断言）。 */
export interface WorkspacesObservableFake {
  /** WorkspaceSourceLike 同形源（deps.workspacesSource 工厂返回值）。 */
  readonly source: WorkspaceSourceLike
  /** 发一帧快照并通知订阅者（不轮询——attach subscribe 链被 emit 唤醒）。 */
  emit(
    phase: 'pending' | 'ready' | string,
    items: readonly DirectoryFlowWorkspaceRow[],
  ): void
  /** 当前快照（断言中间态用）。 */
  snapshot(): FakeWorkspaceSnapshot
  /** 订阅者计数（退订断言用）。 */
  listenerCount(): number
}

/** 内存快照 observable fake（初始帧缺省 phase='pending' 空列表）。 */
export function createWorkspacesObservableFake(initial?: {
  readonly phase?: string
  readonly items?: readonly DirectoryFlowWorkspaceRow[]
}): WorkspacesObservableFake {
  const listeners = new Set<() => void>()
  let current: FakeWorkspaceSnapshot = {
    phase: initial?.phase ?? 'pending',
    items: initial?.items ?? [],
    state: initial?.phase === 'ready' ? 'live' : 'loading',
  }
  return {
    source: {
      getSnapshot: () => current,
      subscribe: (fn: () => void) => {
        listeners.add(fn)
        return () => {
          listeners.delete(fn)
        }
      },
    },
    emit: (phase, items) => {
      current = { phase, items, state: phase === 'ready' ? 'live' : 'loading' }
      for (const fn of listeners) fn()
    },
    snapshot: () => current,
    listenerCount: () => listeners.size,
  }
}
