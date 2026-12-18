import { sessionFileAddress } from '@deepseek-ai/dsh-util-workspace-path'

export function joinForgeDocPath(forgeDir: string, docRel: string): string {
  const base = forgeDir.replaceAll('\\', '/').replace(/\/+$/, '')
  const rel = docRel.replaceAll('\\', '/').replace(/^\/+/, '')
  return rel === '' ? base : `${base}/${rel}`
}

export function forgeDocFileAddress(
  sessionId: string,
  forgeDir: string,
  docRel: string,
): string {
  return sessionFileAddress(sessionId, joinForgeDocPath(forgeDir, docRel))
}
