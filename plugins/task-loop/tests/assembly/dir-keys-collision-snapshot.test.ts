// dirKeys 消费侧行为快照（M2 事件化后——声明表 = 唯一数据源，反射枚举默认源已拆除）：
// 撞名合并产物断言逐用例等价保留（两声明方同键撞名报错点名两方——bug 32532117 / fb3777a4、
// 同方重复声明覆盖、条目对象按声明方逐条保留不浅合并）。
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ForgeDirDeclaration } from '@dsh-forge/lib-path'
import { createDefaultResolveWorkerContext } from '../../host/assembly/default-assembly.js'
import { createDirKeysTable } from '../../host/assembly/dir-keys-table.js'

/** 合格条目样本（形状校验通过，无打点——声明表单测用） */
function plainEntry(label: string): {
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
    resolve: (deps) => join(deps.workspaceRoot ?? '', label),
  }
}

type AssemblyDiag = { line: string; level?: string }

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
      return join(deps.workspaceRoot ?? '', label)
    },
  }
}

/** 声明行装配（source + 条目集——DirKeysDeclaredPayload 同形） */
function row(
  source: string,
  entries: Record<string, unknown>,
): ForgeDirDeclaration {
  return { source, entries } as unknown as ForgeDirDeclaration
}

describe('task-loop dirKeys 消费行为（声明表快照 = 唯一数据源）', () => {
  it('两声明方同键：合并产物 = 撞名报错点名两方 → 规格段降级省略（不取先到者——bug 32532117）', async () => {
    const calls: string[] = []
    const alpha = trackedEntry('alpha', calls)
    const beta = trackedEntry('beta', calls)
    const diag: AssemblyDiag[] = []
    const ws = mkdtempSync(join(tmpdir(), 'snap-collide-ws-'))
    const resolve = createDefaultResolveWorkerContext({
      containerDirOf: () => mkdtempSync(join(tmpdir(), 'snap-collide-c-')),
      resolveWsPath: () => ws,
      declarationsOf: () => [
        row('dirKeys.alpha', { 'spec.dir': alpha }),
        row('dirKeys.beta', { 'spec.dir': beta }),
      ],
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

  it('同方重复声明：表覆盖旧行，消费只见最新条目对象（声明时点覆盖——零旧值残留）', async () => {
    const callsOld: string[] = []
    const callsNew: string[] = []
    const table = createDirKeysTable()
    const wsOld = mkdtempSync(join(tmpdir(), 'snap-redcl-ws-old-'))
    mkdirSync(join(wsOld, 'old'), { recursive: true }) // 锚点段在盘探测前置（specDir 解析值）
    const mkResolve = (wsDir: string) =>
      createDefaultResolveWorkerContext({
        containerDirOf: () => mkdtempSync(join(tmpdir(), 'snap-redcl-c-')),
        resolveWsPath: () => wsDir,
        declarationsOf: () => table.snapshot(),
        dshHome: 'T:\\dsh-home',
      })
    // 第一次声明（旧值）：解析消费旧条目对象
    table.declare('dirKeys.spec', {
      'spec.dir': trackedEntry('old', callsOld),
    })
    const textOld = await mkResolve(wsOld)('proj-key', { slug: 'feat-x' }, '1')
    expect(callsOld).toEqual(['old'])
    expect(textOld).toContain(join(wsOld, 'old'))
    // 同方重声明（declared 事件同 declarer 覆盖落行）后再消费 = 新条目对象，零旧值残留
    const wsNew = mkdtempSync(join(tmpdir(), 'snap-redcl-ws-new-'))
    mkdirSync(join(wsNew, 'new'), { recursive: true }) // 锚点段在盘探测前置
    table.declare('dirKeys.spec', {
      'spec.dir': trackedEntry('new', callsNew),
    })
    const textNew = await mkResolve(wsNew)('proj-key', { slug: 'feat-x' }, '1')
    expect(callsNew).toEqual(['new'])
    expect(textNew).toContain(join(wsNew, 'new'))
    expect(callsOld).toEqual(['old']) // 旧条目对象零再消费
  })

  it('条目对象合并语义：按声明方逐条保留不浅合并——同键消费的条目 = 其声明方的原对象', async () => {
    const calls: string[] = []
    const ws = mkdtempSync(join(tmpdir(), 'snap-merge-ws-'))
    mkdirSync(join(ws, 'alpha'), { recursive: true }) // 锚点段在盘探测前置
    const resolve = createDefaultResolveWorkerContext({
      containerDirOf: () => mkdtempSync(join(tmpdir(), 'snap-merge-c-')),
      resolveWsPath: () => ws,
      declarationsOf: () => [
        row('dirKeys.alpha', {
          'spec.dir': trackedEntry('alpha', calls),
        }),
        row('dirKeys.beta', {
          'beta.extra': trackedEntry('beta', calls), // 闭包外键——不参与解析
        }),
      ],
      dshHome: 'T:\\dsh-home',
    })
    const text = await resolve('proj-key', { slug: 'feat-x' }, '1')
    // spec.dir 只由 alpha 声明——消费 alpha 的条目对象；beta 条目对象未被牵连消费
    expect(text).toContain(join(ws, 'alpha'))
    expect(calls).toEqual(['alpha'])
  })
})

describe('task-loop dirKeys 声明表（M2 §5.1——键 = 声明方名，握手事件为唯一来源）', () => {
  it('零声明事件 = 表空（反射枚举默认源已拆除——默认声明闭包/注入缝退役，bug def63c1e）', () => {
    expect(createDirKeysTable().snapshot()).toEqual([])
  })

  it('声明事件落行后快照含该行；同方重复声明覆盖旧行（幂等）；撤回删行；快照按声明序逐行原样收集', () => {
    const table = createDirKeysTable()
    table.declare('dirKeys.alpha', { 'alpha.dir': plainEntry('v1') })
    const rowsAfterDeclare = table.snapshot()
    expect(rowsAfterDeclare.map((d) => d.source)).toEqual(['dirKeys.alpha'])
    table.declare('dirKeys.beta', { 'beta.dir': plainEntry('beta') })
    // 同方重声明 = 覆盖（不追加第二行）
    table.declare('dirKeys.alpha', { 'alpha.dir': plainEntry('v2') })
    const rows = table.snapshot()
    expect(rows.map((d) => d.source)).toEqual(['dirKeys.alpha', 'dirKeys.beta'])
    expect(
      (
        (rows[0]!.entries as Record<string, unknown>)['alpha.dir'] as {
          description: string
        }
      ).description,
    ).toContain('v2')
    // 撤回删行；无此行 = 幂等 no-op
    table.withdraw('dirKeys.alpha')
    table.withdraw('dirKeys.gamma')
    expect(table.snapshot().map((d) => d.source)).toEqual(['dirKeys.beta'])
  })
})
