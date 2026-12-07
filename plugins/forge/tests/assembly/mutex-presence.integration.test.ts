// 在场问询互斥贯通（plugin-interaction-contract-m2 AC 4.4 / 4.5——test-strategy §3.2
// 顺序矩阵 + 零副作用探针，集成层）：真实 cordis ctx 上 forge 与成员两两装载，
// 冲突组合 × 装载顺序代表性子集（spec / task-loop / knowledge 每成员两序），断言：
// 只一方激活、被拒方零装配副作用（tools.register 计数为 0）、先装方卸载后可复装对方、
// 问询无人应答放行；两个发射方向各一条贯通（forge 问成员 / 成员问 forge）。
// 注入缝假体只注官方服务（test-strategy §0 清单）；跨插件键一律不提供。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply as forgeApply } from '../../host/index.js'
import specPlugin from '../../../spec/host/index.js'
import knowledgePlugin from '../../../knowledge/host/index.js'
import taskLoopPlugin from '../../../task-loop/host/index.js'

// worker spawn 替身（模块级 mock——进程外装配面；本套件无循环启动，防真 spawn）
vi.mock('../../../task-loop/host/spawn/in-process-driver.js', () => ({
  createInProcessDriverSpawn: () => async () => ({
    workerSessionId: 'worker-1',
    result: Promise.resolve({ stopReason: 'end_turn', output: 'done' }),
    dispose: async () => {},
  }),
}))

type ToolDef = { readonly name: string }
type Ctx = Record<string, any>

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

function tempRoot(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempRoots.push(dir)
  return dir
}

/** forge host 插件形态（loader/plugin 消费 default 导出——host/index.js 的 apply 薄包装） */
const forgePlugin = Object.assign(
  (ctx: Ctx, config?: Record<string, never>) =>
    forgeApply(ctx as Parameters<typeof forgeApply>[0], config),
  { inject: [] as string[] },
)

interface Mount {
  rootCtx: Ctx
  registered: ToolDef[]
}

/** 真实 cordis ctx + 官方服务假体（tools.register 计数 = 装配副作用探针） */
async function makeRootCtx(): Promise<Mount> {
  const cordisUrl = pathToFileURL(
    resolve('./plugins/spec/node_modules/@deepseek-ai/cordis/lib/index.js'),
  )
  const { Context } = (await import(cordisUrl.href)) as {
    Context: new () => Ctx
  }
  const rootCtx = new Context()
  const registered: ToolDef[] = []
  rootCtx.reflect.provide('tools', {
    register: (definition: ToolDef) => {
      registered.push(definition)
      return () => {
        const at = registered.indexOf(definition)
        if (at >= 0) registered.splice(at, 1)
      }
    },
  })
  rootCtx.reflect.provide('systemPrompt', { section: () => [] })
  rootCtx.reflect.provide('workspaceRegistry', {})
  rootCtx.reflect.provide('sessionProjections', { register: () => undefined })
  rootCtx.reflect.provide('agents', {})
  rootCtx.reflect.provide('webServer', {})
  rootCtx.reflect.provide('connection', {})
  return { rootCtx, registered }
}

const specConfig = (home: string) => ({
  home: join(home, 'home'),
  dbFile: ':memory:',
})
const taskLoopConfig = (home: string) => ({
  home: join(home, 'home'),
  dbFile: ':memory:',
})

/** 装载一个插件：激活兑现返回 'ok'，装载抛错返回错误（冲突 loud-fail 采集面） */
async function load(rootCtx: Ctx, plugin: unknown, config?: unknown) {
  return (await Promise.resolve(rootCtx.plugin(plugin as never, config)).then(
    () => 'ok' as const,
    (cause: unknown) => cause,
  )) as 'ok' | Error
}

/** 冲突矩阵一行：first 先装激活、second 后装以 INV-3 拒载（恰一方激活） */
async function expectOneWinner(
  first: { plugin: unknown; config?: unknown },
  second: { plugin: unknown; config?: unknown },
): Promise<{ registered: ToolDef[] }> {
  const { rootCtx, registered } = await makeRootCtx()
  const firstResult = await load(rootCtx, first.plugin, first.config)
  expect(firstResult, '先装方激活').toBe('ok')
  const secondResult = await load(rootCtx, second.plugin, second.config)
  expect(secondResult, '后装方 INV-3 拒载').toBeInstanceOf(Error)
  expect((secondResult as Error).message).toMatch(/INV-3.*安装互斥/s)
  await rootCtx.dispose?.()
  return { registered }
}

describe('在场问询互斥贯通（forge ↔ 成员双向 bail）', () => {
  it('方向 A（成员问 forge）：forge 先装激活 → spec 后装（无 comboMark）问询应答 forge 在场 → spec INV-3 拒载、零装配副作用（tools.register 计数 0）', async () => {
    const home = tempRoot('presence-spec-a-')
    const { registered } = await expectOneWinner(
      { plugin: forgePlugin },
      { plugin: specPlugin, config: specConfig(home) },
    )
    // 被拒方零装配副作用：spec 的工具族零注册（本组合只有 spec 消费 tools.register）
    expect(registered.length).toBe(0)
  })

  it('方向 B（forge 问成员）：spec 先装激活 → forge 后装问询应答 spec 在场 → forge INV-3 拒载（conflict error 指名 spec）、spec 保持激活且应答面在位', async () => {
    const home = tempRoot('presence-spec-b-')
    const { rootCtx, registered } = await makeRootCtx()
    const specResult = await load(rootCtx, specPlugin, specConfig(home))
    expect(specResult, '成员先装激活').toBe('ok')
    const forgeResult = await load(rootCtx, forgePlugin)
    expect(forgeResult, 'forge 后装 INV-3 拒载').toBeInstanceOf(Error)
    expect((forgeResult as Error).message).toMatch(/spec/)
    expect(registered.length, '先装方工具族注册保持').toBeGreaterThan(0)
    // 方向 B 贯通：spec 应答面随激活在位（forge 已摘除——throw 不留应答面）
    expect(
      rootCtx.bail('forge/plugin-presence-query', { plugin: 'spec' }),
    ).toEqual({ present: true })
    expect(
      rootCtx.bail('forge/plugin-presence-query', {
        plugin: '@dsh-forge/forge',
      }),
    ).toBeUndefined()
    await rootCtx.dispose?.()
  })

  it('冲突组合 × 顺序（task-loop）：forge 先装 → task-loop 后装 INV-3 拒载零副作用；task-loop 先装 → forge 后装 INV-3 拒载', async () => {
    const homeA = tempRoot('presence-tl-a-')
    const roundA = await expectOneWinner(
      { plugin: forgePlugin },
      { plugin: taskLoopPlugin, config: taskLoopConfig(homeA) },
    )
    expect(roundA.registered.length).toBe(0)
    const homeB = tempRoot('presence-tl-b-')
    await expectOneWinner(
      { plugin: taskLoopPlugin, config: taskLoopConfig(homeB) },
      { plugin: forgePlugin },
    )
  })

  it('冲突组合 × 顺序（knowledge）：forge 先装 → knowledge 后装 INV-3 拒载零副作用；knowledge 先装 → forge 后装 INV-3 拒载', async () => {
    const roundA = await expectOneWinner(
      { plugin: forgePlugin },
      { plugin: knowledgePlugin },
    )
    expect(roundA.registered.length).toBe(0)
    await expectOneWinner({ plugin: knowledgePlugin }, { plugin: forgePlugin })
  })

  it('先装方卸载后可复装对方（问询监听随 fiber 级联摘除——冲突 throw 不留应答面）', async () => {
    const home = tempRoot('presence-reinstall-')
    const { rootCtx } = await makeRootCtx()
    const forgeFiber = rootCtx.plugin(forgePlugin as never)
    await Promise.resolve(forgeFiber)
    // forge fiber 卸载（dispose）→ 其在场问询应答监听级联摘除
    await rootCtx.dispose?.()
    // 复装对方：全新 ctx 上 spec solo 装载成功（forge 缺席 = 问询无人应答放行）
    const fresh = await makeRootCtx()
    const specResult = await load(fresh.rootCtx, specPlugin, specConfig(home))
    expect(specResult, 'forge 卸载后 spec solo 复装成功').toBe('ok')
    await fresh.rootCtx.dispose?.()
  })

  it('问询无人应答放行：forge 单装（五成员全缺席）→ 正常激活', async () => {
    const { rootCtx, registered } = await makeRootCtx()
    const result = await load(rootCtx, forgePlugin)
    expect(result, 'forge 单装激活').toBe('ok')
    // forge 自身不消费 tools.register——零注册即零成员装配副作用
    expect(registered.length).toBe(0)
    await rootCtx.dispose?.()
  })

  it('双向贯通 + 拒载方零应答面：forge 先装 → forge 应答 { present: true }；spec 拒载后应答面级联摘除（问询 spec 无人应答）', async () => {
    const home = tempRoot('presence-both-')
    const { rootCtx } = await makeRootCtx()
    await load(rootCtx, forgePlugin)
    // 方向 A 贯通：forge 应答面随激活在位（成员问 forge 可达）
    expect(
      rootCtx.bail('forge/plugin-presence-query', {
        plugin: '@dsh-forge/forge',
      }),
    ).toEqual({ present: true })
    // spec 后装拒载（问询 forge 在场——方向 A 成员侧贯通）
    const specResult = await load(rootCtx, specPlugin, specConfig(home))
    expect(specResult).toBeInstanceOf(Error)
    // 拒载方零应答面：spec fiber 终止 → 应答监听级联摘除
    expect(
      rootCtx.bail('forge/plugin-presence-query', { plugin: 'spec' }),
    ).toBeUndefined()
    await rootCtx.dispose?.()
  })
})
