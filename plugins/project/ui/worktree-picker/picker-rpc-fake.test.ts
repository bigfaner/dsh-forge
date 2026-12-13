import { describe, expect, it } from 'vitest'
import type { ProjectSummary } from '@dsh-forge/lib-api/dto/project'
import type { WorktreeSealResult } from '@dsh-forge/lib-api/dto/worktree'
import type {
  ForgeBugsRpc,
  ForgeDirsRpc,
  ForgeFsRpc,
  ForgeProjectsRpc,
  ForgeRpcClient,
  ForgeSpecsRpc,
  ForgeWorktreeRpc,
  WorktreeFacesRpc,
} from '../rpc.js'

const unimplemented = (method: string) => async (): Promise<never> => {
  throw new Error(`[test-stub] ${method} 未触达（测试替身只覆写用到的面）`)
}

const unimplementedStream = (
  method: string,
): (() => AsyncIterable<WorktreeSealResult>) => {
  const body: AsyncIterableIterator<WorktreeSealResult> = {
    [Symbol.asyncIterator]: () => body,
    next: async (): Promise<IteratorResult<WorktreeSealResult>> => {
      throw new Error(`[test-stub] ${method} 未触达（测试替身只覆写用到的面）`)
    },
  }
  return () => body
}

function projectsStub(
  list: (() => Promise<ProjectSummary[]>) | undefined,
): ForgeProjectsRpc {
  return {
    list: list ?? (async () => []),
    register: unimplemented('projects.register'),
    deriveTaskStoreDir: unimplemented('projects.deriveTaskStoreDir'),
    update: unimplemented('projects.update'),
  }
}

function worktreeStub(
  overrides: Partial<ForgeWorktreeRpc> | undefined,
): ForgeWorktreeRpc {
  return {
    list: unimplemented('worktree.list'),
    create: unimplemented('worktree.create'),
    delete: unimplemented('worktree.delete'),
    aheadBehind: unimplemented('worktree.aheadBehind'),
    branches: unimplemented('worktree.branches'),
    checks: unimplemented('worktree.checks'),
    seal: unimplemented('worktree.seal'),
    followSeal: unimplementedStream('worktree.followSeal'),
    select: unimplemented('worktree.select'),
    selected: unimplemented('worktree.selected'),
    ensureWorkspace: unimplemented('worktree.ensureWorkspace'),
    resolve: unimplemented('worktree.resolve'),
    ...overrides,
  }
}

function specsStub(
  overrides: Partial<ForgeSpecsRpc> | undefined,
): ForgeSpecsRpc {
  return {
    list: unimplemented('specs.list'),
    detail: unimplemented('specs.detail'),
    roadmaps: unimplemented('specs.roadmaps'),
    roadmapDetail: unimplemented('specs.roadmapDetail'),
    transition: unimplemented('specs.transition'),
    deleteSpec: unimplemented('specs.deleteSpec'),
    ...overrides,
  }
}

export function facesRpcFake(
  overrides: {
    readonly projectsList?: () => Promise<ProjectSummary[]>
    readonly worktree?: Partial<ForgeWorktreeRpc>
    readonly specs?: Partial<ForgeSpecsRpc>
  } = {},
): () => WorktreeFacesRpc {
  const projects = projectsStub(overrides.projectsList)
  const worktree = worktreeStub(overrides.worktree)
  const specs = specsStub(overrides.specs)
  return () => ({ projects, worktree, specs })
}

export function clientRpcFake(
  overrides: {
    readonly projectsList?: () => Promise<ProjectSummary[]>
    readonly worktree?: Partial<ForgeWorktreeRpc>
  } = {},
): () => ForgeRpcClient {
  const fs: ForgeFsRpc = {
    listDir: unimplemented('fs.listDir'),
    canonicalize: unimplemented('fs.canonicalize'),
  }
  const bugs: ForgeBugsRpc = { list: unimplemented('bugs.list') }
  const dirs: ForgeDirsRpc = { facts: unimplemented('dirs.facts') }
  return () => ({
    projects: projectsStub(overrides.projectsList),
    fs,
    bugs,
    worktree: worktreeStub(overrides.worktree),
    dirs,
    specs: specsStub(undefined),
  })
}

interface ForgeTestAnchors {
  __dshForgeOpenWorkspace?: (workspaceId: string) => void | Promise<void>
  __dshForgeSelectedTree?: string
}

const anchoredScope = (): typeof globalThis & ForgeTestAnchors =>
  globalThis as typeof globalThis & ForgeTestAnchors

function installOpenWorkspaceFace(
  face: (workspaceId: string) => void | Promise<void>,
): void {
  anchoredScope().__dshForgeOpenWorkspace = face
}

function clearOpenWorkspaceFace(): void {
  delete anchoredScope().__dshForgeOpenWorkspace
}

function selectedTreeAnchor(): string | undefined {
  return anchoredScope().__dshForgeSelectedTree
}

export { installOpenWorkspaceFace, clearOpenWorkspaceFace, selectedTreeAnchor }

describe('测试替身底座（typed 构造 sanity——未触达桩行为）', () => {
  it('未触达桩调用即 throw（越界调用即红，不静默成功）', async () => {
    await expect(
      facesRpcFake()().worktree.list({ projectRoot: 'C:/x' }),
    ).rejects.toThrow('未触达')
  })
})
