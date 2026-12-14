// healing 域单测（bug bd4e8974）——对 worktree 成员的 title 写者面：
//   · 污染源退役：healWorkspaceTitles 不再 setTitle(projectName)，仅当成员 title ===
//     项目名（历史污染）时修正为 worktreeName（目录名）；title 已等于 worktreeName
//     幂等零写；用户手动改名的其它标题零触碰；
//   · 写者一致性：healing 目标值 === worktreeNameOf(path)（创建写者 service registry.create
//     同源目录名）——两写者标题一致；主行跳过（主 workspace 由 register.alignTitle 对齐
//     projects.name，healing 零触碰）；
//   · 零新增写者：对账 reconcile.ts 与事件跟随 workspace-follow.ts 源码零 setTitle 调用
//     （结构断言）。
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { WorktreeEntryDto } from '@dsh-forge/lib-api/dto/worktree'
import type { Workspace, WorkspaceId } from '@deepseek-ai/dsh-workspace'
import { createHealing, type Healing } from './healing.js'
import { worktreeNameOf } from './git-client.js'
import type { WorkspaceRegistryFace } from './service.js'

const here = dirname(fileURLToPath(import.meta.url))

/** 装配 healing 与内存 registry 替身，返回 setTitle 调用账（按 workspaceId 记账）。 */
function rig(rows: Record<string, string>): {
  healing: Healing
  titleCalls: { id: string; title: string }[]
} {
  const titleCalls: { id: string; title: string }[] = []
  const workspaceEntity = (path: string, title: string): Workspace => ({
    id: `ws-${path}` as WorkspaceId,
    path,
    title,
    createdAt: '',
    updatedAt: '',
    sessionIds: [],
    attachSession: async () => {},
    insertSessionBefore: async () => {},
    detachSession: async () => {},
    status: async () => 'ok',
    setTitle: async (t: string) => {
      rows[path] = t
      titleCalls.push({ id: `ws-${path}`, title: t })
    },
  })
  const registry: WorkspaceRegistryFace = {
    create: async (): Promise<never> => {
      throw new Error('healing rig：registry 行为无关用例不应触达 create')
    },
    resolveByPath: async (path: string) => {
      const title = rows[path]
      if (title === undefined) return undefined
      return workspaceEntity(path, title)
    },
  }
  const healing = createHealing({
    cachedResolve: async () => null,
    resolveBranch: async () => '',
    listPresent: async () => [],
    listPresentFresh: async () => [],
    headerOf: async () => ({}),
    resolveWorkspaceRegistry: () => registry,
    warn: () => {},
    deps: { workspaceRegistry: registry },
  })
  return { healing, titleCalls }
}

function entry(
  partial: Partial<WorktreeEntryDto> & { path: string; worktreeName: string },
): WorktreeEntryDto {
  return {
    isMain: false,
    present: true,
    branch: null,
    workspaceId: null,
    ...partial,
  } as WorktreeEntryDto
}

const PROJECT_ROOT = 'Z:\\proj\\demo'
const RESOLUTION = { projectRoot: PROJECT_ROOT, projectName: 'demo' }

describe('healWorkspaceTitles（bug bd4e8974）', () => {
  it('成员 title === 项目名（历史污染）→ 修正为 worktreeName', async () => {
    const wtPath = join(PROJECT_ROOT, '.forge', 'worktrees', 'plugins')
    const { healing, titleCalls } = rig({ [wtPath]: 'demo' })
    healing.healWorkspaceTitles(RESOLUTION, [
      entry({ path: wtPath, worktreeName: 'plugins' }),
    ])
    await vi.waitFor(() => {
      expect(titleCalls).toEqual([{ id: `ws-${wtPath}`, title: 'plugins' }])
    })
  })

  it('title 已等于 worktreeName → 幂等零写（再跑零变化）', async () => {
    const wtPath = join(PROJECT_ROOT, '.forge', 'worktrees', 'plugins')
    const rows = { [wtPath]: 'plugins' }
    const { healing, titleCalls } = rig(rows)
    const dtos = [entry({ path: wtPath, worktreeName: 'plugins' })]
    healing.healWorkspaceTitles(RESOLUTION, dtos)
    await new Promise((r) => setTimeout(r, 10))
    healing.healWorkspaceTitles(RESOLUTION, dtos)
    await new Promise((r) => setTimeout(r, 10))
    expect(titleCalls).toEqual([])
    expect(rows[wtPath]).toBe('plugins')
  })

  it('用户手动改名的其它标题 → 零触碰', async () => {
    const wtPath = join(PROJECT_ROOT, '.forge', 'worktrees', 'hotfix')
    const { healing, titleCalls } = rig({ [wtPath]: '我的自定义名' })
    healing.healWorkspaceTitles(RESOLUTION, [
      entry({ path: wtPath, worktreeName: 'hotfix' }),
    ])
    await new Promise((r) => setTimeout(r, 10))
    expect(titleCalls).toEqual([])
  })

  it('主行与盘上缺席行 → 零交互', async () => {
    const mainPath = PROJECT_ROOT
    const gonePath = join(PROJECT_ROOT, '.forge', 'worktrees', 'gone')
    const { healing, titleCalls } = rig({
      [mainPath]: 'demo',
      [gonePath]: 'demo',
    })
    healing.healWorkspaceTitles(RESOLUTION, [
      entry({ path: mainPath, worktreeName: 'demo', isMain: true }),
      entry({ path: gonePath, worktreeName: 'gone', present: false }),
    ])
    await new Promise((r) => setTimeout(r, 10))
    expect(titleCalls).toEqual([])
  })

  it('写者一致性：healing 目标值 === worktreeNameOf(path)（创建写者同源目录名）', () => {
    const wtPath = join(PROJECT_ROOT, '.forge', 'worktrees', 'plugins')
    expect(worktreeNameOf(wtPath)).toBe('plugins')
    expect(worktreeNameOf(wtPath)).toBe('plugins')
  })
})

describe('零新增写者（结构断言）', () => {
  it('对账 reconcile.ts 与事件跟随 workspace-follow.ts 零 setTitle 调用', () => {
    for (const file of ['reconcile.ts', 'workspace-follow.ts']) {
      const text = readFileSync(join(here, '..', 'projects', file), 'utf8')
      expect(
        text.match(/\.setTitle\s*\(/),
        `${file} 出现 setTitle 调用`,
      ).toBeNull()
    }
  })
})
