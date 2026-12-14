import { z } from 'zod'
import {
  EVIDENCE_SOURCE_KEY,
  EVIDENCE_SOURCE_REVIEW,
} from '../../contract-constants.js'
import type { DiagEventPayload, TaskAcResult } from './types.js'
import type { SettlementEvidence } from '../../db/repositories/settlement-repo.js'

export type JsonDecodeDiag = (payload: DiagEventPayload) => void

export const JSON_VALUE_SCHEMA = z.json()
export type JsonValue = z.output<typeof JSON_VALUE_SCHEMA>

export const STRING_ARRAY_SCHEMA: z.ZodType<string[]> = z.array(z.string())

const TASK_AC_RESULT_SCHEMA = z.object({
  criterion: z.string(),
  met: z.boolean(),
  evidence: z.string().optional(),
})
export const AC_RESULTS_SCHEMA: z.ZodType<TaskAcResult[]> = z.array(
  TASK_AC_RESULT_SCHEMA,
)

export const STRING_RECORD_SCHEMA: z.ZodType<Record<string, string>> = z.record(
  z.string(),
  z.string(),
)

export const STRING_JSON_RECORD_SCHEMA: z.ZodType<Record<string, JsonValue>> =
  z.record(z.string(), JSON_VALUE_SCHEMA)

const GATES_SCHEMA = z.object({
  compile: z.boolean().optional(),
  fmt: z.boolean().optional(),
  lint: z.boolean().optional(),
  test: z.boolean().optional(),
  coverage: z.number().optional(),
  evidenceDebt: z
    .object({
      suite: z.string(),
      specs: z.array(z.string()),
      note: z.string().optional(),
    })
    .optional(),
})

const EVIDENCE_COMMON = {
  gates: GATES_SCHEMA.optional(),
  files: z.array(z.string()).optional(),
  fields: z.record(z.string(), JSON_VALUE_SCHEMA).optional(),
  [EVIDENCE_SOURCE_KEY]: z.literal(EVIDENCE_SOURCE_REVIEW).optional(),
}

export const SETTLEMENT_EVIDENCE_SCHEMA: z.ZodType<SettlementEvidence> =
  z.union([
    z.looseObject({ summary: z.string(), ...EVIDENCE_COMMON }),
    z.looseObject({ reason: z.string(), ...EVIDENCE_COMMON }),
  ])

function warnDecode(
  onDiag: JsonDecodeDiag | undefined,
  source: string | undefined,
  cause: string,
): void {
  if (onDiag === undefined) return
  onDiag({
    level: 'warn',
    event: 'tasks-json-decode',
    message: `外部 JSON 负载 schema 校验未过，按缺省值降级（${source ?? 'json'}）：${cause}`,
  })
}

export function decodeJson<T>(
  raw: string,
  schema: z.ZodType<T>,
  onDiag?: JsonDecodeDiag,
  source?: string,
): T | undefined {
  try {
    const result = schema.safeParse(JSON.parse(raw))
    if (result.success) return result.data
    warnDecode(onDiag, source, result.error.issues[0]?.message ?? '劣形负载')
    return undefined
  } catch (cause) {
    warnDecode(
      onDiag,
      source,
      cause instanceof Error ? cause.message : String(cause),
    )
    return undefined
  }
}
