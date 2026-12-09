// task-loop 目录键握手声明侧调用点行为特征钉（bug cbf848a4 声明段收敛重构前的行为
// 基线——重构为 lib 单点帮助函数后逐位不变；消费侧声明表监听归 dir-keys-handshake
// integration 与 index-assembly 既有覆盖，此处只钉声明侧）：
// ① 启动声明广播 + 自身 request 广播触发补发（声明侧弧 = 启动 declared + request
//    补发 declared 两条）；② 条目对象 = TASK_LOOP_DIR_ENTRIES 本体；③ 撤回只在
//    卸载函数真实执行时广播一次；④ [task-loop] 诊断前缀保留。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import taskLoopPlugin from '../../host/index.js'
import { TASK_LOOP_DIR_ENTRIES } from '../../host/forge-dir-entries.js'

// worker spawn 替身（模块级 mock——进程外装配面；防装配链拉真 spawn）
vi.mock('../../host/spawn/in-process-driver.js', () => ({
  createInProcessDriverSpawn: () => async () => ({
    workerSessionId: 'worker-1',
    result: Promise.resolve({
      stopReason: 'end_turn' as const,
      output: 'done',
    }),
    dispose: async () => {},
  }),
}))

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true })
})

function tmpHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'task-loop-dk-declare-'))
  dirs.push(dir)
  return dir
}

/** 结构化 ctx 桩（index-assembly stubCtx 同型收窄——dirKeys 声明侧只需要
 *  reflect/on/emit/serial/plugin/inject 面；emitted 记录广播、listeners 暴露触发面） */
function stubCtx(): {
  ctx: Record<string, unknown>
  emitted: { event: string; payload: unknown }[]
  listeners: Record<string, ((payload: unknown) => unknown)[]>
} {
  const services: Record<string, unknown> = {}
  const listeners: Record<string, ((payload: unknown) => unknown)[]> = {}
  const emitted: { event: string; payload: unknown }[] = []
  const pending: Array<{ cb: (scope: Record<string, unknown>) => void }> = []
  const ctx: Record<string, unknown> = {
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
    on(event: string, handler: (payload: unknown) => unknown) {
      const list = listeners[event] ?? []
      list.push(handler)
      listeners[event] = list
      return () => {}
    },
    emit(event: string, payload: unknown) {
      emitted.push({ event, payload })
      return undefined
    },
    serial() {
      return Promise.resolve(undefined)
    },
    plugin() {},
    // 必要依赖硬声明替身缝（依赖声明清账——bare 回落径已退役）
    systemPrompt: { section: () => [] },
    sessionProjections: { register: () => undefined },
    tools: { register: () => () => {} },
    inject(
      _deps: readonly string[],
      cb: (scope: Record<string, unknown>) => void,
    ) {
      pending.push({ cb })
      return () => {}
    },
  }
  return { ctx, emitted, listeners }
}

const declaredOf = (
  emitted: readonly { event: string; payload: unknown }[],
): { event: string; payload: unknown }[] =>
  emitted.filter((e) => e.event === 'forge/dir-keys-declared')

describe('task-loop 目录键握手声明侧调用点行为（cbf848a4 特征钉）', () => {
  it('启动声明广播 + 自身 request 触发补发（两条 declared）→ 卸载 withdrawn 一次（declarer/条目/[task-loop] 前缀不变）', () => {
    const { ctx, emitted, listeners } = stubCtx()
    const lines: Array<{ line: string; level?: string }> = []
    const dispose = taskLoopPlugin(
      ctx as never,
      {
        home: tmpHome(),
        dbFile: ':memory:',
        diag: (line: string, level?: 'info' | 'warn' | 'error') =>
          lines.push({ line, level }),
      } as never,
    )
    // ① 声明侧弧：启动 declared（声明广播，桩 emit 不派发监听——补发见下方手动触发）
    const declared = declaredOf(emitted)
    expect(declared.length).toBe(1)
    const declaredPayload = declared.at(0)
    if (declaredPayload === undefined)
      throw new Error('expected exactly one declared event')
    const payload = declaredPayload.payload as {
      declarer: string
      entries: Record<string, unknown>
    }
    expect(payload.declarer).toBe('@dsh-forge/task-loop')
    expect(payload.entries).toBe(TASK_LOOP_DIR_ENTRIES) // 同一登记对象本体
    // 消费侧启动请求广播在声明段内（两序收敛的机械保证）
    expect(emitted.some((e) => e.event === 'forge/dir-keys-request')).toBe(true)
    // ② request 补发监听已挂（消费方后装顺序收敛径）——触发后幂等重发声明
    const requestHandlers = listeners['forge/dir-keys-request'] ?? []
    expect(requestHandlers.length).toBeGreaterThan(0)
    for (const h of requestHandlers) h({})
    const redeclared = declaredOf(emitted)
    expect(redeclared.length).toBe(2)
    const secondDeclared = redeclared.at(1)
    if (secondDeclared === undefined)
      throw new Error('expected exactly two declared events')
    expect((secondDeclared.payload as { declarer: string }).declarer).toBe(
      '@dsh-forge/task-loop',
    )
    // ④ 诊断前缀保留：声明完成 info 带 [task-loop] 前缀
    expect(
      lines.some(
        (l) =>
          l.level === 'info' &&
          l.line.startsWith('[task-loop] ') &&
          l.line.includes('目录键声明广播完成'),
      ),
    ).toBe(true)
    // ③ 撤回只在卸载函数真实执行时广播一次
    expect(emitted.some((e) => e.event === 'forge/dir-keys-withdrawn')).toBe(
      false,
    )
    dispose()
    const withdrawn = emitted.filter(
      (e) => e.event === 'forge/dir-keys-withdrawn',
    )
    expect(withdrawn.length).toBe(1)
    const withdrawnPayload = withdrawn.at(0)
    if (withdrawnPayload === undefined)
      throw new Error('expected exactly one withdrawn event')
    expect((withdrawnPayload.payload as { declarer: string }).declarer).toBe(
      '@dsh-forge/task-loop',
    )
  })
})
