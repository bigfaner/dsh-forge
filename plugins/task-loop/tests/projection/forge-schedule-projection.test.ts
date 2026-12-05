// 单测 —— forgeSchedule 投影（forge-schedule-command 架构设计 §1，事件契约终形见
// specs/forge-schedule-chain-edit-and-chip/design/host.md §2，test-strategy 第 3 类）：
// 事件序列 → 当前链头 + done 收口清单 + 编排是否未结束；四条折叠（含链已结束忽略、
// chainId 校验、updated 收敛 done、空 slugs 忽略）；畸形载荷防御；定义形状 pin；
// 写入面 append spy 断言。纯函数 + 会话 face 替身，零外部依赖。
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

/** 本域事件构造（载荷契约取自 lib-api——按 action 判别联合）。 */
const scheduleEvent = (
  payload:
    | { action: 'created'; chainId: string; slugs: readonly [string, ...string[]] }
    | { action: 'node-done'; chainId: string; slug: string }
    | { action: 'updated'; chainId: string; slugs: readonly [string, ...string[]] }
    | { action: 'stopped'; chainId: string; slugs?: readonly string[]; reason?: string },
): ForgeScheduleEventSlice => ({ type: FORGE_SCHEDULE_EVENT_TYPE, data: payload })

const created = (chainId = 'c-1', slugs: readonly [string, ...string[]] = ['a', 'b', 'c']) =>
  scheduleEvent({ action: 'created', chainId, slugs })
const nodeDone = (slug: string, chainId = 'c-1') => scheduleEvent({ action: 'node-done', chainId, slug })
const updated = (slugs: readonly [string, ...string[]], chainId = 'c-1') =>
  scheduleEvent({ action: 'updated', chainId, slugs })
const stopped = (reason = 'timeout', chainId = 'c-1') =>
  scheduleEvent({ action: 'stopped', chainId, slugs: ['a', 'b', 'c'], reason })

/** 事件序列重放：空状态起折叠整个序列。 */
const replay = (events: ForgeScheduleEventSlice[]): ForgeScheduleState =>
  events.reduce(applyForgeScheduleEvent, initForgeScheduleState())

describe('投影定义形状 pin（形态循 spec 插件 projection 先例）', () => {
  it('键 / stateVersion / summary 逐字', () => {
    const definition = createForgeScheduleProjectionDefinition()
    expect(definition.key).toBe(FORGE_SCHEDULE_PROJECTION_KEY)
    expect(FORGE_SCHEDULE_PROJECTION_KEY).toBe('forgeSchedule')
    expect(definition.stateVersion).toBe(FORGE_SCHEDULE_STATE_VERSION)
    // state 加 done、折叠语义改版 → 升 2（升版弃用持久缓存全量重折——官方判据）
    expect(FORGE_SCHEDULE_STATE_VERSION).toBe(2)
    expect(definition.wire.summary).toBe(false)
    expect(definition.init()).toEqual({ chainId: null, slugs: [], done: [], open: false })
    expect(definition.apply).toBe(applyForgeScheduleEvent)
  })

  it('状态 schema：strict——多带任何字段即拒绝；done 在场', () => {
    expect(
      forgeScheduleStateSchema.safeParse({ chainId: 'c-1', slugs: ['a'], done: ['a'], open: true }).success,
    ).toBe(true)
    expect(
      forgeScheduleStateSchema.safeParse({ chainId: 'c-1', slugs: ['a'], done: ['a'], open: true, extra: 1 }).success,
    ).toBe(false)
    expect(forgeScheduleStateSchema.safeParse({ chainId: 'c-1', slugs: ['a'], open: true }).success).toBe(false)
  })

  it('停止原因值域六值（+chain-completed——末节点收口由钩子补写）', () => {
    expect([...FORGE_SCHEDULE_STOP_REASONS]).toEqual([
      'timeout',
      'halted',
      'restart-unresumable',
      'loop-stopped-by-user',
      'schedule-stopped-by-command',
      'chain-completed',
    ])
  })
})

describe('折叠语义：created / node-done / updated / stopped', () => {
  it('created 覆盖整状态：open=true、done 清空、chainId 与 slugs 为载荷值', () => {
    expect(applyForgeScheduleEvent(initForgeScheduleState(), created('c-9', ['x', 'y']))).toEqual({
      chainId: 'c-9',
      slugs: ['x', 'y'],
      done: [],
      open: true,
    })
  })

  it('node-done：slug 并入 done、链头移到下一个未收口节点（AC 三.3）', () => {
    const state = replay([created('c-1', ['a', 'b', 'c']), nodeDone('a')])
    expect(state.done).toEqual(['a'])
    expect(chainHeadOf(state)).toEqual({ head: 'b', open: true })
    // 非链头节点先收口合法：链头推导跳过 done
    const outOfOrder = replay([created('c-1', ['a', 'b', 'c']), nodeDone('b')])
    expect(chainHeadOf(outOfOrder)).toEqual({ head: 'a', open: true })
  })

  it('node-done 不在链内的 slug：忽略（AC——链外节点零折叠）', () => {
    const state = replay([created('c-1', ['a', 'b']), nodeDone('zzz')])
    expect(state.done).toEqual([])
  })

  it('重复 node-done：done 不重复（幂等，AC 三.9）', () => {
    const once = replay([created('c-1', ['a', 'b']), nodeDone('a')])
    const twice = replay([created('c-1', ['a', 'b']), nodeDone('a'), nodeDone('a')])
    expect(twice).toEqual(once)
    expect(twice.done).toEqual(['a'])
  })

  it('updated：slugs 整体替换、done 收敛为链内子集（移除待执行节点后 done 原样保留、越界 done 项丢弃，AC 三.11）', () => {
    // 'a' 已收口且仍在链内 → done 保留；'c' 已收口但被移出链 → done 丢弃
    const state = replay([created('c-1', ['a', 'b', 'c']), nodeDone('a'), nodeDone('c'), updated(['a', 'b', 'd'])])
    expect(state).toEqual({ chainId: 'c-1', slugs: ['a', 'b', 'd'], done: ['a'], open: true })
  })

  it('updated 后链尾追加、新增节点收口时链头落到新增节点（AC 三.4；§3b 序列 11）', () => {
    const appended = replay([created('c-1', ['a', 'b']), nodeDone('a'), updated(['a', 'b', 'e']), nodeDone('e')])
    expect(appended.done).toEqual(['a', 'e'])
    expect(chainHeadOf(appended)).toEqual({ head: 'b', open: true })
  })

  it('stopped：置 open=false，chainId/slugs/done 原样保留', () => {
    const state = replay([created('c-1', ['a', 'b', 'c']), nodeDone('a'), stopped('halted')])
    expect(state).toEqual({ chainId: 'c-1', slugs: ['a', 'b', 'c'], done: ['a'], open: false })
    expect(chainHeadOf(state)).toEqual({ head: null, open: false })
  })

  it('新链 created 压掉旧链（含已停止的旧链）：done 随覆盖清空', () => {
    const state = replay([created('c-old', ['old']), stopped('timeout', 'c-old'), created('c-new', ['n1', 'n2'])])
    expect(state).toEqual({ chainId: 'c-new', slugs: ['n1', 'n2'], done: [], open: true })
  })
})

describe('折叠语义：链已结束与 chainId 不一致均忽略（公共守卫）', () => {
  const closedState = replay([created('c-1', ['a', 'b']), stopped('timeout', 'c-1')])

  it('链已结束后再写 node-done / updated / stopped：投影状态不变（AC 三.6；stopped 同样校验）', () => {
    expect(applyForgeScheduleEvent(closedState, nodeDone('b'))).toBe(closedState)
    expect(applyForgeScheduleEvent(closedState, updated(['b', 'x']))).toBe(closedState)
    expect(applyForgeScheduleEvent(closedState, stopped('chain-completed'))).toBe(closedState)
  })

  it('chainId 与当前链不一致的四种事件：投影状态均不变（AC 三.7——含 created 之外的异链事件）', () => {
    const state = replay([created('c-1', ['a', 'b'])])
    expect(applyForgeScheduleEvent(state, created('c-other', ['x']))).not.toBe(state)
    // 异链的 node-done / updated / stopped 忽略
    expect(applyForgeScheduleEvent(state, nodeDone('a', 'c-other'))).toBe(state)
    expect(applyForgeScheduleEvent(state, updated(['a', 'x'], 'c-other'))).toBe(state)
    expect(applyForgeScheduleEvent(state, stopped('halted', 'c-other'))).toBe(state)
    // 初始态 chainId === null：一切非 created 事件忽略
    const init = initForgeScheduleState()
    expect(applyForgeScheduleEvent(init, nodeDone('a'))).toBe(init)
    expect(applyForgeScheduleEvent(init, stopped('timeout'))).toBe(init)
  })
})

describe('折叠语义：空 slugs 的 created / updated 视同非本域事件', () => {
  it('空 slugs 忽略——状态原样返回（AC 三.10；strict schema min(1) 拒绝）', () => {
    const state = replay([created('c-1', ['a'])])
    expect(
      applyForgeScheduleEvent(state, { type: FORGE_SCHEDULE_EVENT_TYPE, data: { action: 'created', chainId: 'c-2', slugs: [] } }),
    ).toBe(state)
    expect(
      applyForgeScheduleEvent(state, { type: FORGE_SCHEDULE_EVENT_TYPE, data: { action: 'updated', chainId: 'c-1', slugs: [] } }),
    ).toBe(state)
    // 空日志起同样忽略
    const init = initForgeScheduleState()
    expect(
      applyForgeScheduleEvent(init, { type: FORGE_SCHEDULE_EVENT_TYPE, data: { action: 'created', chainId: 'c-1', slugs: [] } }),
    ).toBe(init)
  })
})

describe('折叠语义：非本域事件与畸形载荷防御', () => {
  it('非本域事件 Object.is 原样返回（零下游工作）', () => {
    const state = replay([created()])
    const other = { type: 'forge/progress', data: { scenario: 'x' } }
    expect(applyForgeScheduleEvent(state, other)).toBe(state)
  })

  it('载荷畸形（缺字段 / 多字段 / 空类型 / 非法 action）视同非本域事件——原样返回不抛', () => {
    const state = replay([created()])
    for (const data of [
      { action: 'created', chainId: 'c-2' }, // 缺 slugs
      { action: 'created', chainId: 'c-2', slugs: ['a'], extra: 1 }, // 多字段（strict）
      { action: 'node-done', chainId: 'c-1' }, // node-done 缺 slug
      { action: 'node-done', chainId: 'c-1', slug: 'a', slugs: ['a'] }, // node-done 多带 slugs（strict）
      { action: 'unknown', chainId: 'c-2', slugs: ['a'] }, // 非法 action
      { chainId: 'c-2', slugs: [] }, // 缺 action
      'not-an-object',
      null,
    ]) {
      expect(applyForgeScheduleEvent(state, { type: FORGE_SCHEDULE_EVENT_TYPE, data })).toBe(state)
    }
  })
})

describe('折叠语义：幂等与重放等价（官方 apply 契约）', () => {
  it('重复 stopped：终态不变（幂等）', () => {
    const once = replay([created(), stopped('timeout')])
    const twice = replay([created(), stopped('timeout'), stopped('halted')])
    expect(twice).toEqual(once)
    expect(twice).toEqual({ chainId: 'c-1', slugs: ['a', 'b', 'c'], done: [], open: false })
  })

  it('空日志起直接 stopped：状态原样返回（无链可停）', () => {
    const init = initForgeScheduleState()
    expect(applyForgeScheduleEvent(init, stopped())).toBe(init)
  })

  it('按事件序列重放的结果与逐事件写入一致（折叠只依赖上一状态与事件本身）', () => {
    const events = [
      created(),
      nodeDone('a'),
      stopped('timeout'),
      created('c-2', ['z']),
      nodeDone('z', 'c-2'),
      updated(['z', 'w'], 'c-2'),
      stopped('schedule-stopped-by-command', 'c-2'),
    ]
    let stepwise = initForgeScheduleState()
    for (const event of events) stepwise = applyForgeScheduleEvent(stepwise, event)
    expect(replay(events)).toEqual(stepwise)
    expect(stepwise).toEqual({ chainId: 'c-2', slugs: ['z', 'w'], done: ['z'], open: false })
  })
})

describe('读回：链头与未结束推导（链头由 done 推导——第二参回调已删）', () => {
  it('open=true：head = 尚不在 done 的第一个 slug；chainOpenOf = true', () => {
    const state = replay([created('c-1', ['a', 'b', 'c']), nodeDone('a')])
    expect(chainHeadOf(state)).toEqual({ head: 'b', open: true })
    expect(chainOpenOf(state)).toBe(true)
  })

  it('done 覆盖 slugs：head = null（编排结束推导，含残态 open=true；§3b 序列 3）', () => {
    const state = replay([created('c-1', ['a', 'b']), nodeDone('a'), nodeDone('b')])
    expect(state.open).toBe(true)
    expect(chainHeadOf(state)).toEqual({ head: null, open: true })
  })

  it('updated 移除全部待执行节点：残态 open=true 且 head=null（§3b 序列 5——残态视同已结束口径的投影面形状）', () => {
    // done = [a, c] 覆盖 slugs = [a, c]，链仍 open 但无链头可派发
    const state = replay([created('c-1', ['a', 'b', 'c']), nodeDone('a'), nodeDone('c'), updated(['a', 'c'])])
    expect(state).toEqual({ chainId: 'c-1', slugs: ['a', 'c'], done: ['a', 'c'], open: true })
    expect(chainHeadOf(state)).toEqual({ head: null, open: true })
  })

  it('节点先于链头收口、链头随后收口：全收口正常结束（§3b 序列 10——done 记收口不含顺序）', () => {
    const state = replay([created('c-1', ['a', 'b']), nodeDone('b'), nodeDone('a')])
    expect(state.done).toEqual(['b', 'a'])
    expect(chainHeadOf(state)).toEqual({ head: null, open: true })
  })

  it('stopped 后：head = null 且 open = false（无论 done 分布）', () => {
    const state = replay([created(), nodeDone('a'), stopped()])
    expect(chainHeadOf(state)).toEqual({ head: null, open: false })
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
