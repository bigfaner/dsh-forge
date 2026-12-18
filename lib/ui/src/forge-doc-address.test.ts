import { parseFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import { describe, expect, it } from 'vitest'
import { forgeDocFileAddress, joinForgeDocPath } from './forge-doc-address.js'

describe('joinForgeDocPath（纯面：win 反斜杠归一 + 尾分隔符收口）', () => {
  it('反斜杠归一 + 尾分隔符收口 + 前导分隔符剥离', () => {
    expect(joinForgeDocPath('Z:/proj/.forge/', 'docs\\a b\\设计.md')).toBe(
      'Z:/proj/.forge/docs/a b/设计.md',
    )
    expect(joinForgeDocPath('Z:/w', '/docs/a.md')).toBe('Z:/w/docs/a.md')
    expect(joinForgeDocPath('Z:/w', '')).toBe('Z:/w')
  })
})

describe('forgeDocFileAddress（官方 sessionFileAddress 构造器单源）', () => {
  it('地址 = session 作用域 + forgeDir×docRel 绝对路径，且可被官方 parseFileAddress 还原', () => {
    const address = forgeDocFileAddress('s 1', 'Z:\\proj\\.forge', 'docs/a.md')
    expect(address).toBe(
      'dsh-resource://file/session/s%201/Z:/proj/.forge/docs/a.md',
    )
    expect(parseFileAddress(address)).toEqual({
      scope: 'session',
      sessionId: 's 1',
      path: 'Z:/proj/.forge/docs/a.md',
    })
  })
})
