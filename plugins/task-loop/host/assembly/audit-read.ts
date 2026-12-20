// 读面编排（audit-efficiency 2.2）：容器 slug → 任务集 → 关联会话 id 去重集（复用既有
// listTasks 水化 sessionIds——双源并集单点，不另写 SQL）；逐会话「读取 → 折叠 → 丢弃事件」
// 串行流水，任何时刻至多持有一个会话的完整事件（spec 性能判据）；读不到的会话进不可得清单
// 并注明原因、其余照常；服务缺席返回结构化的服务不可得，不读落盘文件。
import { foldSession, type SessionMetrics } from '../domain/audit/fold.js'
import {
  DEFAULT_RECOGNITION_RULES,
  type RecognitionRules,
} from '../domain/audit/recognition.js'
import {
  summarizeSessions,
  type AuditSummary,
} from '../domain/audit/summarize.js'
import { listTasks } from '../domain/tasks/list.js'
import type { TasksVerbDeps } from '../domain/tasks/types.js'
import type {
  SessionReadOutcome,
  SessionReaderFace,
} from './audit-session-reader.js'

export type AuditRequest =
  | { readonly kind: 'by-slug'; readonly slug: string }
  | { readonly kind: 'by-ids'; readonly sessionIds: readonly string[] }

export interface AuditUnavailableRow {
  readonly sessionId: string
  readonly reason: string
}

export type AuditReadOutcome =
  | { readonly kind: 'service-unavailable' }
  | {
      readonly kind: 'ok'
      readonly sessions: readonly SessionMetrics[]
      readonly summary: AuditSummary
      readonly unavailable: readonly AuditUnavailableRow[]
    }

export interface AuditReadDeps {
  readonly verbDeps: TasksVerbDeps
  readonly readerOf: () => SessionReaderFace | undefined
  readonly rules?: RecognitionRules
}

export interface AuditReadInput {
  readonly projectKey: string
  readonly request: AuditRequest
  readonly topN: number
}

export async function readAuditSessions(
  deps: AuditReadDeps,
  input: AuditReadInput,
): Promise<AuditReadOutcome> {
  const reader = deps.readerOf()
  if (reader === undefined) return { kind: 'service-unavailable' }
  const sessionIds = await sessionIdsOf(deps, input)
  const rules = deps.rules ?? DEFAULT_RECOGNITION_RULES
  const sessions: SessionMetrics[] = []
  const unavailable: AuditUnavailableRow[] = []
  for (const sessionId of sessionIds) {
    const outcome = await reader.readSessionById(sessionId)
    if (outcome.status === 'ok') {
      sessions.push(
        foldSession({ sessionId, events: outcome.snapshot.events }, rules),
      )
    } else {
      unavailable.push(unavailableRowOf(sessionId, outcome))
    }
  }
  return {
    kind: 'ok',
    sessions,
    summary: summarizeSessions(sessions, { topN: input.topN }),
    unavailable,
  }
}

async function sessionIdsOf(
  deps: AuditReadDeps,
  input: AuditReadInput,
): Promise<readonly string[]> {
  if (input.request.kind === 'by-ids') return [...input.request.sessionIds]
  const cards = await listTasks(deps.verbDeps, {
    projectKey: input.projectKey,
    slug: input.request.slug,
  })
  return [...new Set(cards.flatMap((card) => card.sessionIds ?? []))]
}

function unavailableRowOf(
  sessionId: string,
  outcome: Exclude<SessionReadOutcome, { status: 'ok' }>,
): AuditUnavailableRow {
  return outcome.status === 'not-found'
    ? { sessionId, reason: 'session not found' }
    : { sessionId, reason: outcome.reason }
}
