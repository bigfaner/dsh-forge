// 单测 —— forgeSchedule 投影（forge-schedule-command 架构设计 §1，test-strategy 第 3 类）：
// 事件序列 → 当前链头 + 编排是否未结束；畸形载荷防御；定义形状 pin；写入面 append
// spy 断言。纯函数 + 会话 face 替身，零外部依赖。
import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  FORGE_SCHEDULE_PROJECTION_KEY,
  FORGE_SCHEDULE_STATE_VERSION,
  FORGE_SCHEDULE_STOP_REASONS,
  appendForgeScheduleEvent,
  applyForgeScheduleEvent,
  chainHeadOf,
  chainOpenOf,
  createForgeScheduleProjectionDefinition,
  forgeScheduleStateSchema,
  initForgeScheduleState,
  type ForgeScheduleEventSlice,
  type ForgeScheduleState,
} from '../../host/schedule/projection.js'
import { FORGE_SCHEDULE_EVENT_TYPE } from '@dsh-forge/lib-api/dto/forge'
import type { ForgeDiagBase } from '../../host/faces.js'

/** 本域事件构造（载荷契约取自 lib-api）。 */
const scheduleEvent = (
  payload:
    | { action: 'created'; chainId: string; slugs: readonly [string, ...string[]] }
    | { action: 'stopped'; chainId: string; slugs: readonly string[]; reason?: string },
): ForgeScheduleEventSlice => ({ type: FORGE_SCHEDULE_EVENT_TYPE, data: payload })

const created = (chainId = 'c-1', slugs: readonly [string, ...string[]] = ['a', 'b', 'c']) =>
  scheduleEvent({ action: 'created', chainId, slugs })
const stopped = (reason = 'timeout') => scheduleEvent({ action: 'stopped', chainId: 'c-1', slugs: ['a', 'b', 'c'], reason })

/** 事件序列重放：空状态起折叠整个序列。 */
const replay = (events: ForgeScheduleEventSlice[]): ForgeScheduleState => events.reduce(applyForgeScheduleEvent, initForgeScheduleState())

describe('投影定义形状 pin（形态循 spec 插件 projection 先例）', () => {
  it('键 / stateVersion / summary 逐字', () => {
    const definition = createForgeScheduleProjectionDefinition()
    expect(definition.key).toBe(FORGE_SCHEDULE_PROJECTION_KEY)
    expect(FORGE_SCHEDULE_PROJECTION_KEY).toBe('forgeSchedule')
    expect(definition.stateVersion).toBe(FORGE_SCHEDULE_STATE_VERSION)
    expect(FORGE_SCHEDULE_STATE_VERSION).toBe(1)
    expect(definition.wire.summary).toBe(false)
    expect(definition.init()).toEqual({ chainId: null, slugs: [], open: false })
    expect(definition.apply).toBe(applyForgeScheduleEvent)
  })

  it('状态 schema：strict——多带任何字段即拒绝', () => {
    expect(forgeScheduleStateSchema.safeParse({ chainId: 'c-1', slugs: ['a'], open: true }).success).toBe(true)
    expect(forgeScheduleStateSchema.safeParse({ chainId: 'c-1', slugs: ['a'], open: true, extra: 1 }).success).toBe(false)
  })

  it('停止原因值域五值（timeout/halted/restart-unresumable/loop-stopped-by-user/schedule-stopped-by-command）', () => {
    expect([...FORGE_SCHEDULE_STOP_REASONS]).toEqual([
      'timeout',
      'halted',
      'restart-unresumable',
      'loop-stopped-by-user',
      'schedule-stopped-by-command',
    ])
  })
})

describe('折叠语义：created / stopped', () => {
  it('created 覆盖整状态：open=true、chainId 与 slugs 为载荷值', () => {
    expect(applyForgeScheduleEvent(initForgeScheduleState(), created('c-9', ['x', 'y']))).toEqual({
      chainId: 'c-9',
      slugs: ['x', 'y'],
      open: true,
    })
  })

  it('stopped 置 open=false 并保留 slugs 与 chainId', () => {
    const state = replay([created(), stopped('halted')])
    expect(state).toEqual({ chainId: 'c-1', slugs: ['a', 'b', 'c'], open: false })
  })

  it('新链 created 压掉旧链（含已停止的旧链）', () => {
    const state = replay([created('c-old', ['old']), stopped(), created('c-new', ['n1', 'n2'])])
    expect(state).toEqual({ chainId: 'c-new', slugs: ['n1', 'n2'], open: true })
  })
})

describe('折叠语义：非本域事件与畸形载荷防御', () => {
  it('非本域事件 Object.is 原样返回（零下游工作）', () => {
    const state = replay([created()])
    const other = { type: 'forge/progress', data: { scenario: 'x' } }
    expect(applyForgeScheduleEvent(state, other)).toBe(state)
  })

  it('载荷畸形（缺字段 / 多字段 / 空类型）视同非本域事件——原样返回不抛', () => {
    const state = replay([created()])
    for (const data of [
      { action: 'created', chainId: 'c-2' }, // 缺 slugs
      { action: 'created', chainId: 'c-2', slugs: ['a'], extra: 1 }, // 多字段（strict）
      { action: 'unknown', chainId: 'c-2', slugs: ['a'] }, // 非法 action
      { chainId: 'c-2', slugs: [] }, // 缺 action
      'not-an-object',
      null,
    ]) {
      expect(applyForgeScheduleEvent(state, { type: FORGE_SCHEDULE_EVENT_TYPE, data })).toBe(state)
    }
  })
})

describe('折叠语义：幂等（承重用例——重复 stopped 只折叠出一条终态）', () => {
  it('重复 stopped：终态不变（幂等）', () => {
    const once = replay([created(), stopped('timeout')])
    const twice = replay([created(), stopped('timeout'), stopped('halted')])
    expect(twice).toEqual(once)
    expect(twice).toEqual({ chainId: 'c-1', slugs: ['a', 'b', 'c'], open: false })
  })

  it('空日志起直接 stopped：状态原样返回（无链可停）', () => {
    const init = initForgeScheduleState()
    expect(applyForgeScheduleEvent(init, stopped())).toBe(init)
  })

  it('按事件序列重放的结果与逐事件写入一致（官方 apply 契约）', () => {
    const events = [created(), stopped('timeout'), created('c-2', ['z']), stopped('schedule-stopped-by-command')]
    let stepwise = initForgeScheduleState()
    for (const event of events) stepwise = applyForgeScheduleEvent(stepwise, event)
    expect(replay(events)).toEqual(stepwise)
    expect(stepwise).toEqual({ chainId: 'c-2', slugs: ['z'], open: false })
  })
})

describe('读回：链头与未结束推导（AC——事件序列可推导当前链头与编排是否未结束）', () => {
  it('open=true：head = 尚无完成标记的第一个 slug；chainOpenOf = true', () => {
    const state = replay([created('c-1', ['a', 'b', 'c'])])
    expect(chainHeadOf(state)).toEqual({ head: 'a', open: true })
    expect(chainOpenOf(state)).toBe(true)
    // 'a' 已 retro-done → 链头前移到 'b'
    expect(chainHeadOf(state, (slug) => slug === 'a')).toEqual({ head: 'b', open: true })
  })

  it('全部节点已有完成标记：head = null（编排结束推导，无终局事件）', () => {
    const state = replay([created('c-1', ['a', 'b'])])
    expect(chainHeadOf(state, () => true)).toEqual({ head: null, open: true })
  })

  it('stopped 后：head = null 且 open = false（无论完成标记分布）', () => {
    const state = replay([created(), stopped()])
    expect(chainHeadOf(state)).toEqual({ head: null, open: false })
    expect(chainHeadOf(state, () => false)).toEqual({ head: null, open: false })
    expect(chainOpenOf(state)).toBe(false)
  })

  it('空日志初始态：无链（head null、open false）', () => {
    expect(chainHeadOf(initForgeScheduleState())).toEqual({ head: null, open: false })
    expect(chainOpenOf(initForgeScheduleState())).toBe(false)
  })
})

describe('写入面：appendForgeScheduleEvent（appendSpecHandoffEvent 先例逐条同构）', () => {
  /** 会话 face 替身（append spy）。 */
  const sessionOf = (append?: (type: string, data: unknown) => unknown, origin?: string) => ({
    id: 'owner-1',
    header: origin === undefined ? {} : { origin },
    ...(append === undefined ? {} : { append }),
  })
  const diagCalls: ForgeDiagBase[] = []
  const diag = (payload: ForgeDiagBase) => diagCalls.push(payload)
  const payload = { action: 'created' as const, chainId: 'c-1', slugs: ['a'] as const }

  it('会话在场：append 以 forge/schedule 类型写入载荷', () => {
    const calls: Array<{ type: string; data: unknown }> = []
    appendForgeScheduleEvent(sessionOf((type, data) => calls.push({ type, data })), payload, diag)
    expect(calls).toEqual([{ type: 'forge/schedule', data: payload }])
    expect(diagCalls).toHaveLength(0)
  })

  it('会话缺席 / append 面缺席 / 子会话：不写、不抛', () => {
    appendForgeScheduleEvent(undefined, payload, diag)
    appendForgeScheduleEvent(sessionOf(undefined), payload, diag)
    appendForgeScheduleEvent(sessionOf(() => undefined, 'subagent'), payload, diag)
    expect(diagCalls).toHaveLength(0)
  })

  it('append 抛错：warn 留痕（event=forge-schedule）不外抛', () => {
    appendForgeScheduleEvent(
      sessionOf(() => {
        throw new Error('append boom')
      }),
      payload,
      diag,
    )
    expect(diagCalls).toHaveLength(1)
    const first = diagCalls[0]!
    expect(first.level).toBe('warn')
    expect(first.event).toBe('forge-schedule')
    expect(first.sessionId).toBe('owner-1')
    expect(first.message).toContain('append boom')
  })
})

describe('类型面：SessionEventMap 合并与键身份锚', () => {
  it('forge/schedule 键已合并进官方 SessionEventMap（合并失败 = never 显形即编译错）', () => {
    expectTypeOf<'forge/schedule'>().toMatchTypeOf<keyof import('@deepseek-ai/dsh-session/types').SessionEventMap>()
  })
})
