// audit_efficiency 入参校验（audit-efficiency 2.1）——判据原文标集成测试，设计裁定这 6 条
// 校验判据下沉单元层（纯入参到拒绝的映射），按单元测试验证。
import { describe, expect, it } from 'vitest'
import {
  auditScopeOf,
  DEFAULT_TOP_N,
} from '../../host/tools/audit-efficiency.js'
import type { AuditEfficiencyArgs } from '../../host/tools/audit-efficiency.js'

function scopeOf(args: AuditEfficiencyArgs) {
  return auditScopeOf(args)
}

describe('audit_efficiency 入参校验（execute 入口单点收口）', () => {
  it('slug 与 session_ids 同时给出 → 拒绝，文案写明两者恰给其一', () => {
    expect(() =>
      scopeOf({ slug: 'alpha', session_ids: ['s-1', 's-2'] }),
    ).toThrowError(/exactly one of slug or session_ids/)
  })

  it('slug 与 session_ids 都不给 → 拒绝，文案写明两者恰给其一', () => {
    expect(() => scopeOf({})).toThrowError(/exactly one of slug or session_ids/)
  })

  it('session_ids 为空列表 → 拒绝', () => {
    expect(() => scopeOf({ session_ids: [] })).toThrowError(/non-empty/)
  })

  it('top_n 小于 1 → 拒绝', () => {
    expect(() => scopeOf({ slug: 'alpha', top_n: 0 })).toThrowError(
      /integer >= 1/,
    )
    expect(() => scopeOf({ slug: 'alpha', top_n: -3 })).toThrowError(
      /integer >= 1/,
    )
  })

  it('top_n 非整数 → 拒绝', () => {
    expect(() => scopeOf({ slug: 'alpha', top_n: 2.5 })).toThrowError(
      /integer >= 1/,
    )
  })

  it('top_n 缺省为 10', () => {
    expect(DEFAULT_TOP_N).toBe(10)
    expect(scopeOf({ slug: 'alpha' })).toMatchObject({ topN: 10 })
    expect(scopeOf({ session_ids: ['s-1'] })).toMatchObject({ topN: 10 })
  })

  it('合法入参：by-slug / by-ids 两支形状正确（by-ids 拷贝会话 id 表）', () => {
    expect(scopeOf({ slug: 'alpha', top_n: 5 })).toEqual({
      kind: 'by-slug',
      slug: 'alpha',
      topN: 5,
    })
    const ids = ['s-1', 's-2']
    const scope = scopeOf({ session_ids: ids })
    if (scope.kind !== 'by-ids') throw new Error('expected by-ids scope')
    expect(scope.sessionIds).toEqual(['s-1', 's-2'])
    expect(scope.sessionIds).not.toBe(ids)
  })
})
