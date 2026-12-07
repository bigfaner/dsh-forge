// INV-3 安装互斥 loud-fail 守卫单测（bug ef3e92ea——forge-aggregate-bundle 1.32）。
// 五插件原 tests/inv3-install-mutex.test.ts（expert-squad/knowledge/project/spec/task-loop，
// 仅 MEMBER 常量差）合并为本份参数化：MEMBER = "@dsh-forge/<pkg>" 逐插件断言，
// 覆盖面 = 原五份之和（逐条对照原用例 it 标题）。
// M2 在场问询改型（plugin-interaction-contract-m2 任务 8）：Path A 判据由读 forgeCombo
// 标记键改为 forgePresence 问询闭包（同步替身注入——测试侧组合根），Path B 不动。
import { describe, expect, it } from 'vitest'
import {
  assertInstallMutex,
  PROFILE_CONTEXT_SERVICE_KEY,
} from '@dsh-forge/lib-util/install-mutex'

const MEMBERS = [
  '@dsh-forge/expert-squad',
  '@dsh-forge/knowledge',
  '@dsh-forge/project',
  '@dsh-forge/spec',
  '@dsh-forge/task-loop',
] as const

/** 问询闭包替身（true = forge 已激活；false = 问询无人应答——等同缺席） */
const forgePresent = (present: boolean) => () => present

const comboCtx = (
  opts: { startedBundles?: readonly string[] } = {},
): unknown => ({
  reflect: {
    get: (name: string) => {
      if (name === PROFILE_CONTEXT_SERVICE_KEY)
        return { startedBundles: opts.startedBundles }
      return undefined
    },
  },
})

describe('INV-3 安装互斥守卫（五成员参数化）', () => {
  it.each(MEMBERS)(
    'Path A：问询应答 forge 在场 + comboMark 缺席（solo 后装裸行整行替换）→ throw loud-fail（%s）',
    (member) => {
      expect(() =>
        assertInstallMutex(comboCtx(), {}, member, forgePresent(true)),
      ).toThrow(/INV-3/)
      expect(() =>
        assertInstallMutex(comboCtx(), undefined, member, forgePresent(true)),
      ).toThrow(/安装互斥/)
    },
  )

  it.each(MEMBERS)(
    'Path B：comboMark 行获胜（bundle 后装层）+ solo bundle 仍在 bundles 名单 → throw loud-fail（%s）',
    (member) => {
      const ctx = comboCtx({
        startedBundles: ['@deepseek-ai/dsh-base', '@dsh-forge/forge', member],
      })
      expect(() =>
        assertInstallMutex(
          ctx,
          { comboMark: true },
          member,
          forgePresent(true),
        ),
      ).toThrow(/INV-3/)
    },
  )

  it.each(MEMBERS)(
    'bundle 正常装载：comboMark 在场 + bundles 名单无本包独立条目 → 放行（%s）',
    (member) => {
      const ctx = comboCtx({
        startedBundles: ['@deepseek-ai/dsh-base', '@dsh-forge/forge'],
      })
      expect(() =>
        assertInstallMutex(
          ctx,
          { comboMark: true },
          member,
          forgePresent(true),
        ),
      ).not.toThrow()
    },
  )

  it.each(MEMBERS)(
    '问询无人应答（forge 缺席，solo 正常单装）→ 放行（%s）',
    (member) => {
      expect(() =>
        assertInstallMutex(comboCtx(), {}, member, forgePresent(false)),
      ).not.toThrow()
      expect(() =>
        assertInstallMutex({}, {}, member, forgePresent(false)),
      ).not.toThrow()
    },
  )

  it.each(MEMBERS)(
    'profileContext 缺席/劣形（非 launcher 宿主）→ comboMark 在场即放行（fail-soft）（%s）',
    (member) => {
      expect(() =>
        assertInstallMutex(
          comboCtx(),
          { comboMark: true },
          member,
          forgePresent(true),
        ),
      ).not.toThrow()
    },
  )

  it.each(MEMBERS)(
    '问询闭包抛错视同缺席（fail-soft 不阻载正常激活）（%s）',
    (member) => {
      expect(() =>
        assertInstallMutex(comboCtx(), {}, member, () => {
          throw new Error('boom')
        }),
      ).not.toThrow()
    },
  )
})
