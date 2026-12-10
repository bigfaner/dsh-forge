export {
  DIAG_EVENT,
  consoleDiagFallback,
  diagConsoleFallback,
  emitDiag,
  emitDiagOrFallback,
  type DiagEmitFace,
  type DiagEventPayload,
  type DiagLevel,
  type DiagProcess,
} from './diag.js'
export {
  DiagAppender,
  attachDiagAppender,
  isDiagEventPayload,
  logFileNameFor,
  type AppenderCounters,
  type AppenderDriver,
  type AppenderOptions,
  type AttachedDiagAppender,
  type DiagLine,
  type DiagSubscribeFace,
} from './appender.js'
export {
  judgePluginDepAbsence,
  type AbsenceDiagnosis,
  type FiberDepSnapshot,
} from './plugin-dep-judge.js'
