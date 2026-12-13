// bug 5a9568c8 RED/GREEN 锚：缓存诊断接类型化发射面（两条生产装配路径）。
// 用例纪律：一律经生产装配入口驱动（projectPlugin 常驻路径 / assembleProjectHostSide
// 宿主侧路径经 gitWorktree 能力服务携带发射面），不在测试里手工注入 debugDiag/warn
// 充当生产路径；反例下（任一处接线拆除）对应用例必须红。
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { assembleProjectHostSide } from '../assembly/host-side.js'
import { PROJECT_SEAM_KEYS } from '../assembly/seams.js'
import type { ProjectPortsSnapshot } from '@dsh-forge/lib-api/plugin-events'
import {
  FORGE_PROJECT_PORTS_QUERY,
  type PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import { type DiagEventPayload } from '@dsh-forge/lib-diag'
import { createDefaultExtensionPoints } from './extension-points.js'
import projectPlugin from '../index.js'
import type { ProjectAssemblyCtx } from '../../tests/support/assembly-ctx.js'
import type { GitWorktreeServiceFace } from './index.js'
import type { WorktreeIdentityAssembly } from '../assembly/worktree-identity.js'

type QueryHandler = Parameters<PluginEventOn>[1]

const run = promisify(execFile)

let ROOT: string
let REPO: string
let WTA: string // 常驻路径用例删的树
let WTB: string // 宿主侧路径用例删的树

const git = async (cwd: string, args: string[]): Promise<void> => {
  await run('git', args, {
    cwd,
    env: { ...process.env, GIT_CONFIG_GLOBAL: 'C:\\nonexistent' },
  })
}

beforeAll(async () => {
  ROOT = mkdtempSync(join(tmpdir(), 'cache-diag-wiring-'))
  REPO = join(ROOT, 'repo')
  WTA = join(ROOT, 'wt-a')
  WTB = join(ROOT, 'wt-b')
  mkdirSync(REPO, { recursive: true })
  await git(REPO, ['init', '-b', 'main'])
  writeFileSync(join(REPO, 'a.txt'), 'a\n')
  await git(REPO, ['add', '.'])
  await git(REPO, [
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@x',
    'commit',
    '-m',
    'init',
  ])
  await git(REPO, ['worktree', 'add', '-b', 'feat/a', WTA])
  await git(REPO, ['worktree', 'add', '-b', 'feat/b', WTB])
}, 60_000)

afterAll(() => {
  try {
    rmSync(ROOT, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    })
  } catch {
    // 清理 EPERM 为本机环境慢性问题（同其它 git fixture 口径），不反噬用例结论
  }
})

interface WiringEvent {
  event: string
  level?: string
  message?: string
}

type WiringProvided = WorktreeIdentityAssembly | GitWorktreeServiceFace

/** typed emit 收集器 + reflect 缝 + workspaceRegistry 具名服务的装配态 ctx；
 *  on 捕获 project-ports-query 查询监听（M2 五缝消费面）。 */
function wiringCtx(): {
  ctx: ProjectAssemblyCtx
  portsOf: () => ProjectPortsSnapshot
  events: WiringEvent[]
} {
  const events: WiringEvent[] = []
  const provided = new Map<string, WiringProvided>()
  const queryListeners: QueryHandler[] = []
  const registry = new Map<
    string,
    { id: string; path: string; title: string }
  >()
  let seq = 0
  const provide = (name: string, value?: WiringProvided): void => {
    if (value !== undefined) provided.set(name, value)
  }
  const on: PluginEventOn = (event, handler) => {
    if (event === FORGE_PROJECT_PORTS_QUERY) queryListeners.push(handler)
    return () => undefined
  }
  const ctx: ProjectAssemblyCtx = Object.assign({} as ProjectAssemblyCtx, {
    emit: (event: string, payload: DiagEventPayload) => {
      events.push({ event, ...payload })
    },
    workspaceRegistry: {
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
    },
    reflect: {
      provide,
      get: (name: string) => provided.get(name),
    },
    // 官方 provide 面 + ctx.get 混入面（gitWorktree 能力/identity 自注入共消费，与 reflect 缝共存储）
    provide,
    // 官方 ctx.get 混入面（typed 服务现查——dshHomePath/gitWorktree 能力取法同形）
    get: (name: string) => provided.get(name),
    on,
  })
  return {
    ctx,
    events,
    portsOf: () => {
      const handler = queryListeners.at(-1)
      if (handler === undefined)
        throw new Error('project-ports-query 监听未挂接')
      return handler({}) as ProjectPortsSnapshot
    },
  }
}

const waitCapability = async (ctx: ProjectAssemblyCtx): Promise<void> => {
  const deadline = Date.now() + 15_000
  for (;;) {
    const cap = ctx.reflect.get('gitWorktree')
    if (cap !== undefined) return
    if (Date.now() > deadline)
      throw new Error(
        'gitWorktree 能力服务 15s 未 provide（git 在场性探测未收口）',
      )
    await new Promise((r) => setTimeout(r, 100))
  }
}

describe('缓存诊断接类型化发射面（bug 5a9568c8——生产装配入口）', () => {
  it('常驻路径：projectPlugin 生产缺省装配 → 命中经 emit level=debug、删树失效经 emit level=info', async () => {
    const home = mkdtempSync(join(tmpdir(), 'cache-diag-wiring-home-'))
    const previousDshHome = process.env.DSH_HOME
    process.env.DSH_HOME = home
    const consoleWarn = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined)
    const consoleInfo = vi
      .spyOn(console, 'info')
      .mockImplementation(() => undefined)
    const { ctx, events, portsOf } = wiringCtx()
    const dispose = projectPlugin(ctx, {})
    try {
      await waitCapability(ctx)
      const projects = portsOf()[PROJECT_SEAM_KEYS.projects]!
      await projects.registerProject({
        workspaceDir: REPO,
        name: 'cache-diag',
        forgeDir: join(REPO, '.forge', 'docs'),
      })
      const worktrees = portsOf()[PROJECT_SEAM_KEYS.worktrees]!
      // 命中：首读填充（fs.watch 挂接初期的失效事件在此窗口沉降），其后读取命中 → debug 级 typed 事件
      await worktrees.list({ projectRoot: REPO })
      const debugHit = await (async (): Promise<WiringEvent | undefined> => {
        const deadline = Date.now() + 5_000
        for (;;) {
          const hit = events.find(
            (e) =>
              e.event === 'worktree-cache' &&
              e.level === 'debug' &&
              String(e.message).includes('worktree-list-cache-hit'),
          )
          if (hit !== undefined) return hit
          await new Promise((r) => setTimeout(r, 200))
          await worktrees.list({ projectRoot: REPO })
          if (Date.now() > deadline) {
            return events.find(
              (e) =>
                e.event === 'worktree-cache' &&
                e.level === 'debug' &&
                String(e.message).includes('worktree-list-cache-hit'),
            )
          }
        }
      })()
      expect(
        debugHit,
        '缓存命中必须经类型化发射面（ctx.emit）以 debug 级输出（event=worktree-cache）',
      ).toMatchObject({ event: 'worktree-cache', level: 'debug' })
      // 失效：真实删树走唯一失效出口 → info 级 typed 事件
      await worktrees.delete({ projectRoot: REPO, path: WTA })
      const infoInvalidate = events.find(
        (e) =>
          e.event === 'worktree-cache' &&
          e.level === 'info' &&
          String(e.message).includes('worktree-list-cache-invalidate'),
      )
      expect(
        infoInvalidate,
        '缓存失效必须经类型化发射面以 info 级输出（不落 warn/console）',
      ).toMatchObject({ event: 'worktree-cache', level: 'info' })
      // 不直落 console：缓存诊断行不得出现在 console 兜底
      const consoleHit = [
        ...consoleWarn.mock.calls,
        ...consoleInfo.mock.calls,
      ].some((c) => String(c[0]).includes('worktree-list-cache'))
      expect(consoleHit, '缓存诊断不得直落 console（emit 在场时）').toBe(false)
    } finally {
      dispose()
      if (previousDshHome === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = previousDshHome
      consoleWarn.mockRestore()
      consoleInfo.mockRestore()
      try {
        rmSync(home, { recursive: true, force: true })
      } catch {
        // db 句柄锁文件（Windows）——留盘不判失败
      }
    }
  })

  it('宿主侧路径：assembleProjectHostSide 经 gitWorktree 能力服务携带发射面 → 命中 debug、删树失效 info', async () => {
    const debugLines: string[] = []
    const infoLines: string[] = []
    const capability = {
      getExtensionPoints: () =>
        createDefaultExtensionPoints({
          resolveProject: async (cwd: string) => ({
            projectId: 'p-host',
            projectRoot: cwd,
            isGit: true,
          }),
        }),
      debugDiag: (line: string) => debugLines.push(line),
      infoDiag: (line: string) => infoLines.push(line),
    }
    const ctx = {
      gitWorktree: capability,
      get: () => undefined,
      reflect: { provide: () => undefined },
      on: () => () => {},
      emit: () => {},
      workspaceRegistry: {
        create: () => {
          throw new Error('workspaceRegistry 未在本用例消费')
        },
        resolveByPath: async () => {
          throw new Error('workspaceRegistry 未在本用例消费')
        },
      },
    }
    const deps = {
      diag: () => {},
      bindWarnDiag: () => {},
      failOpenWarn: () => {},
      createDiag: () => {},
      bindDiag: () => {},
      bindDriftDiag: () => {},
    }
    const consoleWarn = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined)
    const consoleInfo = vi
      .spyOn(console, 'info')
      .mockImplementation(() => undefined)
    try {
      const assembled = assembleProjectHostSide(ctx, deps)
      const service = assembled.service
      if (service === undefined) throw new Error('宿主侧桥服务未装配')
      await service.list({ projectRoot: REPO })
      await service.list({ projectRoot: REPO })
      expect(
        debugLines.some((l) => l.includes('worktree-list-cache-hit')),
        '宿主侧路径缓存命中必须经能力服务携带的 debug 发射面输出（反例：拆接线即红）',
      ).toBe(true)
      await service.remove({ projectRoot: REPO, path: WTB })
      expect(
        infoLines.some((l) => l.includes('worktree-list-cache-invalidate')),
        '宿主侧路径缓存失效必须经能力服务携带的 info 发射面输出（不落 warn）',
      ).toBe(true)
      const consoleHit = [
        ...consoleWarn.mock.calls,
        ...consoleInfo.mock.calls,
      ].some((c) => String(c[0]).includes('worktree-list-cache'))
      expect(consoleHit, '缓存诊断不得直落 console').toBe(false)
    } finally {
      consoleWarn.mockRestore()
      consoleInfo.mockRestore()
    }
  })
})
