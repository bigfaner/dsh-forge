// ui/shared/wire-schemas —— /api/expert-squad 应答 zod schema（client 外部数据入口单点：response.json() 经此校验取型，畸形拒收）。
import { z } from 'zod/mini'

export const expertViewSchema = z.object({
  name: z.string(),
  title: z.string(),
  description: z.string(),
  personaMd: z.string(),
  tools: z.array(z.string()),
  skills: z.array(z.string()),
  provider: z.optional(z.string()),
  model: z.optional(z.string()),
  reasoning: z.optional(z.string()),
  origin: z.string(),
  enabled: z.boolean(),
  updatedAt: z.optional(z.string()),
  effective: z.optional(z.boolean()),
  sourcePath: z.optional(z.string()),
  instanceId: z.optional(z.string()),
})

export const expertListResponseSchema = z.array(expertViewSchema)

const candidateEntrySchema = z.union([
  z.pipe(
    z.string(),
    z.transform((name) => ({ name })),
  ),
  z.object({
    name: z.string(),
    source: z.optional(z.string()),
  }),
])

export const candidateCatalogResponseSchema = z.object({
  tools: z.optional(z.array(candidateEntrySchema)),
  skills: z.optional(z.array(candidateEntrySchema)),
})

export const delegateStateSchema = z.union([
  z.object({ status: z.literal('registered') }),
  z.object({ status: z.literal('degraded'), reason: z.optional(z.string()) }),
])

export const runStateResponseSchema = z.object({
  delegate: z.optional(delegateStateSchema),
})
