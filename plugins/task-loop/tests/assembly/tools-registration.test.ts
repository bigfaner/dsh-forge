// 单装形态 host 半工具族注册缝（bug a033636f——fix-8）：host apply 期经官方 ctx.tools.register
// 全工具面注册（13 员：add_tasks + 6 任务动词 + requeue_task 修订重排 + review_task_ac 主会话复核 + impl_checkpoint 双员 + dispatch/stop——
// task-tools-card-query：add_task 与 batch_add_tasks 合并为 add_tasks；
// task-tools-transition：新增 transition_task 工具面，pause_task/unblock_task 退役），
// unmount 撤回；tools/systemPrompt/sessionProjections 为必要依赖硬声明（cordis inject
// 保证在场），夹具须以替身缝装配（依赖声明清账——bare 回落径已退役）。
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  SPEC_TIERS_QUERY_EVENT,
  type SpecTiersQueryResult,
} from '@dsh-forge/lib-api/plugin-events'
import type { CommandDefinition } from '@deepseek-ai/dsh-commands'
import type { HostEventPayload } from '../../host/faces.js'
import type { SessionProjectionsFace } from '../../host/schedule/projection.js'
import taskLoopPlugin from '../../host/index.js'
import {
  agentStubOf,
  commandInvocationOf,
  createAssemblyCtx,
} from '../support/assembly-ctx.js'
import type { AssemblyCtxHandle } from '../support/assembly-ctx.js'

/** emit/serial/ask 载荷面（HostEventPayload 别名——广播与问询记录共用） */
type AssemblyEmittedData = HostEventPayload

/** 期望注册名面（snake_case 单源——与既有 tool 定义 TOOL 常量一致） */
const EXPECTED_TOOL_NAMES = [
  'add_tasks',
  'submit_task',
  'review_task_ac',
  'query_task',
  'update_task',
  'list_tasks',
  'task_stats',
  'transition_task',
  'requeue_task',
  'dispatch_task',
  'stop_task_loop',
  'record_impl_checkpoint',
  'query_impl_checkpoints',
] as const

function config(home: string): { home: string; dbFile: string } {
  return { home, dbFile: ':memory:' }
}

let home: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'task-loop-tools-'))
})

describe('host apply 期官方 tools 缝工具族注册（bug a033636f）', () => {
  it('ctx.tools.register 在场：恰注册 13 员（名单逐一对账）且 unmount 全撤回', () => {
    const h = createAssemblyCtx()
    const dispose = taskLoopPlugin(h.ctx, config(home))
    expect(h.tools.map((t) => t.name)).toEqual([...EXPECTED_TOOL_NAMES])
    dispose()
    expect(h.toolsDisposed().every((d) => d)).toBe(true)
  })

  it('域服务键零 provide（M2 任务 8——forgeTasks/forgeCheckpoints 具名服务退役，注册缝与 namespace 注册共存互不干扰）', () => {
    const h = createAssemblyCtx()
    taskLoopPlugin(h.ctx, config(home))
    expect(h.services.has('forgeTasks')).toBe(false) // M2 任务 8：在场判据改在场问询事件
    expect(h.services.has('forgeCheckpoints')).toBe(false) // M2：服务键删除，域服务本体保留
  })
})

describe('/stop-dag-tasks 与 /forge-schedule 指令注册（官方 ctx.commands.register 正门）', () => {
  /** 具名指令定义守卫收窄（替代非空断言 !——守卫失败即测试失败） */
  function defOf(defs: CommandDefinition[], name: string): CommandDefinition {
    const def = defs.find((d) => d.name === name)
    if (def === undefined) throw new Error(`expected command def: ${name}`)
    return def
  }
  function fakeCtx(defer = false): { h: AssemblyCtxHandle } {
    return { h: createAssemblyCtx(defer ? { deferInjects: true } : {}) }
  }

  it('commands 在场：注册 /run-dag-tasks、/stop-dag-tasks 与 /forge-schedule，unmount 撤回', async () => {
    const { h } = fakeCtx()
    const defs = h.commands
    const dispose = taskLoopPlugin(h.ctx, config(home))
    expect(defs.map((d) => d.name)).toEqual([
      'stop-dag-tasks',
      'run-dag-tasks',
      'forge-schedule',
    ])
    expect(defOf(defs, 'run-dag-tasks').input?.hint).toBe('[<slug>]')
    const firstDef = defs.at(0)
    if (firstDef === undefined)
      throw new Error('expected first command def registered')
    expect(
      await firstDef.handler(
        commandInvocationOf({ agent: agentStubOf({ id: 's1' }) }),
      ),
    ).toEqual({ kind: 'success', text: '本会话没有派发任务' })
    // /forge-schedule 空输入已接问询缝：bare ctx（sessionProjections 缺席）= 建链拒绝门缝缺席 error
    const thirdDef = defs.at(2)
    if (thirdDef === undefined)
      throw new Error('expected third command def registered')
    const degraded = await thirdDef.handler(
      commandInvocationOf({ agent: agentStubOf({ id: 's1' }), rawInput: '' }),
    )
    expect(degraded.kind).toBe('error')
    dispose()
    expect(h.commandsDisposed()).toEqual([true, true, true])
  })

  it('add/remove 读缝接线冒烟（bare ctx 无 sessionProjections）：缝缺席回执报错、零事件（spec 测试落点表）', async () => {
    // 投影句柄是 host/index 模块级变量，已被前序用例的注册预置——重置模块注册表后
    // 动态重取插件模块，取得句柄未就绪的真 bare 态（缝缺席径确定可达）
    vi.resetModules()
    const { default: freshTaskLoopPlugin } = await import('../../host/index.js')
    const h = createAssemblyCtx()
    delete (h.ctx as { sessionProjections?: SessionProjectionsFace })
      .sessionProjections
    freshTaskLoopPlugin(h.ctx, config(home))
    await new Promise((resolve) => setTimeout(resolve, 0))
    const handler = defOf(h.commands, 'forge-schedule').handler
    const appends: { type: string; data: AssemblyEmittedData }[] = []
    const agent = agentStubOf({
      id: 's1',
      cwd: join(home, 'plain-cwd'),
      append: (type, data) => void appends.push({ type, data }),
    })
    // add：读缝缺席 = 节点追加失败 error 回执，不问询不写事件
    const addResult = await handler(
      commandInvocationOf({ agent, rawInput: 'add' }),
    )
    expect(addResult.kind).toBe('error')
    expect(addResult.text).toContain('追加')
    // remove：读缝缺席 = 节点移除失败 error 回执，不问询不写事件
    const removeResult = await handler(
      commandInvocationOf({ agent, rawInput: 'remove' }),
    )
    expect(removeResult.kind).toBe('error')
    expect(removeResult.text).toContain('移除')
    expect(appends).toHaveLength(0)
  })

  it('/run-dag-tasks 带参直通（RED 锚——指令注册缺失定罪）：未知 slug 错误回执非静默 undefined', async () => {
    const { h } = fakeCtx()
    taskLoopPlugin(h.ctx, config(home))
    const runDagHandler = defOf(h.commands, 'run-dag-tasks').handler
    const result = await runDagHandler(
      commandInvocationOf({
        agent: agentStubOf({
          id: 's1',
          cwd: join(home, 'plain-cwd'),
        }),
        rawInput: 'no-such-container',
      }),
    )
    // 注册面在场的直接证据：handler 被指令面驱动并产出结构化回执（官方 commands.execute 对
    // 未注册指令 = admission miss 静默 undefined——命令 200 ok 但零回执零循环，c743c906）
    expect(result).toBeDefined()
    expect(result.kind).toBe('error')
    expect(result.text).toContain('没有找到任务源')
  })

  it('commands 后到（inject 迟到激活）：补注册', () => {
    const { h } = fakeCtx(true)
    taskLoopPlugin(h.ctx, config(home))
    expect(h.commands).toHaveLength(0)
    h.activateInjects({ commands: h.commandsFace })
    expect(h.commands.map((d) => d.name)).toEqual([
      'stop-dag-tasks',
      'run-dag-tasks',
      'forge-schedule',
    ])
  })

  it('ctx.inject 缝缺席：零注册 + warn 留痕不抛', () => {
    const h = createAssemblyCtx({ noInject: true })
    const lines: string[] = []
    expect(() =>
      taskLoopPlugin(h.ctx, {
        ...config(home),
        diag: (l: string) => lines.push(l),
      }),
    ).not.toThrow()
    expect(
      lines.some(
        (l) => l.startsWith('[task-loop]') && l.includes('ctx.inject'),
      ),
    ).toBe(true)
  })

  it('问询接线（forge-schedule-command/6）：/forge-schedule 空输入经 ctx.serial 的 forge/spec-list-query / forge/spec-anchor-query 发起多选问询，未选零事件', async () => {
    // 提问通道替身（官方 userQuestions.ask 同语义切片——记录请求、回传受控多选答案）
    const asks: AssemblyEmittedData[] = []
    let answer: { answers: { id: string; selected: string[] }[] } | undefined =
      undefined
    const askFace = {
      ask: async (request: AssemblyEmittedData) => {
        asks.push(request)
        return answer
      },
    }
    // serial 查询替身（cordis serial 同形——记录 (event, payload)，spec 清单/锚点按事件名应答）
    const serialCalls: Array<{
      event: string
      payload: AssemblyEmittedData
    }> = []
    const h = createAssemblyCtx({
      get: (name) => (name === 'userQuestions' ? askFace : undefined),
      respond: (event, payload) => {
        serialCalls.push({ event, payload })
        if (event === 'forge/spec-list-query')
          return [{ slug: 'a', status: 'approved' }]
        if (event === 'forge/spec-anchor-query')
          return {
            specStatus: 'approved',
            milestone: { seq: 1, roadmapTitle: 'R' },
            enteredAt: '2026-01-01T00:00:00.000Z',
          }
        return undefined
      },
    })
    taskLoopPlugin(h.ctx, config(home))
    // 投影注册为 fire-and-forget（句柄经微任务承载）——先排空微任务再驱动 handler
    await new Promise((resolve) => setTimeout(resolve, 0))
    const handler = defOf(h.commands, 'forge-schedule').handler
    const appends: { type: string; data: AssemblyEmittedData }[] = []
    const steered: AssemblyEmittedData[] = []
    const agent = agentStubOf({
      id: 's1',
      cwd: join(home, 'plain-cwd'),
      append: (type, data) => void appends.push({ type, data }),
      steer: (m) => void steered.push(m),
    })
    // 未选择任何选项：问询已发起（multiSelect 透传）但零建链、零事件、零 steer，回执未编排
    answer = { answers: [] }
    const noneResult = await handler(
      commandInvocationOf({ agent, rawInput: '' }),
    )
    // spec 清单经 serial 事件现查（M1 拆线——不再读 forgeSpecs 服务键）
    expect(serialCalls.some((c) => c.event === 'forge/spec-list-query')).toBe(
      true,
    )
    expect(asks).toHaveLength(1)
    expect(
      (asks[0] as { questions: { multiSelect?: boolean }[] }).questions[0]
        ?.multiSelect,
    ).toBe(true)
    expect(noneResult.kind).toBe('success')
    expect(noneResult.text).toContain('未编排')
    expect(appends).toHaveLength(0)
    expect(steered).toHaveLength(0)
    // 选中后：写 created 事件 + steer 接力消息
    asks.length = 0
    answer = {
      answers: [{ id: 'forge-schedule-spec-selection', selected: ['a'] }],
    }
    const selectedResult = await handler(
      commandInvocationOf({ agent, rawInput: '' }),
    )
    expect(selectedResult.kind).toBe('success')
    expect(appends).toHaveLength(1)
    expect((appends[0] as { type: string }).type).toBe('forge/schedule')
    expect(
      (appends[0] as { data: { action: string; slugs: string[] } }).data.action,
    ).toBe('created')
    expect((appends[0] as { data: { slugs: string[] } }).data.slugs).toEqual([
      'a',
    ])
    expect(steered).toHaveLength(1)
  })

  it('问询通道缺席（ctx.reflect 无 userQuestions）：error 回执、零事件零问询', async () => {
    const h = createAssemblyCtx({
      respond: (event) => {
        if (event === 'forge/spec-list-query')
          return [{ slug: 'a', status: 'approved' }]
        if (event === 'forge/spec-anchor-query')
          return {
            specStatus: 'approved',
            milestone: { seq: 1, roadmapTitle: 'R' },
            enteredAt: '2026-01-01T00:00:00.000Z',
          }
        return undefined
      },
    })
    taskLoopPlugin(h.ctx, config(home))
    await new Promise((resolve) => setTimeout(resolve, 0))
    const handler = defOf(h.commands, 'forge-schedule').handler
    const appends: { type: string; data: AssemblyEmittedData }[] = []
    const result = await handler(
      commandInvocationOf({
        agent: agentStubOf({
          id: 's1',
          cwd: join(home, 'plain-cwd'),
          append: (type, data) => void appends.push({ type, data }),
        }),
        rawInput: '',
      }),
    )
    expect(result.kind).toBe('error')
    expect(result.text).toContain('提问通道')
    expect(appends).toHaveLength(0)
  })
})

describe('spec 开工服务窄面退役（plugin-interaction-contract M1——装配锚改事件断言）', () => {
  // forge/loop-started、forge/task-settled 两个发射缝与 forge/task-settlements-query
  // 监听缝的真实 Context 装配锚在本目录 forge-event-seams.test.ts——旧「ctx.reflect
  // forgeSpecs.startSpec 透传写交接事件」服务键断言随拆线退役（写入方已迁 spec 侧）。
})

describe('add_tasks specTiersEmit 装配锚（bug 666fb676——tool-family 注入 ctx.serial）', () => {
  const GATE_TASK = {
    slug: 'gate-anchor',
    tasks: [
      {
        local_id: '1',
        title: 'A',
        expert: 'feature-builder',
        tiers: ['ui'],
        acceptance_criteria: ['验收判据'],
      },
    ],
  }

  it('ctx.serial 在场：装配后 add_tasks deps 带 specTiersEmit——档位越界被 ERR_TIERS_OUTSIDE_SPEC 拒写（拆掉 tool-family 注入本用例即红）', async () => {
    const { assembleTaskLoopServices } = await import(
      '../../host/assembly/default-assembly.js'
    )
    const { assembleTaskLoopToolFamily } = await import(
      '../../host/assembly/tool-family.js'
    )
    const workspace = mkdtempSync(join(tmpdir(), 'task-loop-gate-asm-'))
    const services = assembleTaskLoopServices({
      home: workspace,
      dbFile: ':memory:',
    })
    if (services === undefined)
      throw new Error('expected task-loop services assembly')
    const serialCalls: Array<{ event: string; payload: AssemblyEmittedData }> =
      []
    // cordis serial 同形替身：异步串行派发、返回首个非空应答（异步 Promise 形——bug e7a96eb6 面）
    const h = createAssemblyCtx({
      respond: (event, payload) => {
        serialCalls.push({ event, payload })
        return Promise.resolve(
          event === SPEC_TIERS_QUERY_EVENT
            ? ({ tiers: ['function'] } satisfies SpecTiersQueryResult)
            : undefined,
        )
      },
    })
    const family = assembleTaskLoopToolFamily({
      services,
      ctx: h.ctx,
      diag: () => {},
    })
    try {
      const addTasks = family.tools.find((t) => t.name === 'add_tasks')
      if (addTasks === undefined)
        throw new Error('expected add_tasks tool registered')
      const exec = {
        agent: { session: { id: 'owner-1', header: { cwd: workspace } } },
      }
      const out = (await addTasks.execute(
        structuredClone(GATE_TASK),
        exec,
      )) as {
        ok: boolean
        errors?: { code: string }[]
      }
      // 子集门经 serial 现查（specTiersEmit 在场的直接证据）；M2 后 serial 缝同时承载
      // forge/expert-profile-query 专家档案查询（按事件名分别对账，不总长计数）
      expect(
        serialCalls.filter((c) => c.event === SPEC_TIERS_QUERY_EVENT),
      ).toHaveLength(1)
      expect(out.ok).toBe(false)
      expect(out.errors).toEqual([
        expect.objectContaining({ code: 'ERR_TIERS_OUTSIDE_SPEC' }),
      ])
    } finally {
      family.disposeLoop()
      services.dispose()
    }
  })

  it('ctx.serial 缺席：不注入 + warn 诊断留痕（不静默降级）', async () => {
    const { assembleTaskLoopServices } = await import(
      '../../host/assembly/default-assembly.js'
    )
    const { assembleTaskLoopToolFamily } = await import(
      '../../host/assembly/tool-family.js'
    )
    const workspace = mkdtempSync(join(tmpdir(), 'task-loop-gate-absent-'))
    const services = assembleTaskLoopServices({
      home: workspace,
      dbFile: ':memory:',
    })
    if (services === undefined)
      throw new Error('expected task-loop services assembly')
    const diagLines: string[] = []
    const h = createAssemblyCtx({ noSerial: true }) // 无 serial
    const family = assembleTaskLoopToolFamily({
      services,
      ctx: h.ctx,
      diag: (l, level) => diagLines.push(`${level}: ${l}`),
    })
    try {
      const absentAddTasks = family.tools.find((t) => t.name === 'add_tasks')
      if (absentAddTasks === undefined)
        throw new Error('expected add_tasks tool registered')
      const exec = {
        agent: { session: { id: 'owner-1', header: { cwd: workspace } } },
      }
      const out = (await absentAddTasks.execute(
        structuredClone(GATE_TASK),
        exec,
      )) as { ok: boolean }
      expect(out.ok).toBe(true) // 缺席 = 子集门降级不拦（行为零变化）
      expect(
        diagLines.some(
          (l) =>
            l.startsWith('warn:') &&
            l.includes('ctx.serial') &&
            l.includes('specTiersEmit'),
        ),
      ).toBe(true)
    } finally {
      family.disposeLoop()
      services.dispose()
    }
  })
})
