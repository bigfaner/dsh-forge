// add_tasks 合并工具测试（task-tools-card-query Goal #1——add_task 与 batch_add_tasks
// 退役合并；tool = 域服务薄封装 + n=1 与 n≥1 同一实现 + dry-run 收集制校验错误信封
// {index, local_id, field, code, message, fix_hint} + ADD_TASKS_DESCRIPTION 规则清单）。
import { beforeEach, describe, expect, it } from 'vitest'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import {
  createAddTasksTool,
  ADD_TASKS_DESCRIPTION,
  type AddTasksToolResult,
} from '../../host/tools/add-tasks.js'
import {
  BlockSourceInProgressError,
  InvalidTransitionError,
} from '../../host/domain/tasks/errors.js'
import { createTasksService } from '../../host/domain/tasks/service.js'
import {
  createTasksHarness,
  countRows,
  type EventSpy,
  type TasksHarness,
} from '../domain-tasks/harness.js'
import {
  FORGE_EXPERT_LIST_QUERY,
  FORGE_EXPERT_PROFILE_QUERY,
  type PluginEventEmit,
} from '@dsh-forge/lib-api/plugin-events'

let h: TasksHarness
let emitted: string[]
let events: EventSpy
type AddTasksTool = ReturnType<typeof createAddTasksTool>
type AddTasksExecArgs = Parameters<AddTasksTool['execute']>[0]
type AddTasksExecResult = AddTasksToolResult

let exec: (args: AddTasksExecArgs) => Promise<AddTasksExecResult>

beforeEach(() => {
  h = createTasksHarness()
  emitted = []
  events = { emitted, emitTasksChanged: (pk: string) => void emitted.push(pk) }
  const service = createTasksService({
    db: h.db,
    events,
    resolveWsPath: () => '',
  })
  const tool = createAddTasksTool({
    tasks: service,
    resolveProjectKey: () => h.projectKey,
  })
  exec = async (args) => (await tool.execute(args, {})) as AddTasksExecResult
})

describe('收集制校验（非 fail-fast）+ 零落库', () => {
  it('三异质错一次报全（各自 index/local_id/field/fix_hint）+ 零落库', async () => {
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: '1',
          expert: 'feature-builder',
          tiers: ['function'],
        }, // 缺 title
        {
          acceptance_criteria: ['验收判据'],
          local_id: '2',
          title: 'B',
          expert: 'feature-builder',
          tiers: ['function'],
          depends_on: ['ghost'],
        }, // 悬空引用
        {
          acceptance_criteria: ['验收判据'],
          local_id: '3',
          title: 'C',
          expert: 'feature-builder',
          tiers: ['function'],
          context: ['K without V'],
        }, // context 非法 KEY=VALUE
      ],
    })
    expect(r.ok).toBe(false)
    const errors = r.errors as ReadonlyArray<{
      index: number
      local_id?: string
      field: string
      code: string
      message: string
      fix_hint: string
    }>
    expect(errors).toHaveLength(3) // 一次性收集齐，非逐条短路
    expect(errors[0]).toMatchObject({
      index: 0,
      local_id: '1',
      field: 'title',
      fix_hint: expect.any(String),
    })
    expect(errors[1]).toMatchObject({
      index: 1,
      local_id: '2',
      field: 'depends_on',
      code: 'ERR_DEPENDENCY_DANGLING',
    })
    expect(errors[2]).toMatchObject({
      index: 2,
      local_id: '3',
      field: 'context',
      fix_hint: expect.stringContaining('KEY=VALUE'),
    })
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0) // 校验失败零落库
  })

  it('tiers 必填非空：缺席 / 空数组 → 逐项收集 + 零落库；词表外取值由 defineTool 前置校验拒（ToolArgsError，执行体不触达）', async () => {
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: '1',
          title: 'A',
          expert: 'feature-builder',
        }, // tiers 缺席
        {
          acceptance_criteria: ['验收判据'],
          local_id: '2',
          title: 'B',
          expert: 'feature-builder',
          tiers: [],
        }, // 空数组
      ],
    })
    expect(r.ok).toBe(false)
    const errors = r.errors as ReadonlyArray<{
      index: number
      field: string
      code: string
    }>
    expect(errors).toHaveLength(2)
    expect(errors[0]).toMatchObject({
      index: 0,
      field: 'tiers',
      code: 'ERR_TIERS_REQUIRED',
    })
    expect(errors[1]).toMatchObject({
      index: 1,
      field: 'tiers',
      code: 'ERR_TIERS_REQUIRED',
    })
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
    await expect(
      exec({
        slug: 'alpha',
        tasks: [
          {
            acceptance_criteria: ['验收判据'],
            local_id: '3',
            title: 'C',
            expert: 'feature-builder',
            tiers: ['ui', 'quantum'],
          },
        ],
      }),
    ).rejects.toThrow(ToolArgsError)
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
  })

  it('入参前置校验（defineTool）：slug 缺席/非字符串即拒 ToolArgsError，执行体不触达', async () => {
    await expect(
      exec({
        tasks: [
          {
            acceptance_criteria: ['验收判据'],
            local_id: '1',
            title: 'A',
            expert: 'x',
            tiers: ['function'],
          },
        ],
      }),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      exec({
        slug: 123,
        tasks: [
          {
            acceptance_criteria: ['验收判据'],
            local_id: '1',
            title: 'A',
            expert: 'x',
            tiers: ['function'],
          },
        ],
      }),
    ).rejects.toThrow(/slug/)
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
  })

  it('tasks 少于 1 项在执行点被拒（minItems 方言外——defineTool 前置校验放行空数组，执行点拒）', async () => {
    await expect(exec({ slug: 'alpha', tasks: [] })).rejects.toThrow(
      /tasks must be a non-empty array/,
    )
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
  })
})

describe('AC 建卡门（ERR_AC_REQUIRED，信封 field=acceptance_criteria）', () => {
  it('缺席/空数组/空白条目逐项收集 + local_id 回报 + message 区分两类 + 零落库', async () => {
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          local_id: '1',
          title: 'A',
          expert: 'feature-builder',
          tiers: ['function'],
        }, // AC 缺席
        {
          local_id: '2',
          title: 'B',
          expert: 'feature-builder',
          tiers: ['function'],
          acceptance_criteria: [],
        }, // 空数组
        {
          local_id: '3',
          title: 'C',
          expert: 'feature-builder',
          tiers: ['function'],
          acceptance_criteria: ['ok', ' '],
        }, // 空白条目
      ],
    })
    expect(r.ok).toBe(false)
    const errors = r.errors as ReadonlyArray<{
      index: number
      local_id?: string
      field: string
      code: string
      message: string
      fix_hint: string
    }>
    expect(errors).toHaveLength(3)
    for (const e of errors) {
      expect(e).toMatchObject({
        field: 'acceptance_criteria',
        code: 'ERR_AC_REQUIRED',
        local_id: expect.any(String),
        fix_hint: expect.any(String),
      })
    }
    expect(errors[0]).toMatchObject({ index: 0, local_id: '1' })
    expect(errors[1]).toMatchObject({ index: 1, local_id: '2' })
    expect(errors[2]).toMatchObject({ index: 2, local_id: '3' })
    expect(errors[0]!.message).toContain('缺席或为空数组')
    expect(errors[1]!.message).toContain('缺席或为空数组')
    expect(errors[2]!.message).toContain('第 2 条为空白')
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
  })
  it('形制不可解析项不入 items：其后各项（工具层与域层错误）index/local_id 仍对应原始入参位置', async () => {
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          local_id: 'bad',
          title: 'A',
          expert: 'feature-builder',
          tiers: ['function'],
          acceptance_criteria: ['x'],
          fix_of: {},
        }, // fix_of 缺 slug/local_id 对 → 形制不可解析，不入 items
        {
          local_id: 'noexp',
          title: 'B',
          tiers: ['function'],
          acceptance_criteria: ['x'],
        }, // 缺 expert → 工具层错，index 须 = 1
        {
          local_id: 'noac',
          title: 'C',
          expert: 'feature-builder',
          tiers: ['function'],
        }, // 缺 AC → 域层错，index 须 = 2
      ],
    })
    expect(r.ok).toBe(false)
    const errors = r.errors as ReadonlyArray<{
      index: number
      local_id?: string
      field: string
      code: string
    }>
    expect(errors).toHaveLength(3)
    expect(errors[0]).toMatchObject({
      index: 0,
      local_id: 'bad',
      field: 'fix_of',
      code: 'ERR_INPUT_CONTRACT',
    }) // 形制项自身按原始 index 报
    expect(errors[1]).toMatchObject({
      index: 1,
      local_id: 'noexp',
      field: 'expert',
      code: 'ERR_EXPERT_REQUIRED',
    })
    expect(errors[2]).toMatchObject({
      index: 2,
      local_id: 'noac',
      field: 'acceptance_criteria',
      code: 'ERR_AC_REQUIRED',
    })
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
  })
})

describe('批内环 + 重复 local_id', () => {
  it('批内 A↔B 环 → ERR_DEPENDENCY_CYCLE 一次性指出 + 零落库', async () => {
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: 'a',
          title: 'A',
          expert: 'feature-builder',
          tiers: ['function'],
          depends_on: ['b'],
        },
        {
          acceptance_criteria: ['验收判据'],
          local_id: 'b',
          title: 'B',
          expert: 'feature-builder',
          tiers: ['function'],
          depends_on: ['a'],
        },
      ],
    })
    expect(r.ok).toBe(false)
    const errors = r.errors as ReadonlyArray<{ code: string; message: string }>
    expect(errors[0]).toMatchObject({ code: 'ERR_DEPENDENCY_CYCLE' })
    expect(errors[0]!.message).toContain('a → b → a')
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
    expect(countRows(h, 'task_edges')).toBe(0)
  })

  it('批内重复 local_id 拒全批（ERR_DUP_LOCAL_ID）+ 零落库', async () => {
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: 'a',
          title: 'A',
          expert: 'feature-builder',
          tiers: ['function'],
        },
        {
          acceptance_criteria: ['验收判据'],
          local_id: 'a',
          title: 'A-dup',
          expert: 'feature-builder',
          tiers: ['function'],
        },
      ],
    })
    expect(r.ok).toBe(false)
    const errors = r.errors as ReadonlyArray<{
      code: string
      local_id?: string
    }>
    expect(errors[0]).toMatchObject({ code: 'ERR_DUP_LOCAL_ID', local_id: 'a' })
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
  })
})

describe('n=1 与 n≥1 同一实现：全过批两遍式单事务落库', () => {
  it('批内互引连边；reused 按条命中不阻断他条；tiers 落列', async () => {
    // 库内既有 fix 链源 + 活 fix 任务（与批条同型同 brief 同 context → reused 命中）
    const src = await import('../../host/domain/tasks/add.js').then((m) =>
      m.addTask(
        { db: h.db, events },
        {
          acceptanceCriteria: ['验收判据'],
          projectKey: h.projectKey,
          slug: 'alpha',
          title: 'S',
          type: 'coding-feature',
        },
      ),
    )
    h.db
      .prepare(
        `INSERT INTO task_tasks (id, slug, local_id, title, task_type, task_status, brief, ac_json, priority,
           scope_json, context_json, tiers, fix_of_task_id, complexity, project_key, created_at, updated_at)
         VALUES ('t-fix', 'alpha', 'f0', 'F', 'coding-fix', 'pending', '同文', NULL, NULL, NULL, '{}', NULL, ?, 'medium', ?, ?, ?)`,
      )
      .run(
        src.taskId,
        h.projectKey,
        '2026-01-01T00:00:00.000Z',
        '2026-01-01T00:00:00.000Z',
      )
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: 'fix-1',
          title: 'F',
          expert: 'bug-hunter',
          tiers: ['internal-api'],
          brief: '同文',
          context: [],
          fix_of: { slug: 'alpha', local_id: src.localId },
        },
        {
          acceptance_criteria: ['验收判据'],
          local_id: 'b',
          title: 'B',
          expert: 'feature-builder',
          tiers: ['internal-api'],
          depends_on: ['fix-1'],
        }, // 批内互引（含 reused 行）
        {
          acceptance_criteria: ['验收判据'],
          local_id: 'c',
          title: 'C',
          expert: 'feature-builder',
          tiers: ['function'],
        },
      ],
    })
    expect(r.ok).toBe(true)
    expect(r.summary).toMatchObject({ added: 2, reused: 1 })
    // 互引连通：b → a（reused 行 id 亦被批内引用解析命中）
    const results = r.results as ReadonlyArray<{
      localId: string
      taskId: string
      status: string
    }>
    const a = results.find((x) => x.localId === 'fix-1')!
    const b = results.find((x) => x.localId === 'b')!
    expect(a.status).toBe('reused')
    expect(b.status).toBe('added')
    const edge = h.db
      .prepare(
        `SELECT origin FROM task_edges WHERE task_id = ? AND prerequisite_id = ?`,
      )
      .get(b.taskId, a.taskId)
    expect(edge).toMatchObject({ origin: 'manual' })
    const facetsRow = h.db
      .prepare(`SELECT tiers FROM task_tasks WHERE id = ?`)
      .get(b.taskId) as { tiers: string }
    expect(JSON.parse(facetsRow.tiers)).toEqual(['internal-api'])
    expect(emitted).toContain(h.projectKey) // 写后事件发射
  })

  it('n=1 单条走同一信封与落库径（单事务 + 汇总 added=1）', async () => {
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          local_id: '1.1',
          title: 'A',
          expert: 'feature-builder',
          tiers: ['function'],
          brief: '正文',
          acceptance_criteria: ['AC-1'],
          priority: 'P1',
          complexity: 'high',
          scope: { created: ['x.ts'] },
          context: ['K=V'],
        },
      ],
    })
    expect(r.ok).toBe(true)
    expect(r.summary).toMatchObject({ added: 1, reused: 0 })
    const results = r.results as ReadonlyArray<{
      localId: string
      taskId: string
    }>
    const row = h.db
      .prepare(
        `SELECT task_type, expert, brief, ac_json, priority, complexity, scope_json, context_json, tiers FROM task_tasks WHERE id = ?`,
      )
      .get(results[0]!.taskId) as Record<string, string | null>
    expect(row).toMatchObject({
      task_type: '',
      expert: 'feature-builder',
      brief: '正文',
      priority: 'P1',
      complexity: 'high',
    })
    expect(JSON.parse(row.ac_json!)).toEqual(['AC-1'])
    expect(JSON.parse(row.tiers!)).toEqual(['function'])
    expect(JSON.parse(row.context_json!)).toEqual({ K: 'V' })
  })
})

describe('scope / context 形制逐条精确 + 零落库', () => {
  it('绝对路径/未知键/跨数组重复三错一次报全（专码逐条在场）', async () => {
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: '1',
          title: 'A',
          expert: 'feature-builder',
          tiers: ['function'],
          scope: { created: ['Z:\\abs\\path.ts'] },
        },
        {
          acceptance_criteria: ['验收判据'],
          local_id: '2',
          title: 'B',
          expert: 'feature-builder',
          tiers: ['function'],
          scope: { touched: ['x.ts'] },
        },
        {
          acceptance_criteria: ['验收判据'],
          local_id: '3',
          title: 'C',
          expert: 'feature-builder',
          tiers: ['function'],
          scope: { created: ['a.ts'], modified: ['a.ts'] },
        },
      ],
    })
    expect(r.ok).toBe(false)
    const errors = r.errors as ReadonlyArray<{
      index: number
      field: string
      code: string
    }>
    expect(errors).toHaveLength(3) // 收集制：三条形制错误一次报全
    expect(errors[0]).toMatchObject({
      index: 0,
      field: 'scope',
      code: 'ERR_SCOPE_ABSOLUTE_PATH',
    })
    expect(errors[1]).toMatchObject({
      index: 1,
      field: 'scope',
      code: 'ERR_SCOPE_UNKNOWN_KEY',
    })
    expect(errors[2]).toMatchObject({
      index: 2,
      field: 'scope',
      code: 'ERR_SCOPE_CROSS_ARRAY_DUP',
    })
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
  })

  it('context 重复键在工具解析层逐条收集（ERR_CONTEXT_INVALID）', async () => {
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: '1',
          title: 'A',
          expert: 'feature-builder',
          tiers: ['function'],
          context: ['K=1', 'K=2'],
        },
      ],
    })
    expect(r.ok).toBe(false)
    const errors = r.errors as ReadonlyArray<{
      index: number
      field: string
      code: string
      fix_hint: string
    }>
    expect(errors[0]).toMatchObject({
      index: 0,
      field: 'context',
      code: 'ERR_CONTEXT_INVALID',
    })
    expect(errors[0]!.fix_hint).toContain('KEY=VALUE')
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
  })
})

describe('fix_of 修复链（取代 source_task 对 + block_source 顶层键）', () => {
  it('block_source 缺省即 true：等待边（fix-chain）+ 源 auto-block + auto-block 记录；落库结果与现状三参数一致', async () => {
    const src = await import('../../host/domain/tasks/add.js').then((m) =>
      m.addTask(
        { db: h.db, events },
        {
          acceptanceCriteria: ['验收判据'],
          projectKey: h.projectKey,
          slug: 'alpha',
          title: 'S',
          type: 'coding-feature',
        },
      ),
    )
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: 'fix-1',
          title: 'F',
          expert: 'bug-hunter',
          tiers: ['internal-api'],
          fix_of: { slug: 'alpha', local_id: src.localId },
        },
      ],
    })
    expect(r.ok).toBe(true)
    const results = r.results as ReadonlyArray<{ taskId: string }>
    const fixId = results[0]!.taskId
    const edge = h.db
      .prepare(
        `SELECT origin FROM task_edges WHERE task_id = ? AND prerequisite_id = ?`,
      )
      .get(src.taskId, fixId) as { origin: string } | undefined
    expect(edge?.origin).toBe('fix-chain')
    const srcStatus = h.db
      .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
      .get(src.taskId) as { task_status: string }
    expect(srcStatus.task_status).toBe('blocked')
    const rec = h.db
      .prepare(
        `SELECT verb, actor FROM task_records WHERE task_id = ? AND verb = 'auto-block'`,
      )
      .get(src.taskId)
    expect(rec).toMatchObject({ verb: 'auto-block' })
    const fixRow = h.db
      .prepare(`SELECT fix_of_task_id FROM task_tasks WHERE id = ?`)
      .get(fixId) as { fix_of_task_id: string }
    expect(fixRow.fix_of_task_id).toBe(src.taskId)
  })

  it('block_source: false → disc 径：零等待边、源不阻塞；local_id 须 disc 形制', async () => {
    const src = await import('../../host/domain/tasks/add.js').then((m) =>
      m.addTask(
        { db: h.db, events },
        {
          acceptanceCriteria: ['验收判据'],
          projectKey: h.projectKey,
          slug: 'alpha',
          title: 'S',
          type: 'coding-feature',
        },
      ),
    )
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: 'disc-1',
          title: 'D',
          expert: 'refactor-surgeon',
          tiers: ['function'],
          fix_of: { slug: 'alpha', local_id: src.localId, block_source: false },
        },
      ],
    })
    expect(r.ok).toBe(true)
    const edges = h.db
      .prepare(`SELECT COUNT(*) AS n FROM task_edges WHERE prerequisite_id = ?`)
      .get(src.taskId) as { n: number }
    expect(edges.n).toBe(0)
    const srcStatus = h.db
      .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
      .get(src.taskId) as { task_status: string }
    expect(srcStatus.task_status).toBe('pending')
  })

  it('带 fix_of 项 local_id 形制不符（fix 项非 fix-N / disc 项非 disc-N）→ 建卡被拒且错误写明形制 + 零落库', async () => {
    const src = await import('../../host/domain/tasks/add.js').then((m) =>
      m.addTask(
        { db: h.db, events },
        {
          acceptanceCriteria: ['验收判据'],
          projectKey: h.projectKey,
          slug: 'alpha',
          title: 'S',
          type: 'coding-feature',
        },
      ),
    )
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: 'f1',
          title: 'F',
          expert: 'bug-hunter',
          tiers: ['internal-api'],
          fix_of: { slug: 'alpha', local_id: src.localId, block_source: true },
        },
        {
          acceptance_criteria: ['验收判据'],
          local_id: 'd1',
          title: 'D',
          expert: 'refactor-surgeon',
          tiers: ['function'],
          fix_of: { slug: 'alpha', local_id: src.localId, block_source: false },
        },
      ],
    })
    expect(r.ok).toBe(false)
    const errors = r.errors as ReadonlyArray<{
      index: number
      field: string
      code: string
      message: string
    }>
    expect(errors).toHaveLength(2)
    expect(errors[0]).toMatchObject({
      index: 0,
      field: 'local_id',
      code: 'ERR_FIX_LOCAL_ID_FORM',
    })
    expect(errors[0]!.message).toContain('fix-<n>')
    expect(errors[1]).toMatchObject({
      index: 1,
      field: 'local_id',
      code: 'ERR_FIX_LOCAL_ID_FORM',
    })
    expect(errors[1]!.message).toContain('disc-<n>')
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(1) // 仅库内既有源
  })

  it('修复链深上限：沿 fix_of_task_id 上溯，第 7 级 fix 拒收（整批零写入）+ 错误带链', async () => {
    const { addTask } = await import('../../host/domain/tasks/add.js')
    const src = await addTask(
      { db: h.db, events },
      {
        acceptanceCriteria: ['验收判据'],
        projectKey: h.projectKey,
        slug: 'alpha',
        title: 'S',
        type: 'coding-feature',
      },
    )
    let sourceLocalId = src.localId
    for (let i = 1; i <= 6; i++) {
      const fix = await addTask(
        { db: h.db, events },
        {
          acceptanceCriteria: ['验收判据'],
          projectKey: h.projectKey,
          slug: 'alpha',
          title: `F${i}`,
          type: 'coding-fix',
          sourceTask: { slug: 'alpha', localId: sourceLocalId },
          blockSource: true,
        },
      )
      sourceLocalId = fix.localId // fix-1 → fix-2 → … → fix-6（fix_of 列逐级上指）
    }
    expect(sourceLocalId).toBe('fix-6')
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: 'fix-7',
          title: 'F7',
          expert: 'bug-hunter',
          tiers: ['internal-api'],
          fix_of: { slug: 'alpha', local_id: sourceLocalId },
        },
      ],
    })
    expect(r.ok).toBe(false)
    const errors = r.errors as ReadonlyArray<{
      field: string
      code: string
      message: string
    }>
    expect(errors[0]).toMatchObject({
      field: 'fix_of',
      code: 'ERR_CHAIN_DEPTH_EXCEEDED',
    })
    expect(errors[0]!.message).toContain('上限 6')
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(7) // S + fix-1..6，第 7 级零写入
  })

  it('disc 继任不耗深：fix 链 6 级后经 disc 继任再派 fix 仍受上限约束但 disc 不计深', async () => {
    const { addTask } = await import('../../host/domain/tasks/add.js')
    const src = await addTask(
      { db: h.db, events },
      {
        acceptanceCriteria: ['验收判据'],
        projectKey: h.projectKey,
        slug: 'alpha',
        title: 'S',
        type: 'coding-feature',
      },
    )
    await addTask(
      { db: h.db, events },
      {
        acceptanceCriteria: ['验收判据'],
        projectKey: h.projectKey,
        slug: 'alpha',
        title: 'F1',
        type: 'coding-fix',
        sourceTask: { slug: 'alpha', localId: src.localId },
        blockSource: true,
      },
    )
    // disc 继任（未阻塞源上派——不耗深、不建等待边）
    const s2 = await addTask(
      { db: h.db, events },
      {
        acceptanceCriteria: ['验收判据'],
        projectKey: h.projectKey,
        slug: 'alpha',
        title: 'S2',
        type: 'coding-feature',
      },
    )
    await addTask(
      { db: h.db, events },
      {
        acceptanceCriteria: ['验收判据'],
        projectKey: h.projectKey,
        slug: 'alpha',
        title: 'D',
        type: 'coding-enhancement',
        sourceTask: { slug: 'alpha', localId: s2.localId },
      },
    )
    // disc 继任上再派 fix：链深只计 fix 祖先（fix-1）= 2 ≤ 6 → 放行
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: 'fix-2',
          title: 'F2',
          expert: 'bug-hunter',
          tiers: ['internal-api'],
          fix_of: { slug: 'alpha', local_id: 'disc-1' },
        },
      ],
    })
    expect(r.ok).toBe(true)
  })

  it('fix_of 成对条件：blocked 源 + block_source false → ERR_BLOCK_SOURCE_REQUIRED 拒收', async () => {
    const { addTask } = await import('../../host/domain/tasks/add.js')
    const src = await addTask(
      { db: h.db, events },
      {
        acceptanceCriteria: ['验收判据'],
        projectKey: h.projectKey,
        slug: 'alpha',
        title: 'S',
        type: 'coding-feature',
      },
    )
    h.db
      .prepare(`UPDATE task_tasks SET task_status = 'blocked' WHERE id = ?`)
      .run(src.taskId)
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: 'disc-1',
          title: 'D',
          expert: 'refactor-surgeon',
          tiers: ['function'],
          fix_of: { slug: 'alpha', local_id: src.localId, block_source: false },
        },
      ],
    })
    expect(r.ok).toBe(false)
    const errors = r.errors as ReadonlyArray<{ code: string }>
    expect(errors[0]).toMatchObject({ code: 'ERR_BLOCK_SOURCE_REQUIRED' })
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(1)
  })

  // bug 0de1f459：建卡面对「源已终态」的口径——fix 径（block_source=true，工具缺省）拒收零副作用；
  // disc 径（block_source=false）放行且源状态不动（disc = 不挂等待边、不阻塞源的整改继任）。
  const completedSource = async (): Promise<{
    taskId: string
    localId: string
  }> => {
    const src = await import('../../host/domain/tasks/add.js').then((m) =>
      m.addTask(
        { db: h.db, events },
        {
          acceptanceCriteria: ['验收判据'],
          projectKey: h.projectKey,
          slug: 'alpha',
          title: 'S',
          type: 'coding-feature',
        },
      ),
    )
    h.db
      .prepare(`UPDATE task_tasks SET task_status = 'completed' WHERE id = ?`)
      .run(src.taskId)
    return { taskId: src.taskId, localId: src.localId }
  }

  it('bug: 终态源 + fix 径（fix_of 缺省 block_source=true）→ ERR_BLOCK_SOURCE_TERMINAL 拒收，源保持 completed、零边零落库', async () => {
    const src = await completedSource()
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: 'fix-1',
          title: 'F',
          expert: 'bug-hunter',
          tiers: ['internal-api'],
          fix_of: { slug: 'alpha', local_id: src.localId },
        },
      ],
    })
    expect(r.ok).toBe(false)
    expect(
      (r.errors as ReadonlyArray<{ code: string; fix_hint: string }>)[0],
    ).toMatchObject({ code: 'ERR_BLOCK_SOURCE_TERMINAL' })
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(1)
    const srcStatus = h.db
      .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
      .get(src.taskId) as { task_status: string }
    expect(srcStatus.task_status).toBe('completed')
    const edges = h.db
      .prepare(
        `SELECT COUNT(*) AS n FROM task_edges WHERE task_id = ? OR prerequisite_id = ?`,
      )
      .get(src.taskId, src.taskId) as { n: number }
    expect(edges.n).toBe(0)
    expect(
      h.db
        .prepare(
          `SELECT COUNT(*) AS n FROM task_records WHERE task_id = ? AND verb = 'auto-block'`,
        )
        .get(src.taskId),
    ).toEqual({ n: 0 })
  })

  it('bug: 终态源 + disc 径（block_source=false）→ 放行建成，源保持 completed、零等待边', async () => {
    const src = await completedSource()
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: 'disc-1',
          title: 'D',
          expert: 'bug-hunter',
          tiers: ['internal-api'],
          fix_of: { slug: 'alpha', local_id: src.localId, block_source: false },
        },
      ],
    })
    expect(r.ok).toBe(true)
    const srcStatus = h.db
      .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
      .get(src.taskId) as { task_status: string }
    expect(srcStatus.task_status).toBe('completed')
    const edges = h.db
      .prepare(`SELECT COUNT(*) AS n FROM task_edges WHERE prerequisite_id = ?`)
      .get(src.taskId) as { n: number }
    expect(edges.n).toBe(0)
  })

  it('在飞源 + disc 径 → 放行（disc 不挂等待边，源状态不限）；在飞源 + fix 径 → ERR_BLOCK_SOURCE_IN_PROGRESS', async () => {
    const src = await import('../../host/domain/tasks/add.js').then((m) =>
      m.addTask(
        { db: h.db, events },
        {
          acceptanceCriteria: ['验收判据'],
          projectKey: h.projectKey,
          slug: 'alpha',
          title: 'S',
          type: 'coding-feature',
        },
      ),
    )
    h.db
      .prepare(`UPDATE task_tasks SET task_status = 'in_progress' WHERE id = ?`)
      .run(src.taskId)
    const disc = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: 'disc-1',
          title: 'D',
          expert: 'bug-hunter',
          tiers: ['internal-api'],
          fix_of: { slug: 'alpha', local_id: src.localId, block_source: false },
        },
      ],
    })
    expect(disc.ok).toBe(true)
    const fix = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: 'fix-1',
          title: 'F',
          expert: 'bug-hunter',
          tiers: ['internal-api'],
          fix_of: { slug: 'alpha', local_id: src.localId, block_source: true },
        },
      ],
    })
    expect(fix.ok).toBe(false)
    const fixErr = (
      fix.errors as ReadonlyArray<{ code: string; message: string }>
    )[0]!
    expect(fixErr).toMatchObject({ code: 'ERR_BLOCK_SOURCE_IN_PROGRESS' })
    expect(fixErr.message).not.toContain('在飞')
    expect(fixErr.message).toContain('正在执行')
  })

  it('InvalidTransitionError（tool 面 + in_progress）message 不含「在飞」（文案改版——text-changes §4）', () => {
    const err = new InvalidTransitionError({
      current: 'in_progress',
      to: 'completed',
      face: 'tool',
      allowed: ['suspended', 'interrupted'],
    })
    expect(err.message).not.toContain('在飞')
    expect(err.message).toContain('任务执行中')
  })

  it('BlockSourceInProgressError message 不含「在飞」（文案改版——text-changes §4）', () => {
    const err = new BlockSourceInProgressError({
      projectKey: h.projectKey,
      taskRef: { slug: 'alpha', localId: '1' },
      taskStatus: 'in_progress',
    })
    expect(err.message).not.toContain('在飞')
    expect(err.message).toContain('正在执行')
  })
})

describe('expert 必填与校验（仅工具层——task-loop-expert-carried-tasks）', () => {
  it('expert 缺席逐项收集（ERR_EXPERT_REQUIRED）+ 零落库', async () => {
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: '1',
          title: 'A',
          tiers: ['function'],
        },
        {
          acceptance_criteria: ['验收判据'],
          local_id: '2',
          title: 'B',
          tiers: ['function'],
        },
      ],
    })
    expect(r.ok).toBe(false)
    const errors = r.errors as ReadonlyArray<{
      index: number
      field: string
      code: string
    }>
    expect(errors).toHaveLength(2)
    expect(errors[0]).toMatchObject({
      index: 0,
      field: 'expert',
      code: 'ERR_EXPERT_REQUIRED',
    })
    expect(errors[1]).toMatchObject({
      index: 1,
      field: 'expert',
      code: 'ERR_EXPERT_REQUIRED',
    })
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
  })

  it('键形制非法（^[a-z][a-z0-9-]*$ 之外）逐项收集（ERR_EXPERT_INVALID）', async () => {
    const r = await exec({
      slug: 'alpha',
      tasks: [
        {
          acceptance_criteria: ['验收判据'],
          local_id: '1',
          title: 'A',
          expert: 'Bad_Key',
          tiers: ['function'],
        },
      ],
    })
    expect(r.ok).toBe(false)
    expect((r.errors as ReadonlyArray<{ code: string }>)[0]).toMatchObject({
      field: 'expert',
      code: 'ERR_EXPERT_INVALID',
    })
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
  })

  it('专家查询应答在场：不存在的键被拒（ERR_EXPERT_UNAVAILABLE），错误文本列出当前可用专家键', async () => {
    const service = createTasksService({
      db: h.db,
      events,
      resolveWsPath: () => '',
    })
    const stubEmit: PluginEventEmit = (event, payload) => {
      if (event === FORGE_EXPERT_PROFILE_QUERY) {
        const key = (payload as { key: string }).key
        return key === 'ui-craftsman'
          ? { name: key, personaMd: 'x' }
          : { miss: 'not-found' as const }
      }
      if (event === FORGE_EXPERT_LIST_QUERY)
        return [
          { key: 'ui-craftsman', title: 'x' },
          { key: 'tech-writer', title: 'x' },
        ]
      return undefined
    }
    const tool = createAddTasksTool({
      tasks: service,
      resolveProjectKey: () => h.projectKey,
      expertQueryEmitOf: () => stubEmit,
    })
    const r = (await tool.execute(
      {
        slug: 'alpha',
        tasks: [
          {
            acceptance_criteria: ['验收判据'],
            local_id: '1',
            title: 'A',
            expert: 'ghost-key',
            tiers: ['function'],
          },
        ],
      },
      {},
    )) as { ok: boolean; errors?: Array<{ code: string; message: string }> }
    expect(r.ok).toBe(false)
    expect(r.errors![0]).toMatchObject({
      field: 'expert',
      code: 'ERR_EXPERT_UNAVAILABLE',
    })
    expect(r.errors![0]!.message).toContain('ui-craftsman, tech-writer')
    expect(countRows(h, 'task_tasks', 'alpha')).toBe(0)
  })

  it('专家查询应答在场：存在且启用的键放行落列；池未装载（expertQueryEmitOf 返回 undefined）只校验键格式', async () => {
    const service = createTasksService({
      db: h.db,
      events,
      resolveWsPath: () => '',
    })
    const stubEmit: PluginEventEmit = (event, payload) => {
      if (event === FORGE_EXPERT_PROFILE_QUERY) {
        const key = (payload as { key: string }).key
        return { name: key, personaMd: 'x' }
      }
      if (event === FORGE_EXPERT_LIST_QUERY)
        return [{ key: 'ui-craftsman', title: 'x' }]
      return undefined
    }
    const present = createAddTasksTool({
      tasks: service,
      resolveProjectKey: () => h.projectKey,
      expertQueryEmitOf: () => stubEmit,
    })
    const r1 = (await present.execute(
      {
        slug: 'alpha',
        tasks: [
          {
            acceptance_criteria: ['验收判据'],
            local_id: '1',
            title: 'A',
            expert: 'ui-craftsman',
            tiers: ['function'],
          },
        ],
      },
      {},
    )) as { ok: boolean }
    expect(r1.ok).toBe(true)
    const row = h.db
      .prepare(
        `SELECT expert FROM task_tasks WHERE local_id = '1' AND slug = 'alpha'`,
      )
      .get() as { expert: string | null }
    expect(row.expert).toBe('ui-craftsman')
    const absent = createAddTasksTool({
      tasks: service,
      resolveProjectKey: () => h.projectKey,
      expertQueryEmitOf: () => undefined,
    })
    const r2 = (await absent.execute(
      {
        slug: 'alpha',
        tasks: [
          {
            acceptance_criteria: ['验收判据'],
            local_id: '2',
            title: 'B',
            expert: 'not-registered-anywhere',
            tiers: ['function'],
          },
        ],
      },
      {},
    )) as { ok: boolean }
    expect(r2.ok).toBe(true)
  })
})

describe('成功回执 render 面含 spec 拆解复核提示（固定文本，不条件化）', () => {
  const REVIEW_HINT = '本批由 spec 拆解而来时，派发前委派 task-reviewer 复核'

  it('成功支 render 输出含复核提示；失败支不含', () => {
    const tool = createAddTasksTool({
      tasks: createTasksService({ db: h.db, events, resolveWsPath: () => '' }),
      resolveProjectKey: () => h.projectKey,
    })
    const okText = tool.output
      .render({}, {
        ok: true,
        slug: 'alpha',
        summary: { added: 1, reused: 0 },
        results: [],
      } as Parameters<typeof tool.output.render>[1])
      .map((p) => ('text' in p ? p.text : ''))
      .join('\n')
    expect(okText).toContain(REVIEW_HINT)
    const failText = tool.output
      .render({}, {
        ok: false,
        slug: 'alpha',
        errors: [],
      } as Parameters<typeof tool.output.render>[1])
      .map((p) => ('text' in p ? p.text : ''))
      .join('\n')
    expect(failText).not.toContain(REVIEW_HINT)
  })

  it('提示不打在工具 description 上（description 另有字符串 pin，零污染）', () => {
    expect(ADD_TASKS_DESCRIPTION).not.toContain('task-reviewer')
    expect(ADD_TASKS_DESCRIPTION).not.toContain(REVIEW_HINT)
  })
})

describe('ADD_TASKS_DESCRIPTION（规则清单全文落位 + 描述同判据）', () => {
  it('规则 1-9 逐条在场且与工具校验面同源', () => {
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      expect(ADD_TASKS_DESCRIPTION).toContain(`${n}.`)
    }
    expect(ADD_TASKS_DESCRIPTION).toContain('local_id')
    expect(ADD_TASKS_DESCRIPTION).toContain('KEY=VALUE')
    expect(ADD_TASKS_DESCRIPTION).toContain('VERBATIM')
    expect(ADD_TASKS_DESCRIPTION).toContain('fix_of')
  })

  it('description 不出现枚举字面量串 / 类型词 / 数字上下界（task-tools-card-query 同步判据）', () => {
    expect(ADD_TASKS_DESCRIPTION).not.toMatch(/P0\|P1\|P2|low\|medium\|high/)
    expect(ADD_TASKS_DESCRIPTION).not.toMatch(/\b(string|boolean|object)\b/)
    expect(ADD_TASKS_DESCRIPTION).not.toMatch(/\b0-1\b/)
  })

  it('退役参数名判读零命中（反引号内 / 代码块内 / 冒号前缀键位）', () => {
    for (const retired of [
      '`before`',
      'estimated_time:',
      '`estimated_time`',
      '`breaking`',
      '`coverage_threshold`',
      '`source_task_slug`',
      '`source_task_local_id`',
      '`block_source`',
    ]) {
      expect(ADD_TASKS_DESCRIPTION).not.toContain(retired)
    }
  })
})
