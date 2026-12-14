// anchor-resolver 单测（bug 84acf85c 环3——归属裁决双径）：
// ① worktree.resolve（git 身份归并径——树会话）命中即短路；
// ② resolve 零行/抛错 → project.db 归属行径（forgeProjects.list wsPath canonical 匹配
//   ——非 git 注册项目主工作区，git 中心链恒 unattached 的补位径）；
// ③ 双径皆未命中 = undefined（不误归组）。
import { describe, expect, it } from 'vitest'
import type { ProjectSummary } from '@dsh-forge/lib-api/dto/project'
import type { WorktreeResolveEntry } from '@dsh-forge/lib-api/dto/worktree'
import { anchorProjectResolver } from './anchor-resolver.js'
import type { ForgeRpcClient } from '../rpc.js'
import { clientRpcFake } from '../worktree-picker/picker-rpc-fake.test.js'

/** rpc 桩（worktree.resolve / projects.list 可注入——clientRpcFake typed 底座） */
function rpcStub(opts: {
  resolved?: readonly WorktreeResolveEntry[]
  resolveThrows?: Error
  projects?: ProjectSummary[]
}): () => ForgeRpcClient {
  return clientRpcFake({
    worktree: {
      resolve: async () => {
        if (opts.resolveThrows !== undefined) throw opts.resolveThrows
        return { resolved: opts.resolved ?? [] }
      },
    },
    projectsList: async () => opts.projects ?? [],
  })
}

const GIT_WS = 'C:\\proj\\repo'
const PLAIN_WS = 'C:\\Users\\panda\\.forge\\fixture\\plain-project'

describe('anchorProjectResolver（环3 归属裁决——git 径 + ledger 径）', () => {
  it('git 径命中即短路（树会话归属——零 ledger 调用）', async () => {
    let listed = false
    const resolve = anchorProjectResolver(
      clientRpcFake({
        worktree: {
          resolve: async () => ({
            resolved: [
              {
                projectId: 'p-git',
                path: GIT_WS,
                projectRoot: GIT_WS,
                projectName: 'repo',
              },
            ],
          }),
        },
        projectsList: async () => {
          listed = true
          return []
        },
      }),
    )
    await expect(resolve(GIT_WS)).resolves.toBe('p-git')
    expect(listed, '命中短路——ledger 不调').toBe(false)
  })

  it('git 径零行（非 git 注册项目）→ ledger wsPath canonical 匹配补位', async () => {
    const resolve = anchorProjectResolver(
      rpcStub({
        resolved: [],
        projects: [
          {
            id: 'p-plain',
            workspaceId: 'ws-plain',
            name: 'plain-project',
            wsPath: PLAIN_WS,
            archived: false,
          },
          {
            id: 'p-gone',
            workspaceId: 'ws-gone',
            name: 'gone',
            wsPath: 'D:\\elsewhere',
            archived: true,
          },
        ],
      }),
    )
    await expect(resolve(PLAIN_WS)).resolves.toBe('p-plain')
  })

  it('canonical 匹配：斜杠向/尾分隔符/大小写差异归一（Windows 路径双形态）', async () => {
    const resolve = anchorProjectResolver(
      rpcStub({
        resolved: [],
        projects: [
          {
            id: 'p-norm',
            workspaceId: 'ws-norm',
            name: 'plain-project',
            wsPath: 'c:/users/panda/.forge/fixture/plain-project/',
            archived: false,
          },
        ],
      }),
    )
    await expect(resolve(PLAIN_WS)).resolves.toBe('p-norm')
  })

  it('resolve 抛错 → ledger 径兜底（fail-soft 不上抛）', async () => {
    const resolve = anchorProjectResolver(
      rpcStub({
        resolveThrows: new Error('boom'),
        projects: [
          {
            id: 'p-fb',
            workspaceId: 'ws-fb',
            name: 'plain-project',
            wsPath: PLAIN_WS,
            archived: false,
          },
        ],
      }),
    )
    await expect(resolve(PLAIN_WS)).resolves.toBe('p-fb')
  })

  it('双径皆未命中 = undefined（不误归组）', async () => {
    const resolve = anchorProjectResolver(
      rpcStub({ resolved: [], projects: [] }),
    )
    await expect(resolve(PLAIN_WS)).resolves.toBeUndefined()
  })
})
