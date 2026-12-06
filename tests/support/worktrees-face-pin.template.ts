// lazyWorktreesFace 组合根 pin 模板（plugins-remediation-m2c 3.3——plugins/spec 与
// plugins/task-loop 两份同型测试收敛于此）：断言本体逐字承接两份原文件，语义不变。
// 差异面全部经 WorktreesFacePinConfig 参数表达：
//   - plugin：仅用于头注释归属与 describe 标题来源说明，不进断言；
//   - keyPinNote：点分键 pin 用例标题的措辞差——spec 侧原文「f5 键族同键」、
//     task-loop 侧原文「PROJECT_SEAM_KEYS.worktrees 同值」（两处均指同一断言
//     keys === ["forge.worktrees"]，纯措辞差，归属见各入口文件）。
// 本文件不是测试入口——由各插件 tests/assembly/worktrees-face-pin.test.ts 薄入口调用。
import { describe, expect, it } from 'vitest'

/** worktrees face 窄面（list 可达性即本 pin 的正形判据） */
type WorktreesFace = {
  list: (args: { projectRoot: string }) => Promise<{ entries: unknown[] }>
}
/** lazyWorktreesFace 形状：惰性工厂 → 每次调用期现查 reflect.get 产 face（typert-remotes 同型） */
type WorktreesFaceFactory = (ctx: unknown) => () => WorktreesFace | undefined

export interface WorktreesFacePinConfig {
  /** 消费方插件名（归属注记：spec | task-loop） */
  plugin: string
  /** 点分键 pin 用例标题的键族措辞（spec:「f5 键族同键」；task-loop:「PROJECT_SEAM_KEYS.worktrees 同值」） */
  keyPinNote: string
  /** 被测惰性工厂（各插件自己的 typert-remotes 导出） */
  lazyWorktreesFace: WorktreesFaceFactory
}

/** ctx 桩：reflect.get 记录取键（点分键取法 pin 断言源） */
function ctxOf(
  getResult: unknown,
  opts: { throwOnGet?: boolean } = {},
): { ctx: unknown; keys: string[] } {
  const keys: string[] = []
  const ctx = {
    reflect: {
      get(name: string) {
        keys.push(name)
        if (opts.throwOnGet === true) throw new Error('inject 门拒读')
        return getResult
      },
    },
  }
  return { ctx, keys }
}

const GOOD_FACE = {
  list: () => Promise.resolve({ entries: [{ path: 'Z:/ws' }] }),
}

/** 注册 lazyWorktreesFace 组合根 pin 套件（8 例，两侧入口各调用一次） */
export function worktreesFacePinSuite(config: WorktreesFacePinConfig): void {
  const { lazyWorktreesFace } = config

  describe('lazyWorktreesFace 组合根 pin（三级劣形收窄 + 点分键取法）', () => {
    it('正形：惰性工厂 provide → 调用产 face，list 窄面可达', async () => {
      const { ctx } = ctxOf(() => GOOD_FACE)
      const worktrees = lazyWorktreesFace(ctx)
      const face = worktrees()
      expect(face).toEqual(GOOD_FACE)
      await expect(face!.list({ projectRoot: 'Z:/ws' })).resolves.toEqual({
        entries: [{ path: 'Z:/ws' }],
      })
    })

    it(`ctxReflectGet 点分键取法 pin：恒走 'forge.worktrees' 同键（${config.keyPinNote}）`, () => {
      const { ctx, keys } = ctxOf(() => GOOD_FACE)
      lazyWorktreesFace(ctx)()
      expect(keys).toEqual(['forge.worktrees'])
    })

    it('现查永不缓存：每次调用期重取 reflect.get（AGENTS 1.6）', () => {
      let provided: unknown = undefined
      const keys: string[] = []
      const ctx = {
        reflect: {
          get(name: string) {
            keys.push(name)
            return provided
          },
        },
      }
      const worktrees = lazyWorktreesFace(ctx)
      expect(worktrees()).toBeUndefined()
      provided = () => GOOD_FACE
      expect(worktrees()).toEqual(GOOD_FACE)
      expect(keys.length).toBe(2)
    })

    it('劣形①：reflect.get 产出非函数（undefined / 非函数值）→ undefined', () => {
      expect(lazyWorktreesFace(ctxOf(undefined).ctx)()).toBeUndefined()
      expect(
        lazyWorktreesFace(ctxOf({ list: () => null }).ctx)(),
      ).toBeUndefined()
    })

    it('劣形②：工厂调用产出 null / 原始值 → undefined', () => {
      expect(lazyWorktreesFace(ctxOf(() => null).ctx)()).toBeUndefined()
      expect(lazyWorktreesFace(ctxOf(() => 42).ctx)()).toBeUndefined()
      expect(lazyWorktreesFace(ctxOf(() => 'face').ctx)()).toBeUndefined()
    })

    it('劣形③：face.list 非函数（对象缺 list / list 非函数）→ undefined', () => {
      expect(lazyWorktreesFace(ctxOf(() => ({})).ctx)()).toBeUndefined()
      expect(
        lazyWorktreesFace(ctxOf(() => ({ list: 'not-a-fn' })).ctx)(),
      ).toBeUndefined()
    })

    it('fail-soft：reflect.get 抛错（cordis inject 门拒读同径）→ undefined 不外抛', () => {
      const { ctx } = ctxOf(undefined, { throwOnGet: true })
      expect(lazyWorktreesFace(ctx)()).toBeUndefined()
    })

    it('reflect 缝缺席（非 cordis 宿主）→ undefined 不外抛', () => {
      expect(lazyWorktreesFace({})()).toBeUndefined()
    })
  })
}
