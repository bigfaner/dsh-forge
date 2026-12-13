// 工具执行面夹具：官方 Session/Agent/ToolRunContext 真类型构造与注册工具提取。
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import {
  SESSION_FORMAT_VERSION,
  type SessionHeader,
} from '@deepseek-ai/dsh-session/types'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import type {
  ToolDefinition,
  ToolExecutionToken,
  ToolRunContext,
} from '@deepseek-ai/dsh-tools'
import type { SpecAssembleContext } from '../../host/faces.js'

export type ToolExecAgentFace = Pick<Agent, 'id' | 'session'>

export type RegisteredToolByName = Map<string, ToolDefinition>

export interface CapturedSection {
  readonly name: string
  readonly order: number
  text(context: SpecAssembleContext): string
}

export function createExecSession(
  id: string,
  header?: Omit<SessionHeader, 'id' | 'version' | 'createdAt' | 'isSeeded'>,
): Session {
  return Session.create(SessionId(id), [], {
    version: SESSION_FORMAT_VERSION,
    id: SessionId(id),
    createdAt: Date.now(),
    isSeeded: false,
    ...header,
  })
}

export function toolExecFace(input: {
  readonly agent: ToolExecAgentFace
  readonly signal?: AbortSignal
}): ToolRunContext {
  const callId = 'support-exec-call' as ToolCallId
  return {
    callId,
    rootCallId: callId,
    name: 'support-exec',
    arguments: {},
    token: Symbol('support-exec-token') as ToolExecutionToken,
    signal: input.signal ?? new AbortController().signal,
    agent: input.agent as Agent,
    deferContext: () => {},
    concludeTurn: () => {},
  }
}

export function execOf(cwd: string): ToolRunContext {
  return toolExecFace({
    agent: {
      id: SessionId('support-agent'),
      session: createExecSession('s1', { cwd }),
    },
  })
}

/** 官方 Agent 消费面替身构造（ToolRunContext.agent 消费切片——官方形参按非可选 Agent 消费） */
export function execAgentOf(input: {
  readonly agent: ToolExecAgentFace
  readonly signal?: AbortSignal
}): Agent {
  const agent = toolExecFace(input).agent
  if (agent === undefined) throw new Error('expected exec agent')
  return agent
}

export function sessionOf(): Session {
  return createExecSession('support-anon')
}

export function findToolByName(
  tools: readonly ToolDefinition[],
  name: string,
): ToolDefinition {
  const tool = tools.find((t) => t.name === name)
  if (tool === undefined) throw new Error(`tool not registered: ${name}`)
  return tool
}
