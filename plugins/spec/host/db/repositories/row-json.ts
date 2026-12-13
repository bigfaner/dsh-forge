import { z } from 'zod'
import type { AcEntry } from '../row-types.js'

export const tiersJsonSchema = z.array(z.string())

export const acEntryJsonSchema = z.object({
  id: z.string().min(1),
  criterion: z.string().min(1),
  address: z.string().optional(),
})

function issueText(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ')
}

function failColumn(source: string, field: string, issues: string): never {
  throw new Error(
    `[row-json] ${source} 的 ${field} 损坏（schema 校验不过）：${issues}`,
  )
}

function parseColumn<T>(
  schema: z.ZodType<T>,
  raw: string,
  source: string,
  field: string,
): T {
  try {
    const result = schema.safeParse(JSON.parse(raw))
    if (!result.success) failColumn(source, field, issueText(result.error))
    return result.data
  } catch (cause) {
    if (cause instanceof SyntaxError) {
      throw new Error(
        `[row-json] ${source} 的 ${field} 不是合法 JSON：${cause.message}`,
      )
    }
    throw cause
  }
}

export function parseTiersJson(raw: string, source: string): string[] {
  return parseColumn(tiersJsonSchema, raw, source, 'tiers_json')
}

export function parseAcEntriesJson(raw: string, source: string): AcEntry[] {
  return parseColumn(z.array(acEntryJsonSchema), raw, source, 'ac_json')
}
