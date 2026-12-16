import { parseFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import type { ISidebarRight } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { describe, expect, it, vi } from 'vitest'
import { officialOpenDocument } from './open-document.js'

function sidebarRightOf(
  openResource: ISidebarRight['openResource'],
): Pick<ISidebarRight, 'openResource'> {
  return { openResource }
}

describe('officialOpenDocument（D6 官方适配·注入替身）', () => {
  it('openDocument 经 sessionFileAddress 造 file/session 地址并调 openResource', () => {
    const openResource = vi.fn()
    const port = officialOpenDocument(sidebarRightOf(openResource))
    expect(port).not.toBeUndefined()
    port!.openDocument({ sessionId: 's 1', path: 'docs/a b#c.md' })
    expect(openResource).toHaveBeenCalledExactlyOnceWith(
      'dsh-resource://file/session/s%201/docs/a%20b%23c.md',
    )
  })

  it('地址可被官方 parseFileAddress 还原为原 sessionId + path（页型认领地址族契约）', () => {
    const openResource = vi.fn()
    officialOpenDocument(sidebarRightOf(openResource))!.openDocument({
      sessionId: 's/1',
      path: 'w\\a+b.md',
    })
    const address = openResource.mock.calls[0]![0] as string
    expect(parseFileAddress(address)).toEqual({
      scope: 'session',
      sessionId: 's/1',
      path: 'w/a+b.md',
    })
  })

  it('sidebarRight 服务缺席 = 端口 undefined（fail-soft，装配层降级）', () => {
    expect(officialOpenDocument(undefined)).toBeUndefined()
  })
})
