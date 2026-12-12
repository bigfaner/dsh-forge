// 单测——forge:knowledge-domains 动态段每步求值（stage③ C2 / 提案 §2.2 裁决 #9；
// 提前计算口径——design §1.5）：全局注册一处，text(context) 同步读按 cwd 的解析结果表
//（agent/created 预热 + pre-step 重算写入），miss 回落同步两级；双 miss / 未绑定 /
// 注册库缺席 / agent 缺席空返 ''、求值抛错 fail-soft 留痕。规则段 forge:knowledge
// 为静态全局注册（plugin.test.ts 钉），不经本文件。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { KNOWLEDGE_DOMAINS_SECTION_ORDER } from '../../host/prompt/index.js'
import {
  createKnowledgeDomainsText,
  type KnowledgePromptBindDeps,
} from '../../host/service/session-prompt.js'
import {
  createKnowledgeRegistry,
  openKnowledgeDatabase,
} from '../../host/storage/index.js'
import { createKnowledgeService } from '../../host/service/service.js'
import { domainTreeIndexOf } from '../../host/service/internal.js'
import type { DomainIndexRow } from '../../host/service/internal.js'

const WS = 'C:/ws/a'
const OTHER = 'C:/ws/other'

/** 假供数面：结果表 + 同步两级回落 + 注册库集合与顶域聚合可变（每步求值断言用） */
function mount() {
  const registered = new Set<string>([WS])
  const table = new Map<string, string>()
  const stats: DomainIndexRow[] = [
    { domainPath: 'conventions', entryCount: 3, depth: 1, description: '约束' },
  ]
  const topCalls: string[] = []
  const deps: KnowledgePromptBindDeps = {
    resolvePrecomputedWsPath: (cwd) => table.get(cwd),
    resolveWsPathSync: (cwd) => (cwd === WS ? WS : undefined),
    isRegistered: (wsPath) => registered.has(wsPath),
    topDomains: (wsPath) => {
      topCalls.push(wsPath)
      return [...stats]
    },
  }
  return { deps, registered, stats, topCalls, table }
}

const agentOf = (cwd: string | undefined) => ({
  agent: { session: { id: 's-1', header: { cwd } } },
})

describe('绑定会话注入（每步按 context.agent 现取 cwd）', () => {
  it('cwd 命中绑定行且注册库在场 → 渲染域树（顶域聚合经解析出的 ws_path）', () => {
    const r = mount()
    const text = createKnowledgeDomainsText(r.deps)
    expect(text(agentOf(WS))).toContain('conventions — 约束')
    expect(r.topCalls).toEqual([WS])
    expect(KNOWLEDGE_DOMAINS_SECTION_ORDER).toBe(570)
  })

  it('实时性：域树随顶域聚合变化（write 新域 → 下一步求值得新清单，非首步冻结）', () => {
    const r = mount()
    const text = createKnowledgeDomainsText(r.deps)
    expect(text(agentOf(WS))).not.toContain('fresh')
    r.stats.push({
      domainPath: 'fresh',
      entryCount: 1,
      depth: 1,
      description: null,
    })
    const next = text(agentOf(WS))
    expect(next).toContain('conventions — 约束')
    expect(next).toContain('fresh — <无简介>')
  })

  it('实时性：同一 text 函数对不同会话各按自身 cwd 求值（不缓存首步的会话绑定）', () => {
    const r = mount()
    const text = createKnowledgeDomainsText(r.deps)
    expect(text(agentOf(OTHER))).toBe('')
    expect(r.topCalls).toEqual([])
    expect(text(agentOf(WS))).toContain('conventions')
    r.registered.delete(WS)
    expect(text(agentOf(WS))).toBe('') // 注册库消失（注销后）空返退场
  })
})

describe('提前计算结果表口径（表由 agent/created 预热 + pre-step 重算写入——design §1.5）', () => {
  it('钩子未跑（结果表空）→ 回落同步两级供段', () => {
    const r = mount()
    const text = createKnowledgeDomainsText(r.deps)
    expect(r.table.size).toBe(0)
    expect(text(agentOf(WS))).toContain('conventions — 约束')
    expect(r.topCalls).toEqual([WS])
  })

  it('结果表命中优先于回落（预热值 = 主检出，回落值被旁路）', () => {
    const r = mount()
    const MAIN = 'C:/ws/main-a'
    r.table.set(WS, MAIN)
    r.registered.add(MAIN)
    const text = createKnowledgeDomainsText(r.deps)
    expect(text(agentOf(WS))).toContain('conventions')
    expect(r.topCalls).toEqual([MAIN])
  })

  it('结果表 miss + 回落两级皆未命中 → 空串退段', () => {
    const r = mount()
    r.registered.clear()
    expect(createKnowledgeDomainsText(r.deps)(agentOf(WS))).toBe('')
    expect(createKnowledgeDomainsText(r.deps)(agentOf(OTHER))).toBe('')
  })
})

describe('未绑定 / 无会话上下文（自然退场）', () => {
  it('cwd 无绑定行 → 空串', () => {
    const r = mount()
    expect(createKnowledgeDomainsText(r.deps)(agentOf(OTHER))).toBe('')
  })

  it('绑定行在但注册库缺席（无注册库）→ 空串', () => {
    const r = mount()
    r.registered.clear()
    expect(createKnowledgeDomainsText(r.deps)(agentOf(WS))).toBe('')
  })

  it('agent 缺席 / 无会话 cwd（非 agent 装配）→ 空串不抛', () => {
    const r = mount()
    const text = createKnowledgeDomainsText(r.deps)
    expect(text({})).toBe('')
    expect(text({ agent: {} })).toBe('')
    const sessionOnlyId = { id: 's-1' }
    expect(text({ agent: { session: sessionOnlyId } })).toBe('')
    const sessionIdAndEmptyCwd = { id: 's-1', header: { cwd: '' } }
    expect(text({ agent: { session: sessionIdAndEmptyCwd } })).toBe('')
  })

  it('Session 顶层 cwd 兼容位（结构面允许双读）同样可解析', () => {
    const r = mount()
    expect(
      createKnowledgeDomainsText(r.deps)({
        agent: { session: { header: {}, cwd: WS } },
      }),
    ).toContain('conventions')
  })
})

describe('fail-soft（段失败只让本段缺席，不炸整轮装配）', () => {
  it('求值抛错 → 空串且诊断留痕一次', () => {
    const r = mount()
    const onError = vi.fn()
    const text = createKnowledgeDomainsText(
      {
        ...r.deps,
        topDomains: () => {
          throw new Error('statement has been finalized')
        },
      },
      onError,
    )
    expect(text(agentOf(WS))).toBe('')
    expect(onError).toHaveBeenCalledTimes(1)
    expect(String(vi.mocked(onError).mock.calls[0]?.[0])).toContain(
      'statement has been finalized',
    )
  })

  it('onError 缺席 → 静默空返不抛', () => {
    const r = mount()
    const text = createKnowledgeDomainsText({
      ...r.deps,
      resolveWsPathSync: () => {
        throw new Error('x')
      },
    })
    expect(text(agentOf(WS))).toBe('')
  })
})

describe('段稳定性（真实临时库供数——条目数变化不改段文本，域集合变化才改）', () => {
  const projectId = 'p-stab'
  let home: string
  let wsDir: string
  let db: import('@dsh-forge/lib-db').Database
  let service: ReturnType<typeof createKnowledgeService>

  /** 真实库供数的段求值（topDomains = domainTreeIndexOf 实时聚合，与装配缝同口径） */
  const textOf = (): string =>
    createKnowledgeDomainsText({
      resolvePrecomputedWsPath: () => undefined,
      resolveWsPathSync: (cwd) => (cwd === wsDir ? wsDir : undefined),
      isRegistered: (wsPath) => wsPath === wsDir,
      topDomains: (wsPath) => domainTreeIndexOf(db, wsPath),
    })(agentOf(wsDir))

  const writeQ = (title: string, domain: string) =>
    ({
      projectId,
      title,
      summary: 's',
      keywords: [`probe-${domain}`],
      body: 'b',
      domain,
      necessity: { stable: true, nonTrivial: true, value: true },
    }) as const

  beforeAll(async () => {
    home = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-stab-'))
    wsDir = join(home, 'ws')
    db = openKnowledgeDatabase(join(home, 'knowledge.db'))
    createKnowledgeRegistry(db).upsert(
      wsDir,
      join(wsDir, '.knowledge'),
      projectId,
    )
    service = createKnowledgeService({
      db,
      resolveWsPath: (id) => (id === projectId ? wsDir : undefined),
      emit: () => {},
    })
    // 预置既有域 lessons 2 条 → 基线段文本非空
    await service.write(writeQ('Stability Seed A', 'lessons'))
    await service.write(writeQ('Stability Seed B', 'lessons'))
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

  it('既有域写入 20 条条目（不新增域、不越截断阈值）→ 前后段文本逐字节相同', async () => {
    const before = textOf()
    expect(before).toContain('lessons')
    for (let i = 0; i < 20; i += 1) {
      const out = await service.write(
        writeQ(`Stability Probe ${String(i)}`, 'lessons'),
      )
      expect(out).toMatchObject({ outcome: 'written' })
    }
    // 条目计数不进段文本 → lessons 行零变化（逐字节相同）
    expect(textOf()).toBe(before)
  })

  it('新建一个域 → 段文本变化且新增该域一行', async () => {
    const before = textOf()
    const out = await service.write(
      writeQ('Stability Fresh Domain', 'fresh-domain'),
    )
    expect(out).toMatchObject({ outcome: 'written' })
    const after = textOf()
    expect(after).not.toBe(before)
    expect(after).toContain('fresh-domain — <无简介>')
  })
})
