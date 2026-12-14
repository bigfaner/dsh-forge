export function agentSession(
  cwd: string | undefined,
  sessionId: string,
): { session: { id: string; header?: { cwd: string } } } {
  return {
    session:
      cwd === undefined
        ? { id: sessionId }
        : { id: sessionId, header: { cwd } },
  }
}
