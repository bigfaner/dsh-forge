// cross-plugin 池占位冒烟用例（plugin-interaction-contract M4 任务 ③）：证明公共夹具
// （./assemble.ts mountPlugins——配方照搬 spec-start-wiring.test.ts 的 mountPlugins 与
// spec-query-events.integration.test.ts 的 mountBoth）能把两个真实插件（spec + task-loop，
// M2 已有贯通先例的组合）装上同一个真实 cordis Context 并各自激活，同时证明 cross-plugin
// 测试池实际执行数大于零。接线语义逐条贯通用例由后续任务按盘点清单落位，本文件只验装配。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanupTempRoots, execOf, mountPlugins } from './assemble.js'

// worker spawn 替身（进程外装配面——本文件无循环启动用例，防装配链拉真 spawn；
// spec-query-events.integration.test.ts 先例同构）
vi.mock('../../plugins/task-loop/host/spawn/in-process-driver.js', () => ({
  createInProcessDriverSpawn: () => async () => ({
    workerSessionId: 'worker-1',
    result: Promise.resolve({
      stopReason: 'end_turn' as const,
      output: 'done',
    }),
    dispose: async () => {},
  }),
}))

afterEach(() => {
  cleanupTempRoots()
})

describe('cross-plugin 池冒烟：公共夹具把两真实插件装上同一 cordis Context', () => {
  it('spec + task-loop 各自激活：fiber 全部兑现、两插件工具经官方 tools 缝注册在案、双方各执行一次真实动作', async () => {
    const m = await mountPlugins()
    try {
      // fiber 句柄在案且为 thenable（cordis fiber 形态，非 Promise 实例）；
      // await 兑现 = 插件激活完成
      expect(typeof m.fibers.spec!.then).toBe('function')
      expect(typeof m.fibers.taskLoop.then).toBe('function')
      await Promise.all([m.fibers.spec, m.fibers.taskLoop])

      // 各自激活的机械证明：两插件都经官方 tools 注入缝注册了自己的工具
      expect(m.byName.has('query_spec')).toBe(true) // spec 侧
      expect(m.byName.has('add_tasks')).toBe(true) // task-loop 侧
      expect(m.byName.has('submit_task')).toBe(true)

      // spec 侧真实动作：建 approved spec 后 query_spec 取回该 spec
      m.specs!.createSpec({
        cwd: m.root,
        slug: 'smoke-pin',
        title: '冒烟',
        goals: [{ title: '目标一', acs: ['判据 A'] }],
        docRelPath: '.forge/specs/smoke-pin/spec.md',
      })
      m.specs!.transitionSpec({
        cwd: m.root,
        slug: 'smoke-pin',
        to: 'awaiting_approval',
        actor: 'plugin-tool',
      })
      m.specs!.transitionSpec({
        cwd: m.root,
        slug: 'smoke-pin',
        to: 'approved',
        actor: 'plugin-tool',
      })
      const queried = (await m.byName
        .get('query_spec')!
        .execute({ cwd: m.root, slug: 'smoke-pin' }, execOf(m.root))) as {
        spec?: { slug?: string; specStatus?: string }
      }
      expect(queried.spec?.slug).toBe('smoke-pin')
      expect(queried.spec?.specStatus).toBe('approved')

      // task-loop 侧真实动作：approved spec 上 add_tasks 建卡（先例 BATCH 同形态——
      // expert 必填 + acceptance_criteria）
      const added = (await m.byName.get('add_tasks')!.execute(
        {
          slug: 'smoke-pin',
          tasks: [
            {
              local_id: '1',
              title: '冒烟单',
              expert: 'feature-builder',
              tiers: ['function'],
              acceptance_criteria: ['判据 A'],
            },
          ],
        },
        execOf(m.root),
      )) as { ok: boolean }
      expect(added.ok).toBe(true)
    } finally {
      await m.dispose()
    }
  })

  it('withSpec=false：task-loop 单插件装配照常激活（提供方缺席形态可装配）', async () => {
    const m = await mountPlugins({ withSpec: false })
    try {
      expect(m.fibers.spec).toBeUndefined()
      await m.fibers.taskLoop
      expect(m.byName.has('add_tasks')).toBe(true)
      expect(m.byName.has('query_spec')).toBe(false)
    } finally {
      await m.dispose()
    }
  })
})
