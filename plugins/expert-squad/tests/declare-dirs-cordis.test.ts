// 真 cordis 契约测试（M2 dirKeys 握手——bug 83729990 修复后的事件化钉）：
// 用真实 @deepseek-ai/cordis 包经 ctx.plugin 装载真实 expertSquadPlugin（生产 loader
// 同型：inject 五服务硬声明 + async apply + Config schema），钉三条：
//   a) 装载完成后 forge/dir-keys-declared 广播到达（declarer = @dsh-forge/expert-squad，
//      entries = 登记对象本体——条目形状 Record<目录键, ForgeDirEntry> 受检）；
//   b) forge/dir-keys-request 请求 → 补发监听幂等重发声明（消费方后装顺序收敛径）；
//   c) fiber 卸载函数真实执行时广播 forge/dir-keys-withdrawn（撤回只在卸载时发出——
//      bug 83729990 教训承继：绝不在 apply 当场发出），卸载后补发监听级联摘除。
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  Context,
  type Context as CordisContext,
  type Plugin,
} from '@deepseek-ai/cordis'
import expertSquadPlugin from '../host/index.js'
import { DIR_KEYS_DECLARER, EXPERT_SQUAD_DIR_ENTRIES } from '../host/index.js'

type EsPlugin = Plugin.Function<Record<string, never>>
const esPlugin = expertSquadPlugin as unknown as EsPlugin

interface RecordedEvent {
  readonly kind: 'declared' | 'withdrawn'
  readonly payload: unknown
}

/** 消费方替身插件（测试侧组合根——记录 declared/withdrawn 两类握手事件） */
const events: RecordedEvent[] = []
const recorderPlugin = ((c: CordisContext) => {
  c.on('forge/dir-keys-declared', (payload: unknown) => {
    events.push({ kind: 'declared', payload })
  })
  c.on('forge/dir-keys-withdrawn', (payload: unknown) => {
    events.push({ kind: 'withdrawn', payload })
  })
}) as unknown as EsPlugin

let ctx: CordisContext
let fiber: unknown

beforeAll(async () => {
  ctx = new Context()
  // 生产宿主 core 行桩：expertSquadPlugin.inject 五服务（connection/subagents/skills/
  // agentPresets/systemPrompt——名单缺一 fiber 永久 pending、apply 不执行）的最小形状
  // （缺席面按插件自身降级径走——subagents/agentPresets 劣形 = 委派/preset 同步诚实降级，
  // 不阻载装载）。
  ctx.provide('connection', { fetch: { register: () => {} } })
  ctx.provide('subagents', {})
  ctx.provide('skills', {})
  ctx.provide('agentPresets', {})
  ctx.provide('systemPrompt', { section: () => () => {} })
  await ctx.plugin(recorderPlugin, { name: 'dir-keys-recorder' } as never)
})

afterAll(async () => {
  await (ctx as unknown as { shutdown?: () => Promise<void> }).shutdown?.()
  ;(ctx as unknown as { destroy?: () => void }).destroy?.()
})

describe('真装载 + dirKeys 握手事件（bug 83729990 修复后的事件化钉）', () => {
  it('装载广播 declared（declarer + 登记对象本体），请求触发幂等补发', async () => {
    fiber = ctx.plugin(esPlugin, { name: 'expert-squad' } as never)
    const outcome = await (fiber as Promise<unknown>).then(
      () => 'ok',
      (error: unknown) => `rejected: ${String(error)}`,
    )
    await new Promise((r) => setTimeout(r, 0))
    const dump = JSON.stringify(events)
    expect(outcome, dump).toBe('ok')
    const declared = events.filter((e) => e.kind === 'declared')
    expect(declared.length, `装载完成后声明广播应到达一次：${dump}`).toBe(1)
    const payload = declared[0]!.payload as {
      declarer: string
      entries: Record<string, unknown>
    }
    expect(payload.declarer).toBe(DIR_KEYS_DECLARER)
    expect(payload.entries).toBe(EXPERT_SQUAD_DIR_ENTRIES) // 同一登记对象本体
    expect(Object.keys(payload.entries)).toEqual(['expert_squad.experts'])
    expect(
      (
        payload.entries['expert_squad.experts'] as {
          deps: string[]
          resolve(d: Record<string, string>): string
        }
      ).resolve({ 'forge.home': 'X:\\home' }),
    ).toBe('X:\\home\\experts')
    // 撤回不在 apply 当场发出（bug 83729990 教训承继）
    expect(events.some((e) => e.kind === 'withdrawn')).toBe(false)
    // 请求 → 补发（消费方后装顺序的收敛径——补发为再次 declared）
    events.length = 0
    ctx.emit('forge/dir-keys-request', {})
    const redelivered = events.filter((e) => e.kind === 'declared')
    expect(redelivered.length).toBe(1)
    expect((redelivered[0]!.payload as { declarer: string }).declarer).toBe(
      DIR_KEYS_DECLARER,
    )
  })

  it('fiber 卸载函数真实执行时广播 withdrawn（撤回只在卸载时发出）', async () => {
    events.length = 0
    await (fiber as { dispose(): unknown }).dispose()
    const withdrawn = events.filter((e) => e.kind === 'withdrawn')
    expect(withdrawn.length).toBe(1)
    expect((withdrawn[0]!.payload as { declarer: string }).declarer).toBe(
      DIR_KEYS_DECLARER,
    )
    // 卸载后补发监听随 fiber 级联摘除——请求不再触发声明
    events.length = 0
    ctx.emit('forge/dir-keys-request', {})
    expect(events.filter((e) => e.kind === 'declared').length).toBe(0)
  })
})
