// 3.4 单测 —— in-process driver 真绑定适配器（spawn/in-process-driver.ts）：
// 上游驱动器经 vi.mock 桩化（真驱动器需要 dsh 宿主 agent 工厂——boot 冒烟/dogfood 联证），
// 本测试锁适配契约：SpawnWorkerRequest → startInProcessRun 请求映射（prompt 文本块 /
// parent/signal 透传 / toolFilter deny 展开 / agentOptions 条件携带 / one-shot descriptor
// version 3 + provider 'forge-dispatch' + label）+ run → 句柄映射（id=workerSessionId /
// result stopReason+output 文本投影 / dispose 委托）。驱动器缺席（动态 import 拒绝）=
// spawn 拒绝面（ERR_SPAWN_FAILED 由 dispatchTask 防线承接——缺席形态联证）。
import { describe, expect, it, vi } from 'vitest'

const startInProcessRun =
  vi.fn<
    (
      request: ResolvedSubagentStartRequest,
      options: InProcessRunOptions,
    ) => Promise<SubagentRun>
  >()

vi.mock('@deepseek-ai/dsh-subagent-in-process-driver', () => ({
  startInProcessRun: (
    request: ResolvedSubagentStartRequest,
    options: InProcessRunOptions,
  ) => startInProcessRun(request, options),
}))

import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { InProcessRunOptions } from '@deepseek-ai/dsh-subagent-in-process-driver'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { AgentCancelCause, Session } from '@deepseek-ai/dsh-session'
import type {
  ResolvedSubagentStartRequest,
  SubagentRun,
} from '@deepseek-ai/dsh-subagent'
import {
  appendCatalogChild,
  createInProcessDriverSpawn,
} from '../../host/spawn/in-process-driver.js'
import type { SpawnWorkerRequest } from '../../host/dispatch-core/index.js'
import type { WorkerTreeGuard } from '../../host/spawn/job-tree.js'

/** 守卫桩工厂（reclaim 调用计数——改进 4 终态可达断言） */
function guardSpy() {
  const reclaims: number[] = []
  const guard: WorkerTreeGuard = {
    keeperPid: 4242,
    whenReady: Promise.resolve(),
    exclude: () => {},
    reclaim: async () => {
      reclaims.push(Date.now())
      return true
    },
  }
  return { guard, reclaims, factory: () => guard }
}

const flush = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0))

function sessionStub(
  spec: {
    readonly id?: string
    readonly header?: Partial<Session['header']>
  } = {},
): Session & { append: ReturnType<typeof vi.fn> } {
  const session = Object.create(null) as Session
  const header = Object.create(null) as Session['header']
  return Object.assign(session, {
    id: SessionId(spec.id ?? 'session'),
    header: Object.assign(header, spec.header ?? {}),
    append: vi.fn(),
  })
}

function agentStub(
  spec: {
    readonly session?: Session
    readonly cancel?: (cause: { readonly kind: 'parent' }) => void
  } = {},
): Agent {
  const agent = Object.create(null) as Agent
  return Object.assign(
    agent,
    { session: spec.session ?? sessionStub() },
    spec.cancel !== undefined ? { cancel: spec.cancel } : {},
  )
}

type StubEvent =
  | { type: 'turn/start'; seq: number; time: number; data: { turn: number } }
  | {
      type: 'step/start'
      seq: number
      time: number
      data: { turn: number; step: number }
    }
  | {
      type: 'assistant/message'
      seq: number
      time: number
      data: Record<string, never>
    }
  | {
      type: 'turn/end'
      seq: number
      time: number
      data: {
        turn: number
        reason:
          | { kind: 'completed' }
          | { kind: 'aborted'; reason: AgentCancelCause }
          | { kind: 'blocked' }
          | { kind: 'error'; error: { code: string; message: string } }
          | { kind: 'max-tokens' }
      }
    }

/** 官方 SubagentRun 桩（真形状子集——id/localAgent/result/dispose；events 在场 =
 *  session.snapshotEvents 桩——d5c4a1fa 适配层从子会话事件取末条 turn/end reason） */
function runStub(
  over: Partial<{
    id: string
    stopReason: 'completed' | 'aborted' | 'error' | 'max-tokens'
    output: readonly ContentBlock[]
    events: readonly StubEvent[]
    localAgent: Agent
  }> = {},
): SubagentRun {
  const events = over.events
  const session =
    over.localAgent !== undefined
      ? undefined
      : Object.assign(
          sessionStub({
            id: over.id ?? 'worker-session-7',
            header: {
              id: SessionId(over.id ?? 'worker-session-7'),
              createdAt: 1_760_000_000_000,
            },
          }),
          events !== undefined
            ? { snapshotEvents: (): readonly StubEvent[] => events }
            : {},
        )
  const localAgent =
    over.localAgent ?? agentStub(session !== undefined ? { session } : {})
  return {
    id: SessionId(over.id ?? 'worker-session-7'),
    localAgent,
    result: Promise.resolve({
      output: over.output ?? [{ type: 'text', text: 'worker final answer' }],
      stopReason: over.stopReason ?? 'completed',
    }),
    dispose: vi.fn(async () => {}),
  }
}

/** 派发父会话桩（session.append 可断言——catalog 目录事实落点；header 可注入 cwd 钉定面） */
function parentStub(
  over: { readonly header?: Partial<Session['header']> } = {},
): Agent & {
  readonly session: Session & { append: ReturnType<typeof vi.fn> }
} {
  const session = sessionStub({ id: 'dispatch-1', header: over.header })
  return Object.assign(agentStub({ session }), { session })
}

function nonTextBlockStub(): ContentBlock {
  const block = Object.create(null) as ContentBlock
  return Object.assign(block, { type: 'image', url: 'x' })
}

describe('createInProcessDriverSpawn（适配契约——驱动器桩化）', () => {
  it('请求映射：prompt 文本块 / parent+signal 透传 / toolFilter deny 展开 / agentOptions 携带 / one-shot descriptor v3', async () => {
    const spawn = createInProcessDriverSpawn()
    const parent = parentStub()
    const signal = new AbortController().signal
    startInProcessRun.mockResolvedValueOnce(runStub())
    const handle = await spawn({
      prompt: 'BRIEFING FULL TEXT',
      parent,
      signal,
      toolFilter: { deny: ['ask-user', 'queryTask'] },
      agentOptions: {
        provider: 'deepseek',
        model: 'reasoner',
        reasoningEffort: 'high',
      },
      label: 'feat-x/2.5',
    })
    expect(handle.workerSessionId).toBe('worker-session-7')
    expect(startInProcessRun).toHaveBeenCalledTimes(1)
    const [request, options] = startInProcessRun.mock.calls[0]!
    expect(options).toEqual({})
    expect(request.prompt).toEqual([
      { type: 'text', text: 'BRIEFING FULL TEXT' },
    ])
    expect(request.parent).toBe(parent)
    expect(request.signal).not.toBe(signal) // 中继解耦（bug 修复）——驱动器不直挂调用方 signal
    expect(request.signal.aborted).toBe(false)
    expect(request.label).toBe('feat-x/2.5')
    expect(request.toolFilter).toEqual({ deny: ['ask-user', 'queryTask'] })
    expect(request.agentOptions).toEqual({
      provider: 'deepseek',
      model: 'reasoner',
      reasoningEffort: 'high',
    })
    expect(request.descriptor).toEqual({
      version: 3,
      mode: 'one-shot',
      provider: 'forge-dispatch',
      label: 'feat-x/2.5',
    })
  })

  it('toolFilter 完整 ToolRestriction 原样透传（expert-squad-forge 1.4）：allow+deny 双键展开复制；allow 含未知名原样携带（fail-closed loud 校验归上游创建窗口）；deny 缺席 = 键不携带', async () => {
    const spawn = createInProcessDriverSpawn()
    startInProcessRun.mockResolvedValueOnce(runStub())
    await spawn({
      prompt: 'P',
      parent: parentStub(),
      signal: new AbortController().signal,
      toolFilter: {
        allow: ['read', 'grep', 'ghost-unknown-tool'],
        deny: ['queryTask'],
      },
    })
    const [request] = startInProcessRun.mock.calls[0]!
    expect(request.toolFilter).toEqual({
      allow: ['read', 'grep', 'ghost-unknown-tool'],
      deny: ['queryTask'],
    })
    startInProcessRun.mockResolvedValueOnce(runStub())
    await spawn({
      prompt: 'P',
      parent: parentStub(),
      signal: new AbortController().signal,
      toolFilter: {},
    })
    const [bare] = startInProcessRun.mock.calls[1]!
    expect(Object.keys(bare.toolFilter ?? {})).toEqual([])
  })

  it('agentOptions 缺席 = 请求不携带键（回退父会话继承——直传 undefined 会被上游视为显式覆盖）', async () => {
    const spawn = createInProcessDriverSpawn()
    startInProcessRun.mockResolvedValueOnce(runStub())
    await spawn({
      prompt: 'P',
      parent: parentStub(),
      signal: new AbortController().signal,
      toolFilter: { deny: [] },
      label: 'a/1',
    })
    const [request] = startInProcessRun.mock.calls[0]!
    expect('agentOptions' in request).toBe(false)
  })

  it('persona 透传（S2 分层承载）：persona 在场 = 请求携带原文；缺席 = 请求不携带键', async () => {
    const spawn = createInProcessDriverSpawn()
    startInProcessRun.mockResolvedValueOnce(runStub())
    await spawn({
      prompt: 'P',
      parent: parentStub(),
      signal: new AbortController().signal,
      toolFilter: { deny: [] },
      persona: '你是质量门守卫：只认全绿证据。',
    })
    const [request] = startInProcessRun.mock.calls[0]!
    expect(request.persona).toBe('你是质量门守卫：只认全绿证据。')
    startInProcessRun.mockResolvedValueOnce(runStub())
    await spawn({
      prompt: 'P',
      parent: parentStub(),
      signal: new AbortController().signal,
      toolFilter: { deny: [] },
    })
    const [request2] = startInProcessRun.mock.calls[1]!
    expect('persona' in request2).toBe(false)
  })

  it('result 映射：stopReason 平移 + output text 块拼接（非 text 块跳过）；dispose 委托 run.dispose', async () => {
    const spawn = createInProcessDriverSpawn()
    const run = runStub({
      stopReason: 'max-tokens',
      output: [
        { type: 'text', text: 'part one' },
        nonTextBlockStub(),
        { type: 'text', text: 'part two' },
      ],
    })
    startInProcessRun.mockResolvedValueOnce(run)
    const handle = await spawn({
      prompt: 'P',
      parent: parentStub(),
      signal: new AbortController().signal,
      toolFilter: { deny: [] },
    })
    const result = await handle.result
    expect(result).toEqual({
      stopReason: 'max-tokens',
      output: 'part one\npart two',
    })
    await handle.dispose()
    expect(run.dispose).toHaveBeenCalledTimes(1)
  })

  it('bug: abort 送达已处置的子代理时，cancel 抛错不得炸穿宿主（ctrl+r 刷新白屏——uncaught fatal）', async () => {
    const spawn = createInProcessDriverSpawn()
    const upstream = new AbortController()
    // 桩复刻上游真行为（child.cancel → inbox.clear → projection 已注销时抛错——线上
    // 同款报错原文）：abort 后转发直调 localAgent.cancel，抛错必须被缝内就地吞掉
    const run = runStub({
      localAgent: agentStub({
        session: sessionStub({
          header: {
            id: SessionId('worker-session-7'),
            createdAt: 1_760_000_000_000,
          },
        }),
        cancel: () => {
          throw new Error(
            `agent "182ae054" cannot read inbox state: its projection registration is not active`,
          )
        },
      }),
    })
    startInProcessRun.mockResolvedValueOnce(run)
    await spawn({
      prompt: 'P',
      parent: parentStub(),
      signal: upstream.signal,
      toolFilter: { deny: [] },
    })
    expect(() => upstream.abort('refresh')).not.toThrow()
    // abort 已送达（cancel 被调用过且抛错被吞）——再 abort 幂等无操作
    expect(() => upstream.abort('refresh-again')).not.toThrow()
  })

  it('abort 转发：上游 signal abort → 直调 localAgent.cancel（正常取消路径不回退）；驱动器信号永不 abort', async () => {
    const spawn = createInProcessDriverSpawn()
    const upstream = new AbortController()
    let driverSignal: AbortSignal | undefined
    const cancel = vi.fn()
    let settle!: (r: {
      output: readonly ContentBlock[]
      stopReason: 'completed' | 'aborted' | 'error' | 'max-tokens'
    }) => void
    startInProcessRun.mockImplementationOnce(
      async (request: ResolvedSubagentStartRequest) => {
        driverSignal = request.signal
        // 受控结算：result 挂起，测试在 abort 之后才 settle——映射在结算时读 cancelled（真时序）
        const run: SubagentRun = {
          id: SessionId('worker-session-7'),
          result: new Promise<{
            output: readonly ContentBlock[]
            stopReason: 'completed' | 'aborted' | 'error' | 'max-tokens'
          }>((resolve) => {
            settle = resolve
          }),
          dispose: async () => {},
          localAgent: agentStub({
            session: sessionStub({
              header: {
                id: SessionId('worker-session-7'),
                createdAt: 1_760_000_000_000,
              },
            }),
            cancel: (cause) => cancel(cause),
          }),
        }
        return run
      },
    )
    const handle = await spawn({
      prompt: 'P',
      parent: parentStub(),
      signal: upstream.signal,
      toolFilter: { deny: [] },
    })
    expect(driverSignal).toBeDefined()
    expect(driverSignal!.aborted).toBe(false)
    upstream.abort()
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(cancel).toHaveBeenCalledWith({ kind: 'parent' })
    expect(driverSignal!.aborted).toBe(false) // 中继信号永不 abort（驱动器监听器不再有炸点）
    settle({
      output: [{ type: 'text', text: 'worker final answer' }],
      stopReason: 'max-tokens',
    })
    expect((await handle.result).stopReason).toBe('aborted') // cancelled → 'aborted' 缝内投影
  })

  it('bug d5c4a1fa（E2 缝判别）：子会话末条 turn/end reason（含 error.code）随结果透出——限流码可达 handle.result', async () => {
    const spawn = createInProcessDriverSpawn()
    const run = runStub({
      stopReason: 'error',
      output: [{ type: 'text', text: 'mid-turn failure' }], // output 无限流词——码只能来自 turn/end
      events: [
        { type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } },
        { type: 'step/start', seq: 2, time: 2, data: { turn: 1, step: 1 } },
        { type: 'assistant/message', seq: 3, time: 3, data: {} },
        {
          type: 'turn/end',
          seq: 4,
          time: 4,
          data: {
            turn: 1,
            reason: {
              kind: 'error',
              error: {
                code: 'RATE_LIMIT',
                message: 'provider 429 rate limit exceeded',
              },
            },
          },
        },
      ],
    })
    startInProcessRun.mockResolvedValueOnce(run)
    const handle = await spawn({
      prompt: 'P',
      parent: parentStub(),
      signal: new AbortController().signal,
      toolFilter: { deny: [] },
    })
    const result = await handle.result
    expect(result.stopReason).toBe('error')
    expect(result.turnEndReason).toEqual({
      kind: 'error',
      errorCode: 'RATE_LIMIT',
      errorMessage: 'provider 429 rate limit exceeded',
    })
  })

  it('bug d5c4a1fa（fail-soft）：会话事件面缺席 / 无 turn/end = 结果不携带 turnEndReason 键（行为零变化）', async () => {
    const spawn = createInProcessDriverSpawn()
    startInProcessRun.mockResolvedValueOnce(
      runStub({ stopReason: 'completed' }),
    ) // session 无 snapshotEvents
    const bare = await spawn({
      prompt: 'P',
      parent: parentStub(),
      signal: new AbortController().signal,
      toolFilter: { deny: [] },
    })
    expect('turnEndReason' in (await bare.result)).toBe(false)
    const noEnd = runStub({
      stopReason: 'error',
      events: [{ type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } }],
    })
    startInProcessRun.mockResolvedValueOnce(noEnd)
    const noEndHandle = await spawn({
      prompt: 'P',
      parent: parentStub(),
      signal: new AbortController().signal,
      toolFilter: { deny: [] },
    })
    expect('turnEndReason' in (await noEndHandle.result)).toBe(false)
  })

  it('驱动器 start 拒绝 = spawn 拒绝面（dispatchTask ERR_SPAWN_FAILED 防线承接）', async () => {
    const spawn = createInProcessDriverSpawn()
    startInProcessRun.mockRejectedValueOnce(new Error('agent factory rejected'))
    await expect(
      spawn({
        prompt: 'P',
        parent: parentStub(),
        signal: new AbortController().signal,
        toolFilter: { deny: [] },
      }),
    ).rejects.toThrow(/agent factory rejected/)
  })
})

describe('cwd 钉定核销（1.14 判例修复——worker 会话未钉定 worktree、提交落 main）', () => {
  const PIN = 'Z:\\project\\dsh\\dsh-forge\\.forge\\worktrees\\feat-x'

  it('parent 会话 cwd = 钉定检出（含路径拼写变体归一）→ spawn 照常，请求不含 cwd 键（上游无覆盖位）', async () => {
    const spawn = createInProcessDriverSpawn()
    startInProcessRun.mockResolvedValueOnce(runStub())
    const handle = await spawn({
      prompt: 'P',
      parent: parentStub({ header: { cwd: PIN } }),
      signal: new AbortController().signal,
      toolFilter: { deny: [] },
      workspaceCwd: PIN.replaceAll('\\', '/'),
    })
    expect(handle.workerSessionId).toBe('worker-session-7')
    const [request] = startInProcessRun.mock.calls.at(-1)!
    expect('workspaceCwd' in request).toBe(false) // 官方 SubagentStartRequest 无 cwd 覆盖位——不外泄
  })

  it('parent 会话 cwd ≠ 钉定检出（主检出发起形态）→ spawn 拒绝并自解释（上游零触达）', async () => {
    const spawn = createInProcessDriverSpawn()
    await expect(
      spawn({
        prompt: 'P',
        parent: parentStub({ header: { cwd: 'Z:\\project\\dsh\\dsh-forge' } }),
        signal: new AbortController().signal,
        toolFilter: { deny: [] },
        workspaceCwd: PIN,
      }),
    ).rejects.toThrow(/\[spawn-cwd-pin\].*重新发起循环/)
    expect(startInProcessRun).not.toHaveBeenCalled()
  })

  it('parent 会话 cwd 不可读 → spawn 拒绝（不依赖 spawn 时点环境 cwd 的判据面）', async () => {
    const spawn = createInProcessDriverSpawn()
    await expect(
      spawn({
        prompt: 'P',
        parent: parentStub(),
        signal: new AbortController().signal,
        toolFilter: { deny: [] },
        workspaceCwd: PIN,
      }),
    ).rejects.toThrow(/\[spawn-cwd-pin\].*不可读/)
    expect(startInProcessRun).not.toHaveBeenCalled()
  })

  it('workspaceCwd 缺席（工具壳径）= 不核销，行为零变化', async () => {
    const spawn = createInProcessDriverSpawn()
    startInProcessRun.mockResolvedValueOnce(runStub())
    const handle = await spawn({
      prompt: 'P',
      parent: parentStub(),
      signal: new AbortController().signal,
      toolFilter: { deny: [] },
    })
    expect(handle.workerSessionId).toBe('worker-session-7')
  })
})

describe('进程树守卫接线（改进 4——清理路径全部终态可达）', () => {
  const requestOf = (): SpawnWorkerRequest => ({
    prompt: 'P',
    parent: parentStub(),
    signal: new AbortController().signal,
    toolFilter: { deny: [] },
  })

  it('result 终态（completed）→ reclaim 可达', async () => {
    const { reclaims, factory } = guardSpy()
    const spawn = createInProcessDriverSpawn({ treeGuard: factory })
    startInProcessRun.mockResolvedValueOnce(runStub())
    const handle = await spawn(requestOf())
    await handle.result
    await flush()
    expect(reclaims.length).toBeGreaterThanOrEqual(1)
  })

  it('result 异常拒绝（异常终止）→ reclaim 可达', async () => {
    const { reclaims, factory } = guardSpy()
    const spawn = createInProcessDriverSpawn({ treeGuard: factory })
    startInProcessRun.mockResolvedValueOnce({
      ...runStub(),
      result: Promise.reject(new Error('worker crashed')),
    })
    const handle = await spawn(requestOf())
    await expect(handle.result).rejects.toThrow(/worker crashed/)
    await flush()
    expect(reclaims.length).toBeGreaterThanOrEqual(1)
  })

  it('dispose（终态前置收尾）→ reclaim 可达', async () => {
    const { reclaims, factory } = guardSpy()
    const spawn = createInProcessDriverSpawn({ treeGuard: factory })
    const run = runStub()
    startInProcessRun.mockResolvedValueOnce(run)
    const handle = await spawn(requestOf())
    await handle.dispose()
    await flush()
    expect(reclaims.length).toBeGreaterThanOrEqual(1)
    expect(run.dispose).toHaveBeenCalledTimes(1)
  })

  it('start 失败径 → reclaim 可达 + 拒绝照旧上抛', async () => {
    const { reclaims, factory } = guardSpy()
    const spawn = createInProcessDriverSpawn({ treeGuard: factory })
    startInProcessRun.mockRejectedValueOnce(new Error('agent factory rejected'))
    await expect(spawn(requestOf())).rejects.toThrow(/agent factory rejected/)
    await flush()
    expect(reclaims.length).toBe(1)
  })
})

describe('subagent/catalog 目录事实（官方 establishCatalogChild 同式——父会话日志落点）', () => {
  const requestOf = (parent: Agent): SpawnWorkerRequest => ({
    prompt: 'P',
    parent,
    signal: new AbortController().signal,
    toolFilter: { deny: [] },
  })

  it('spawn 发布后向父会话追加 one-shot catalog 事件（version 0 / childId / childCreatedAt / label）', async () => {
    const spawn = createInProcessDriverSpawn()
    const parent = parentStub()
    startInProcessRun.mockResolvedValueOnce(runStub({ id: 'worker-9' }))
    await spawn(requestOf(parent))
    expect(parent.session.append).toHaveBeenCalledTimes(1)
    expect(parent.session.append).toHaveBeenCalledWith('subagent/catalog', {
      version: 0,
      childId: 'worker-9',
      childCreatedAt: 1_760_000_000_000,
      mode: 'one-shot',
      // label 缺席 = 不携带键（官方 one-shot 分支同式）
    })
  })

  it('label 在场 = 事件携带 label 键', async () => {
    const spawn = createInProcessDriverSpawn()
    const parent = parentStub()
    startInProcessRun.mockResolvedValueOnce(runStub())
    await spawn({ ...requestOf(parent), label: 'feat-x/2.5' })
    expect(parent.session.append).toHaveBeenCalledWith('subagent/catalog', {
      version: 0,
      childId: 'worker-session-7',
      childCreatedAt: 1_760_000_000_000,
      mode: 'one-shot',
      label: 'feat-x/2.5',
    })
  })

  it('追加失败 = 官方同语义处置：dispose 该 run + reclaim + spawn 拒绝（catalog 错误上抛）', async () => {
    const { reclaims, factory } = guardSpy()
    const spawn = createInProcessDriverSpawn({ treeGuard: factory })
    const parent = parentStub()
    parent.session.append.mockImplementation(() => {
      throw new Error('session log sealed')
    })
    const run = runStub()
    startInProcessRun.mockResolvedValueOnce(run)
    await expect(spawn(requestOf(parent))).rejects.toThrow(/session log sealed/)
    expect(run.dispose).toHaveBeenCalledTimes(1)
    await flush()
    expect(reclaims.length).toBe(1)
  })

  it('子会话 header.createdAt 不可读 = 拒绝追加（目录事实缺 childCreatedAt 会拒还原——不落半截事实）', async () => {
    const spawn = createInProcessDriverSpawn()
    const parent = parentStub()
    const run = runStub({
      localAgent: agentStub({ session: sessionStub({ header: {} }) }),
    })
    startInProcessRun.mockResolvedValueOnce(run)
    await expect(spawn(requestOf(parent))).rejects.toThrow(
      /\[spawn-catalog\].*childCreatedAt/,
    )
    expect(parent.session.append).not.toHaveBeenCalled()
    expect(run.dispose).toHaveBeenCalledTimes(1)
  })

  it('mode 不写死：catalog mode 取自 descriptor（与上游请求同源）——continuable + label 照追加', async () => {
    const parent = parentStub()
    appendCatalogChild(parent, runStub({ id: 'worker-c' }), {
      mode: 'continuable',
      label: '可续聊任务',
    })
    expect(parent.session.append).toHaveBeenCalledWith('subagent/catalog', {
      version: 0,
      childId: 'worker-c',
      childCreatedAt: 1_760_000_000_000,
      mode: 'continuable',
      label: '可续聊任务',
    })
  })

  it('continuable 缺 label = 拒绝追加（官方 KnownCatalogMode 不变式——该形状会拒还原）', () => {
    const parent = parentStub()
    expect(() =>
      appendCatalogChild(parent, runStub(), { mode: 'continuable' }),
    ).toThrow(/\[spawn-catalog\].*continuable.*label/)
    expect(parent.session.append).not.toHaveBeenCalled()
  })
})
