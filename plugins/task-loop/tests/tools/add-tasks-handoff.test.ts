// add_tasks 与 spec 的交互（plugin-interaction-contract M1 拆线后语义）：建卡零 spec
// 服务调用、零告知事件、零交接事件写入——spec 开工改由循环首次认领的 forge/loop-started
// 触发、Goal 推进改由 forge/task-settled 触发（spec 侧监听，2.2 接线）。
import { beforeEach, describe, expect, it } from 'vitest'
import { createAddTasksTool } from '../../host/tools/add-tasks.js'
import { createTasksService } from '../../host/domain/tasks/service.js'
import type { ForgeDiagBase, ToolExecFace } from '../../host/faces.js'
import type { ToolArgValue } from '../../host/tools/args.js'
import {
  createTasksHarness,
  countRows,
  type TasksHarness,
} from '../domain-tasks/harness.js'
import {
  FORGE_EXPERT_LIST_QUERY,
  FORGE_EXPERT_PROFILE_QUERY,
  SPEC_TIERS_QUERY_EVENT,
  type PluginEventEmit,
} from '@dsh-forge/lib-api/plugin-events'

type Diag = (payload: ForgeDiagBase) => void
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
  appended: { type: string; data: ToolArgValue }[]
  exec: ToolExecFace
} {
  const appended: { type: string; data: ToolArgValue }[] = []
  const session = {
    id: 's-1',
    header: {
      cwd: 'Z:\\project\\handoff',
      ...(origin !== undefined ? { origin } : {}),
    },
    append: (type: string, data: ToolArgValue) => {
      appended.push({ type, data })
    },
  }
  return { appended, exec: { agent: { session } } as ToolExecFace }
}

function toolWith(diag?: Diag): ReturnType<typeof createAddTasksTool> {
  const service = createTasksService({
    db: h.db,
    events: { emitTasksChanged: () => {} },
    resolveWsPath: () => '',
  })
  // 子集门替身应答 spec-demo 的词表（含 ONE_TASK 的 function 档）——本文件旧用例只测拆线面，
  // 子集门零诊断放行；降级语义的专测在「add_tasks 子集门」组。
  return createAddTasksTool({
    tasks: service,
    resolveProjectKey: () => h.projectKey,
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
    const text = toolWith()
      .output.render({}, {
        ok: true,
        slug: 'spec-demo',
        summary: { added: 1, reused: 0 },
        results: [],
      } as Parameters<ReturnType<typeof toolWith>['output']['render']>[1])
      .map((p) => ('text' in p ? p.text : ''))
      .join('\n')
    expect(text).toContain(HINT)
  })

  it('拒绝回执不含该句', () => {
    const text = toolWith()
      .output.render({}, {
        ok: false,
        slug: 'spec-demo',
        errors: [],
      } as Parameters<ReturnType<typeof toolWith>['output']['render']>[1])
      .map((p) => ('text' in p ? p.text : ''))
      .join('\n')
    expect(text).not.toContain(HINT)
  })
})

describe('add_tasks 建卡零 spec 交互（plugin-interaction-contract M1 拆线）', () => {
  it('建卡成功：会话零交接事件写入、零 spec 诊断（开工/Goal 推进改经事件，spec 侧监听）', async () => {
    const session = sessionWithAppend()
    const diags: ForgeDiagBase[] = []
    expect(
      (
        await run(
          toolWith((p) => diags.push(p)),
          session.exec,
        )
      ).ok,
    ).toBe(true)
    expect(session.appended).toEqual([])
    expect(diags).toEqual([])
    expect(countRows(h, 'task_tasks', 'spec-demo')).toBe(1)
  })

  it('取不到会话对象：拆解任务照常成功（无会话径零派生零写入）', async () => {
    expect(await run(toolWith(), {} as ToolExecFace)).toMatchObject({
      ok: true,
      summary: { added: 1 },
    })
  })

  it('子会话（header.origin = subagent）建卡：照常成功、零事件零诊断', async () => {
    const session = sessionWithAppend('subagent')
    expect((await run(toolWith(), session.exec)).ok).toBe(true)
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
      ...(emit !== undefined ? { specTiersEmit: emit } : {}),
      ...(diag !== undefined ? { diag } : {}),
    })
  }

  /** spec tiers 查询替身：记录 (event, payload)；throw=同步抛错 / reject=Promise 拒绝 /
   *  async=Promise 兑现 response（cordis serial 异步面——bug e7a96eb6） */
  function specEmit(
    response: Awaited<ReturnType<PluginEventEmit>> | undefined,
    opts: { throw?: boolean; reject?: boolean; async?: boolean } = {},
    calls: {
      event: Parameters<PluginEventEmit>[0]
      payload: Parameters<PluginEventEmit>[1]
    }[] = [],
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
    const calls: {
      event: Parameters<PluginEventEmit>[0]
      payload: Parameters<PluginEventEmit>[1]
    }[] = []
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
    const calls: {
      event: Parameters<PluginEventEmit>[0]
      payload: Parameters<PluginEventEmit>[1]
    }[] = []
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
})

// ───────── expert 键预检三态（M2 任务 10——experts 事件化，三个查询应答态各自可区分） ─────────

describe('expert 键预检三态（forge/expert-profile-query 查询事件现查）', () => {
  /** 专家查询替身：profile 由 profileAnswer 回（undefined = 无应答即池未装载）；list 回可用键 */
  function expertEmit(
    profileAnswer: (key: string) => { miss: string } | undefined,
  ): PluginEventEmit {
    return (event, payload) => {
      if (event === FORGE_EXPERT_PROFILE_QUERY)
        return profileAnswer((payload as { key: string }).key)
      if (event === FORGE_EXPERT_LIST_QUERY)
        return [
          { key: 'ui-craftsman', title: 'x' },
          { key: 'tech-writer', title: 'x' },
        ]
      return undefined
    }
  }

  function toolWithExpertEmit(
    emit: PluginEventEmit | undefined,
  ): ReturnType<typeof createAddTasksTool> {
    const service = createTasksService({
      db: h.db,
      events: { emitTasksChanged: () => {} },
      resolveWsPath: () => '',
    })
    return createAddTasksTool({
      tasks: service,
      resolveProjectKey: () => h.projectKey,
      ...(emit !== undefined ? { expertQueryEmitOf: () => emit } : {}),
    })
  }

  const runExpert = async (
    emit: PluginEventEmit | undefined,
  ): Promise<readonly { code: string; message: string }[]> => {
    const out = (await toolWithExpertEmit(emit).execute(
      {
        slug: 'expert-states',
        tasks: [
          {
            local_id: '1',
            title: 'A',
            expert: 'ghost-key',
            tiers: ['function'],
            acceptance_criteria: ['验收判据'],
          },
        ],
      },
      {} as ToolExecFace,
    )) as { ok: boolean; errors?: { code: string; message: string }[] }
    return out.errors ?? []
  }

  it('池未装载（查询无应答）→ 只校验键格式放行（明确报错归派发径）', async () => {
    const errors = await runExpert(expertEmit(() => undefined))
    expect(errors).toEqual([])
  })

  it('键不存在 → ERR_EXPERT_UNAVAILABLE，文案含「不存在」+ 键名 + 可用键', async () => {
    const errors = await runExpert(expertEmit(() => ({ miss: 'not-found' })))
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatchObject({ code: 'ERR_EXPERT_UNAVAILABLE' })
    expect(errors[0]!.message).toContain('不存在')
    expect(errors[0]!.message).toContain('ghost-key')
    expect(errors[0]!.message).toContain('ui-craftsman, tech-writer')
  })

  it('键已禁用 → 同 code 但文案含「已禁用」，与不存在态可区分', async () => {
    const errors = await runExpert(expertEmit(() => ({ miss: 'disabled' })))
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatchObject({ code: 'ERR_EXPERT_UNAVAILABLE' })
    expect(errors[0]!.message).toContain('已禁用')
    expect(errors[0]!.message).toContain('ghost-key')
    expect(errors[0]!.message).not.toContain('不存在')
  })

  it('发射缝缺席（expertQueryEmitOf 未注入）→ 只校验键格式放行', async () => {
    expect(await runExpert(undefined)).toEqual([])
  })

  // M2 任务 11：任务未指定专家键 → 派发走通用 worker 档的前置钉——预检层零专家查询
  // 发射（查询现查仅在有键时发生；必填缺失在发射前即决，池未装载不构成额外查询源）
  it('任务未指定专家键（expert 字段缺席）→ 必填错 ERR_EXPERT_REQUIRED，且零专家查询发射', async () => {
    const calls: { event: string }[] = []
    const emit: PluginEventEmit = (event) => {
      calls.push({ event })
      return undefined
    }
    const out = (await toolWithExpertEmit(emit).execute(
      {
        slug: 'expert-states',
        tasks: [
          {
            local_id: '1',
            title: 'A',
            tiers: ['function'],
            acceptance_criteria: ['验收判据'],
          },
        ],
      },
      {} as ToolExecFace,
    )) as { ok: boolean; errors?: { code: string; message: string }[] }
    expect(out.ok).toBe(false)
    expect(out.errors).toHaveLength(1)
    expect(out.errors![0]).toMatchObject({ code: 'ERR_EXPERT_REQUIRED' })
    expect(
      calls.filter(
        (c) =>
          c.event === FORGE_EXPERT_PROFILE_QUERY ||
          c.event === FORGE_EXPERT_LIST_QUERY,
      ),
    ).toEqual([])
  })
})
