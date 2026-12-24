// lazyWorktreesFace 组合根 pin 模板（plugins-remediation-m2c 3.3——plugins/spec 与
// plugins/task-loop 两份同型测试收敛于此；M2 plugin-interaction-contract-m2 随查询化改型）：
// 断言本体承接两份原文件的劣形收窄矩阵，取法从 reflect.get('forge.worktrees') 服务键改为
// forge/project-ports-query 查询事件现取端口快照（serial 异步——await 后再判定）。
// 差异面全部经 WorktreesFacePinConfig 参数表达：
//   - plugin：仅用于头注释归属与 describe 标题来源说明，不进断言；
//   - keyPinNote：查询事件 pin 用例标题的措辞差（归属见各入口文件）。
// 本文件不是测试入口——由各插件 tests/assembly/worktrees-face-pin.test.ts 薄入口调用。
import { describe, expect, it } from 'vitest'
import {
  FORGE_PROJECT_PORTS_QUERY,
  type WireValue,
} from '@dsh-forge/lib-api/plugin-events'
import type { HostCtxFace } from '../../plugins/task-loop/host/faces.js'
import { necessarySeamsStub } from '../../plugins/task-loop/tests/support/assembly-ctx.js'

/** worktrees face 窄面（list 可达性即本 pin 的正形判据——entries readonly 档与
 *  ForgeWorktreesFamilyFace 结构兼容） */
type WorktreesFace = {
  list: (args: {
    projectRoot: string
  }) => Promise<{ entries: readonly { readonly path: string }[] }>
}
/** lazyWorktreesFace 形状：惰性工厂 → 每次调用期现查 project-ports 查询产 face（serial 异步） */
type WorktreesFaceFactory = (
  ctx: HostCtxFace,
) => () => Promise<WorktreesFace | undefined>

export interface WorktreesFacePinConfig {
  /** 消费方插件名（归属注记：spec | task-loop） */
  plugin: string
  /** 查询事件 pin 用例标题的键族措辞（两插件各自原文） */
  keyPinNote: string
  /** 被测惰性工厂（各插件自己的 typert-remotes 导出） */
  lazyWorktreesFace: WorktreesFaceFactory
}

/** ctx 桩：serial 记录取事件名（查询事件 pin 断言源）；snapshot = 端口快照应答 */
function ctxOf(
  snapshot: Record<string, WireValue> | undefined,
  opts: { throwOnSerial?: boolean } = {},
): { ctx: HostCtxFace; events: string[] } {
  const events: string[] = []
  const ctx: HostCtxFace = {
    ...necessarySeamsStub(),
    serial(event: string) {
      events.push(event)
      if (opts.throwOnSerial === true) throw new Error('serial 通道拒发')
      return Promise.resolve(snapshot)
    },
  }
  return { ctx, events }
}

const GOOD_FACE = {
  list: () => Promise.resolve({ entries: [{ path: 'Z:/ws' }] }),
}

/** 注册 lazyWorktreesFace 组合根 pin 套件（8 例，两侧入口各调用一次） */
export function worktreesFacePinSuite(config: WorktreesFacePinConfig): void {
  const { lazyWorktreesFace } = config

  describe('lazyWorktreesFace 组合根 pin（三级劣形收窄 + project-ports 查询取法——M2）', () => {
    it('正形：project-ports 查询应答快照 → 「forge.worktrees」端口 face，list 窄面可达', async () => {
      const { ctx } = ctxOf({ 'forge.worktrees': GOOD_FACE })
      const worktrees = lazyWorktreesFace(ctx)
      const face = await worktrees()
      expect(face).toEqual(GOOD_FACE)
      await expect(face!.list({ projectRoot: 'Z:/ws' })).resolves.toEqual({
        entries: [{ path: 'Z:/ws' }],
      })
    })

    it(`project-ports 查询事件 pin：恒走 FORGE_PROJECT_PORTS_QUERY 常量（${config.keyPinNote}）`, async () => {
      const { ctx, events } = ctxOf({ 'forge.worktrees': GOOD_FACE })
      await lazyWorktreesFace(ctx)()
      expect(events).toEqual([FORGE_PROJECT_PORTS_QUERY])
    })

    it('现查永不缓存：每次调用期重发查询（AGENTS 1.6）', async () => {
      let snapshot: Record<string, WireValue> | undefined = undefined
      const events: string[] = []
      const ctx: HostCtxFace = {
        ...necessarySeamsStub(),
        serial(event: string) {
          events.push(event)
          return Promise.resolve(snapshot)
        },
      }
      const worktrees = lazyWorktreesFace(ctx)
      expect(await worktrees()).toBeUndefined()
      snapshot = { 'forge.worktrees': GOOD_FACE }
      expect(await worktrees()).toEqual(GOOD_FACE)
      expect(events.length).toBe(2)
    })

    it('劣形①：serial 缺席（非 cordis 宿主）/ 查询无应答（project 缺席）→ undefined', async () => {
      expect(await lazyWorktreesFace(necessarySeamsStub())()).toBeUndefined()
      expect(await lazyWorktreesFace(ctxOf(undefined).ctx)()).toBeUndefined()
    })

    it('劣形②：快照无 「forge.worktrees」 键 / 端口非对象 → undefined', async () => {
      expect(await lazyWorktreesFace(ctxOf({}).ctx)()).toBeUndefined()
      expect(
        await lazyWorktreesFace(ctxOf({ 'forge.worktrees': 42 }).ctx)(),
      ).toBeUndefined()
      expect(
        await lazyWorktreesFace(ctxOf({ 'forge.worktrees': null }).ctx)(),
      ).toBeUndefined()
    })

    it('劣形③：face.list 非函数（对象缺 list / list 非函数）→ undefined', async () => {
      expect(
        await lazyWorktreesFace(ctxOf({ 'forge.worktrees': {} }).ctx)(),
      ).toBeUndefined()
      expect(
        await lazyWorktreesFace(
          ctxOf({ 'forge.worktrees': { list: 'not-a-fn' } }).ctx,
        )(),
      ).toBeUndefined()
    })

    it('fail-soft：查询发射抛错（serial 通道异常同径）→ undefined 不外抛', async () => {
      const { ctx } = ctxOf(
        { 'forge.worktrees': GOOD_FACE },
        {
          throwOnSerial: true,
        },
      )
      await expect(lazyWorktreesFace(ctx)()).resolves.toBeUndefined()
    })

    it(`插件归属注记：${config.plugin}（本套件本体收敛于 tests/support 模板——两侧对锁）`, () => {
      expect(config.plugin.length).toBeGreaterThan(0)
    })
  })
}
