import { listRegisteredProjects } from './remote-faces.js'
import { subscribeStoreOf } from './project-anchor.js'
import { anchorSourceOf, type WorkbenchSessionsFace } from './project-anchor.js'

interface OfficialWorkbenchSnapshot {
  readonly state?: { readonly sessionBindings?: Record<string, string> }
}

export interface OfficialWorkbenchSessionFace {
  readonly currentSession?: () => string | null
  readonly subscribe?: (listener: () => void) => () => void
  readonly getSnapshot?: () => OfficialWorkbenchSnapshot
  readonly ensureSession?: (request: {
    readonly folder: string
  }) => Promise<string | null>
  readonly newWorkspaceSession?: () => Promise<string | null | undefined>
}

export interface SessionHeroSnapshot {
  readonly sessionId: string | null
  readonly bound: boolean
}

export interface SessionHeroPort {
  readonly subscribe: (listener: () => void) => () => void
  readonly snapshotOf: (entryId: string) => SessionHeroSnapshot
  readonly startForProject: (projectId: string) => Promise<void>
  readonly startWithPicker: () => Promise<void>
}

function currentSessionOf(
  service: OfficialWorkbenchSessionFace,
): string | null {
  try {
    return service.currentSession?.() ?? null
  } catch {
    return null
  }
}

export function officialSessionHero(
  service: OfficialWorkbenchSessionFace | undefined,
): SessionHeroPort | undefined {
  if (
    service === undefined ||
    typeof service.currentSession !== 'function' ||
    typeof service.subscribe !== 'function' ||
    typeof service.getSnapshot !== 'function' ||
    typeof service.ensureSession !== 'function' ||
    typeof service.newWorkspaceSession !== 'function'
  ) {
    return undefined
  }
  let cached:
    | {
        readonly entryId: string
        readonly sessionId: string | null
        readonly bindings: Record<string, string>
        readonly snapshot: SessionHeroSnapshot
      }
    | undefined
  const readCurrentSession = service.currentSession
  const readSnapshot = service.getSnapshot
  const ensureSession = service.ensureSession
  const newWorkspaceSession = service.newWorkspaceSession
  const subscribeService = service.subscribe
  const snapshotStateOf = (): Record<string, string> => {
    try {
      const bindings = readSnapshot().state?.sessionBindings
      return bindings !== undefined &&
        bindings !== null &&
        typeof bindings === 'object'
        ? bindings
        : {}
    } catch {
      return {}
    }
  }
  return {
    subscribe(listener) {
      const offService = subscribeStoreOf(
        { subscribe: subscribeService },
        listener,
      )
      const sessions = anchorSourceOf('sessions') as
        | WorkbenchSessionsFace
        | undefined
      const offSessions = subscribeStoreOf(sessions?.list, listener)
      return () => {
        offService?.()
        offSessions?.()
      }
    },
    snapshotOf(entryId) {
      const sessionId = currentSessionOf({ currentSession: readCurrentSession })
      const bindings = snapshotStateOf()
      if (
        cached === undefined ||
        cached.entryId !== entryId ||
        cached.sessionId !== sessionId ||
        cached.bindings !== bindings
      ) {
        cached = {
          entryId,
          sessionId,
          bindings,
          snapshot: {
            sessionId,
            bound: sessionId !== null && bindings[sessionId] === entryId,
          },
        }
      }
      return cached.snapshot
    },
    async startForProject(projectId) {
      const rows = await listRegisteredProjects()
      const row = rows.find((item) => item.id === projectId && !item.archived)
      const folder = row?.wsPath
      if (typeof folder !== 'string' || folder.trim() === '') {
        throw new Error('当前项目没有可用的工作树根目录——未创建会话')
      }
      await ensureSession({ folder })
    },
    async startWithPicker() {
      await newWorkspaceSession()
    },
  }
}
