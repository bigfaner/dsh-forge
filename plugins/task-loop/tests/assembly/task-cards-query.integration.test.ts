// forge/task-cards-query 应答侧贯通（spec-discard-and-delete disc-1——forgeTasks 服务键
// M2 退役后 spec 删除守卫取数径）：真实 cordis Context 只装 task-loop——
//   ① 应答监听在场：ctx.serial 现发查询，有卡容器回卡行数组、零卡容器回 []（合法空答复）；
//   ② spec 未装载不影响应答（solo 装载形态——零跨插件键、零 spec）；
//   ③ 退订随插件卸载级联（ctx 卸载后再查 = 无应答 undefined）。
// 域装配捕获（default-assembly.test.ts 同配方）用于种卡——测试侧组合根取 services.tasks。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import taskLoopPlugin from '../../host/index.js'
import {
  queryForgeTaskCards,
  type PluginEventEmit,
} from '@dsh-forge/lib-api/plugin-events'
import type { TaskLoopAssembly } from '../../host/assembly/default-assembly.js'

// worker spawn 替身（进程外装配面——本文件无循环启动用例，防装配链拉真 spawn；solo-load 先例同构）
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

/** 域装配捕获（测试侧组合根经 assembleTaskLoopServices 包装捕获插件装配产物——直通原实现） */
const assemblyCapture = vi.hoisted(() => ({
  last: undefined as TaskLoopAssembly | undefined,
}))
vi.mock('../../host/assembly/default-assembly.js', async (importOriginal) => {
  const mod =
    await importOriginal<
      typeof import('../../host/assembly/default-assembly.js')
    >()
  return {
    ...mod,
    assembleTaskLoopServices: (
      ...args: Parameters<typeof mod.assembleTaskLoopServices>
    ) => {
      const services = mod.assembleTaskLoopServices(...args)
      if (services !== undefined) assemblyCapture.last = services
      return services
    },
  }
})

/** 宿主 cordis ctx 最小面（solo 装载触达面——serial 查询通道 + 插件装载） */
interface HostCtx {
  reflect: { provide: (name: string, value?: unknown) => unknown }
  plugin: (
    p: unknown,
    config?: unknown,
  ) => Promise<unknown> & { dispose(): unknown }
  serial: (event: string, payload: unknown) => unknown
  dispose?: () => Promise<void>
}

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

const PROJECT_KEY = 'proj-cards-query'
const SLUG = 'cards-container'

/** solo 装载（零跨插件：零五缝键、零 spec——应答面独测形态）；返回 ctx 与插件 fiber 句柄 */
async function mountSolo(): Promise<{
  ctx: HostCtx
  fiber: { dispose(): unknown }
}> {
  const home = mkdtempSync(join(tmpdir(), 'task-loop-cards-query-home-'))
  tempRoots.push(home)
  const cordisUrl = pathToFileURL(
    resolve('./plugins/spec/node_modules/@deepseek-ai/cordis/lib/index.js'),
  )
  const { Context } = (await import(cordisUrl.href)) as {
    Context: new () => HostCtx
  }
  const ctx = new Context()
  // 宿主注入缝假体只注官方服务（inject 名单覆盖；跨插件键一律不提供）
  ctx.reflect.provide('tools', { register: () => () => {} })
  ctx.reflect.provide('systemPrompt', {})
  ctx.reflect.provide('sessionProjections', { register: () => undefined })
  const fiber = ctx.plugin(taskLoopPlugin as never, {
    home: join(home, 'home'),
    dbFile: ':memory:',
  })
  await fiber
  await new Promise((r) => setTimeout(r, 0))
  return { ctx, fiber }
}

/** 种一张卡（域装配捕获面——services.tasks.addTask 生产入口） */
async function seedOneCard(services: TaskLoopAssembly): Promise<void> {
  await services.tasks.addTask({
    projectKey: PROJECT_KEY,
    slug: SLUG,
    title: '守卫探针卡',
    acceptanceCriteria: ['判据'],
  })
}

/** 经真实 ctx.serial 发查询事件（lib queryForgeTaskCards——与 spec 消费侧同径） */
function queryCards(
  ctx: HostCtx,
): Promise<readonly { localId: string }[] | undefined> {
  const emit: PluginEventEmit = (event, payload) => ctx.serial(event, payload)
  return queryForgeTaskCards(emit, { projectKey: PROJECT_KEY, slug: SLUG })
}

describe('forge/task-cards-query 应答侧（真实 cordis ctx——spec 未装载不影响）', () => {
  it('有卡容器回卡行数组；零卡容器回 []（合法空答复）', async () => {
    const { ctx, fiber } = await mountSolo()
    try {
      const services = assemblyCapture.last
      if (services === undefined) throw new Error('域装配捕获缺席')
      // 零卡：查询先于种卡
      expect(await queryCards(ctx)).toEqual([])
      await seedOneCard(services)
      // 有卡：全状态卡行透传（本地 id 字段在案——行形态 = lib 单源 TaskCard）
      const cards = await queryCards(ctx)
      expect(cards).toHaveLength(1)
      expect(cards?.[0]?.localId).toBe('1.1')
    } finally {
      fiber.dispose()
      await ctx.dispose?.()
    }
  })

  it('退订随插件卸载级联：fiber dispose 后再查 = 无应答 undefined（不抛）', async () => {
    const { ctx, fiber } = await mountSolo()
    const services = assemblyCapture.last
    if (services === undefined) throw new Error('域装配捕获缺席')
    await seedOneCard(services)
    expect((await queryCards(ctx))?.length).toBe(1)
    fiber.dispose()
    await new Promise((r) => setTimeout(r, 0))
    expect(await queryCards(ctx)).toBeUndefined()
    await ctx.dispose?.()
  })
})
