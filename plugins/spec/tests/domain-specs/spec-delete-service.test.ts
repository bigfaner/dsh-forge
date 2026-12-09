// deleteSpecByKey 服务动词测试（spec-discard-and-delete 任务 28/29，架构 §6.1/§6.5/§7）——
// 状态守卫（draft / discarded 放行，其余态 ERR_SPEC_DELETE_NOT_ALLOWED）+ 任务卡守卫
// 三分支 fail-closed（ERR_SPEC_TASK_CARDS_PRESENT，data.reason 区分——接口级替身注入
// taskCardsOf，不在测试进程内组装真实 task-loop）+ 单事务删除（行级级联 docs → acs →
// goals → specs；transitions/reviews 保留）。真库 in-memory。
import { describe, expect, it } from 'vitest'
import { deriveDirName } from '@dsh-forge/lib-path'
import { openSpecDb, type SpecDomainDb } from '../../host/db/connection.js'
import type { DiagEventPayload } from '@dsh-forge/lib-diag'
import {
  createForgeSpecsService,
  type ForgeSpecsService,
  isSpecError,
  SpecError,
} from '../../host/domain/specs/service.js'
import type { ForgeTasksContainerCardsFace } from '../../host/assembly/task-cards-face.js'

const CWD = 'Z:\\project\\demo'
const PROJECT_KEY = deriveDirName(CWD)
const SLUG = 'demo-spec'
const DOC = '.forge/specs/demo-spec/spec.md'

/** 接口级替身：恒回空卡清单的守卫缝（无任务容器放行形态）。 */
function emptyCardsFace(): ForgeTasksContainerCardsFace {
  return { listTasks: () => Promise.resolve([]) }
}

function harness(
  taskCardsOf: () => ForgeTasksContainerCardsFace | undefined = emptyCardsFace,
) {
  const domain: SpecDomainDb = openSpecDb('.', { file: ':memory:' })
  const diagPayloads: Omit<DiagEventPayload, 'process'>[] = []
  const service: ForgeSpecsService = createForgeSpecsService({
    db: domain.db,
    repos: domain.repos,
    writeSpecDoc: () => {},
    taskCardsOf,
    onDiag: (payload) => diagPayloads.push(payload),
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
  return { domain, service, seed, transitionTo, counts, diagPayloads }
}

function countOf(domain: SpecDomainDb, table: string): number {
  return (
    domain.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as {
      n: number
    }
  ).n
}

async function codeOf(fn: () => Promise<unknown>): Promise<{
  code: string
  data: Record<string, unknown>
}> {
  try {
    await fn()
  } catch (e) {
    expect(isSpecError(e)).toBe(true)
    const err = e as SpecError
    return { code: err.code, data: err.data }
  }
  throw new Error('expected SpecError')
}

describe('deleteSpecByKey 开放状态放行', () => {
  it('draft 状态删除成功：返回登记路径，specs/goals/acs/docs 行全删（internal-api）', async () => {
    const h = harness()
    try {
      h.seed()
      expect(h.counts()).toEqual({ specs: 1, goals: 1, acs: 1, docs: 1 })

      const result = await h.service.deleteSpecByKey({
        projectKey: PROJECT_KEY,
        slug: SLUG,
      })

      expect(result.docRelPaths).toEqual([DOC])
      expect(h.counts()).toEqual({ specs: 0, goals: 0, acs: 0, docs: 0 })
    } finally {
      h.domain.db.close()
    }
  })

  it('discarded 状态删除成功（internal-api）', async () => {
    const h = harness()
    try {
      h.seed()
      h.transitionTo('discarded')

      const result = await h.service.deleteSpecByKey({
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
    it(`${status} → ERR_SPEC_DELETE_NOT_ALLOWED，data 携 slug 与 status，零删除`, async () => {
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

        const { code, data } = await codeOf(() =>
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

  it('spec 不存在 → ERR_SPEC_NOT_FOUND', async () => {
    const h = harness()
    try {
      const { code } = await codeOf(() =>
        h.service.deleteSpecByKey({ projectKey: 'p', slug: 'absent' }),
      )
      expect(code).toBe('ERR_SPEC_NOT_FOUND')
    } finally {
      h.domain.db.close()
    }
  })
})

describe('deleteSpecByKey 任务卡守卫三分支 fail-closed（internal-api，架构 §7.3）', () => {
  it('cards-present：容器下存在任务卡（任意状态形态非空即拒）→ ERR_SPEC_TASK_CARDS_PRESENT reason=cards-present，零删除 + warn 诊断', async () => {
    // 卡片形对守卫不透明——非空即拒，不按状态字段区分（跨插件零字段消费）
    const face: ForgeTasksContainerCardsFace = {
      listTasks: () => Promise.resolve([{ id: 't1', status: 'in_progress' }]),
    }
    const h = harness(() => face)
    try {
      h.seed()
      const before = h.counts()

      const { code, data } = await codeOf(() =>
        h.service.deleteSpecByKey({ projectKey: PROJECT_KEY, slug: SLUG }),
      )

      expect(code).toBe('ERR_SPEC_TASK_CARDS_PRESENT')
      expect(data).toEqual({
        slug: SLUG,
        reason: 'cards-present',
        cardCount: 1,
      })
      expect(h.counts()).toEqual(before)
      expect(h.diagPayloads).toHaveLength(1)
      expect(h.diagPayloads[0]).toMatchObject({
        event: 'spec-delete-rejected',
        level: 'warn',
        projectId: PROJECT_KEY,
      })
      expect(h.diagPayloads[0].message).toContain('cards-present')
    } finally {
      h.domain.db.close()
    }
  })

  it('service-absent：守卫缝缺席（task-loop 服务不在场）→ reason=service-absent，零删除', async () => {
    const h = harness(() => undefined)
    try {
      h.seed()
      const before = h.counts()

      const { code, data } = await codeOf(() =>
        h.service.deleteSpecByKey({ projectKey: PROJECT_KEY, slug: SLUG }),
      )

      expect(code).toBe('ERR_SPEC_TASK_CARDS_PRESENT')
      expect(data).toEqual({ slug: SLUG, reason: 'service-absent' })
      expect(h.counts()).toEqual(before)
      expect(h.diagPayloads[0]).toMatchObject({
        event: 'spec-delete-rejected',
        level: 'warn',
      })
    } finally {
      h.domain.db.close()
    }
  })

  it('service-absent（劣形）：face 在场但查询回 undefined → reason=service-absent', async () => {
    // 劣形替身构造：实值 undefined 经合法收窄断言承载（契约面仍声明为卡清单 Promise）
    const malformedResult: readonly unknown[] | undefined = undefined
    const face: ForgeTasksContainerCardsFace = {
      listTasks: () =>
        Promise.resolve(malformedResult) as Promise<readonly unknown[]>,
    }
    const h = harness(() => face)
    try {
      h.seed()

      const { data } = await codeOf(() =>
        h.service.deleteSpecByKey({ projectKey: PROJECT_KEY, slug: SLUG }),
      )

      expect(data).toEqual({ slug: SLUG, reason: 'service-absent' })
    } finally {
      h.domain.db.close()
    }
  })

  it('query-failed：listTasks 抛错 → reason=query-failed，零删除', async () => {
    const face: ForgeTasksContainerCardsFace = {
      listTasks: () => Promise.reject(new Error('task-loop 查询失败')),
    }
    const h = harness(() => face)
    try {
      h.seed()
      const before = h.counts()

      const { code, data } = await codeOf(() =>
        h.service.deleteSpecByKey({ projectKey: PROJECT_KEY, slug: SLUG }),
      )

      expect(code).toBe('ERR_SPEC_TASK_CARDS_PRESENT')
      expect(data).toEqual({ slug: SLUG, reason: 'query-failed' })
      expect(h.counts()).toEqual(before)
      expect(h.diagPayloads[0]).toMatchObject({
        event: 'spec-delete-rejected',
        level: 'warn',
      })
    } finally {
      h.domain.db.close()
    }
  })

  it('空卡清单放行：face 在场且返回 [] → 删除成功（无任务容器正径）', async () => {
    const h = harness()
    try {
      h.seed()

      const result = await h.service.deleteSpecByKey({
        projectKey: PROJECT_KEY,
        slug: SLUG,
      })

      expect(result.docRelPaths).toEqual([DOC])
      expect(h.counts().specs).toBe(0)
      expect(h.diagPayloads).toHaveLength(0)
    } finally {
      h.domain.db.close()
    }
  })

  it('每次拒绝调用期现查：缝由在场变缺席，同一装配两次删除分别按 cards-present / service-absent 拒（AGENTS 1.6 不缓存）', async () => {
    let face: ForgeTasksContainerCardsFace | undefined = {
      listTasks: () => Promise.resolve([{ id: 't1' }]),
    }
    const h = harness(() => face)
    try {
      h.seed()
      const first = await codeOf(() =>
        h.service.deleteSpecByKey({ projectKey: PROJECT_KEY, slug: SLUG }),
      )
      expect(first.data).toEqual({
        slug: SLUG,
        reason: 'cards-present',
        cardCount: 1,
      })
      face = undefined
      const second = await codeOf(() =>
        h.service.deleteSpecByKey({ projectKey: PROJECT_KEY, slug: SLUG }),
      )
      expect(second.data).toEqual({ slug: SLUG, reason: 'service-absent' })
    } finally {
      h.domain.db.close()
    }
  })
})
