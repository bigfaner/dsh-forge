// forge/loop-started 发射时序单测（plugin-interaction-contract M1——spec「每个循环实例
// 至多发一次」AC + test-strategy §3 八情形）：真实 createLoopDriver 驱动，spawn/tasks/
// narrator 全进程内桩（LoopDriverDeps 既有注入缝），emitLoopStarted 为记录型闭包。
// 判据：只认领成功（已认领且通过停止/挂起两竞态收口）后、派发 worker 前发射；每循环
// 实例至多一次（标记记在 LoopRecord 上——挂起续接 resume 同实例不再发）；认领失败/
// 无就绪任务/升级处置的轮次零发射；中断后重新派发 = 新实例再发一次（丢失后的收敛机会）。
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  ClaimTaskInput,
  ClaimTaskResult,
} from '../../host/domain/tasks/claim.js'
import type { ListTasksQuery, TaskStats } from '../../host/domain/tasks/list.js'
import type { QueryTaskResult } from '../../host/domain/tasks/query.js'
import type { TasksService } from '../../host/domain/tasks/service.js'
import type {
  TaskCard,
  TaskSnapshot,
  TaskStatus,
} from '../../host/domain/tasks/types.js'
import type { TransitionTaskInput } from '../../host/domain/tasks/transition.js'
import { createLoopDriver, createLoopRegistry } from '../../host/loop/index.js'
import type { LoopDriver, LoopDriverDeps } from '../../host/loop/index.js'
import type { LoopRecord } from '../../host/loop/index.js'
import { createNarrator } from '../../host/notify/index.js'
import type { NarrationChannel, Narrator } from '../../host/notify/index.js'
import type { ForgeEventSink } from '../../host/events/sink.js'
import type { ForgePluginEvent } from '@dsh-forge/lib-api/dto/forge'
import { resetExclusiveLoopSources } from '../../host/dispatch-core/index.js'
import type {
  SpawnWorker,
  SpawnWorkerHandle,
  SpawnWorkerRequest,
} from '../../host/dispatch-core/index.js'
import {
  FORGE_LOOP_STARTED,
  type LoopStartedPayload,
} from '@dsh-forge/lib-api/plugin-events'

const OWNER = 'owner-session-1'
const SOURCE = { slug: 'feat-x' } as const
const PROJECT = 'proj-key-1'

afterEach(() => {
  resetExclusiveLoopSources()
  vi.restoreAllMocks()
})

function snapshot(over: Partial<TaskSnapshot> = {}): TaskSnapshot {
  return {
    taskId: 't-1',
    slug: 'feat-x',
    localId: '2.5',
    title: 'Fix the thing',
    taskType: 'coding-fix',
    taskStatus: 'in_progress',
    fixOfTaskId: 't-0',
    breaking: false,
    complexity: 'high',
    createdAt: '2026-10-11T00:00:00.000Z',
    updatedAt: '2026-10-11T00:00:00.000Z',
    ...over,
  }
}

function statsOf(over: Partial<Record<TaskStatus, number>> = {}): TaskStats {
  const byStatus: Record<TaskStatus, number> = {
    pending: 0,
    in_progress: 0,
    blocked: 0,
    completed: 0,
    skipped: 0,
    rejected: 0,
    suspended: 0,
    interrupted: 0,
    ...over,
  }
  return { total: 1, byStatus, unmetPending: 0, gatedPending: 0 }
}

const NO_TASK: ClaimTaskResult = {
  task: null,
  dispatchPrompt: '',
  persona: 'PERSONA-MATRIX',
  digest: '',
  reclaimed: false,
}

function claimed(localId = '2.5'): ClaimTaskResult {
  return {
    task: snapshot({ localId }),
    dispatchPrompt: 'PERSONA + <task-context>',
    persona: 'PERSONA-MATRIX',
    digest: 'digestabc123',
    reclaimed: false,
  }
}

function queryOf(status: TaskStatus): QueryTaskResult {
  return {
    task: snapshot({ taskStatus: status }),
    container: { slug: 'feat-x' },
    records:
      status === 'completed'
        ? [
            {
              verb: 'submit',
              toStatus: 'completed',
              loopSourced: false,
              payload: { summary: 'did it', commitHash: 'abc1234' },
              actor: 'plugin-tool',
              createdAt: '2026-10-11T01:00:00.000Z',
            },
          ]
        : [],
  }
}

/** spawn 桩：行为可注入（缺省 5ms 后 completed 结算；挂起径注入 pending 永不兑现） */
function trackedSpawn(): {
  spawn: SpawnWorker
  requests: SpawnWorkerRequest[]
  setBehavior: (b: (n: number) => Promise<SpawnWorkerHandle>) => void
} {
  const requests: SpawnWorkerRequest[] = []
  let n = 0
  let behavior: (n: number) => Promise<SpawnWorkerHandle> = async (seq) => {
    const result = new Promise<{ stopReason: string; output: string }>(
      (resolve) => {
        setTimeout(() => resolve({ stopReason: 'completed', output: '' }), 5)
      },
    )
    return { workerSessionId: `worker-${seq}`, result, dispose: async () => {} }
  }
  return {
    requests,
    setBehavior: (b) => {
      behavior = b
    },
    spawn: async (req) => {
      requests.push(req)
      n += 1
      return behavior(n)
    },
  }
}

/** tasks 服务桩（driver.test.ts tasksHarness 的发射时序最小切片——claim 队列可含 Error） */
function tasksHarness() {
  const claimInputs: ClaimTaskInput[] = []
  const transitions: TransitionTaskInput[] = []
  let claimQueue: Array<ClaimTaskResult | Error> = [claimed()]
  let statsQueue: TaskStats[] = [statsOf({ pending: 1 })]
  let queryQueue: QueryTaskResult[] = [queryOf('completed')]
  let reconcileQueue: Array<{
    reconciled: Array<{ slug: string; localId: string }>
  }> = [{ reconciled: [] }]
  const lists: Record<'interrupted' | 'created', TaskCard[]> = {
    interrupted: [],
    created: [],
  }
  const shift = <T>(queue: T[]): T =>
    queue.length > 1 ? (queue.shift() as T) : (queue[0] as T)
  const tasks: TasksService = Object.assign(
    Object.create(null) as TasksService,
    {
      claimTask: async (input: ClaimTaskInput) => {
        claimInputs.push(input)
        if (input.adopt !== undefined) {
          lists.interrupted = lists.interrupted.filter(
            (c) =>
              !(
                c.slug === input.adopt?.slug &&
                c.localId === input.adopt?.localId
              ),
          )
        }
        if (claimQueue[0] instanceof Error) throw claimQueue.shift()
        return shift(claimQueue)
      },
      taskStats: async () => shift(statsQueue),
      listTasks: async (q: ListTasksQuery) => {
        const bucket = q.statusFilter?.[0]
        if (bucket === 'interrupted') return lists.interrupted
        return lists.created
      },
      readUnsettledChain: async () => ({
        unsettled: lists.created.filter(
          (c) =>
            !c.localId.startsWith('fix-') &&
            !c.localId.startsWith('disc-') &&
            c.taskStatus !== 'completed' &&
            c.taskStatus !== 'skipped',
        ),
      }),
      queryTask: async () => shift(queryQueue),
      taskSettlements: async () =>
        lists.created
          .filter((c) => c.taskStatus === 'completed')
          .map((c) => ({
            slug: c.slug,
            localId: c.localId,
            taskType: c.taskType,
            fixDerived: c.sourceTask !== undefined,
            commitHashes: ['abc1234'],
            evidenceDebtCount: 0,
          })),
      addTask: async (input: {
        slug: string
        title: string
        type?: string
      }) => {
        lists.created.push({
          taskId: 'fix-uuid',
          slug: input.slug,
          localId: 'fix-2',
          title: input.title,
          taskType: input.type ?? 'coding-fix',
          taskStatus: 'pending',
          prerequisites: [],
          sessionCount: 0,
          containerSlug: input.slug,
        })
        return {
          taskId: 'fix-uuid',
          slug: input.slug,
          localId: 'fix-2',
          reused: false,
        }
      },
      transitionTask: async (input: TransitionTaskInput) => {
        transitions.push(input)
        return snapshot({ taskStatus: input.toStatus })
      },
      submitTask: async () => {
        throw new Error('loop must never submit (workers settle themselves)')
      },
      reconcileInterrupted: async () => shift(reconcileQueue),
    },
  )
  return {
    tasks,
    transitions,
    setClaim: (q: Array<ClaimTaskResult | Error>) => {
      claimQueue = q
    },
    setStats: (q: TaskStats[]) => {
      statsQueue = q
    },
    setQuery: (q: QueryTaskResult[]) => {
      queryQueue = q
    },
    setReconcile: (
      q: Array<{ reconciled: Array<{ slug: string; localId: string }> }>,
    ) => {
      reconcileQueue = q
    },
  }
}

interface Built {
  driver: LoopDriver
  h: ReturnType<typeof tasksHarness>
  spawn: ReturnType<typeof trackedSpawn>
  events: ForgePluginEvent[]
  /** forge/loop-started 发射记录（载荷逐次直录） */
  loopStarted: LoopStartedPayload[]
  registry: ReturnType<typeof createLoopRegistry>
}

function build(options?: {
  claim?: Array<ClaimTaskResult | Error>
  stats?: TaskStats[]
}): Built {
  const h = tasksHarness()
  if (options?.claim !== undefined) h.setClaim(options.claim)
  if (options?.stats !== undefined) h.setStats(options.stats)
  const channel: NarrationChannel = { send: async () => {} }
  const narrator: Narrator = createNarrator({ channel })
  const events: ForgePluginEvent[] = []
  const sink: ForgeEventSink = {
    emit: (e) => events.push(e),
    prepare: async () => {},
    dirOf: () => undefined,
    remember: () => {},
  }
  const spawn = trackedSpawn()
  const loopStarted: LoopStartedPayload[] = []
  const registry = createLoopRegistry()
  const deps: LoopDriverDeps = {
    projectId: PROJECT,
    registry,
    tasks: h.tasks,
    spawn: spawn.spawn,
    narrator,
    events: sink,
    resolveHeadCommit: async () => 'head-9',
    commitLanding: async () => ({ ok: true, branch: 'feat-x' }),
    // 结算行读缝桩（settleWorkerRun 的 submit 载荷源——无记录 = 载荷面降级，终态不受影响）
    settlements: { lastByTask: () => undefined },
    // forge/loop-started 发射记录闭包（被测缝——临时拆掉 tool-family 注入行时本闭包
    // 在单测侧仍直注 driver；装配缝的锚在 forge-event-seams.test.ts）
    emitLoopStarted: (payload) => {
      loopStarted.push(payload)
    },
    delays: {
      backoffBaseMs: 1,
      patiencePauseMs: 1,
      quiescenceWindowMs: 1,
      quiescencePollMs: 1,
    },
  }
  return {
    driver: createLoopDriver(deps),
    h,
    spawn,
    events,
    loopStarted,
    registry,
  }
}

/** 等待循环终局（登记表注销 = 终态唯一机械信号） */
async function untilSettled(driver: {
  activeOf(id: string): LoopRecord | undefined
}): Promise<void> {
  await vi.waitFor(
    () => {
      expect(driver.activeOf(OWNER)).toBeUndefined()
    },
    { timeout: 8000, interval: 10 },
  )
}

const START = {
  source: SOURCE,
  ownerSessionId: OWNER,
  parent: undefined,
  worktree: 'Z:\\wt\\feat-x',
  projectId: PROJECT,
} as const

describe('forge/loop-started 发射时序（plugin-interaction-contract M1——每循环实例至多一次）', () => {
  it('① 首次认领成功发一次：载荷 = 项目键 + 容器 slug + 会话 id', async () => {
    const built = build({ claim: [claimed(), NO_TASK] })
    await built.driver.start(START)
    await untilSettled(built.driver)
    expect(built.loopStarted).toEqual([
      { projectKey: PROJECT, containerSlug: 'feat-x', sessionId: OWNER },
    ])
    // 事件名常量身份锚（lib 单源——发射经 emitForgeLoopStarted 类型化函数）
    expect(FORGE_LOOP_STARTED).toBe('forge/loop-started')
  })

  it('② 同一实例后续认领不再发：两轮连跑计数恒 1', async () => {
    const built = build({ claim: [claimed('2.1'), claimed('2.2'), NO_TASK] })
    await built.driver.start(START)
    await untilSettled(built.driver)
    expect(built.loopStarted).toHaveLength(1)
    expect(built.spawn.requests).toHaveLength(2) // 两轮都真派发了
  })

  it('③ 无就绪任务而结束（no-task 终局）：零发射', async () => {
    const built = build({ claim: [NO_TASK] })
    await built.driver.start(START)
    await untilSettled(built.driver)
    expect(built.loopStarted).toEqual([])
  })

  it('④ 认领失败（fail-loud 进处置阶梯）：零发射', async () => {
    const built = build({ claim: [new Error('expert profile missing')] })
    await built.driver.start(START)
    // 处置阶梯挂起问询兜底——循环登记保留（挂起态），发射判据只看发射记录
    expect(built.loopStarted).toEqual([])
    await built.driver.stop({ ownerSessionId: OWNER })
  })

  it('⑤ 已发过的实例挂起续接（pause → resume）不再发：resume 后第二轮计数不变', async () => {
    const built = build({ claim: [claimed('3.1'), claimed('3.2'), NO_TASK] })
    // spawn 挂起：首轮 worker 永不兑现——in-flight 稳定在场供 pause 摘牌
    let release: (() => void) | undefined
    built.spawn.setBehavior(async (seq) => {
      if (seq === 1) {
        const result = new Promise<{ stopReason: string; output: string }>(
          (resolve) => {
            release = () => resolve({ stopReason: 'completed', output: '' })
          },
        )
        return { workerSessionId: 'worker-1', result, dispose: async () => {} }
      }
      return {
        workerSessionId: `worker-${seq}`,
        result: Promise.resolve({ stopReason: 'completed', output: '' }),
        dispose: async () => {},
      }
    })
    const started = await built.driver.start(START)
    expect(started).toEqual({ ok: true, loopId: expect.any(String) })
    const loopId = (started as { loopId: string }).loopId
    await vi.waitFor(
      () => {
        const record = built.driver.activeOf(OWNER) as LoopRecord | undefined
        expect(record?.inFlight).toBeDefined()
      },
      { timeout: 8000, interval: 10 },
    )
    expect(built.loopStarted).toHaveLength(1) // 首轮已发
    const paused = await built.driver.pause({
      loopId,
      requesterSessionId: OWNER,
      reason: '测试挂起',
    })
    expect(paused.ok).toBe(true)
    release?.()
    const resumed = built.driver.resume({ loopId })
    expect(resumed.ok).toBe(true)
    await untilSettled(built.driver)
    // 第二轮真实认领并派发（spawn.requests = 2），但同实例不重发
    expect(built.spawn.requests).toHaveLength(2)
    expect(built.loopStarted).toHaveLength(1)
  })

  it('⑥ 认领后被停止竞态收口拦下（claim 窗口 stop）：零发射，任务真化 interrupted', async () => {
    const built = build({ claim: [claimed()] })
    // claim 门控：stop 在 claim 落地前介入 → claim 返回后 bailIfAborted 即让渡
    let openClaim: (() => void) | undefined
    const realClaim = built.h.tasks.claimTask.bind(built.h.tasks)
    vi.spyOn(built.h.tasks, 'claimTask').mockImplementation(async (input) => {
      await new Promise<void>((resolve) => {
        openClaim = resolve
      })
      return realClaim(input)
    })
    const startPromise = built.driver.start(START)
    await vi.waitFor(
      () => {
        expect(openClaim).toBeDefined()
      },
      { timeout: 8000, interval: 10 },
    )
    await built.driver.stop({ ownerSessionId: OWNER })
    openClaim?.()
    await startPromise
    await untilSettled(built.driver)
    expect(built.loopStarted).toEqual([])
    // 停止径接管收口：循环已注销（stop 后 in-flight 缺席 = 未派发未发射的机械信号）
    expect(built.driver.activeOf(OWNER)).toBeUndefined()
  })

  it('⑦ 中断后重新派发：新实例再发一次（合计 2 次——丢失后的收敛机会）', async () => {
    const built = build({ claim: [claimed('4.1'), claimed('4.2'), NO_TASK] })
    // 第一实例：spawn 挂起制造 in-flight → stop 真化 interrupted
    let release: (() => void) | undefined
    built.spawn.setBehavior(async () => {
      const result = new Promise<{ stopReason: string; output: string }>(
        (resolve) => {
          release = () => resolve({ stopReason: 'completed', output: '' })
        },
      )
      return { workerSessionId: 'worker-1', result, dispose: async () => {} }
    })
    await built.driver.start(START)
    await vi.waitFor(
      () => {
        const record = built.driver.activeOf(OWNER) as LoopRecord | undefined
        expect(record?.inFlight).toBeDefined()
      },
      { timeout: 8000, interval: 10 },
    )
    expect(built.loopStarted).toHaveLength(1)
    await built.driver.stop({ ownerSessionId: OWNER })
    release?.()
    await untilSettled(built.driver)
    // 第二实例（重新派发）：恢复读面给回被中断的任务 → adopt 认领成功 → 再发一次
    built.h.setClaim([claimed('4.2'), NO_TASK])
    built.spawn.setBehavior(async (seq) => ({
      workerSessionId: `worker-2-${seq}`,
      result: Promise.resolve({ stopReason: 'completed', output: '' }),
      dispose: async () => {},
    }))
    await built.driver.start(START)
    await untilSettled(built.driver)
    expect(built.loopStarted).toHaveLength(2)
    expect(built.loopStarted[1]).toEqual({
      projectKey: PROJECT,
      containerSlug: 'feat-x',
      sessionId: OWNER,
    })
  })

  it('⑧ 发射缝缺席（emitLoopStarted 未注入）：认领与派发照常成功（丢失语义——事件零正确性依赖）', async () => {
    const h = tasksHarness()
    h.setClaim([claimed(), NO_TASK])
    const channel: NarrationChannel = { send: async () => {} }
    const narrator: Narrator = createNarrator({ channel })
    const events: ForgePluginEvent[] = []
    const sink: ForgeEventSink = {
      emit: (e) => events.push(e),
      prepare: async () => {},
      dirOf: () => undefined,
      remember: () => {},
    }
    const spawned: SpawnWorkerRequest[] = []
    let seq = 0
    const deps: LoopDriverDeps = {
      projectId: PROJECT,
      registry: createLoopRegistry(),
      tasks: h.tasks,
      spawn: async (req) => {
        spawned.push(req)
        seq += 1
        return {
          workerSessionId: `worker-${seq}`,
          result: Promise.resolve({ stopReason: 'completed', output: '' }),
          dispose: async () => {},
        }
      },
      narrator,
      events: sink,
      settlements: { lastByTask: () => undefined },
      // 不注入 emitLoopStarted——机制关闭
      delays: {
        backoffBaseMs: 1,
        patiencePauseMs: 1,
        quiescenceWindowMs: 1,
        quiescencePollMs: 1,
      },
    }
    const driver = createLoopDriver(deps)
    await driver.start(START)
    await untilSettled(driver)
    // 认领与派发照常：worker 被真实 spawn 过（零发射不阻循环）
    expect(spawned).toHaveLength(1)
  })
})
