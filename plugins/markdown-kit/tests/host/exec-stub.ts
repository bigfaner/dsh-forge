// 官方 ToolCallId/ToolExecutionToken 品牌符号私有不可命名构造——裸对象承载运行期同形值，锚定官方类型。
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

export function execWithCwd(cwd: string): ToolRunContext {
  const stub = baseExec()
  Object.assign(stub, { agent: { session: { header: { cwd } } } })
  return stub
}

/** 无会话身份变体（sessionCwdOf 缺席面——ERR_IO 拒绝锚） */
export function execWithoutSession(): ToolRunContext {
  return baseExec()
}
