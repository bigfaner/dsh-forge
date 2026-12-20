import type {
  CommandGroupMetrics,
  SessionMetrics,
  ToolCallDetail,
} from './fold.js'

/** 一段闲置：半开区间 [startMs, endMs)，紧邻其前的会话 id */
export interface IdleGap {
  readonly startMs: number
  readonly endMs: number
  readonly durationMs: number
  readonly precedingSessionId: string
}

export interface AuditSummary {
  readonly spanMs: number
  readonly activeMs: number
  readonly idleMs: number
  readonly idleGaps: readonly IdleGap[]
  readonly longestCalls: readonly ToolCallDetail[]
  readonly mostRepeatedCommands: readonly CommandGroupMetrics[]
  /** 全会话合计计算；零调用时缺席 */
  readonly toolFailureRate?: number
}

export interface SummarizeOptions {
  readonly topN: number
}

interface SpannedSession {
  readonly sessionId: string
  readonly startMs: number
  readonly endMs: number
}

/** 跨会话汇总：吃 foldSession 的逐会话产出，不触碰事件 */
export function summarizeSessions(
  sessions: readonly SessionMetrics[],
  options: SummarizeOptions,
): AuditSummary {
  const spanned = sessions
    .filter(
      (s): s is SessionMetrics & { spanStartMs: number; spanEndMs: number } =>
        s.spanStartMs !== null && s.spanEndMs !== null,
    )
    .map((s) => ({
      sessionId: s.sessionId,
      startMs: s.spanStartMs,
      endMs: s.spanEndMs,
    }))
    .sort(byStartTime)
  const spanMs =
    spanned.length === 0
      ? 0
      : Math.max(...spanned.map((s) => s.endMs)) -
        Math.min(...spanned.map((s) => s.startMs))
  const { activeMs, idleGaps } = scanIntervals(spanned)
  return {
    spanMs,
    activeMs,
    idleMs: spanMs - activeMs,
    idleGaps: takeTop(idleGaps, options.topN, byGapDurationDesc),
    longestCalls: takeTop(
      sessions.flatMap((s) => s.calls),
      options.topN,
      byCallDurationDesc,
    ),
    mostRepeatedCommands: mostRepeatedCommandsOf(sessions, options.topN),
    ...toolFailureRateOf(sessions),
  }
}

/** 单趟扫描：按 start 升序合并半开区间得活跃并集；闲置段取当前最大 end 与下一段 start 之间 */
function scanIntervals(spanned: readonly SpannedSession[]): {
  activeMs: number
  idleGaps: IdleGap[]
} {
  let activeMs = 0
  let maxEnd = 0
  let maxEndOwner = ''
  let started = false
  const idleGaps: IdleGap[] = []
  for (const session of spanned) {
    if (started && session.startMs > maxEnd) {
      idleGaps.push({
        startMs: maxEnd,
        endMs: session.startMs,
        durationMs: session.startMs - maxEnd,
        precedingSessionId: maxEndOwner,
      })
    } else if (started) {
      activeMs -= Math.min(maxEnd, session.endMs) - session.startMs
    }
    activeMs += session.endMs - session.startMs
    if (!started || session.endMs > maxEnd) {
      maxEnd = session.endMs
      maxEndOwner = session.sessionId
    }
    started = true
  }
  return { activeMs, idleGaps }
}

function toolFailureRateOf(
  sessions: readonly SessionMetrics[],
): Pick<AuditSummary, 'toolFailureRate'> | {} {
  let calls = 0
  let failures = 0
  for (const session of sessions) {
    for (const group of session.toolGroups) {
      calls += group.calls
      failures += group.failures
    }
  }
  return calls > 0 ? { toolFailureRate: failures / calls } : {}
}

/** 跨会话合并同命令组：同组判据是规范化命令文本本身，count 跨会话累加，toolName 取首次出现 */
function mostRepeatedCommandsOf(
  sessions: readonly SessionMetrics[],
  topN: number,
): CommandGroupMetrics[] {
  const merged = new Map<string, CommandGroupMetrics>()
  for (const session of sessions) {
    for (const group of session.commandGroups) {
      const existing = merged.get(group.command)
      merged.set(
        group.command,
        existing === undefined
          ? group
          : { ...existing, count: existing.count + group.count },
      )
    }
  }
  return [...merged.values()].sort(byCommandCountDesc).slice(0, topN)
}

function byStartTime(a: SpannedSession, b: SpannedSession): number {
  return (
    a.startMs - b.startMs ||
    (a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0)
  )
}

function byGapDurationDesc(a: IdleGap, b: IdleGap): number {
  return b.durationMs - a.durationMs || a.startMs - b.startMs
}

function byCallDurationDesc(a: ToolCallDetail, b: ToolCallDetail): number {
  return (
    b.durationMs - a.durationMs ||
    byString(a.sessionId, b.sessionId) ||
    a.startedMs - b.startedMs
  )
}

function byCommandCountDesc(
  a: CommandGroupMetrics,
  b: CommandGroupMetrics,
): number {
  return b.count - a.count || byString(a.command, b.command)
}

function byString(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function takeTop<T>(
  items: readonly T[],
  topN: number,
  compare: (a: T, b: T) => number,
): T[] {
  return [...items].sort(compare).slice(0, topN)
}
