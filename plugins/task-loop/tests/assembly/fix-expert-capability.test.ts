// 缺口六 fix 卡专家能力表判定单测：coding-fix 卡须 shell 执行 + 文件写两能力达标——
// 无 shell（tech-writer 类只读档案）或无写能力的专家不派 coding-fix 卡。
import { describe, expect, it } from 'vitest'
import { expertCapableOf } from '../../host/assembly/tool-family.js'

describe('expertCapableOf（fix 卡专家能力表）', () => {
  it('shell（bash/pwsh 任一）+ 写（write/edit 任一）达标 = true', () => {
    expect(expertCapableOf(['pwsh', 'write', 'read', 'submitTask'])).toBe(true)
    expect(expertCapableOf(['bash', 'edit'])).toBe(true)
  })

  it('无 shell / 无写 = false（tech-writer 类只读档案不派 coding-fix）', () => {
    expect(expertCapableOf(['read', 'glob', 'grep', 'web_fetch'])).toBe(false)
    expect(expertCapableOf(['pwsh', 'read', 'glob'])).toBe(false)
    expect(expertCapableOf(['write', 'edit', 'read'])).toBe(false)
  })

  it('档案缺席/工具清单缺席 = false（保守不派）', () => {
    expect(expertCapableOf(undefined)).toBe(false)
    expect(expertCapableOf([])).toBe(false)
  })
})
