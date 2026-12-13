// AC 投影现算单源（query-verbs 与 goal-advance 预筛共用——降级三值封闭：''命中 / absent 缺席或无应答 / throw 抛错）。
import type { AcSettlementsFace } from '../../tools/projection.js'

export type AcProjectionDegraded = '' | 'absent' | 'throw'

export interface AcSettlementsAggregate {
  readonly aggregate:
    | Awaited<ReturnType<AcSettlementsFace['matchAcSettlements']>>
    | undefined
  readonly degradedBy: AcProjectionDegraded
}

export async function matchAcSettlementsOnce(
  face: AcSettlementsFace | undefined,
  projectKey: string,
  criteria: readonly string[],
  specSlugs: readonly string[],
): Promise<AcSettlementsAggregate> {
  if (face === undefined) return { aggregate: undefined, degradedBy: 'absent' }
  try {
    const aggregate = await face.matchAcSettlements(
      projectKey,
      criteria,
      specSlugs,
    )
    return aggregate === undefined
      ? { aggregate: undefined, degradedBy: 'absent' }
      : { aggregate, degradedBy: '' }
  } catch {
    return { aggregate: undefined, degradedBy: 'throw' }
  }
}
