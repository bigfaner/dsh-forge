import type { WorkbenchDiagEmit } from './faces.js'

export const SERVICE_UNAVAILABLE_EVENT = 'forge-workbench.service-unavailable'
export const READ_FAILED_EVENT = 'forge-workbench.read-failed'
export const FOLLOW_FAILED_EVENT = 'forge-workbench.follow-failed'
export const PROJECT_ANCHOR_ABSENT_EVENT =
  'forge-workbench.project-anchor-absent'

export class WorkbenchUnavailableError extends Error {
  readonly service: string

  constructor(service: string, message: string) {
    super(message)
    this.name = 'WorkbenchUnavailableError'
    this.service = service
  }
}

export function isUnavailableError(
  error: Error,
): error is WorkbenchUnavailableError {
  return error instanceof WorkbenchUnavailableError
}

export function presentFaceOf<F>(
  face: F | undefined,
  service: string,
  diag: WorkbenchDiagEmit | undefined,
  projectId: string | null,
): F {
  if (face === undefined) {
    diag?.({
      event: SERVICE_UNAVAILABLE_EVENT,
      level: 'warn',
      message: `${service} 读面缺席——依赖区块降级`,
      ...(projectId === null ? {} : { projectId }),
    })
    throw new WorkbenchUnavailableError(service, `${service} 读面缺席`)
  }
  return face
}

export async function readViaFace<F, R>(
  face: F | undefined,
  service: string,
  diag: WorkbenchDiagEmit | undefined,
  projectId: string | null,
  call: (present: F) => Promise<R>,
): Promise<R> {
  const present = presentFaceOf(face, service, diag, projectId)
  try {
    return await call(present)
  } catch (error) {
    if (isUnavailableError(error as Error)) throw error
    diag?.({
      event: READ_FAILED_EVENT,
      level: 'error',
      message: `${service} 读径失败：${
        error instanceof Error ? error.message : String(error)
      }`,
      ...(projectId === null ? {} : { projectId }),
    })
    throw error
  }
}
