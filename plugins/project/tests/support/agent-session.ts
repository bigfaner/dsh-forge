import type {
  ToolOutputDefinition,
  ToolRunContext,
} from '@deepseek-ai/dsh-tools'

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

export function toolRunCtx(
  cwd: string | undefined,
  sessionId: string,
): ToolRunContext {
  const stub: ToolRunContext = Object.create(null)
  Object.assign(stub, {
    callId: 'project-test-call',
    rootCallId: 'project-test-call',
    name: 'project-test',
    arguments: {},
    signal: new AbortController().signal,
    token: Symbol('project-test-token'),
    deferContext: () => {},
    concludeTurn: () => {},
    agent: agentSession(cwd, sessionId),
  })
  return stub
}

type RenderBlock = ReturnType<ToolOutputDefinition['render']>[number]

export function firstText(blocks: readonly RenderBlock[]): string {
  const block = blocks[0]
  if (block === undefined || block.type !== 'text') {
    throw new Error('expected a text content block at index 0')
  }
  return block.text
}

export function textOf(block: RenderBlock): string {
  if (block.type !== 'text') {
    throw new Error(`expected a text content block, got ${block.type}`)
  }
  return block.text
}
