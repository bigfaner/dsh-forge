import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseAcResults } from '../../host/db/repositories/settlement-repo.js'
import { parseAcCriteriaJson } from '../../host/domain/tasks/ac-match.js'
import { canonicalContext } from '../../host/domain/tasks/add.js'
import { extractDocAnchors } from '../../host/domain/tasks/detail.js'
import {
  decodeRecordFiles,
  toTaskSnapshot,
  type TaskStorageRow,
} from '../../host/domain/tasks/query.js'
import { readForgeEventLog } from '../../host/events/log-listener.js'
import { loadPersistedBaseline } from '../../host/loop/e2e-baseline.js'
import { parseTriageDecision } from '../../host/triage/decision.js'
import { loadReplayPlanFromEnv } from '../../host/spawn/seam.js'
import type { DiagEventPayload } from '../../host/domain/tasks/types.js'

function diagSink(): {
  payloads: DiagEventPayload[]
  onDiag: (payload: DiagEventPayload) => void
} {
  const payloads: DiagEventPayload[] = []
  return { payloads, onDiag: (p) => payloads.push(p) }
}

function taskRow(overrides: Partial<TaskStorageRow>): TaskStorageRow {
  return {
    id: 't1',
    slug: 'demo',
    local_id: '1.1',
    title: 'T',
    task_type: '',
    expert: null,
    task_status: 'pending',
    brief: null,
    ac_json: null,
    priority: null,
    scope_json: null,
    context_json: null,
    tiers: null,
    fix_of_task_id: null,
    complexity: 'medium',
    project_key: 'p',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('parseAcResults（ac_results_json 入口）', () => {
  it('合法核销项数组直通取型', () => {
    expect(
      parseAcResults('[{"criterion":"AC-1","met":true,"evidence":"x"}]'),
    ).toEqual([{ criterion: 'AC-1', met: true, evidence: 'x' }])
  })

  it('劣形输入走失败路径 → 空数组 + warn 留痕', () => {
    const { payloads, onDiag } = diagSink()
    expect(parseAcResults('not-json', onDiag)).toEqual([])
    expect(parseAcResults('{"criterion":"AC-1"}', onDiag)).toEqual([])
    expect(parseAcResults('[{"criterion":"AC-1"}]', onDiag)).toEqual([])
    expect(payloads.length).toBe(3)
    expect(payloads[0]!.level).toBe('warn')
    expect(payloads[0]!.event).toBe('tasks-json-decode')
  })

  it('缝缺席 = 静默降级（零 emit）', () => {
    expect(parseAcResults('not-json')).toEqual([])
  })
})

describe('parseAcCriteriaJson（ac_json 入口）', () => {
  it('合法判据数组直通；null → 空判据集', () => {
    expect(parseAcCriteriaJson('["AC-1","AC-2"]')).toEqual(['AC-1', 'AC-2'])
    expect(parseAcCriteriaJson(null)).toEqual([])
  })

  it('劣形（畸形/非数组/含非字符串条）→ 空判据集 + warn', () => {
    const { payloads, onDiag } = diagSink()
    expect(parseAcCriteriaJson('not-json', onDiag)).toEqual([])
    expect(parseAcCriteriaJson('{"a":1}', onDiag)).toEqual([])
    expect(parseAcCriteriaJson('["AC-1", 2]', onDiag)).toEqual([])
    expect(payloads.length).toBe(3)
  })
})

describe('canonicalContext（context_json 规范形入口）', () => {
  it('合法 JSON 直通且键序无关规范形', () => {
    expect(canonicalContext('{"b":"2","a":"1"}')).toBe('{"a":"1","b":"2"}')
    expect(canonicalContext('5')).toBe('5')
  })

  it('畸形 JSON → 原样返回（不抛）', () => {
    expect(canonicalContext('not-json')).toBe('not-json')
  })
})

describe('extractDocAnchors（context_json 锚点提取入口）', () => {
  it('字符串值锚点直通；劣形 context 跳过（brief 锚照提）', () => {
    expect(
      extractDocAnchors({
        brief: 'see docs/spec.md',
        context_json: '{"doc":"docs/design.md","n":3}',
      }),
    ).toEqual(['docs/spec.md', 'docs/design.md'])
    expect(
      extractDocAnchors({
        brief: 'see docs/spec.md',
        context_json: 'not-json',
      }),
    ).toEqual(['docs/spec.md'])
    expect(extractDocAnchors({ brief: null, context_json: '[1,2]' })).toEqual(
      [],
    )
  })
})

describe('toTaskSnapshot（*_json 列水化入口）', () => {
  it('合法列直通取型', () => {
    const row = taskRow({
      context_json: '{"k":"v"}',
      ac_json: '["AC-1"]',
      tiers: '["function"]',
      scope_json: '{"created":["a.ts"]}',
    })
    expect(row.context_json !== null && toTaskSnapshot(row).context).toEqual({
      k: 'v',
    })
    const snap = toTaskSnapshot(row)
    expect(snap.acceptanceCriteria).toEqual(['AC-1'])
    expect(snap.tiers).toEqual(['function'])
    expect(snap.scope).toEqual({ created: ['a.ts'] })
  })

  it('劣形列 → 键缺席（不炸读面）', () => {
    const snap = toTaskSnapshot(
      taskRow({
        context_json: 'not-json',
        ac_json: '{"a":1}',
        tiers: '{"x":1}',
        scope_json: '["flat"]',
      }),
    )
    expect('context' in snap).toBe(false)
    expect('acceptanceCriteria' in snap).toBe(false)
    expect('tiers' in snap).toBe(false)
    expect('scope' in snap).toBe(false)
  })
})

describe('decodeRecordFiles（payload_json files 两形入口）', () => {
  it('数组形 / 对象形直通', () => {
    expect(decodeRecordFiles('["a.ts","b.ts"]')).toEqual({
      files: ['a.ts', 'b.ts'],
    })
    expect(
      decodeRecordFiles('{"created":["a.ts"],"modified":["b.ts"]}'),
    ).toEqual({
      files: ['a.ts', 'b.ts'],
      filesCreated: ['a.ts'],
      filesModified: ['b.ts'],
    })
  })

  it('劣形 → {} 键全缺席', () => {
    expect(decodeRecordFiles('not-json')).toEqual({})
    expect(decodeRecordFiles('{"files":[1]}')).toEqual({})
    expect(decodeRecordFiles('5')).toEqual({})
  })
})

describe('readForgeEventLog（dispatch.jsonl 读径）', () => {
  it('合法事件行直通；坏行/信封劣形行跳过不抛', () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-log-'))
    const file = join(dir, 'dispatch.jsonl')
    writeFileSync(
      file,
      [
        JSON.stringify({
          ts: 1,
          sessionId: 's',
          slug: 'demo',
          type: 'task-claimed',
          payload: { taskKey: 'demo/1.1' },
        }),
        'not-json',
        JSON.stringify({ ts: 1, sessionId: 's' }),
        JSON.stringify({
          ts: 2,
          sessionId: 's',
          slug: 'demo',
          type: 'task-spawned',
          payload: { taskKey: 'demo/1.1' },
        }),
      ].join('\n'),
      'utf8',
    )
    const events = readForgeEventLog(file)
    expect(events.map((e) => e.type)).toEqual(['task-claimed', 'task-spawned'])
  })

  it('文件缺席 → 空读面', () => {
    expect(
      readForgeEventLog(join(tmpdir(), 'forge-absent-dispatch.jsonl')),
    ).toEqual([])
  })
})

describe('loadPersistedBaseline（e2e 基线缓存读径）', () => {
  it('合法缓存 head 命中直通', () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-e2e-baseline-'))
    const file = join(dir, 'baseline.json')
    writeFileSync(
      file,
      JSON.stringify({ head: 'abc', redCases: ['r1'] }),
      'utf8',
    )
    expect(loadPersistedBaseline(file, 'abc')).toEqual({
      commit: 'abc',
      redCases: ['r1'],
    })
  })

  it('劣形/键不匹配 → undefined（fail-soft 缺席语义）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-e2e-baseline-'))
    const file = join(dir, 'baseline.json')
    writeFileSync(file, 'not-json', 'utf8')
    expect(loadPersistedBaseline(file, 'abc')).toBeUndefined()
    writeFileSync(
      file,
      JSON.stringify({ head: 'abc', redCases: 'bad' }),
      'utf8',
    )
    expect(loadPersistedBaseline(file, 'abc')).toBeUndefined()
    writeFileSync(file, JSON.stringify({ head: 'def', redCases: [] }), 'utf8')
    expect(loadPersistedBaseline(file, 'abc')).toBeUndefined()
  })
})

describe('loadReplayPlanFromEnv（回放计划读径）', () => {
  const envKey = 'DSH_FORGE_REPLAY_PLAN'

  it('合法计划直通取型', () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-replay-'))
    const file = join(dir, 'plan.json')
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        workspaceDir: 'w',
        entries: [{ taskKey: 'demo/1.1', occurrence: 1, behavior: 'abort' }],
      }),
      'utf8',
    )
    expect(loadReplayPlanFromEnv({ [envKey]: file })?.entries).toEqual([
      { taskKey: 'demo/1.1', occurrence: 1, behavior: 'abort' },
    ])
  })

  it('形状违例 fail-loud（劣形负载不静默带伤）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-replay-'))
    const file = join(dir, 'plan.json')
    writeFileSync(file, '{"version":2}', 'utf8')
    expect(() => loadReplayPlanFromEnv({ [envKey]: file })).toThrow(
      /\[replay-plan\] 计划形状违例/,
    )
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        workspaceDir: 'w',
        entries: [{ taskKey: 'demo/1.1', occurrence: 1, behavior: 'script' }],
      }),
      'utf8',
    )
    expect(() => loadReplayPlanFromEnv({ [envKey]: file })).toThrow(
      /\[replay-plan\] script 条目动作列不可为空/,
    )
  })

  it('env 缺席 → undefined', () => {
    expect(loadReplayPlanFromEnv({})).toBeUndefined()
  })
})

describe('parseTriageDecision（处置决策读径）', () => {
  it('合法决策直通取型', () => {
    expect(parseTriageDecision('{"action":"escalate"}')).toEqual({
      action: 'escalate',
    })
    expect(
      parseTriageDecision(
        '{"action":"add-fix","title":"T","acceptanceCriteria":["AC-1"]}',
      ),
    ).toEqual({
      action: 'add-fix',
      title: 'T',
      acceptanceCriteria: ['AC-1'],
    })
  })

  it('劣形 → TriageDecisionInvalidError（解析失败 / 无候选）', () => {
    expect(() => parseTriageDecision('```json\n{bad\n```')).toThrow(
      /决策 JSON 解析失败/,
    )
    expect(() => parseTriageDecision('[1,2]')).toThrow(/输出不含 JSON 决策/)
    expect(() => parseTriageDecision('"scalar"')).toThrow(/输出不含 JSON 决策/)
  })
})
