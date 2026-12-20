// 会话事件夹具构造器（替身只落测试目录）：按官方 SessionEvent 判别联合产出单条事件，
// 供折叠单测直接喂 foldSession——零 IO、零装配点。
import type {
  SessionEvent,
  SessionEventType,
  TurnEndReason,
} from '@deepseek-ai/dsh-session/types'
import { SessionSeq } from '@deepseek-ai/dsh-session/types'
import { MessageId, ToolCallId } from '@deepseek-ai/dsh-llm'
import type { TokenUsage, ToolResultMessage } from '@deepseek-ai/dsh-llm'

const COMPLETED: TurnEndReason = { kind: 'completed' }

export function turnStart(
  turn: number,
  time: number,
  seq: number,
): SessionEvent<'turn/start'> {
  return { type: 'turn/start', seq: SessionSeq(seq), time, data: { turn } }
}

export function turnEnd(
  turn: number,
  time: number,
  seq: number,
): SessionEvent<'turn/end'> {
  return {
    type: 'turn/end',
    seq: SessionSeq(seq),
    time,
    data: { turn, reason: COMPLETED },
  }
}

export function stepStart(
  turn: number,
  step: number,
  time: number,
  seq: number,
): SessionEvent<'step/start'> {
  return {
    type: 'step/start',
    seq: SessionSeq(seq),
    time,
    data: { turn, step },
  }
}

export function stepEnd(
  turn: number,
  step: number,
  time: number,
  seq: number,
): SessionEvent<'step/end'> {
  return { type: 'step/end', seq: SessionSeq(seq), time, data: { turn, step } }
}

export function toolCall(
  turn: number,
  step: number,
  callId: string,
  name: string,
  argumentsJson: string,
  time: number,
  seq: number,
): SessionEvent<'tool/call'> {
  return {
    type: 'tool/call',
    seq: SessionSeq(seq),
    time,
    data: {
      turn,
      step,
      callId: ToolCallId(callId),
      name,
      arguments: argumentsJson,
    },
  }
}

export function toolResultMessage(
  callId: string,
  isError?: boolean,
): ToolResultMessage {
  return {
    id: MessageId(`result-${callId}`),
    role: 'tool',
    content: [{ type: 'text', text: 'ok' }],
    source: { kind: 'tool', callId: ToolCallId(callId) },
    toolCallId: ToolCallId(callId),
    ...(isError !== undefined ? { isError } : {}),
  }
}

export function toolResult(
  turn: number,
  step: number,
  callId: string,
  time: number,
  seq: number,
  isError?: boolean,
): SessionEvent<'tool/result'> {
  return {
    type: 'tool/result',
    seq: SessionSeq(seq),
    time,
    surfaceOp: 'append',
    data: { turn, step, message: toolResultMessage(callId, isError) },
  }
}

export function assistantMessage(
  turn: number,
  step: number,
  time: number,
  seq: number,
  usage?: TokenUsage,
): SessionEvent<'assistant/message'> {
  return {
    type: 'assistant/message',
    seq: SessionSeq(seq),
    time,
    surfaceOp: 'append',
    data: {
      turn,
      step,
      message: {
        id: MessageId(`assistant-${seq}`),
        role: 'assistant',
        content: [{ type: 'text', text: 'done' }],
        source: { kind: 'model', provider: 'p', model: 'm' },
      },
      stream: [],
      ...(usage !== undefined ? { usage } : {}),
    },
  }
}

/** 未知事件类型探针：官方 SessionEventMap 为 merge-extensible，经声明合并追加折叠层不认识的类型。 */
declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    'audit/probe-unknown': { probe: string }
  }
}

export function unknownEvent(
  time: number,
  seq: number,
): SessionEvent<'audit/probe-unknown'> {
  return {
    type: 'audit/probe-unknown',
    seq: SessionSeq(seq),
    time,
    data: { probe: 'x' },
  }
}

export type AnySessionEvent = SessionEvent<SessionEventType>
