// 去 core 委托集成测试（plugin-core-projects-delegation-retirement Goal 1 AC2/AC3/AC1）：
//   core forgeProjects 服务键在场（宿主集成态形状复现——integratedCtx reflect.get 可读）
//   下，host 半 projects/identity 数据源单源插件自有库（真实 SQLite——{DSH_HOME} project.db），
//   core 服务桩零调用（投毒桩：任何动词触达即红）。旧形态（bug 33aec906 家族，core 委托
//   RED 锚）已退役——本文件翻转为「core 在场仍走自有库」绿锚。
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { OfficialRegistryFace } from './projects/registry-adapter.js'
import { PROJECT_SEAM_KEYS } from './assembly/seams.js'
import type { ProjectPortsSnapshot } from '@dsh-forge/lib-api/plugin-events'
import { FORGE_PROJECT_PORTS_QUERY } from '@dsh-forge/lib-api/plugin-events'
import { openDomainDb } from './db/connection.js'
import projectPlugin from './index.js'

/** fake registry（同形 OfficialRegistryFace——Map 承载，fix8 同款） */
function fakeRegistry(): OfficialRegistryFace {
  const registry = new Map<
    string,
    { id: string; path: string; title: string }
  >()
  let seq = 0
  return {
    list: async () => [...registry.values()],
    get: async (id: string) => registry.get(id),
    create: async (path: string, title?: string) => {
      const found = [...registry.values()].find((w) => w.path === path)
      if (found !== undefined) return found
      const w = { id: `ws-${++seq}`, path, title: title ?? path }
      registry.set(w.id, w)
      return w
    },
    delete: async (id: string) => {
      registry.delete(id)
    },
    resolveByPath: async (path: string) =>
      [...registry.values()].find((w) => w.path === path),
  }
}

/** core forgeProjects 投毒桩（core 键在场形状 + 任何消费即留痕——零消费判据面） */
function poisonedCoreProjects(): {
  calls: string[]
  face: Record<string, () => Promise<never>>
} {
  const calls: string[] = []
  const poison =
    (verb: string): (() => Promise<never>) =>
    async (): Promise<never> => {
      calls.push(verb)
      throw new Error(
        `core forgeProjects 服务被消费：${verb}（去 core 委托退役违例）`,
      )
    }
  return {
    calls,
    face: {
      listProjects: poison('listProjects'),
      getProject: poison('getProject'),
      registerProject: poison('registerProject'),
      updateProject: poison('updateProject'),
      deleteProject: poison('deleteProject'),
      findProjectIdByWorkspace: poison('findProjectIdByWorkspace'),
    },
  }
}

/** 集成态 ctx：core forgeProjects 经 reflect.get 可读（core 键在场形状）；workspaceRegistry
 *  走 inject 声明属性访问；顶层 provide 面在场（identity 服务 provide 缝消费）；on 捕获
 *  project-ports-query 查询监听（M2 五缝消费面）。 */
function integratedCtx(services: {
  forgeProjects?: unknown
  workspaceRegistry?: OfficialRegistryFace
}): {
  ctx: Record<string, unknown>
  portsOf: () => ProjectPortsSnapshot
} {
  const provided = new Map<string, unknown>()
  const queryListeners: ((payload: unknown) => unknown)[] = []
  const provide = (name: string, value?: unknown): unknown => {
    provided.set(name, value)
    return value
  }
  const ctx: Record<string, unknown> = {
    workspaceRegistry: services.workspaceRegistry,
    provide,
    reflect: {
      provide,
      get: (name: string) =>
        name === 'forgeProjects' ? services.forgeProjects : provided.get(name),
    },
    on: (event: string, listener: (payload: unknown) => unknown) => {
      if (event === FORGE_PROJECT_PORTS_QUERY) queryListeners.push(listener)
      return () => undefined
    },
  }
  return {
    ctx,
    portsOf: () => {
      const handler = queryListeners.at(-1)
      if (handler === undefined)
        throw new Error('project-ports-query 监听未挂接')
      return handler({}) as ProjectPortsSnapshot
    },
  }
}

/** 真机 git 仓 fixture：init.defaultBranch=main + 首提交（fix8 同款） */
function realGitRepo(parent: string, name: string): string {
  const root = join(parent, name)
  execFileSync('git', ['-c', 'init.defaultBranch=main', 'init', root], {
    stdio: 'ignore',
  })
  execFileSync('git', ['-C', root, 'config', 'user.email', 'test@test'], {
    stdio: 'ignore',
  })
  execFileSync('git', ['-C', root, 'config', 'user.name', 'test'], {
    stdio: 'ignore',
  })
  const marker = join(root, 'README.md')
  writeFileSync(marker, 'fixture\n', 'utf8')
  execFileSync('git', ['-C', root, 'add', '.'], { stdio: 'ignore' })
  execFileSync('git', ['-C', root, 'commit', '-m', 'init'], { stdio: 'ignore' })
  return root
}

describe('core forgeProjects 键在场：host 半数据源单源自有库（去 core 委托）', () => {
  const home = mkdtempSync(join(tmpdir(), 'delegation-retire-'))
  const repo = realGitRepo(home, 'repo')
  const previousDshHome = process.env.DSH_HOME
  const dbFile = join(home, 'forge', 'db', 'project', 'project.db')

  const openOwnDb = () =>
    openDomainDb(home, { prefix: 'project', file: dbFile })

  /** identity 服务消费面（resolveProject 归并读窄面） */
  type ResolveFace = {
    resolveProject(cwd: string): Promise<{
      projectId: string
      projectRoot: string
      isGit: boolean
    } | null>
  }

  /** 装配（core 键在场形状）+ 注册 repo 进自有库——返回投毒桩消费记录与缝 */
  async function setupRegistered(): Promise<{
    coreCalls: string[]
    projects: { listProjects(): Promise<{ id: string }[]> }
    identity: ResolveFace | undefined
    dispose: () => void
    projectId: string
  }> {
    process.env.DSH_HOME = home
    const core = poisonedCoreProjects()
    const { ctx, portsOf } = integratedCtx({
      forgeProjects: core.face,
      workspaceRegistry: fakeRegistry(),
    })
    const dispose = projectPlugin(ctx as never, {})
    const projects = portsOf()[PROJECT_SEAM_KEYS.projects]!
    const result = await projects.registerProject({
      workspaceDir: repo,
      name: 'repo',
      forgeDir: join(repo, '.forge', 'docs'),
    })
    const identity = ctx.reflect?.get?.('forgeWorktreeIdentity') as
      | ResolveFace
      | undefined
    return {
      coreCalls: core.calls,
      projects,
      identity,
      dispose,
      projectId: result.projectId,
    }
  }

  afterAll(() => {
    if (previousDshHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousDshHome
    try {
      rmSync(home, { recursive: true, force: true })
    } catch {
      // db/git 文件句柄 Windows 锁文件——临时目录留盘不判失败
    }
  })

  it('AC2 注册写入落自有库：core 键在场 registerProject 仍落 project.db 行（core 服务零调用）', async () => {
    const { coreCalls, dispose, projectId } = await setupRegistered()
    try {
      expect(existsSync(dbFile), '自有库文件在（真实 SQLite）').toBe(true)
      const db = openOwnDb()
      try {
        const row = db.repos.projects.get(projectId)
        expect(row?.title).toBe('repo')
        expect(row?.projectKey).toBeTruthy()
        expect(db.repos.workspaces.getMain(projectId)?.wsPath).toBeTruthy()
      } finally {
        db.db.close()
      }
      expect(
        coreCalls,
        'core forgeProjects 服务零消费（投毒桩未触达）',
      ).toEqual([])
    } finally {
      dispose()
    }
  })

  it('AC3 清单读取取自自有库：projects.listProjects 投影自有库注册行（core 键在场零委托）', async () => {
    const { coreCalls, projects, dispose, projectId } = await setupRegistered()
    try {
      const list = await projects.listProjects()
      expect(
        list.some((r) => r.id === projectId),
        '清单命中自有库注册行',
      ).toBe(true)
      expect(coreCalls, '清单读取零 core 消费').toEqual([])
    } finally {
      dispose()
    }
  })

  it(
    'AC1 worktree identity 项目读取落自有库：core 键在场 resolveProject 归自有库行（isGit:true）',
    { timeout: 30_000 },
    async () => {
      const { coreCalls, identity, dispose, projectId } =
        await setupRegistered()
      try {
        expect(identity, 'identity 服务已自注入（单源 provide）').toBeDefined()
        const resolved = await identity!.resolveProject(repo)
        expect(resolved).not.toBeNull()
        expect(resolved).toMatchObject({
          projectId,
          projectRoot: repo,
          isGit: true,
        })
        expect(coreCalls, 'identity 读取零 core 消费').toEqual([])
      } finally {
        dispose()
      }
    },
  )
})
