// createForgeSpecsService 域 harness：内存库 + 演示 spec 种子（域测试共用组合根）。
import { openSpecDb, type SpecDomainDb } from '../../host/db/connection.js'
import { createForgeSpecsService } from '../../host/domain/specs/service.js'

type ForgeSpecsServiceDeps = Parameters<typeof createForgeSpecsService>[0]

export interface SpecDomainHarness {
  readonly deps: ForgeSpecsServiceDeps
  readonly db: SpecDomainDb
  readonly specSlug: string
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
  await service.createSpec({
    cwd: 'Z:\\project\\demo',
    slug: 'demo-spec',
    title: '演示规格',
    goals: goalAcs.map((acs, i) => ({ title: `目标${i + 1}`, acs })),
    docRelPath: '.forge/specs/demo-spec/spec.md',
  })
  return {
    deps: { db: db.db, repos: db.repos, writeSpecDoc: () => {} },
    db,
    specSlug: 'demo-spec',
    dispose: () => {
      db.db.close()
    },
  }
}
