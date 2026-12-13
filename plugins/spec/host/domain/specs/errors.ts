// 域错误单源（plugin-spec 1.3，code-design §1②）——typed Error 码制（ERR_SPEC_*），
// 禁 message 字符串判据；SpecErrorDataMap = 逐码 details 载荷单一事实源（d.ts 逐码引用）。
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type { AcEntry } from '../../db/row-types.js'

export type SpecErrorCode =
  | 'ERR_SPEC_GOALS_EMPTY'
  | 'ERR_SPEC_CRITERION_EMPTY'
  | 'ERR_SPEC_TIERS_INVALID'
  | 'ERR_SPEC_DUPLICATE_SLUG'
  | 'ERR_SPEC_DUPLICATE_DOC_PATH'
  | 'ERR_SPEC_NOT_FOUND'
  | 'ERR_SPEC_DELETE_NOT_ALLOWED'
  | 'ERR_SPEC_TASK_CARDS_PRESENT'
  | 'ERR_SPEC_ARCHIVED_FROZEN'
  | 'ERR_SPEC_ILLEGAL_TRANSITION'
  | 'ERR_SPEC_REJECT_NOTE_REQUIRED'
  | 'ERR_SPEC_ACTOR_INVALID'
  | 'ERR_SPEC_DOC_WRITE'
  | 'ERR_SPEC_GOAL_ILLEGAL_TRANSITION'
  | 'ERR_SPEC_GOAL_REJECT_NOTE_REQUIRED'
  | 'ERR_SPEC_GOAL_NOT_FOUND'
  | 'ERR_SPEC_REVIEW_GAP_NOTE_REQUIRED'
  | 'ERR_SPEC_REVIEW_GOAL_NOT_REVIEWING'
  | 'ERR_SPEC_REVIEW_KIND_INVALID'
  | 'ERR_SPEC_ROADMAP_UNKNOWN'
  | 'ERR_SPEC_ROADMAP_TERMINAL'
  | 'ERR_SPEC_MILESTONE_UNKNOWN'
  | 'ERR_SPEC_MILESTONE_PROJECT_MISMATCH'
  | 'ERR_SPEC_MOVE_ANCHOR_INVALID'
  | 'ERR_SPEC_AC_INVALID'
  | 'ERR_SPEC_AC_ADDRESS_UNKNOWN'
  | 'ERR_SPEC_CONFIRM_NOT_ACHIEVED'
  | 'ERR_SPEC_INCLUDE_UNKNOWN'
  | 'ERR_SPEC_REMOTE_INVALID_INPUT'

export interface SpecGoalInputDetail {
  readonly title?: string
  readonly brief?: string
  readonly acs?: readonly string[]
}

export interface SpecErrorDataMap {
  ERR_SPEC_UNAVAILABLE: Record<string, never>
  ERR_SPEC_IDENTITY_UNRESOLVED: { readonly projectId?: string }
  ERR_SPEC_REMOTE_FAILED: Record<string, never>
  ERR_SPEC_REMOTE_INVALID_INPUT: Record<string, never>
  ERR_SPEC_GOALS_EMPTY: {
    readonly goals?: readonly SpecGoalInputDetail[]
    readonly goal?: SpecGoalInputDetail
  }
  ERR_SPEC_CRITERION_EMPTY: { readonly goal?: SpecGoalInputDetail }
  ERR_SPEC_TIERS_INVALID: { readonly tiers?: readonly string[] }
  ERR_SPEC_DUPLICATE_SLUG: { readonly slug?: string }
  ERR_SPEC_DUPLICATE_DOC_PATH: { readonly docRelPath?: string }
  ERR_PROJECT_KEY_DERIVATION: Record<string, never>
  ERR_SPEC_NOT_FOUND: {
    readonly slug?: string
    readonly entityKind?: string
    readonly entityId?: string
  }
  ERR_SPEC_DELETE_NOT_ALLOWED: {
    readonly slug?: string
    readonly status?: string
  }
  ERR_SPEC_TASK_CARDS_PRESENT: {
    readonly slug?: string
    readonly reason?: 'service-absent' | 'query-failed' | 'cards-present'
    readonly cardCount?: number
  }
  ERR_SPEC_ARCHIVED_FROZEN: { readonly slug?: string; readonly status?: string }
  ERR_SPEC_ILLEGAL_TRANSITION: {
    readonly fromStatus?: string
    readonly toStatus?: string
  }
  ERR_SPEC_REJECT_NOTE_REQUIRED: {
    readonly slug?: string
    readonly milestoneId?: string
    readonly roadmapId?: string
  }
  ERR_SPEC_ACTOR_INVALID: { readonly actor?: string }
  ERR_SPEC_DOC_WRITE: {
    readonly relPath?: string
    readonly projectKey?: string
  }
  ERR_SPEC_GOAL_ILLEGAL_TRANSITION: {
    readonly fromStatus?: string
    readonly toStatus?: string
  }
  ERR_SPEC_GOAL_REJECT_NOTE_REQUIRED: { readonly goalId?: string }
  ERR_SPEC_GOAL_NOT_FOUND: {
    readonly goalId?: string
    readonly slug?: string
    readonly goalSeq?: number
    readonly specId?: string
  }
  ERR_SPEC_REVIEW_GAP_NOTE_REQUIRED: {
    readonly goalId?: string
    readonly entityId?: string
  }
  ERR_SPEC_REVIEW_GOAL_NOT_REVIEWING: {
    readonly goalId?: string
    readonly goalStatus?: string
  }
  ERR_SPEC_REVIEW_KIND_INVALID: { readonly entityKind?: string }
  ERR_SPEC_ROADMAP_UNKNOWN: {
    readonly slug?: string
    readonly roadmapId?: string
    readonly projectKey?: string
  }
  ERR_SPEC_ROADMAP_TERMINAL: { readonly roadmapId?: string }
  ERR_SPEC_MILESTONE_UNKNOWN: {
    readonly milestoneId?: string
    readonly roadmapId?: string
  }
  ERR_SPEC_MILESTONE_PROJECT_MISMATCH: {
    readonly milestoneId?: string
    readonly projectKey?: string
  }
  ERR_SPEC_MOVE_ANCHOR_INVALID: {
    readonly anchor?: { readonly before?: string; readonly after?: string }
    readonly anchorId?: string
  }
  ERR_SPEC_AC_INVALID: {
    readonly raw?: readonly AcEntry[] | readonly JsonValue[]
    readonly item?: AcEntry | JsonValue
  }
  ERR_SPEC_AC_ADDRESS_UNKNOWN: { readonly missingIds?: readonly string[] }
  ERR_SPEC_CONFIRM_NOT_ACHIEVED: {
    readonly roadmapId?: string
    readonly fromStatus?: string
    readonly derived?: boolean
  }
  ERR_SPEC_INCLUDE_UNKNOWN: {
    readonly include?: readonly string[]
    readonly allowed?: readonly string[]
  }
  ERR_SPEC_SESSION_ABSENT: Record<string, never>
}

/** spec 域 typed Error（code = 唯一判据；message 仅人读；data 逐码类型化必填）。 */
export class SpecError<C extends SpecErrorCode = SpecErrorCode> extends Error {
  readonly code: C
  readonly data: SpecErrorDataMap[C]

  constructor(code: C, message: string, data: SpecErrorDataMap[C]) {
    super(message)
    this.name = 'SpecError'
    this.code = code
    this.data = data
  }
}

export function isSpecError(e: Error): e is SpecError {
  return e instanceof SpecError
}
