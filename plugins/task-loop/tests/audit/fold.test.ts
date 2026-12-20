// foldSession 折叠单测：时间配对、睡眠求和、墙钟、token、容错——判据 1–9 与 21–26
// （识别规则本体归 recognition.test.ts，此处只验证折叠对其的消费）。
import { describe, expect, it } from 'vitest'
import { foldSession } from '../../host/domain/audit/fold.js'
import { DEFAULT_RECOGNITION_RULES } from '../../host/domain/audit/recognition.js'
import {
  assistantMessage,
  stepEnd,
  stepStart,
  toolCall,
  toolResult,
  turnEnd,
  turnStart,
  unknownEvent,
} from './support/events-fixture.js'
import type { AnySessionEvent } from './support/events-fixture.js'

const SESSION = 's-1'

function fold(events: readonly AnySessionEvent[]) {
  return foldSession({ sessionId: SESSION, events }, DEFAULT_RECOGNITION_RULES)
}

function pwshCall(
  callId: string,
  command: string,
  time: number,
  seq: number,
): AnySessionEvent {
  return toolCall(1, 1, callId, 'pwsh', JSON.stringify({ command }), time, seq)
}

describe('步数（判据 1）', () => {
  it('步数等于 step/end 条数，噪声事件不参与', () => {
    const events = [
      turnStart(1, 0, 1),
      stepEnd(1, 1, 10, 2),
      turnStart(2, 20, 3),
      stepEnd(2, 1, 30, 4),
      unknownEvent(35, 5),
      turnEnd(2, 40, 6),
      stepEnd(2, 2, 50, 7),
    ]
    expect(fold(events).steps).toBe(3)
  })
})

describe('模型耗时（判据 2–3）', () => {
  it('各已组装消息步的模型墙钟之和', () => {
    const events = [
      stepStart(1, 1, 100, 1),
      assistantMessage(1, 1, 400, 2),
      stepStart(1, 2, 500, 3),
      assistantMessage(1, 2, 800, 4),
    ]
    expect(fold(events).llmMs).toBe(600)
  })

  it('未组装出消息的步不计入模型耗时', () => {
    const events = [
      stepStart(1, 1, 100, 1),
      assistantMessage(1, 1, 400, 2),
      stepStart(1, 2, 500, 3),
      stepEnd(1, 2, 900, 4),
    ]
    expect(fold(events).llmMs).toBe(300)
  })
})

describe('工具耗时按 callId 配对（判据 4–6）', () => {
  it('tool/call 到 tool/result 按 callId 配对取差值', () => {
    const events = [
      pwshCall('c1', 'git status', 1000, 1),
      toolResult(1, 1, 'c1', 1500, 2),
    ]
    const metrics = fold(events)
    expect(metrics.toolMs).toBe(500)
    expect(metrics.calls[0]).toMatchObject({
      sessionId: SESSION,
      toolName: 'pwsh',
      startedMs: 1000,
      durationMs: 500,
    })
  })

  it('轮末仍未配对的调用不计入工具耗时', () => {
    const events = [pwshCall('c1', 'git status', 1000, 1), turnEnd(1, 2000, 2)]
    const metrics = fold(events)
    expect(metrics.toolMs).toBe(0)
    expect(metrics.calls).toHaveLength(0)
  })

  it('无配对调用的 tool/result 被忽略且不报错', () => {
    const events = [toolResult(1, 1, 'c-orphan', 1000, 1)]
    const metrics = fold(events)
    expect(metrics.toolMs).toBe(0)
    expect(metrics.calls).toHaveLength(0)
    expect(metrics.toolGroups).toHaveLength(0)
  })
})

describe('callId 撞 Object 原型属性名（判据 7）', () => {
  it('配对仍正确', () => {
    const events = [
      pwshCall('constructor', 'a', 100, 1),
      toolResult(1, 1, 'constructor', 200, 2),
      pwshCall('toString', 'b', 300, 3),
      toolResult(1, 1, 'toString', 450, 4),
      pwshCall('__proto__', 'c', 500, 5),
      toolResult(1, 1, '__proto__', 600, 6),
    ]
    const metrics = fold(events)
    expect(metrics.toolMs).toBe(350)
    expect(metrics.calls).toHaveLength(3)
  })
})

describe('按工具名分组（判据 8–9）', () => {
  it('每组含调用数、失败数、总耗时、最长单次耗时', () => {
    const events = [
      pwshCall('c1', 'a', 0, 1),
      toolResult(1, 1, 'c1', 100, 2),
      pwshCall('c2', 'b', 200, 3),
      toolResult(1, 1, 'c2', 450, 4),
      toolCall(1, 1, 'c3', 'bash', '{}', 500, 5),
      toolResult(1, 1, 'c3', 550, 6),
    ]
    const groups = Object.fromEntries(
      fold(events).toolGroups.map((g) => [g.toolName, g]),
    )
    expect(groups.pwsh).toEqual({
      toolName: 'pwsh',
      calls: 2,
      failures: 0,
      totalMs: 350,
      longestMs: 250,
    })
    expect(groups.bash).toEqual({
      toolName: 'bash',
      calls: 1,
      failures: 0,
      totalMs: 50,
      longestMs: 50,
    })
  })

  it('未配对调用计入调用数但不计入耗时', () => {
    const events = [
      pwshCall('c1', 'a', 0, 1),
      toolResult(1, 1, 'c1', 100, 2),
      pwshCall('c2', 'b', 200, 3),
      turnEnd(1, 300, 4),
    ]
    expect(fold(events).toolGroups).toEqual([
      { toolName: 'pwsh', calls: 2, failures: 0, totalMs: 100, longestMs: 100 },
    ])
  })

  it('错误标记的调用计入该工具的失败数', () => {
    const events = [
      pwshCall('c1', 'a', 0, 1),
      toolResult(1, 1, 'c1', 100, 2, true),
      pwshCall('c2', 'b', 200, 3),
      toolResult(1, 1, 'c2', 300, 4),
    ]
    expect(fold(events).toolGroups[0]).toMatchObject({
      calls: 2,
      failures: 1,
      totalMs: 200,
    })
  })
})

describe('睡眠等待求和（判据 21）', () => {
  it('同一命令内多处睡眠与同一会话内各处睡眠逐层求和', () => {
    const events = [
      pwshCall('c1', 'sleep 1 2s', 0, 1),
      toolResult(1, 1, 'c1', 4000, 2),
      pwshCall('c2', 'Start-Sleep -s 2', 5000, 3),
      toolResult(1, 1, 'c2', 8000, 4),
      pwshCall('c3', 'timeout 1', 9000, 5),
      toolResult(1, 1, 'c3', 11000, 6),
    ]
    expect(fold(events).sleepSeconds).toBe(6)
  })

  it('清单外工具的睡眠写法不识别', () => {
    const events = [
      toolCall(
        1,
        1,
        'c1',
        'browser',
        JSON.stringify({ command: 'sleep 5' }),
        0,
        1,
      ),
      toolResult(1, 1, 'c1', 100, 2),
    ]
    expect(fold(events).sleepSeconds).toBe(0)
  })

  it('重复命令按归一文本分组，命令随明细携带', () => {
    const events = [
      pwshCall('c1', '  git   status ', 0, 1),
      toolResult(1, 1, 'c1', 100, 2),
      pwshCall('c2', 'git status', 200, 3),
      toolResult(1, 1, 'c2', 300, 4),
    ]
    const metrics = fold(events)
    expect(metrics.commandGroups).toEqual([
      { command: 'git status', toolName: 'pwsh', count: 2 },
    ])
    expect(metrics.calls[0]?.command).toBe('git status')
  })
})

describe('墙钟（判据 22）', () => {
  it('末条事件时间减首条事件时间', () => {
    const events = [
      turnStart(1, 100, 1),
      stepEnd(1, 1, 500, 2),
      turnEnd(1, 900, 3),
    ]
    const metrics = fold(events)
    expect(metrics.spanStartMs).toBe(100)
    expect(metrics.spanEndMs).toBe(900)
    expect(metrics.wallClockMs).toBe(800)
  })
})

describe('token（判据 23–24）', () => {
  it('usage 两字段为非负数（含 0）时给出输入与输出合计', () => {
    const events = [
      stepStart(1, 1, 0, 1),
      assistantMessage(1, 1, 10, 2, { inputTokens: 10, outputTokens: 5 }),
      stepStart(1, 2, 20, 3),
      assistantMessage(1, 2, 30, 4, { inputTokens: 0, outputTokens: 7 }),
    ]
    expect(fold(events).tokens).toEqual({ input: 10, output: 12 })
  })

  it('usage 缺失时 token 字段缺席', () => {
    const events = [stepStart(1, 1, 0, 1), assistantMessage(1, 1, 10, 2)]
    expect(fold(events).tokens).toBeUndefined()
  })

  it('逐字段判定：一可判一畸形时只计可判字段', () => {
    const events = [
      stepStart(1, 1, 0, 1),
      assistantMessage(1, 1, 10, 2, {
        inputTokens: Number.NaN,
        outputTokens: 5,
      }),
    ]
    expect(fold(events).tokens).toEqual({ input: 0, output: 5 })
  })

  it('两字段全部畸形时 token 字段整体缺席', () => {
    const events = [
      stepStart(1, 1, 0, 1),
      assistantMessage(1, 1, 10, 2, {
        inputTokens: -1,
        outputTokens: Number.NaN,
      }),
    ]
    expect(fold(events).tokens).toBeUndefined()
  })
})

describe('容错（判据 25–26）', () => {
  it('未知事件类型被跳过且不计入任何指标', () => {
    const events = [
      turnStart(1, 0, 1),
      unknownEvent(5, 2),
      stepEnd(1, 1, 10, 3),
      turnEnd(1, 20, 4),
    ]
    const metrics = fold(events)
    expect(metrics).toMatchObject({
      steps: 1,
      wallClockMs: 20,
      llmMs: 0,
      toolMs: 0,
      sleepSeconds: 0,
    })
    expect(metrics.tokens).toBeUndefined()
  })

  it('空事件序列各项时长为 0', () => {
    const metrics = fold([])
    expect(metrics).toEqual({
      sessionId: SESSION,
      spanStartMs: null,
      spanEndMs: null,
      wallClockMs: 0,
      steps: 0,
      llmMs: 0,
      toolMs: 0,
      sleepSeconds: 0,
      toolGroups: [],
      commandGroups: [],
      calls: [],
    })
  })
})
