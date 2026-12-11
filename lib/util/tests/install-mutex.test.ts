// INV-3 安装互斥守卫对拍矩阵（真实 cordis Context，不用替身 ctx）：改造前固化为基线，
// 改造后同矩阵复跑，逐项 diff 为空。判据结果三形：放行 / Path A 报错 / Path B 报错。
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import {
  assertInstallMutex,
  FORGE_PKG,
  PROFILE_CONTEXT_SERVICE_KEY,
} from '../src/install-mutex.js'

const MEMBERS = [
  '@dsh-forge/expert-squad',
  '@dsh-forge/knowledge',
  '@dsh-forge/project',
  '@dsh-forge/spec',
  '@dsh-forge/task-loop',
] as const

/** 问询闭包（true = forge 已激活；false = 问询无人应答） */
const forgePresent = (present: boolean) => () => present

/** 真实 Context + launcher profileContext 名单（undefined = 服务缺席） */
const ctxWithBundles = (startedBundles?: readonly string[]): Context => {
  const ctx = new Context()
  if (startedBundles)
    ctx.provide(PROFILE_CONTEXT_SERVICE_KEY, { startedBundles })
  return ctx
}

/** 真实 Context，服务层读取抛错（问询之外的 Path B 读取段 fail-soft 路径） */
const ctxWithBrokenReflect = (): Context => {
  const ctx = new Context()
  Object.defineProperty(ctx, 'reflect', {
    get() {
      throw new Error('reflect broken')
    },
    configurable: true,
  })
  return ctx
}

describe('INV-3 安装互斥对拍矩阵（五成员参数化，真实 Context）', () => {
  it.each(MEMBERS)(
    '矩阵一：forge 缺席（问询无人应答）→ 放行（%s）',
    (member) => {
      expect(() =>
        assertInstallMutex(
          ctxWithBundles([FORGE_PKG, member]),
          {},
          member,
          forgePresent(false),
        ),
      ).not.toThrow()
    },
  )

  it.each(MEMBERS)(
    '矩阵二：探针命中 + comboMark 缺席 → Path A loud-fail（%s）',
    (member) => {
      expect(() =>
        assertInstallMutex(ctxWithBundles(), {}, member, forgePresent(true)),
      ).toThrow(/INV-3/)
      expect(() =>
        assertInstallMutex(
          ctxWithBundles(),
          undefined,
          member,
          forgePresent(true),
        ),
      ).toThrow(/solo patch 裸行越装/)
    },
  )

  it.each(MEMBERS)(
    '矩阵三：comboMark 命中 + 名单含双包（forge 与成员）→ Path B loud-fail（%s）',
    (member) => {
      expect(() =>
        assertInstallMutex(
          ctxWithBundles([FORGE_PKG, member]),
          { comboMark: true },
          member,
          forgePresent(true),
        ),
      ).toThrow(/INV-3/)
      expect(() =>
        assertInstallMutex(
          ctxWithBundles([FORGE_PKG, member]),
          { comboMark: true },
          member,
          forgePresent(true),
        ),
      ).toThrow(/名单在场/)
    },
  )

  it.each(MEMBERS)(
    '矩阵四：名单含 forge 不含成员（bundle 正常装载）→ 放行（%s）',
    (member) => {
      expect(() =>
        assertInstallMutex(
          ctxWithBundles([FORGE_PKG]),
          { comboMark: true },
          member,
          forgePresent(true),
        ),
      ).not.toThrow()
    },
  )

  it.each(MEMBERS)(
    '矩阵五：profileContext 缺席（非 launcher 宿主）→ 放行（%s）',
    (member) => {
      expect(() =>
        assertInstallMutex(
          ctxWithBundles(),
          { comboMark: true },
          member,
          forgePresent(true),
        ),
      ).not.toThrow()
    },
  )

  it.each(MEMBERS)(
    '矩阵六：名单劣形（startedBundles 非数组 / 服务载荷劣形）→ 放行（%s）',
    (member) => {
      const malformed = new Context()
      malformed.provide(PROFILE_CONTEXT_SERVICE_KEY, { startedBundles: 42 })
      expect(() =>
        assertInstallMutex(
          malformed,
          { comboMark: true },
          member,
          forgePresent(true),
        ),
      ).not.toThrow()
      const misshapen = new Context()
      misshapen.provide(PROFILE_CONTEXT_SERVICE_KEY, 'not-an-object')
      expect(() =>
        assertInstallMutex(
          misshapen,
          { comboMark: true },
          member,
          forgePresent(true),
        ),
      ).not.toThrow()
    },
  )

  it.each(MEMBERS)(
    '矩阵七：服务读取抛错（reflect.get 中断）→ 放行（%s）',
    (member) => {
      expect(() =>
        assertInstallMutex(
          ctxWithBrokenReflect(),
          { comboMark: true },
          member,
          forgePresent(true),
        ),
      ).not.toThrow()
      expect(() =>
        assertInstallMutex(ctxWithBrokenReflect(), {}, member, () => {
          throw new Error('probe boom')
        }),
      ).not.toThrow()
    },
  )
})
