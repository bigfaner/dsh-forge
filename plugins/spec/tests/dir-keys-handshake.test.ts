// spec 目录键握手调用点行为特征钉（bug cbf848a4 声明段收敛重构前的行为基线——
// 重构为 lib 单点帮助函数后逐位不变）：① 启动广播 declared（declarer + 条目对象）；
// ② dir-keys-request 请求 → 补发监听重发声明（消费方后装收敛径）；③ 撤回只在卸载
// 函数真实执行时广播（bug 83729990 教训承继）；④ [spec] 诊断前缀保留。
import { describe, expect, it } from 'vitest'
import type {
  DirKeysDeclaredPayload,
  DirKeysWithdrawnPayload,
  PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import specPlugin from '../host/index.js'
import { SPEC_DIR_ENTRIES } from '../host/forge-dir-entries.js'
import type { SpecHostContext } from '../host/faces.js'
import type { DiagLevel } from '@dsh-forge/lib-diag'
import { createServiceLifecycleContext } from './support/index.js'

/** 握手事件记录（declared / withdrawn 两事件联合——payload 按事件词表取型） */
type RecordedEvent =
  | {
      readonly event: 'forge/dir-keys-declared'
      readonly payload: DirKeysDeclaredPayload
    }
  | {
      readonly event: 'forge/dir-keys-withdrawn'
      readonly payload: DirKeysWithdrawnPayload
    }

/** spec 插件最小 ctx（五必要服务替身面 + emit/on 记录面） */
function makeCtx(): {
  ctx: SpecHostContext
  events: RecordedEvent[]
  lines: Array<{ line: string; level?: string }>
  emitRequest(): void
} {
  const events: RecordedEvent[] = []
  const lines: Array<{ line: string; level?: string }> = []
  const handlers = new Map<string, Array<Parameters<PluginEventOn>[1]>>()
  const ctx: SpecHostContext = {
    tools: { register: () => () => {}, get: () => undefined },
    systemPrompt: { section: () => () => {} },
    workspaceRegistry: { list: () => [], get: () => undefined },
    sessionProjections: {
      register: async () => ({
        stateOf: () => ({ active: false, slug: null }),
      }),
    },
    agents: {
      turnBoundaryOf: () => ({
        openTurnStartSeq: null,
        lastStepStartSeq: null,
        lastStepBoundary: null,
        lastTurn: 0,
      }),
      get: () => undefined,
    },
    reflect: createServiceLifecycleContext().reflect,
    emit: (event, payload) => {
      if (event === 'forge/dir-keys-declared')
        events.push({
          event: 'forge/dir-keys-declared',
          payload: payload as DirKeysDeclaredPayload,
        })
      if (event === 'forge/dir-keys-withdrawn')
        events.push({
          event: 'forge/dir-keys-withdrawn',
          payload: payload as DirKeysWithdrawnPayload,
        })
      return undefined
    },
    on: (
      event: string,
      handler: Parameters<PluginEventOn>[1],
    ): (() => void) => {
      const list = handlers.get(event) ?? []
      list.push(handler)
      handlers.set(event, list)
      return () => {}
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

const declaredOf = (
  events: readonly RecordedEvent[],
): Array<Extract<RecordedEvent, { event: 'forge/dir-keys-declared' }>> =>
  events.filter(
    (e): e is Extract<RecordedEvent, { event: 'forge/dir-keys-declared' }> =>
      e.event === 'forge/dir-keys-declared',
  )

describe('spec 目录键握手调用点行为（cbf848a4 特征钉）', () => {
  it('启动 declared → request 补发 → 卸载 withdrawn 全弧（declarer/条目/[spec] 诊断前缀不变）', () => {
    const { ctx, events, lines, emitRequest } = makeCtx()
    const dispose = specPlugin(ctx, {
      dbFile: ':memory:',
      diag: (line: string, level?: DiagLevel) =>
        lines.push({ line, level }),
    })
    // ① 启动广播：declarer = @dsh-forge/spec，条目对象 = SPEC_DIR_ENTRIES
    const declared = declaredOf(events)
    expect(declared.length).toBe(1)
    const declaredPayload = declared.at(0)
    if (declaredPayload === undefined)
      throw new Error('expected exactly one declared event')
    const payload = declaredPayload.payload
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
    expect(redeclared.payload.declarer).toBe('@dsh-forge/spec')
    // ③ 卸载收口：withdrawn 广播一次，declarer 同源
    dispose()
    const withdrawn = events.filter(
      (e): e is Extract<RecordedEvent, { event: 'forge/dir-keys-withdrawn' }> =>
        e.event === 'forge/dir-keys-withdrawn',
    )
    expect(withdrawn.length).toBe(1)
    const withdrawnPayload = withdrawn.at(0)
    if (withdrawnPayload === undefined)
      throw new Error('expected exactly one withdrawn event')
    expect(withdrawnPayload.payload.declarer).toBe('@dsh-forge/spec')
  })
})
