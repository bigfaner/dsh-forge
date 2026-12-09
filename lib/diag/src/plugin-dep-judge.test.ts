// 判定纯函数单测——直构快照，不依赖 cordis。覆盖：
// state 1 / state 2 不报（AC：正常激活与过渡态零诊断）、同入参两次求值 deep-equal
//（AC：无记忆）、topLevel 决定 error/warn、多键缺席一次报全且保序、空 injectKeys 不报。
import { describe, expect, it } from 'vitest'
import {
  judgePluginDepAbsence,
  type FiberDepSnapshot,
} from './plugin-dep-judge.js'

function fiber(
  overrides: Partial<FiberDepSnapshot> & Pick<FiberDepSnapshot, 'uid'>,
): FiberDepSnapshot {
  return {
    name: `fiber-${overrides.uid}`,
    state: 0,
    injectKeys: [],
    topLevel: false,
    ...overrides,
  }
}

describe('judgePluginDepAbsence', () => {
  it('state 为 1（过渡态）的快照输出为空', () => {
    const fibers = [fiber({ uid: 1, state: 1, injectKeys: ['absent-service'] })]
    expect(judgePluginDepAbsence(fibers, new Set())).toEqual([])
  })

  it('state 为 2（正常激活）的快照输出为空', () => {
    const fibers = [fiber({ uid: 1, state: 2, injectKeys: ['absent-service'] })]
    expect(judgePluginDepAbsence(fibers, new Set())).toEqual([])
  })

  it('连续两次相同入参求值，输出 deep-equal', () => {
    const fibers = [
      fiber({ uid: 1, name: 'top', topLevel: true, injectKeys: ['a', 'b'] }),
      fiber({ uid: 2, injectKeys: ['a'] }),
    ]
    const readyKeys = new Set<string>()
    expect(judgePluginDepAbsence(fibers, readyKeys)).toEqual(
      judgePluginDepAbsence(fibers, readyKeys),
    )
  })

  it('topLevel 为 true 报 error，为 false 报 warn', () => {
    const fibers = [
      fiber({ uid: 1, name: 'top-plugin', topLevel: true, injectKeys: ['s'] }),
      fiber({
        uid: 2,
        name: 'child-fiber',
        topLevel: false,
        injectKeys: ['s'],
      }),
    ]
    const result = judgePluginDepAbsence(fibers, new Set())
    expect(result).toHaveLength(2)
    expect(result[0]).toEqual({
      uid: 1,
      name: 'top-plugin',
      level: 'error',
      missingKeys: ['s'],
    })
    expect(result[1]).toEqual({
      uid: 2,
      name: 'child-fiber',
      level: 'warn',
      missingKeys: ['s'],
    })
  })

  it('多键缺席一次报全且保持 injectKeys 原序', () => {
    const fibers = [
      fiber({
        uid: 1,
        topLevel: true,
        injectKeys: ['k1', 'ready', 'k2', 'k3'],
      }),
    ]
    const result = judgePluginDepAbsence(fibers, new Set(['ready']))
    expect(result).toEqual([
      {
        uid: 1,
        name: 'fiber-1',
        level: 'error',
        missingKeys: ['k1', 'k2', 'k3'],
      },
    ])
  })

  it('injectKeys 为空（无依赖声明）不报', () => {
    const fibers = [fiber({ uid: 1, topLevel: true })]
    expect(judgePluginDepAbsence(fibers, new Set())).toEqual([])
  })

  it('依赖齐全（键全部就绪）不报', () => {
    const fibers = [fiber({ uid: 1, topLevel: true, injectKeys: ['a', 'b'] })]
    expect(judgePluginDepAbsence(fibers, new Set(['a', 'b']))).toEqual([])
  })
})
