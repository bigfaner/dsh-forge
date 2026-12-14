// commands 域共享测试替身工厂（替身只落测试目录）——会话 append spy、agent steer spy、
// 指令调用收束、脚本化问询 face；唯一类型边界 = invocationOf 的 `as Agent` 收束单点。
import { CommandId } from '@deepseek-ai/dsh-commands'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { TextBlock, UserMessage } from '@deepseek-ai/dsh-llm'
import type { AskUserQuestionRequest } from '@deepseek-ai/dsh-user-questions'
import type { ForgeScheduleEventPayload } from '@dsh-forge/lib-api/dto/forge'
import type { ForgeCommandInvocation, ForgeDiagBase } from '../../host/faces.js'
import type { HandoffSessionFace } from '../../host/progress/index.js'

export interface SessionAppendRecord {
  type: string
  data: ForgeScheduleEventPayload
}

export interface StubAgentFace {
  readonly session?: HandoffSessionFace
  steer?(message: UserMessage): void
}

export function sessionFace(
  appends: SessionAppendRecord[],
  cwd?: string,
): HandoffSessionFace {
  const header: HandoffSessionFace['header'] & { cwd?: string } =
    cwd === undefined ? {} : { origin: undefined, cwd }
  return {
    id: 'sess-1',
    header,
    append: (type: string, data: ForgeScheduleEventPayload) => {
      appends.push({ type, data })
      return undefined
    },
  }
}

export function cwdSessionFace(
  appends: SessionAppendRecord[],
): HandoffSessionFace {
  return sessionFace(appends, 'Z:\\ws')
}

export function agentFace(
  session: HandoffSessionFace | undefined,
  steered: UserMessage[],
): StubAgentFace {
  return {
    session,
    steer(message: UserMessage): void {
      steered.push(message)
    },
  }
}

// 类方法形态的 agent：steer 摘下接收者裸调时 this = undefined 即抛（真机判例 bug 2584ba1d）
export class ClassAgent {
  readonly session: HandoffSessionFace | undefined
  readonly inbox: { send(message: UserMessage): void }
  constructor(session: HandoffSessionFace | undefined, steered: UserMessage[]) {
    this.session = session
    this.inbox = { send: (message) => void steered.push(message) }
  }
  steer(message: UserMessage): void {
    this.inbox.send(message)
  }
}

export function invocationOf(
  agent: StubAgentFace,
  rawInput = '',
): ForgeCommandInvocation {
  return {
    commandId: CommandId('cmd-1'),
    agent: agent as Agent,
    rawInput,
    attachments: [],
    signal: new AbortController().signal,
  }
}

export function diagOf(
  warns: ForgeDiagBase[],
): (payload: ForgeDiagBase) => void {
  return (payload) => void warns.push(payload)
}

export interface AskScript {
  selected?: readonly string[]
  throwWith?: Error
}

export function scriptedAskFace(script: AskScript = {}) {
  const requests: AskUserQuestionRequest[] = []
  return {
    requests,
    ask: async (request: AskUserQuestionRequest) => {
      requests.push(request)
      if (script.throwWith !== undefined) throw script.throwWith
      return {
        answers: [
          { id: request.questions[0]?.id, selected: script.selected ?? [] },
        ],
      }
    },
  }
}

export function textBlocksOf(message: UserMessage): string[] {
  return message.content
    .filter((block): block is TextBlock => block.type === 'text')
    .map((block) => block.text)
}
