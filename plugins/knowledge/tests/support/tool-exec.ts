// 官方 ToolRunContext 替身（品牌符号私有不可命名构造——Object.create 承载运行期同形值，markdown-kit exec-stub 同型）。
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'

function baseExec(): ToolRunContext {
  const stub: ToolRunContext = Object.create(null)
  Object.assign(stub, {
    callId: 'test-call',
    rootCallId: 'test-call',
    name: 'test',
    arguments: {},
    signal: new AbortController().signal,
    token: Symbol('test-token'),
    deferContext: () => {},
    concludeTurn: () => {},
  })
  return stub
}

export function execWithSession(session: {
  id: string
  cwd?: string
}): ToolRunContext {
  const stub = baseExec()
  Object.assign(stub, {
    agent: {
      session: {
        id: session.id,
        ...(session.cwd === undefined ? {} : { header: { cwd: session.cwd } }),
      },
    },
  })
  return stub
}

export function execWithoutSession(): ToolRunContext {
  return baseExec()
}

export function execWithBareSession(session: {
  id: string
  cwd: string
}): ToolRunContext {
  const stub = baseExec()
  Object.assign(stub, {
    agent: { session: { id: session.id, cwd: session.cwd } },
  })
  return stub
}
