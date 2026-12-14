// forge-remote-namespaces 单源单测（plugin-interaction-contract-m3 任务 8）：
// 全集清单内容（含死名钉与 forgeKnowledge 回归钉）、三形态归一取法（Map → namespaces 对象 → 顶层属性）、
// 通道段全集映射、必选子集声明类型形状。纯函数零依赖，直测无需宿主。
import { describe, expect, it } from 'vitest'
import {
  FORGE_CHANNEL_SEG_NAMESPACE,
  FORGE_REMOTE_NAMESPACES,
  namespaceFaceOf,
  typedNamespaceFaceOf,
  type ForgeNamespace,
  type ForgeRemoteFace,
  type ForgeRequiredSubset,
} from './forge-remote-namespaces.js'

const probeFace = () => ({ probe: () => null })

type TypedViewFace = {
  readonly forgeTasks?: { list: () => { ok: true; value: string } }
  readonly forgeDirs?: { facts: () => { ok: true; value: string } }
}

describe('FORGE_REMOTE_NAMESPACES 全集', () => {
  it('恰为八个存活契约键——forgeKnowledge 回归在场，forgeDocs/forgeSettings 死名不在集内', () => {
    expect([...FORGE_REMOTE_NAMESPACES]).toEqual([
      'forgeProjects',
      'forgeFs',
      'forgeBugs',
      'forgeWorktree',
      'forgeDirs',
      'forgeSpecs',
      'forgeTasks',
      'forgeKnowledge',
    ])
    expect(FORGE_REMOTE_NAMESPACES).not.toContain('forgeDocs')
    expect(FORGE_REMOTE_NAMESPACES).toContain('forgeKnowledge')
    expect(FORGE_REMOTE_NAMESPACES).not.toContain('forgeSettings')
  })
})

describe('namespaceFaceOf 三形态回退', () => {
  it('remote.namespaces Map（entry {service}）→ 取 service', () => {
    const face = {
      namespaces: new Map([['forgeTasks', { service: probeFace() }]]),
    }
    const namespaces = face.namespaces as Map<
      string,
      { service: ReturnType<typeof probeFace> }
    >
    const expected = namespaces.get('forgeTasks')?.service
    expect(namespaceFaceOf(face, 'forgeTasks')).toBe(expected)
  })

  it('namespaces 普通对象形态 → 直取属性', () => {
    const face = { namespaces: { forgeDirs: probeFace() } }
    expect(namespaceFaceOf(face, 'forgeDirs')).toBe(face.namespaces.forgeDirs)
  })

  it('顶层属性形态 → 直取属性（回退位）', () => {
    const face = { forgeSpecs: probeFace() }
    expect(namespaceFaceOf(face, 'forgeSpecs')).toBe(face.forgeSpecs)
  })

  it('三形态全缺席（namespaces 容器缺席且顶层无该族）→ 降级 undefined 不抛错', () => {
    const face: ForgeRemoteFace = {}
    Object.assign(face, { unrelatedHolder: probeFace() })
    expect(namespaceFaceOf(face, 'forgeTasks')).toBeUndefined()
  })

  it('输入劣形（namespaces 与顶层属性均为原始值/null）→ 降级 undefined 不抛错', () => {
    const primitiveHolder: ForgeRemoteFace = {}
    Object.assign(primitiveHolder, { namespaces: 'str', forgeTasks: 42 })
    expect(namespaceFaceOf(primitiveHolder, 'forgeTasks')).toBeUndefined()

    const nullHolder: ForgeRemoteFace = {}
    Object.assign(nullHolder, { namespaces: null })
    expect(namespaceFaceOf(nullHolder, 'forgeTasks')).toBeUndefined()
  })

  it('缺席/劣形 → undefined', () => {
    expect(namespaceFaceOf({}, 'forgeTasks')).toBeUndefined()
    expect(namespaceFaceOf({ namespaces: {} }, 'forgeTasks')).toBeUndefined()
    expect(
      namespaceFaceOf(
        { namespaces: new Map([['forgeTasks', {}]]) },
        'forgeTasks',
      ),
    ).toBeUndefined()
    expect(
      namespaceFaceOf(
        { namespaces: new Map([['forgeTasks', { service: null }]]) },
        'forgeTasks',
      ),
    ).toBeUndefined()
    expect(
      namespaceFaceOf(
        { namespaces: new Map([['forgeTasks', { service: 'str' }]]) },
        'forgeTasks',
      ),
    ).toBeUndefined()
  })
})

describe('FORGE_CHANNEL_SEG_NAMESPACE 全集映射', () => {
  it('通道段与 namespace 全集一一对应，forgeKnowledge 段在场，死名段 docs/settings 不在', () => {
    const segs = Object.keys(FORGE_CHANNEL_SEG_NAMESPACE)
    expect(segs).toEqual([
      'projects',
      'fs',
      'bugs',
      'worktree',
      'dirs',
      'specs',
      'tasks',
      'knowledge',
    ])
    for (const seg of segs)
      expect(FORGE_REMOTE_NAMESPACES).toContain(
        FORGE_CHANNEL_SEG_NAMESPACE[seg],
      )
    expect(FORGE_CHANNEL_SEG_NAMESPACE['knowledge']).toBe('forgeKnowledge')
    expect(segs).not.toContain('docs')
    expect(segs).not.toContain('settings')
  })
})

describe('ForgeRequiredSubset 声明形状', () => {
  it('两插件必选子集均为全集的子集（类型面钉——required 项必属 ForgeNamespace）', () => {
    const subsets: readonly ForgeRequiredSubset[] = [
      {
        required: ['forgeProjects', 'forgeFs', 'forgeBugs', 'forgeWorktree'],
      },
      { required: ['forgeWorktree'] },
    ]
    for (const { required } of subsets)
      for (const ns of required)
        expect(FORGE_REMOTE_NAMESPACES).toContain(ns as ForgeNamespace)
  })
})

describe('typedNamespaceFaceOf 调用方供型读取', () => {
  it('顶层属性形态：出参 = 调用方视图对应族的方法面类型', () => {
    const face: TypedViewFace = {
      forgeTasks: { list: () => ({ ok: true, value: 'v' }) },
    }
    const ns = typedNamespaceFaceOf(face, 'forgeTasks')
    expect(ns).toBe(face.forgeTasks)
    expect(typeof ns?.list).toBe('function')
  })

  it('namespaces Map 形态容器：运行期三形态回退与冻结面 namespaceFaceOf 同源', () => {
    const service = { facts: () => ({ ok: true, value: 'v' }) }
    const face = {
      namespaces: new Map([['forgeDirs', { service }]]),
    }
    expect(typedNamespaceFaceOf(face, 'forgeDirs')).toBe(service)
  })

  it('缺席族 = undefined 诚实降级零抛错', () => {
    const face: TypedViewFace = {
      forgeTasks: { list: () => ({ ok: true, value: 'v' }) },
    }
    expect(typedNamespaceFaceOf(face, 'forgeDirs')).toBeUndefined()
    expect(typedNamespaceFaceOf({}, 'forgeTasks')).toBeUndefined()
  })
})
