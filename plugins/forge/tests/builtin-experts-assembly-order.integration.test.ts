// 装配序集成形态断言（spec AC「声明方先装载与 expert-squad 先装载
// 两种顺序下档案都登记成功」）：四件消费插件（spec/task-loop/forge/knowledge）的声明
// 广播与 expert-squad 侧请求补发双向握手，两种装载序下 (插件名, 目录) 收敛一致。
//   形态A：expert-squad 先行（监听挂接 + 启动请求广播）→ 四声明方
//   形态B：四声明方先行（声明暂无人接收）→ expert-squad 挂监听 + 启动
//     请求广播 → 各声明方经 expert-roots-request 补发监听幂等补发一次
// 机械：fake 事件总线（emit 同步派发 / on 挂接）；expert-squad 侧 = onForgeExpertRootDeclared
// 监听替身（真实 expert-squad 侧收敛归 expert-squad 包 expert-roots-handshake 集成测试）；
// 声明真值断言 = 各包真实随包 experts/ 目录的 .md 档案键集。
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  emitForgeExpertRootsRequest,
  onForgeExpertRootDeclared,
  type PluginEventEmit,
  type PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import { declareBuiltinExpertsRoot as declareForge } from '../host/index.js'
import { declareBuiltinExpertsRoot as declareKnowledge } from '../../knowledge/host/index.js'
import type { KnowledgeContextFace } from '../../knowledge/host/tools/faces.js'
import { declareBuiltinExpertsRoot as declareSpec } from '../../spec/host/index.js'
import { declareBuiltinExpertsRoot as declareTaskLoop } from '../../task-loop/host/index.js'

const expertsDirOf = (pkg: string): string =>
  fileURLToPath(new URL(`../../${pkg}/experts/`, import.meta.url))

const keysOf = (dir: string): string[] =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .map((f) => f.replace(/\.md$/, ''))
    .sort()

interface Declaration {
  pluginName: string
  dir: string
}

/**
 * fake 共享事件总线：on 挂接 / emit 同步派发（emit 契约——声明事件无人接收即丢失，
 * 与 cordis emit 分发语义一致）。
 */
function makeSharedHost(): {
  busEmit: PluginEventEmit
  busOn: PluginEventOn
  makeCtx(): { emit: PluginEventEmit; on: PluginEventOn }
} {
  const listeners = new Map<string, Array<Parameters<PluginEventOn>[1]>>()
  const busOn: PluginEventOn = (event, listener) => {
    const list = listeners.get(event) ?? []
    list.push(listener)
    listeners.set(event, list)
    return () => {
      const at = list.indexOf(listener)
      if (at >= 0) list.splice(at, 1)
    }
  }
  const busEmit: PluginEventEmit = (event, payload) => {
    for (const listener of listeners.get(event) ?? []) listener(payload)
  }
  return { busEmit, busOn, makeCtx: () => ({ emit: busEmit, on: busOn }) }
}

/** expert-squad 侧替身：挂声明登记监听（幂等键 = 插件名 + 目录），返回启动动作。 */
function mountSquad(host: ReturnType<typeof makeSharedHost>): {
  received: Declaration[]
  startup: () => void
} {
  const received: Declaration[] = []
  const seen = new Set<string>()
  onForgeExpertRootDeclared(host.makeCtx().on, (payload) => {
    const key = `${payload.pluginName}|${payload.dir}`
    if (seen.has(key)) return // 幂等短路（与 expert-squad 登记面同键）
    seen.add(key)
    received.push(payload)
  })
  return {
    received,
    // expert-squad apply await 后的启动请求广播（声明方各补发一次）
    startup: () => emitForgeExpertRootsRequest(host.busEmit, {}),
  }
}

/** 按给定 expert-squad 启动位次跑装配（0 = 先行，4 = 四声明方全后）。 */
function runAssembly(squadAt: number): Declaration[] {
  const host = makeSharedHost()
  const squad = mountSquad(host)
  const diag = (): void => {}
  const declarers: Array<() => void> = [
    () => declareForge(host.makeCtx()),
    () => declareSpec(host.makeCtx(), diag),
    () => declareTaskLoop(host.makeCtx(), diag),
    () =>
      declareKnowledge(
        Object.assign({} as KnowledgeContextFace, {
          emit: host.busEmit,
          on: host.busOn,
        }),
      ),
  ]
  let squadStarted = false
  for (let i = 0; i <= declarers.length; i++) {
    if (i === squadAt) {
      squad.startup()
      squadStarted = true
      continue
    }
    declarers[squadStarted ? i - 1 : i]!()
  }
  if (!squadStarted) squad.startup()
  return squad.received
}

const expectedByPlugin = (
  declarations: readonly Declaration[],
  pkg: string,
): string[] => {
  const hits = declarations.filter((d) =>
    d.dir.replace(/\\/g, '/').includes(`/${pkg}/experts/`),
  )
  expect(hits, `${pkg} 声明恰收敛一次`).toHaveLength(1)
  return keysOf(hits[0]!.dir)
}

describe.each([
  ['形态A——裁决②序修正后（expert-squad 先行）', 0],
  ['形态B——旧序（expert-squad 最后启动，请求补发兜底）', 4],
])('装配序集成形态（M2 experts 事件化）——%s', (_label, squadAt) => {
  it('两序下 (插件名, 目录) 均收敛齐四包，键集 = task-loop 16 + spec 6 + knowledge 1 + forge 6', () => {
    const declarations = runAssembly(squadAt)
    expect(declarations, '四包各收敛一次').toHaveLength(4)
    expect(expectedByPlugin(declarations, 'task-loop')).toHaveLength(16)
    expect(expectedByPlugin(declarations, 'spec')).toHaveLength(6)
    expect(expectedByPlugin(declarations, 'knowledge')).toHaveLength(1)
    expect(expectedByPlugin(declarations, 'forge')).toHaveLength(6)
    // 全集 = 四包随包档案并集（面板可见键集真值）
    const union = [
      ...keysOf(expertsDirOf('task-loop')),
      ...keysOf(expertsDirOf('spec')),
      ...keysOf(expertsDirOf('knowledge')),
      ...keysOf(expertsDirOf('forge')),
    ].sort()
    expect(union).toHaveLength(29)
  })

  it('载荷契约：pluginName 与 dir 一一对应真实随包目录', () => {
    const declarations = runAssembly(squadAt)
    const byPkg = new Map(
      declarations.map((d) => [d.pluginName, d.dir] as const),
    )
    expect([...byPkg.keys()].sort()).toEqual([
      '@dsh-forge/forge',
      '@dsh-forge/knowledge',
      '@dsh-forge/spec',
      '@dsh-forge/task-loop',
    ])
    for (const [pkg, dir] of byPkg) {
      const short = pkg.replace('@dsh-forge/', '')
      expect(dir.replace(/\\/g, '/')).toContain(`/${short}/experts/`)
      expect(existsDir(dir)).toBe(true)
    }
  })
})

function existsDir(dir: string): boolean {
  try {
    return readdirSync(dir).length >= 0
  } catch {
    return false
  }
}
