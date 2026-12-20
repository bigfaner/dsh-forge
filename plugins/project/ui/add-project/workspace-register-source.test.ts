import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { WorkspaceId } from '@deepseek-ai/dsh-workspace'
import {
  installOfficialWorkspacesFace,
  officialWorkspacesFaceOf,
  rpcWorkspaceRegisterSource,
} from './workspace-register-source.js'

afterEach(() => {
  installOfficialWorkspacesFace(() => undefined)
})

const viewOf = (path: string): WorkspaceView => ({
  workspaceId: WorkspaceId('ws-1'),
  path,
  title: 'fixture',
  sessionIds: [],
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
})

describe('rpcWorkspaceRegisterSource', () => {
  it('[缺席] 官方 workspaces 服务缺席：warn 留痕 + 抛错（半成功呈报路径），不再静默跳过', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    installOfficialWorkspacesFace(() => undefined)
    await expect(rpcWorkspaceRegisterSource()('Z:/fixture')).rejects.toThrow(
      '官方 workspaces 服务缺席',
    )
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('[add-project] 官方 workspaces 服务缺席'),
    )
    warn.mockRestore()
  })

  it('[在场] 服务在场且 create 成功：零抛错零告警', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const created: string[] = []
    installOfficialWorkspacesFace(() => ({
      create: async ({ path }: { readonly path: string }) => {
        created.push(path)
        return viewOf(path)
      },
    }))
    await expect(
      rpcWorkspaceRegisterSource()('Z:/fixture'),
    ).resolves.toBeUndefined()
    expect(created).toEqual(['Z:/fixture'])
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('[失败] create 拒绝：warn 留痕后原样透传（半成功呈报由 flow-actions 承担）', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    installOfficialWorkspacesFace(() => ({
      create: async () => {
        throw new Error('gateway down')
      },
    }))
    await expect(rpcWorkspaceRegisterSource()('Z:/fixture')).rejects.toThrow(
      'gateway down',
    )
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('官方工作区登记失败'),
    )
    warn.mockRestore()
  })

  it('officialWorkspacesFaceOf：resolver 抛错归一 undefined（调用期现查不炸壳）', () => {
    installOfficialWorkspacesFace(() => {
      throw new Error('not ready')
    })
    expect(officialWorkspacesFaceOf()).toBeUndefined()
  })
})
