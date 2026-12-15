// 去 core 委托集成测试（plugin-core-projects-delegation-retirement）：
//   core forgeProjects 服务键在场（宿主集成态形状复现——integratedCtx reflect.get 可读）
//   下，host 半 projects/identity 数据源单源插件自有库（真实 SQLite——{DSH_HOME} project.db），
//   core 服务桩零调用（投毒桩：任何动词触达即红）。core 委托 RED 锚已退役——
//   本文件锚定「core 在场仍走自有库」。
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { PROJECT_SEAM_KEYS } from './assembly/seams.js'
import { openDomainDb } from './db/connection.js'
import projectPlugin from './index.js'
import {
  createAssemblyCtx,
  fakeRegistry,
  type CoreProjectsFace,
} from '../tests/support/assembly-ctx.js'

/** core forgeProjects 投毒桩（core 键在场形状 + 任何消费即留痕——零消费判据面） */
function poisonedCoreProjects(): { calls: string[]; face: CoreProjectsFace } {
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
    } as CoreProjectsFace,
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
    const { ctx, portsOf, providedIdentity } = createAssemblyCtx({
      coreProjects: core.face,
      workspaceRegistry: fakeRegistry(),
      topProvide: true,
    })
    const dispose = projectPlugin(ctx, {})
    const projects = portsOf()[PROJECT_SEAM_KEYS.projects]!
    const result = await projects.registerProject({
      workspaceDir: repo,
      name: 'repo',
      forgeDir: join(repo, '.forge', 'docs'),
    })
    const identity: ResolveFace | undefined = providedIdentity()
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
        expect(row?.projectKey).toBeTypeOf('string')
        expect(db.repos.workspaces.getMain(projectId)?.wsPath).toBeTypeOf(
          'string',
        )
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
        expect(
          identity,
          'identity 服务已自注入（单源 provide）',
        ).toBeInstanceOf(Object)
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
