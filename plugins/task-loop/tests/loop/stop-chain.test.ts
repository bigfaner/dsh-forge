// forge-schedule-command §6 · 异常停链统一出口 stopChain 单测（host.md §5 改读投影）：
// 幂等（已写 stopped 不重复写 / 非编排容器零触碰）、链停后异常结束不写第二条 stopped
// （AC 三.19——「最后节点已收口」分支已删除，链的结束由钩子写 stopped 承担）、headOnly
// 链头门由投影 done 推导、实写 stopped 载荷与链停下 info 诊断、写失败 warn 诊断（承重
// 用例 9 写入路径的失败面）、检查点桩零调用（AC 三.20 分句——停链出口不查检查点表）、
// 读投影到写事件全程同步（签名收窄 (info) => void）。投影/会话全替身（纯逻辑档——替身
// 只落测试目录）。
import { describe, expect, it } from 'vitest'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import {
  createStopChain,
  type LoopAbnormalEndInfo,
  type StopChainDeps,
} from '../../host/schedule/chain.js'
import type { ForgeScheduleState } from '../../host/schedule/projection.js'
import type { ProjectionSession } from '../../host/faces.js'
import type { ForgeDiagBase } from '../../host/faces.js'

function stateOf(partial: Partial<ForgeScheduleState>): ForgeScheduleState {
  return {
    chainId: 'chain-1',
    slugs: ['feat-a', 'feat-b'],
    done: [],
    open: true,
    ...partial,
  }
}

interface Harness {
  events: Array<{ type: string; data: SessionEvent['data'] }>
  diag: ForgeDiagBase[]
  setHandle: (
    handle:
      | { stateOf(session: ProjectionSession): ForgeScheduleState }
      | undefined,
  ) => void
  failAppend: (times: number) => void
}

function harness(state: ForgeScheduleState | undefined = stateOf({})): {
  deps: StopChainDeps
  h: Harness
} {
  const events: Array<{ type: string; data: SessionEvent['data'] }> = []
  const diag: ForgeDiagBase[] = []
  let appendFails = 0
  let handle:
    | { stateOf(session: ProjectionSession): ForgeScheduleState }
    | undefined = state === undefined ? undefined : { stateOf: () => state }
  const session = {
    id: 'owner-s-1',
    header: {},
    append: (type: string, data: SessionEvent['data']) => {
      if (appendFails > 0) {
        appendFails -= 1
        throw new Error('session append failed')
      }
      events.push({ type, data })
    },
  }
  const deps: StopChainDeps = {
    chainOf: () => handle,
    sessionAnchorOf: () => session,
    diag: (payload) => diag.push(payload),
  }
  return {
    deps,
    h: {
      events,
      diag,
      setHandle: (next) => {
        handle = next
      },
      failAppend: (times) => {
        appendFails = times
      },
    },
  }
}

function info(partial: Partial<LoopAbnormalEndInfo> = {}): LoopAbnormalEndInfo {
  return {
    slug: 'feat-a',
    reason: 'timeout',
    ownerSessionId: 'owner-s-1',
    projectKey: 'p-1',
    ...partial,
  }
}

describe('createStopChain · 统一出口（§6 幂等停链，改读投影 done）', () => {
  it('链 open：实写 stopped（载荷 action/chainId/slugs/reason）+ 链停下 info 诊断', () => {
    const { deps, h } = harness()
    createStopChain(deps)(info({ reason: 'halted' }))
    expect(h.events).toEqual([
      {
        type: 'forge/schedule',
        data: {
          action: 'stopped',
          chainId: 'chain-1',
          slugs: ['feat-a', 'feat-b'],
          reason: 'halted',
        },
      },
    ])
    expect(h.diag).toEqual([
      expect.objectContaining({
        level: 'info',
        event: 'forge-schedule',
        sessionId: 'owner-s-1',
        chainId: 'chain-1',
        slug: 'feat-a',
        projectId: 'p-1',
      }),
    ])
    expect(h.diag[0]?.message).toContain('编排链停下')
    expect(h.diag[0]?.message).toContain('halted')
  })

  it('链已停止（open=false）：不重复写第二条 stopped——幂等由投影状态承载（AC 三.19，承重用例 9）', () => {
    const { deps, h } = harness(stateOf({ open: false }))
    createStopChain(deps)(info())
    expect(h.events).toEqual([])
    expect(h.diag).toEqual([])
  })

  it('节点已全部收口（done 覆盖 slugs，head=null）：driver 径不改判——照写 stopped（head 推导只属 headOnly 径）', () => {
    const { deps, h } = harness(stateOf({ done: ['feat-a', 'feat-b'] }))
    createStopChain(deps)(info())
    expect(h.events).toHaveLength(1)
  })

  it('异常结束容器不在编排 slugs 内：零触碰（非编排循环不接线）', () => {
    const { deps, h } = harness()
    createStopChain(deps)(info({ slug: 'feat-x' }))
    expect(h.events).toEqual([])
  })

  it('判定链头只读投影不查检查点表：deps 无检查点读面缝（AC 三.20 分句）', () => {
    // 形状 pin：StopChainDeps 不再携带 checkpointsOf——检查点读面退出停链判定（编译期
    // 拦截回潮：deps 重新收该缝则此断言 tsc 红）；行为面：判定只经投影 state 推导。
    type DepsCarryCheckpoints = 'checkpointsOf' extends keyof StopChainDeps
      ? true
      : false
    const depsShapePin: DepsCarryCheckpoints = false
    expect(depsShapePin).toBe(false)
    const { deps, h } = harness(stateOf({ done: ['feat-b'] }))
    createStopChain(deps)(info())
    expect(h.events).toHaveLength(1)
  })

  it('读缝缺席（句柄/会话锚）：warn 一次后零停链——行为零变化', () => {
    const noHandle = harness()
    noHandle.h.setHandle(undefined)
    createStopChain(noHandle.deps)(info())
    expect(noHandle.h.events).toEqual([])
    const noAnchor = harness()
    createStopChain({ ...noAnchor.deps, sessionAnchorOf: () => undefined })(
      info(),
    )
    expect(noAnchor.h.events).toEqual([])
  })

  it('append 抛错：warn 留痕（编排事件写入失败诊断）不外抛——写入失败面', () => {
    const { deps, h } = harness()
    h.failAppend(1)
    expect(() => createStopChain(deps)(info())).not.toThrow()
    expect(h.events).toEqual([])
    expect(
      h.diag.some(
        (d) => d.level === 'warn' && d.message.includes('编排事件写入失败'),
      ),
    ).toBe(true)
  })

  it('同步签名收窄：返回 void（读投影到写事件全程同步——host.md §5）', () => {
    const { deps } = harness()
    expect(createStopChain(deps)(info())).toBeUndefined()
  })

  it('读缝自身抛错 fail-soft 全包：不外溢（fire-and-forget 消费面零循环正确性依赖）', () => {
    const { deps } = harness()
    const stop = createStopChain({
      ...deps,
      chainOf: () => {
        throw new Error('boom')
      },
    })
    expect(() => stop(info())).not.toThrow()
  })
})

describe('createStopChain · headOnly 链头门（§6 接线点③ 重建径 restart-unresumable，链头由 done 推导）', () => {
  it('容器是当前链头 ∧ 链 open：实写 stopped（reason=restart-unresumable）+ info 诊断', () => {
    const { deps, h } = harness()
    createStopChain({ ...deps, headOnly: true })(
      info({ reason: 'restart-unresumable' }),
    )
    expect(h.events).toEqual([
      {
        type: 'forge/schedule',
        data: {
          action: 'stopped',
          chainId: 'chain-1',
          slugs: ['feat-a', 'feat-b'],
          reason: 'restart-unresumable',
        },
      },
    ])
    expect(h.diag[0]?.level).toBe('info')
    expect(h.diag[0]?.message).toContain('restart-unresumable')
  })

  it('容器不是当前链头（done 未含头、后继已收口 → head=链头另一节点）：零停链不写事件', () => {
    const { deps, h } = harness(stateOf({ done: ['feat-b'] }))
    createStopChain({ ...deps, headOnly: true })(info({ slug: 'feat-b' }))
    expect(h.events).toEqual([])
  })

  it('全部节点已收口（done 覆盖 slugs，head=null 编排结束推导）：不写 stopped', () => {
    const { deps, h } = harness(stateOf({ done: ['feat-a', 'feat-b'] }))
    createStopChain({ ...deps, headOnly: true })(info())
    expect(h.events).toEqual([])
  })

  it('后继节点已收口、链头未收口（head=链头）：链头命中照写 stopped', () => {
    const { deps, h } = harness(stateOf({ done: ['feat-b'] }))
    createStopChain({ ...deps, headOnly: true })(info())
    expect(h.events).toHaveLength(1)
    expect((h.events[0]!.data as { reason: string }).reason).toBe('timeout')
  })

  it('链已停止（open=false）后链头循环异常结束：不写第二条 stopped（AC 三.19）', () => {
    const { deps, h } = harness(
      stateOf({ open: false, done: ['feat-a', 'feat-b'] }),
    )
    createStopChain({ ...deps, headOnly: true })(
      info({ reason: 'restart-unresumable' }),
    )
    expect(h.events).toEqual([])
  })

  it('headOnly 缺省（driver 三触发点径）：非链头容器的异常结束照写 stopped——行为零变化', () => {
    const { deps, h } = harness()
    createStopChain(deps)(info({ slug: 'feat-b' }))
    expect(h.events).toHaveLength(1)
  })
})
