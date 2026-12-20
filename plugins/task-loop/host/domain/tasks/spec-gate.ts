import type { SpecStatus } from '@dsh-forge/lib-api/plugin-events'
import {
  SpecGateStatusInvalidError,
  SpecGateUnmetError,
} from './errors.js'
import type { DiagEventPayload } from './types.js'

export const SPEC_GATE_CONTEXT_KEY = 'spec_gate' as const

/** spec 状态词表（lib-api SpecStatus 七态单源镜像——requiredStatus 值域校验依据） */
const SPEC_STATUS_VOCABULARY: readonly SpecStatus[] = [
  'draft',
  'awaiting_approval',
  'approved',
  'in_progress',
  'awaiting_acceptance',
  'completed',
  'discarded',
]

export interface SpecGateDeclaration {
  readonly specSlug: string
  readonly requiredStatus: SpecStatus
}

export type SpecGateStatusFace = (
  specSlug: string,
) => Promise<string | undefined>

export interface SpecGateUnmetItem {
  readonly specSlug: string
  readonly requiredStatus: string
  readonly actualStatus: string
}

export function parseSpecGateDeclarations(
  context: Readonly<Record<string, string>>,
): readonly SpecGateDeclaration[] {
  const raw = context[SPEC_GATE_CONTEXT_KEY]
  if (raw === undefined || raw.trim() === '') return []
  const declarations: SpecGateDeclaration[] = []
  for (const segment of raw.split(';')) {
    const eq = segment.indexOf('=')
    if (eq <= 0) continue
    const specSlug = segment.slice(0, eq).trim()
    const requiredStatus = segment.slice(eq + 1).trim()
    if (specSlug === '' || requiredStatus === '') continue
    if (!SPEC_STATUS_VOCABULARY.includes(requiredStatus as SpecStatus))
      throw new SpecGateStatusInvalidError({ specSlug, requiredStatus })
    declarations.push({
      specSlug,
      requiredStatus: requiredStatus as SpecStatus,
    })
  }
  return declarations
}

export interface SpecGateTaskRef {
  readonly slug: string
  readonly localId: string
}

export async function assertSpecGatesMet(
  context: Readonly<Record<string, string>>,
  statusOf: SpecGateStatusFace,
  diag?: (payload: DiagEventPayload) => void,
  taskRef?: SpecGateTaskRef,
): Promise<void> {
  const declarations = parseSpecGateDeclarations(context)
  const unmet: SpecGateUnmetItem[] = []
  for (const declaration of declarations) {
    const actual = await statusOf(declaration.specSlug)
    if (actual === undefined) {
      diag?.({
        level: 'warn',
        event: 'spec-gate-unresolvable',
        message: `spec 前置门状态查询不可得，fail-soft 放行：spec=${declaration.specSlug} required=${declaration.requiredStatus}`,
      })
      continue
    }
    if (actual !== declaration.requiredStatus) {
      unmet.push({
        specSlug: declaration.specSlug,
        requiredStatus: declaration.requiredStatus,
        actualStatus: actual,
      })
    }
  }
  if (unmet.length > 0)
    throw new SpecGateUnmetError({
      unmet,
      ...(taskRef === undefined ? {} : { taskRef }),
    })
}
