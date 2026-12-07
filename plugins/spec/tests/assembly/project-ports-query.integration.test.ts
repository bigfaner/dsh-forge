// project-ports-query 贯通（plugin-interaction-contract-m2 AC 2.1 spec 侧——test-strategy
// §2 事件①）：真实 cordis Context 装 spec + project 两真实插件（同 ctx、零五缝键提供），
// 走 spec 真实消费点 resolveSpecsDirOf（提示段目录锚点现查发射）→ project
// onForgeProjectPortsQuery 应答真实端口快照 → 端口方法返回真实 project 域数据：
// resolution.resolveProject 归属 + dirFacts.listAnchors 锚清单 → specs 基目录解析成值。
// M1 夹具差异：forge.projects / experts 假体行不再 provide（五缝缺席可加载由
// solo-load.integration.test.ts 承担）。
import { execFileSync, type SpawnSyncReturns } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { queryForgeProjectPorts } from '@dsh-forge/lib-api/plugin-events'
import specPlugin from '../../host/index.js'
import { resolveSpecsDirOf } from '../../host/prompt/index.js'
import projectPlugin from '../../../project/host/index.js'

// worker spawn 替身（模块级 mock——进程外装配面；本文件无循环启动用例，防真 spawn）
vi.mock('../../../task-loop/host/spawn/in-process-driver.js', () => ({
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
  const git = (args: string[], cwd: string): SpawnSyncReturns<string> =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }) as never
  git(['init', '-b', 'main'], root)
  git(['config', 'user.email', 't@t'], root)
  git(['config', 'user.name', 't'], root)
  git(['commit', '--allow-empty', '-m', 'init'], root)
  return root
}

describe('project-ports-query 贯通（spec 消费侧——真实插件同 ctx）', () => {
  it('spec 真实消费点经查询事件取端口快照，端口方法返回真实 project 域数据 → specs 基目录解析成值', async () => {
    const ws = initGitRoot('spec-ports-e2e-')
    mkdirSync(join(ws, '.forge'), { recursive: true })
    const home = mkdtempSync(join(tmpdir(), 'spec-ports-home-'))
    tempRoots.push(home)
    dshHome = process.env.DSH_HOME
    process.env.DSH_HOME = join(home, 'dsh-home')
    const specConfig = {
      home: join(home, 'home'),
      dbFile: ':memory:',
    }
    const cordisUrl = pathToFileURL(
      resolve('./plugins/spec/node_modules/@deepseek-ai/cordis/lib/index.js'),
    )
    const { Context } = (await import(cordisUrl)) as {
      Context: new () => Record<string, any>
    }
    const rootCtx = new Context()
    const registered: { name: string }[] = []
    // 宿主注入缝假体只注官方服务（跨插件键一律不提供——project 端口经查询事件应答）
    rootCtx.reflect.provide('tools', {
      register: (definition: { name: string }) => {
        registered.push(definition)
        return () => {
          const at = registered.indexOf(definition)
          if (at >= 0) registered.splice(at, 1)
        }
      },
    })
    rootCtx.reflect.provide('systemPrompt', { section: () => [] })
    // workspaceRegistry face 形态 = 官方 dsh-workspace Workspace 窄面（project
    // registerProject 经 registry list/create——空对象假体会炸注册链）
    const registry = new Map<
      string,
      { id: string; path: string; title: string }
    >()
    let seq = 0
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
    rootCtx.reflect.provide('sessionProjections', { register: () => undefined })
    rootCtx.reflect.provide('agents', {})
    await Promise.all([
      rootCtx.plugin(projectPlugin as never, {}),
      rootCtx.plugin(specPlugin as never, specConfig),
    ])
    await new Promise((r) => setTimeout(r, 0))
    // ① 端口快照经真实 serial 到达（project onForgeProjectPortsQuery 应答）
    const ports = await queryForgeProjectPorts(
      rootCtx.serial.bind(rootCtx) as never,
    )
    expect(ports).toBeDefined()
    expect(ports!['forge.projects']).toBeDefined()
    expect(ports!['forge.projectResolution']).toBeDefined()
    expect(ports!['forge.dirFacts']).toBeDefined()
    // ② 端口方法返回真实 project 域数据：登记本项目行
    const projects = ports!['forge.projects']!
    const registeredRow = await projects.registerProject({
      workspaceDir: ws,
      name: 'spec-ports',
      forgeDir: join(ws, '.forge', 'docs'),
    })
    expect(registeredRow.projectId).toBeTruthy()
    // ③ spec 真实消费点（提示段目录锚点现查）：归属 → 锚清单 → specs 基目录
    const lines: string[] = []
    const specsDir = await resolveSpecsDirOf(rootCtx, ws, (line) =>
      lines.push(line),
    )
    expect(
      specsDir,
      `resolveSpecsDirOf 未解析——诊断：\n${lines.join('\n')}`,
    ).toBe(join(ws, '.forge', 'specs'))
    await rootCtx.dispose?.()
  })
})
