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
  judgePluginDepAbsence,
  type AbsenceDiagnosis,
  type FiberDepSnapshot,
} from './plugin-dep-judge.js'
