// spec-repo.list 集合查询单测（spec-list-query 集合过滤）——:memory: 真库：
// 多状态 IN 命中 / 单元素 / 空集合与未传同义（不过滤）；listSpecs 服务层集合透传。
import { describe, expect, it } from 'vitest'
import { openSpecDb, type SpecDomainDb } from '../../host/db/connection.js'
import {
  createForgeSpecsService,
  type ForgeSpecsService,
} from '../../host/domain/specs/service.js'
import type { SpecStatus } from '../../host/db/row-types.js'

const CWD = 'Z:\\project\\demo'

function repoHarness() {
  const domain: SpecDomainDb = openSpecDb('.', { file: ':memory:' })
  return domain
}

const BASE = '2026-01-01T00:00:00.000Z'

function specRow(
  domain: SpecDomainDb,
  overrides: Partial<{
    id: string
    slug: string
    specStatus: SpecStatus
    createdAt: string
  }> = {},
) {
  domain.repos.specs.insert({
    id: overrides.id ?? 'sp-1',
    slug: overrides.slug ?? 'spec-a',
    title: '演示',
    specStatus: overrides.specStatus ?? 'draft',
    tiers: [],
    projectKey: 'p',
    createdAt: overrides.createdAt ?? BASE,
    updatedAt: BASE,
  })
}

describe('spec-repo.list 集合查询', () => {
  it('多状态 IN 命中：返回集合内全部状态且排序保持 created_at 序', () => {
    const d = repoHarness()
    try {
      specRow(d, { id: 'sp-1', slug: 'a', specStatus: 'draft' })
      specRow(d, {
        id: 'sp-2',
        slug: 'b',
        specStatus: 'approved',
        createdAt: '2026-01-02',
      })
      specRow(d, {
        id: 'sp-3',
        slug: 'c',
        specStatus: 'completed',
        createdAt: '2026-01-03',
      })
      specRow(d, { id: 'sp-4', slug: 'd', specStatus: 'in_progress' })
      const rows = d.repos.specs.list('p', ['approved', 'completed'])
      expect(rows.map((r) => r.slug)).toEqual(['b', 'c'])
      expect(rows.map((r) => r.specStatus)).toEqual(['approved', 'completed'])
    } finally {
      d.db.close()
    }
  })

  it('单元素集合等价旧单值过滤', () => {
    const d = repoHarness()
    try {
      specRow(d, { id: 'sp-1', slug: 'a', specStatus: 'draft' })
      specRow(d, { id: 'sp-2', slug: 'b', specStatus: 'approved' })
      expect(d.repos.specs.list('p', ['draft']).map((r) => r.slug)).toEqual([
        'a',
      ])
    } finally {
      d.db.close()
    }
  })

  it('空集合与未传同义：不过滤全量出', () => {
    const d = repoHarness()
    try {
      specRow(d, { id: 'sp-1', slug: 'a', specStatus: 'draft' })
      specRow(d, { id: 'sp-2', slug: 'b', specStatus: 'completed' })
      const all = d.repos.specs.list('p').map((r) => r.slug)
      expect(d.repos.specs.list('p', []).map((r) => r.slug)).toEqual(all)
      expect(all).toEqual(['a', 'b'])
    } finally {
      d.db.close()
    }
  })

  it('project_key 隔离不因集合过滤失效', () => {
    const d = repoHarness()
    try {
      specRow(d, { id: 'sp-1', slug: 'a', specStatus: 'draft' })
      specRow(d, {
        id: 'sp-9',
        slug: 'other',
        specStatus: 'draft',
        createdAt: '2025-01-01',
      })
      d.db
        .prepare(`UPDATE spec_specs SET project_key = 'q' WHERE id = 'sp-9'`)
        .run()
      expect(d.repos.specs.list('q', ['draft']).map((r) => r.slug)).toEqual([
        'other',
      ])
      expect(d.repos.specs.list('p', ['draft']).map((r) => r.slug)).toEqual([
        'a',
      ])
    } finally {
      d.db.close()
    }
  })
})

describe('spec-repo.getById 只读按 id 取行（plugin-interaction-contract M1——流转发射包装取写前现值）', () => {
  it('命中出全行映射；id 缺席 = undefined；现值随写更新', () => {
    const d = repoHarness()
    try {
      specRow(d, { id: 'sp-1', slug: 'a', specStatus: 'approved' })
      const before = d.repos.specs.getById('sp-1')
      expect(before).toMatchObject({
        id: 'sp-1',
        slug: 'a',
        specStatus: 'approved',
        projectKey: 'p',
      })
      expect(d.repos.specs.getById('nope')).toBeUndefined()
      d.repos.specs.updateStatus('sp-1', 'in_progress', BASE)
      expect(d.repos.specs.getById('sp-1')!.specStatus).toBe('in_progress')
    } finally {
      d.db.close()
    }
  })
})

describe('listSpecs 集合入参透传', () => {
  it('服务层集合入参 → repo IN 过滤（含未传全量）', () => {
    const domain = repoHarness()
    const service: ForgeSpecsService = createForgeSpecsService({
      db: domain.db,
      repos: domain.repos,
      writeSpecDoc: () => {},
    })
    try {
      service.createSpec({
        cwd: CWD,
        slug: 'spec-a',
        title: 'A',
        goals: [{ title: 'g', acs: ['ac'] }],
        docRelPath: '.forge/specs/spec-a/spec.md',
      })
      service.transitionSpec({
        cwd: CWD,
        slug: 'spec-a',
        to: 'awaiting_approval',
        actor: 'ui',
      })
      const bySet = service.listSpecs({
        cwd: CWD,
        statusFilter: ['awaiting_approval'],
      })
      expect(bySet.map((s) => s.slug)).toEqual(['spec-a'])
      expect(bySet[0]!.specStatus).toBe('awaiting_approval')
      const byEmpty = service.listSpecs({ cwd: CWD, statusFilter: [] })
      const byNone = service.listSpecs({ cwd: CWD })
      expect(byEmpty.map((s) => s.slug)).toEqual(byNone.map((s) => s.slug))
      expect(service.listSpecs({ cwd: CWD, statusFilter: ['draft'] })).toEqual(
        [],
      )
    } finally {
      domain.db.close()
    }
  })
})
