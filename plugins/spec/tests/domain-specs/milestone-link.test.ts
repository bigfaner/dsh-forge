// assertMilestoneLinkable 判定三分支单测（plugin-spec-roadmaps 1.13，code-design §2 测试锚）
// ——deps 桩查询面（零 db）：缺席拒 / 跨 project 拒 / 可挂链通过。
// 另：废弃自动摘链域逻辑单测（spec-discard-and-delete 任务 7——INV-8 / INV-9），
// 真库（:memory:）+ updateFields 挂链写计数探针（探针装配在测试侧组合根——正式装配路径零改动）。
import { describe, expect, it } from 'vitest'
import { deriveDirName } from '@dsh-forge/lib-path'
import {
  assertMilestoneLinkable,
  type MilestoneLinkQuery,
} from '../../host/domain/specs/milestone-link.js'
import { isSpecError, SpecError } from '../../host/domain/specs/errors.js'
import {
  createForgeSpecsService,
  type ForgeSpecsService,
} from '../../host/domain/specs/service.js'
import { openSpecDb, type SpecDomainDb } from '../../host/db/connection.js'
import type {
  AcEntry,
  MilestoneRow,
  ObjectiveStatus,
  RoadmapRow,
  SpecRow,
} from '../../host/db/row-types.js'

const MILESTONE: MilestoneRow = {
  id: 'ms-1',
  roadmapId: 'rm-1',
  seq: 1,
  title: '里程碑一',
  brief: null,
  acJson: [],
  milestoneStatus: 'pending',
  createdAt: '2026-11-18T00:00:00.000Z',
  updatedAt: '2026-11-18T00:00:00.000Z',
}

const ROADMAP: RoadmapRow = {
  id: 'rm-1',
  projectKey: 'demo',
  slug: 'demo-roadmap',
  title: '路线图',
  brief: null,
  acJson: [],
  roadmapStatus: 'in_progress',
  createdAt: '2026-11-18T00:00:00.000Z',
  updatedAt: '2026-11-18T00:00:00.000Z',
}

function stubQuery(
  overrides: {
    milestone?: MilestoneRow | undefined
    roadmap?: RoadmapRow | undefined
  } = {},
): MilestoneLinkQuery {
  return {
    milestones: {
      findById: (id) =>
        overrides.milestone === undefined && id === MILESTONE.id
          ? MILESTONE
          : (overrides.milestone ?? undefined),
    },
    roadmaps: { findById: () => overrides.roadmap ?? ROADMAP },
  }
}

function codeOf(fn: () => unknown): string {
  try {
    fn()
  } catch (e) {
    expect(isSpecError(e)).toBe(true)
    return (e as SpecError).code
  }
  throw new Error('expected SpecError')
}

describe('assertMilestoneLinkable 三分支', () => {
  it('milestone 缺席 → ERR_SPEC_MILESTONE_UNKNOWN', () => {
    expect(
      codeOf(() =>
        assertMilestoneLinkable(
          stubQuery({ milestone: undefined }),
          'demo',
          'ms-nope',
        ),
      ),
    ).toBe('ERR_SPEC_MILESTONE_UNKNOWN')
  })

  it('milestone 在场但跨 project（roadmap.project_key ≠ 本 spec 归属键）→ ERR_SPEC_MILESTONE_PROJECT_MISMATCH', () => {
    const foreign: RoadmapRow = { ...ROADMAP, projectKey: 'other' }
    expect(
      codeOf(() =>
        assertMilestoneLinkable(
          stubQuery({ roadmap: foreign }),
          'demo',
          MILESTONE.id,
        ),
      ),
    ).toBe('ERR_SPEC_MILESTONE_PROJECT_MISMATCH')
  })

  it('同 project → 通过，返回 milestone 行（可挂链）', () => {
    expect(assertMilestoneLinkable(stubQuery(), 'demo', MILESTONE.id)).toEqual(
      MILESTONE,
    )
  })
})

// ── 废弃自动摘链（INV-8 / INV-9）────────────────────────────────────────────
// transitionByKey 事务内第三写：挂链 spec 废弃 → milestone_id 同事务置空；
// 未挂链废弃与恢复边零额外写。「零额外写」按写动作计数断言，不靠行值推断。

const T0 = '2026-12-09T00:00:00.000Z'
const CWD = 'Z:\\project\\demo'
const PROJECT_KEY = deriveDirName(CWD)

/**
 * 废弃前置态直种配方（test-strategy §2.6 同源）：v3 迁移（CHECK 扩 discarded）落地前，
 * 库级 CHECK 拒收 discarded 值——测试进程内临时放行 CHECK 让服务全路径走通；
 * 摘链写与台账 append 均在服务事务内执行，放行只影响最终 UPDATE 值域。
 */
function discardViaService(
  h: ReturnType<typeof discardHarness>,
  slug: string,
): SpecRow {
  h.domain.db.exec('PRAGMA ignore_check_constraints = ON')
  try {
    return h.service.transitionSpec({
      cwd: CWD,
      slug,
      to: 'discarded',
      note: '不再推进',
      actor: 'ui',
    })
  } finally {
    h.domain.db.exec('PRAGMA ignore_check_constraints = OFF')
  }
}

function discardHarness() {
  const domain: SpecDomainDb = openSpecDb('.', { file: ':memory:' })
  // 挂链写探针：updateFields 收到 milestoneId 字段（含 null 置空）即计数。
  let milestoneFieldWrites = 0
  const origUpdateFields = domain.repos.specs.updateFields.bind(
    domain.repos.specs,
  )
  domain.repos.specs.updateFields = (id, patch, updatedAt) => {
    if (patch.milestoneId !== undefined) milestoneFieldWrites++
    return origUpdateFields(id, patch, updatedAt)
  }
  const service: ForgeSpecsService = createForgeSpecsService({
    db: domain.db,
    repos: domain.repos,
    writeSpecDoc: () => {},
  })
  const acs: AcEntry[] = []
  domain.repos.roadmaps.insertRoadmap({
    id: 'rm-1',
    projectKey: PROJECT_KEY,
    slug: 'demo-roadmap',
    title: '路线图',
    brief: null,
    acJson: acs,
    roadmapStatus: 'in_progress' as ObjectiveStatus,
    createdAt: T0,
    updatedAt: T0,
  })
  domain.repos.milestones.insertMilestone({
    id: 'ms-1',
    roadmapId: 'rm-1',
    title: '里程碑一',
    brief: null,
    acJson: acs,
    milestoneStatus: 'pending' as ObjectiveStatus,
    createdAt: T0,
    updatedAt: T0,
  })
  const seed = (slug: string, milestoneId?: string): SpecRow =>
    service.createSpec({
      cwd: CWD,
      slug,
      title: '演示规格',
      goals: [{ title: '目标一', acs: ['判据 A'] }],
      docRelPath: `.forge/specs/${slug}/spec.md`,
      ...(milestoneId !== undefined ? { milestoneId } : {}),
    })
  return {
    domain,
    service,
    seed,
    milestoneFieldWrites: () => milestoneFieldWrites,
  }
}

describe('废弃自动摘链（INV-8 / INV-9）', () => {
  it('挂链 spec 废弃：同事务内置空 milestone_id，恰好一次挂链写，台账单行', () => {
    const h = discardHarness()
    try {
      h.seed('linked-spec', 'ms-1')
      expect(
        h.service.getSpec({ cwd: CWD, slug: 'linked-spec' })!.spec.milestoneId,
      ).toBe('ms-1')
      const row = discardViaService(h, 'linked-spec')
      expect(row.specStatus).toBe('discarded')
      expect(row.milestoneId).toBeNull()
      expect(h.milestoneFieldWrites()).toBe(1)
      expect(
        h.service.getSpec({ cwd: CWD, slug: 'linked-spec' })!.transitions,
      ).toHaveLength(1)
    } finally {
      h.domain.db.close()
    }
  })

  it('未挂链 spec 废弃：零挂链写', () => {
    const h = discardHarness()
    try {
      h.seed('free-spec')
      const row = discardViaService(h, 'free-spec')
      expect(row.specStatus).toBe('discarded')
      expect(row.milestoneId).toBeNull()
      expect(h.milestoneFieldWrites()).toBe(0)
    } finally {
      h.domain.db.close()
    }
  })

  it('废弃摘链后恢复到 draft：不挂回（milestone_id 保持 NULL，恢复边零额外写）', () => {
    const h = discardHarness()
    try {
      h.seed('linked-spec', 'ms-1')
      discardViaService(h, 'linked-spec')
      const restored = h.service.transitionSpec({
        cwd: CWD,
        slug: 'linked-spec',
        to: 'draft',
        note: '重新推进',
        actor: 'ui',
      })
      expect(restored.specStatus).toBe('draft')
      expect(restored.milestoneId).toBeNull()
      expect(h.milestoneFieldWrites()).toBe(1) // 仅废弃边那一写，恢复边零额外写
    } finally {
      h.domain.db.close()
    }
  })
})
