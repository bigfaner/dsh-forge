// 3.3 单测 —— AC2/AC3/AC5 日志监听器（logs/{slug}.jsonl 唯一写者）：
// 事件标准化（键序恒定）→ 归属三分支落盘（四例：任务容器/contextSlug/_pool/兜底）→
// 落盘往返 + 串联读法（taskKey 过滤 → claim/spawn/progress*/submit/worker-done 会话链重组；
// slug 过滤 = 容器全程——async-dispatch SC-E：task-progress 全词表按序落档同一 jsonl）。
// Hard Rules 结构断言：行面只承载 digest（dispatchDigest），
// 无凭据字段、无 dispatchPrompt 全文；fail-soft（解析器/IO 异常不拖垮发射闭包）。
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type {
  ForgePluginEvent,
  TaskProgressPhase,
  TriageDecidedPayload,
  TriageOutcomePayload,
} from '@dsh-forge/lib-api/dto/forge'
import { createForgeEventBus } from '../../host/events/bus.js'
import {
  attachForgeLogListener,
  createForgeLogListener,
  forgeLogFileOf,
  FORGE_LOG_POOL_SLUG,
  readForgeEventLog,
  resolveLogSlug,
} from '../../host/events/log-listener.js'

/** taskKey 载荷事件构造（task-claimed 基线——四任务事件共用容器前缀口径） */
function claimed(
  taskKey: string,
  sessionId = 'dispatcher-1',
  slug = '_pool',
): ForgePluginEvent {
  return {
    ts: 1_760_000_000_000,
    sessionId,
    slug,
    type: 'task-claimed',
    payload: {
      taskKey,
      taskType: 'coding-feature',
      mode: 'expedition',
      dispatchDigest: 'abc123def456',
    },
  }
}

describe('resolveLogSlug（归属三分支判定——图 5 节点 E）', () => {
  it('分支①：事件带任务 → 任务容器 slug（taskKey 前缀；信封 slug 语境不越位）', () => {
    expect(resolveLogSlug(claimed('m3-bootstrap/2.4'))).toBe('m3-bootstrap')
    expect(
      resolveLogSlug(claimed('m3-bootstrap/2.4', 'dispatcher-1', 'other-ctx')),
    ).toBe('m3-bootstrap')
  })

  it('分支②：无任务 → contextSlug（no-ready-task 载荷语境优先于信封 slug 回声）', () => {
    const event: ForgePluginEvent = {
      ts: 1,
      sessionId: 's',
      slug: 'envelope-echo',
      type: 'no-ready-task',
      payload: { contextSlug: 'payload-context' },
    }
    expect(resolveLogSlug(event)).toBe('payload-context')
    const noPayloadCtx: ForgePluginEvent = {
      ts: 1,
      sessionId: 's',
      slug: 'envelope-echo',
      type: 'no-ready-task',
      payload: {},
    }
    expect(resolveLogSlug(noPayloadCtx)).toBe('envelope-echo')
  })

  it('分支③：皆无（无任务、无 contextSlug、信封 slug 空）→ _pool 兜底', () => {
    const event: ForgePluginEvent = {
      ts: 1,
      sessionId: 's',
      slug: '',
      type: 'no-ready-task',
      payload: {},
    }
    expect(resolveLogSlug(event)).toBe(FORGE_LOG_POOL_SLUG)
  })

  it('兜底防御：taskKey 畸形（无容器分隔符）不误归属 → 落 _pool', () => {
    expect(resolveLogSlug(claimed('malformed-no-separator'))).toBe(
      FORGE_LOG_POOL_SLUG,
    )
  })
})

describe('createForgeLogListener / attachForgeLogListener（唯一写者 + 挂接缝）', () => {
  let home: string
  let container: string

  beforeAll(() => {
    home = mkdtempSync(join(tmpdir(), 'forge-log-listener-'))
    container = join(home, 'Z-ws-demo@a1b2c3d4')
  })

  afterAll(() => {
    rmSync(home, { recursive: true, force: true })
  })

  /** 挂好的总线 + 监听器（容器目录恒注入 container） */
  function rig(): {
    bus: ReturnType<typeof createForgeEventBus>
    detach: () => void
  } {
    const bus = createForgeEventBus()
    const detach = attachForgeLogListener(bus, {
      resolveContainerDir: () => container,
    })
    return { bus, detach }
  }

  it('归属三分支四例落盘（AC3）：任务容器 / contextSlug / 皆无 _pool / 畸形兜底——各归各文件', () => {
    const { bus } = rig()
    bus.emit(claimed('feat-x/1.1'))
    bus.emit({
      ts: 2,
      sessionId: 's',
      slug: 'some-proposal',
      type: 'no-ready-task',
      payload: { contextSlug: 'some-proposal' },
    })
    bus.emit({
      ts: 3,
      sessionId: 's',
      slug: FORGE_LOG_POOL_SLUG,
      type: 'no-ready-task',
      payload: {},
    })
    bus.emit(claimed('malformed-no-separator'))
    expect(existsSync(forgeLogFileOf(container, 'feat-x'))).toBe(true)
    expect(existsSync(forgeLogFileOf(container, 'some-proposal'))).toBe(true)
    expect(existsSync(forgeLogFileOf(container, FORGE_LOG_POOL_SLUG))).toBe(
      true,
    )
    // _pool 收两行：分支③（皆无）+ 畸形 taskKey 兜底（防御面同归兜底文件）
    expect(
      readForgeEventLog(forgeLogFileOf(container, FORGE_LOG_POOL_SLUG)),
    ).toHaveLength(2)
  })

  it('标准行形状（AC2）：键序恒 ts/sessionId/slug/type/payload、单行 JSON、\\n 终结、追加不覆写', () => {
    const file = forgeLogFileOf(container, 'std-shape')
    const listener = createForgeLogListener({
      resolveContainerDir: () => container,
    })
    listener.handle(claimed('std-shape/2.1', 'dispatcher-9'))
    listener.handle({
      ts: 5,
      sessionId: 'dispatcher-9',
      slug: 'std-shape',
      type: 'task-spawned',
      payload: {
        taskKey: 'std-shape/2.1',
        workerSessionId: 'worker-1',
        toolFilter: ['submitTask'],
        model: 'test-model',
      },
    })
    const text = readFileSync(file, 'utf8')
    expect(text.endsWith('\n')).toBe(true)
    const lines = text.split('\n').filter((l) => l !== '')
    expect(lines).toHaveLength(2)
    const first = JSON.parse(lines[0] ?? '') as Record<string, unknown>
    expect(Object.keys(first)).toEqual([
      'ts',
      'sessionId',
      'slug',
      'type',
      'payload',
    ])
    expect(first.slug).toBe('std-shape') // 标准行 slug = 归属判定产物（串联读法单源）
  })

  it('Hard Rules 结构断言：task-claimed 行只承载 dispatchDigest，无 dispatchPrompt 全文/凭据字段', () => {
    const file = forgeLogFileOf(container, 'sensitivity')
    createForgeLogListener({ resolveContainerDir: () => container }).handle(
      claimed('sensitivity/1.1'),
    )
    const line = readFileSync(file, 'utf8')
    expect(line).toContain('"dispatchDigest":"abc123def456"')
    expect(line).not.toContain('dispatchPrompt')
    expect(line).not.toContain('apiKey')
    expect(line).not.toContain('token')
  })

  it('容器维度同文件（AC2 + async-dispatch SC-E）：同容器 claim/spawn/progress*/submit/worker-done 全程追加同一 logs/{slug}.jsonl——task-progress 全词表按序落档', () => {
    const { bus } = rig()
    const taskKey = 'feat-same/3.3'
    const progress = (
      ts: number,
      phase: TaskProgressPhase,
    ): ForgePluginEvent => ({
      ts,
      sessionId: 'dispatcher-1',
      slug: 'feat-same',
      type: 'task-progress',
      payload: { taskKey, phase, ts },
    })
    bus.emit(claimed(taskKey, 'dispatcher-1'))
    bus.emit({
      ts: 11,
      sessionId: 'dispatcher-1',
      slug: 'feat-same',
      type: 'task-spawned',
      payload: {
        taskKey,
        workerSessionId: 'worker-7',
        toolFilter: [],
        model: 'm',
      },
    })
    // 后台径双写留档通道（async-dispatch §4.3）：job 启动期三里程碑
    bus.emit(progress(12, 'claimed'))
    bus.emit(progress(13, 'spawned'))
    bus.emit(progress(14, 'running'))
    bus.emit({
      ts: 15,
      sessionId: 'worker-7',
      slug: 'feat-same',
      type: 'task-submitted',
      payload: { taskKey, outcome: 'success' },
    })
    // 结算期两里程碑（settled:reading 由结算读前投影、done:* 由 JobOutcome 定型时投影）
    bus.emit(progress(16, 'settled:reading'))
    bus.emit(progress(17, 'done:success'))
    bus.emit({
      ts: 18,
      sessionId: 'dispatcher-1',
      slug: 'feat-same',
      type: 'task-worker-done',
      payload: {
        taskKey,
        workerSessionId: 'worker-7',
        outcome: 'success',
        durationMs: 42_000,
      },
    })
    const events = readForgeEventLog(forgeLogFileOf(container, 'feat-same'))
    expect(events.map((e) => e.type)).toEqual([
      'task-claimed',
      'task-spawned',
      'task-progress',
      'task-progress',
      'task-progress',
      'task-submitted',
      'task-progress',
      'task-progress',
      'task-worker-done',
    ])
    // SC-E 进度词表全程落档：phase 序 = claimed → spawned → running → settled:reading → done:success
    expect(
      events
        .filter((e) => e.type === 'task-progress')
        .map((e) => (e.payload as { phase: string }).phase),
    ).toEqual([
      'claimed',
      'spawned',
      'running',
      'settled:reading',
      'done:success',
    ])
  })

  it('落盘往返 + 串联读法（AC5）：taskKey 过滤 → 会话链重组（含 task-progress）；slug 过滤 = 容器全程（含 no-ready-task）', () => {
    const { bus } = rig()
    const taskKey = 'feat-chain/4.2'
    bus.emit(claimed(taskKey, 'dispatcher-1'))
    bus.emit({
      ts: 21,
      sessionId: 'dispatcher-1',
      slug: 'feat-chain',
      type: 'task-spawned',
      payload: {
        taskKey,
        workerSessionId: 'worker-9',
        toolFilter: [],
        model: 'm',
      },
    })
    bus.emit({
      ts: 22,
      sessionId: 'worker-9',
      slug: 'feat-chain',
      type: 'task-submitted',
      payload: { taskKey, outcome: 'success', commitHash: 'abcd1234' },
    })
    // 结算期进度留档（后台径双写——task-progress 进链但不打断会话链重组）
    bus.emit({
      ts: 23,
      sessionId: 'dispatcher-1',
      slug: 'feat-chain',
      type: 'task-progress',
      payload: { taskKey, phase: 'settled:reading', ts: 23 },
    })
    bus.emit({
      ts: 24,
      sessionId: 'dispatcher-1',
      slug: 'feat-chain',
      type: 'task-progress',
      payload: { taskKey, phase: 'done:success', ts: 24 },
    })
    bus.emit({
      ts: 25,
      sessionId: 'dispatcher-1',
      slug: 'feat-chain',
      type: 'task-worker-done',
      payload: {
        taskKey,
        workerSessionId: 'worker-9',
        outcome: 'success',
        durationMs: 3_600_000,
      },
    })
    bus.emit({
      ts: 26,
      sessionId: 'dispatcher-1',
      slug: 'feat-chain',
      type: 'no-ready-task',
      payload: { contextSlug: 'feat-chain' },
    })
    // 落盘往返：读回 = 标准化事件（含归属判定产物 slug）
    const events = readForgeEventLog(forgeLogFileOf(container, 'feat-chain'))
    expect(events).toHaveLength(7)
    // 串联读法①：taskKey 过滤 → 六行任务链（claim/spawn/progress = dispatcher；submit = worker；
    // settled:reading/done:* progress = dispatcher；worker-done = dispatcher）
    const chain = events.filter(
      (e) => (e.payload as { taskKey?: string }).taskKey === taskKey,
    )
    expect(chain.map((e) => e.type)).toEqual([
      'task-claimed',
      'task-spawned',
      'task-submitted',
      'task-progress',
      'task-progress',
      'task-worker-done',
    ])
    expect(chain.map((e) => e.sessionId)).toEqual([
      'dispatcher-1',
      'dispatcher-1',
      'worker-9',
      'dispatcher-1',
      'dispatcher-1',
      'dispatcher-1',
    ])
    // 对账锚闭环：spawn 的 workerSessionId = submit 行的执行会话 id
    const spawned = chain[1]?.payload as { workerSessionId: string }
    expect(spawned.workerSessionId).toBe('worker-9')
    expect(chain[2]?.sessionId).toBe(spawned.workerSessionId)
    // 串联读法②：slug 过滤 = 容器全程（含无任务的收工信号 no-ready-task）
    expect(events.filter((e) => e.slug === 'feat-chain')).toHaveLength(7)
  })

  it('挂接缝退订（AC4 挂接缝）：detach 后 emit 不再落盘', () => {
    const { bus, detach } = rig()
    const file = forgeLogFileOf(container, 'detach-check')
    bus.emit(claimed('detach-check/9.9'))
    expect(existsSync(file)).toBe(true)
    const before = readFileSync(file, 'utf8')
    detach()
    bus.emit(claimed('detach-check/9.9', 'dispatcher-2'))
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  it('fail-soft：容器目录解析抛错不拖垮发射闭包（handle 不抛、零落盘）', () => {
    const listener = createForgeLogListener({
      resolveContainerDir: () => {
        throw new Error('routing boom')
      },
    })
    expect(() => listener.handle(claimed('feat-x/1.1'))).not.toThrow()
  })
})

describe('readForgeEventLog（JSONL 读回——串联读法载面）', () => {
  let home: string

  beforeAll(() => {
    home = mkdtempSync(join(tmpdir(), 'forge-log-reader-'))
  })

  afterAll(() => {
    rmSync(home, { recursive: true, force: true })
  })

  it('文件缺席 → 空数组（运营读面 fail-soft）', () => {
    expect(readForgeEventLog(join(home, 'absent.jsonl'))).toEqual([])
  })

  it('坏行跳过不抛（追加写半行等运营残渣），好行保序读回', () => {
    const file = join(home, 'partial.jsonl')
    const good = JSON.stringify({
      ts: 1,
      sessionId: 's',
      slug: 'x',
      type: 'tool-error',
      payload: {
        verb: 'claimTask',
        code: 'ERR_TASK_NOT_FOUND',
        message: '未命中',
      },
    })
    writeFileSync(file, `${good}\n{"ts": 2, "broken…\n${good}\n`, 'utf8')
    const events = readForgeEventLog(file)
    expect(events).toHaveLength(2)
    expect(events[0]?.type).toBe('tool-error')
  })
})

// ─────────────────────────── 3.4 接线增补 + 1.10 告警：未解析目录 = 丢行 + warn 不静默 ───────────────────────────

describe('resolveContainerDir 未解析（undefined/空串/非绝对）——丢行 + 诊断告警不静默', () => {
  it('undefined 与空串两形：warn 告警 + 零文件写出（绝不以进程 CWD 为根写相对路径）', () => {
    for (const dir of [undefined, '']) {
      const warns: string[] = []
      const listener = createForgeLogListener({
        resolveContainerDir: () => dir,
        diag: (line) => warns.push(line),
      })
      expect(() =>
        listener.handle({
          ts: Date.now(),
          sessionId: 's',
          slug: 'c',
          type: 'no-ready-task',
          payload: {},
        }),
      ).not.toThrow()
      expect(warns).toHaveLength(1)
      expect(warns[0]).toContain('容器目录解析不出')
      expect(warns[0]).toContain('行丢弃')
      expect(existsSync(join(process.cwd(), 'logs', 'c.jsonl'))).toBe(false)
    }
  })

  it('#61 非绝对路径同丢行（warn 告警）：相对拼写连目录都不建（Windows 盘符夹具 D:/... 的 POSIX 形态——曾以 CWD 为根写散落树）', () => {
    const relative = join('rel-containers', 'demo@abcd1234') // 各平台恒相对拼写
    const warns: string[] = []
    const listener = createForgeLogListener({
      resolveContainerDir: () => relative,
      diag: (line) => warns.push(line),
    })
    expect(() =>
      listener.handle({
        ts: Date.now(),
        sessionId: 's',
        slug: 'c61',
        type: 'no-ready-task',
        payload: {},
      }),
    ).not.toThrow()
    expect(warns).toHaveLength(1)
    expect(warns[0]).toContain('非绝对路径')
    expect(existsSync(join(process.cwd(), 'rel-containers'))).toBe(false) // mkdirSync 均不触
    expect(existsSync(join(process.cwd(), 'logs', 'c61.jsonl'))).toBe(false)
  })

  it('诊断缝缺席 = console 兜底不抛（行为零变化——丢行语义保持）', () => {
    const listener = createForgeLogListener({
      resolveContainerDir: () => undefined,
    })
    expect(() =>
      listener.handle({
        ts: Date.now(),
        sessionId: 's',
        slug: 'c',
        type: 'no-ready-task',
        payload: {},
      }),
    ).not.toThrow()
  })
})

// ─────────────────────────── 1.10 告警：loop-state 落盘失败 = warn 不静默 ───────────────────────────

describe('loop-state 事件落盘失败——诊断告警不静默', () => {
  let home: string

  beforeAll(() => {
    home = mkdtempSync(join(tmpdir(), 'forge-log-warn-'))
  })

  afterAll(() => {
    rmSync(home, { recursive: true, force: true })
  })

  /** loop-state 事件构造（信封形状 = driver.ts emitLoopState 同形） */
  function loopStateEvent(): ForgePluginEvent {
    return {
      ts: Date.now(),
      sessionId: 'owner-1',
      slug: 'feat-warn',
      type: 'loop-state',
      payload: {
        verb: 'startup',
        scenario: 'loop/stopped',
        status: 'completed',
        ownerSessionId: 'owner-1',
        takeoverSessions: [],
        contextSlug: 'feat-warn',
      },
    } as ForgePluginEvent
  }

  it('容器目录不可写（文件占位）→ loop-state 写盘失败 warn 告警，不抛', () => {
    const notADir = join(home, 'occupied')
    writeFileSync(notADir, 'x', 'utf8') // 文件占位——mkdirSync 必败
    const warns: string[] = []
    const listener = createForgeLogListener({
      resolveContainerDir: () => notADir,
      diag: (line) => warns.push(line),
    })
    expect(() => listener.handle(loopStateEvent())).not.toThrow()
    expect(
      warns.some(
        (line) =>
          line.includes('loop-state 事件落盘失败') &&
          line.includes('feat-warn'),
      ),
    ).toBe(true)
  })

  it('非 loop-state 写盘失败保持静默 fail-soft（发射方零感知语义不变）', () => {
    const notADir = join(home, 'occupied-2')
    writeFileSync(notADir, 'x', 'utf8')
    const warns: string[] = []
    const listener = createForgeLogListener({
      resolveContainerDir: () => notADir,
      diag: (line) => warns.push(line),
    })
    expect(() =>
      listener.handle({
        ts: Date.now(),
        sessionId: 's',
        slug: 'x',
        type: 'task-claimed',
        payload: { taskKey: 'x/1.1' },
      } as ForgePluginEvent),
    ).not.toThrow()
    expect(warns).toEqual([])
  })
})

// ─────────────────────────── triage-progress-row · triage 台账行 append-only 追加形态 ───────────────────────────

describe('triage 台账行（triage-decided / triage-outcome——logs/{slug}.jsonl 同流追加）', () => {
  let home: string
  let container: string

  beforeAll(() => {
    home = mkdtempSync(join(tmpdir(), 'forge-log-triage-'))
    container = join(home, 'Z-ws-demo@a1b2c3d4')
  })

  afterAll(() => {
    rmSync(home, { recursive: true, force: true })
  })

  /** triage 台账事件构造（taskKey 载荷——归属判定落任务容器 slug，与任务事件同时间线） */
  function triageEvent<T extends 'triage-decided' | 'triage-outcome'>(
    type: T,
    payload: T extends 'triage-decided'
      ? TriageDecidedPayload
      : TriageOutcomePayload,
  ): Extract<ForgePluginEvent, { type: T }> {
    return {
      ts: 1_760_000_000_000,
      sessionId: 'owner-1',
      slug: 'feat-acc',
      type,
      payload,
    } as Extract<ForgePluginEvent, { type: T }>
  }

  it('append-only 追加形态：连续 emit 后行数只增、行序 = 发射序、行 JSON 符合 contracts 契约（信封键序 + 判别 type/payload）', () => {
    const file = forgeLogFileOf(container, 'feat-acc')
    const listener = createForgeLogListener({
      resolveContainerDir: () => container,
    })
    const decided = triageEvent('triage-decided', {
      taskKey: 'feat-acc/1.2',
      attempt: 1,
      action: 'add-fix',
      note: '修复选择器',
      inputDigest:
        'tests hang on flaky selector｜处置历史：第1次处置——决定创建修复任务（修复选择器）',
      workerSessionId: 'triage-1',
      expertKey: 'triage-analyst',
    })
    const outcome = triageEvent('triage-outcome', {
      taskKey: 'feat-acc/1.2',
      attempt: 1,
      outcome: 'add-fix',
      workerSessionId: 'triage-1',
      expertKey: 'triage-analyst',
      fixTaskKey: 'feat-acc/fix-1',
    })
    listener.handle(decided)
    expect(readForgeEventLog(file)).toHaveLength(1)
    listener.handle(outcome)
    expect(readForgeEventLog(file)).toHaveLength(2) // 追加只增——前一行不被覆写
    listener.handle(
      triageEvent('triage-outcome', {
        taskKey: 'feat-acc/1.2',
        attempt: 2,
        outcome: 'failed',
        failureReason: 'spawn boom',
        replayed: true,
      }),
    )
    const lines = readFileSync(file, 'utf8')
      .split('\n')
      .filter((l) => l !== '')
    expect(lines).toHaveLength(3)
    // 行序 = 发射序（append-only——decided 在执行前、outcome 在执行尝试后，同一单写者串行追加）
    const events = lines.map((l) => JSON.parse(l) as ForgePluginEvent)
    expect(events.map((e) => e.type)).toEqual([
      'triage-decided',
      'triage-outcome',
      'triage-outcome',
    ])
    // 行 JSON 符合 contracts 契约：信封键序恒 ts/sessionId/slug/type/payload；slug = 归属判定产物（taskKey 前缀）
    for (const line of lines) {
      const parsed = JSON.parse(line) as Record<string, unknown>
      expect(Object.keys(parsed)).toEqual([
        'ts',
        'sessionId',
        'slug',
        'type',
        'payload',
      ])
      expect(parsed.slug).toBe('feat-acc')
    }
    // 归属判定经 payload.taskKey 前缀——triage 行与任务事件串联读法同容器同文件
    expect((events[0]!.payload as { taskKey: string }).taskKey).toBe(
      'feat-acc/1.2',
    )
    expect((events[1]!.payload as { fixTaskKey?: string }).fixTaskKey).toBe(
      'feat-acc/fix-1',
    )
    expect(
      (events[2]!.payload as { failureReason?: string }).failureReason,
    ).toBe('spawn boom')
  })
})
