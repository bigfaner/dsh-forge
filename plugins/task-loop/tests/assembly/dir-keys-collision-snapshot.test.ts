// M2 批 0 改前行为快照（AC「目录键撞名时的处理与改动前一致」对照物——test-strategy §6）：
// 以当前 dirKeys.* 反射拉缝（resolveSpecDirViaRegistry——default-assembly 枚举宿主 reflect
// props 约定名）冻结撞名合并产物——改动后只允许机制替换、断言产物逐用例等价；合并产物
// 形态变化 = 行为变化，须回 spec 裁决而非就地改快照。
// 覆盖：两声明方同键（撞名不取先到者，解析期报错点名两方——bug 32532117 / fb3777a4）、
// 同方重复声明（声明时点覆盖）、条目对象合并语义（按声明方逐条保留，不浅合并）。
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createDefaultResolveWorkerContext } from '../../host/assembly/default-assembly.js'

type AssemblyDiag = { line: string; level?: string }

/** 约定名集合 → 宿主 reflect 面替身（props 枚举 + get 取值——拉取缝消费形） */
function reflectOf(props: Record<string, unknown>): {
  props: Record<string, unknown>
  get: (name: string) => unknown
} {
  const reflect = {
    props,
    get: (name: string): unknown => reflect.props[name],
  }
  return reflect
}

/** 合格条目样本（形状校验通过），resolve 打点供「哪个条目对象被消费」断言 */
function trackedEntry(
  label: string,
  calls: string[],
): {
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
    resolve: (deps) => {
      calls.push(label)
      return join(deps.workspaceRoot, label)
    },
  }
}

describe('task-loop dirKeys 撞名行为快照（改前对照物——M2 批 0）', () => {
  it('两声明方同键：合并产物 = 撞名报错点名两方 → 规格段降级省略（不取先到者——bug 32532117）', async () => {
    const calls: string[] = []
    const alpha = trackedEntry('alpha', calls)
    const beta = trackedEntry('beta', calls)
    const diag: AssemblyDiag[] = []
    const ws = mkdtempSync(join(tmpdir(), 'snap-collide-ws-'))
    const resolve = createDefaultResolveWorkerContext({
      containerDirOf: () => mkdtempSync(join(tmpdir(), 'snap-collide-c-')),
      resolveWsPath: () => ws,
      reflectOf: () =>
        reflectOf({
          'dirKeys.alpha': { 'spec.dir': alpha },
          'dirKeys.beta': { 'spec.dir': beta },
        }),
      dshHome: 'T:\\dsh-home',
      diag: (line, level) => diag.push({ line, level }),
    })
    const text = await resolve('proj-key', { slug: 'feat-x' }, '1')
    // 合并产物 = 解析降级：规格段省略、任何一方 resolve 都不被消费（拒绝取先到者）
    expect(text).not.toContain('spec.dir——')
    expect(calls).toEqual([])
    expect(
      diag.filter(
        (d) =>
          d.level === 'warn' &&
          d.line.includes('dirKeys.alpha') &&
          d.line.includes('dirKeys.beta'),
      ),
      '撞名 warn 点名两个声明方',
    ).toHaveLength(1)
  })

  it('同方重复声明：约定名取值随最新声明（声明时点覆盖——消费只见最新条目，零旧值残留）', async () => {
    const callsOld: string[] = []
    const callsNew: string[] = []
    const mk = (calls: string[], label: string) => ({
      props: { 'dirKeys.spec': { 'spec.dir': trackedEntry(label, calls) } },
    })
    // 第一次声明（旧值）：解析消费旧条目对象
    const wsOld = mkdtempSync(join(tmpdir(), 'snap-redcl-ws-old-'))
    mkdirSync(join(wsOld, 'old'), { recursive: true }) // 锚点段在盘探测前置（specDir 解析值）
    const resolveOld = createDefaultResolveWorkerContext({
      containerDirOf: () => mkdtempSync(join(tmpdir(), 'snap-redcl-c-')),
      resolveWsPath: () => wsOld,
      reflectOf: () => reflectOf(mk(callsOld, 'old').props),
      dshHome: 'T:\\dsh-home',
    })
    const textOld = await resolveOld('proj-key', { slug: 'feat-x' }, '1')
    expect(callsOld).toEqual(['old'])
    expect(textOld).toContain(join(wsOld, 'old'))
    // 同方重声明（reflect.provide 同名覆盖）后再消费 = 新条目对象，零旧值残留
    const wsNew = mkdtempSync(join(tmpdir(), 'snap-redcl-ws-new-'))
    mkdirSync(join(wsNew, 'new'), { recursive: true }) // 锚点段在盘探测前置
    const resolveNew = createDefaultResolveWorkerContext({
      containerDirOf: () => mkdtempSync(join(tmpdir(), 'snap-redcl-c2-')),
      resolveWsPath: () => wsNew,
      reflectOf: () => reflectOf(mk(callsNew, 'new').props),
      dshHome: 'T:\\dsh-home',
    })
    const textNew = await resolveNew('proj-key', { slug: 'feat-x' }, '1')
    expect(callsNew).toEqual(['new'])
    expect(textNew).toContain(join(wsNew, 'new'))
  })

  it('条目对象合并语义：按声明方逐条保留不浅合并——同键消费的条目 = 其声明方的原对象', async () => {
    const calls: string[] = []
    const ws = mkdtempSync(join(tmpdir(), 'snap-merge-ws-'))
    mkdirSync(join(ws, 'alpha'), { recursive: true }) // 锚点段在盘探测前置
    const resolve = createDefaultResolveWorkerContext({
      containerDirOf: () => mkdtempSync(join(tmpdir(), 'snap-merge-c-')),
      resolveWsPath: () => ws,
      reflectOf: () =>
        reflectOf({
          'dirKeys.alpha': { 'spec.dir': trackedEntry('alpha', calls) },
          'dirKeys.beta': {
            'beta.extra': trackedEntry('beta', calls), // 闭包外键——不参与解析
          },
        }),
      dshHome: 'T:\\dsh-home',
    })
    const text = await resolve('proj-key', { slug: 'feat-x' }, '1')
    // spec.dir 只由 alpha 声明——消费 alpha 的条目对象；beta 条目对象未被牵连消费
    expect(text).toContain(join(ws, 'alpha'))
    expect(calls).toEqual(['alpha'])
  })
})
