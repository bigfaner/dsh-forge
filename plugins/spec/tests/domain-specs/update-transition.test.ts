// updateSpec 守卫族 + transitionSpec 状态机域逻辑单测（plugin-spec 1.3）——
// 必含 Goal 守卫 / 完成态冻结 / 边表逐格（含 completed 不可 reverse）/ 驳回与退回留痕 /
// completed human-only / 台账 append-only / 两写原子性（非法流转零变化）。
import { describe, expect, it } from 'vitest'
import { deriveDirName } from '@dsh-forge/lib-path'
import { openSpecDb, type SpecDomainDb } from '../../host/db/connection.js'
import {
  createForgeSpecsService,
  type ForgeSpecsService,
} from '../../host/domain/specs/service.js'
import {
  assertSpecWritable,
  SPEC_FROZEN_STATUSES,
} from '../../host/domain/specs/guards.js'
import { isSpecError } from '../../host/domain/specs/errors.js'
import { SPEC_STATUSES } from '../../host/db/row-types.js'
import type { SpecRow, SpecStatus } from '../../host/db/row-types.js'

const CWD = 'Z:\\project\\demo'

function harness() {
  const domain: SpecDomainDb = openSpecDb('.', { file: ':memory:' })
  const service: ForgeSpecsService = createForgeSpecsService({
    db: domain.db,
    repos: domain.repos,
    writeSpecDoc: () => {},
  })
  const seed = () =>
    service.createSpec({
      cwd: CWD,
      slug: 'demo-spec',
      title: '演示规格',
      goals: [{ title: '目标一', acs: ['判据 A'] }],
      docRelPath: '.forge/specs/demo-spec/spec.md',
    })
  return { domain, service, seed }
}

function codeOf(fn: () => unknown): string {
  try {
    fn()
  } catch (e) {
    return (e as { code?: string }).code ?? `unexpected:${String(e)}`
  }
  throw new Error('expected SpecError')
}

const transitionsOf = (domain: SpecDomainDb) =>
  (
    domain.db
      .prepare(
        `SELECT from_status, to_status, note, actor FROM spec_transitions ORDER BY created_at`,
      )
      .all() as Array<{
      from_status: string
      to_status: string
      note: string | null
      actor: string
    }>
  ).map((r) => ({
    from: r.from_status,
    to: r.to_status,
    note: r.note,
    actor: r.actor,
  }))

describe('updateSpec 字段改写', () => {
  it('title/tiers 改写 + updated_at 刷新；查询面回读一致（旧值 api 写侧归一为 internal-api）', () => {
    const h = harness()
    try {
      h.seed()
      const row = h.service.updateSpec({
        cwd: CWD,
        slug: 'demo-spec',
        title: '新标题',
        tiers: ['api'],
      })
      expect(row.title).toBe('新标题')
      expect(row.tiers).toEqual(['internal-api'])
      expect(row.updatedAt >= row.createdAt).toBe(true)
    } finally {
      h.domain.db.close()
    }
  })

  it('tiers 越界 → ERR_SPEC_TIERS_INVALID 且现值零变化', () => {
    const h = harness()
    try {
      h.seed()
      expect(
        codeOf(() =>
          h.service.updateSpec({
            cwd: CWD,
            slug: 'demo-spec',
            tiers: ['no-such-tier'],
          }),
        ),
      ).toBe('ERR_SPEC_TIERS_INVALID')
      const row = h.service.getSpec({ cwd: CWD, slug: 'demo-spec' })!
      expect(row.spec.tiers).toEqual([])
    } finally {
      h.domain.db.close()
    }
  })

  it('读取回换算：库内存量旧值 api/pure-logic → 读面出 internal-api/function（spec 库不迁移）', () => {
    const h = harness()
    try {
      h.seed()
      h.domain.db
        .prepare(
          `UPDATE spec_specs SET tiers_json = '["api","pure-logic","api"]' WHERE slug = 'demo-spec'`,
        )
        .run()
      const detail = h.service.getSpec({ cwd: CWD, slug: 'demo-spec' })!
      expect(detail.spec.tiers).toEqual(['internal-api', 'function'])
      expect(h.service.listSpecs({ cwd: CWD }).map((s) => s.tiers)).toEqual([
        ['internal-api', 'function'],
      ])
      // 库内原样保留（不迁移落库）
      expect(
        (
          h.domain.db
            .prepare(
              `SELECT tiers_json FROM spec_specs WHERE slug = 'demo-spec'`,
            )
            .get() as { tiers_json: string }
        ).tiers_json,
      ).toBe('["api","pure-logic","api"]')
    } finally {
      h.domain.db.close()
    }
  })

  it('只改标题不传 tiers：旧值不被写回也不触发词表校验（库内 tiers_json 原样）', () => {
    const h = harness()
    try {
      h.seed()
      h.domain.db
        .prepare(
          `UPDATE spec_specs SET tiers_json = '["api"]' WHERE slug = 'demo-spec'`,
        )
        .run()
      const row = h.service.updateSpec({
        cwd: CWD,
        slug: 'demo-spec',
        title: '只改标题',
      })
      expect(row.title).toBe('只改标题')
      // 读侧换算呈现，库内旧值不被写回
      expect(row.tiers).toEqual(['internal-api'])
      expect(
        (
          h.domain.db
            .prepare(
              `SELECT tiers_json FROM spec_specs WHERE slug = 'demo-spec'`,
            )
            .get() as { tiers_json: string }
        ).tiers_json,
      ).toBe('["api"]')
    } finally {
      h.domain.db.close()
    }
  })

  it('docRelPath 改写：登记行更新、跨 spec 撞路径拒写（ERR_SPEC_DUPLICATE_DOC_PATH）', () => {
    const h = harness()
    try {
      h.seed()
      h.service.createSpec({
        cwd: CWD,
        slug: 'other-spec',
        title: '二',
        goals: [{ title: 'g', acs: ['c'] }],
        docRelPath: '.forge/specs/other-spec/spec.md',
      })
      const row = h.service.updateSpec({
        cwd: CWD,
        slug: 'demo-spec',
        docRelPath: '.forge/specs/moved.md',
      })
      expect(row.slug).toBe('demo-spec')
      expect(
        (
          h.domain.db
            .prepare(`SELECT rel_path FROM spec_docs WHERE spec_id = ?`)
            .get(row.id) as { rel_path: string }
        ).rel_path,
      ).toBe('.forge/specs/moved.md')
      expect(
        codeOf(() =>
          h.service.updateSpec({
            cwd: CWD,
            slug: 'demo-spec',
            docRelPath: '.forge/specs/other-spec/spec.md',
          }),
        ),
      ).toBe('ERR_SPEC_DUPLICATE_DOC_PATH')
    } finally {
      h.domain.db.close()
    }
  })

  it('spec 不存在 → ERR_SPEC_NOT_FOUND', () => {
    const h = harness()
    try {
      expect(
        codeOf(() =>
          h.service.updateSpec({ cwd: CWD, slug: 'ghost', title: 'x' }),
        ),
      ).toBe('ERR_SPEC_NOT_FOUND')
    } finally {
      h.domain.db.close()
    }
  })
})

// ── updateSpec 改挂链（plugin-spec-roadmaps 1.13，code-design §2 扩展挂点：同一守卫单源）──

describe('updateSpec 改挂链', () => {
  function seedMilestone(
    h: ReturnType<typeof harness>,
    roadmapKey: string,
    roadmapId: string,
    milestoneId: string,
  ) {
    h.domain.repos.roadmaps.insertRoadmap({
      id: roadmapId,
      projectKey: roadmapKey,
      slug: `${roadmapId}-slug`,
      title: '路线图',
      brief: null,
      acJson: [],
      roadmapStatus: 'in_progress',
      createdAt: '2026-11-18T00:00:00.000Z',
      updatedAt: '2026-11-18T00:00:00.000Z',
    })
    h.domain.repos.milestones.insertMilestone({
      id: milestoneId,
      roadmapId,
      title: '里程碑',
      brief: null,
      acJson: [],
      milestoneStatus: 'in_progress',
      createdAt: '2026-11-18T00:00:00.000Z',
      updatedAt: '2026-11-18T00:00:00.000Z',
    })
  }
  const KEY = deriveDirName(CWD)

  it('改挂链成功：milestone_id 改写 + 回读一致', () => {
    const h = harness()
    try {
      const spec = h.seed()
      seedMilestone(h, KEY, 'rm-1', 'ms-1')
      const row = h.service.updateSpec({
        cwd: CWD,
        slug: 'demo-spec',
        milestoneId: 'ms-1',
      })
      expect(row.milestoneId).toBe('ms-1')
      expect(h.domain.repos.specs.findMilestoneId(spec.id)).toBe('ms-1')
    } finally {
      h.domain.db.close()
    }
  })

  it('改挂链 milestoneId 缺席 → ERR_SPEC_MILESTONE_UNKNOWN', () => {
    const h = harness()
    try {
      h.seed()
      expect(
        codeOf(() =>
          h.service.updateSpec({
            cwd: CWD,
            slug: 'demo-spec',
            milestoneId: 'ms-nope',
          }),
        ),
      ).toBe('ERR_SPEC_MILESTONE_UNKNOWN')
    } finally {
      h.domain.db.close()
    }
  })

  it('改挂链跨 project → ERR_SPEC_MILESTONE_PROJECT_MISMATCH', () => {
    const h = harness()
    try {
      h.seed()
      seedMilestone(h, 'other', 'rm-2', 'ms-2')
      expect(
        codeOf(() =>
          h.service.updateSpec({
            cwd: CWD,
            slug: 'demo-spec',
            milestoneId: 'ms-2',
          }),
        ),
      ).toBe('ERR_SPEC_MILESTONE_PROJECT_MISMATCH')
    } finally {
      h.domain.db.close()
    }
  })

  it('milestoneId 传 null → 摘链（milestone_id 落 NULL），零守卫拒收', () => {
    const h = harness()
    try {
      const spec = h.seed()
      seedMilestone(h, KEY, 'rm-1', 'ms-1')
      h.service.updateSpec({ cwd: CWD, slug: 'demo-spec', milestoneId: 'ms-1' })
      const row = h.service.updateSpec({
        cwd: CWD,
        slug: 'demo-spec',
        milestoneId: null,
      })
      expect(row.milestoneId ?? null).toBeNull()
      expect(h.domain.repos.specs.findMilestoneId(spec.id)).toBeNull()
    } finally {
      h.domain.db.close()
    }
  })
})

describe('必含 Goal 守卫（replaceGoals）', () => {
  it('Goal/AC 全集批量增改：删插同事务、sort_key 重赋', () => {
    const h = harness()
    try {
      h.seed()
      const row = h.service.replaceGoals({
        cwd: CWD,
        slug: 'demo-spec',
        goals: [
          { title: '新目标一', acs: ['新判据 1'] },
          { title: '新目标二', brief: 'b', acs: ['新判据 2', '新判据 3'] },
        ],
      })
      const detail = h.service.getSpec({ cwd: CWD, slug: 'demo-spec' })!
      expect(detail.goals.map((g) => g.goal.title)).toEqual([
        '新目标一',
        '新目标二',
      ])
      expect(detail.goals[0]!.goal.sortKey).toBe(1)
      expect(detail.goals[1]!.acs.map((a) => a.criterion)).toEqual([
        '新判据 2',
        '新判据 3',
      ])
      expect(row.specStatus).toBe('draft')
    } finally {
      h.domain.db.close()
    }
  })

  it('Goal 删至零行拒写（ERR_SPEC_GOALS_EMPTY）且现值零变化', () => {
    const h = harness()
    try {
      h.seed()
      const before = h.service.getSpec({ cwd: CWD, slug: 'demo-spec' })!
      expect(
        codeOf(() =>
          h.service.replaceGoals({ cwd: CWD, slug: 'demo-spec', goals: [] }),
        ),
      ).toBe('ERR_SPEC_GOALS_EMPTY')
      const after = h.service.getSpec({ cwd: CWD, slug: 'demo-spec' })!
      expect(after.goals).toEqual(before.goals)
    } finally {
      h.domain.db.close()
    }
  })
})

describe('完成态边界（裁定：不可 reverse / 冻结快照 / 投影不受影响）', () => {
  function seedCompleted(h: { service: ForgeSpecsService }): void {
    h.seed()
    h.service.transitionSpec({
      cwd: CWD,
      slug: 'demo-spec',
      to: 'awaiting_approval',
      actor: 'plugin-tool',
    })
    h.service.transitionSpec({
      cwd: CWD,
      slug: 'demo-spec',
      to: 'approved',
      actor: 'ui',
    })
    h.service.transitionSpec({
      cwd: CWD,
      slug: 'demo-spec',
      to: 'in_progress',
      actor: 'ui',
    })
    h.service.transitionSpec({
      cwd: CWD,
      slug: 'demo-spec',
      to: 'awaiting_acceptance',
      actor: 'ui',
    })
    h.service.transitionSpec({
      cwd: CWD,
      slug: 'demo-spec',
      to: 'completed',
      actor: 'ui',
    })
  }

  it('completed 后 updateSpec / replaceGoals 全写面拒（ERR_SPEC_ARCHIVED_FROZEN）', () => {
    const h = harness()
    try {
      seedCompleted(h)
      expect(
        codeOf(() =>
          h.service.updateSpec({ cwd: CWD, slug: 'demo-spec', title: '改' }),
        ),
      ).toBe('ERR_SPEC_ARCHIVED_FROZEN')
      expect(
        codeOf(() =>
          h.service.replaceGoals({
            cwd: CWD,
            slug: 'demo-spec',
            goals: [{ title: 'g', acs: ['c'] }],
          }),
        ),
      ).toBe('ERR_SPEC_ARCHIVED_FROZEN')
    } finally {
      h.domain.db.close()
    }
  })

  it('completed 不可 reverse：任何出边非法（含 →draft / →awaiting_approval / →in_progress）', () => {
    const h = harness()
    try {
      seedCompleted(h)
      for (const to of ['draft', 'awaiting_approval', 'in_progress'] as const) {
        expect(
          codeOf(() =>
            h.service.transitionSpec({
              cwd: CWD,
              slug: 'demo-spec',
              to,
              actor: 'ui',
            }),
          ),
        ).toBe('ERR_SPEC_ILLEGAL_TRANSITION')
      }
      expect(
        (
          h.domain.db
            .prepare(
              `SELECT spec_status FROM spec_specs WHERE slug = 'demo-spec'`,
            )
            .get() as { spec_status: string }
        ).spec_status,
      ).toBe('completed')
    } finally {
      h.domain.db.close()
    }
  })

  it('完成态查询/投影读面不受影响（getSpec / listSpecs 照常）', () => {
    const h = harness()
    try {
      seedCompleted(h)
      const detail = h.service.getSpec({ cwd: CWD, slug: 'demo-spec' })!
      expect(detail.spec.specStatus).toBe('completed')
      expect(detail.goals).toHaveLength(1)
      expect(
        h.service
          .listSpecs({ cwd: CWD, statusFilter: ['completed'] })
          .map((s) => s.slug),
      ).toEqual(['demo-spec'])
    } finally {
      h.domain.db.close()
    }
  })
})

// ── discarded 冻结（spec-discard-and-delete §3.1：冻结集合 {completed, discarded}，错误码沿用）──
// 服务级 discarded 全链用例须待 v3 迁移（任务 5）落库放行 discarded 写入后补——
// 当前 DDL CHECK 拒收 discarded 行，先以守卫纯函数单测覆盖判定面。

describe('assertSpecWritable 冻结守卫', () => {
  function rowOf(status: SpecStatus): SpecRow {
    return {
      id: 'sp-1',
      projectKey: 'p',
      slug: 'demo-spec',
      title: '演示规格',
      specStatus: status,
      tiers: [],
      milestoneId: null,
      createdAt: '2026-12-09T00:00:00.000Z',
      updatedAt: '2026-12-09T00:00:00.000Z',
    }
  }

  it('冻结二元组（completed / discarded）拒写，data 携带 status', () => {
    for (const status of ['completed', 'discarded'] as const) {
      try {
        assertSpecWritable(rowOf(status))
        expect.unreachable(`${status} 应被拒`)
      } catch (e) {
        expect(isSpecError(e)).toBe(true)
        expect(e.code).toBe('ERR_SPEC_ARCHIVED_FROZEN')
        expect(e.data).toMatchObject({ slug: 'demo-spec', status })
      }
    }
  })

  it('非冻结态（draft 等）零拒收', () => {
    for (const status of SPEC_STATUSES) {
      if ((SPEC_FROZEN_STATUSES as readonly string[]).includes(status)) continue
      expect(() => assertSpecWritable(rowOf(status))).not.toThrow()
    }
  })
})

describe('transitionSpec 状态机边表', () => {
  it('合法单向链逐格：draft→awaiting_approval→approved→in_progress→awaiting_acceptance→completed + 台账逐行 append', () => {
    const h = harness()
    try {
      h.seed()
      const s1 = h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'awaiting_approval',
        actor: 'plugin-tool',
      })
      expect(s1.specStatus).toBe('awaiting_approval')
      const s2 = h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'approved',
        actor: 'ui',
      })
      expect(s2.specStatus).toBe('approved')
      const s3 = h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'in_progress',
        actor: 'ui',
      })
      expect(s3.specStatus).toBe('in_progress')
      const s4 = h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'awaiting_acceptance',
        actor: 'ui',
      })
      expect(s4.specStatus).toBe('awaiting_acceptance')
      const s5 = h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'completed',
        actor: 'ui',
      })
      expect(s5.specStatus).toBe('completed')
      expect(transitionsOf(h.domain)).toEqual([
        {
          from: 'draft',
          to: 'awaiting_approval',
          note: null,
          actor: 'plugin-tool',
        },
        { from: 'awaiting_approval', to: 'approved', note: null, actor: 'ui' },
        { from: 'approved', to: 'in_progress', note: null, actor: 'ui' },
        {
          from: 'in_progress',
          to: 'awaiting_acceptance',
          note: null,
          actor: 'ui',
        },
        {
          from: 'awaiting_acceptance',
          to: 'completed',
          note: null,
          actor: 'ui',
        },
      ])
    } finally {
      h.domain.db.close()
    }
  })

  it('驳回支 awaiting_approval→draft：note 必填（ERR_SPEC_REJECT_NOTE_REQUIRED）+ 理由留痕', () => {
    const h = harness()
    try {
      h.seed()
      h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'awaiting_approval',
        actor: 'plugin-tool',
      })
      expect(
        codeOf(() =>
          h.service.transitionSpec({
            cwd: CWD,
            slug: 'demo-spec',
            to: 'draft',
            actor: 'ui',
          }),
        ),
      ).toBe('ERR_SPEC_REJECT_NOTE_REQUIRED')
      h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'draft',
        note: '判据不完整',
        actor: 'plugin-tool',
      })
      expect(transitionsOf(h.domain).at(-1)).toEqual({
        from: 'awaiting_approval',
        to: 'draft',
        note: '判据不完整',
        actor: 'plugin-tool',
      })
    } finally {
      h.domain.db.close()
    }
  })

  describe('废弃/恢复理由门（discarded 边 note 必填——transitionByKey noteRequired 单点）', () => {
    /** 逐未完成态把 demo-spec 沿合法链推进到该态（draft 无步） */
    function driveTo(
      service: ForgeSpecsService,
      to: Exclude<SpecStatus, 'completed' | 'discarded' | 'draft'>,
    ) {
      const chain: Array<{
        to: SpecStatus
        note?: string
        actor: 'plugin-tool' | 'ui'
      }> = [
        { to: 'awaiting_approval', actor: 'plugin-tool' },
        { to: 'approved', actor: 'ui' },
        { to: 'in_progress', actor: 'ui' },
        { to: 'awaiting_acceptance', actor: 'ui' },
      ]
      for (const step of chain) {
        service.transitionSpec({ cwd: CWD, slug: 'demo-spec', ...step })
        if (step.to === to) break
      }
    }

    const statusOf = (h: ReturnType<typeof harness>) =>
      h.service.getSpec({ cwd: CWD, slug: 'demo-spec' })!.spec.specStatus

    /**
     * 种废弃前置态：v3 迁移（CHECK 扩 discarded）落地前，库级 CHECK 尚拒 discarded 值——
     * 测试进程内临时放行 CHECK 直种前置态（test-strategy §2.6 SQL 直种配方同源），
     * 服务面守卫路径不受影响（守卫在落库前判定）。
     */
    function seedDiscarded(h: ReturnType<typeof harness>) {
      h.seed()
      const specId = h.service.getSpec({ cwd: CWD, slug: 'demo-spec' })!.spec.id
      h.domain.db.exec('PRAGMA ignore_check_constraints = ON')
      h.domain.repos.specs.updateStatus(specId, 'discarded', '')
      h.domain.db.exec('PRAGMA ignore_check_constraints = OFF')
    }

    it('五条入边（各未完成态 → discarded）缺理由拒写且零半态', () => {
      for (const from of [
        'draft',
        'awaiting_approval',
        'approved',
        'in_progress',
        'awaiting_acceptance',
      ] as const) {
        const h = harness()
        try {
          h.seed()
          if (from !== 'draft') driveTo(h.service, from)
          const ledgerBefore = transitionsOf(h.domain)
          expect(
            codeOf(() =>
              h.service.transitionSpec({
                cwd: CWD,
                slug: 'demo-spec',
                to: 'discarded',
                actor: 'ui',
              }),
            ),
          ).toBe('ERR_SPEC_REJECT_NOTE_REQUIRED')
          // 零半态：spec 现值不变、台账零新增
          expect(statusOf(h)).toBe(from)
          expect(transitionsOf(h.domain)).toEqual(ledgerBefore)
        } finally {
          h.domain.db.close()
        }
      }
    })

    /**
     * 成功废弃：v3 迁移（CHECK 扩 discarded）落地前，UPDATE 落库会被 CHECK 拒收——
     * 测试进程内临时放行 CHECK 让服务全路径走通（test-strategy §2.6 SQL 直种配方同源；
     * 守卫与台账写入均在服务路径内判定，放行只影响最终 UPDATE 值域）。
     */
    function discardViaService(
      h: ReturnType<typeof harness>,
      slug: string,
      note: string,
    ): void {
      h.domain.db.exec('PRAGMA ignore_check_constraints = ON')
      try {
        h.service.transitionSpec({
          cwd: CWD,
          slug,
          to: 'discarded',
          note,
          actor: 'ui',
        })
      } finally {
        h.domain.db.exec('PRAGMA ignore_check_constraints = OFF')
      }
    }

    it('五条入边成功废弃：台账逐行 from/to/note/actor 留痕', () => {
      for (const from of [
        'draft',
        'awaiting_approval',
        'approved',
        'in_progress',
        'awaiting_acceptance',
      ] as const) {
        const h = harness()
        try {
          h.seed()
          if (from !== 'draft') driveTo(h.service, from)
          discardViaService(h, 'demo-spec', `废弃自 ${from}`)
          expect(statusOf(h)).toBe('discarded')
          expect(transitionsOf(h.domain).at(-1)).toEqual({
            from,
            to: 'discarded',
            note: `废弃自 ${from}`,
            actor: 'ui',
          })
        } finally {
          h.domain.db.close()
        }
      }
    })

    it('discarded → draft 缺理由拒写且零半态，附理由后恢复放行', () => {
      const h = harness()
      try {
        seedDiscarded(h)
        expect(
          codeOf(() =>
            h.service.transitionSpec({
              cwd: CWD,
              slug: 'demo-spec',
              to: 'draft',
              actor: 'ui',
            }),
          ),
        ).toBe('ERR_SPEC_REJECT_NOTE_REQUIRED')
        // 零半态：spec 停在 discarded、台账零新增
        expect(statusOf(h)).toBe('discarded')
        expect(transitionsOf(h.domain)).toEqual([])
        // 附理由 → 恢复放行，理由入台账
        h.service.transitionSpec({
          cwd: CWD,
          slug: 'demo-spec',
          to: 'draft',
          note: '重启推进',
          actor: 'ui',
        })
        expect(statusOf(h)).toBe('draft')
        expect(transitionsOf(h.domain)).toEqual([
          { from: 'discarded', to: 'draft', note: '重启推进', actor: 'ui' },
        ])
      } finally {
        h.domain.db.close()
      }
    })

    it('恢复是纯状态两写：多 Goal 混合状态废弃后恢复，各 Goal（含 AC）与废弃前逐一相等', () => {
      const h = harness()
      try {
        const TS = '2026-12-09T00:00:00.000Z'
        h.service.createSpec({
          cwd: CWD,
          slug: 'multi-goal',
          title: '多目标规格',
          goals: [
            { title: 'g-pending', acs: ['判据一'] },
            { title: 'g-active', acs: ['判据二'] },
            { title: 'g-done', acs: ['判据三'] },
          ],
          docRelPath: '.forge/specs/multi-goal/spec.md',
        })
        const specId = h.service.getSpec({ cwd: CWD, slug: 'multi-goal' })!.spec
          .id
        const goalsBefore = h.domain.repos.specs.listGoalsBySpec(specId)
        expect(goalsBefore.map((g) => g.goalStatus)).toEqual([
          'pending',
          'pending',
          'pending',
        ])
        const active = goalsBefore.find((g) => g.title === 'g-active')!
        const done = goalsBefore.find((g) => g.title === 'g-done')!
        h.domain.repos.specs.updateGoalStatus(active.id, 'in_progress', TS)
        h.domain.repos.specs.updateGoalStatus(done.id, 'completed', TS)
        const acsOf = () =>
          h.domain.repos.specs
            .listGoalsBySpec(specId)
            .flatMap((g) => h.domain.repos.specs.listAcsByGoal(g.id))
        const goalsSnapshot = h.domain.repos.specs
          .listGoalsBySpec(specId)
          .map((g) => [g.id, g.goalStatus] as const)
        const acsSnapshot = acsOf().map((a) => [a.id, a.title] as const)

        // 废弃（in_progress 入边）→ 恢复，两族边全走服务路径
        discardViaService(h, 'multi-goal', '暂缓')
        h.service.transitionSpec({
          cwd: CWD,
          slug: 'multi-goal',
          to: 'draft',
          note: '重新立项',
          actor: 'ui',
        })
        expect(
          h.service.getSpec({ cwd: CWD, slug: 'multi-goal' })!.spec.specStatus,
        ).toBe('draft')
        // Goal 状态逐一与废弃前相等：pending / in_progress / completed 原样保留
        expect(
          h.domain.repos.specs
            .listGoalsBySpec(specId)
            .map((g) => [g.id, g.goalStatus] as const),
        ).toEqual(goalsSnapshot)
        // AC 行零变化
        expect(acsOf().map((a) => [a.id, a.title] as const)).toEqual(
          acsSnapshot,
        )
        // 台账两行：废弃行 + 恢复行，from/to/note/actor 全留痕
        expect(transitionsOf(h.domain)).toEqual([
          { from: 'draft', to: 'discarded', note: '暂缓', actor: 'ui' },
          { from: 'discarded', to: 'draft', note: '重新立项', actor: 'ui' },
        ])
      } finally {
        h.domain.db.close()
      }
    })
  })

  it('退回支 awaiting_acceptance→in_progress：note 必填（ERR_SPEC_REJECT_NOTE_REQUIRED）+ 理由留痕', () => {
    const h = harness()
    try {
      h.seed()
      h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'awaiting_approval',
        actor: 'plugin-tool',
      })
      h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'approved',
        actor: 'ui',
      })
      h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'in_progress',
        actor: 'ui',
      })
      h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'awaiting_acceptance',
        actor: 'ui',
      })
      expect(
        codeOf(() =>
          h.service.transitionSpec({
            cwd: CWD,
            slug: 'demo-spec',
            to: 'in_progress',
            actor: 'ui',
          }),
        ),
      ).toBe('ERR_SPEC_REJECT_NOTE_REQUIRED')
      h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'in_progress',
        note: '验收缺口，退回补齐',
        actor: 'ui',
      })
      expect(transitionsOf(h.domain).at(-1)).toEqual({
        from: 'awaiting_acceptance',
        to: 'in_progress',
        note: '验收缺口，退回补齐',
        actor: 'ui',
      })
    } finally {
      h.domain.db.close()
    }
  })

  it('非法边拒写且零半态：draft→approved 跳级 / draft→completed / approved→draft 逆向 / approved→awaiting_approval 逆向', () => {
    const h = harness()
    try {
      h.seed()
      // 跳级/越支：draft 直达 approved、draft 直达 completed
      for (const to of ['approved', 'completed'] as const) {
        expect(
          codeOf(() =>
            h.service.transitionSpec({
              cwd: CWD,
              slug: 'demo-spec',
              to,
              actor: 'plugin-tool',
            }),
          ),
        ).toBe('ERR_SPEC_ILLEGAL_TRANSITION')
      }
      h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'awaiting_approval',
        actor: 'plugin-tool',
      })
      h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'approved',
        actor: 'ui',
      })
      // 逆向：approved 退 draft / 退 awaiting_approval
      for (const to of ['draft', 'awaiting_approval'] as const) {
        expect(
          codeOf(() =>
            h.service.transitionSpec({
              cwd: CWD,
              slug: 'demo-spec',
              to,
              actor: 'plugin-tool',
            }),
          ),
        ).toBe('ERR_SPEC_ILLEGAL_TRANSITION')
      }
      // 零半态：现值不变 + 台账仅两条合法行
      expect(
        (
          h.domain.db
            .prepare(
              `SELECT spec_status FROM spec_specs WHERE slug = 'demo-spec'`,
            )
            .get() as { spec_status: string }
        ).spec_status,
      ).toBe('approved')
      expect(transitionsOf(h.domain)).toHaveLength(2)
    } finally {
      h.domain.db.close()
    }
  })

  it('completed human-only：非用户动作通道拒写（ERR_SPEC_ACTOR_INVALID）', () => {
    const h = harness()
    try {
      h.seed()
      h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'awaiting_approval',
        actor: 'plugin-tool',
      })
      h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'approved',
        actor: 'ui',
      })
      h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'in_progress',
        actor: 'ui',
      })
      h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'awaiting_acceptance',
        actor: 'ui',
      })
      expect(
        codeOf(() =>
          h.service.transitionSpec({
            cwd: CWD,
            slug: 'demo-spec',
            to: 'completed',
            actor: 'agent' as 'plugin-tool',
          }),
        ),
      ).toBe('ERR_SPEC_ACTOR_INVALID')
      expect(
        (
          h.domain.db
            .prepare(
              `SELECT spec_status FROM spec_specs WHERE slug = 'demo-spec'`,
            )
            .get() as { spec_status: string }
        ).spec_status,
      ).toBe('awaiting_acceptance')
      expect(transitionsOf(h.domain)).toHaveLength(4)
      // 用户动作双通道（对话 tool 径 / UI 径）均可写 completed
      h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'completed',
        actor: 'plugin-tool',
      })
      expect(
        (
          h.domain.db
            .prepare(
              `SELECT spec_status FROM spec_specs WHERE slug = 'demo-spec'`,
            )
            .get() as { spec_status: string }
        ).spec_status,
      ).toBe('completed')
    } finally {
      h.domain.db.close()
    }
  })

  it('台账 UPDATE 被 append-only 触发器 ABORT（服务层零改删路径的库级兜底）', () => {
    const h = harness()
    try {
      h.seed()
      h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'awaiting_approval',
        actor: 'plugin-tool',
      })
      expect(() =>
        h.domain.db.prepare(`UPDATE spec_transitions SET note = 'x'`).run(),
      ).toThrowError(/append-only/)
    } finally {
      h.domain.db.close()
    }
  })
})

// ── 批准边沿链式收口（spec-discard-and-delete §11.A / INV-19、INV-20）──
// Goals 全 completed 的 spec 被批准时，批准事务内机械两跳 approved → in_progress →
// awaiting_acceptance（两次 updateStatus + 两条台账行，与批准两写同事务）——
// 无任务容器没有 loop-started 回调，恢复径的收口只能挂批准边沿。

describe('批准边沿链式收口（Goals 全 completed）', () => {
  /** 种前置态：Goals 全 completed 且 spec 处于 awaiting_approval（恢复径人工链的落点） */
  function seedAllCompletedAtAwaitingApproval(h: ReturnType<typeof harness>) {
    const spec = h.seed()
    const TS = '2026-12-09T00:00:00.000Z'
    for (const g of h.domain.repos.specs.listGoalsBySpec(spec.id)) {
      h.domain.repos.specs.updateGoalStatus(g.id, 'completed', TS)
    }
    h.service.transitionSpec({
      cwd: CWD,
      slug: 'demo-spec',
      to: 'awaiting_approval',
      actor: 'plugin-tool',
    })
  }

  const statusOf = (h: ReturnType<typeof harness>) =>
    h.service.getSpec({ cwd: CWD, slug: 'demo-spec' })!.spec.specStatus

  it('批准即事务内机械链写至 awaiting_acceptance：台账三行（批准 + 两跳），actor 沿用输入', () => {
    const h = harness()
    try {
      seedAllCompletedAtAwaitingApproval(h)
      const row = h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'approved',
        actor: 'ui',
      })
      // 出参 = 事务终态 awaiting_acceptance（非中间态 approved）
      expect(row.specStatus).toBe('awaiting_acceptance')
      expect(statusOf(h)).toBe('awaiting_acceptance')
      // Goals 全 completed 原样保留，零 Goal 写入
      const specId = h.service.getSpec({ cwd: CWD, slug: 'demo-spec' })!.spec.id
      expect(
        h.domain.repos.specs.listGoalsBySpec(specId).map((g) => g.goalStatus),
      ).toEqual(['completed'])
      expect(transitionsOf(h.domain)).toEqual([
        {
          from: 'draft',
          to: 'awaiting_approval',
          note: null,
          actor: 'plugin-tool',
        },
        { from: 'awaiting_approval', to: 'approved', note: null, actor: 'ui' },
        { from: 'approved', to: 'in_progress', note: null, actor: 'ui' },
        {
          from: 'in_progress',
          to: 'awaiting_acceptance',
          note: null,
          actor: 'ui',
        },
      ])
    } finally {
      h.domain.db.close()
    }
  })

  it('链写与批准两写同一事务：第二跳台账写失败 → 整体回滚（状态/台账零半态）', () => {
    const h = harness()
    try {
      seedAllCompletedAtAwaitingApproval(h)
      // 竞窗注入：第二跳（to=in_progress）的台账 append 抛错 → withTransaction 整体回滚，
      // 批准行与两跳行同生共死——四写不同事务即留下批准行/半跳残迹
      const original = h.domain.repos.transitions.appendTransition.bind(
        h.domain.repos.transitions,
      )
      h.domain.repos.transitions.appendTransition = (row) => {
        if (
          row.entityKind === 'spec' &&
          row.toStatus === 'awaiting_acceptance'
        ) {
          throw new Error('injected hop failure')
        }
        original(row)
      }
      expect(
        codeOf(() =>
          h.service.transitionSpec({
            cwd: CWD,
            slug: 'demo-spec',
            to: 'approved',
            actor: 'ui',
          }),
        ),
      ).toMatch(/injected hop failure/)
      // 整体回滚：spec 停在 awaiting_approval，台账仅剩 fixture 的 draft→awaiting_approval
      // 行（批准行与两跳行全部随事务回滚，零半态）
      expect(statusOf(h)).toBe('awaiting_approval')
      expect(transitionsOf(h.domain)).toEqual([
        {
          from: 'draft',
          to: 'awaiting_approval',
          note: null,
          actor: 'plugin-tool',
        },
      ])
    } finally {
      h.domain.db.close()
    }
  })

  it('Goals 未全 completed 批准不链写：停在 approved，台账仅批准一行', () => {
    const h = harness()
    try {
      h.seed() // 唯一 Goal = pending
      h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'awaiting_approval',
        actor: 'plugin-tool',
      })
      const row = h.service.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'approved',
        actor: 'ui',
      })
      expect(row.specStatus).toBe('approved')
      expect(statusOf(h)).toBe('approved')
      expect(transitionsOf(h.domain)).toEqual([
        {
          from: 'draft',
          to: 'awaiting_approval',
          note: null,
          actor: 'plugin-tool',
        },
        { from: 'awaiting_approval', to: 'approved', note: null, actor: 'ui' },
      ])
    } finally {
      h.domain.db.close()
    }
  })
})
