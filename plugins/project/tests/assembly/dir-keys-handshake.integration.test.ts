// dirKeys 握手贯通（任务 13——test-strategy §2 事件 6/7/8 消费侧 project 半）：
// 真实 cordis Context 上装四个真实声明方插件（spec/task-loop/knowledge/expert-squad）+
// 真实 project 消费方，两种装载顺序各一用例 + 卸载撤回用例（fiber 句柄真实卸载）。
//   ③ 卸载撤回：dispose spec fiber（卸载函数真实执行广播 withdrawn）→ 目录事实不含
//      spec.*；重载 spec → 条目恢复（撤回-重载闭环）。
// 观察面 = 官方 tools 缝注册的 forge_dirs 工具真实 execute（projectId 经 own db main 行
// 直配——种入项目行；目录清单 = 声明表 + 基座/project 合并注册表解析产物）。
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { agentSession } from '../support/agent-session.js'
import projectPlugin from '../../host/index.js'
import { openProjectsDomainDb } from '../../host/assembly/projects-port.js'
import specPlugin from '../../../spec/host/index.js'
import taskLoopPlugin from '../../../task-loop/host/index.js'
import { TASK_LOOP_DIR_ENTRIES } from '../../../task-loop/host/forge-dir-entries.js'
import knowledgePlugin, {
  KNOWLEDGE_DIR_ENTRIES,
} from '../../../knowledge/host/index.js'
import expertSquadPlugin, {
  DIR_KEYS_DECLARER,
  EXPERT_SQUAD_DIR_ENTRIES,
} from '../../../expert-squad/host/index.js'
import type { Context as CordisContext } from '@deepseek-ai/cordis'

// worker spawn 替身（模块级 mock——进程外装配面；防 task-loop 全插件装配拉真 spawn）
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
})

function tmpRoot(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `dirkeys-hs-${label}-`))
  tempRoots.push(dir)
  return dir
}

/** git init 的被测工作区（forge_dirs projectId 直配 main 行 wsPath 用） */
function initGitWs(label: string): string {
  const ws = tmpRoot(label)
  const git = (args: string[], cwd: string) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' })
  git(['init', '-b', 'main'], ws)
  git(['config', 'user.email', 't@t'], ws)
  git(['config', 'user.name', 't'], ws)
  mkdirSync(join(ws, '.forge', 'specs', 'alpha'), { recursive: true })
  writeFileSync(
    join(ws, '.forge', 'specs', 'alpha', 'spec.md'),
    '# s\n',
    'utf8',
  )
  git(['add', '.'], ws)
  git(['commit', '-m', 'init'], ws)
  return ws
}

interface ToolDef {
  readonly name: string
  execute(
    args: Record<string, never>,
    env: { agent: { session: { id: string; header?: { cwd?: string } } } },
  ): Promise<ForgeDirsOutput>
}

interface ForgeDirsOutput {
  readonly paths: readonly { readonly dirKey: string }[]
}

interface FiberDispose {
  dispose(): Promise<void> | void
}

/** 声明方清单（键 = 观察断言的目录键全集——四声明方 + 基座 + project 内置） */
const DECLARED_KEYS = [
  'spec.dir',
  'spec.dossier_dir',
  'task_loop.runtime_dir',
  'task_loop.task_dir',
  'knowledge.root',
  'knowledge.global',
  'expert_squad.experts',
]

/** 真实 cordis Context 组合装配（mountBoth 配方——官方缝假体只注官方服务） */
async function mount(order: 'declarers-first' | 'consumer-first'): Promise<{
  ws: string
  forgeDirs: ToolDef
  dispose: () => Promise<void>
  specFiber: FiberDispose
  remountSpec: () => Promise<void>
}> {
  const ws = initGitWs(order)
  const home = tmpRoot(`${order}-home`)
  const specHome = tmpRoot(`${order}-spec-home`)
  const loopHome = tmpRoot(`${order}-loop-home`)
  const knHome = tmpRoot(`${order}-kn-home`)
  // project.db 种入（装配前——main 行 wsPath 直配 forge_dirs projectId 解析）
  mkdirSync(join(home, 'forge', 'db', 'project'), { recursive: true })
  const seeded = openProjectsDomainDb(home)
  const now = new Date().toISOString()
  seeded.repos.projects.insert({
    id: 'p-1',
    projectKey: 'proj-key',
    title: 'hs',
    forgeDir: join(ws, '.forge'),
    forgeDirExternal: false,
    worktreeDir: '',
    sortOrder: null,
    archived: false,
    createdAt: now,
    updatedAt: now,
  })
  seeded.repos.workspaces.insert({
    id: null,
    projectId: 'p-1',
    workspaceId: 'ws-1',
    wsPath: ws,
    memberRole: 'main',
    boundAt: now,
    createdAt: now,
  })
  seeded.db.close()
  const cordisUrl = pathToFileURL(
    resolve('./plugins/spec/node_modules/@deepseek-ai/cordis/lib/index.js'),
  )
  const { Context } = (await import(cordisUrl.href)) as {
    Context: new () => CordisContext
  }
  const rootCtx = new Context()
  const registered: ToolDef[] = []
  // 官方注入缝假体（六插件 inject 名单并集——tools/systemPrompt/workspaceRegistry/
  // sessionProjections/agents/webServer/connection/subagents/skills/agentPresets/commands）
  rootCtx.reflect.provide('tools', {
    register: (definition: ToolDef) => {
      registered.push(definition)
      return () => {
        const at = registered.indexOf(definition)
        if (at >= 0) registered.splice(at, 1)
      }
    },
    get: (name: string) => registered.find((d) => d.name === name),
  })
  rootCtx.reflect.provide('systemPrompt', { section: () => [] })
  rootCtx.reflect.provide('workspaceRegistry', {})
  rootCtx.reflect.provide('sessionProjections', {
    register: async () => ({
      stateOf: () => ({ chainId: null, slugs: [], done: [], open: false }),
    }),
  })
  rootCtx.reflect.provide('agents', {})
  rootCtx.reflect.provide('connection', { fetch: { register: () => {} } })
  rootCtx.reflect.provide('subagents', {})
  rootCtx.reflect.provide('skills', {})
  rootCtx.reflect.provide('agentPresets', {})
  rootCtx.reflect.provide('commands', {
    layers: {},
    register(this: { layers?: Record<string, never> }) {
      if (this.layers === undefined) throw new TypeError('receiver lost')
      return () => {}
    },
  })
  const specConfig = {
    home: join(specHome, 'home'),
    dbFile: join(specHome, 'spec.db'),
  }
  // spec 装配入口函数形 cast（spec service-lifecycle.integration 同先例——cordis plugin
  // 重载解析对装饰器降级函数形态取 vararg 分支）
  const specPluginEntry = specPlugin as (
    ctx: CordisContext,
    config: Parameters<typeof specPlugin>[1],
  ) => () => void
  const specFiberUnknown = rootCtx.plugin(specPluginEntry, specConfig)
  const loopFiber = rootCtx.plugin(
    taskLoopPlugin as (
      ctx: CordisContext,
      config?: Parameters<typeof taskLoopPlugin>[1],
    ) => () => void,
    {
      home: loopHome,
      dbFile: ':memory:',
    },
  )
  const knFiber = rootCtx.plugin(knowledgePlugin, {
    dbFile: join(knHome, 'knowledge.db'),
  })
  const esFiber = rootCtx.plugin(expertSquadPlugin, {
    name: 'expert-squad',
  })
  const declarerFibers = [specFiberUnknown, loopFiber, knFiber, esFiber]
  const projectConfig = { home, forgeHome: join(home, 'forge') }
  const projectFiber =
    order === 'declarers-first'
      ? null
      : rootCtx.plugin(projectPlugin, projectConfig)
  await Promise.all([
    ...declarerFibers,
    ...(projectFiber ? [projectFiber] : []),
  ])
  const consumerFiber =
    order === 'declarers-first'
      ? rootCtx.plugin(projectPlugin, projectConfig)
      : projectFiber
  if (order === 'declarers-first') await consumerFiber
  await new Promise((r) => setTimeout(r, 0))
  const forgeDirs = registered.find((d) => d.name === 'forge_dirs')
  if (forgeDirs === undefined)
    throw new Error('expected forge_dirs tool registered')
  return {
    ws,
    forgeDirs,
    dispose: async () => {
      await (rootCtx as { dispose?: () => Promise<void> }).dispose?.()
    },
    specFiber: specFiberUnknown as FiberDispose,
    remountSpec: async () => {
      const fiber = rootCtx.plugin(specPluginEntry, specConfig)
      await fiber
      await new Promise((r) => setTimeout(r, 0))
    },
  }
}

/** forge_dirs 全量清单（真实 execute——projectId 直配种入 main 行） */
async function listDirs(forgeDirs: ToolDef, ws: string): Promise<string[]> {
  const value = await forgeDirs.execute({}, { agent: agentSession(ws, 's-1') })
  return value.paths.map((p) => p.dirKey)
}

describe('dirKeys 握手贯通（project 消费侧——M2 任务 13）', () => {
  it('顺序 A（声明方先装）：声明广播落声明表，forge_dirs 拿到全部四声明方条目', async () => {
    const hs = await mount('declarers-first')
    try {
      const keys = await listDirs(hs.forgeDirs, hs.ws)
      for (const key of DECLARED_KEYS) {
        expect(keys, `声明方条目 ${key} 应在目录事实内`).toContain(key)
      }
    } finally {
      await hs.dispose()
    }
  })

  it('顺序 B（消费方先装）：project 启动 request 广播 → 声明方补发，同样拿全', async () => {
    const hs = await mount('consumer-first')
    try {
      const keys = await listDirs(hs.forgeDirs, hs.ws)
      for (const key of DECLARED_KEYS) {
        expect(keys, `声明方条目 ${key} 应在目录事实内`).toContain(key)
      }
    } finally {
      await hs.dispose()
    }
  })

  it('卸载撤回：dispose spec fiber → 目录事实不含 spec.*；重载 → 条目恢复', async () => {
    const hs = await mount('declarers-first')
    try {
      expect(await listDirs(hs.forgeDirs, hs.ws)).toContain('spec.dir')
      // 真实卸载：fiber.dispose() 执行声明方卸载函数 → withdrawn 广播 → 声明表删行
      await hs.specFiber.dispose()
      await new Promise((r) => setTimeout(r, 0))
      const after = await listDirs(hs.forgeDirs, hs.ws)
      expect(after).not.toContain('spec.dir')
      expect(after).not.toContain('spec.dossier_dir')
      // 撤回-重载闭环：重载 spec → declared 重播 → 条目恢复
      await hs.remountSpec()
      const restored = await listDirs(hs.forgeDirs, hs.ws)
      expect(restored).toContain('spec.dir')
      // 其余声明方条目不受牵连
      expect(restored).toContain('knowledge.root')
      expect(restored).toContain('expert_squad.experts')
    } finally {
      await hs.dispose()
    }
  })
})

// 显式引用（条目对象形状由各声明方广播携带——此处仅供类型对账）
void TASK_LOOP_DIR_ENTRIES
void KNOWLEDGE_DIR_ENTRIES
void EXPERT_SQUAD_DIR_ENTRIES
void DIR_KEYS_DECLARER
