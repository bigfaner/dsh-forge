// createForgeSpecsService 域 harness：内存库 + 演示 spec 种子（域测试共用组合根）；
// Goal 动词域 harness（推进/复核/终审/auto-confirm 四组测试共用）与 SpecError code 提取。
import { projectKeyOf } from '@dsh-forge/lib-path'
import type { DiagEventPayload } from '@dsh-forge/lib-diag'
import { openSpecDb, type SpecDomainDb } from '../../host/db/connection.js'
import { createForgeSpecsService } from '../../host/domain/specs/service.js'
import type { ForgeSpecsService } from '../../host/domain/specs/service.js'
import type { GoalVerbDeps } from '../../host/domain/specs/goal-advance.js'
import type { AcSettlementsFace } from '../../host/tools/projection.js'

type ForgeSpecsServiceDeps = Parameters<typeof createForgeSpecsService>[0]

/** Goal 动词域诊断载荷（GoalVerbDeps.onDiag 入参——emitDiagOrFallback 同构）。 */
export type GoalVerbDiagPayload = Omit<DiagEventPayload, 'process'>

export interface SpecDomainHarness {
  readonly deps: ForgeSpecsServiceDeps
  readonly service: ForgeSpecsService
  readonly db: SpecDomainDb
  readonly specSlug: string
  readonly specId: string
  readonly projectKey: string
  readonly dispose: () => void
}

export async function createSpecDomainHarness(
  goalAcs: readonly string[][] = [['判据 A'], ['判据 B']],
): Promise<SpecDomainHarness> {
  const db = openSpecDb('.', { file: ':memory:' })
  const service = createForgeSpecsService({
    db: db.db,
    repos: db.repos,
    writeSpecDoc: () => {},
  })
  const specSlug = 'demo-spec'
  const projectKey = projectKeyOf('Z:\\project\\demo')
  await service.createSpec({
    cwd: 'Z:\\project\\demo',
    slug: specSlug,
    title: '演示规格',
    goals: goalAcs.map((acs, i) => ({ title: `目标${i + 1}`, acs })),
    docRelPath: '.forge/specs/demo-spec/spec.md',
  })
  const specId = db.repos.specs.getBySlug(projectKey, specSlug)!.id
  return {
    deps: { db: db.db, repos: db.repos, writeSpecDoc: () => {} },
    service,
    db,
    specSlug,
    specId,
    projectKey,
    dispose: () => {
      db.db.close()
    },
  }
}

export interface GoalVerbHarness {
  readonly domain: SpecDomainDb
  readonly deps: GoalVerbDeps
  readonly specId: string
  readonly specSlug: string
  readonly projectKey: string
  readonly goalIds: readonly string[]
  readonly diags: GoalVerbDiagPayload[]
  /** AC 投影现查缝变档（运行期换 face；undefined = no-task-data 降级）。 */
  readonly setAcSettlements: (face: AcSettlementsFace | undefined) => void
  readonly dispose: () => void
}

/**
 * Goal 动词域组合根：demo spec 直接置 in_progress（状态门 bug 41632974 的放行档——
 * 非 in_progress 用例以 repo 现值写径自行改写）、单调时钟、diag 桩与 AC 投影缝。
 */
export async function createGoalVerbHarness(
  goalAcs: readonly string[][] = [['判据 A'], ['判据 B']],
  opts: { readonly acSettlements?: AcSettlementsFace } = {},
): Promise<GoalVerbHarness> {
  const base = await createSpecDomainHarness(goalAcs)
  base.db.repos.specs.updateStatus(
    base.specId,
    'in_progress',
    '2026-01-01T00:00:00.000Z',
  )
  const goalIds = base.db.repos.specs
    .listGoalsBySpec(base.specId)
    .map((g) => g.id)
  const diags: GoalVerbDiagPayload[] = []
  let face: AcSettlementsFace | undefined = opts.acSettlements
  let clock = 0
  const deps: GoalVerbDeps = {
    db: base.db.db,
    repos: base.db.repos,
    now: () => new Date(Date.now() + ++clock).toISOString(),
    onDiag: (payload) => diags.push({ ...payload }),
    acSettlementsOf: () => face,
  }
  return {
    domain: base.db,
    deps,
    specId: base.specId,
    specSlug: base.specSlug,
    projectKey: base.projectKey,
    goalIds,
    diags,
    setAcSettlements: (f) => {
      face = f
    },
    dispose: base.dispose,
  }
}

/** AC 投影替身：全部判据 met（推进/复核/终审的前置投影）。 */
export const allMetAcSettlementsFace: AcSettlementsFace = {
  async matchAcSettlements(_projectKey, criteria) {
    return {
      matches: criteria.map((criterion) => ({ criterion, met: true })),
      unmatched: [],
    }
  },
}

/** AC 投影替身：全部判据 unmet + unmatched（回退信号）。 */
export const allUnmetAcSettlementsFace: AcSettlementsFace = {
  async matchAcSettlements(_projectKey, criteria) {
    return {
      matches: criteria.map((criterion) => ({
        criterion,
        met: false,
        unmatched: true,
      })),
      unmatched: criteria,
    }
  },
}

/** 同步域动词抛出的 SpecError code 提取（非法径负例断言共用）。 */
export function specErrorCodeOf<T>(fn: () => T): string {
  try {
    fn()
  } catch (cause) {
    return (cause as { code?: string }).code ?? `unexpected:${String(cause)}`
  }
  throw new Error('expected SpecError')
}
