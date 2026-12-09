// 仓储删除级联集成测试（spec-discard-and-delete 任务 26，架构 §6.2/§6.3）——
// 真库（v3 迁移链）按删除序 docs → acs → goals → specs 断言行级结果：
// specs/goals/acs/docs 行全删，transitions/reviews（append-only 表）行原样保留。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openSpecDb, type SpecDomainDb } from '../../host/db/connection.js'
import type { DocsRepoFace } from '../../host/db/repositories/docs-repo.js'

const homes: string[] = []

afterEach(() => {
  for (const home of homes.splice(0))
    rmSync(home, { recursive: true, force: true })
})

function db(): SpecDomainDb {
  const home = mkdtempSync(join(tmpdir(), 'spec-repo-delete-'))
  homes.push(home)
  return openSpecDb(home)
}

const BASE = '2026-01-01T00:00:00.000Z'

function specRow(id: string, slug: string) {
  return {
    id,
    slug,
    title: '被删 spec',
    specStatus: 'draft' as const,
    tiers: ['internal-api'] as string[],
    projectKey: 'p',
    createdAt: BASE,
    updatedAt: BASE,
  }
}

function goalRow(id: string, specId: string, sortKey: number) {
  return {
    id,
    specId,
    sortKey,
    title: '目标',
    brief: null as string | null,
    createdAt: BASE,
    updatedAt: BASE,
  }
}

function acRow(id: string, goalId: string, sortKey: number) {
  return {
    id,
    goalId,
    sortKey,
    criterion: '判据',
    createdAt: BASE,
    updatedAt: BASE,
  }
}

/** 播种一个带完整子链（2 goals / 2 acs / docs 登记）+ 台账/复核行的 spec 聚合。 */
function seedAggregate(d: SpecDomainDb): { specId: string; relPath: string } {
  const specId = 'sp-del-1'
  d.repos.specs.insert(specRow(specId, 'del-me'))
  d.repos.specs.insertGoal(goalRow('g-1', specId, 1))
  d.repos.specs.insertGoal(goalRow('g-2', specId, 2))
  d.repos.specs.insertAc(acRow('ac-1', 'g-1', 1))
  d.repos.specs.insertAc(acRow('ac-2', 'g-2', 1))
  d.repos.docs.upsert({
    specId,
    relPath: '.forge/specs/del-me/spec.md',
    createdAt: BASE,
    updatedAt: BASE,
  })
  d.repos.transitions.append({
    id: 't-1',
    specId,
    fromStatus: 'draft',
    toStatus: 'awaiting_approval',
    note: null,
    actor: 'ui',
    createdAt: BASE,
  })
  d.repos.reviews.appendReview({
    id: 'rv-1',
    entityKind: 'goal',
    entityId: 'g-1',
    verdict: 'passed',
    content: '复核内容',
    gapNote: null,
    actor: 'plugin-tool',
    createdAt: BASE,
  })
  return { specId, relPath: '.forge/specs/del-me/spec.md' }
}

/** 架构 §6.2 事务体删除序：docs → acs → goals → specs（子表先行避开无 CASCADE 外键）。 */
function deleteAggregate(d: SpecDomainDb, specId: string): string[] {
  const doc = d.repos.docs.deleteBySpec(specId)
  d.repos.specs.deleteAcsBySpec(specId)
  d.repos.specs.deleteGoalsBySpec(specId)
  d.repos.specs.deleteById(specId)
  return doc?.relPath ? [doc.relPath] : []
}

describe('删除后 append-only 触发器仍存活（任务 27，INV-11）', () => {
  it('删除 spec 后对 spec_transitions / spec_reviews 发起 DELETE 仍被 no_delete 触发器 ABORT', () => {
    const d = db()
    try {
      const { specId } = seedAggregate(d)
      deleteAggregate(d, specId)

      expect(() =>
        d.db.prepare(`DELETE FROM spec_transitions WHERE id = 't-1'`).run(),
      ).toThrowError(/append-only/)
      expect(() =>
        d.db.prepare(`DELETE FROM spec_reviews WHERE id = 'rv-1'`).run(),
      ).toThrowError(/append-only/)
      // 触发器拦截 = 行保留的机械保证：删除前后行数严格相等
      expect(d.repos.transitions.listBySpec(specId)).toHaveLength(1)
    } finally {
      d.db.close()
    }
  })
})

describe('SpecRepo.deleteById + DocsRepo.deleteBySpec（真库行级级联）', () => {
  it('删除后 specs / goals / acs / docs 行全部不存在', () => {
    const d = db()
    try {
      const { specId } = seedAggregate(d)
      expect(d.repos.specs.getById(specId)?.id).toBe(specId)
      expect(d.repos.specs.listGoalsBySpec(specId)).toHaveLength(2)
      expect(d.repos.docs.getBySpec(specId)?.specId).toBe(specId)

      deleteAggregate(d, specId)

      expect(d.repos.specs.getById(specId)).toBeUndefined()
      expect(d.repos.specs.getBySlug('p', 'del-me')).toBeUndefined()
      expect(d.repos.specs.listGoalsBySpec(specId)).toEqual([])
      expect(d.repos.specs.listAcsByGoal('g-1')).toEqual([])
      expect(d.repos.specs.listAcsByGoal('g-2')).toEqual([])
      expect(d.repos.docs.getBySpec(specId)).toBeUndefined()
    } finally {
      d.db.close()
    }
  })

  it('删除后 transitions / reviews 行原样保留（append-only，不进删除面）', () => {
    const d = db()
    try {
      const { specId } = seedAggregate(d)

      deleteAggregate(d, specId)

      const transitions = d.repos.transitions.listBySpec(specId)
      expect(transitions).toHaveLength(1)
      expect(transitions[0]).toMatchObject({
        id: 't-1',
        specId,
        fromStatus: 'draft',
        toStatus: 'awaiting_approval',
      })
      const reviews = d.repos.reviews.latestByEntity('goal', 'g-1')
      expect(reviews).toMatchObject({ id: 'rv-1', verdict: 'passed' })
    } finally {
      d.db.close()
    }
  })

  it('deleteBySpec 返回删前登记行供文件移除取 relPath；无行 = undefined', () => {
    const d = db()
    try {
      const { specId, relPath } = seedAggregate(d)
      expect(d.repos.docs.deleteBySpec(specId)).toEqual({
        specId,
        relPath,
        createdAt: BASE,
        updatedAt: BASE,
      })
      expect(d.repos.docs.getBySpec(specId)).toBeUndefined()
      expect(d.repos.docs.deleteBySpec(specId)).toBeUndefined()
    } finally {
      d.db.close()
    }
  })

  it('deleteById 对不存在的 id 零影响；删除不误伤同库其它 spec 聚合', () => {
    const d = db()
    try {
      const { specId } = seedAggregate(d)
      d.repos.specs.insert(specRow('sp-keep', 'keep-me'))
      d.repos.specs.insertGoal(goalRow('g-keep', 'sp-keep', 1))

      d.repos.specs.deleteById('absent')
      deleteAggregate(d, specId)

      expect(d.repos.specs.getById('absent')).toBeUndefined()
      expect(d.repos.specs.getById('sp-keep')?.id).toBe('sp-keep')
      expect(d.repos.specs.listGoalsBySpec('sp-keep')).toHaveLength(1)
    } finally {
      d.db.close()
    }
  })

  it('DocsRepoFace 结构化收窄：DocsRepo 可作能力面赋值，桩对象同型可用', () => {
    const d = db()
    try {
      const { specId, relPath } = seedAggregate(d)
      const face: DocsRepoFace = d.repos.docs
      expect(face.getBySpec(specId)?.relPath).toBe(relPath)

      const stub: DocsRepoFace = {
        upsert: () => {},
        getBySpec: () => undefined,
        relPathTaken: () => false,
        deleteBySpec: () => undefined,
      }
      expect(stub.getBySpec(specId)).toBeUndefined()
    } finally {
      d.db.close()
    }
  })
})
