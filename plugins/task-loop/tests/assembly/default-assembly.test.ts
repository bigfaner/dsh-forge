// 重启重建等待处理的登记（end-of-loop-instruction 1.8——装配 reconcile 重建步集成灰盒）：
// 真实域服务进程内组装（':memory:' db + 临时 tasksHome），dispatch.jsonl 直写 loop-state 行，
// 断言三条 AC——finish-all/timeout/halt 重建、suspend 按 S3 渲染 + scenario 沿用、
// 循环来源已挂起任务入循环级「遗留」投影；另锚 不重建 / 会话补记 / 时序排序三边界。
import { appendFileSync, mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { deriveDirName } from '@dsh-forge/lib-path'
import taskLoopPlugin from '../../host/index.js'
import {
  assembleTaskLoopServices,
  type TaskLoopAssembly,
} from '../../host/assembly/default-assembly.js'
import { forgeLogFileOf } from '../../host/events/log-listener.js'
import {
  FORGE_TASK_LOOP_SECTION_NAME,
  renderLoopGuidance,
} from '../../host/loop/injection.js'
import { FORGE_PROGRESS_SCENARIO } from '../../host/progress/index.js'
import {
  createLoopRegistry,
  type LoopAwaitingRegistry,
  type LoopRecord,
} from '../../host/loop/registry.js'
import { GUIDANCE_BLOCK_HEADER } from '../../host/notify/templates.js'
import type { Narrator } from '../../host/notify/narrator.js'
import {
  LOOP_STATIC_MD,
  LOOP_STATIC_SUBAGENT_MD,
} from '../../host/prompt/prompts.js'
import type {
  ForgeAssembleContext,
  ForgePromptSection,
} from '../../host/faces.js'
import type { TaskToolDefinitionFace } from '../../host/tools/faces.js'
import type { TaskSnapshot } from '../../host/domain/tasks/types.js'

/** createLoopDriver 生产 deps 捕获（装配注入断言面——漏接即 undefined；直通原实现） */
const driverDepsCapture = vi.hoisted(() => ({
  deps: undefined as
    | { settings?: { get(): Promise<unknown> }; narrator?: Narrator }
    | undefined,
}))
vi.mock('../../host/loop/driver.js', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../host/loop/driver.js')>()
  return {
    ...mod,
    createLoopDriver: (deps: Parameters<typeof mod.createLoopDriver>[0]) => {
      driverDepsCapture.deps = deps as never
      return mod.createLoopDriver(deps)
    },
  }
})

/** 域装配捕获（M2 任务 8——forgeTasks 具名服务 provide 退役后，测试侧组合根经
 *  assembleTaskLoopServices 包装捕获插件装配产物，替代原 reflect 键取面；直通原实现） */
const assemblyCapture = vi.hoisted(() => ({
  last: undefined as TaskLoopAssembly | undefined,
}))
vi.mock('../../host/assembly/default-assembly.js', async (importOriginal) => {
  const mod =
    await importOriginal<
      typeof import('../../host/assembly/default-assembly.js')
    >()
  return {
    ...mod,
    assembleTaskLoopServices: (
      ...args: Parameters<typeof mod.assembleTaskLoopServices>
    ) => {
      const services = mod.assembleTaskLoopServices(...args)
      if (services !== undefined) assemblyCapture.last = services
      return services
    },
  }
})

const WS = 'Z:\\project\\rebuild-demo'
const PROJECT_KEY = deriveDirName(WS)
const OWNER = 'sess-owner'
const TAKER = 'sess-taker'

function tempRoot(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

/** 事件日志文件落点（父目录先建后取——slug 子目录缺席 ENOENT） */
function mkdirAndLogFile(containerDir: string, slug: string): string {
  const file = forgeLogFileOf(containerDir, slug)
  mkdirSync(dirname(file), { recursive: true })
  return file
}

interface Harness {
  readonly services: TaskLoopAssembly
  readonly registry: LoopAwaitingRegistry
  readonly containerDir: string
  readonly tasks: TaskLoopAssembly['tasks']
}

/** 装配组合根（真实域服务 + 注入 registry 缝——测试侧组合根唯一替身装配点） */
function build(
  settings?: { flywheel?: { reviewWaveThreshold?: number } } | { fail: true },
): Harness {
  const tasksHome = tempRoot('task-loop-rebuild-')
  const registry = createLoopRegistry()
  const settingsGet =
    settings !== undefined && 'fail' in settings
      ? (): Promise<never> => Promise.reject(new Error('settings read boom'))
      : settings !== undefined
        ? (): Promise<{ flywheel?: { reviewWaveThreshold?: number } }> =>
            Promise.resolve(settings)
        : undefined
  const services = assembleTaskLoopServices({
    home: tempRoot('task-loop-rebuild-home-'),
    dbFile: ':memory:',
    tasksHome,
    registry,
    resolveWsPath: () => WS,
    ...(settingsGet !== undefined ? { settings: { get: settingsGet } } : {}),
  })
  if (services === undefined)
    throw new Error('expected task-loop services assembly')
  return {
    services,
    registry,
    containerDir: join(tasksHome, PROJECT_KEY),
    tasks: services.tasks,
  }
}

function writeLoopState(
  harness: Harness,
  slug: string,
  ts: number,
  payload: Record<string, unknown>,
): void {
  const event = {
    ts,
    sessionId:
      typeof payload.ownerSessionId === 'string'
        ? payload.ownerSessionId
        : OWNER,
    slug,
    type: 'loop-state',
    payload: { contextSlug: slug, ...payload },
  }
  appendFileSync(
    forgeLogFileOf(harness.containerDir, slug),
    `${JSON.stringify(event)}\n`,
    'utf8',
  )
}

/** 种容器：三任务——1.1 blocked（带 blocked 结算）、1.2 已完成、1.3 循环来源已挂起 */
async function seedContainer(harness: Harness, slug: string): Promise<void> {
  await harness.tasks.addTask({
    acceptanceCriteria: ['验收判据'],
    projectKey: PROJECT_KEY,
    slug,
    title: '阻塞任务',
    brief: 'b',
  })
  await harness.tasks.addTask({
    acceptanceCriteria: ['验收判据'],
    projectKey: PROJECT_KEY,
    slug,
    title: '完成任务',
  })
  const t3 = await harness.tasks.addTask({
    acceptanceCriteria: ['验收判据'],
    projectKey: PROJECT_KEY,
    slug,
    title: '遗留挂起',
  })
  await harness.tasks.claimTask({
    projectKey: PROJECT_KEY,
    sessionId: 'w-1',
    taskRef: { slug, localId: '1.1' },
    loopSourced: true,
  }) // 1.1
  await harness.tasks.submitTask({
    projectKey: PROJECT_KEY,
    taskRef: { slug, localId: '1.1' },
    result: 'blocked',
    reason: 'lint gate red',
    blockClassification: { kind: 'new-problem' },
    commitHash: 'abc1234',
  })
  await harness.tasks.claimTask({
    projectKey: PROJECT_KEY,
    sessionId: 'w-2',
    taskRef: { slug, localId: '1.2' },
    loopSourced: true,
  }) // 1.2
  await harness.tasks.submitTask({
    gate: { test: true },
    projectKey: PROJECT_KEY,
    taskRef: { slug, localId: '1.2' },
    result: 'success',
    summary: 'done',
  })
  await harness.tasks.claimTask({
    projectKey: PROJECT_KEY,
    sessionId: 'w-3',
    taskRef: { slug, localId: '1.3' },
    loopSourced: true,
  }) // 1.3 → suspended（最新 claim 仍 loop_sourced=1）
  await harness.tasks.transitionTask({
    projectKey: PROJECT_KEY,
    taskId: t3.taskId,
    toStatus: 'suspended',
    reason: '等待基线刷新',
    face: 'tool',
  })
}

describe('重启重建等待处理的登记（装配 reconcile 重建步）', () => {
  it('AC1 · finish-all 最后一条 → 重建为等待处理：发起/接管取自事件，计数与飞轮现算入登记', async () => {
    const harness = build()
    await seedContainer(harness, 'rebuild-finish')
    writeLoopState(harness, 'rebuild-finish', 1000, {
      verb: 'finish-all',
      scenario: 'loop/finish-all',
      status: 'completed',
      ownerSessionId: OWNER,
      takeoverSessions: [TAKER],
    })
    await harness.services.reconcile()
    const record = harness.registry.awaitingBySlug('rebuild-finish')
    if (record === undefined)
      throw new Error('expected awaiting record: rebuild-finish')
    expect(record.ownerSessionId).toBe(OWNER)
    expect([...record.takeoverSessions]).toEqual([TAKER])
    expect((record as unknown as { loopEnd: string }).loopEnd).toBe(
      'finished-all',
    )
    expect(record.progress).toEqual({ completed: 1, pending: 0, blocked: 1 })
    // 阻塞信息现算：reason 取最新 blocked 结算、续跑说明取任务目录派生路径
    expect(record.blockedInfo).toHaveLength(1)
    const blockedInfo = record.blockedInfo?.at(0)
    if (blockedInfo === undefined)
      throw new Error('expected exactly one blocked info entry')
    expect(blockedInfo).toMatchObject({
      taskKey: 'rebuild-finish/1.1',
      title: '阻塞任务',
      reason: 'lint gate red',
      commitHash: 'abc1234',
    })
    expect(blockedInfo.resumeDoc).toMatch(/resume\.md$/)
    // 飞轮指标现算写入（无 first-pass 帧 → waveCount 0，缺席默认阈值 6）
    expect(record.flywheel).toMatchObject({
      waveCount: 0,
      threshold: 6,
      overThreshold: false,
      usedRounds: 0,
    })
    // 等待处理登记不占活循环门控（两册分离）
    expect(harness.registry.bySlug('rebuild-finish')).toBeUndefined()
    harness.services.dispose()
  })

  it('AC2 · suspend 最后一条 → 重建为挂起投影按 S3 渲染，scenario 沿用原值', async () => {
    const harness = build()
    await seedContainer(harness, 'rebuild-suspend')
    writeLoopState(harness, 'rebuild-suspend', 2000, {
      verb: 'suspend',
      scenario: 'loop/blocked-pool',
      status: 'blocked',
      ownerSessionId: OWNER,
      takeoverSessions: [],
    })
    await harness.services.reconcile()
    const suspendRecord = harness.registry.awaitingBySlug('rebuild-suspend')
    if (suspendRecord === undefined)
      throw new Error('expected awaiting record: rebuild-suspend')
    // scenario 沿用原值（重建投影——渲染与消费面的场景词单源）
    expect(suspendRecord.rebuild?.lastLoopState).toEqual({
      verb: 'suspend',
      scenario: 'loop/blocked-pool',
      status: 'blocked',
    })
    // 挂起投影（deadlock 升级载荷——S3 渲染通道）
    expect(suspendRecord.suspended?.escalation.kind).toBe('deadlock')
    expect(suspendRecord.suspended?.escalation.source).toEqual({
      slug: 'rebuild-suspend',
    })
    // 注入断言走 2.1 共用渲染入口 renderLoopGuidance（登记与相位直传——重建 suspend 记录经
    // awaitHandling 入等待处理册后按 awaiting 相位渲染 S3 重建体，不经 renderInjection 段级径）
    harness.registry.awaitHandling(suspendRecord)
    const text = renderLoopGuidance(suspendRecord, 'awaiting')
    expect(text).toContain('【任务循环·挂起】rebuild-suspend')
    // 重建径（verb=suspend）状态行换写「进程重启后循环无法续跑」（prompt-consolidation——S3_REBUILT_SUSPEND_STATUS_LINE）
    expect(text).toContain('循环受阻——进程重启后循环无法续跑')
    expect(text).toContain('任务级：rebuild-suspend/1.1')
    harness.services.dispose()
  })

  it('AC3 · 循环来源的已挂起任务入「遗留」投影（不论 verb）；手工挂起不在列', async () => {
    const harness = build()
    await seedContainer(harness, 'rebuild-leftover')
    // 手工挂起（claim 径 loopSourced 缺省 false → 最新 claim 无循环来源）
    const manual = await harness.tasks.addTask({
      acceptanceCriteria: ['验收判据'],
      projectKey: PROJECT_KEY,
      slug: 'rebuild-leftover',
      title: '手工挂起',
    })
    await harness.tasks.claimTask({
      projectKey: PROJECT_KEY,
      sessionId: 'w-9',
      taskRef: { slug: 'rebuild-leftover', localId: '1.4' },
    })
    await harness.tasks.transitionTask({
      projectKey: PROJECT_KEY,
      taskId: manual.taskId,
      toStatus: 'suspended',
      reason: '人工暂停',
      face: 'tool',
    })
    writeLoopState(harness, 'rebuild-leftover', 3000, {
      verb: 'finish-all',
      scenario: 'loop/finish-all',
      status: 'completed',
      ownerSessionId: OWNER,
      takeoverSessions: [],
    })
    await harness.services.reconcile()
    const leftoverRecord = harness.registry.awaitingBySlug('rebuild-leftover')
    if (leftoverRecord === undefined)
      throw new Error('expected awaiting record: rebuild-leftover')
    expect(leftoverRecord.rebuild?.leftoverSuspended).toEqual([
      'rebuild-leftover/1.3',
    ])
    harness.services.dispose()
  })

  it('startup/stop 最后一条或无 loop-state → 不重建', async () => {
    const harness = build()
    await seedContainer(harness, 'rebuild-skip')
    writeLoopState(harness, 'rebuild-skip', 4000, {
      verb: 'startup',
      scenario: 'startup/from-scratch',
      status: 'running',
      ownerSessionId: OWNER,
      takeoverSessions: [],
    })
    writeLoopState(harness, 'rebuild-skip', 5000, {
      verb: 'stop',
      scenario: 'loop/stopped',
      status: 'completed',
      ownerSessionId: OWNER,
      takeoverSessions: [],
    })
    await harness.services.reconcile()
    expect(harness.registry.awaitingAll()).toEqual([])
    harness.services.dispose()
  })

  it('末条 startup/stop 遮蔽更早的可重建 verb → 不重建（取最后一条 loop-state，不回捞）', async () => {
    const harness = build()
    await seedContainer(harness, 'rebuild-shadowed')
    writeLoopState(harness, 'rebuild-shadowed', 9000, {
      verb: 'suspend',
      scenario: 'loop/blocked-pool',
      status: 'blocked',
      ownerSessionId: OWNER,
      takeoverSessions: [],
    })
    writeLoopState(harness, 'rebuild-shadowed', 9100, {
      verb: 'startup',
      scenario: 'startup/from-scratch',
      status: 'running',
      ownerSessionId: OWNER,
      takeoverSessions: [],
    })
    writeLoopState(harness, 'rebuild-shadowed', 9200, {
      verb: 'stop',
      scenario: 'loop/stopped',
      status: 'completed',
      ownerSessionId: OWNER,
      takeoverSessions: [],
    })
    await harness.services.reconcile()
    // 最后一条 loop-state 为 stop → 不重建（不跳过它去捞更早的 suspend）
    expect(harness.registry.awaitingAll()).toEqual([])
    harness.services.dispose()
  })

  it('重建时为发起与接管会话补记容器目录（sink.remember）', async () => {
    const harness = build()
    await seedContainer(harness, 'rebuild-remember')
    writeLoopState(harness, 'rebuild-remember', 6000, {
      verb: 'timeout',
      scenario: 'loop/timeout',
      status: 'blocked',
      ownerSessionId: OWNER,
      takeoverSessions: [TAKER],
    })
    await harness.services.reconcile()
    expect(harness.services.forgeEvents?.dirOf(OWNER)).toBe(
      harness.containerDir,
    )
    expect(harness.services.forgeEvents?.dirOf(TAKER)).toBe(
      harness.containerDir,
    )
    harness.services.dispose()
  })

  it('重建径飞轮阈值读 settings flywheel.reviewWaveThreshold 当前值（2 个等待处置挂起事件即越阈——新口径 waveCount = dispatch.jsonl suspend 计数）', async () => {
    const harness = build({ flywheel: { reviewWaveThreshold: 2 } })
    const slug = 'rebuild-threshold'
    await seedContainer(harness, slug)
    const cp = {
      projectKey: PROJECT_KEY,
      containerSlug: slug,
      baseCommitHash: 'base-c1',
      snapshots: {
        tasksTotal: 3,
        commitsTotal: 5,
        fixesTotal: 1,
        evidenceDebtsTotal: 0,
      },
    }
    await harness.services.checkpoints.appendCheckpoint({
      ...cp,
      mark: 'review-wave-N',
    } as never)
    await harness.services.checkpoints.appendCheckpoint({
      ...cp,
      mark: 'review-wave-N',
    } as never)
    // 等待处置挂起事件两道（非用户主动暂停场景——修正波次新口径取数源）
    for (const ts of [10100, 10200]) {
      writeLoopState(harness, slug, ts, {
        verb: 'suspend',
        scenario: FORGE_PROGRESS_SCENARIO.suspendRecurrenceEscalation,
        status: 'blocked',
        ownerSessionId: OWNER,
        takeoverSessions: [],
      })
    }
    writeLoopState(harness, slug, 11000, {
      verb: 'finish-all',
      scenario: 'loop/finish-all',
      status: 'completed',
      ownerSessionId: OWNER,
      takeoverSessions: [],
    })
    await harness.services.reconcile()
    // 越阈判定与 threshold 落值读 settings 当前值（2）——非默认 6
    const thresholdRecord = harness.registry.awaitingBySlug(slug)
    if (thresholdRecord === undefined)
      throw new Error(`expected awaiting record: ${slug}`)
    expect(thresholdRecord.flywheel).toMatchObject({
      waveCount: 2,
      threshold: 2,
      overThreshold: true,
    })
    harness.services.dispose()
  })

  it('settings 读面缺席/读故障 → 阈值回落默认 6', async () => {
    for (const settings of [undefined, { fail: true } as const]) {
      const harness = build(settings)
      const slug =
        settings === undefined ? 'rebuild-default' : 'rebuild-fallback'
      await seedContainer(harness, slug)
      writeLoopState(harness, slug, 12000, {
        verb: 'finish-all',
        scenario: 'loop/finish-all',
        status: 'completed',
        ownerSessionId: OWNER,
        takeoverSessions: [],
      })
      await harness.services.reconcile()
      const fallbackRecord = harness.registry.awaitingBySlug(slug)
      if (fallbackRecord === undefined)
        throw new Error(`expected awaiting record: ${slug}`)
      expect(fallbackRecord.flywheel).toMatchObject({
        waveCount: 0,
        threshold: 6,
        overThreshold: false,
      })
      harness.services.dispose()
    }
  })

  it('多条登记按事件时间先后排序入册', async () => {
    const harness = build()
    const slugLate = 'rebuild-order'
    const slugEarly = 'rebuild-order-early'
    await seedContainer(harness, slugLate)
    await seedContainer(harness, slugEarly)
    writeLoopState(harness, slugLate, 8000, {
      verb: 'halt',
      scenario: 'loop/halt',
      status: 'blocked',
      ownerSessionId: OWNER,
      takeoverSessions: [],
    })
    writeLoopState(harness, slugEarly, 7000, {
      verb: 'timeout',
      scenario: 'loop/timeout',
      status: 'blocked',
      ownerSessionId: OWNER,
      takeoverSessions: [],
    })
    await harness.services.reconcile()
    expect(harness.registry.awaitingAll().map((r) => r.source.slug)).toEqual([
      slugEarly,
      slugLate,
    ])
    const early = harness.registry.awaitingBySlug(slugEarly)
    const late = harness.registry.awaitingBySlug(slugLate)
    if (early === undefined || late === undefined)
      throw new Error('expected both awaiting records registered')
    expect((early as unknown as { loopEnd: string }).loopEnd).toBe('timeout')
    expect((late as unknown as { loopEnd: string }).loopEnd).toBe('halted')
    harness.services.dispose()
  })
})

describe('生产装配 settings 读缝接线（重建径飞轮阈值随 forgeSettings 当前值变化）', () => {
  const SLUG = 'rebuild-live-settings'
  const PROJECT_KEY = 'p-settings'
  const DB_FILE = 'tl.db'

  /** 最小结构化 ctx（reflect.provide/get 同 Map——forgeSettings 服务替身挂 services 袋） */
  function stubCtx(services: Record<string, unknown>): unknown {
    return {
      reflect: {
        provide(name: string, value?: unknown) {
          services[name] = value
        },
        get(name: string) {
          return services[name]
        },
        get props() {
          return services
        },
      },
      plugin(_options: { name: string }) {},
      // 必要依赖硬声明替身缝（依赖声明清账——bare 回落径已退役，夹具须以替身装配）
      systemPrompt: { section: () => [] },
      sessionProjections: { register: () => undefined },
      tools: { register: () => () => {} },
      inject(
        deps: readonly string[],
        cb: (scope: Record<string, unknown>) => void,
      ) {
        const key = deps[0] as string
        if (services[key] !== undefined) cb({ [key]: services[key] })
      },
    }
  }

  /** 种容器：文件 db（跨「重启」持久）+ 两道 review-wave 检查点 + 两道等待处置挂起事件 + finish-all 末条 loop-state */
  async function seed(home: string, tasksHome: string): Promise<void> {
    const seedServices = assembleTaskLoopServices({
      home,
      dbFile: join(home, DB_FILE),
      tasksHome,
      resolveWsPath: () => WS,
    })
    if (seedServices === undefined)
      throw new Error('expected task-loop services assembly')
    const services = seedServices
    try {
      await services.tasks.addTask({
        acceptanceCriteria: ['验收判据'],
        projectKey: PROJECT_KEY,
        slug: SLUG,
        title: 'T',
      })
      const cp = {
        projectKey: PROJECT_KEY,
        containerSlug: SLUG,
        baseCommitHash: 'base-c1',
        snapshots: {
          tasksTotal: 1,
          commitsTotal: 1,
          fixesTotal: 0,
          evidenceDebtsTotal: 0,
        },
      }
      await services.checkpoints.appendCheckpoint({
        ...cp,
        mark: 'review-wave-N',
      } as never)
      await services.checkpoints.appendCheckpoint({
        ...cp,
        mark: 'review-wave-N',
      } as never)
    } finally {
      services.dispose()
    }
    const logFile = mkdirAndLogFile(join(tasksHome, PROJECT_KEY), SLUG)
    // 等待处置挂起事件两道（修正波次新口径取数源——waveCount 2 供越阈判定断言）
    const suspendLines = [800, 900]
      .map((ts) =>
        JSON.stringify({
          ts,
          sessionId: OWNER,
          slug: SLUG,
          type: 'loop-state',
          payload: {
            contextSlug: SLUG,
            verb: 'suspend',
            scenario: FORGE_PROGRESS_SCENARIO.suspendRecurrenceEscalation,
            status: 'blocked',
            ownerSessionId: OWNER,
            takeoverSessions: [],
          },
        }),
      )
      .join('\n')
    appendFileSync(logFile, `${suspendLines}\n`)
    appendFileSync(
      logFile,
      `${JSON.stringify({
        ts: 1000,
        sessionId: OWNER,
        slug: SLUG,
        type: 'loop-state',
        payload: {
          contextSlug: SLUG,
          verb: 'finish-all',
          scenario: 'loop/finish-all',
          status: 'completed',
          ownerSessionId: OWNER,
          takeoverSessions: [],
        },
      })}\n`,
      'utf8',
    )
  }

  /** 经 taskLoopPlugin 正式入口装配（生产 wiring 唯一被测物——settingsReadFaceOf 注入行） */
  function apply(
    ctxServices: Record<string, unknown>,
    home: string,
    tasksHome: string,
  ): { dispose: () => void; registry: LoopAwaitingRegistry } {
    const registry = createLoopRegistry()
    const dispose = taskLoopPlugin(stubCtx(ctxServices), {
      home,
      dbFile: join(home, DB_FILE),
      tasksHome,
      registry,
      diag: () => {},
    })
    return { dispose, registry }
  }

  it('AC · 装配后改设置：重启重建读到的阈值 = flywheel.reviewWaveThreshold 当前值（非默认 6）', async () => {
    const home = tempRoot('task-loop-live-home-')
    const tasksHome = tempRoot('task-loop-live-')
    await seed(home, tasksHome)
    const ctxServices: Record<string, unknown> = {}
    let threshold = 2
    ctxServices['forgeSettings'] = {
      get: async () => ({ flywheel: { reviewWaveThreshold: threshold } }),
    }
    // 第一次装配：重建阈值取设置当前值（2 波即越阈——非默认 6）
    const first = apply(ctxServices, home, tasksHome)
    await vi.waitFor(() =>
      expect(first.registry.awaitingBySlug(SLUG)).toBeDefined(),
    )
    const firstRecord = first.registry.awaitingBySlug(SLUG)
    if (firstRecord === undefined)
      throw new Error('expected awaiting record after first apply')
    expect(firstRecord.flywheel).toMatchObject({
      waveCount: 2,
      threshold: 2,
      overThreshold: true,
    })
    first.dispose()
    // 改设置（core 单门改完即生效语义——重建读面每消费点现查不缓存）后重启重建 → 阈值随之变化
    threshold = 5
    const second = apply(ctxServices, home, tasksHome)
    await vi.waitFor(() =>
      expect(second.registry.awaitingBySlug(SLUG)).toBeDefined(),
    )
    const secondRecord = second.registry.awaitingBySlug(SLUG)
    if (secondRecord === undefined)
      throw new Error('expected awaiting record after second apply')
    expect(secondRecord.flywheel).toMatchObject({
      waveCount: 2,
      threshold: 5,
      overThreshold: false,
    })
    second.dispose()
  })

  it('forgeSettings 服务缺席 → 读缝 fail-soft，阈值回落默认 6（降级不阻载）', async () => {
    const home = tempRoot('task-loop-live-home-')
    const tasksHome = tempRoot('task-loop-live-')
    await seed(home, tasksHome)
    const only = apply({}, home, tasksHome)
    await vi.waitFor(() =>
      expect(only.registry.awaitingBySlug(SLUG)).toBeDefined(),
    )
    const onlyRecord = only.registry.awaitingBySlug(SLUG)
    if (onlyRecord === undefined)
      throw new Error('expected awaiting record with settings absent')
    expect(onlyRecord.flywheel).toMatchObject({
      threshold: 6,
      overThreshold: false,
    })
    only.dispose()
  })

  it('种子任务经生产入口可达（域装配捕获面——forgeTasks 具名服务 provide 已退役，测试侧组合根捕获插件装配产物）', async () => {
    const home = tempRoot('task-loop-live-home-')
    const tasksHome = tempRoot('task-loop-live-')
    await seed(home, tasksHome)
    const ctxServices: Record<string, unknown> = {}
    const { dispose } = apply(ctxServices, home, tasksHome)
    const captured = assemblyCapture.last
    if (captured === undefined)
      throw new Error('expected captured assembly services')
    const tasks = captured.tasks as {
      taskStats(q: {
        projectKey: string
        slug: string
      }): Promise<{ byStatus: Record<string, number> }>
    }
    const stats = await tasks.taskStats({ projectKey: PROJECT_KEY, slug: SLUG })
    expect(stats.byStatus.pending).toBe(1)
    dispose()
  })

  describe('驱动器径 settings 读缝生产接线（N1″——飞轮阈值两径同口径）', () => {
    it('生产装配入口：createLoopDriver 注入的读面读 forgeSettings 当前值——改设置后驱动器写回阈值随之变化', async () => {
      const home = tempRoot('task-loop-driver-home-')
      const tasksHome = tempRoot('task-loop-driver-')
      const ctxServices: Record<string, unknown> = {}
      let threshold = 2
      ctxServices['forgeSettings'] = {
        get: async () => ({ flywheel: { reviewWaveThreshold: threshold } }),
      }
      const { dispose } = apply(ctxServices, home, tasksHome)
      try {
        // 装配锚：注入行被删 → deps.settings 缺席 → 本断言红
        const driverDeps = driverDepsCapture.deps
        if (driverDeps?.settings === undefined)
          throw new Error('expected driver deps.settings injected')
        // 读面现查语义：每调现读（AGENTS 1.6）——驱动器收口写回时阈值 = 设置当前值
        expect(await driverDeps.settings.get()).toMatchObject({
          flywheel: { reviewWaveThreshold: 2 },
        })
        threshold = 5
        expect(await driverDeps.settings.get()).toMatchObject({
          flywheel: { reviewWaveThreshold: 5 },
        })
      } finally {
        dispose()
      }
    })

    it('forgeSettings 缺席 → 驱动器读面 get() = undefined（消费侧回落默认 6 语义）', async () => {
      const home = tempRoot('task-loop-driver-home-')
      const tasksHome = tempRoot('task-loop-driver-')
      const { dispose } = apply({}, home, tasksHome)
      try {
        const absentDeps = driverDepsCapture.deps
        if (absentDeps?.settings === undefined)
          throw new Error('expected driver deps.settings injected')
        expect(await absentDeps.settings.get()).toBeUndefined()
      } finally {
        dispose()
      }
    })
  })
})

// ─────────────────────────── 正式装配 · 指引随消息送达 / 循环清单 / 段常量（2.10） ───────────────────────────
// 集成灰盒——经 taskLoopPlugin 正式装配入口（进程内组装真实模块）：narrator 经装配注入
// guidanceOf 读缝（tool-family 装配点绑 renderLoopGuidance）、task_stats 经装配注入循环清单
// 读缝（registry 双册单例）、forge:task-loop 段回调静态化。替身只在接口级：叙述通道
// （agents 注册表桩捕获 send 消息）与会话对象；域服务（tasks/checkpoints/registry）零替换。
// 挂起升级与等待处理结束按驱动器相位切换的两条叙述径驱动（driver blocked/settle 同形）——
// 全 spawn 径需真实 worker 子会话，超出接口级替身边界（假设声明见 summary）。

describe('正式装配 · 相位切换消息含指引块、task_stats 循环清单非空、段常量二选一（2.10）', () => {
  const SLUG = 'guidance-loop'

  /** 挂起态活循环登记（blocked-ask-user S2——record.suspended 在场，registry.register 写点） */
  function suspendedRecordOf(slug: string): LoopRecord {
    return {
      id: `loop-${slug}`,
      source: { slug },
      ownerSessionId: OWNER,
      projectId: PROJECT_KEY,
      takeoverSessions: new Set<string>(),
      progress: { completed: 1, pending: 0, blocked: 1 },
      blockedInfo: [
        {
          taskKey: `${slug}/1.1`,
          title: '阻塞任务',
          reason: 'lint gate red',
          resumeDoc: 'r',
          incidentDir: 'i',
        },
      ],
      suspended: {
        escalation: {
          kind: 'blocked-ask-user',
          ownerSessionId: OWNER,
          source: { slug },
          task: {
            slug,
            localId: '1.1',
            title: '阻塞任务',
            taskStatus: 'blocked',
          } as TaskSnapshot,
          reason: 'lint gate red',
          history: [],
        },
        since: 1000,
      },
    } as unknown as LoopRecord
  }

  /** 等待处理登记（S4 全部完成——register + awaitHandling 双册写点同形） */
  function awaitingRecordOf(slug: string): LoopRecord {
    return {
      id: `loop-${slug}`,
      source: { slug },
      ownerSessionId: OWNER,
      projectId: PROJECT_KEY,
      takeoverSessions: new Set<string>(),
      progress: { completed: 3, pending: 0, blocked: 0 },
      loopEnd: 'finished-all',
    } as unknown as LoopRecord
  }

  interface LiveHarness {
    readonly dispose: () => void
    readonly registry: LoopAwaitingRegistry
    /** 叙述通道桩捕获的消息全文（agents 注册表桩——send 的 content[0].text） */
    readonly sent: readonly string[]
    /** systemPrompt.section 注册捕获（forge:task-loop 段按名选取） */
    readonly sections: readonly ForgePromptSection[]
    /** ctx.tools.register 捕获（含宿主包装链——按名取 task_stats 执行） */
    readonly tools: readonly TaskToolDefinitionFace[]
    /** 正式装配产物 narrator（tool-family 装配单例——guidanceOf 已绑共用渲染入口） */
    readonly narrator: Narrator
  }

  /** 经 taskLoopPlugin 正式入口装配（生产 wiring 唯一被测物；叙述通道与会话为接口级替身） */
  function applyLive(): LiveHarness {
    const registry = createLoopRegistry()
    const sent: string[] = []
    const sections: ForgePromptSection[] = []
    const tools: TaskToolDefinitionFace[] = []
    const agents = {
      get(_id: string): unknown {
        return {
          send(message: { content: { text: string }[] }): void {
            const text = message.content[0]?.text
            if (typeof text === 'string') sent.push(text)
          },
        }
      },
    }
    const ctx = {
      reflect: {
        provide() {},
        get(name: string) {
          return name === 'agents' ? agents : undefined
        },
        get props() {
          return { agents }
        },
      },
      plugin() {},
      emit() {},
      inject() {},
      systemPrompt: {
        section: (s: ForgePromptSection) => {
          sections.push(s)
          return () => {}
        },
      },
      tools: {
        register: (definition: TaskToolDefinitionFace) => {
          tools.push(definition)
          return () => {}
        },
      },
    }
    const dispose = taskLoopPlugin(ctx, {
      home: tempRoot('tl-guidance-home-'),
      dbFile: ':memory:',
      tasksHome: tempRoot('tl-guidance-'),
      registry,
      diag: () => {},
    })
    const narrator = driverDepsCapture.deps?.narrator
    if (narrator === undefined)
      throw new Error('expected driver deps.narrator injected')
    return { dispose, registry, sent, sections, tools, narrator }
  }

  /** 指引块通用断言（与 driver.test 同径）：位于时间行之后、块体 = 共用入口渲染逐字产物 */
  function expectGuidanceBlock(
    text: string,
    record: LoopRecord,
    phase: 'suspended' | 'awaiting',
  ): void {
    const lines = text.split('\n')
    const timeIdx = lines.findIndex((l) =>
      /^时间: \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(l),
    )
    const headerIdx = lines.indexOf(GUIDANCE_BLOCK_HEADER)
    expect(timeIdx).toBeGreaterThan(-1)
    expect(headerIdx).toBe(timeIdx + 2) // 时间行 → 空行 → 标题行
    expect(lines.slice(0, timeIdx).join('\n')).not.toContain(
      GUIDANCE_BLOCK_HEADER,
    )
    expect(
      lines
        .slice(headerIdx + 1)
        .join('\n')
        .replace(/^\n/, ''),
    ).toBe(renderLoopGuidance(record, phase))
  }

  it('挂起升级径：经正式装配叙述通道发出的消息含指引块且位于时间行之后', async () => {
    const h = applyLive()
    try {
      const record = suspendedRecordOf(SLUG)
      h.registry.register(record)
      // 驱动器 blocked-ask-user 升级径同形（driver.ts :2580——登记与相位直传）
      await h.narrator.blocked(
        OWNER,
        'blocked-ask-user',
        { sourceSlug: SLUG, taskLabel: '阻塞任务' },
        { taskKey: `${SLUG}/1.1`, reason: 'lint gate red' },
        { record, phase: 'suspended' },
      )
      expect(h.sent).toHaveLength(1)
      const sentText = h.sent.at(0)
      if (sentText === undefined)
        throw new Error('expected exactly one sent message')
      expectGuidanceBlock(sentText, record, 'suspended')
      expect(sentText).toContain(`【任务循环·挂起】${SLUG}`)
    } finally {
      h.dispose()
    }
  })

  it('等待处理结束径：结算消息含指引块且位于时间行之后', async () => {
    const h = applyLive()
    try {
      const record = awaitingRecordOf(SLUG)
      h.registry.register(record)
      h.registry.awaitHandling(record)
      // 驱动器 settle 结算径同形（driver.ts :2981——loopEnd 已写登记才发结算唤醒）
      await h.narrator.settle(
        OWNER,
        '[forge·循环结束] guidance-loop — 全部完成',
        { record, phase: 'awaiting' },
      )
      expect(h.sent).toHaveLength(1)
      const settleText = h.sent.at(0)
      if (settleText === undefined)
        throw new Error('expected exactly one settle message')
      expectGuidanceBlock(settleText, record, 'awaiting')
      expect(settleText).toContain(`【任务循环·全部完成】${SLUG}`)
    } finally {
      h.dispose()
    }
  })

  it('task_stats 循环清单读缝非空：挂起与等待处理各列一行，指引全文与共用入口同文', async () => {
    const h = applyLive()
    try {
      const suspended = suspendedRecordOf('stats-susp')
      const awaiting = awaitingRecordOf('stats-await')
      h.registry.register(suspended)
      h.registry.awaitHandling(awaiting)
      const tool = h.tools.find((d) => d.name === 'task_stats')
      if (tool === undefined)
        throw new Error('expected task_stats tool registered')
      const exec = {
        agent: { session: { id: 'sess-exec', header: { cwd: WS } } },
      }
      const value = (await tool.execute({}, exec)) as {
        loops: { slug: string; phase: string; guidance: string }[]
      }
      expect(value.loops.map((l) => [l.slug, l.phase])).toEqual([
        ['stats-susp', 'suspended'],
        ['stats-await', 'awaiting'],
      ])
      const suspLoop = value.loops.at(0)
      const awaitLoop = value.loops.at(1)
      if (suspLoop === undefined || awaitLoop === undefined)
        throw new Error('expected two loop rows in task_stats output')
      expect(suspLoop.guidance).toBe(renderLoopGuidance(suspended, 'suspended'))
      expect(suspLoop.guidance).toContain(`【任务循环·挂起】stats-susp`)
      expect(awaitLoop.guidance).toBe(renderLoopGuidance(awaiting, 'awaiting'))
    } finally {
      h.dispose()
    }
  })

  it('段文本：触达过循环的主会话与 header.origin=subagent 会话各取对应常量', () => {
    const h = applyLive()
    try {
      h.registry.engage('sess-main')
      const section = h.sections.find(
        (s) => s.name === FORGE_TASK_LOOP_SECTION_NAME,
      ) as
        | (ForgePromptSection & {
            text: (context: ForgeAssembleContext) => string
          })
        | undefined
      if (section === undefined)
        throw new Error('expected forge:task-loop section registered')
      const main: ForgeAssembleContext = {
        agent: { id: 'sess-main', session: { header: { origin: 'main' } } },
      }
      const sub: ForgeAssembleContext = {
        agent: { id: 'sess-sub', session: { header: { origin: 'subagent' } } },
      }
      expect(section.text(main)).toBe(LOOP_STATIC_MD)
      expect(section.text(sub)).toBe(LOOP_STATIC_SUBAGENT_MD)
    } finally {
      h.dispose()
    }
  })
})
