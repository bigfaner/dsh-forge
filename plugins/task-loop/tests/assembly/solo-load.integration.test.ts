// solo 装载贯通（plugin-interaction-contract-m2 AC 2.3 / AC 3.4 task-loop 侧——test-strategy
// §1 2.3/3.4）：真实 cordis Context 只装 task-loop 本插件——不提供任何 project 五缝键、
// 不装 project、不提供 experts、不装 expert-squad——await 装载不抛错、插件激活成功
// （在场问询应答监听自证在场；forgeTasks 具名服务 provide 已退役，键零在场）。
// M1 夹具差异（test-strategy §2.1）：forge.projects / experts 假体行不再 provide。
// 任务 11 补：AC 3.4 独立用例——不装 expert-squad、experts 键零在场仍装载成功。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import taskLoopPlugin from '../../host/index.js'

// worker spawn 替身（模块级 mock——进程外装配面；solo 装载无循环启动用例，防真 spawn）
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

/** solo 装载（零跨插件：零五缝键、零 experts 键 provide、零 project / expert-squad 装载） */
async function mountSolo(): Promise<Record<string, any>> {
  const home = mkdtempSync(join(tmpdir(), 'task-loop-solo-home-'))
  tempRoots.push(home)
  const cordisUrl = pathToFileURL(
    resolve('./plugins/spec/node_modules/@deepseek-ai/cordis/lib/index.js'),
  )
  const { Context } = (await import(cordisUrl.href)) as {
    Context: new () => Record<string, any>
  }
  const rootCtx = new Context()
  // 宿主注入缝假体只注官方服务（inject 名单覆盖；跨插件键一律不提供）
  rootCtx.reflect.provide('webServer', {})
  rootCtx.reflect.provide('tools', { register: () => () => {} })
  rootCtx.reflect.provide('systemPrompt', {})
  rootCtx.reflect.provide('sessionProjections', { register: () => undefined })
  // 激活（await fiber——装载抛错即用例红；五缝/experts 缺席 = 降级不阻载）
  await rootCtx.plugin(taskLoopPlugin as never, {
    home: join(home, 'home'),
    dbFile: ':memory:',
  })
  await new Promise((r) => setTimeout(r, 0))
  return rootCtx
}

describe('solo 装载：没装 project / expert-squad 时 task-loop 能加载（AC 2.3 / 3.4）', () => {
  it('AC 2.3：真实 cordis ctx 只装 task-loop（零五缝键、零 project）→ await 装载不抛错、激活成功', async () => {
    const rootCtx = await mountSolo()
    // 激活成功判据：在场问询应答监听自证在场（bail 官方面）+
    // forgeTasks/forgeCheckpoints 具名服务键零 provide（M2 任务 8 退役）
    const answer = rootCtx.bail('forge/plugin-presence-query', {
      plugin: 'task-loop',
    }) as { present: true } | undefined
    expect(answer).toEqual({ present: true })
    expect(rootCtx.reflect.get('forgeTasks')).toBeUndefined()
    expect(rootCtx.reflect.get('forgeCheckpoints')).toBeUndefined()
    await rootCtx.dispose?.()
  })

  it('AC 3.4：不装 expert-squad、experts 键零在场 → await 装载不抛错、激活成功', async () => {
    const rootCtx = await mountSolo()
    // experts 键零 provide（M2 退役——残余 provide 会掩盖「缺席可加载」回归）
    expect(rootCtx.reflect.get('experts')).toBeUndefined()
    // 激活成功判据：在场问询应答监听自证在场
    const answer = rootCtx.bail('forge/plugin-presence-query', {
      plugin: 'task-loop',
    }) as { present: true } | undefined
    expect(answer).toEqual({ present: true })
    await rootCtx.dispose?.()
  })
})
