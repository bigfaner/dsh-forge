import { describe, expect, it } from 'vitest'
import {
  summarizeSessions,
  type AuditSummary,
} from '../../host/domain/audit/summarize.js'
import type {
  SessionMetrics,
  ToolCallDetail,
} from '../../host/domain/audit/fold.js'

function metricsOf(
  overrides: Partial<SessionMetrics> & { sessionId: string },
): SessionMetrics {
  return {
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
    ...overrides,
  }
}

function callOf(
  overrides: Partial<ToolCallDetail> & { sessionId: string },
): ToolCallDetail {
  return {
    toolName: 'pwsh',
    startedMs: 0,
    durationMs: 0,
    failed: false,
    ...overrides,
  }
}

function commandGroup(command: string, count: number, toolName = 'pwsh') {
  return { command, toolName, count }
}

describe('summarizeSessions — 跨度与闲置', () => {
  it('会话按逆序传入时闲置归因仍按时间正序——逐会话先按首条事件时间升序排列', () => {
    const summary = summarizeSessions(
      [
        metricsOf({ sessionId: 's-late', spanStartMs: 200, spanEndMs: 300 }),
        metricsOf({ sessionId: 's-early', spanStartMs: 0, spanEndMs: 100 }),
      ],
      { topN: 10 },
    )
    expect(summary.idleGaps).toEqual([
      {
        startMs: 100,
        endMs: 200,
        durationMs: 100,
        precedingSessionId: 's-early',
      },
    ])
    expect(summary.spanMs).toBe(300)
    expect(summary.activeMs).toBe(200)
  })

  it('跨度等于最早首条事件到最晚末条事件', () => {
    const summary = summarizeSessions(
      [
        metricsOf({ sessionId: 'b', spanStartMs: 100, spanEndMs: 150 }),
        metricsOf({ sessionId: 'a', spanStartMs: 50, spanEndMs: 200 }),
        metricsOf({ sessionId: 'c', spanStartMs: 300, spanEndMs: 400 }),
      ],
      { topN: 10 },
    )
    expect(summary.spanMs).toBe(350)
  })

  it('活跃时长等于各会话时间段的并集长度', () => {
    const summary = summarizeSessions(
      [
        metricsOf({ sessionId: 'a', spanStartMs: 0, spanEndMs: 100 }),
        metricsOf({ sessionId: 'b', spanStartMs: 60, spanEndMs: 150 }),
        metricsOf({ sessionId: 'c', spanStartMs: 200, spanEndMs: 250 }),
      ],
      { topN: 10 },
    )
    expect(summary.activeMs).toBe(200)
    expect(summary.idleMs).toBe(50)
    expect(summary.spanMs).toBe(250)
  })

  it('两个会话时间段部分重叠时重叠部分只计一次', () => {
    const summary = summarizeSessions(
      [
        metricsOf({ sessionId: 'a', spanStartMs: 0, spanEndMs: 100 }),
        metricsOf({ sessionId: 'b', spanStartMs: 80, spanEndMs: 120 }),
      ],
      { topN: 10 },
    )
    expect(summary.activeMs).toBe(120)
  })

  it('一个会话时间段完全包含另一个时并集长度等于外层', () => {
    const summary = summarizeSessions(
      [
        metricsOf({ sessionId: 'outer', spanStartMs: 0, spanEndMs: 100 }),
        metricsOf({ sessionId: 'inner', spanStartMs: 30, spanEndMs: 60 }),
      ],
      { topN: 10 },
    )
    expect(summary.activeMs).toBe(100)
    expect(summary.idleMs).toBe(0)
    expect(summary.idleGaps).toEqual([])
  })

  it('两个会话时间段完全相同时并集长度只计一次', () => {
    const summary = summarizeSessions(
      [
        metricsOf({ sessionId: 'a', spanStartMs: 10, spanEndMs: 90 }),
        metricsOf({ sessionId: 'b', spanStartMs: 10, spanEndMs: 90 }),
      ],
      { topN: 10 },
    )
    expect(summary.activeMs).toBe(80)
  })

  it('两段首尾相接的时间段之间闲置为 0 且不产生闲置段', () => {
    const summary = summarizeSessions(
      [
        metricsOf({ sessionId: 'a', spanStartMs: 0, spanEndMs: 100 }),
        metricsOf({ sessionId: 'b', spanStartMs: 100, spanEndMs: 200 }),
      ],
      { topN: 10 },
    )
    expect(summary.idleMs).toBe(0)
    expect(summary.idleGaps).toEqual([])
  })

  it('每段闲置给出起止时间、时长与紧邻其前的会话 id', () => {
    const summary = summarizeSessions(
      [
        metricsOf({ sessionId: 'a', spanStartMs: 0, spanEndMs: 100 }),
        metricsOf({ sessionId: 'b', spanStartMs: 140, spanEndMs: 160 }),
        metricsOf({ sessionId: 'c', spanStartMs: 220, spanEndMs: 300 }),
      ],
      { topN: 10 },
    )
    expect(summary.idleGaps).toEqual([
      { startMs: 160, endMs: 220, durationMs: 60, precedingSessionId: 'b' },
      { startMs: 100, endMs: 140, durationMs: 40, precedingSessionId: 'a' },
    ])
    expect(summary.idleMs).toBe(100)
  })

  it('首会话开始之前不产生闲置段——跨度自最早首条事件起算', () => {
    const summary = summarizeSessions(
      [metricsOf({ sessionId: 'a', spanStartMs: 50, spanEndMs: 80 })],
      { topN: 10 },
    )
    expect(summary.spanMs).toBe(30)
    expect(summary.idleMs).toBe(0)
    expect(summary.idleGaps).toEqual([])
  })

  it('闲置间隙清单按时长降序取前 top_n 段', () => {
    const summary = summarizeSessions(
      [
        metricsOf({ sessionId: 'a', spanStartMs: 0, spanEndMs: 10 }),
        metricsOf({ sessionId: 'b', spanStartMs: 20, spanEndMs: 30 }),
        metricsOf({ sessionId: 'c', spanStartMs: 50, spanEndMs: 60 }),
        metricsOf({ sessionId: 'd', spanStartMs: 70, spanEndMs: 80 }),
        metricsOf({ sessionId: 'e', spanStartMs: 100, spanEndMs: 110 }),
      ],
      { topN: 2 },
    )
    // 闲置段：10、20、10、20 —— 降序取前 2 段
    expect(summary.idleGaps).toEqual([
      { startMs: 30, endMs: 50, durationMs: 20, precedingSessionId: 'b' },
      { startMs: 80, endMs: 100, durationMs: 20, precedingSessionId: 'd' },
    ])
  })

  it('空会话与空序列会话（span 为 null）不参与跨度与闲置', () => {
    const summary = summarizeSessions(
      [
        metricsOf({ sessionId: 'empty', spanStartMs: null, spanEndMs: null }),
        metricsOf({ sessionId: 'a', spanStartMs: 0, spanEndMs: 100 }),
      ],
      { topN: 10 },
    )
    expect(summary.spanMs).toBe(100)
    expect(summary.activeMs).toBe(100)
    expect(summary.idleGaps).toEqual([])
  })
})

describe('summarizeSessions — 明细', () => {
  it('明细给出耗时最长的前 top_n 条工具调用', () => {
    const summary = summarizeSessions(
      [
        metricsOf({
          sessionId: 'a',
          spanStartMs: 0,
          spanEndMs: 1000,
          calls: [
            callOf({ sessionId: 'a', startedMs: 0, durationMs: 300 }),
            callOf({ sessionId: 'a', startedMs: 10, durationMs: 900 }),
          ],
        }),
        metricsOf({
          sessionId: 'b',
          spanStartMs: 0,
          spanEndMs: 1000,
          calls: [
            callOf({ sessionId: 'b', startedMs: 20, durationMs: 500 }),
            callOf({ sessionId: 'b', startedMs: 30, durationMs: 100 }),
            callOf({ sessionId: 'b', startedMs: 40, durationMs: 700 }),
          ],
        }),
      ],
      { topN: 2 },
    )
    expect(summary.longestCalls).toEqual([
      callOf({ sessionId: 'a', startedMs: 10, durationMs: 900 }),
      callOf({ sessionId: 'b', startedMs: 40, durationMs: 700 }),
    ])
  })

  it('明细内耗时并列时按会话 id 再按发生时间稳定排序', () => {
    const summary = summarizeSessions(
      [
        metricsOf({
          sessionId: 'z',
          spanStartMs: 0,
          spanEndMs: 100,
          calls: [
            callOf({ sessionId: 'z', startedMs: 90, durationMs: 50 }),
            callOf({ sessionId: 'z', startedMs: 10, durationMs: 50 }),
          ],
        }),
        metricsOf({
          sessionId: 'a',
          spanStartMs: 0,
          spanEndMs: 100,
          calls: [callOf({ sessionId: 'a', startedMs: 50, durationMs: 50 })],
        }),
      ],
      { topN: 10 },
    )
    expect(summary.longestCalls).toEqual([
      callOf({ sessionId: 'a', startedMs: 50, durationMs: 50 }),
      callOf({ sessionId: 'z', startedMs: 10, durationMs: 50 }),
      callOf({ sessionId: 'z', startedMs: 90, durationMs: 50 }),
    ])
  })

  it('明细给出重复次数最多的前 top_n 组命令', () => {
    const summary = summarizeSessions(
      [
        metricsOf({
          sessionId: 'a',
          spanStartMs: 0,
          spanEndMs: 100,
          commandGroups: [
            commandGroup('git status', 2),
            commandGroup('pnpm build', 1),
          ],
        }),
        metricsOf({
          sessionId: 'b',
          spanStartMs: 0,
          spanEndMs: 100,
          commandGroups: [commandGroup('git status', 3), commandGroup('ls', 2)],
        }),
      ],
      { topN: 2 },
    )
    expect(summary.mostRepeatedCommands).toEqual([
      commandGroup('git status', 5),
      commandGroup('ls', 2),
    ])
  })

  it('重复命令组跨会话合并后计数并列时按命令文本稳定排序', () => {
    const summary = summarizeSessions(
      [
        metricsOf({
          sessionId: 'z',
          spanStartMs: 0,
          spanEndMs: 100,
          commandGroups: [commandGroup('npm test', 3)],
        }),
        metricsOf({
          sessionId: 'a',
          spanStartMs: 0,
          spanEndMs: 100,
          commandGroups: [
            commandGroup('zzz cmd', 3),
            commandGroup('aaa cmd', 3),
          ],
        }),
      ],
      { topN: 10 },
    )
    expect(summary.mostRepeatedCommands).toEqual([
      commandGroup('aaa cmd', 3),
      commandGroup('npm test', 3),
      commandGroup('zzz cmd', 3),
    ])
  })
})

describe('summarizeSessions — 失败率', () => {
  it('工具失败率等于全会话失败调用数除以全会话调用数', () => {
    const summary = summarizeSessions(
      [
        metricsOf({
          sessionId: 'a',
          spanStartMs: 0,
          spanEndMs: 100,
          toolGroups: [
            {
              toolName: 'pwsh',
              calls: 4,
              failures: 1,
              totalMs: 0,
              longestMs: 0,
            },
          ],
        }),
        metricsOf({
          sessionId: 'b',
          spanStartMs: 0,
          spanEndMs: 100,
          toolGroups: [
            {
              toolName: 'bash',
              calls: 6,
              failures: 2,
              totalMs: 0,
              longestMs: 0,
            },
          ],
        }),
      ],
      { topN: 10 },
    )
    expect(summary.toolFailureRate).toBeCloseTo(0.3, 10)
  })

  it('全会话工具调用数为 0 时失败率字段缺席', () => {
    const summary: AuditSummary = summarizeSessions(
      [metricsOf({ sessionId: 'a', spanStartMs: 0, spanEndMs: 100 })],
      { topN: 10 },
    )
    expect(summary.toolFailureRate).toBeUndefined()
  })

  it('全部会话空序列时汇总各时长为 0 且无明细', () => {
    const summary = summarizeSessions([], { topN: 10 })
    expect(summary.spanMs).toBe(0)
    expect(summary.activeMs).toBe(0)
    expect(summary.idleMs).toBe(0)
    expect(summary.idleGaps).toEqual([])
    expect(summary.longestCalls).toEqual([])
    expect(summary.mostRepeatedCommands).toEqual([])
    expect(summary.toolFailureRate).toBeUndefined()
  })
})
