import { sessionFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import type { ISidebarRight } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'

export interface OpenDocumentRequest {
  readonly sessionId: string
  readonly path: string
}

export interface OpenDocumentPort {
  openDocument(request: OpenDocumentRequest): void
}

function isAbsoluteFsPath(path: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(path) || /^[/\\]/.test(path)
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
      if (request.sessionId === '') throw new Error('在屏会话缺席——文档不打开')
      if (!isAbsoluteFsPath(request.path))
        throw new Error('文档路径未解析为绝对路径——文档不打开')
      sidebarRight.openResource(
        sessionFileAddress(request.sessionId, request.path),
      )
    },
  }
}
