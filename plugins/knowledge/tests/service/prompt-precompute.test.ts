// 集成测试——动态域段提前计算（knowledge-worktree-multi-checkout design §1.5 / AC 5.1·5.2·5.3）：
// agent/created（serial——会话创建时预热落表，先于首步装配已核实）+ agent/pre-step（waterfall——
// 每步重算覆盖，监听体必须调 next()）；真实 sqlite 注册库 + project 端口替身（关系表替身可运行中
// 改写）+ 总线替身（serial / waterfall 派发语义与官方一致）。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { FORGE_PROJECT_PORTS_QUERY } from '@dsh-forge/lib-api/plugin-events'
import type {
  PluginEventEmit,
  PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import { canonicalizePath } from '@dsh-forge/lib-path'
import {
  createOwnershipResolver,
  registerKnowledgePromptPrecompute,
} from '../../host/index.js'
import {
  createKnowledgeDomainsText,
  type KnowledgeAssembleContext,
  type KnowledgePromptBindDeps,
} from '../../host/service/session-prompt.js'
import {
  createKnowledgeRegistry,
  openKnowledgeDatabase,
} from '../../host/storage/index.js'
import { createKnowledgeService } from '../../host/service/service.js'
import { domainTreeIndexOf } from '../../host/service/internal.js'
import type { Database } from '@dsh-forge/lib-db'

const MAIN_A = 'C:/pre-comp/proj-a'
const MAIN_B = 'C:/pre-comp/proj-b'
const WT = `${MAIN_A}/.forge/worktrees/wt-a`
const PROJECT_A = 'p-precomp-a'
const PROJECT_B = 'p-precomp-b'

type PreStepListener = (
  payload: KnowledgeAssembleContext,
  next?: () => Promise<{ kind: string }>,
) => ReturnType<Parameters<PluginEventOn>[1]>

/** 事件总线替身：serial（agent/created——逐监听 await，抛错即断）与 waterfall
 * （agent/pre-step——next 链式委托）两种派发语义，与官方 runtime-types 对齐 */
function busStub() {
  const listeners = new Map<string, PreStepListener[]>()
  const busOn: PluginEventOn = (event, handler) => {
    const list = listeners.get(event) ?? []
    list.push(handler)
    listeners.set(event, list)
    return () => {
      const current = listeners.get(event) ?? []
      listeners.set(
        event,
        current.filter((h) => h !== handler),
      )
    }
  }
  const emitSerial = async (
    event: string,
    payload: KnowledgeAssembleContext,
  ) => {
    for (const listener of listeners.get(event) ?? []) await listener(payload)
  }
  const emitWaterfall = async (
    event: string,
    payload: KnowledgeAssembleContext,
  ): Promise<{ kind: string; baseNextCalled: boolean }> => {
    let baseNextCalled = false
    let next: () => Promise<{ kind: string }> = async () => {
      baseNextCalled = true
      return { kind: 'accept' }
    }
    for (const listener of [...(listeners.get(event) ?? [])].reverse()) {
      const innerNext = next
      next = () => listener(payload, innerNext) as Promise<{ kind: string }>
    }
    const decision = await next()
    return { kind: decision.kind, baseNextCalled }
  }
  return { busOn, emitSerial, emitWaterfall }
}

/** 关系表替身（端口 mainPathOf 的取数源——运行中可改写，供 5.2 每步重算用例） */
const relationTable = { mainOf: MAIN_A }

/** project 端口替身：serial 应答 forge/project-ports-query 快照（形状 { 'forge.projects': { mainPathOf } }） */
const portsEmit: PluginEventEmit = (event) => {
  if (event !== FORGE_PROJECT_PORTS_QUERY) return undefined
  return Promise.resolve({
    'forge.projects': {
      mainPathOf: (cwd: string) =>
        cwd === WT ? relationTable.mainOf : undefined,
    },
  })
}

const agentPayloadOf = (cwd: string): KnowledgeAssembleContext => ({
  agent: { session: { id: 's-precomp', header: { cwd } } },
})

describe('动态域段提前计算（agent/created 预热 + pre-step 重算）', () => {
  let home: string
  let db: Database
  let service: ReturnType<typeof createKnowledgeService>

  const writeQ = (projectId: string, title: string, domain: string) =>
    ({
      projectId,
      title,
      summary: 's',
      keywords: [`precomp-${domain}`],
      body: 'b',
      domain,
      necessity: { stable: true, nonTrivial: true, value: true },
    }) as const

  beforeAll(async () => {
    home = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-precomp-'))
    db = openKnowledgeDatabase(join(home, 'knowledge.db'))
    const registry = createKnowledgeRegistry(db)
    registry.upsert(MAIN_A, join(MAIN_A, '.knowledge'), PROJECT_A)
    registry.upsert(MAIN_B, join(MAIN_B, '.knowledge'), PROJECT_B)
    service = createKnowledgeService({
      db,
      resolveWsPath: (id) =>
        id === PROJECT_A ? MAIN_A : id === PROJECT_B ? MAIN_B : undefined,
      emit: () => {},
    })
    await service.write(writeQ(PROJECT_A, 'PreComp Seed A', 'conventions'))
    await service.write(writeQ(PROJECT_B, 'PreComp Seed B', 'lessons'))
  })

  afterAll(() => {
    db.close()
    rmSync(home, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 50,
    })
  })

  /** 与装配缝同口径的段求值供数面（结果表现读 + 同步两级回落 = registryQuery） */
  function mountDeps(): KnowledgePromptBindDeps {
    const registry = createKnowledgeRegistry(db)
    return {
      resolvePrecomputedWsPath: () => undefined,
      resolveWsPathSync: (cwd) => registry.registryQuery(cwd),
      isRegistered: (wsPath) => registry.findByWsPath(wsPath) !== undefined,
      topDomains: (wsPath) => domainTreeIndexOf(db, wsPath),
    }
  }

  it('5.1 会话创建（agent/serial 预热落表）后第一步域段读到主检出域树', async () => {
    const bus = busStub()
    const table = new Map<string, string>()
    const resolver = createOwnershipResolver({
      portsQueryEmit: portsEmit,
      registryQuery: () => undefined,
    })
    registerKnowledgePromptPrecompute({
      busOn: bus.busOn,
      resolveMainPath: resolver.resolveMainPath,
      table,
      emit: () => {},
    })
    // 官方时序：serial 派发 await 全部监听完成（预热落表），才放行首步 assemble。
    await bus.emitSerial('agent/created', agentPayloadOf(WT))
    const text = createKnowledgeDomainsText({
      ...mountDeps(),
      resolvePrecomputedWsPath: (cwd) => table.get(cwd),
    })
    const firstStep = text(agentPayloadOf(WT))
    expect(firstStep).toContain('conventions —')
    // 预热写的是主检出归属：表值 = 主检出 wsPath（canonical 化），非 worktree 自身
    expect(table.get(WT)).toBe(canonicalizePath(MAIN_A))
  })

  it('5.2 每步 agent/pre-step 重算覆盖：改关系表替身后下一步域段反映新归属（next() 必调）', async () => {
    const bus = busStub()
    const table = new Map<string, string>()
    const resolver = createOwnershipResolver({
      portsQueryEmit: portsEmit,
      registryQuery: () => undefined,
    })
    registerKnowledgePromptPrecompute({
      busOn: bus.busOn,
      resolveMainPath: resolver.resolveMainPath,
      table,
      emit: () => {},
    })
    await bus.emitSerial('agent/created', agentPayloadOf(WT))
    const text = createKnowledgeDomainsText({
      ...mountDeps(),
      resolvePrecomputedWsPath: (cwd) => table.get(cwd),
    })
    expect(text(agentPayloadOf(WT))).toContain('conventions —')
    // 关系表替身改写（worktree 改归属另一主检出）→ 触发 pre-step 重算（waterfall：监听体必须调 next()）
    relationTable.mainOf = MAIN_B
    const { kind, baseNextCalled } = await bus.emitWaterfall(
      'agent/pre-step',
      agentPayloadOf(WT),
    )
    expect(kind).toBe('accept')
    expect(baseNextCalled).toBe(true)
    expect(table.get(WT)).toBe(canonicalizePath(MAIN_B))
    const secondStep = text(agentPayloadOf(WT))
    expect(secondStep).toContain('lessons —')
    expect(secondStep).not.toContain('conventions —')
    relationTable.mainOf = MAIN_A
  })

  it('5.3 钩子未跑（结果表空）：端口缺席时回落同步两级（registryQuery 保留段子树命中父行）；全 miss 空串', () => {
    const registry = createKnowledgeRegistry(db)
    const text = createKnowledgeDomainsText(mountDeps())
    // 结果表空 + 端口缺席 + registryQuery 桩（真实注册库）按保留段子树命中父项目行 → 回落值
    expect(registry.registryQuery(WT)).toBe(canonicalizePath(MAIN_A))
    expect(text(agentPayloadOf(WT))).toContain('conventions —')
    // 全 miss（结果表空 + 回落两级皆未命中）→ 空串退段
    expect(text(agentPayloadOf('C:/nowhere/outside'))).toBe('')
  })

  it('serial 预热落表失败 fail-soft：解析抛错不冒泡（会话创建不被打断），结果表不更新', async () => {
    const bus = busStub()
    const table = new Map<string, string>()
    registerKnowledgePromptPrecompute({
      busOn: bus.busOn,
      resolveMainPath: async () => {
        throw new Error('ports exploded')
      },
      table,
      emit: () => {},
    })
    await expect(
      bus.emitSerial('agent/created', agentPayloadOf(WT)),
    ).resolves.toBeUndefined()
    expect(table.has(WT)).toBe(false)
  })
})
