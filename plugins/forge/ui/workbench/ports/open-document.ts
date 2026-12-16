import { sessionFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import type { ISidebarRight } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'

export interface OpenDocumentRequest {
  readonly sessionId: string
  readonly path: string
}

export interface OpenDocumentPort {
  openDocument(request: OpenDocumentRequest): void
}

export function officialOpenDocument(
  sidebarRight: Pick<ISidebarRight, 'openResource'> | undefined,
): OpenDocumentPort | undefined {
  if (
    sidebarRight === undefined ||
    typeof sidebarRight.openResource !== 'function'
  ) {
    return undefined
  }
  return {
    openDocument: (request) => {
      sidebarRight.openResource(
        sessionFileAddress(request.sessionId, request.path),
      )
    },
  }
}
