// query_task / list_tasks / task_stats / update_task / transition_task 工具层
// 契约测试（plugin-task-loop——slug 化工具面）：slug 必填、transition reason 必带、
// happy path 走域动词；旧 pause_task/unblock_task 用例迁移为 transition_task 等价用例
// （旧两工具退役）。
import { beforeEach, describe, expect, it } from 'vitest'
import {
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
  ToolArgsError,
} from '@deepseek-ai/dsh-tools'
import {
  isForgeToolFailure,
  type ForgeToolFailure,
} from '@dsh-forge/lib-api/tools/format'
import { TASK_STATUSES } from '@dsh-forge/lib-api/labels'
import { createListTasksTool } from '../../host/tools/list-tasks.js'
import { createQueryTaskTool } from '../../host/tools/query-task.js'
import { createSubmitTaskTool } from '../../host/tools/submit-task.js'
import { createTaskStatsTool } from '../../host/tools/task-stats.js'
import { createTransitionTaskTool } from '../../host/tools/transition-task.js'
import type { LoopDriver } from '../../host/loop/driver-face.js'
import { createLoopRegistry } from '../../host/loop/registry.js'
import type { ToolArgValue } from '../../host/tools/args.js'
import { createUpdateTaskTool } from '../../host/tools/update-task.js'
import {
  createTasksHarness,
  seedEdge,
  seedFixPair,
  seedRecord,
  seedTask,
  type TasksHarness,
} from '../domain-tasks/harness.js'

let h: TasksHarness

beforeEach(() => {
  h = createTasksHarness()
})

function toolOf(name: string) {
  const deps = { verbDeps: h.verbDeps, resolveProjectKey: () => h.projectKey }
  switch (name) {
    case 'query':
      return createQueryTaskTool(deps)
    case 'list':
      return createListTasksTool(deps)
    case 'stats':
      return createTaskStatsTool(deps)
    case 'update':
      return createUpdateTaskTool(deps)
    case 'transition': {
      const driver: LoopDriver = {
        start: async () => ({ ok: true, loopId: 'loop-x' }),
        stop: async () => ({ ok: true, stopped: true, hadInFlight: false }),
        stopLoop: async () => ({
          ok: true,
          stopped: true,
          hadInFlight: false,
        }),
        pause: async () => ({
          ok: true,
          paused: true,
          taskKey: 't',
          taskStatus: 'suspended',
        }),
        activeOf: () => undefined,
        activeAll: () => [],
        resume: () => ({ ok: true, loopId: 'loop-x' }),
        dispose: () => {},
      }
      return createTransitionTaskTool({
        ...deps,
        loop: {
          driver,
          registry: createLoopRegistry(),
        },
      })
    }
    default:
      return createSubmitTaskTool(deps)
  }
}

describe('query_task slug 必填 + 读面走通', () => {
  it('slug / local_id 缺席即拒（defineTool 前置校验——ToolArgsError，执行体不触达）', async () => {
    const tool = toolOf('query')
    await expect(tool.execute({ local_id: '1' }, {})).rejects.toThrow(
      ToolArgsError,
    )
    await expect(tool.execute({ local_id: '1' }, {})).rejects.toThrow(/slug/)
    await expect(tool.execute({ slug: 'alpha' }, {})).rejects.toThrow(
      ToolArgsError,
    )
    await expect(tool.execute({ slug: 'alpha' }, {})).rejects.toThrow(
      /local_id/,
    )
    await expect(tool.execute('nope', {})).rejects.toThrow(ToolArgsError) // 非对象根亦前置校验拒
  })

  it('恒返回前置、后继、时间线、会话四节（include 布尔退役）', async () => {
    const pre = seedTask(h, 'alpha', '0', { status: 'completed' })
    const self = seedTask(h, 'alpha', '1')
    seedEdge(h, self, pre)
    seedRecord(h, self, { verb: 'claim' })
    const r = (await toolOf('query').execute(
      { slug: 'alpha', local_id: '1' },
      {},
    )) as {
      prerequisites: { slug: string; localId: string; origin?: string }[]
      records: { verb: string }[]
      waitingOnMe: { slug: string }[]
      sessions: { sessionId: string }[]
    }
    expect(r.prerequisites).toEqual([
      {
        slug: 'alpha',
        localId: '0',
        taskStatus: 'completed',
        origin: 'manual',
      },
    ])
    expect(r.records.length).toBeGreaterThan(0)
    expect(r.waitingOnMe).toEqual([]) // 恒在场——空节为空数组而非键缺席
    expect(Array.isArray(r.sessions)).toBe(true)
  })

  it('判据逐条输出原文（有判据时每条在场；无判据时写明 0 条）', async () => {
    const id = seedTask(h, 'alpha', '1')
    h.db
      .prepare(`UPDATE task_tasks SET ac_json = ? WHERE id = ?`)
      .run(JSON.stringify(['判据甲', '判据乙']), id)
    const tool = toolOf('query')
    const r = (await tool.execute({ slug: 'alpha', local_id: '1' }, {})) as {
      task: { acceptanceCriteria?: string[] }
    }
    expect(r.task.acceptanceCriteria).toEqual(['判据甲', '判据乙']) // 域动词形状不变
    const first = tool.output.render({}, r)[0]!
    const text = 'text' in first ? first.text : ''
    expect(text).toContain('acceptanceCriteria (2):')
    expect(text).toContain('  - [AC-1] 判据甲')
    expect(text).toContain('  - [AC-2] 判据乙')
  })

  it('任务定义无判据：渲染写明 0 条', async () => {
    seedTask(h, 'alpha', '1') // ac_json NULL
    const tool = toolOf('query')
    const r = (await tool.execute({ slug: 'alpha', local_id: '1' }, {})) as {
      task: { acceptanceCriteria?: string[] }
    }
    expect(r.task.acceptanceCriteria).toBeUndefined()
    const first = tool.output.render({}, r)[0]!
    const text = 'text' in first ? first.text : ''
    expect(text).toContain('acceptanceCriteria: 0 items')
    expect(text).not.toContain('  - [AC-')
  })

  it('快照回显卡的交付档位 tiers（渲染行 + task.tiers）；未声明存量卡写明 undeclared', async () => {
    const id = seedTask(h, 'alpha', '1')
    h.db
      .prepare(`UPDATE task_tasks SET tiers = ? WHERE id = ?`)
      .run(JSON.stringify(['ui', 'function']), id)
    seedTask(h, 'alpha', '2') // tiers NULL
    const tool = toolOf('query')
    const declared = (await tool.execute(
      { slug: 'alpha', local_id: '1' },
      {},
    )) as { task: { tiers?: string[] } }
    expect(declared.task.tiers).toEqual(['ui', 'function'])
    const textOf = (r: Parameters<typeof tool.output.render>[1]) => {
      const first = tool.output.render({}, r)[0]!
      return 'text' in first ? first.text : ''
    }
    expect(textOf(declared)).toContain('- tiers: ui, function')
    const legacy = await tool.execute({ slug: 'alpha', local_id: '2' }, {})
    expect(
      (legacy as { task: { tiers?: string[] } }).task.tiers,
    ).toBeUndefined() // 键缺席（lossless）
    expect(textOf(legacy)).toContain('- tiers: (undeclared)')
  })

  it('schema 顶层属性恰为 slug、local_id', () => {
    const tool = toolOf('query')
    expect(
      Object.keys(tool.parameters.properties as Record<string, object>),
    ).toEqual(['slug', 'local_id'])
  })

  it('方言契约：parameters/output.schema 经官方 enforced subset 校验在位（defineTool 定义时已编译）', () => {
    const tool = toolOf('query')
    expect(() => assertObjectJsonSchema(tool.parameters)).not.toThrow()
    expect(() => assertSupportedJsonSchema(tool.output.schema)).not.toThrow()
    expect(tool.parameters.required).toEqual(['slug', 'local_id'])
    // 失败支经 withFailureVariantSpec 单源包裹（oneOf 第二支 = forge 失败 DTO）
    expect(tool.output.schema).toHaveProperty('oneOf')
  })

  it('时间线超 50 行：域动词仍返回完整时间线，渲染只出最近 50 行并附总行数提示', async () => {
    const self = seedTask(h, 'alpha', '1')
    for (let i = 0; i < 55; i++) {
      seedRecord(h, self, {
        verb: `v${i}`,
        createdAt: `2026-01-01T00:00:${String(i).padStart(2, '0')}.000Z`,
      })
    }
    const tool = toolOf('query')
    const r = (await tool.execute({ slug: 'alpha', local_id: '1' }, {})) as {
      records: { verb: string }[]
    }
    expect(r.records).toHaveLength(55) // 截断只在渲染层
    const rendered = tool.output.render({}, r)
    const first = rendered[0]!
    const text = 'text' in first ? first.text : ''
    expect(text).toContain('(last 50 of 55 total)')
    expect(text).toContain('  - v5 ') // 最早保留行 = 第 51 条（0 基索引 5 起）
    expect(text).toContain('  - v54')
    expect(text).not.toContain('  - v4 ') // 第 50 条之前的不渲染
    expect((text.match(/^  - v\d+/gm) ?? []).length).toBe(50)
  })
})

describe('list_tasks slug 可选过滤 + statusFilter 词表收窄', () => {
  it('slug 缺省全库 / 指定 slug 单容器过滤（返回 {cards} 匹配 output schema——bug: 裸数组被 host 校验拒）', async () => {
    seedTask(h, 'alpha', '1')
    seedTask(h, 'beta', '2')
    const all = (await toolOf('list').execute({}, {})) as {
      cards: { slug: string }[]
    }
    expect(Array.isArray(all)).toBe(false) // 必须是对象而非裸数组（output schema type: "object"）
    expect(all.cards).toHaveLength(2)
    const scoped = (await toolOf('list').execute({ slug: 'alpha' }, {})) as {
      cards: { slug: string }[]
    }
    expect(scoped.cards).toHaveLength(1)
    expect(scoped.cards[0]!.slug).toBe('alpha')
  })

  it('返回值零显式 undefined 键（dsh harness 输出边界：显式 undefined 属性值 → 整结果 not lossless JSON 拒绝）', async () => {
    // 三卡各触一条可选键分支：缺省（全 NULL） 在场（priority + completed 耗时 + fix 源）
    seedFixPair(h, {
      fixStatus: 'completed',
      fixPriority: 'P0',
    })
    seedRecord(h, `t-alpha-fix-1`, {
      verb: 'claim',
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    seedRecord(h, `t-alpha-fix-1`, {
      verb: 'submit',
      createdAt: '2026-01-01T00:00:05.000Z',
    })
    const value = (await toolOf('list').execute({}, {})) as {
      cards: { [K in string]: ToolArgValue }[]
    }
    const cards = value.cards
    expect(cards).toHaveLength(2)
    expect(cards[1]).toMatchObject({
      priority: 'P0',
      sourceTask: { slug: 'alpha', localId: '1' },
    })
    // N-7 轻投影：大字段与冗余键不进输出（disc-49——AC 全文按需读走 query_task）
    for (const card of cards) {
      for (const gone of [
        'acceptanceCriteria',
        'sessionIds',
        'actualDurationMs',
        'taskId',
        'taskType',
        'containerSlug',
      ]) {
        expect(gone in card, `${gone} 应被摘除`).toBe(false)
      }
      for (const p of card.prerequisites as { localId: string }[]) {
        expect(Object.keys(p)).toEqual(['localId'])
      }
    }
    const undefKeys: string[] = []
    const walk = (x: ToolArgValue, path: string): void => {
      if (x === null || typeof x !== 'object') return
      for (const [k, v] of Object.entries(x)) {
        if (v === undefined) undefKeys.push(path + k)
        else walk(v as ToolArgValue, `${path}${k}.`)
      }
    }
    walk(value, '')
    expect(undefKeys).toEqual([])
    // 缺省卡：可选键缺席（非键在场值 undefined）——白名单 = agent 列表场景字段
    expect(Object.keys(cards[0]!).sort()).toEqual(
      [
        'localId',
        'prerequisites',
        'sessionCount',
        'slug',
        'taskStatus',
        'title',
      ].sort(),
    )
    expect(JSON.parse(JSON.stringify(value))).toStrictEqual(value) // 无损往返
  })

  it('status 词表外元素拒（schema enum 八态第一道 → ToolArgsError 前置校验；执行点兜底同词表）', async () => {
    await expect(
      toolOf('list').execute({ status: ['doing'] }, {}),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      toolOf('list').execute({ status: ['doing'] }, {}),
    ).rejects.toThrow(/status/)
  })

  it('入参前置校验（defineTool）：slug 非字符串即拒 ToolArgsError，执行体不触达', async () => {
    await expect(toolOf('list').execute({ slug: 123 }, {})).rejects.toThrow(
      ToolArgsError,
    )
    await expect(toolOf('list').execute({ slug: 123 }, {})).rejects.toThrow(
      /slug/,
    )
  })

  it('方言契约：parameters/output.schema 经官方 enforced subset 校验在位（defineTool 定义时已编译）', () => {
    const tool = toolOf('list')
    expect(() => assertObjectJsonSchema(tool.parameters)).not.toThrow()
    expect(() => assertSupportedJsonSchema(tool.output.schema)).not.toThrow()
    expect(
      Object.keys(tool.parameters.properties as Record<string, object>),
    ).toEqual(['slug', 'search', 'status'])
    expect(tool.parameters.required).toBeUndefined() // 入参根开放（作者方言隐式）
    // 失败支经 withFailureVariantSpec 单源包裹（oneOf 第二支 = forge 失败 DTO）
    expect(tool.output.schema).toHaveProperty('oneOf')
  })

  it('schema 顶层属性恰为 slug、search、status；status enum 恰为八态词表', () => {
    const tool = toolOf('list')
    expect(
      Object.keys(tool.parameters.properties as Record<string, object>),
    ).toEqual(['slug', 'search', 'status'])
    expect(
      (
        tool.parameters.properties as Record<
          string,
          { items?: { enum?: string[] } }
        >
      ).status?.items?.enum,
    ).toEqual([...TASK_STATUSES])
  })
})

describe('task_stats slug 可选读数', () => {
  it('byStatus/unmetPending/gatedPending 读数透传', async () => {
    const pre = seedTask(h, 'alpha', '0', { status: 'pending' })
    const waiterId = seedTask(h, 'alpha', '1') as string
    seedEdge(h, waiterId, pre)
    const r = (await toolOf('stats').execute({ slug: 'alpha' }, {})) as {
      total: number
      byStatus: Record<string, number>
      unmetPending: number
      gatedPending: number
    }
    expect(r.total).toBe(2)
    expect(r.byStatus.pending).toBe(2)
    expect(r.unmetPending).toBe(1)
    expect(r.gatedPending).toBe(0)
  })

  it('方言契约：parameters/output.schema 经官方 enforced subset 校验在位（defineTool 定义时已编译）', () => {
    const tool = toolOf('stats')
    expect(() => assertObjectJsonSchema(tool.parameters)).not.toThrow()
    expect(() => assertSupportedJsonSchema(tool.output.schema)).not.toThrow()
    expect(
      Object.keys(tool.parameters.properties as Record<string, object>),
    ).toEqual(['slug'])
    expect(tool.parameters.required).toBeUndefined() // 入参根开放（作者方言隐式）
    // 失败支经 withFailureVariantSpec 单源包裹（oneOf 第二支 = forge 失败 DTO）
    expect(tool.output.schema).toHaveProperty('oneOf')
  })

  it('入参前置校验（defineTool）：slug 非字符串即拒 ToolArgsError，执行体不触达', async () => {
    const tool = toolOf('stats')
    await expect(tool.execute({ slug: 123 }, {})).rejects.toThrow(ToolArgsError)
    await expect(tool.execute({ slug: 123 }, {})).rejects.toThrow(/slug/)
  })
})

describe('update_task slug 必填 + 宽字段 partial', () => {
  it('slug / local_id 缺席即拒（defineTool 前置校验——ToolArgsError，执行体不触达）', async () => {
    const tool = toolOf('update')
    await expect(
      tool.execute({ local_id: '1', title: 'X' }, {}),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute({ local_id: '1', title: 'X' }, {}),
    ).rejects.toThrow(/slug/)
    await expect(
      tool.execute({ slug: 'alpha', title: 'X' }, {}),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      tool.execute({ slug: 'alpha', title: 'X' }, {}),
    ).rejects.toThrow(/local_id/)
  })

  it('方言契约：parameters/output.schema 经官方 enforced subset 校验在位（defineTool 定义时已编译）', () => {
    const tool = toolOf('update')
    expect(() => assertObjectJsonSchema(tool.parameters)).not.toThrow()
    expect(() => assertSupportedJsonSchema(tool.output.schema)).not.toThrow()
    expect(tool.parameters.required).toEqual(['slug', 'local_id'])
    // 失败支经 withFailureVariantSpec 单源包裹（oneOf 第二支 = forge 失败 DTO）
    expect(tool.output.schema).toHaveProperty('oneOf')
  })

  it('priority 词表外取值前置校验拒（作者方言 enum——ToolArgsError，执行体不触达）', async () => {
    await expect(
      toolOf('update').execute(
        { slug: 'alpha', local_id: '1', priority: 'P9' },
        {},
      ),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      toolOf('update').execute(
        { slug: 'alpha', local_id: '1', priority: 'P9' },
        {},
      ),
    ).rejects.toThrow(/priority/)
  })

  it('tiers 空数组在执行点被拒（方言外约束 minItems 降执行点——spec 已裁决）', async () => {
    seedTask(h, 'alpha', '1')
    await expect(
      toolOf('update').execute({ slug: 'alpha', local_id: '1', tiers: [] }, {}),
    ).rejects.toThrow(/non-empty/)
  })

  it('给定字段改写、未给不动（brief/priority；context KEY=VALUE 解析）', async () => {
    seedTask(h, 'alpha', '1', { brief: '旧' })
    const r = (await toolOf('update').execute(
      {
        slug: 'alpha',
        local_id: '1',
        brief: '新',
        priority: 'P1',
        context: ['A=1'],
      },
      {},
    )) as {
      brief?: string
      priority?: string
      context?: Record<string, string>
      title: string
    }
    expect(r.brief).toBe('新')
    expect(r.priority).toBe('P1')
    expect(r.context).toEqual({ A: '1' })
    expect(r.title).toBe('任务 1') // 未给不动
  })
})

describe('transition_task 等价迁移（旧 unblock_task / pause_task 退役——task-tools-transition Goal #3）', () => {
  it('reason 缺席/空白即拒（工具层先证）', async () => {
    const tool = toolOf('transition')
    seedTask(h, 'alpha', '1', { status: 'blocked' })
    await expect(
      tool.execute({ slug: 'alpha', local_id: '1', to_status: 'pending' }, {}),
    ).rejects.toThrow(/reason/)
    await expect(
      tool.execute(
        { slug: 'alpha', local_id: '1', to_status: 'pending', reason: '  ' },
        {},
      ),
    ).rejects.toThrow(/reason must be a non-empty string/)
  })

  it('blocked → pending 走通（原 unblock_task 解阻塞等价径）：状态一致 + transition 记录（note=reason，actor=plugin-tool）+ 不触发恢复钩子', async () => {
    const taskId = seedTask(h, 'alpha', '1', { status: 'blocked' })
    // 后继卡 blocked、前置全满足——若触发恢复钩子会被连带恢复；blocked→pending 目标不在满足集，结构性不触发
    const waiter = seedTask(h, 'alpha', '2', { status: 'blocked' }) as string
    seedEdge(h, waiter, taskId)
    const r = (await toolOf('transition').execute(
      {
        slug: 'alpha',
        local_id: '1',
        to_status: 'pending',
        reason: '阻塞解除',
      },
      {},
    )) as { taskId: string; taskStatus: string }
    expect(r).toMatchObject({ taskId, taskStatus: 'pending' })
    const row = h.db
      .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
      .get(taskId) as { task_status: string }
    expect(row.task_status).toBe('pending')
    const recs = h.db
      .prepare(
        `SELECT verb, from_status, to_status, note, actor FROM task_records WHERE task_id = ?`,
      )
      .all(taskId) as {
      verb: string
      from_status: string
      to_status: string
      note: string
      actor: string
    }[]
    expect(recs).toContainEqual({
      verb: 'transition',
      from_status: 'blocked',
      to_status: 'pending',
      note: '阻塞解除',
      actor: 'plugin-tool',
    })
    // 不触发恢复钩子：waiter 卡仍 blocked、零 auto-restore 记录
    const waiterRow = h.db
      .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
      .get(waiter) as { task_status: string }
    expect(waiterRow.task_status).toBe('blocked')
    expect(
      (
        h.db
          .prepare(
            `SELECT COUNT(*) AS n FROM task_records WHERE verb='auto-restore'`,
          )
          .get() as { n: number }
      ).n,
    ).toBe(0)
  })

  it('非 blocked 卡转 pending：typed 域错误收敛为失败 DTO（tool face 边矩阵先验——错误文本列出合法目标）', async () => {
    seedTask(h, 'alpha', '1', { status: 'suspended' })
    const r = (await toolOf('transition').execute(
      { slug: 'alpha', local_id: '1', to_status: 'suspended', reason: 'x' },
      {},
    )) as { code: string; message: string }
    expect(isForgeToolFailure(r)).toBe(true)
    expect((r as ForgeToolFailure).message).toMatch(
      /合法目标 \[pending, skipped, rejected\]/,
    )
  })
})
