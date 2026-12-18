import { parseFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import type { ISidebarRight } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { describe, expect, it, vi } from 'vitest'
import { officialOpenDocument } from './open-document.js'

function sidebarRightOf(
  openResource: ISidebarRight['openResource'],
): Pick<ISidebarRight, 'openResource'> {
  return { openResource }
}

describe('officialOpenDocument（官方适配·注入替身——会话 + 绝对路径口径）', () => {
  it('openDocument 经 sessionFileAddress 造 file/session 地址并调 openResource（绝对路径）', () => {
    const openResource = vi.fn()
    const port = officialOpenDocument(sidebarRightOf(openResource))
    expect(port).not.toBeUndefined()
    port!.openDocument({
      sessionId: 's 1',
      path: 'Z:/proj/.forge/docs/a b#c.md',
    })
    expect(openResource).toHaveBeenCalledExactlyOnceWith(
      'dsh-resource://file/session/s%201/Z:/proj/.forge/docs/a%20b%23c.md',
    )
  })

  it('地址可被官方 parseFileAddress 还原为原 sessionId + 绝对路径（页型认领地址族契约）', () => {
    const openResource = vi.fn()
    officialOpenDocument(sidebarRightOf(openResource))!.openDocument({
      sessionId: 's/1',
      path: 'Z:\\w\\a+b.md',
    })
    const address = openResource.mock.calls[0]![0] as string
    expect(parseFileAddress(address)).toEqual({
      scope: 'session',
      sessionId: 's/1',
      path: 'Z:/w/a+b.md',
    })
  })

  it('空会话拒开：抛错且零 openResource 直投（失败测试先行——不得直投）', () => {
    const openResource = vi.fn()
    const port = officialOpenDocument(sidebarRightOf(openResource))!
    expect(() =>
      port.openDocument({ sessionId: '', path: 'Z:/proj/.forge/docs/a.md' }),
    ).toThrow('在屏会话缺席')
    expect(openResource).not.toHaveBeenCalled()
  })

  it('相对路径拒开：抛错且零 openResource 直投（失败测试先行——不得直投）', () => {
    const openResource = vi.fn()
    const port = officialOpenDocument(sidebarRightOf(openResource))!
    expect(() =>
      port.openDocument({ sessionId: 's1', path: '.forge/docs/a.md' }),
    ).toThrow('绝对路径')
    expect(() =>
      port.openDocument({ sessionId: 's1', path: 'docs/a.md' }),
    ).toThrow('绝对路径')
    expect(openResource).not.toHaveBeenCalled()
  })

  it('sidebarRight 服务缺席 = 端口 undefined（fail-soft，装配层降级）', () => {
    expect(officialOpenDocument(undefined)).toBeUndefined()
  })
})
