import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type {
  KitHookState,
  KitSelectorHook,
  LedgerWorkspacesSnapshot,
} from './kit-types.js'

export function isWorkspacesSnapshot(
  value: KitHookState | null,
): value is LedgerWorkspacesSnapshot {
  return (
    typeof value === 'object' && value !== null && Array.isArray(value.items)
  )
}

export function WorkspacesAnchor({
  hook,
  onChange,
}: {
  readonly hook: KitSelectorHook
  readonly onChange: (snap: KitHookState) => void
}): ReactNode {
  const snap = hook((s) => s)
  useEffect(() => {
    onChange(snap)
  }, [snap, onChange])
  return null
}

export function readMainSessionId(hook: KitSelectorHook): string | null {
  const byId = hook((s) => s.byId)
  if (byId === undefined || typeof byId !== 'object') return null
  const current = Object.values(byId).find(
    (row) => (row?.retainedBy?.mainView ?? 0) > 0,
  )
  return current?.id ?? null
}

export function MainSessionAnchor({
  hook,
  onChange,
}: {
  readonly hook: KitSelectorHook
  readonly onChange: (sessionId: string | null) => void
}): ReactNode {
  const sessionId = readMainSessionId(hook)
  useEffect(() => {
    onChange(sessionId)
  }, [sessionId, onChange])
  return null
}

export interface AnchoredProjects<P> {
  readonly projects: P
  readonly workspaces: LedgerWorkspacesSnapshot | null
  readonly retry: () => void
  readonly silentRefresh: () => void
  readonly anchor: ReactNode
}

export function useAnchoredProjects<P>(options: {
  readonly useProjects: (
    snapshot: LedgerWorkspacesSnapshot | null,
  ) => readonly [P, () => void, () => void]
  readonly useWorkspaces?: KitSelectorHook
}): AnchoredProjects<P> {
  const [workspacesSnap, setWorkspacesSnap] =
    useState<LedgerWorkspacesSnapshot | null>(null)
  const [projects, retry, silentRefresh] = options.useProjects(workspacesSnap)
  const handleWorkspacesSnap = useCallback((snap: KitHookState) => {
    setWorkspacesSnap(isWorkspacesSnapshot(snap) ? snap : null)
  }, [])
  const anchor =
    options.useWorkspaces === undefined ? null : (
      <WorkspacesAnchor
        hook={options.useWorkspaces}
        onChange={handleWorkspacesSnap}
      />
    )
  return { projects, workspaces: workspacesSnap, retry, silentRefresh, anchor }
}
