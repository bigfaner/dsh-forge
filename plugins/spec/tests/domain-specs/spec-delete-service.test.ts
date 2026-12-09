// deleteSpecByKey 服务动词测试（spec-discard-and-delete 任务 28，架构 §6.1/§6.5）——
// 状态守卫（draft / discarded 放行，其余态 ERR_SPEC_DELETE_NOT_ALLOWED）+ 单事务删除
// （行级级联 docs → acs → goals → specs；transitions/reviews 保留）。真库 in-memory。
import { describe, expect, it } from 'vitest'
import { deriveDirName } from '@dsh-forge/lib-path'
import { openSpecDb, type SpecDomainDb } from '../../host/db/connection.js'
import {
  createForgeSpecsService,
  type ForgeSpecsService,
  isSpecError,
  SpecError,
} from '../../host/domain/specs/service.js'

const CWD = 'Z:\\project\\demo'
const PROJECT_KEY = deriveDirName(CWD)
const SLUG = 'demo-spec'
const DOC = '.forge/specs/demo-spec/spec.md'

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
      slug: SLUG,
      title: '演示规格',
      goals: [{ title: '目标一', acs: ['判据 A'] }],
      docRelPath: DOC,
    })
  const transitionTo = (
    to:
      | 'awaiting_approval'
      | 'approved'
      | 'in_progress'
      | 'awaiting_acceptance'
      | 'discarded',
  ) =>
    service.transitionSpec({
      cwd: CWD,
      slug: SLUG,
      to,
      note: '流转',
      actor: 'ui',
    })
  const counts = () => ({
    specs: countOf(domain, 'spec_specs'),
    goals: countOf(domain, 'spec_goals'),
    acs: countOf(domain, 'spec_acs'),
    docs: countOf(domain, 'spec_docs'),
  })
  return { domain, service, seed, transitionTo, counts }
}

function countOf(domain: SpecDomainDb, table: string): number {
  return (
    domain.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as {
      n: number
    }
  ).n
}

function codeOf(fn: () => unknown): {
  code: string
  data: Record<string, unknown>
} {
  try {
    fn()
  } catch (e) {
    expect(isSpecError(e)).toBe(true)
    const err = e as SpecError
    return { code: err.code, data: err.data }
  }
  throw new Error('expected SpecError')
}

describe('deleteSpecByKey 开放状态放行', () => {
  it('draft 状态删除成功：返回登记路径，specs/goals/acs/docs 行全删（internal-api）', () => {
    const h = harness()
    try {
      h.seed()
      expect(h.counts()).toEqual({ specs: 1, goals: 1, acs: 1, docs: 1 })

      const result = h.service.deleteSpecByKey({
        projectKey: PROJECT_KEY,
        slug: SLUG,
      })

      expect(result.docRelPaths).toEqual([DOC])
      expect(h.counts()).toEqual({ specs: 0, goals: 0, acs: 0, docs: 0 })
    } finally {
      h.domain.db.close()
    }
  })

  it('discarded 状态删除成功（internal-api）', () => {
    const h = harness()
    try {
      h.seed()
      h.transitionTo('discarded')

      const result = h.service.deleteSpecByKey({
        projectKey: PROJECT_KEY,
        slug: SLUG,
      })

      expect(result.docRelPaths).toEqual([DOC])
      expect(h.counts()).toEqual({ specs: 0, goals: 0, acs: 0, docs: 0 })
    } finally {
      h.domain.db.close()
    }
  })
})

describe('deleteSpecByKey 状态守卫拒绝（internal-api）', () => {
  const nonDeletable = [
    'awaiting_approval',
    'approved',
    'in_progress',
    'awaiting_acceptance',
  ] as const

  for (const status of nonDeletable) {
    it(`${status} → ERR_SPEC_DELETE_NOT_ALLOWED，data 携 slug 与 status，零删除`, () => {
      const h = harness()
      try {
        h.seed()
        // 逐态走到目标状态：awaiting_approval 一步；其余沿链推进
        h.transitionTo('awaiting_approval')
        if (status !== 'awaiting_approval') h.transitionTo('approved')
        if (status === 'in_progress' || status === 'awaiting_acceptance')
          h.transitionTo('in_progress')
        if (status === 'awaiting_acceptance')
          h.transitionTo('awaiting_acceptance')
        const before = h.counts()

        const { code, data } = codeOf(() =>
          h.service.deleteSpecByKey({
            projectKey: PROJECT_KEY,
            slug: SLUG,
          }),
        )

        expect(code).toBe('ERR_SPEC_DELETE_NOT_ALLOWED')
        expect(data).toEqual({ slug: SLUG, status })
        expect(h.counts()).toEqual(before)
      } finally {
        h.domain.db.close()
      }
    })
  }

  it('spec 不存在 → ERR_SPEC_NOT_FOUND', () => {
    const h = harness()
    try {
      const { code } = codeOf(() =>
        h.service.deleteSpecByKey({ projectKey: 'p', slug: 'absent' }),
      )
      expect(code).toBe('ERR_SPEC_NOT_FOUND')
    } finally {
      h.domain.db.close()
    }
  })
})
