// M2 批 0 改前行为快照（AC「目录键撞名时的处理与改动前一致」对照物——test-strategy §6）：
// 以当前 dirKeys.* 反射枚举机制（collectDeclaredDirKeys + mergeDeclarations +
// resolveDeclaredDirs）冻结撞名合并产物——改动后只允许机制替换、断言产物逐用例等价；
// 合并产物形态变化 = 行为变化，须回 spec 裁决而非就地改快照。
// 覆盖：两声明方同键（撞名不取先到者，解析期报错点名两方——bug 32532117）、
// 同方重复声明（声明时点覆盖）、条目对象合并语义（按声明方逐条保留，不浅合并）。
import { describe, expect, it } from 'vitest'
import type { ForgeDirDeclaration } from '@dsh-forge/lib-path'
import {
  collectDeclaredDirKeys,
  declaredDirKeys,
  declaredEntryOf,
  mergeDeclarations,
  resolveDeclaredDirs,
  type ReflectDeclarePullFace,
} from '../../host/dirs/anchors.js'

/** 合格条目样本（形状校验通过——description/deps/resolve 完整） */
function okEntry(label: string): {
  description: string
  deps: string[]
  resolve: (
    deps: Record<string, string>,
    params: Record<string, string>,
  ) => string
} {
  return {
    description: `${label} 条目`,
    deps: ['workspaceRoot'],
    resolve: (deps) => `${deps.workspaceRoot}/${label}`,
  }
}

/** 约定名集合 → 宿主 reflect 面替身（props 枚举 + get 取值——拉取缝消费形） */
function reflectOf(props: Record<string, unknown>): ReflectDeclarePullFace {
  return {
    props,
    get: (name: string) => props[name],
  }
}

const SOURCES = { dshHome: '', projectRoot: '', workspaceRoot: 'T:\\ws' }

describe('dirKeys 撞名行为快照（改前对照物——M2 批 0）', () => {
  it('两声明方同键：两条声明各自收集（不合并、不取先到者），解析期注册表报错点名两方', () => {
    const entryA = okEntry('alpha')
    const entryB = okEntry('beta')
    const pulled = collectDeclaredDirKeys(
      reflectOf({
        'dirKeys.alpha': { 'alpha.dir': entryA, 'shared.key': entryA },
        'dirKeys.beta': { 'shared.key': entryB },
      }),
    )
    // 合并产物 = 两条声明原样收集（各自 source 与条目对象不变）
    expect(pulled.map((d) => d.source)).toEqual([
      'dirKeys.alpha',
      'dirKeys.beta',
    ])
    expect((pulled[0]!.entries as Record<string, unknown>)['shared.key']).toBe(
      entryA,
    )
    expect((pulled[1]!.entries as Record<string, unknown>)['shared.key']).toBe(
      entryB,
    )
    // 解析期撞名 = 报错点名两个声明方（拒绝取先到者——bug 32532117）
    let message = ''
    try {
      resolveDeclaredDirs(pulled, SOURCES)
    } catch (cause) {
      message = cause instanceof Error ? cause.message : String(cause)
    }
    expect(message).toContain('撞名')
    expect(message).toContain('dirKeys.alpha')
    expect(message).toContain('dirKeys.beta')
  })

  it('同方重复声明：约定名取值随最新声明（声明时点覆盖——枚举面只见到当前值）', () => {
    const first = okEntry('v1')
    const second = okEntry('v2')
    // 第一次枚举 = 旧值
    const pulledFirst = collectDeclaredDirKeys(
      reflectOf({ 'dirKeys.alpha': { 'alpha.dir': first } }),
    )
    expect(
      (pulledFirst[0]!.entries as Record<string, unknown>)['alpha.dir'],
    ).toBe(first)
    // 同方重声明（reflect.provide 同名覆盖）后再枚举 = 新值，零残留
    const pulledSecond = collectDeclaredDirKeys(
      reflectOf({ 'dirKeys.alpha': { 'alpha.dir': second } }),
    )
    expect(pulledSecond.map((d) => d.source)).toEqual(['dirKeys.alpha'])
    expect(
      (pulledSecond[0]!.entries as Record<string, unknown>)['alpha.dir'],
    ).toBe(second)
    expect(
      (pulledSecond[0]!.entries as Record<string, unknown>)['alpha.dir'],
    ).not.toBe(first)
  })

  it('条目对象合并语义：按声明方逐条保留不浅合并——不同键在合并视图按键序追加，declaredEntryOf 首个含键声明胜', () => {
    const entryA = okEntry('alpha')
    const entryB = okEntry('beta')
    const pulled = collectDeclaredDirKeys(
      reflectOf({
        'dirKeys.alpha': { 'alpha.dir': entryA },
        'dirKeys.beta': { 'beta.dir': entryB },
      }),
    )
    const merged = mergeDeclarations(pulled)
    // 声明序：基座 + project 在前，第三方按拉取序追加
    expect(merged[0]!.source).toContain('forge')
    expect(merged.map((d) => d.source).slice(-2)).toEqual([
      'dirKeys.alpha',
      'dirKeys.beta',
    ])
    expect(declaredDirKeys(merged as ForgeDirDeclaration[]).slice(-2)).toEqual([
      'alpha.dir',
      'beta.dir',
    ])
    // 条目对象不跨声明方合并：各键仍指向各自声明方的原对象
    expect(declaredEntryOf(merged, 'alpha.dir')).toBe(entryA)
    expect(declaredEntryOf(merged, 'beta.dir')).toBe(entryB)
  })
})
