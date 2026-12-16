// 五缝装配测试（code-design §6 TDD 锚「provider 可替换性」；
//  起消费面 = resolveProjectSeamProviders(deps).ports() 端口快照——查询监听现答）：
//   · 每缝 fake provider 注入后 ports() 行为随 fake 变化、消费者零改动；
//   · 常驻工厂缺席/产出 undefined/抛错 → 退兜底（快照该键 = 兜底端口而非缺席）；
//   · 单缝 provider 产出抛错（dirFacts 装配缺位）→ 快照该键缺席（undefined）；
//   · 覆写位在场 = 装配期覆写；劣形覆写 = 整缝退常驻/兜底。
import { describe, expect, it } from 'vitest'
import {
  PROJECT_SEAM_KEYS,
  resolveProjectSeamProviders,
  standaloneWorktreeService,
  stubBugsService,
  stubProjectsService,
  type ProjectSeamDeps,
} from './seams.js'
import type { ProjectPortsSnapshot } from '@dsh-forge/lib-api/plugin-events'
import type {
  DirFactsPort,
  ProjectsServicePort,
  WorktreeServicePort,
} from '@dsh-forge/lib-api/ports'
import type { RegisterBugInput } from '@dsh-forge/lib-api/dto/bugs'
import type { RegisterProjectInput } from '@dsh-forge/lib-api/dto/project'
import type {
  WorktreeListRequest,
  WorktreeResolveRequest,
  WorktreeSealRequest,
} from '@dsh-forge/lib-api/dto/worktree'

/** ports()[key] 取法（快照 → 端口类型收窄——测试可读性助手） */
function portOf<K extends keyof ProjectPortsSnapshot>(
  deps: ProjectSeamDeps,
  key: K,
): ProjectPortsSnapshot[K] {
  return resolveProjectSeamProviders(deps).ports()[key]
}

const listRequest: WorktreeListRequest = { projectRoot: 'Z:/p' }

describe('provider 可替换性（每缝 fake 注入 → ports() 行为随 fake 变化、消费者零改动）', () => {
  it('forge.projects：fake 注入后 listProjects 返回 fake 数据（消费者 fallback 工厂零改动）', async () => {
    const fake: ProjectsServicePort = {
      ...stubProjectsService(),
      listProjects: async () => [
        {
          id: 'fake-1',
          name: 'FAKE',
          wsPath: 'Z:/fake',
          workspaceId: 'ws-1',
          archived: false,
        },
      ],
    }
    const projects = portOf({ projects: () => fake }, 'forge.projects')
    await expect(projects!.listProjects()).resolves.toHaveLength(1)
    expect((await projects!.listProjects())[0]?.name).toBe('FAKE')
  })

  it('forge.worktrees：fake 注入后 getWorktreeDir 随 fake 变化', () => {
    const worktrees = portOf(
      {
        worktrees: () => ({
          ...standaloneWorktreeService(),
          getWorktreeDir: () => 'Z:/custom-wt',
        }),
      },
      'forge.worktrees',
    )
    expect(worktrees!.getWorktreeDir('Z:/proj')).toBe('Z:/custom-wt')
  })

  it('forge.projectResolution：fake 注入后 resolveProject 随 fake 变化', async () => {
    const resolution = portOf(
      {
        projectResolution: () => ({
          resolveProject: async () => ({
            projectId: 'p-1',
            projectRoot: 'Z:/proj',
            isGit: true,
          }),
          getWorktreeDir: () => 'Z:/proj/.forge/worktrees',
        }),
      },
      'forge.projectResolution',
    )
    await expect(
      resolution!.resolveProject('Z:/proj/sub'),
    ).resolves.toMatchObject({ projectId: 'p-1' })
  })

  it('forge.bugs：fake 注入后 listBugs 随 fake 变化', async () => {
    const bugs = portOf(
      {
        bugs: () => ({
          registerBug: async () => {
            throw new Error('unused')
          },
          resolveBug: async () => {
            throw new Error('unused')
          },
          listBugs: async () => [
            {
              bugId: 'b-1',
              summary: 'fake',
              bugDesc: 'fake',
              triggerDesc: 'fake',
              expected: 'fake',
              actual: 'fake',
              bugStatus: 'open',
              reporter: 't',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          ],
          getBug: async () => {
            throw new Error('unused')
          },
          updateBug: async () => {
            throw new Error('unused')
          },
          aggregateByErrorType: async () => [],
          bugWorkbenchPage: async () => ({
            total: 0,
            unfilteredTotal: 0,
            rows: [],
            sourceOptions: [],
            stats: {
              recurrenceChains: [],
              pending: {
                unclosed: 0,
                open: 0,
                unresolved: 0,
                recurrenceUnclosed: 0,
              },
              errorTypes: [],
            },
          }),
        }),
      },
      'forge.bugs',
    )
    await expect(bugs!.listBugs({ projectId: 'p' })).resolves.toHaveLength(1)
  })

  it('forge.dirFacts：fake 注入后 listAnchors 随 fake 变化', async () => {
    const dirFacts = portOf(
      {
        dirFacts: () => ({
          listAnchors: async () => [
            {
              dirKey: 'task_loop.task_dir',
              dir: 'Z:/logs',
              description: 'fake',
            },
          ],
          resolveDestination: async () => 'Z:/logs/x',
          audit: () => ({
            missingPartitions: [],
            misplacedDirs: [],
            strayFiles: [],
          }),
        }),
      },
      'forge.dirFacts',
    )
    await expect(dirFacts!.listAnchors('p')).resolves.toHaveLength(1)
  })
})

describe('常驻工厂缺席 / 劣形 → 退兜底（查询应答该键 = 兜底端口而非缺席）', () => {
  it('常驻工厂缺席 → 退兜底（worktrees 兜底 = 独立模式语义）', async () => {
    const worktrees = portOf({}, 'forge.worktrees')
    await expect(
      worktrees!.list(listRequest).then((r) => r.entries),
    ).resolves.toEqual([])
    await expect(worktrees!.resolveProject('Z:/any')).resolves.toBeNull()
    expect(worktrees!.getWorktreeDir('Z:/p')).toBe('Z:/p/.forge/worktrees')
  })

  it('常驻工厂产出 undefined / 非对象 → 退兜底', async () => {
    const undefinedCase = portOf(
      { worktrees: (): undefined => undefined },
      'forge.worktrees',
    )
    await expect(
      undefinedCase!.list(listRequest).then((r) => r.entries),
    ).resolves.toEqual([])
    const numberCase = portOf(
      {
        worktrees: () => JSON.parse('42'),
      },
      'forge.worktrees',
    )
    await expect(
      numberCase!.list(listRequest).then((r) => r.entries),
    ).resolves.toEqual([])
  })

  it('常驻工厂实例化抛错 → 退兜底', async () => {
    const worktrees = portOf(
      {
        worktrees: (): WorktreeServicePort => {
          throw new Error('boom')
        },
      },
      'forge.worktrees',
    )
    await expect(
      worktrees!.list(listRequest).then((r) => r.entries),
    ).resolves.toEqual([])
  })

  it('劣形降级 → onDiag warn 留痕（含 seam key 与 cause）', async () => {
    const lines: string[] = []
    portOf(
      {
        projects: (): ProjectsServicePort => {
          throw new Error('factory boom')
        },
        onDiag: (line) => lines.push(line),
      },
      'forge.projects',
    )
    const joined = lines.join('\n')
    expect(joined).toContain('forge.projects')
    expect(joined).toContain('factory boom')
  })

  it('dirFacts 兜底缺位（missingDirFacts 拒绝工厂）→ 快照该键缺席（undefined）+ 诊断留痕', () => {
    const lines: string[] = []
    const snapshot = resolveProjectSeamProviders({
      onDiag: (line) => lines.push(line),
    }).ports()
    expect(snapshot[PROJECT_SEAM_KEYS.dirFacts]).toBeUndefined()
    expect(snapshot[PROJECT_SEAM_KEYS.projects]).toBeInstanceOf(Object)
    expect(lines.join('\n')).toContain('forge.dirFacts')
  })
})

describe('覆写位（装配期择优）', () => {
  it('覆写在场 → ports() 取覆写 provider；劣形覆写（原始值）→ 退兜底', () => {
    const override: WorktreeServicePort = {
      ...standaloneWorktreeService(),
      getWorktreeDir: () => 'Z:/override-wt',
    }
    expect(
      portOf(
        { overrides: { worktrees: override } },
        'forge.worktrees',
      )!.getWorktreeDir('Z:/p'),
    ).toBe('Z:/override-wt')
    expect(
      portOf(
        {
          overrides: { worktrees: JSON.parse('42') },
        },
        'forge.worktrees',
      )!.getWorktreeDir('Z:/p'),
    ).toBe('Z:/p/.forge/worktrees')
  })

  it('ports() 每次现调 provider 工厂（检测永不缓存——AGENTS 1.6）', () => {
    const { ports } = resolveProjectSeamProviders({
      projects: () => ({ ...stubProjectsService() }),
    })
    const first = ports()[PROJECT_SEAM_KEYS.projects]
    const second = ports()[PROJECT_SEAM_KEYS.projects]
    expect(first).not.toBe(second)
  })
})

describe('兜底 provider 语义（独立模式面——查询应答真源）', () => {
  it('projects 兜底：listProjects 恒空、register 拒不可用', async () => {
    const stub = stubProjectsService()
    const registerInput: RegisterProjectInput = {
      workspaceDir: 'Z:/p',
      name: 'p',
      forgeDir: 'Z:/p/.forge',
    }
    await expect(stub.listProjects()).resolves.toEqual([])
    await expect(stub.registerProject(registerInput)).rejects.toThrow(
      'unavailable',
    )
  })

  it('worktrees 兜底：list 恒零 / resolve 恒空集 / seal 恒未封存', async () => {
    const stub = standaloneWorktreeService()
    const resolveRequest: WorktreeResolveRequest = { paths: ['Z:/p'] }
    const sealRequest: WorktreeSealRequest = { sessionId: 's1' }
    const list = await stub.list(listRequest)
    expect(list.entries).toEqual([])
    expect(list.isGit).toBe(false)
    await expect(stub.resolve(resolveRequest)).resolves.toEqual({
      resolved: [],
    })
    const seal = await stub.seal(sealRequest)
    expect(seal.sealed).toBe(false)
  })

  it('bugs 兜底：register 拒不可用、list 恒空', async () => {
    const stub = stubBugsService()
    const registerInput: RegisterBugInput = {
      projectId: 'p',
      summary: 'unused',
      bugDesc: 'unused',
      triggerDesc: 'unused',
      expected: 'unused',
      actual: 'unused',
    }
    await expect(stub.listBugs({ projectId: 'p' })).resolves.toEqual([])
    await expect(stub.registerBug(registerInput)).rejects.toThrow('unavailable')
  })
})

// ports() 快照形状契约（lib 契约单源对账锚）：五键与 PROJECT_SEAM_KEYS 同值（键名
// 对账正本 = lib/api plugin-contracts 单源——快照键字面量禁散落，本断言钉住）。
describe('五缝快照键名对账（PROJECT_SEAM_KEYS 同值）', () => {
  it('空 deps 快照五键齐全（dirFacts 兜底缺位除外）且键名与单源常量一致', () => {
    const emptyDirFacts: DirFactsPort = {
      listAnchors: async () => [],
      resolveDestination: async () => {
        throw new Error('unused')
      },
      audit: () => ({
        missingPartitions: [],
        misplacedDirs: [],
        strayFiles: [],
      }),
    }
    const snapshot = resolveProjectSeamProviders({
      dirFacts: () => emptyDirFacts,
    }).ports()
    expect(Object.keys(snapshot).sort()).toEqual(
      Object.values(PROJECT_SEAM_KEYS).slice().sort(),
    )
  })
})
