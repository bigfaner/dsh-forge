// bug be41552e RED 锚：forge.projectResolution 缝常驻工厂接线（装配级）。
// 缝此前无常驻工厂 → resolveProvider 恒退兜底（resolveProject 恒 null）；worktree 归属实现
// （createWorktreeIdentity）只以 forgeWorktreeIdentity 服务缝 provide 给 worktrees 域，从未
// 接到本缝——消费本缝的提示段目录事实（forge:tenets / forge:doc-style / forge:spec-state）在
// worktree 会话里判「工作区未归属项目」退相对根记法，主检出会话 isGit 恒 false（git 句不出）。
// 本测试经插件装配（非 fake 缝）钉住：worktree cwd 与主检出 cwd 均归拢到主项目行且 isGit=true。
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { PROJECT_SEAM_KEYS } from './assembly/seams.js'
import type { ProjectPortsSnapshot } from '@dsh-forge/lib-api/plugin-events'
import { FORGE_PROJECT_PORTS_QUERY } from '@dsh-forge/lib-api/plugin-events'
import projectPlugin from './index.js'

/** cordis inject 门守卫代理 ctx（index.fix8-assembly.test.ts 同构——reflect 面直通；
 *  on 捕获 project-ports-query 查询监听，M2 五缝消费面） */
function gateCtx(services: Record<string, unknown>): {
  ctx: Record<string, unknown>
  portsOf: () => ProjectPortsSnapshot
} {
  const provided = new Map<string, unknown>()
  const queryListeners: ((payload: unknown) => unknown)[] = []
  const target: Record<string, unknown> = { ...services, reflect: undefined }
  const ctx: Record<string, unknown> = new Proxy(target, {
    get(t, prop, receiver) {
      if (prop === 'provide') {
        return (name: string, value?: unknown) => {
          provided.set(name, value)
        }
      }
      if (prop === 'reflect') {
        return {
          provide: (name: string, value?: unknown) => {
            provided.set(name, value)
          },
          get: (name: string) => provided.get(name),
        }
      }
      if (prop === 'on') {
        return (event: string, listener: (payload: unknown) => unknown) => {
          if (event === FORGE_PROJECT_PORTS_QUERY) queryListeners.push(listener)
          return () => undefined
        }
      }
      if (
        typeof prop === 'string' &&
        !(projectPlugin.inject as readonly string[]).includes(prop)
      ) {
        return undefined
      }
      return Reflect.get(t, prop, receiver)
    },
  })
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

/** 真 git 仓 fixture（unborn HEAD 不可用——首提交） */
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
  writeFileSync(join(root, 'README.md'), 'fixture\n', 'utf8')
  execFileSync('git', ['-C', root, 'add', '.'], { stdio: 'ignore' })
  execFileSync('git', ['-C', root, 'commit', '-m', 'init'], { stdio: 'ignore' })
  return root
}

describe('be41552e forge.projectResolution 缝常驻工厂（装配级接线）', () => {
  const home = mkdtempSync(join(tmpdir(), 'be41552e-'))
  afterAll(() => {
    try {
      rmSync(home, { recursive: true, force: true })
    } catch {
      // db 句柄 Windows 锁文件——临时目录留盘不判失败
    }
  })

  it(
    'worktree cwd 与主检出 cwd 经缝归拢到主项目行，isGit=true',
    { timeout: 60_000 },
    async () => {
      process.env.DSH_HOME = home
      const repo = realGitRepo(home, 'repo-main')
      const wt = join(home, 'repo-wt')
      execFileSync(
        'git',
        ['-C', repo, 'worktree', 'add', '-b', 'wt-branch', wt, 'main'],
        { stdio: 'ignore' },
      )
      const { ctx, portsOf } = gateCtx({
        workspaceRegistry: {
          list: async () => [],
          get: async () => undefined,
          create: async (path: string) => ({ id: 'ws-1', path, title: path }),
          delete: async () => {},
          resolveByPath: async () => undefined,
        },
      })
      const dispose = projectPlugin(ctx as never, {})
      try {
        const projects = portsOf()[PROJECT_SEAM_KEYS.projects]!
        const registered = await projects.registerProject({
          workspaceDir: repo,
          name: 'repo-main',
          forgeDir: join(repo, '.forge', 'docs'),
        })
        const resolution = portsOf()[PROJECT_SEAM_KEYS.projectResolution]
        expect(
          resolution,
          '归属缝端口在快照内（直调 identity 装配产物）',
        ).toBeDefined()
        await expect(resolution!.resolveProject(wt)).resolves.toMatchObject({
          projectId: registered.projectId,
          isGit: true,
        })
        await expect(resolution!.resolveProject(repo)).resolves.toMatchObject({
          projectId: registered.projectId,
          isGit: true,
        })
      } finally {
        dispose()
        execFileSync('git', ['-C', repo, 'worktree', 'remove', '--force', wt], {
          stdio: 'ignore',
        })
      }
    },
  )
})
