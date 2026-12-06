// 单装形态 host 半工具族注册缝（bug a033636f——fix-8）：host apply 期经官方 ctx.tools.register
// 全工具面注册（13 员：add_tasks + 6 任务动词 + requeue_task 修订重排 + review_task_ac 主会话复核 + impl_checkpoint 双员 + dispatch/stop——
// task-tools-card-query：add_task 与 batch_add_tasks 合并为 add_tasks；
// task-tools-transition：新增 transition_task 工具面，pause_task/unblock_task 退役），
// unmount 撤回；官方 tools 缝缺席 = 零注册 + 诊断留痕（不抛、不阻载——降级诚实）。
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import taskLoopPlugin from '../../host/index.js'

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

type RegisteredTool = { readonly name: string }
type Registered = {
  readonly tools: RegisteredTool[]
  readonly disposed: boolean[]
}

function fakeCtxWithTools(): {
  ctx: Record<string, unknown>
  registered: Registered
} {
  const tools: RegisteredTool[] = []
  const disposed: boolean[] = []
  const provided: string[] = []
  const ctx: Record<string, unknown> = {
    reflect: {
      provide: (name: string) => {
        provided.push(name)
      },
      get: () => undefined,
    },
    emit: () => {},
    tools: {
      register: (definition: RegisteredTool) => {
        tools.push(definition)
        disposed.push(false)
        return () => {
          disposed[tools.indexOf(definition)] = true
        }
      },
    },
  }
  return {
    ctx,
    registered: {
      get tools() {
        return tools
      },
      get disposed() {
        return disposed
      },
    } as unknown as Registered,
  }
}

function config(home: string): { home: string; dbFile: string } {
  return { home, dbFile: ':memory:' }
}

let home: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'task-loop-tools-'))
})

describe('host apply 期官方 tools 缝工具族注册（bug a033636f）', () => {
  it('ctx.tools.register 在场：恰注册 13 员（名单逐一对账）且 unmount 全撤回', () => {
    const { ctx, registered } = fakeCtxWithTools()
    const dispose = taskLoopPlugin(ctx, config(home))
    expect(registered.tools.map((t) => t.name)).toEqual([
      ...EXPECTED_TOOL_NAMES,
    ])
    dispose()
    expect(registered.disposed.every((d) => d)).toBe(true)
  })

  it('域服务照常 provide（注册缝与 namespace 注册共存互不干扰）', () => {
    const { ctx } = fakeCtxWithTools()
    const provided: string[] = []
    ;(ctx.reflect as { provide: (n: string) => void }).provide = (n: string) =>
      provided.push(n)
    taskLoopPlugin(ctx, config(home))
    expect(provided).toContain('forgeTasks')
    expect(provided).toContain('forgeCheckpoints')
  })
})

describe('/stop-dag-tasks 与 /forge-schedule 指令注册（官方 ctx.commands.register 正门）', () => {
  type CommandDef = {
    name: string
    handler: (invocation: unknown) => Promise<unknown>
  }
  function fakeCtx(commands: unknown, defer = false) {
    const { ctx, registered } = fakeCtxWithTools()
    const defs: CommandDef[] = []
    const disposed: boolean[] = []
    let pending: ((scope: Record<string, unknown>) => void)[] = []
    const commandsFace = {
      // 照官方 CommandRuntime.register：方法体读 this——脱钩调用（拆下再调）即抛
      layers: {},
      register(this: unknown, def: CommandDef) {
        if ((this as { layers?: unknown } | undefined)?.layers === undefined) {
          throw new TypeError(
            "Cannot read properties of undefined (reading 'layers')",
          )
        }
        defs.push(def)
        disposed.push(false)
        return () => {
          disposed[defs.indexOf(def)] = true
        }
      },
    }
    ;(ctx as Record<string, unknown>).inject = (
      _deps: readonly string[],
      cb: (scope: Record<string, unknown>) => void,
    ) => {
      // 多个 inject 消费者并存（每条指令注册各 inject 一次）——延迟激活逐一补回调
      if (defer) pending = [...pending, cb]
      else cb({ commands: commandsFace })
    }
    // sessionProjections 注册缝替身（官方缝同语义切片——register 即回就绪句柄；
    // 缺席时建链拒绝门以缝缺席回执报错——forge-schedule-command/7，问询接线用例需缝在场）
    ;(ctx as Record<string, unknown>).sessionProjections = {
      // 状态形状含 done（state v2——add/remove 读缝消费链内清单与收口清单）
      register: async () => ({
        stateOf: () => ({ chainId: null, slugs: [], done: [], open: false }),
      }),
    }
    return {
      ctx,
      registered,
      defs,
      get disposed() {
        return disposed
      },
      get commandsFace() {
        return commandsFace
      },
      activate: () => pending.forEach((cb) => cb({ commands: commandsFace })),
    }
  }

  it('commands 在场：注册 /run-dag-tasks、/stop-dag-tasks 与 /forge-schedule，unmount 撤回', async () => {
    const { ctx, defs, disposed } = fakeCtx(undefined)
    const dispose = taskLoopPlugin(ctx, config(home))
    expect(defs.map((d) => d.name)).toEqual([
      'stop-dag-tasks',
      'run-dag-tasks',
      'forge-schedule',
    ])
    expect(
      (
        defs.find((d) => d.name === 'run-dag-tasks') as
          | { input?: { hint?: string } }
          | undefined
      )?.input?.hint,
    ).toBe('[<slug>]')
    expect(
      await defs[0]!.handler({ agent: { session: { id: 's1' } } }),
    ).toEqual({ kind: 'success', text: '本会话没有派发任务' })
    // /forge-schedule 空输入已接问询缝：bare ctx（sessionProjections 缺席）= 建链拒绝门缝缺席 error
    const degraded = await defs[2]!.handler({
      agent: { session: { id: 's1' } },
      rawInput: '',
    })
    expect((degraded as { kind: string }).kind).toBe('error')
    dispose()
    expect(disposed).toEqual([true, true, true])
  })

  it('add/remove 读缝接线冒烟（bare ctx 无 sessionProjections）：缝缺席回执报错、零事件（spec 测试落点表）', async () => {
    // 投影句柄是 host/index 模块级变量，已被前序用例的注册预置——重置模块注册表后
    // 动态重取插件模块，取得句柄未就绪的真 bare 态（缝缺席径确定可达）
    vi.resetModules()
    const { default: freshTaskLoopPlugin } = await import('../../host/index.js')
    const { ctx, defs } = fakeCtx(undefined)
    delete (ctx as Record<string, unknown>).sessionProjections
    freshTaskLoopPlugin(ctx, config(home))
    await new Promise((resolve) => setTimeout(resolve, 0))
    const handler = defs.find((d) => d.name === 'forge-schedule')!.handler
    const appends: { type: string; data: unknown }[] = []
    const agent = {
      session: {
        id: 's1',
        header: { cwd: join(home, 'plain-cwd') },
        append: (t: string, d: unknown) =>
          void appends.push({ type: t, data: d }),
      },
    }
    // add：读缝缺席 = 节点追加失败 error 回执，不问询不写事件
    const addResult = (await handler({ agent, rawInput: 'add' })) as {
      kind: string
      text: string
    }
    expect(addResult.kind).toBe('error')
    expect(addResult.text).toContain('追加')
    // remove：读缝缺席 = 节点移除失败 error 回执，不问询不写事件
    const removeResult = (await handler({ agent, rawInput: 'remove' })) as {
      kind: string
      text: string
    }
    expect(removeResult.kind).toBe('error')
    expect(removeResult.text).toContain('移除')
    expect(appends).toHaveLength(0)
  })

  it('/run-dag-tasks 带参直通（RED 锚——指令注册缺失定罪）：未知 slug 错误回执非静默 undefined', async () => {
    const { ctx, defs } = fakeCtx(undefined)
    taskLoopPlugin(ctx, config(home))
    const handler = defs.find((d) => d.name === 'run-dag-tasks')!.handler
    const result = (await handler({
      agent: {
        session: { id: 's1', header: { cwd: join(home, 'plain-cwd') } },
      },
      rawInput: 'no-such-container',
    })) as { kind: string; text: string }
    // 注册面在场的直接证据：handler 被指令面驱动并产出结构化回执（官方 commands.execute 对
    // 未注册指令 = admission miss 静默 undefined——命令 200 ok 但零回执零循环，c743c906）
    expect(result).toBeDefined()
    expect(result.kind).toBe('error')
    expect(result.text).toContain('没有找到任务源')
  })

  it('commands 后到（inject 迟到激活）：补注册', () => {
    const { ctx, activate, defs } = fakeCtx(undefined, true)
    taskLoopPlugin(ctx, config(home))
    expect(defs).toHaveLength(0)
    activate()
    expect(defs.map((d) => d.name)).toEqual([
      'stop-dag-tasks',
      'run-dag-tasks',
      'forge-schedule',
    ])
  })

  it('ctx.inject 缝缺席：零注册 + warn 留痕不抛', () => {
    const { ctx } = fakeCtxWithTools()
    const lines: string[] = []
    expect(() =>
      taskLoopPlugin(ctx, {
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

  it('问询接线（forge-schedule-command/6）：/forge-schedule 空输入经 ctx.reflect 现查的 forgeSpecs/提问通道发起多选问询，未选零事件', async () => {
    const { ctx, defs } = fakeCtx(undefined)
    // 提问通道替身（官方 userQuestions.ask 同语义切片——记录请求、回传受控多选答案）
    const asks: unknown[] = []
    let answer: { answers: { id: string; selected: string[] }[] } | undefined =
      undefined
    const askFace = {
      ask: async (request: unknown) => {
        asks.push(request)
        return answer
      },
    }
    const forgeSpecs = {
      listSpecs: () => [{ slug: 'a' }],
      getSpecAnchor: () => undefined,
    }
    ;(ctx.reflect as Record<string, unknown>).get = (name: string) =>
      name === 'forgeSpecs'
        ? forgeSpecs
        : name === 'userQuestions'
          ? askFace
          : undefined
    taskLoopPlugin(ctx, config(home))
    // 投影注册为 fire-and-forget（句柄经微任务承载）——先排空微任务再驱动 handler
    await new Promise((resolve) => setTimeout(resolve, 0))
    const handler = defs.find((d) => d.name === 'forge-schedule')!.handler
    const appends: { type: string; data: unknown }[] = []
    const steered: unknown[] = []
    const agent = {
      session: {
        id: 's1',
        header: { cwd: join(home, 'plain-cwd') },
        append: (type: string, data: unknown) =>
          void appends.push({ type, data }),
      },
      steer: (m: unknown) => void steered.push(m),
    }
    // 未选择任何选项：问询已发起（multiSelect 透传）但零建链、零事件、零 steer，回执未编排
    answer = { answers: [] }
    const noneResult = (await handler({ agent, rawInput: '' })) as {
      kind: string
      text: string
    }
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
    const selectedResult = (await handler({ agent, rawInput: '' })) as {
      kind: string
      text: string
    }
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
    const { ctx, defs } = fakeCtx(undefined)
    const forgeSpecs = {
      listSpecs: () => [{ slug: 'a' }],
      getSpecAnchor: () => undefined,
    }
    ;(ctx.reflect as Record<string, unknown>).get = (name: string) =>
      name === 'forgeSpecs' ? forgeSpecs : undefined
    taskLoopPlugin(ctx, config(home))
    await new Promise((resolve) => setTimeout(resolve, 0))
    const handler = defs.find((d) => d.name === 'forge-schedule')!.handler
    const appends: { type: string; data: unknown }[] = []
    const result = (await handler({
      agent: {
        session: {
          id: 's1',
          header: { cwd: join(home, 'plain-cwd') },
          append: (t: string, d: unknown) =>
            void appends.push({ type: t, data: d }),
        },
      },
      rawInput: '',
    })) as { kind: string; text: string }
    expect(result.kind).toBe('error')
    expect(result.text).toContain('提问通道')
    expect(appends).toHaveLength(0)
  })
})

describe('spec 开工服务窄面带返回类型 → add_tasks 写交接事件（spec-stage-handoff 装配锚）', () => {
  it("ctx.reflect forgeSpecs.startSpec 的返回值经窄面透传：确实流转即向当前会话写 'forge/spec-handoff'", async () => {
    const { assembleTaskLoopServices } = await import(
      '../../host/assembly/default-assembly.js'
    )
    const { assembleTaskLoopToolFamily } = await import(
      '../../host/assembly/tool-family.js'
    )
    const workspace = mkdtempSync(join(tmpdir(), 'task-loop-handoff-asm-'))
    const services = assembleTaskLoopServices({
      home: workspace,
      dbFile: ':memory:',
    })!
    const appended: { type: string; data: unknown }[] = []
    // 方法体读 this：窄面须带接收者调用（拆下方法再调即 this 为 undefined，TypeError 被吞）
    const forgeSpecs = {
      layers: {},
      startSpec(this: unknown) {
        if ((this as { layers?: unknown } | undefined)?.layers === undefined)
          throw new TypeError('receiver lost')
        return { from: 'approved', to: 'in_progress' }
      },
    }
    const ctx = {
      emit: () => {},
      reflect: {
        get: (name: string) => (name === 'forgeSpecs' ? forgeSpecs : undefined),
      },
    }
    const family = assembleTaskLoopToolFamily({ services, ctx, diag: () => {} })
    try {
      const addTasks = family.tools.find((t) => t.name === 'add_tasks')!
      const exec = {
        agent: {
          session: {
            id: 'owner-1',
            header: { cwd: workspace },
            append: (type: string, data: unknown) => {
              appended.push({ type, data })
            },
          },
        },
      }
      const out = (await addTasks.execute(
        {
          slug: 'spec-demo',
          tasks: [
            {
              local_id: '1',
              title: 'A',
              expert: 'feature-builder',
              tiers: ['function'],
              acceptance_criteria: ['验收判据'],
            },
          ],
        },
        exec as never,
      )) as { ok: boolean }
      expect(out.ok).toBe(true)
      expect(appended).toEqual([
        { type: 'forge/spec-handoff', data: { slug: 'spec-demo' } },
      ])
    } finally {
      family.disposeLoop()
      services.dispose()
    }
  })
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
    })!
    const serialCalls: unknown[] = []
    // cordis serial 同形替身：异步串行派发、返回首个非空应答（异步 Promise 形——bug e7a96eb6 面）
    const ctx = {
      emit: () => {},
      serial: (_event: string, payload: unknown) => {
        serialCalls.push(payload)
        return Promise.resolve({ tiers: ['function'] })
      },
      reflect: { get: () => undefined },
    }
    const family = assembleTaskLoopToolFamily({ services, ctx, diag: () => {} })
    try {
      const addTasks = family.tools.find((t) => t.name === 'add_tasks')!
      const exec = {
        agent: { session: { id: 'owner-1', header: { cwd: workspace } } },
      }
      const out = (await addTasks.execute(
        structuredClone(GATE_TASK),
        exec as never,
      )) as {
        ok: boolean
        errors?: { code: string }[]
      }
      expect(serialCalls).toHaveLength(1) // 子集门经 serial 现查（specTiersEmit 在场的直接证据）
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
    })!
    const diagLines: string[] = []
    const ctx = { emit: () => {}, reflect: { get: () => undefined } } // 无 serial
    const family = assembleTaskLoopToolFamily({
      services,
      ctx,
      diag: (l, level) => diagLines.push(`${level}: ${l}`),
    })
    try {
      const addTasks = family.tools.find((t) => t.name === 'add_tasks')!
      const exec = {
        agent: { session: { id: 'owner-1', header: { cwd: workspace } } },
      }
      const out = (await addTasks.execute(
        structuredClone(GATE_TASK),
        exec as never,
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

describe('官方 tools 缝缺席（RED 锚——单装工具面零注册根因钉住）', () => {
  it('ctx.tools 缺席：零注册 + 诊断 warn 留痕（含 tools.register 指认）', () => {
    const diagLines: string[] = []
    const ctx: Record<string, unknown> = {
      reflect: { provide: () => {}, get: () => undefined },
      emit: () => {},
    }
    taskLoopPlugin(ctx, {
      ...config(home),
      diag: (line: string) => diagLines.push(line),
    })
    expect(diagLines.some((l) => l.includes('tools.register'))).toBe(true)
  })

  it('ctx.tools.register 非函数（劣形）：同零注册降级径', () => {
    const diagLines: string[] = []
    const ctx: Record<string, unknown> = {
      reflect: { provide: () => {}, get: () => undefined },
      emit: () => {},
      tools: {},
    }
    taskLoopPlugin(ctx, {
      ...config(home),
      diag: (line: string) => diagLines.push(line),
    })
    expect(diagLines.some((l) => l.includes('tools.register'))).toBe(true)
  })
})
