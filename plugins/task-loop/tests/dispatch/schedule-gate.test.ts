// dispatch 编排门单测（forge-schedule-command §4 / 测试策略第 4 类——门改读投影 done）：
// 门判定纯函数矩阵（开门序逐格：open / head=null 恒过 / 链头放行 / removed-from-chain /
// 门② 上一节点未收口拒 / 非链头拒附 stop 指引）；门工厂经投影读缝桩（仅投影缝缺席
// 关门——检查点读面不进门，deps 形状 pin）；拒绝路径诊断（event 'forge-schedule'，
// warn，带 chainId/容器）；门同步（无 Promise）。替身只落测试目录。
import { describe, expect, it } from 'vitest'
import {
  chainGateVerdictOf,
  chainNotHeadGuidance,
  chainPrevNotRetroDoneGuidance,
  chainRemovedFromChainGuidance,
  createChainGate,
  type ChainGateDeps,
  type ChainGateInput,
} from '../../host/schedule/chain.js'
import {
  initForgeScheduleState,
  applyForgeScheduleEvent,
} from '../../host/schedule/projection.js'
import type { ForgeScheduleState } from '../../host/schedule/projection.js'
import type { ForgeDiagBase, ForgeDiagPayload } from '../../host/faces.js'

// ─────────────────────────── 投影态构造（真实折叠——事件侧语义） ───────────────────────────

/** created + 逐个 node-done 折叠出的链状态（done 由事件折叠承载，不手写） */
function chainState(
  slugs: readonly string[],
  done: readonly string[] = [],
  chainId = 'chain-1',
): ForgeScheduleState {
  let state = initForgeScheduleState()
  state = applyForgeScheduleEvent(state, {
    type: 'forge/schedule',
    data: { action: 'created', chainId, slugs },
  })
  for (const slug of done) {
    state = applyForgeScheduleEvent(state, {
      type: 'forge/schedule',
      data: { action: 'node-done', chainId, slug },
    })
  }
  return state
}

describe('chainGateVerdictOf · 门判定纯函数矩阵（开门序逐格）', () => {
  it('open（含链外容器）不 open 恒过', () => {
    const closed: ForgeScheduleState = {
      ...chainState(['a', 'b']),
      open: false,
    }
    expect(chainGateVerdictOf({ state: closed, slug: 'b' })).toEqual({
      ok: true,
    })
    expect(
      chainGateVerdictOf({ state: initForgeScheduleState(), slug: 'x' }),
    ).toEqual({ ok: true })
  })

  it('head = null（done 覆盖 slugs——编排结束与残态同口径）恒过', () => {
    const verdict = chainGateVerdictOf({
      state: chainState(['a', 'b'], ['a', 'b']),
      slug: 'b',
    })
    expect(verdict).toEqual({ ok: true })
  })

  it('残态放行：node-done 写成功、紧随的 stopped 写失败（事件日志无 stopped——chainState 真实折叠即残态）→ 派发任意容器恒过（AC 三.13·三面收口）', () => {
    const state = chainState(['a', 'b', 'c'], ['a', 'b', 'c'])
    expect(state.open).toBe(true)
    expect([...state.done]).toEqual(['a', 'b', 'c'])
    expect(chainGateVerdictOf({ state, slug: 'a' })).toEqual({ ok: true })
    expect(chainGateVerdictOf({ state, slug: 'c' })).toEqual({ ok: true })
  })

  it('链头放行（done 推导——尚不在 done 的第一个 slug）', () => {
    expect(
      chainGateVerdictOf({ state: chainState(['a', 'b', 'c']), slug: 'a' }),
    ).toEqual({ ok: true })
  })

  it('链头收口后新链头放行（done 推进链头——门② 免检）', () => {
    expect(
      chainGateVerdictOf({
        state: chainState(['a', 'b', 'c'], ['a']),
        slug: 'b',
      }),
    ).toEqual({ ok: true })
  })

  it('removed-from-chain：不在链内的容器先于门②与非链头判定被拒，回执指名当前链头', () => {
    const verdict = chainGateVerdictOf({
      state: chainState(['a', 'b', 'c'], ['a']),
      slug: 'removed',
    })
    expect(verdict.ok).toBe(false)
    if (verdict.ok) return
    expect(verdict.code).toBe('removed-from-chain')
    expect(verdict.message).toBe('派发拒绝：removed 已移出编排')
    expect(verdict.guidance).toEqual([chainRemovedFromChainGuidance('b')])
    expect(verdict.chainId).toBe('chain-1')
  })

  it('门②：链头直接后继在上一节点未收口（不在 done）时拒，文案不再提检查点', () => {
    const verdict = chainGateVerdictOf({
      state: chainState(['a', 'b', 'c']),
      slug: 'b',
    })
    expect(verdict.ok).toBe(false)
    if (verdict.ok) return
    expect(verdict.code).toBe('prev-not-retro-done')
    expect(verdict.message).toContain('上一节点 a 尚未收口')
    expect(verdict.message).not.toContain('检查点')
    expect(verdict.guidance).toEqual([chainPrevNotRetroDoneGuidance('a')])
  })

  it('门②：上一节点在 done 时放行（done 为单一事实源）', () => {
    expect(
      chainGateVerdictOf({
        state: chainState(['a', 'b', 'c'], ['a']),
        slug: 'b',
      }),
    ).toEqual({ ok: true })
  })

  it('门①：非链头且非直接后继拒，回执指明当前链头', () => {
    const verdict = chainGateVerdictOf({
      state: chainState(['a', 'b', 'c']),
      slug: 'c',
    })
    expect(verdict.ok).toBe(false)
    if (verdict.ok) return
    expect(verdict.code).toBe('not-head')
    expect(verdict.message).toContain('c')
    expect(verdict.message).toContain('a')
    expect(verdict.guidance).toEqual([chainNotHeadGuidance('a')])
  })

  it('门① guidance 附 stop 重建指引（升版旧链兼容口径）', () => {
    expect(chainNotHeadGuidance('a')).toContain(
      '/forge-schedule stop 后重新建链',
    )
  })

  it('拒判定携带 chainId（诊断与回执溯源）', () => {
    const verdict = chainGateVerdictOf({
      state: chainState(['a', 'b']),
      slug: 'b',
    })
    expect(verdict.ok).toBe(false)
    if (!verdict.ok) expect(verdict.chainId).toBe('chain-1')
  })
})

// ─────────────────────────── 门工厂（投影读缝桩——deps 形状 pin） ───────────────────────────

function harnessDeps(
  opts: {
    handle?: NonNullable<ReturnType<ChainGateDeps['chainOf']>> | undefined
    diag?: ForgeDiagPayload[]
  } = {},
): ChainGateDeps {
  const handle =
    'handle' in opts
      ? opts.handle
      : { stateOf: () => chainState(['a', 'b', 'c']) }
  return {
    chainOf: () => handle,
    ...(opts.diag !== undefined
      ? { diag: (p: ForgeDiagBase) => opts.diag!.push(p as ForgeDiagPayload) }
      : {}),
  }
}

const INPUT = (slug: string) => ({
  session: { id: 's-1' },
  sessionId: 's-1',
  projectKey: 'pk',
  slug,
})

describe('createChainGate · 投影缝与同步性', () => {
  it('门同步：判定结果非 Promise（签名收窄——闭包内零 await 的行为面）', () => {
    const gate = createChainGate(harnessDeps())
    const verdict = gate(INPUT('b'))
    expect(!(verdict instanceof Promise)).toBe(true)
    expect(verdict.ok).toBe(false)
  })

  it('投影缝缺席（句柄未就绪）= 门关闭恒过', () => {
    const gate = createChainGate({ chainOf: () => undefined })
    expect(gate(INPUT('c'))).toEqual({ ok: true })
  })

  it('stateOf 抛错 = 门关闭放行（fail-soft warn 留痕）', () => {
    const diag: ForgeDiagPayload[] = []
    const gate = createChainGate(
      harnessDeps({
        handle: {
          stateOf: () => {
            throw new Error('projection gone')
          },
        },
        diag,
      }),
    )
    expect(gate(INPUT('b'))).toEqual({ ok: true })
    expect(diag).toHaveLength(1)
    expect(diag[0]!.level).toBe('warn')
    expect(diag[0]!.message).toContain('projection gone')
  })

  it('已移出编排的容器被拒：回执指出移出编排并指名当前链头（removed-from-chain 端到端）', () => {
    // 编排 [a, b, c]，updated 移除 c 后（真实 updated 折叠）派发 c → 拒，指名链头 a
    let state = chainState(['a', 'b', 'c'])
    state = applyForgeScheduleEvent(state, {
      type: 'forge/schedule',
      data: { action: 'updated', chainId: 'chain-1', slugs: ['a', 'b'] },
    })
    const gate = createChainGate(
      harnessDeps({ handle: { stateOf: () => state } }),
    )
    const verdict = gate(INPUT('c'))
    expect(verdict.ok).toBe(false)
    if (verdict.ok) return
    expect(verdict.code).toBe('removed-from-chain')
    expect(verdict.guidance).toEqual([chainRemovedFromChainGuidance('a')])
  })

  it('检查点读面退出 deps 形状（ChainGateDeps 无 checkpointsOf——形状 pin 编译期生效）', () => {
    // 类型面 pin：若门工厂重新引入检查点读缝，此对象字面量多余键在 tsc 下即红
    const deps: ChainGateDeps = harnessDeps()
    expect(Object.keys(deps)).toEqual(['chainOf'])
  })

  it('门判定链头只读投影不查检查点表：检查点桩全程零调用（AC 三.20 分句）', () => {
    // 调用即计次桩经宽断言塞进 deps——正式 deps 形状已无此缝，门判定全程不触达
    let checkpointCalls = 0
    const gate = createChainGate({
      ...harnessDeps(),
      checkpointsOf: () => ({
        listCheckpoints: async () => {
          checkpointCalls += 1
          return []
        },
      }),
    } as ChainGateDeps)
    const verdict = gate(INPUT('b'))
    expect(verdict.ok).toBe(false)
    expect(checkpointCalls).toBe(0)
  })
})

describe('createChainGate · 拒绝路径诊断（测试策略第 10 类）', () => {
  it("门拒绝发诊断：event 'forge-schedule'、warn、载荷带 chainId/容器/原因/会话", () => {
    const diag: ForgeDiagPayload[] = []
    const gate = createChainGate(harnessDeps({ diag }))
    gate(INPUT('b'))
    expect(diag).toHaveLength(1)
    const payload = diag[0]!
    expect(payload.level).toBe('warn')
    expect(payload.event).toBe('forge-schedule')
    expect(payload.slug).toBe('b')
    expect(payload.chainId).toBe('chain-1')
    expect(payload.sessionId).toBe('s-1')
    expect(payload.projectId).toBe('pk')
    expect(payload.message).toContain('prev-not-retro-done')
  })

  it('放行不发诊断（零噪声）', () => {
    const diag: ForgeDiagPayload[] = []
    const gate = createChainGate(harnessDeps({ diag }))
    gate(INPUT('a'))
    expect(diag).toEqual([])
  })
})

// ─────────────────────────── 开链会话重捕获通报（bug 88e9b0d3） ───────────────────────────

describe('createChainGate · 开链会话重捕获通报（bug 88e9b0d3）', () => {
  it('会话投影有开链 → onOpenChainSession 以 input.session 通报（门判定语义零变化）', () => {
    const seen: ChainGateInput['session'][] = []
    const gate = createChainGate({
      ...harnessDeps(),
      onOpenChainSession: (s) => {
        seen.push(s)
      },
    })
    const session = { id: 'sess-owner' }
    const verdict = gate({
      session,
      sessionId: 's-1',
      projectKey: 'pk',
      slug: 'a',
    })
    expect(seen).toEqual([session])
    expect(verdict).toEqual({ ok: true })
  })

  it('链已结束（open=false）→ 不通报', () => {
    const seen: ChainGateInput['session'][] = []
    const gate = createChainGate({
      ...harnessDeps({
        handle: { stateOf: () => ({ ...chainState(['a']), open: false }) },
      }),
      onOpenChainSession: (s) => {
        seen.push(s)
      },
    })
    gate(INPUT('a'))
    expect(seen).toEqual([])
  })

  it('onOpenChainSession 抛错 → 判定不受影响（fail-soft，通报面异常不外溢）', () => {
    const gate = createChainGate({
      ...harnessDeps(),
      onOpenChainSession: () => {
        throw new Error('recapture boom')
      },
    })
    expect(gate(INPUT('a'))).toEqual({ ok: true })
    expect(gate(INPUT('b')).ok).toBe(false)
  })
})
