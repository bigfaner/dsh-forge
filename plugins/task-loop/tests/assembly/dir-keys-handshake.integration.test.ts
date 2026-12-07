// dirKeys 握手贯通（M2 任务 13——test-strategy §2 事件 6/7/8 消费侧 task-loop 半）：
// 真实 cordis Context 上装真实声明方插件（spec / knowledge）+ 真实 task-loop 消费方，
// 两种装载顺序各一用例 + 卸载撤回用例（fiber 句柄真实卸载）：
//   ① 顺序 A（声明方先装）：声明广播落 task-loop 声明表 → worker 简报锚点节含注册表
//      解析的 spec.dir；
//   ② 顺序 B（消费方先装）：task-loop 启动广播 request → 声明方补发 → 同样拿到；
//   ③ 卸载撤回：dispose spec fiber（卸载函数真实执行广播 withdrawn）→ 新 claim 的
//      persona 不含 spec.dir；重载 spec → 恢复。
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import taskLoopPlugin from '../../host/index.js'
import specPlugin from '../../../spec/host/index.js'
import knowledgePlugin from '../../../knowledge/host/index.js'

// worker spawn 替身（模块级 mock——进程外装配面；防真实 spawn）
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

// tool-family 装配捕获（取 task-loop services——claim 面消费；index-assembly 同款 mock）
const familyCapture = vi.hoisted(() => ({
  services: undefined as unknown,
}))
vi.mock('../../host/assembly/tool-family.js', async (importOriginal) => {
  const mod =
    await importOriginal<typeof import('../../host/assembly/tool-family.js')>()
  return {
    ...mod,
    assembleTaskLoopToolFamily: (
      deps: Parameters<typeof mod.assembleTaskLoopToolFamily>[0],
    ) => {
      familyCapture.services = deps.services
      return mod.assembleTaskLoopToolFamily(deps)
    },
  }
})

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
  const dir = mkdtempSync(join(tmpdir(), `dirkeys-tl-hs-${label}-`))
  tempRoots.push(dir)
  return dir
}

/** git init 的被测工作区（spec.dir 解析 = {ws}/.forge/specs/{slug}——锚点节在盘探测前置） */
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

/** 真实 cordis Context 组合装配（M1 mountBoth 配方——官方缝假体只注官方服务） */
async function mount(order: 'declarers-first' | 'consumer-first'): Promise<{
  ws: string
  claim: (sessionId: string) => Promise<string>
  dispose: () => Promise<void>
  specFiber: { dispose(): unknown }
  remountSpec: () => Promise<void>
}> {
  const ws = initGitWs(order)
  const loopHome = tmpRoot(`${order}-loop-home`)
  const specHome = tmpRoot(`${order}-spec-home`)
  const knHome = tmpRoot(`${order}-kn-home`)
  const cordisUrl = pathToFileURL(
    resolve('./plugins/spec/node_modules/@deepseek-ai/cordis/lib/index.js'),
  )
  const { Context } = (await import(cordisUrl.href)) as {
    Context: new () => Record<string, any>
  }
  const rootCtx = new Context()
  const registered: { name: string }[] = []
  // 官方注入缝假体（三插件 inject 名单并集——全为官方服务）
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
  rootCtx.reflect.provide('workspaceRegistry', {})
  rootCtx.reflect.provide('sessionProjections', {
    register: async () => ({
      stateOf: () => ({ chainId: null, slugs: [], done: [], open: false }),
    }),
  })
  rootCtx.reflect.provide('agents', {})
  rootCtx.reflect.provide('webServer', {})
  rootCtx.reflect.provide('connection', { fetch: { register: () => {} } })
  const specConfig = {
    home: join(specHome, 'home'),
    dbFile: join(specHome, 'spec.db'),
  }
  const specFiberUnknown = rootCtx.plugin(specPlugin as never, specConfig)
  const knFiber = rootCtx.plugin(knowledgePlugin as never, {
    dbFile: join(knHome, 'knowledge.db'),
  })
  const declarerFibers = [specFiberUnknown, knFiber]
  const loopConfig = {
    home: loopHome,
    dbFile: ':memory:',
    tasksHome: tmpRoot(`${order}-tasks`),
    // ws 根解析（测试侧组合根注入——生产走 project-ports 查询，本测试无 project 插件）
    resolveWsPathAsync: async () => ws,
    resolveWsPath: () => ws,
  }
  const consumerFiber =
    order === 'declarers-first'
      ? null
      : (rootCtx.plugin(taskLoopPlugin as never, loopConfig) as never)
  await Promise.all([
    ...declarerFibers,
    ...(consumerFiber ? [consumerFiber] : []),
  ])
  const loopFiberUnknown =
    order === 'declarers-first'
      ? (rootCtx.plugin(taskLoopPlugin as never, loopConfig) as never)
      : consumerFiber
  if (order === 'declarers-first') await loopFiberUnknown
  await new Promise((r) => setTimeout(r, 0))
  const services = familyCapture.services as {
    tasks: {
      addTask(input: {
        acceptanceCriteria: ['验收判据']
        projectKey: string
        slug: string
        title: string
        type: string
      }): Promise<{ localId: string }>
      claimTask(input: {
        projectKey: string
        sessionId: string
        taskRef: { slug: string; localId: string }
      }): Promise<{ persona: string }>
    }
  }
  return {
    ws,
    claim: async (sessionId: string): Promise<string> => {
      const added = await services.tasks.addTask({
        acceptanceCriteria: ['验收判据'],
        projectKey: 'proj-key',
        slug: 'alpha',
        title: 't',
        type: 'coding-feature',
      })
      const claimed = await services.tasks.claimTask({
        projectKey: 'proj-key',
        sessionId,
        taskRef: { slug: 'alpha', localId: added.localId },
      })
      return claimed.persona
    },
    dispose: async () => {
      await rootCtx.dispose?.()
    },
    specFiber: specFiberUnknown as { dispose(): unknown },
    remountSpec: async () => {
      const fiber = rootCtx.plugin(specPlugin as never, specConfig)
      await fiber
      await new Promise((r) => setTimeout(r, 0))
    },
  }
}

describe('dirKeys 握手贯通（task-loop 消费侧——M2 任务 13）', () => {
  it('顺序 A（声明方先装）：声明广播落声明表，claim persona 锚点含注册表解析 spec.dir', async () => {
    const hs = await mount('declarers-first')
    try {
      const persona = await hs.claim('s-1')
      expect(persona).toContain(join(hs.ws, '.forge', 'specs', 'alpha'))
    } finally {
      await hs.dispose()
    }
  })

  it('顺序 B（消费方先装）：task-loop 启动 request 广播 → 声明方补发，persona 同样含 spec.dir', async () => {
    const hs = await mount('consumer-first')
    try {
      const persona = await hs.claim('s-2')
      expect(persona).toContain(join(hs.ws, '.forge', 'specs', 'alpha'))
    } finally {
      await hs.dispose()
    }
  })

  it('卸载撤回：dispose spec fiber → 新 claim persona 不含 spec.dir；重载 → 恢复', async () => {
    const hs = await mount('declarers-first')
    try {
      expect(await hs.claim('s-3')).toContain(
        join(hs.ws, '.forge', 'specs', 'alpha'),
      )
      // 真实卸载：fiber.dispose() 执行声明方卸载函数 → withdrawn 广播 → 声明表删行
      await hs.specFiber.dispose()
      await new Promise((r) => setTimeout(r, 0))
      expect(await hs.claim('s-4')).not.toContain('spec.dir——')
      // 撤回-重载闭环：重载 spec → declared 重播 → 条目恢复
      await hs.remountSpec()
      expect(await hs.claim('s-5')).toContain(
        join(hs.ws, '.forge', 'specs', 'alpha'),
      )
    } finally {
      await hs.dispose()
    }
  })
})
