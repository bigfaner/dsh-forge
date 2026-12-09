// loader 装载形态测试（plugin-required-dependency-failure 11-loader）：
// 内存 new Context() 上装载官方 @deepseek-ai/cordis-plugin-loader@1.1.0（devDependency，
// 精确 pin，进程内），指向临时 entry 目录（普通 node 进程下 loader 走
// import(new URL(name, baseUrl)) 分支——探针 p3.mjs 手法）。目录里配：
// 具名插件（无依赖）、inject: ['absent-service'] 的缺席 entry 插件、apply 内
// ctx.plugin 一个 inject 缺席子插件的 entry 插件（覆盖「插件体内子 fiber 仍报 warn」）。
// 断言：缺席 entry 插件产生 error 级 plugin-dep-absence（pluginName = 模块导出的 name）；
// Loader 自身与无 entry 的 fiber（isolate / 具名插件）零诊断；entry 插件体内的子插件
// 缺服务为 warn。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Fiber } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import type { DiagEventPayload } from '@dsh-forge/lib-diag'
import {
  attachPluginDepWatcher,
  type PluginDepWatcherHandle,
  type WatcherClock,
} from '../src/watcher.js'

type CapturedDiag = Omit<DiagEventPayload, 'process'>

/** 手动推进的假时钟：窗口回调登记入队，advance 按到期序逐个执行（含推进中新增）。 */
class FakeClock implements WatcherClock {
  private readonly tasks = new Map<unknown, { at: number; fn: () => void }>()
  private seq = 0
  private now = 0

  setTimeout(fn: () => void, ms: number): unknown {
    const id = ++this.seq
    this.tasks.set(id, { at: this.now + ms, fn })
    return id
  }

  clearTimeout(handle: unknown): void {
    this.tasks.delete(handle)
  }

  advance(ms: number): void {
    const deadline = this.now + ms
    for (;;) {
      let due: { id: unknown; at: number; fn: () => void } | undefined
      for (const [id, task] of this.tasks) {
        if (task.at > deadline) continue
        if (due === undefined || task.at < due.at) {
          due = { id, at: task.at, fn: task.fn }
        }
      }
      if (due === undefined) break
      this.tasks.delete(due.id)
      this.now = due.at
      due.fn()
    }
    this.now = deadline
  }
}

// 临时 entry 目录（模块级一次性创建，afterAll 清理）——package.json + 三个具名插件模块。
const entryDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dep-watcher-loader-'))
fs.writeFileSync(
  path.join(entryDir, 'package.json'),
  '{ "name": "dep-watcher-loader-entries", "private": true }\n',
)
fs.writeFileSync(
  path.join(entryDir, 'named.mjs'),
  `export const name = 'named-plugin'\nexport function apply(ctx) {}\n`,
)
fs.writeFileSync(
  path.join(entryDir, 'needy.mjs'),
  `export const name = 'needy-plugin'\nexport const inject = ['absent-service']\nexport function apply(ctx) {}\n`,
)
// entry 插件体内 ctx.plugin 一个缺服务的子插件——fiber 继承父的 entry，
// 顶层判别式为 false，按判定报 warn 而非 error。
fs.writeFileSync(
  path.join(entryDir, 'parent.mjs'),
  [
    `export const name = 'parent-plugin'`,
    `export function apply(ctx) {`,
    `  ctx.plugin({ name: 'child-needy', inject: ['child-absent-service'], apply() {} })`,
    `}`,
    ``,
  ].join('\n'),
)

afterAll(() => {
  fs.rmSync(entryDir, { recursive: true, force: true })
})

interface LoaderHarness {
  ctx: Context
  diags: CapturedDiag[]
  handle: PluginDepWatcherHandle
}

/** 装载 loader 与三个 entry，等 entry 插件 apply 落定后挂接线层（假时钟 + onDiag 捕获）。 */
async function setupLoaderHarness(): Promise<LoaderHarness> {
  const baseUrl = pathToFileURL(entryDir + path.sep).href
  const ctx = new Context()
  const loaderFiber = ctx.plugin(Loader, { baseUrl })
  await loaderFiber
  // 三个 entry：具名无依赖 / 缺席依赖 / apply 内再装缺服务子插件（id 由 loader 生成）
  await ctx.loader.create({ name: './named.mjs' })
  await ctx.loader.create({ name: './needy.mjs' })
  await ctx.loader.create({ name: './parent.mjs' })
  await ctx.loader.await()
  // entry 模块动态 import + 插件 apply 落定（真实时钟短暂等待——探针 p3 tick 手法）
  await new Promise((resolve) => setTimeout(resolve, 50))

  const diags: CapturedDiag[] = []
  const clock = new FakeClock()
  const handle = attachPluginDepWatcher(ctx, {
    onDiag: (payload) => diags.push(payload),
    windowMs: 40,
    clock,
  })
  // 挂载即调度初始求值：缺席服务不发 internal/status，唯一报出通道就是这次求值
  clock.advance(40)
  return { ctx, diags, handle }
}

/** 从 registry 按 fiber.name 找 fiber（loader 装载的插件 fiber.name = 模块导出的 name）。 */
function fiberByName(ctx: Context, name: string): Fiber {
  for (const runtime of ctx.registry.values()) {
    for (const fiber of runtime.fibers) {
      if (fiber.name === name && fiber.uid !== null) return fiber
    }
  }
  throw new Error(`fiber not found: ${name}`)
}

describe('plugin-dep-watcher 官方 loader 装载形态', () => {
  it('[AC-loader] 经 loader 装载的插件缺依赖：缺席 entry 插件报 error 级 plugin-dep-absence（pluginName 为模块导出的 name）；entry 插件体内子插件缺服务报 warn；Loader 自身与无 entry 的 fiber 零诊断', async () => {
    const { ctx, diags, handle } = await setupLoaderHarness()
    handle.dispose()

    const needyFiber = fiberByName(ctx, 'needy-plugin')
    const childFiber = fiberByName(ctx, 'child-needy')

    const absence = diags.filter((d) => d.event === 'plugin-dep-absence')
    expect(absence).toHaveLength(2)

    // 缺席的 entry 插件：error 而非 warn（loader entry 判别式使 topLevel 为 true）
    const errors = absence.filter((d) => d.level === 'error')
    expect(errors).toHaveLength(1)
    const error = errors[0]
    expect(error?.pluginName).toBe('needy-plugin')
    expect(error?.pluginFiberUid).toBe(needyFiber.uid)
    expect(error?.serviceKeys).toEqual(['absent-service'])
    expect(error?.message).toContain('needy-plugin')
    expect(error?.message).toContain(`(uid ${needyFiber.uid})`)
    expect(error?.message).toContain('absent-service')
    expect(error?.message).toContain('必要')

    // entry 插件体内的子插件（fiber 继承父的 entry，非顶层行）：warn
    const warns = absence.filter((d) => d.level === 'warn')
    expect(warns).toHaveLength(1)
    const warn = warns[0]
    expect(warn?.pluginName).toBe('child-needy')
    expect(warn?.pluginFiberUid).toBe(childFiber.uid)
    expect(warn?.serviceKeys).toEqual(['child-absent-service'])
    expect(warn?.message).toContain('child-needy')
    expect(warn?.message).toContain('child-absent-service')
    expect(warn?.message).toContain('可降级')

    // Loader 自身与无 entry 的 fiber（isolate、具名无依赖插件）零诊断：
    // 除挂载自报（plugin-dep-watcher-attached，disc-2 新增诊断面）外恰两条缺席/
    // 恢复诊断，无任何以 Loader/isolate/named-plugin 为标识的输出
    const nonAttached = diags.filter(
      (d) => d.event !== 'plugin-dep-watcher-attached',
    )
    expect(nonAttached).toHaveLength(2)
    for (const d of nonAttached) {
      expect(d.pluginName).not.toBe('Loader')
      expect(d.pluginName).not.toBe('isolate')
      expect(d.pluginName).not.toBe('named-plugin')
    }
  })
})
