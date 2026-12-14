// registry-adapter 测试（plugin-project 1.10）：官方 face 窄面 → ProjectRegistryPort 映射——
// id→workspaceId / path→wsPath 驼列投影、setTitle 透传、resolveByPath 缺席降级 undefined。
import { describe, expect, it } from 'vitest'
import type { Workspace, WorkspaceId } from '@deepseek-ai/dsh-workspace'
import {
  createRegistryAdapter,
  type OfficialRegistryFace,
} from './registry-adapter.js'
import { fakeWorkspaceEntity } from '../../tests/support/assembly-ctx.js'

function fakeFace(
  entries: Workspace[] = [],
): OfficialRegistryFace & { deleted: WorkspaceId[] } {
  const state = { deleted: [] as WorkspaceId[] }
  return {
    deleted: state.deleted,
    list: () => entries,
    get: (id) => entries.find((e) => e.id === id),
    create: async (path, title) => {
      const hit = entries.find((e) => e.path === path)
      if (hit !== undefined) return hit
      const entry = fakeWorkspaceEntity(
        `ws-${entries.length + 1}`,
        path,
        title ?? 'ws',
      )
      entries.push(entry)
      return entry
    },
    delete: async (id) => {
      state.deleted.push(id)
      return entries.some((e) => e.id === id)
    },
    resolveByPath: async (path) => entries.find((e) => e.path === path),
  }
}

describe('createRegistryAdapter（官方 face → 端口适配）', () => {
  it('list/get/create/delete/resolveByPath 全动词映射（驼列投影）', async () => {
    const face = fakeFace([fakeWorkspaceEntity('ws-1', 'Z:\\ws\\a', 'a')])
    const port = createRegistryAdapter(face)
    expect(await port.list()).toEqual([
      {
        workspaceId: 'ws-1',
        wsPath: 'Z:\\ws\\a',
        title: 'a',
        sessionIds: [],
        setTitle: expect.any(Function),
      },
    ])
    expect(await port.get('ws-1')).toMatchObject({
      workspaceId: 'ws-1',
      wsPath: 'Z:\\ws\\a',
    })
    expect(await port.get('missing')).toBeUndefined()
    // find-or-create 幂等：同路径复用既有实体
    const created = await port.create('Z:\\ws\\a')
    expect(created.workspaceId).toBe('ws-1')
    const fresh = await port.create('Z:\\ws\\b', 'b')
    expect(fresh).toMatchObject({
      workspaceId: expect.any(String),
      wsPath: 'Z:\\ws\\b',
      title: 'b',
    })
    // 标题对齐透传
    await fresh.setTitle!('aligned')
    await port.delete(fresh.workspaceId)
    expect(face.deleted).toEqual([fresh.workspaceId])
    expect(await port.resolveByPath('Z:\\ws\\a')).toMatchObject({
      workspaceId: 'ws-1',
    })
    expect(await port.resolveByPath('Z:\\ws\\absent')).toBeUndefined()
  })

  it('resolveByPath 缺席（旧替身面）→ 端口返回 undefined（降级零抛）', async () => {
    const port = createRegistryAdapter({
      list: () => [],
      get: () => undefined,
      create: async (path) => fakeWorkspaceEntity('ws-x', path, 'x'),
      delete: async () => false,
      resolveByPath: async () => undefined,
    })
    expect(await port.resolveByPath('Z:\\anything')).toBeUndefined()
  })
})
