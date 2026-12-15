// update_task 收口测试（task-tools-card-query Goal #3——depends_on {add, remove} 增量调整 +
// tiers 可改 + 前置边 origin 标注 + description 判据）：工具层增量语义（读当前前置边 →
// 校验 → 终集传域动词整体置换、存活边保留原 origin）。
import { beforeEach, describe, expect, it } from 'vitest'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import { isForgeToolFailure } from '@dsh-forge/lib-api/tools/format'
import {
  ADD_TASKS_DESCRIPTION,
  createAddTasksTool,
} from '../../host/tools/add-tasks.js'
import { createListTasksTool } from '../../host/tools/list-tasks.js'
import { createQueryTaskTool } from '../../host/tools/query-task.js'
import { createUpdateTaskTool } from '../../host/tools/update-task.js'
import type { TasksService } from '../../host/domain/tasks/service.js'
import {
  createTasksHarness,
  seedEdge,
  seedTask,
  type TasksHarness,
} from '../domain-tasks/harness.js'
import {
  FORGE_EXPERT_LIST_QUERY,
  FORGE_EXPERT_PROFILE_QUERY,
  type PluginEventEmit,
} from '@dsh-forge/lib-api/plugin-events'

let h: TasksHarness

beforeEach(() => {
  h = createTasksHarness()
})

function updateTool(expertQueryEmit?: PluginEventEmit) {
  return createUpdateTaskTool({
    verbDeps: h.verbDeps,
    resolveProjectKey: () => h.projectKey,
    // 替身：专家查询发射缝（M2——校验经 forge/expert-profile-query 查询事件现查）
    ...(expertQueryEmit !== undefined
      ? { expertQueryEmitOf: () => expertQueryEmit }
      : {}),
  })
}

function queryTool() {
  return createQueryTaskTool({
    verbDeps: h.verbDeps,
    resolveProjectKey: () => h.projectKey,
  })
}

function edgesOf(waiterId: string): { local_id: string; origin: string }[] {
  return h.db
    .prepare(
      `SELECT t.local_id AS local_id, e.origin AS origin FROM task_edges e JOIN task_tasks t ON t.id = e.prerequisite_id
       WHERE e.task_id = ? ORDER BY t.local_id`,
    )
    .all(waiterId) as { local_id: string; origin: string }[]
}

function statusOf(taskId: string): string {
  return (
    h.db
      .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
      .get(taskId) as { task_status: string }
  ).task_status
}

describe('update_task schema 收口（15 → 12）', () => {
  it('顶层属性恰为 12 项且次序固定；必填 = slug + local_id', () => {
    const t = updateTool()
    expect(
      Object.keys(t.parameters.properties as Record<string, object>),
    ).toEqual([
      'slug',
      'local_id',
      'title',
      'expert',
      'priority',
      'complexity',
      'brief',
      'acceptance_criteria',
      'scope',
      'tiers',
      'context',
      'depends_on',
    ])
    expect(t.parameters.required).toEqual(['slug', 'local_id'])
  })

  it('退役键零残留：type / estimated_time / coverage_threshold / depends_on_append 不在 schema', () => {
    for (const retired of [
      'type',
      'estimated_time',
      'coverage_threshold',
      'depends_on_append',
    ]) {
      expect(
        Object.keys(
          updateTool().parameters.properties as Record<string, object>,
        ),
      ).not.toContain(retired)
    }
  })

  it('depends_on 声明为含 add、remove 两键的对象；scope 逐键给出类型与说明', () => {
    const p = updateTool().parameters.properties as Record<
      string,
      {
        type?: string
        description?: string
        properties?: Record<string, { type?: string; description?: string }>
      }
    >
    expect(p['depends_on']!.type).toBe('object')
    expect(Object.keys(p['depends_on']!.properties!)).toEqual(['add', 'remove'])
    expect(p['depends_on']!.properties!['add']!.type).toBe('array')
    expect(p['depends_on']!.properties!['remove']!.type).toBe('array')
    expect(p['scope']!.type).toBe('object')
    for (const key of ['created', 'modified', 'removed']) {
      expect(p['scope']!.properties![key]!.type).toBe('array')
      expect(p['scope']!.properties![key]!.description?.length).toBeGreaterThan(
        0,
      )
    }
  })
})

describe('update_task depends_on 增量调整', () => {
  it('add 追加前置：新增边落库（origin manual），原有边保持不变', async () => {
    const a = seedTask(h, 'alpha', 'a')
    const b = seedTask(h, 'alpha', 'b')
    const t = seedTask(h, 'alpha', '1')
    seedEdge(h, t, a)
    await updateTool().execute(
      { slug: 'alpha', local_id: '1', depends_on: { add: ['b'] } },
      {},
    )
    expect(edgesOf(t)).toEqual([
      { local_id: 'a', origin: 'manual' },
      { local_id: 'b', origin: 'manual' },
    ])
    void b
  })

  it('remove 移除前置：被指名的边删除，其余边保持不变（存量 before 手动边同径可移除）', async () => {
    const a = seedTask(h, 'alpha', 'a')
    const b = seedTask(h, 'alpha', 'b')
    const t = seedTask(h, 'alpha', '1')
    seedEdge(h, t, a) // before 建出的手动边
    seedEdge(h, t, b)
    await updateTool().execute(
      { slug: 'alpha', local_id: '1', depends_on: { remove: ['a'] } },
      {},
    )
    expect(edgesOf(t)).toEqual([{ local_id: 'b', origin: 'manual' }])
  })

  it('修复任务对修复链等待边 add/remove 照常生效；remove 后修复关系不变', async () => {
    const src = seedTask(h, 'alpha', '1')
    const fixId = seedTask(h, 'alpha', 'fix-1', {
      type: 'coding-fix',
      fixOfTaskId: src,
    })
    seedEdge(h, src, fixId, 'fix-chain') // 修复链等待边
    seedTask(h, 'alpha', '2')
    await updateTool().execute(
      { slug: 'alpha', local_id: '1', depends_on: { add: ['2'] } },
      {},
    )
    expect(edgesOf(src)).toEqual([
      { local_id: '2', origin: 'manual' },
      { local_id: 'fix-1', origin: 'fix-chain' },
    ])
    await updateTool().execute(
      { slug: 'alpha', local_id: '1', depends_on: { remove: ['fix-1'] } },
      {},
    )
    expect(edgesOf(src)).toEqual([{ local_id: '2', origin: 'manual' }])
    const rel = h.db
      .prepare(`SELECT fix_of_task_id FROM task_tasks WHERE id = ?`)
      .get(fixId) as { fix_of_task_id: string | null }
    expect(rel.fix_of_task_id).toBe(src) // 修复关系列不动——仍按修复任务结算
  })

  it('场景用例：来源任务移除修复链等待边后，blocked 且其余前置全部满足 → 自动恢复 pending', async () => {
    const fix = seedTask(h, 'alpha', 'fix-1', { status: 'completed' })
    const other = seedTask(h, 'alpha', '2', { status: 'completed' })
    const src = seedTask(h, 'alpha', '1', { status: 'blocked' })
    seedEdge(h, src, fix, 'fix-chain')
    seedEdge(h, src, other)
    await updateTool().execute(
      { slug: 'alpha', local_id: '1', depends_on: { remove: ['fix-1'] } },
      {},
    )
    expect(statusOf(src)).toBe('pending')
  })

  it('前置被判废的等待方：remove 掉被判废前置后恢复 pending（认领门解除）', async () => {
    const bad = seedTask(h, 'alpha', 'bad', { status: 'rejected' })
    const t = seedTask(h, 'alpha', '1', { status: 'blocked' })
    seedEdge(h, t, bad)
    await updateTool().execute(
      { slug: 'alpha', local_id: '1', depends_on: { remove: ['bad'] } },
      {},
    )
    expect(statusOf(t)).toBe('pending')
  })

  it('add 指向已是前置的 local_id：幂等，不报错也不新增边', async () => {
    const a = seedTask(h, 'alpha', 'a')
    const t = seedTask(h, 'alpha', '1')
    seedEdge(h, t, a)
    const r = await updateTool().execute(
      { slug: 'alpha', local_id: '1', depends_on: { add: ['a'] } },
      {},
    )
    expect(edgesOf(t)).toEqual([{ local_id: 'a', origin: 'manual' }])
    expect((r as { prerequisites: { slug: string }[] }).prerequisites).toEqual([
      { slug: 'alpha', localId: 'a', taskStatus: 'pending', origin: 'manual' },
    ])
  })

  it('remove 指向当前不是前置的 local_id：调用被拒，错误信息指认该 local_id', async () => {
    seedTask(h, 'alpha', 'ghost')
    seedTask(h, 'alpha', '1')
    await expect(
      updateTool().execute(
        { slug: 'alpha', local_id: '1', depends_on: { remove: ['ghost'] } },
        {},
      ),
    ).rejects.toThrow(/ghost/)
  })

  it('add 与 remove 同时缺省或均为空数组：被拒', async () => {
    seedTask(h, 'alpha', '1')
    await expect(
      updateTool().execute(
        { slug: 'alpha', local_id: '1', depends_on: {} },
        {},
      ),
    ).rejects.toThrow(/at least one non-empty/)
    await expect(
      updateTool().execute(
        { slug: 'alpha', local_id: '1', depends_on: { add: [], remove: [] } },
        {},
      ),
    ).rejects.toThrow(/at least one non-empty/)
  })

  it('add 与 remove 含同一 local_id：被拒', async () => {
    seedTask(h, 'alpha', '1')
    await expect(
      updateTool().execute(
        {
          slug: 'alpha',
          local_id: '1',
          depends_on: { add: ['x'], remove: ['x'] },
        },
        {},
      ),
    ).rejects.toThrow(/both depends_on/)
  })

  it('增删后成环：typed 域错误收敛为失败 DTO 且依赖边不变，错误信息列出环路径', async () => {
    const t = seedTask(h, 'alpha', '1')
    const m = seedTask(h, 'alpha', '2')
    seedEdge(h, m, t) // 2 等 1；再让 1 等 2 即成环
    const before = edgesOf(t)
    const r = (await updateTool()
      .execute({ slug: 'alpha', local_id: '1', depends_on: { add: ['2'] } }, {})
      .catch(() => undefined)) as { message?: string }
    expect(isForgeToolFailure(r)).toBe(true)
    expect(r.message).toContain('→')
    expect(edgesOf(t)).toEqual(before)
  })

  it('depends_on 引用不在同容器的前置：typed 域错误收敛为失败 DTO，错误信息指认该 local_id', async () => {
    seedTask(h, 'beta', 'x')
    seedTask(h, 'alpha', '1')
    const r = (await updateTool().execute(
      { slug: 'alpha', local_id: '1', depends_on: { add: ['x'] } },
      {},
    )) as { message?: string }
    expect(isForgeToolFailure(r)).toBe(true)
    expect(r.message).toMatch(/任务未命中：alpha\/x/)
  })
})

describe('update_task 前置边 origin 标注', () => {
  it('返回的前置节每条边标 origin；query_task 前置节渲染 origin', async () => {
    const a = seedTask(h, 'alpha', 'a', { status: 'completed' })
    const f = seedTask(h, 'alpha', 'fix-1', { status: 'pending' })
    const t = seedTask(h, 'alpha', '1')
    seedEdge(h, t, a, 'manual')
    seedEdge(h, t, f, 'fix-chain')
    const r = (await updateTool().execute(
      { slug: 'alpha', local_id: '1', title: '改' },
      {},
    )) as {
      prerequisites: {
        slug: string
        localId: string
        taskStatus: string
        origin: string
      }[]
    }
    expect(r.prerequisites).toContainEqual({
      slug: 'alpha',
      localId: 'a',
      taskStatus: 'completed',
      origin: 'manual',
    })
    expect(r.prerequisites).toContainEqual({
      slug: 'alpha',
      localId: 'fix-1',
      taskStatus: 'pending',
      origin: 'fix-chain',
    })
    const query = queryTool()
    const rendered = query.output.render(
      {},
      (await query.execute({ slug: 'alpha', local_id: '1' }, {})) as Parameters<
        typeof query.output.render
      >[1],
    )
    const first = rendered[0]!
    const text = 'text' in first ? first.text : ''
    expect(text).toContain('[completed] (manual)')
    expect(text).toContain('[pending] (fix-chain)')
  })
})

describe('update_task tiers 可改（取值校验同建卡）', () => {
  it('合法取值落列；空数组执行点拒；词表外取值前置校验拒（作者方言 enum——ToolArgsError）', async () => {
    const t = seedTask(h, 'alpha', '1')
    await updateTool().execute(
      { slug: 'alpha', local_id: '1', tiers: ['internal-api', 'function'] },
      {},
    )
    const row = h.db
      .prepare(`SELECT tiers FROM task_tasks WHERE id = ?`)
      .get(t) as { tiers: string | null }
    expect(JSON.parse(row.tiers!)).toEqual(['internal-api', 'function'])
    await expect(
      updateTool().execute({ slug: 'alpha', local_id: '1', tiers: [] }, {}),
    ).rejects.toThrow(/non-empty/)
    await expect(
      updateTool().execute(
        { slug: 'alpha', local_id: '1', tiers: ['quantum'] },
        {},
      ),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      updateTool().execute(
        { slug: 'alpha', local_id: '1', tiers: ['quantum'] },
        {},
      ),
    ).rejects.toThrow(/tiers\[0\]/)
  })
})

describe('update_task expert 可改（校验同建卡——task-loop-expert-carried-tasks）', () => {
  /** 专家查询替身（serial 发射面——ui-craftsman 命中档案，其余 { miss: 'not-found' }） */
  const stubEmit: PluginEventEmit = (event, payload) => {
    if (event === FORGE_EXPERT_PROFILE_QUERY) {
      const key = (payload as { key: string }).key
      return key === 'ui-craftsman'
        ? { name: key, personaMd: 'x' }
        : { miss: 'not-found' }
    }
    if (event === FORGE_EXPERT_LIST_QUERY)
      return [
        { key: 'ui-craftsman', title: 'x' },
        { key: 'tech-writer', title: 'x' },
      ]
    return undefined
  }

  it('合法键落 expert 列；list_tasks 卡与 query_task 快照携带 expert', async () => {
    seedTask(h, 'alpha', '1')
    await updateTool(stubEmit).execute(
      { slug: 'alpha', local_id: '1', expert: 'ui-craftsman' },
      {},
    )
    const row = h.db
      .prepare(
        `SELECT expert FROM task_tasks WHERE local_id = '1' AND slug = 'alpha'`,
      )
      .get() as { expert: string | null }
    expect(row.expert).toBe('ui-craftsman')
    const q = createQueryTaskTool({
      verbDeps: h.verbDeps,
      resolveProjectKey: () => h.projectKey,
    })
    const r = (await q.execute({ slug: 'alpha', local_id: '1' }, {})) as {
      task: { expert?: string }
    }
    expect(r.task.expert).toBe('ui-craftsman')
    const l = createListTasksTool({
      verbDeps: h.verbDeps,
      resolveProjectKey: () => h.projectKey,
    })
    const { cards } = (await l.execute({ slug: 'alpha' }, {})) as {
      cards: Array<{ localId: string; expert?: string }>
    }
    const card = cards.find((c) => c.localId === '1')
    expect(card?.expert).toBe('ui-craftsman')
  })

  it('专家服务在场：不存在的键被拒，错误文本列出当前可用专家键', async () => {
    seedTask(h, 'alpha', '1')
    await expect(
      updateTool(stubEmit).execute(
        { slug: 'alpha', local_id: '1', expert: 'ghost-key' },
        {},
      ),
    ).rejects.toThrow(/ghost-key.*ui-craftsman, tech-writer/s)
  })

  it('键形制非法被拒（^[a-z][a-z0-9-]*$）', async () => {
    seedTask(h, 'alpha', '1')
    await expect(
      updateTool().execute(
        { slug: 'alpha', local_id: '1', expert: 'Bad_Key' },
        {},
      ),
    ).rejects.toThrow(/a-z/)
    const row = h.db
      .prepare(
        `SELECT expert FROM task_tasks WHERE local_id = '1' AND slug = 'alpha'`,
      )
      .get() as { expert: string | null }
    expect(row.expert).toBeNull()
  })
})

describe('description 判据（机械核对——add_tasks 与 update_task 共改面）', () => {
  const descriptions = (): readonly string[] => [
    ADD_TASKS_DESCRIPTION,
    updateTool().description,
  ]

  it('不含枚举字面量串、类型词与数字上下界', () => {
    for (const d of descriptions()) {
      expect(d).not.toMatch(/\b(string|array|boolean|object)\b/)
      expect(d).not.toMatch(/P0\|P1\|P2|low\|medium\|high/)
      expect(d).not.toMatch(/\b\d+\s*-\s*\d+\b/) // 数字上下界（如 0-1）
    }
  })

  it('点明两者 depends_on 同名不同形；update_task 含调整依赖场景与修复关系纠正径', () => {
    expect(ADD_TASKS_DESCRIPTION).toMatch(/Same name, different shape/)
    const d = updateTool().description
    expect(d).toMatch(/same name, different shape/)
    expect(d).toMatch(/fix-chain waiting edges included/)
    expect(d).toMatch(/returns to pending/)
    expect(d).toMatch(/rebuild it with the correct fix_of via add_tasks/)
  })

  it('acceptance_criteria 必填非空口径（add_tasks 规则 7 + 两侧参数 description）', () => {
    const rule7 =
      ADD_TASKS_DESCRIPTION.match(/^7\. acceptance_criteria.+$/m)?.[0] ?? ''
    expect(rule7).toMatch(/required non-empty/i)
    const addTasksTool = createAddTasksTool({
      tasks: {} as Pick<
        TasksService,
        'batchAddTasks' | 'validateBatchAddTasks'
      >,
      resolveProjectKey: () => h.projectKey,
    })
    const addAcDesc =
      (
        addTasksTool.parameters as {
          properties: {
            tasks: {
              items: {
                properties: { acceptance_criteria: { description?: string } }
              }
            }
          }
        }
      ).properties.tasks.items.properties.acceptance_criteria.description ?? ''
    expect(addAcDesc).toMatch(/^Required non-empty/)
    const updAcDesc =
      (
        updateTool().parameters as {
          properties: { acceptance_criteria: { description?: string } }
        }
      ).properties.acceptance_criteria.description ?? ''
    expect(updAcDesc).toMatch(/required non-empty/i)
  })
})
