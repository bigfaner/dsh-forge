// spec 目录键握手调用点行为特征钉（bug cbf848a4 声明段收敛重构前的行为基线——
// 重构为 lib 单点帮助函数后逐位不变）：① 启动广播 declared（declarer + 条目对象）；
// ② dir-keys-request 请求 → 补发监听重发声明（消费方后装收敛径）；③ 撤回只在卸载
// 函数真实执行时广播（bug 83729990 教训承继）；④ [spec] 诊断前缀保留。
import { describe, expect, it } from 'vitest'
import specPlugin from '../host/index.js'
import { SPEC_DIR_ENTRIES } from '../host/forge-dir-entries.js'

interface RecordedEvent {
  readonly event: string
  readonly payload: unknown
}

/** 假宿主 ctx（emit 记录广播事件；on 记录监听并暴露触发面；spec 缺省装配降级径） */
function makeCtx(): {
  ctx: Record<string, unknown>
  events: RecordedEvent[]
  lines: Array<{ line: string; level?: string }>
  emitRequest(): void
} {
  const events: RecordedEvent[] = []
  const lines: Array<{ line: string; level?: string }> = []
  const handlers = new Map<string, ((payload: unknown) => unknown)[]>()
  const ctx: Record<string, unknown> = {
    reflect: {
      provide: () => {},
      get: () => undefined,
    },
    emit: (event: string, payload: unknown): unknown => {
      events.push({ event, payload })
      return undefined
    },
    on: (
      event: string,
      handler: (payload: unknown) => unknown,
    ): (() => void) => {
      const list = handlers.get(event) ?? []
      list.push(handler)
      handlers.set(event, list)
      return () => {}
    },
    tools: { register: (_d: unknown) => () => {} },
    // 必要依赖替身面（systemPrompt/sessionProjections 硬声明直取——装配期即消费）
    systemPrompt: { section: () => () => {} },
    sessionProjections: {
      register: async () => ({
        stateOf: () => ({ active: false, slug: null }),
      }),
    },
  }
  return {
    ctx,
    events,
    lines,
    emitRequest: (): void => {
      for (const h of handlers.get('forge/dir-keys-request') ?? []) h({})
    },
  }
}

const declaredOf = (events: readonly RecordedEvent[]): RecordedEvent[] =>
  events.filter((e) => e.event === 'forge/dir-keys-declared')

describe('spec 目录键握手调用点行为（cbf848a4 特征钉）', () => {
  it('启动 declared → request 补发 → 卸载 withdrawn 全弧（declarer/条目/[spec] 诊断前缀不变）', () => {
    const { ctx, events, lines, emitRequest } = makeCtx()
    const dispose = specPlugin(ctx as never, {
      dbFile: ':memory:',
      diag: (line: string, level?: 'info' | 'warn' | 'error') =>
        lines.push({ line, level }),
    })
    // ① 启动广播：declarer = @dsh-forge/spec，条目对象 = SPEC_DIR_ENTRIES
    const declared = declaredOf(events)
    expect(declared.length).toBe(1)
    const declaredPayload = declared.at(0)
    if (declaredPayload === undefined)
      throw new Error('expected exactly one declared event')
    const payload = declaredPayload.payload as {
      declarer: string
      entries: Record<string, unknown>
    }
    expect(payload.declarer).toBe('@dsh-forge/spec')
    expect(payload.entries).toEqual(SPEC_DIR_ENTRIES)
    // 撤回不在 apply 当场发出（bug 83729990 教训承继）
    expect(events.some((e) => e.event === 'forge/dir-keys-withdrawn')).toBe(
      false,
    )
    // ④ 诊断前缀保留：声明完成 info 带 [spec] 前缀
    expect(
      lines.some(
        (l) =>
          l.level === 'info' &&
          l.line.startsWith('[spec] ') &&
          l.line.includes('目录键声明广播完成'),
      ),
    ).toBe(true)
    // ② 请求 → 补发：dir-keys-request 监听幂等重发声明
    events.length = 0
    emitRequest()
    const redegin = declaredOf(events)
    expect(redegin.length).toBe(1)
    const redeclared = redegin.at(0)
    if (redeclared === undefined)
      throw new Error('expected exactly one re-declared event')
    expect((redeclared.payload as { declarer: string }).declarer).toBe(
      '@dsh-forge/spec',
    )
    // ③ 卸载收口：withdrawn 广播一次，declarer 同源
    dispose()
    const withdrawn = events.filter(
      (e) => e.event === 'forge/dir-keys-withdrawn',
    )
    expect(withdrawn.length).toBe(1)
    const withdrawnPayload = withdrawn.at(0)
    if (withdrawnPayload === undefined)
      throw new Error('expected exactly one withdrawn event')
    expect((withdrawnPayload.payload as { declarer: string }).declarer).toBe(
      '@dsh-forge/spec',
    )
  })
})
