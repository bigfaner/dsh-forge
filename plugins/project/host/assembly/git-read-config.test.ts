// project-git-read-caching 5.3：aheadBehindTtlMs 配置水源透传——两条装配路径
//（createWorktreesResident 插件常驻面 / assembleProjectHostSide host 侧装配面）
// 各一条透传用例（此前零覆盖）：ttl=0 时重复读取重新探测，证明配置到达 service。
// aheadBehind 执行器 vi 包装计数；git fixture = 临时真机仓（清单解析走生产读面）。
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { WorktreeServicePort } from '@dsh-forge/lib-api/ports'
import { aheadBehind } from '../worktrees/worktree-ops.js'
import {
  closeAllWorktreeListWatchers,
  invalidateWorktreeList,
} from '../worktrees/git-read-cache.js'
import { createWorktreesResident } from './worktrees-port.js'
import type { WorktreesRegistryFace } from './worktrees-port.js'
import type { WorktreeRpcService } from '../worktrees/service.js'
import { assembleProjectHostSide } from './host-side.js'

vi.mock('../worktrees/worktree-ops.js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../worktrees/worktree-ops.js')>()
  return {
    ...actual,
    aheadBehind: vi.fn(async () => ({ ahead: 1, behind: 2 })),
  }
})

const root = mkdtempSync(join(tmpdir(), 'git-read-config-'))
const wt = join(root, 'wt-a')

const git = (args: string[]): void => {
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@test', ...args],
    { cwd: root, windowsHide: true },
  )
}

beforeAll(() => {
  git(['init', '--initial-branch', 'main'])
  git(['commit', '--allow-empty', '-m', 'seed'])
  git(['worktree', 'add', '-b', 'feat/a', wt])
})

afterAll(() => {
  closeAllWorktreeListWatchers()
  invalidateWorktreeList()
  try {
    rmSync(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    })
  } catch {
    // 清理 EPERM 为本机环境慢性问题（同其它 git fixture 口径），不反噬用例结论
  }
})

const abCalls = (): number => vi.mocked(aheadBehind).mock.calls.length

describe('aheadBehindTtlMs 配置水源透传（两条装配路径）', () => {
  it('createWorktreesResident 路径：aheadBehindTtlMs=0 → 重复读取重新探测', async () => {
    invalidateWorktreeList(root)
    const registry: WorktreesRegistryFace = {
      list: () => [],
      get: () => undefined,
      create: async () => {
        throw new Error('aheadBehind 透传用例不消费 registry')
      },
      delete: async () => false,
      resolveByPath: async () => undefined,
    }
    const resident = createWorktreesResident({
      gitWorktree: () => ({
        getExtensionPoints: () => ({
          resolveProject: async (cwd: string) =>
            cwd === root || cwd.startsWith(root)
              ? { projectId: 'p1', projectRoot: root, isGit: true }
              : null,
          getWorktreeDir: (r: string) => join(r, '.forge', 'worktrees'),
        }),
      }),
      workspaceRegistry: registry,
      rootService: () => undefined,
      onDiag: () => {},
      aheadBehindTtlMs: 0,
    })
    const port = resident() as WorktreeServicePort &
      Pick<WorktreeRpcService, 'aheadBehind'>
    const first = await port.aheadBehind({ projectRoot: root, path: wt })
    const second = await port.aheadBehind({ projectRoot: root, path: wt })
    expect(first.counts).toEqual({ ahead: 1, behind: 2 })
    expect(second.counts).toEqual({ ahead: 1, behind: 2 })
    expect(abCalls()).toBe(2) // ttl=0 读取即过期——逐请求重探（配置已透传到位）
  })

  it('assembleProjectHostSide 路径：aheadBehindTtlMs=0 → 重复读取重新探测', async () => {
    invalidateWorktreeList(root)
    const diagLines: string[] = []
    const ctx = {
      get: () => undefined,
      reflect: { provide: () => {} },
      on: () => () => {},
      workspaceRegistry: {
        create: () => {
          throw new Error('workspaceRegistry 未在本用例消费')
        },
        resolveByPath: async () => {
          throw new Error('workspaceRegistry 未在本用例消费')
        },
      },
      gitWorktree: {
        getExtensionPoints: () => ({
          resolveProject: async (cwd: string) =>
            cwd === root || cwd.startsWith(root)
              ? { projectId: 'p1', projectRoot: root, isGit: true }
              : null,
          getWorktreeDir: (r: string) => join(r, '.forge', 'worktrees'),
        }),
      },
    }
    const assembled = assembleProjectHostSide(ctx, {
      diag: (l) => diagLines.push(l),
      bindWarnDiag: () => {},
      failOpenWarn: () => {},
      createDiag: () => {},
      bindDiag: () => {},
      bindDriftDiag: () => {},
      aheadBehindTtlMs: 0,
    })
    const service = assembled.service
    if (service?.aheadBehind === undefined)
      throw new Error('expected assembled service with aheadBehind read face')
    const first = await service.aheadBehind({
      projectRoot: root,
      path: wt,
    })
    const second = await service.aheadBehind({
      projectRoot: root,
      path: wt,
    })
    expect(first.counts).toEqual({ ahead: 1, behind: 2 })
    expect(second.counts).toEqual({ ahead: 1, behind: 2 })
    expect(abCalls()).toBe(2) // ttl=0 读取即过期——逐请求重探（配置已透传到位）
  })
})
