// 读面集成测试：
// 测试侧组合根注入 SessionReaderFace 接口级替身，经真实工具壳 → 读面编排 → 折叠 → 汇总全链
// 断言。入参校验（已下沉单元层）与折叠/汇总行为已由 tool-args / fold 系测试验证，不重复。
import { describe, expect, it } from 'vitest'
import { HarnessError } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session/types'
import type { SessionLogSnapshot } from '@deepseek-ai/dsh-session-query'
import { readAuditSessions } from '../../host/assembly/audit-read.js'
import { sessionReaderOf } from '../../host/assembly/audit-session-reader.js'
import {
  createAuditEfficiencyTool,
  SERVICE_UNAVAILABLE_CODE,
} from '../../host/tools/audit-efficiency.js'
import type { ToolArgValue } from '../../host/tools/args.js'
import {
  assistantMessage,
  stepEnd,
  stepStart,
  toolCall,
  toolResult,
  turnEnd,
  turnStart,
} from './support/events-fixture.js'
import type { SessionReaderFace } from '../../host/assembly/audit-session-reader.js'
import { fakeSnapshotOf } from './support/session-reader-fake.js'
import {
  ReadFaceHarness,
  seamAbsentCtx,
  sessionQuerySeamOf,
} from './support/read-face-harness.js'
import type { FakeSessionLog } from './support/session-reader-fake.js'

const IDS_ARGS = { session_ids: ['s-9', 's-8'] }

function logsOf(
  entries: readonly (readonly [string, FakeSessionLog])[],
): Map<string, FakeSessionLog> {
  return new Map(entries)
}

function oneCallEvents(t0: number): SessionEvent[] {
  return [
    turnStart(0, t0, 0),
    stepStart(0, 0, t0 + 10, 1),
    assistantMessage(0, 0, t0 + 110, 2),
    toolCall(
      0,
      0,
      'c1',
      'pwsh',
      JSON.stringify({ command: 'sleep 2' }),
      t0 + 120,
      3,
    ),
    toolResult(0, 0, 'c1', t0 + 220, 4),
    stepEnd(0, 0, t0 + 230, 5),
    turnEnd(0, t0 + 300, 6),
  ]
}

function isFailureDto(value: ToolArgValue): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (value as { ok?: ToolArgValue }).ok === false
  )
}

function failureCodeOf(value: ToolArgValue): string {
  if (!isFailureDto(value))
    throw new TypeError('expected forge tool failure DTO')
  const code = (value as { code?: ToolArgValue }).code
  if (typeof code !== 'string') throw new TypeError('expected failure code')
  return code
}

function okSessionIds(value: ToolArgValue): readonly string[] {
  if (isFailureDto(value)) throw new TypeError('expected success value')
  const sessions = (value as { sessions?: ToolArgValue }).sessions
  if (!Array.isArray(sessions)) throw new TypeError('expected sessions rows')
  return sessions.map(
    (row) => (row as { sessionId?: ToolArgValue }).sessionId as string,
  )
}

describe('读面编排（容器 slug / 会话 id 列表 → 会话集合）', () => {
  it('入参给容器 slug：会话集合 = 容器全部任务关联会话 id 的去重集', async () => {
    const h = new ReadFaceHarness(
      logsOf([
        ['s-1', []],
        ['s-2', []],
        ['s-3', []],
      ]),
    )
    try {
      h.seedTaskWithSessions('alpha', '1', ['s-1', 's-2'])
      h.seedTaskWithSessions('alpha', '2', ['s-2', 's-3'])
      h.seedTaskWithSessions('beta', '1', ['s-other'])
      const value = await h.toolExecute({ slug: 'alpha' })
      expect(h.reader.calls).toEqual(['s-1', 's-2', 's-3'])
      expect(okSessionIds(value)).toEqual(['s-1', 's-2', 's-3'])
    } finally {
      h.dispose()
    }
  })

  it('入参给会话 id 列表：会话集合即该列表', async () => {
    const h = new ReadFaceHarness(
      logsOf([
        ['s-9', []],
        ['s-8', []],
      ]),
    )
    try {
      h.seedTaskWithSessions('alpha', '1', ['s-1'])
      const value = await h.toolExecute(IDS_ARGS)
      expect(h.reader.calls).toEqual(['s-9', 's-8'])
      expect(okSessionIds(value)).toEqual(['s-9', 's-8'])
    } finally {
      h.dispose()
    }
  })

  it('读面经依赖参数消费会话读取接口：进程内注入替身取得会话事件并折叠为指标', async () => {
    const t0 = 1_000
    const h = new ReadFaceHarness(logsOf([['s-1', oneCallEvents(t0)]]))
    try {
      h.seedTaskWithSessions('alpha', '1', ['s-1'])
      const outcome = await h.read({
        request: { kind: 'by-slug', slug: 'alpha' },
      })
      if (outcome.kind !== 'ok') throw new TypeError('expected ok outcome')
      const session = outcome.sessions[0]
      if (session === undefined) throw new TypeError('expected one session row')
      expect(session.steps).toBe(1)
      expect(session.llmMs).toBe(100)
      expect(session.toolMs).toBe(100)
      expect(session.sleepSeconds).toBe(2)
      expect(session.toolGroups[0]).toMatchObject({
        toolName: 'pwsh',
        calls: 1,
      })
      expect(outcome.unavailable).toEqual([])
    } finally {
      h.dispose()
    }
  })
})

describe('服务缺席（消费点现查，不缓存）', () => {
  it('缝缺席桩宿主：子 fiber 不回调（缺席挂起语义），工具仍完成定义且可调用，返回结构化服务不可得', async () => {
    const ctx = seamAbsentCtx()
    const seam = sessionQuerySeamOf(ctx)
    expect(ctx.injectCalls).toEqual([['sessionQuery']])
    const readerOf = (): SessionReaderFace | undefined => {
      const engine = seam.sessionQueryOf()
      return engine === undefined ? undefined : sessionReaderOf(engine)
    }
    const h = new ReadFaceHarness()
    try {
      const wired = await readAuditSessions(
        { ...h.deps, readerOf },
        {
          projectKey: h.tasks.projectKey,
          request: { kind: 'by-ids', sessionIds: ['s-1'] },
          topN: 10,
        },
      )
      expect(wired).toEqual({ kind: 'service-unavailable' })
      const tool = createAuditEfficiencyTool({
        verbDeps: h.tasks.verbDeps,
        resolveProjectKey: () => h.tasks.projectKey,
        readerOf,
      })
      expect(tool.name).toBe('audit_efficiency')
      const value = await tool.execute(IDS_ARGS, {})
      expect(isFailureDto(value)).toBe(true)
      expect(failureCodeOf(value)).toBe(SERVICE_UNAVAILABLE_CODE)
      expect(h.reader.calls).toEqual([])
    } finally {
      h.dispose()
    }
  })

  it('在场性每次调用期求值不缓存：同装配内三相位翻转（可得 → 不可得 → 恢复可得）', async () => {
    const t0 = 1_000
    const h = new ReadFaceHarness(logsOf([['s-1', oneCallEvents(t0)]]))
    try {
      const first = await h.toolExecute({ session_ids: ['s-1'] })
      expect(isFailureDto(first)).toBe(false)
      expect(h.reader.calls).toEqual(['s-1'])
      h.present = false
      const second = await h.toolExecute({ session_ids: ['s-1'] })
      expect(failureCodeOf(second)).toBe(SERVICE_UNAVAILABLE_CODE)
      expect(h.reader.calls).toEqual(['s-1'])
      h.present = true
      const third = await h.toolExecute({ session_ids: ['s-1'] })
      expect(isFailureDto(third)).toBe(false)
      expect(h.reader.calls).toEqual(['s-1', 's-1'])
    } finally {
      h.dispose()
    }
  })
})

describe('逐会话三态结局', () => {
  it('单个会话读取失败：计入不可得清单并注明原因，其余会话照常产出指标', async () => {
    const t0 = 1_000
    const h = new ReadFaceHarness(
      logsOf([
        ['s-bad', new Error('replay validation failed: seq gap at 7')],
        ['s-good', oneCallEvents(t0)],
      ]),
    )
    try {
      const outcome = await h.read({
        request: { kind: 'by-ids', sessionIds: ['s-bad', 's-good'] },
      })
      if (outcome.kind !== 'ok') throw new TypeError('expected ok outcome')
      expect(outcome.unavailable).toEqual([
        {
          sessionId: 's-bad',
          reason: 'replay validation failed: seq gap at 7',
        },
      ])
      expect(outcome.sessions.map((s) => s.sessionId)).toEqual(['s-good'])
      expect(outcome.summary.spanMs).toBe(300)
    } finally {
      h.dispose()
    }
  })

  it('不存在的会话 id：计入不可得清单', async () => {
    const h = new ReadFaceHarness()
    try {
      const outcome = await h.read({
        request: { kind: 'by-ids', sessionIds: ['s-missing'] },
      })
      if (outcome.kind !== 'ok') throw new TypeError('expected ok outcome')
      expect(outcome.unavailable).toEqual([
        { sessionId: 's-missing', reason: 'session not found' },
      ])
      expect(outcome.sessions).toEqual([])
    } finally {
      h.dispose()
    }
  })

  it('容器没有任何关联会话：逐会话为空、汇总各时长为 0、不可得清单为空', async () => {
    const h = new ReadFaceHarness()
    try {
      h.seedTaskWithSessions('empty', '1', [])
      const outcome = await h.read({
        request: { kind: 'by-slug', slug: 'empty' },
      })
      if (outcome.kind !== 'ok') throw new TypeError('expected ok outcome')
      expect(outcome.sessions).toEqual([])
      expect(outcome.summary).toMatchObject({
        spanMs: 0,
        activeMs: 0,
        idleMs: 0,
      })
      expect(outcome.unavailable).toEqual([])
    } finally {
      h.dispose()
    }
  })
})

describe('官方引擎适配器（sessionReaderOf）三态判别', () => {
  it('官方引擎 ok 快照透传；HarnessError 缺席码归 not-found；其余错误归 read-failed', async () => {
    const t0 = 1_000
    const reader = sessionReaderOf(
      new FakeEngine(
        new Map<string, SessionEvent[] | HarnessError>([
          ['s-1', oneCallEvents(t0)],
          [
            's-missing',
            new HarnessError(
              'session "s-missing" not found',
              'SESSION_QUERY_SESSION_NOT_FOUND',
            ),
          ],
          [
            's-corrupt',
            new HarnessError('replay failed', 'SESSION_QUERY_CORRUPT_SESSION'),
          ],
        ]),
      ),
    )
    const okRead = await reader.readSessionById('s-1')
    expect(okRead.status).toBe('ok')
    if (okRead.status !== 'ok') throw new TypeError('expected ok')
    expect(okRead.snapshot.events).toHaveLength(7)
    expect(await reader.readSessionById('s-missing')).toEqual({
      status: 'not-found',
      sessionId: 's-missing',
    })
    expect(await reader.readSessionById('s-corrupt')).toEqual({
      status: 'read-failed',
      sessionId: 's-corrupt',
      reason: 'replay failed',
    })
  })
})

/** 官方引擎替身：适配器消费面 = Pick<SessionQueryEngine,'readSession'>（官方类型投影——替身按同签名补面，零结构同型镜像） */
class FakeEngine {
  private readonly logs: Map<string, SessionEvent[] | HarnessError>

  constructor(logs: ReadonlyMap<string, SessionEvent[] | HarnessError>) {
    this.logs = new Map(logs)
  }

  async readSession(sessionId: SessionId): Promise<SessionLogSnapshot> {
    const entry = this.logs.get(sessionId)
    if (entry === undefined) {
      throw new HarnessError(
        `session "${sessionId}" not found`,
        'SESSION_QUERY_SESSION_NOT_FOUND',
      )
    }
    if (entry instanceof HarnessError) throw entry
    return fakeSnapshotOf(sessionId, entry)
  }
}
