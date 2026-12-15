import {
  DIAG_EVENT,
  type DiagEventPayload,
  type DiagLevel,
} from '@dsh-forge/lib-api/diag'

export interface DiagEmitFace {
  emit(event: string, payload: DiagEventPayload): void
}

export function emitDiag(ctx: DiagEmitFace, payload: DiagEventPayload): void {
  ctx.emit(DIAG_EVENT, payload)
}

function emitConsoleLine(line: string, level: DiagLevel): void {
  if (level === 'error') console.error(line)
  else console.warn(line)
}

function diagConsoleLine(
  payload: Pick<DiagEventPayload, 'event' | 'message'>,
): string {
  return `[${payload.event}] ${payload.message}`
}

export function diagConsoleFallback(
  payload: Omit<DiagEventPayload, 'process'>,
): void {
  emitConsoleLine(diagConsoleLine(payload), payload.level)
}

export function consoleDiagFallback(
  line: string,
  level: DiagLevel = 'warn',
): void {
  emitConsoleLine(line, level)
}

export function emitDiagOrFallback(
  onDiag: ((payload: Omit<DiagEventPayload, 'process'>) => void) | undefined,
  payload: Omit<DiagEventPayload, 'process'>,
): void {
  if (onDiag !== undefined) {
    try {
      onDiag(payload)
      return
    } catch {}
  }
  diagConsoleFallback(payload)
}
