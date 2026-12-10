// 诊断落盘器单测（bug 2ba0579c——diag/log 订阅者归 forge bundle）：内存驱动注入，
// 覆盖级别门、行形状、载荷守卫、队列上界、写失败计数、截断、留存清理、同步排空、
// 订阅装配与注销。驱动为接口级替身，只在测试进程内组装。
import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import {
  DiagAppender,
  attachDiagAppender,
  isDiagEventPayload,
  logFileNameFor,
  type AppenderDriver,
} from './appender.js'
import { DIAG_EVENT, type DiagEventPayload } from './diag.js'

const LOGS = join('X:', 'logs')

/** 内存文件系统驱动（append 计数、可注入失败）——键为 join 后的全路径 */
function fakeDriver() {
  const files = new Map<string, string>()
  let listDir = ''
  const driver: AppenderDriver & {
    failNextAppend: boolean
    failNextEnsureDir: boolean
  } = {
    failNextAppend: false,
    failNextEnsureDir: false,
    ensureDir: async (dir) => {
      listDir = dir
      if (driver.failNextEnsureDir) {
        driver.failNextEnsureDir = false
        throw new Error('EBUSY')
      }
    },
    append: async (file, data) => {
      if (driver.failNextAppend) {
        driver.failNextAppend = false
        throw new Error('EBUSY')
      }
      files.set(file, (files.get(file) ?? '') + data)
    },
    appendSync: (file, data) => {
      files.set(file, (files.get(file) ?? '') + data)
    },
    sizeOf: async (file) =>
      files.has(file) ? (files.get(file) as string).length : undefined,
    list: async () =>
      [...files.keys()].map((f) => f.split(/[\\/]/).pop() as string),
    truncate: async (file) => {
      files.set(file, '')
    },
    remove: async (file) => {
      files.delete(file)
    },
  }
  return { driver, files, dir: () => listDir }
}

const payload = (over: Partial<DiagEventPayload> = {}): DiagEventPayload => ({
  level: 'warn',
  process: 'child',
  event: 'forge-progress',
  message: 'skipped',
  ...over,
})

describe('DiagAppender', () => {
  it('级别门缺省 warn：info/debug 不落盘，warn/error 落盘；可选字段缺席省略', async () => {
    const { driver, files } = fakeDriver()
    const appender = new DiagAppender({
      dir: LOGS,
      driver,
      now: () => new Date('2026-12-10T10:00:00.000Z'),
    })
    appender.handleEvent(payload({ level: 'info', message: 'milestone' }))
    appender.handleEvent(payload({ level: 'debug' }))
    appender.handleEvent(payload({ sessionId: 's1' }))
    appender.handleEvent(
      payload({ level: 'error', message: 'boom', stack: 'Error: boom' }),
    )
    await appender.idle()
    const text =
      files.get(
        join(LOGS, logFileNameFor(new Date('2026-12-10T10:00:00.000Z'))),
      ) ?? ''
    const lines = text
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
    expect(lines.map((l: { message: string }) => l.message)).toEqual([
      'skipped',
      'boom',
    ])
    expect(lines[0]).toEqual({
      timestamp: '2026-12-10T10:00:00.000Z',
      level: 'warn',
      process: 'child',
      event: 'forge-progress',
      message: 'skipped',
      sessionId: 's1',
    })
    expect(lines[1].stack).toBe('Error: boom')
  })

  it('级别门运行期可下调：setMinLevel(info) 后 info 行落盘', async () => {
    const { driver, files } = fakeDriver()
    const appender = new DiagAppender({ dir: LOGS, driver })
    appender.setMinLevel('info')
    appender.handleEvent(payload({ level: 'info' }))
    await appender.idle()
    expect([...files.values()].join('')).toContain('"level":"info"')
  })

  it('载荷劣形（级别/事件名/消息非法定）丢弃并计 malformedDropped，不抛', async () => {
    const { driver, files } = fakeDriver()
    const appender = new DiagAppender({ dir: LOGS, driver })
    expect(() =>
      appender.handleEvent({ level: 'verbose', event: 'x', message: 'y' }),
    ).not.toThrow()
    appender.handleEvent(null)
    appender.handleEvent(payload({ event: 42 as unknown as string }))
    await appender.idle()
    expect(files.size).toBe(0)
    expect(appender.counters.malformedDropped).toBe(3)
    expect(isDiagEventPayload(payload())).toBe(true)
    expect(isDiagEventPayload({ level: 'warn' })).toBe(false)
  })

  it('队列上界：超界行丢弃并计 queueDropped，不反压', async () => {
    const { driver, files } = fakeDriver()
    const appender = new DiagAppender({ dir: LOGS, driver, maxQueue: 2 })
    for (let i = 0; i < 5; i += 1)
      appender.handleEvent(payload({ message: `m${i}` }))
    await appender.idle()
    expect([...files.values()].join('')).toContain('m0')
    expect([...files.values()].join('')).not.toContain('m4')
    expect(appender.counters.queueDropped).toBe(3)
  })

  it('磁盘写失败只计数不抛；目录创建失败后下一条重试成功', async () => {
    const { driver, files } = fakeDriver()
    driver.failNextEnsureDir = true
    const appender = new DiagAppender({ dir: LOGS, driver })
    appender.handleEvent(payload({ message: 'first' }))
    await appender.idle()
    expect(appender.counters.writeFailures).toBe(1)
    driver.failNextAppend = true
    appender.handleEvent(payload({ message: 'second' }))
    await appender.idle()
    expect(appender.counters.writeFailures).toBe(2)
    appender.handleEvent(payload({ message: 'third' }))
    await appender.idle()
    expect([...files.values()].join('')).toContain('third')
  })

  it('单文件超阈值截断后本行照常追加', async () => {
    const { driver, files } = fakeDriver()
    const appender = new DiagAppender({
      dir: LOGS,
      driver,
      maxFileBytes: 10,
    })
    appender.handleEvent(payload({ message: 'x'.repeat(200) }))
    await appender.idle()
    appender.handleEvent(payload({ message: 'after' }))
    await appender.idle()
    const text = [...files.values()].join('')
    expect(text.startsWith('{"timestamp"')).toBe(true)
    expect(text).toContain('after')
    expect(text.length).toBeLessThan(200)
  })

  it('留存清理：超过保留天数的旧文件被删，保留窗内与非 diag 形态不动', async () => {
    const { driver, files } = fakeDriver()
    files.set(join(LOGS, 'diag-20261201.jsonl'), 'old')
    files.set(join(LOGS, 'diag-20261209.jsonl'), 'recent')
    files.set(join(LOGS, 'other.jsonl'), 'keep')
    const appender = new DiagAppender({
      dir: LOGS,
      driver,
      retentionDays: 7,
      now: () => new Date('2026-12-10T10:00:00.000Z'),
    })
    appender.handleEvent(payload())
    await appender.idle()
    expect(files.has(join(LOGS, 'diag-20261201.jsonl'))).toBe(false)
    expect(files.has(join(LOGS, 'diag-20261209.jsonl'))).toBe(true)
    expect(files.has(join(LOGS, 'other.jsonl'))).toBe(true)
  })

  it('flushSync：队列残留同步落盘（不经 drain）', () => {
    const { driver, files } = fakeDriver()
    const appender = new DiagAppender({ dir: LOGS, driver })
    appender.handleEvent(payload({ message: 'synced' }))
    expect(appender.pendingCount).toBe(1)
    appender.flushSync()
    expect(appender.pendingCount).toBe(0)
    expect([...files.values()].join('')).toContain('synced')
  })
})

describe('attachDiagAppender', () => {
  it('以 DIAG_EVENT 挂订阅、经订阅回调落盘；dispose 先同步排空再注销，重复 dispose 无副作用', async () => {
    const { driver, files } = fakeDriver()
    const listeners = new Map<string, (payload: unknown) => void>()
    let unsubscribed = 0
    const on = (
      event: string,
      handler: (payload: unknown) => void,
    ): (() => unknown) => {
      listeners.set(event, handler)
      return () => {
        unsubscribed += 1
        listeners.delete(event)
      }
    }
    const attached = attachDiagAppender(on, { dir: LOGS, driver })
    expect([...listeners.keys()]).toEqual([DIAG_EVENT])
    const handler = listeners.get(DIAG_EVENT)
    expect(handler).toBeTypeOf('function')
    handler?.(payload({ message: 'via-subscription' }))
    expect(attached.appender.pendingCount).toBe(1)
    await attached.appender.idle()
    expect([...files.values()].join('')).toContain('via-subscription')
    handler?.(payload({ message: 'queued-at-dispose' }))
    attached.dispose()
    attached.dispose()
    expect(unsubscribed).toBe(1)
    expect([...files.values()].join('')).toContain('queued-at-dispose')
  })
})
