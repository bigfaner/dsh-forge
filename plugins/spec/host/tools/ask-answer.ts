import type { DiagLevel } from '@dsh-forge/lib-api/diag'
import type { AskUserQuestionAnswer } from '@deepseek-ai/dsh-user-questions'
import type { SpecAskFace } from '../faces.js'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'

const ERR_CONFIRM_UNAVAILABLE = 'ERR_SPEC_CONFIRM_UNAVAILABLE'

export function requireAskFace(
  askOf: (() => SpecAskFace | undefined) | undefined,
  unavailableHint: string,
): SpecAskFace {
  let ask: SpecAskFace | undefined
  try {
    ask = askOf?.()
  } catch {
    ask = undefined
  }
  if (ask === undefined) {
    throw new Error(
      `${ERR_CONFIRM_UNAVAILABLE}: 确认通道不可用——请用户在消息中明确下令${unavailableHint}后重试（届时可声明 user_granted）。`,
    )
  }
  return ask
}

function entryOf(
  answer: AskUserQuestionAnswer | undefined,
  id: string,
): AskUserQuestionAnswer['answers'][number] | undefined {
  return answer?.answers.find((entry) => entry.id === id)
}

export function selectedLabelsOf(
  answer: AskUserQuestionAnswer | undefined,
  id: string,
): readonly string[] {
  return entryOf(answer, id)?.selected ?? []
}

export function customTextOf(
  answer: AskUserQuestionAnswer | undefined,
  id: string,
): string | undefined {
  const custom = entryOf(answer, id)?.custom
  return custom !== undefined && custom !== '' ? custom : undefined
}

export function concludeTurnIfPossible(
  exec: ToolRunContext,
  diag: ((line: string, level?: DiagLevel) => void) | undefined,
  warnText: string,
): void {
  if (typeof exec.concludeTurn === 'function') {
    exec.concludeTurn()
  } else {
    diag?.(warnText, 'warn')
  }
}

export function unansweredNotice(
  text: string | undefined,
  options: {
    readonly dialog: string
    readonly pending: string
    readonly retry: string
  },
): string {
  if (text === undefined) {
    return `用户未在${options.dialog}中作答（已跳过），${options.pending}，spec 未流转；请用户${options.retry}。`
  }
  return `用户未在${options.dialog}中点选，只输入了文字：「${text}」，${options.pending}，spec 未流转。`
}
