// agents / sessionController 可降级依赖缺席诊断留痕（依赖声明清账 spec——可降级依赖
// 缺席时留痕）：三处读取点缺席各发一条 warn 且 event 非空。
// ① host/index.ts registerRunDagTasksCommand 的 resolveAgent / enterAgent 现查缝；
// ② host/assembly/tool-family.ts 单装 agents 注册表现查（叙述通道 + 进度面同一读点）。
// 替身 ctx（reflect.get 恒 undefined + emit 捕获诊断面）驱动，断言诊断载荷 event 非空。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DIAG_EVENT, type DiagEventPayload } from '@dsh-forge/lib-api/diag'
import { createDiagEmitter, type HostCtxFace } from '../../host/faces.js'
import type { HostEventPayload, HostEventResult } from '../../host/faces.js'
import type { ForgeCommandResult } from '../../host/faces.js'
import { registerRunDagTasksCommand } from '../../host/index.js'
import {
  assembleTaskLoopServices,
  type TaskLoopAssembly,
} from '../../host/assembly/default-assembly.js'
import { assembleTaskLoopToolFamily } from '../../host/assembly/tool-family.js'
import { necessarySeamsStub } from '../support/assembly-ctx.js'
import type { RunDagTasksDeps } from '../../host/commands/run-dag-tasks.js'
import type { LoopDriver } from '../../host/loop/driver-face.js'

function captureEmit(
  payloads: DiagEventPayload[],
): (event: string, data: HostEventPayload) => HostEventResult {
  return (event, data) => {
    if (event === DIAG_EVENT) payloads.push(data as DiagEventPayload)
  }
}

/** 单条 warn 守卫收窄（替代非空断言 !——守卫失败即测试失败，不弱断言） */
function singleWarnOf(
  payloads: DiagEventPayload[],
  event: string,
): { event: string; message: string } {
  const warns = payloads.filter(
    (p): p is DiagEventPayload & { event: string } =>
      p.level === 'warn' && p.event === event,
  )
  if (warns.length !== 1)
    throw new Error(
      `expected exactly one warn event=${event}, got ${warns.length}`,
    )
  const only = warns.at(0)
  if (only === undefined) throw new Error('expected exactly one warn payload')
  return only
}

/** 装配注入缝守卫收窄（替代非空断言 !） */
function capturedDepsOf(): NonNullable<typeof handlerDepsCapture.deps> {
  const deps = handlerDepsCapture.deps
  if (deps === undefined)
    throw new Error('expected run-dag-tasks handler deps captured')
  return deps
}

/** 替身 ctx：get 缺席面 + inject commands 缝直通（指令注册替身） */
function stubCtx(
  payloads: DiagEventPayload[],
  ctxGet: (name: string) => HostEventResult = () => undefined,
): HostCtxFace {
  return {
    ...necessarySeamsStub(),
    emit: captureEmit(payloads),
    get: ctxGet,
    inject(_deps, cb) {
      cb({ commands: { register: () => () => {} } })
    },
  }
}

// ── run-dag-tasks handler 替身（捕获装配注入的 resolveAgent / enterAgent 现查缝——
// 被测物是 index.ts 闭包里的缺席分支，handler 本体不在测面）──
const handlerDepsCapture = vi.hoisted(() => ({
  deps: undefined as RunDagTasksDeps | undefined,
}))
vi.mock('../../host/commands/run-dag-tasks.js', async (importOriginal) => {
  const mod =
    await importOriginal<
      typeof import('../../host/commands/run-dag-tasks.js')
    >()
  return {
    ...mod,
    createRunDagTasksHandler: (deps: RunDagTasksDeps) => {
      handlerDepsCapture.deps = deps
      return async (): Promise<ForgeCommandResult> => ({ kind: 'success' })
    },
  }
})

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true })
})

describe('agents / sessionController 缺席诊断留痕（依赖声明清账）', () => {
  /** 注册 /run-dag-tasks 指令（经正式注册面——createRunDagTasksHandler 注入行被测） */
  function register(ctx: HostCtxFace): void {
    const diagEmit = createDiagEmitter(ctx.emit)
    registerRunDagTasksCommand(
      ctx,
      {} as TaskLoopAssembly,
      {} as LoopDriver,
      diagEmit,
      () => {},
    )
  }

  it('resolveAgent 缺席：恰一条 warn，event=task-loop-agents 非空', async () => {
    const payloads: DiagEventPayload[] = []
    register(stubCtx(payloads))
    expect(handlerDepsCapture.deps?.resolveAgent).toBeTypeOf('function')
    const resolveAgent = capturedDepsOf().resolveAgent
    if (resolveAgent === undefined)
      throw new Error('expected resolveAgent in captured deps')
    const resolved = await resolveAgent('owner-1')
    expect(resolved).toBeUndefined()
    const only = singleWarnOf(payloads, 'task-loop-agents')
    expect(only.event.length).toBeGreaterThan(0)
    expect(only.message.length).toBeGreaterThan(0)
  })

  it('enterAgent 缺席：恰一条 warn，event=task-loop-session-controller 非空', async () => {
    const payloads: DiagEventPayload[] = []
    register(stubCtx(payloads))
    expect(handlerDepsCapture.deps?.enterAgent).toBeTypeOf('function')
    const enterAgent = capturedDepsOf().enterAgent
    if (enterAgent === undefined)
      throw new Error('expected enterAgent in captured deps')
    const entered = await enterAgent('owner-1')
    expect(entered).toBeUndefined()
    const only = singleWarnOf(payloads, 'task-loop-session-controller')
    expect(only.event.length).toBeGreaterThan(0)
    expect(only.message.length).toBeGreaterThan(0)
  })

  it('agents 在场：resolveAgent 正常取活根，零缺席 warn（留痕只归缺席径）', async () => {
    const payloads: DiagEventPayload[] = []
    register(
      stubCtx(payloads, (name) =>
        name === 'agents' ? { get: () => 'agent-root' } : undefined,
      ),
    )
    const resolveAgent = capturedDepsOf().resolveAgent
    if (resolveAgent === undefined)
      throw new Error('expected resolveAgent in captured deps')
    const resolved = await resolveAgent('owner-1')
    expect(resolved).toBe('agent-root')
    expect(payloads.filter((p) => p.level === 'warn')).toHaveLength(0)
  })
})

describe('tool-family 单装 agents 现查缺席诊断留痕（依赖声明清账）', () => {
  /** 正式装配入口驱动（assembleTaskLoopServices + assembleTaskLoopToolFamily） */
  function assemble(
    ctx: HostCtxFace,
  ): ReturnType<typeof assembleTaskLoopToolFamily> {
    const home = mkdtempSync(join(tmpdir(), 'task-loop-agents-diag-'))
    dirs.push(home)
    const services = assembleTaskLoopServices({ home, dbFile: ':memory:' })
    if (services === undefined)
      throw new Error('expected task-loop services assembly')
    return assembleTaskLoopToolFamily({ services, ctx, diag: () => {} })
  }

  it('agents 注册表缺席：恰一条 warn，event=task-loop-agents 非空（叙述/进度同一读点单发）', () => {
    const payloads: DiagEventPayload[] = []
    const family = assemble({
      ...necessarySeamsStub(),
      emit: captureEmit(payloads),
    })
    try {
      const only = singleWarnOf(payloads, 'task-loop-agents')
      expect(only.event.length).toBeGreaterThan(0)
      expect(only.message.length).toBeGreaterThan(0)
    } finally {
      family.disposeLoop()
    }
  })

  it('agents 注册表在场：零 task-loop-agents warn（留痕只归缺席径）', () => {
    const payloads: DiagEventPayload[] = []
    const family = assemble({
      ...necessarySeamsStub(),
      emit: captureEmit(payloads),
      get: (name: string) =>
        name === 'agents' ? { get: () => undefined } : undefined,
    })
    try {
      expect(
        payloads.filter((p) => p.event === 'task-loop-agents'),
      ).toHaveLength(0)
    } finally {
      family.disposeLoop()
    }
  })
})
