import { activeSessionIdOf } from '@dsh-forge/lib-ui/active-session'
import type { Context } from '@deepseek-ai/cordis'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { IWorkspaces } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { listRegisteredProjects, resolveProjectByPath } from './remote-faces.js'

export type WorkbenchSessionsFace = Pick<ISessions, 'list'>

export type WorkbenchWorkspacesFace = Pick<IWorkspaces, 'list'>

export interface WorkbenchAnchorServices {
  readonly sessions: WorkbenchSessionsFace | undefined
  readonly workspaces: WorkbenchWorkspacesFace | undefined
  readonly resolveProjectId: (path: string) => Promise<string | undefined>
}

export interface WorkbenchAnchor {
  readonly projectId: string
  readonly workspaceId: string | null
}

type WorkspacesSnapshot = ReturnType<
  NonNullable<WorkbenchWorkspacesFace>['list']['getSnapshot']
>

function canonicalPathOf(path: string): string {
  return path.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase()
}

export function defaultAnchorProjectResolver(): WorkbenchAnchorServices['resolveProjectId'] {
  return async (path) => {
    let projectId: string | undefined
    try {
      projectId = await resolveProjectByPath(path)
    } catch {
      projectId = undefined
    }
    if (projectId !== undefined && projectId !== '') return projectId
    const rows = await listRegisteredProjects()
    const key = canonicalPathOf(path)
    return rows.find(
      (row) => !row.archived && canonicalPathOf(row.wsPath) === key,
    )?.id
  }
}

function workspacesSnapshotOf(
  face: WorkbenchWorkspacesFace | undefined,
): WorkspacesSnapshot | null | undefined {
  try {
    return face?.list.getSnapshot()
  } catch {
    return undefined
  }
}

export function subscribeStoreOf(
  store:
    | {
        subscribe?: (listener: () => void) => (() => void) | undefined
      }
    | undefined,
  listener: () => void,
): (() => void) | undefined {
  const subscribe = store?.subscribe
  if (subscribe === undefined) return undefined
  try {
    return subscribe.call(store, listener)
  } catch {
    return undefined
  }
}

export async function resolveWorkbenchAnchor(
  sessions: WorkbenchSessionsFace | undefined,
  workspaces: WorkbenchWorkspacesFace | undefined,
  resolveProjectId: WorkbenchAnchorServices['resolveProjectId'],
): Promise<WorkbenchAnchor | null> {
  const sessionId = activeSessionIdOf(sessions?.list)
  if (sessionId === undefined) return null
  const snapshot = workspacesSnapshotOf(workspaces)
  if (snapshot === null || snapshot === undefined) return null
  if (!Array.isArray(snapshot.items)) return null
  const home = snapshot.items.find(
    (row) =>
      Array.isArray(row.sessionIds) && row.sessionIds.includes(sessionId),
  )
  const path = home?.path
  if (typeof path !== 'string' || path === '') return null
  let projectId: string | undefined
  try {
    projectId = await resolveProjectId(path)
  } catch {
    return null
  }
  if (projectId === undefined || projectId === '') return null
  return {
    projectId,
    workspaceId:
      typeof home?.workspaceId === 'string' ? home.workspaceId : null,
  }
}

type AnchorFiberCtxFace = {
  readonly sessions?: WorkbenchSessionsFace
  readonly workspaces?: WorkbenchWorkspacesFace
}

let fiberServices: AnchorFiberCtxFace | undefined

function isAnchorFiberCtx(
  value: AnchorFiberCtxFace | Context | undefined | null,
): value is AnchorFiberCtxFace {
  return (
    value !== undefined &&
    value !== null &&
    ('sessions' in value || 'workspaces' in value)
  )
}

export function installAnchorFiber(
  fiberCtx: AnchorFiberCtxFace | Context | undefined,
): void {
  fiberServices = isAnchorFiberCtx(fiberCtx) ? fiberCtx : undefined
}

export function anchorSourceOf(
  name: 'sessions' | 'workspaces',
): WorkbenchSessionsFace | WorkbenchWorkspacesFace | undefined {
  try {
    return fiberServices?.[name]
  } catch {
    return undefined
  }
}

export function workbenchAnchorServices(): WorkbenchAnchorServices {
  return {
    sessions: anchorSourceOf('sessions') as WorkbenchSessionsFace | undefined,
    workspaces: anchorSourceOf('workspaces') as
      | WorkbenchWorkspacesFace
      | undefined,
    resolveProjectId: defaultAnchorProjectResolver(),
  }
}
