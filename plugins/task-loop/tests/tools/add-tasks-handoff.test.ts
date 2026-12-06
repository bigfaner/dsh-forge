// spec → 任务循环交接事件（spec-stage-handoff §四）：拆解任务使 spec 由已批准转入实现中时，
// add_tasks 向当前会话写入 'forge/spec-handoff' { slug }。写入判据 = forgeSpecs.startSpec
// 的返回值（{ from, to } | null）；null = 已开工，抛错 = 非 spec 容器或开工失败。
import { beforeEach, describe, expect, it } from 'vitest'
import { SPEC_HANDOFF_EVENT_TYPE } from '@dsh-forge/lib-api/dto/forge'
import {
  createAddTasksTool,
  type SpecStartFace,
} from '../../host/tools/add-tasks.js'
import { createTasksService } from '../../host/domain/tasks/service.js'
import type { ForgeDiagBase, ToolExecFace } from '../../host/faces.js'
import {
  createTasksHarness,
  countRows,
  type TasksHarness,
} from '../domain-tasks/harness.js'
import {
  SPEC_TIERS_QUERY_EVENT,
  type PluginEventEmit,
} from '@dsh-forge/lib-api/plugin-events'

type StartSpec = SpecStartFace['startSpec']
type Diag = (payload: ForgeDiagBase) => void

const STARTED = { from: 'approved', to: 'in_progress' } as const
const ONE_TASK = {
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
}

let h: TasksHarness

/** 会话替身：append 记录写入的事件；origin 给值即子会话 */
function sessionWithAppend(origin?: string): {
  appended: { type: string; data: unknown }[]
  exec: ToolExecFace
} {
  const appended: { type: string; data: unknown }[] = []
  const session = {
    id: 's-1',
    header: {
      cwd: 'Z:\\project\\handoff',
      ...(origin !== undefined ? { origin } : {}),
    },
    append: (type: string, data: unknown) => {
      appended.push({ type, data })
    },
  }
  return { appended, exec: { agent: { session } } as unknown as ToolExecFace }
}

function toolWith(
  startSpec: StartSpec,
  diag?: Diag,
): ReturnType<typeof createAddTasksTool> {
  const service = createTasksService({
    db: h.db,
    events: { emitTasksChanged: () => {} },
    resolveWsPath: () => '',
  })
  // 子集门替身应答 spec-demo 的词表（含 ONE_TASK 的 function 档）——本文件旧用例只测交接面，
  // 子集门零诊断放行；降级语义的专测在「add_tasks 子集门」组。
  return createAddTasksTool({
    tasks: service,
    resolveProjectKey: () => h.projectKey,
    specStartOf: () => ({ startSpec }),
    specTiersEmit: (_e, p) =>
      (p as { slug: string }).slug === 'spec-demo'
        ? { tiers: ['function'] }
        : undefined,
    ...(diag !== undefined ? { diag } : {}),
  })
}

function run(
  tool: ReturnType<typeof createAddTasksTool>,
  exec: ToolExecFace,
): Promise<{ ok: boolean; summary?: { added: number } }> {
  return tool.execute(structuredClone(ONE_TASK), exec) as Promise<{
    ok: boolean
    summary?: { added: number }
  }>
}

beforeEach(() => {
  h = createTasksHarness()
})

describe('add_tasks 成功回执', () => {
  const HINT = '是否执行任务由用户明确指示'

  it('拆解成功回执含「是否执行任务由用户明确指示」', () => {
    const tool = toolWith(() => null)
    const text = tool.output
      .render({}, {
        ok: true,
        slug: 'spec-demo',
        summary: { added: 1, reused: 0 },
        results: [],
      } as never)
      .map((p) => ('text' in p ? p.text : ''))
      .join('\n')
    expect(text).toContain(HINT)
  })

  it('拒绝回执不含该句', () => {
    const tool = toolWith(() => null)
    const text = tool.output
      .render({}, { ok: false, slug: 'spec-demo', errors: [] } as never)
      .map((p) => ('text' in p ? p.text : ''))
      .join('\n')
    expect(text).not.toContain(HINT)
  })
})

describe('add_tasks 写 spec 交接事件', () => {
  it('spec 由已批准转入实现中：向当前会话写入交接事件，载荷含 spec 的 slug', async () => {
    const session = sessionWithAppend()
    // 方法体读 this：窄面调用必须带接收者（拆下方法再调即 this 为 undefined）
    const startSpec = function (this: unknown): ReturnType<StartSpec> {
      if (this === undefined)
        throw new TypeError('startSpec called without receiver')
      return STARTED
    }
    expect((await run(toolWith(startSpec), session.exec)).ok).toBe(true)
    expect(SPEC_HANDOFF_EVENT_TYPE).toBe('forge/spec-handoff')
    expect(session.appended).toEqual([
      { type: SPEC_HANDOFF_EVENT_TYPE, data: { slug: 'spec-demo' } },
    ])
  })

  it('spec 已处于实现中（startSpec 返回 null）：不写交接事件，零诊断', async () => {
    const session = sessionWithAppend()
    const diags: ForgeDiagBase[] = []
    expect(
      (
        await run(
          toolWith(
            () => null,
            (p) => diags.push(p),
          ),
          session.exec,
        )
      ).ok,
    ).toBe(true)
    expect(session.appended).toEqual([])
    expect(diags).toEqual([])
  })

  it('取不到会话对象：不写交接事件，拆解任务照常成功', async () => {
    expect(
      await run(
        toolWith(() => STARTED),
        {} as ToolExecFace,
      ),
    ).toMatchObject({ ok: true, summary: { added: 1 } })
  })

  it('子会话（header.origin = subagent）：不写交接事件', async () => {
    const session = sessionWithAppend('subagent')
    expect(
      (
        await run(
          toolWith(() => STARTED),
          session.exec,
        )
      ).ok,
    ).toBe(true)
    expect(session.appended).toEqual([])
  })

  it('不在协作状态的会话（日志无 forge/spec 事件）：同样写交接事件', async () => {
    const session = sessionWithAppend()
    expect(
      (
        await run(
          toolWith(() => STARTED),
          session.exec,
        )
      ).ok,
    ).toBe(true)
    expect(session.appended).toEqual([
      { type: SPEC_HANDOFF_EVENT_TYPE, data: { slug: 'spec-demo' } },
    ])
  })

  it('开工服务调用抛错：拆解任务照常成功 + warn 诊断 + 不写交接事件', async () => {
    const session = sessionWithAppend()
    const diags: ForgeDiagBase[] = []
    const out = await run(
      toolWith(
        () => {
          throw new Error('spec boom')
        },
        (p) => diags.push(p),
      ),
      session.exec,
    )
    expect(out.ok).toBe(true)
    expect(session.appended).toEqual([])
    expect(diags).toEqual([
      expect.objectContaining({ level: 'warn', event: 'task-spec-start' }),
    ])
  })

  it('交接事件写入抛错：拆解任务照常成功 + warn 诊断，不重试', async () => {
    let attempts = 0
    const exec = {
      agent: {
        session: {
          id: 's-1',
          header: { cwd: 'Z:\\project\\handoff' },
          append: () => {
            attempts += 1
            throw new Error('append boom')
          },
        },
      },
    } as unknown as ToolExecFace
    const diags: ForgeDiagBase[] = []
    expect(
      await run(
        toolWith(
          () => STARTED,
          (p) => diags.push(p),
        ),
        exec,
      ),
    ).toMatchObject({ ok: true, summary: { added: 1 } })
    expect(attempts).toBe(1)
    expect(diags).toEqual([
      expect.objectContaining({
        level: 'warn',
        event: 'task-spec-handoff',
        sessionId: 's-1',
      }),
    ])
  })

  it('旧版 spec 插件（startSpec 无返回值）：不写交接事件', async () => {
    const session = sessionWithAppend()
    expect(
      (
        await run(
          toolWith(() => undefined as never),
          session.exec,
        )
      ).ok,
    ).toBe(true)
    expect(session.appended).toEqual([])
  })
})

// ───────── add_tasks 子集门（delivery-tiers-unification #4——design §4「add_tasks 子集门」） ─────────

describe('add_tasks 子集门', () => {
  /** 子集门专用装配：specTiersEmit 注入替身 + 可选 diag */
  function gateToolWith(
    emit: PluginEventEmit | undefined,
    diag?: Diag,
  ): ReturnType<typeof createAddTasksTool> {
    const service = createTasksService({
      db: h.db,
      events: { emitTasksChanged: () => {} },
      resolveWsPath: () => '',
    })
    return createAddTasksTool({
      tasks: service,
      resolveProjectKey: () => h.projectKey,
      specStartOf: () => ({ startSpec: () => null }),
      ...(emit !== undefined ? { specTiersEmit: emit } : {}),
      ...(diag !== undefined ? { diag } : {}),
    })
  }

  /** spec tiers 查询替身：记录 (event, payload)；throw=同步抛错 / reject=Promise 拒绝 /
   *  async=Promise 兑现 response（cordis serial 异步面——bug e7a96eb6） */
  function specEmit(
    response: unknown,
    opts: { throw?: boolean; reject?: boolean; async?: boolean } = {},
    calls: { event: string; payload: unknown }[] = [],
  ): PluginEventEmit {
    return (event, payload) => {
      calls.push({ event, payload })
      if (opts.throw === true) throw new Error('listener boom')
      if (opts.reject === true)
        return Promise.reject(new Error('listener rejected'))
      return opts.async === true ? Promise.resolve(response) : response
    }
  }

  const runGate = (
    tool: ReturnType<typeof createAddTasksTool>,
  ): Promise<{
    ok: boolean
    errors?: { index: number; field: string; code: string; message: string }[]
  }> =>
    tool.execute(structuredClone(ONE_TASK), {} as ToolExecFace) as Promise<{
      ok: boolean
      errors?: { index: number; field: string; code: string; message: string }[]
    }>

  it('spec tiers 非空且任务档位在内 → 成功；查询载荷含 projectKey + slug，且经类型化事件常量现发', async () => {
    const calls: { event: string; payload: unknown }[] = []
    const tool = gateToolWith(specEmit({ tiers: ['function'] }, {}, calls))
    expect(await runGate(tool)).toMatchObject({ ok: true })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.event).toBe(SPEC_TIERS_QUERY_EVENT)
    expect(calls[0]!.payload).toEqual({
      projectKey: h.projectKey,
      slug: 'spec-demo',
    })
  })

  it('spec tiers 非空且任务档位越界 → ERR_TIERS_OUTSIDE_SPEC 拒写零落库，信息列 spec tiers 与越界档位', async () => {
    const tool = gateToolWith(specEmit({ tiers: ['function'] }))
    const args = structuredClone(ONE_TASK) as { tasks: { tiers: string[] }[] }
    args.tasks[0]!.tiers = ['ui']
    const out = (await tool.execute(args, {} as ToolExecFace)) as {
      ok: boolean
      errors?: { index: number; field: string; code: string; message: string }[]
    }
    expect(out.ok).toBe(false)
    expect(out.errors).toEqual([
      expect.objectContaining({
        index: 0,
        field: 'tiers',
        code: 'ERR_TIERS_OUTSIDE_SPEC',
      }),
    ])
    const message = out.errors![0]!.message
    expect(message).toContain('ui') // 越界档位
    expect(message).toContain('function') // spec tiers
    expect(countRows(h, 'task_tasks', 'spec-demo')).toBe(0)
  })

  it('spec tiers 为空 → 不拦', async () => {
    expect(await runGate(gateToolWith(specEmit({ tiers: [] })))).toMatchObject({
      ok: true,
    })
    expect(countRows(h, 'task_tasks', 'spec-demo')).toBe(1)
  })

  it('无人应答（返回 undefined）→ 不拦 + degraded 诊断 cause=absent', async () => {
    const diags: ForgeDiagBase[] = []
    expect(
      await runGate(gateToolWith(specEmit(undefined), (p) => diags.push(p))),
    ).toMatchObject({ ok: true })
    expect(diags).toEqual([
      expect.objectContaining({
        level: 'warn',
        event: 'spec-tiers-query-degraded',
        projectId: h.projectKey,
        slug: 'spec-demo',
        cause: 'absent',
      }),
    ])
  })

  it('emit 缝缺席（specTiersEmit 未注入）→ 不拦 + degraded 诊断 cause=absent', async () => {
    const diags: ForgeDiagBase[] = []
    expect(
      await runGate(gateToolWith(undefined, (p) => diags.push(p))),
    ).toMatchObject({ ok: true })
    expect(diags).toEqual([
      expect.objectContaining({
        event: 'spec-tiers-query-degraded',
        cause: 'absent',
      }),
    ])
  })

  it('监听方抛错 → 不拦 + degraded 诊断 cause=error', async () => {
    const diags: ForgeDiagBase[] = []
    expect(
      await runGate(
        gateToolWith(specEmit({ tiers: ['function'] }, { throw: true }), (p) =>
          diags.push(p),
        ),
      ),
    ).toMatchObject({ ok: true })
    expect(diags).toEqual([
      expect.objectContaining({
        event: 'spec-tiers-query-degraded',
        cause: 'error',
      }),
    ])
  })

  it('监听方异步 reject（cordis serial Promise 拒绝）→ 不拦 + degraded 诊断 cause=error', async () => {
    const diags: ForgeDiagBase[] = []
    expect(
      await runGate(
        gateToolWith(specEmit({ tiers: ['function'] }, { reject: true }), (p) =>
          diags.push(p),
        ),
      ),
    ).toMatchObject({ ok: true })
    expect(diags).toEqual([
      expect.objectContaining({
        event: 'spec-tiers-query-degraded',
        cause: 'error',
      }),
    ])
  })

  it('异步良构应答（Promise 兑现 spec tiers）→ 拦截照常生效（async serial 面）', async () => {
    const args = structuredClone(ONE_TASK) as { tasks: { tiers: string[] }[] }
    args.tasks[0]!.tiers = ['ui']
    const tool = gateToolWith(
      specEmit({ tiers: ['function'] }, { async: true }),
    )
    const out = (await tool.execute(args, {} as ToolExecFace)) as {
      ok: boolean
      errors?: { code: string }[]
    }
    expect(out.ok).toBe(false)
    expect(out.errors).toEqual([
      expect.objectContaining({ code: 'ERR_TIERS_OUTSIDE_SPEC' }),
    ])
  })

  it('劣形异步应答（Promise 兑现劣形）→ 不拦 + degraded 诊断 cause=malformed', async () => {
    const diags: ForgeDiagBase[] = []
    expect(
      await runGate(
        gateToolWith(specEmit({ tiers: ['quantum'] }, { async: true }), (p) =>
          diags.push(p),
        ),
      ),
    ).toMatchObject({ ok: true })
    expect(diags).toEqual([
      expect.objectContaining({
        event: 'spec-tiers-query-degraded',
        cause: 'malformed',
      }),
    ])
  })

  it('劣形应答（tiers 词表外）→ 不拦 + degraded 诊断 cause=malformed', async () => {
    const diags: ForgeDiagBase[] = []
    expect(
      await runGate(
        gateToolWith(specEmit({ tiers: ['quantum'] }), (p) => diags.push(p)),
      ),
    ).toMatchObject({ ok: true })
    expect(diags).toEqual([
      expect.objectContaining({
        event: 'spec-tiers-query-degraded',
        cause: 'malformed',
      }),
    ])
  })

  it('每批现查不缓存：两次 execute 两次现发', async () => {
    const calls: { event: string; payload: unknown }[] = []
    const tool = gateToolWith(specEmit({ tiers: ['function'] }, {}, calls))
    expect((await runGate(tool)).ok).toBe(true)
    const second = structuredClone(ONE_TASK) as {
      tasks: { local_id: string }[]
    }
    second.tasks[0]!.local_id = '2'
    expect(
      ((await tool.execute(second, {} as ToolExecFace)) as { ok: boolean }).ok,
    ).toBe(true)
    expect(calls).toHaveLength(2)
  })

  it('生产代码不写事件名字面量、不调 forgeSpecs 取 tiers（add-tasks.ts 源码级机检）', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync(
      new URL('../../host/tools/add-tasks.ts', import.meta.url),
      'utf8',
    )
    expect(src).not.toContain('forge/spec-tiers-query')
    expect(src).not.toContain('ctx.reflect')
  })
})
