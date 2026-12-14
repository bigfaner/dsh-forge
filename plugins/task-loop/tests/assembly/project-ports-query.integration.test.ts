// project-ports-query 贯通（plugin-interaction-contract-m2 AC 2.1 task-loop 侧——
// test-strategy §2 事件①）：真实 cordis Context 装 task-loop + project 两真实插件
// （同 ctx、零五缝键提供、零 experts），task-loop 消费缝（identity/键族/bugs 面）经
// forge/project-ports-query serial 现取端口快照——project onForgeProjectPortsQuery 真实
// 应答，端口方法返回真实 project 域数据（registerProject 落行 → getProject 行真值 →
// worktrees.list 真实清单）。
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  queryForgeProjectPorts,
  type ProjectPortsSnapshot,
} from '@dsh-forge/lib-api/plugin-events'
import taskLoopPlugin from '../../host/index.js'
import { serialEmitFaceOf } from '../../host/faces.js'
import { hostFaceOf } from '../support/assembly-ctx.js'
import type { Context, Plugin } from '@deepseek-ai/cordis'

/** project 插件惰性装载（变量 URL 动态 import——project/host 不入本包 tsconfig 静态
 *  程序：project 对 cordis Context 的 declare module 扩充与官方 dsh-workspace 同名属性
 *  类型冲突（TS2717），静态 import 会把冲突拉进 task-loop test-types 编译程序） */
type ProjectPlugin = Plugin.Function
const projectPluginUrl = pathToFileURL(
  resolve('./plugins/project/host/index.js'),
).href
const loadProjectPlugin = async (): Promise<ProjectPlugin> =>
  ((await import(projectPluginUrl)) as { default: ProjectPlugin }).default

// worker spawn 替身（模块级 mock——进程外装配面；本文件无循环启动用例，防真 spawn）
vi.mock('../../host/spawn/in-process-driver.js', () => ({
  createInProcessDriverSpawn: () => async () => ({
    workerSessionId: 'worker-1',
    result: Promise.resolve({
      stopReason: 'end_turn' as const,
      output: 'done',
    }),
    dispose: async () => {},
  }),
}))

const tempRoots: string[] = []
let dshHome: string | undefined

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    try {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 200,
      })
    } catch {
      // tmp 目录清理 best-effort（Windows 句柄延迟释放 EPERM 不炸测试）
    }
  }
  if (dshHome !== undefined) {
    process.env.DSH_HOME = dshHome
    dshHome = undefined
  }
})

function initGitRoot(prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix))
  tempRoots.push(root)
  const git = (args: string[], cwd: string): string =>
    execFileSync('git', args, { cwd, encoding: 'utf8' })
  git(['init', '-b', 'main'], root)
  git(['config', 'user.email', 't@t'], root)
  git(['config', 'user.name', 't'], root)
  git(['commit', '--allow-empty', '-m', 'init'], root)
  return root
}

/** 五缝端口对象形状窄面（registerProject/getProject/list——lib ports 真身结构消费） */
type ProjectsPort = ProjectPortsSnapshot['forge.projects'] & {
  registerProject(input: {
    workspaceDir: string
    name: string
    forgeDir: string
  }): Promise<{ projectId: string }>
  getProject(id: string): Promise<{ wsPath: string } | null>
}
type WorktreesPort = NonNullable<ProjectPortsSnapshot['forge.worktrees']> & {
  list(q: { projectRoot: string }): Promise<{
    entries: readonly { path: string }[]
  }>
}

describe('project-ports-query 贯通（task-loop 消费侧——真实插件同 ctx）', () => {
  it('task-loop 装载激活成功（零五缝键）；经查询事件取端口快照，端口方法返回真实 project 域数据', async () => {
    const ws = initGitRoot('tl-ports-e2e-')
    const home = mkdtempSync(join(tmpdir(), 'tl-ports-home-'))
    tempRoots.push(home)
    dshHome = process.env.DSH_HOME
    process.env.DSH_HOME = join(home, 'dsh-home')
    const cordisUrl = pathToFileURL(
      resolve('./plugins/spec/node_modules/@deepseek-ai/cordis/lib/index.js'),
    )
    const { Context } = (await import(
      cordisUrl.href
    )) as typeof import('@deepseek-ai/cordis')
    const rootCtx: Context = new Context()
    // 宿主注入缝假体只注官方服务（跨插件键一律不提供——五缝与 experts 全走降级/查询）；
    // workspaceRegistry = project inject 名单覆盖键（缺席即 cordis inject 门静默早退——假体
    // 必须覆盖名单全键；face 形态 = 官方 dsh-workspace Workspace 窄面）
    const registry = new Map<
      string,
      { id: string; path: string; title: string }
    >()
    let seq = 0
    rootCtx.reflect.provide('tools', { register: () => () => {} })
    rootCtx.reflect.provide('systemPrompt', {})
    rootCtx.reflect.provide('sessionProjections', { register: () => undefined })
    rootCtx.reflect.provide('workspaceRegistry', {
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
    })
    await Promise.all([
      rootCtx.plugin(await loadProjectPlugin(), {}),
      rootCtx.plugin(taskLoopPlugin as Plugin.Function, {
        home: join(home, 'loop-home'),
        dbFile: ':memory:',
      }),
    ])
    await new Promise((r) => setTimeout(r, 0))
    // ① 端口快照经真实 serial 到达（task-loop 消费缝同款发射面：queryForgeProjectPorts）
    const emit = serialEmitFaceOf(hostFaceOf(rootCtx))
    if (emit === undefined) throw new Error('expected ctx.serial emit face')
    const ports = await queryForgeProjectPorts(emit)
    if (ports === undefined)
      throw new Error('expected project ports snapshot received')
    for (const key of [
      'forge.projects',
      'forge.worktrees',
      'forge.projectResolution',
      'forge.bugs',
      'forge.dirFacts',
    ] as const) {
      expect(ports[key], `端口 ${key} 在快照内`).toBeDefined()
    }
    // ② 端口方法返回真实 project 域数据（identity 消费形态——registerProject 落行 →
    //    getProject 行真值 wsPath 即登记检出根）
    const projects = ports['forge.projects'] as ProjectsPort
    const registeredRow = await projects.registerProject({
      workspaceDir: ws,
      name: 'tl-ports',
      forgeDir: join(ws, '.forge', 'docs'),
    })
    expect(registeredRow.projectId).toBeTruthy()
    const row = await projects.getProject(registeredRow.projectId)
    expect(row?.wsPath).toBe(ws)
    // ③ 键族消费形态——worktrees.list 真实清单（主根检出下注册面应答，非降级假体）
    const worktrees = ports['forge.worktrees'] as WorktreesPort
    const listing = await worktrees.list({ projectRoot: ws })
    expect(Array.isArray(listing.entries)).toBe(true)
  })
})
