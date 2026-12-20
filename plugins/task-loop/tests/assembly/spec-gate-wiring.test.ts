// 跨 spec 硬前置门生产接线钉（缺口三）：装配面接线断链即红——
// 生产装配（tool-family）→ 循环内核（driver buildLoopCore）→ 派发核心（core claim 面）
// 三段逐段透传 specStatusOf，核验核 = domain/tasks/spec-gate.ts 单源。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const HOST = join(
  import.meta.dirname,
  '..',
  '..',
  'host',
)
const readHost = (...rel: string[]): string =>
  readFileSync(join(HOST, ...rel), 'utf-8')

describe('spec 前置门生产接线（缺口三——装配断链即红）', () => {
  it('tool-family 生产装配产出 specStatusOf 缝并注入循环内核', () => {
    const source = readHost('assembly', 'tool-family.ts')
    expect(source).toContain('specStatusOfOf(input, diagEmit)')
    expect(source).toContain('selectFixExpertOf(input, diagEmit)')
    expect(source).toContain('queryForgeSpecAnchor')
  })

  it('driver buildLoopCore 透传 specStatusOf 到 dispatch-core', () => {
    expect(readHost('loop', 'driver.ts')).toMatch(
      /deps\.specStatusOf !== undefined\s*\?\s*\{\s*specStatusOf: deps\.specStatusOf\s*\}/s,
    )
  })

  it('dispatch-core claim 面消费 specGate 守卫（缺席 = 不携带）', () => {
    const core = readHost('dispatch-core', 'core.ts')
    expect(core).toContain('assertSpecGatesMet')
    expect(core).toContain('...(specGate !== undefined ? { specGate } : {})')
  })

  it('domain claimTask 在一切写入前调用 specGate（目标解析后）', () => {
    const claim = readHost('domain', 'tasks', 'claim.ts')
    expect(claim).toContain('if (input.specGate !== undefined)')
    expect(claim.indexOf('input.specGate')).toBeLessThan(
      claim.indexOf('claimInTransaction('),
    )
  })
})
