// requeue_task tool 用例（bug f7843d54 候选 b）——schema 面（四键恰形）+ 无在飞原子
// 修订重排（in_progress/interrupted → pending + 新简报）+ 有在飞拒绝（registry.inFlight
// 挂该卡即拒；挂他卡/无活循环登记 = 放行）。
import { beforeEach, describe, expect, it } from 'vitest'
import {
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
} from '@deepseek-ai/dsh-tools'
import { isForgeToolFailure } from '@dsh-forge/lib-api/tools/format'
import type { LoopDriver } from '../../host/loop/driver-face.js'
import type { LoopRecord } from '../../host/loop/registry.js'
import { createLoopRegistry } from '../../host/loop/registry.js'
import { createRequeueTaskTool } from '../../host/tools/requeue-task.js'
import type { TaskToolExecFace } from '../../host/tools/faces.js'
import {
  createTasksHarness,
  seedTask,
  type TasksHarness,
} from '../domain-tasks/harness.js'

let h: TasksHarness

beforeEach(() => {
  h = createTasksHarness()
})

/** 循环面桩：registry 登记活循环（inFlight 可选——挂卡与否决定守卫走向） */
function makeLoopHarness(
  opts: { taskId?: string; slug?: string; localId?: string } = {},
) {
  const slug = opts.slug ?? 'alpha'
  const localId = opts.localId ?? '8'
  const registry = createLoopRegistry()
  const record: LoopRecord = {
    id: 'loop-1',
    source: { slug },
    ownerSessionId: 'owner-1',
    projectId: h.projectKey,
    ...(opts.taskId !== undefined
      ? {
          inFlight: {
            taskRef: { slug, localId },
            taskKey: `${slug}/${localId}`,
            taskId: opts.taskId,
            title: '任务',
          },
        }
      : {}),
    takeoverSessions: new Set<string>(),
  }
  registry.register(record)
  return { loop: { driver: {} as LoopDriver, registry }, record }
}

function makeTool(loop?: ReturnType<typeof makeLoopHarness>['loop']) {
  return createRequeueTaskTool({
    verbDeps: h.verbDeps,
    resolveProjectKey: () => h.projectKey,
    ...(loop !== undefined
      ? { loop }
      : { loop: { driver: {} as LoopDriver, registry: createLoopRegistry() } }),
  })
}

const exec = {} as TaskToolExecFace

describe('requeue_task schema 面', () => {
  it('顶层属性恰为 slug/local_id/brief/reason，均必填（作者方言逐属性 required）', () => {
    const t = makeTool()
    expect(
      Object.keys(t.parameters.properties as Record<string, unknown>).sort(),
    ).toEqual(['brief', 'local_id', 'reason', 'slug'])
    expect(t.parameters.required).toEqual([
      'slug',
      'local_id',
      'brief',
      'reason',
    ])
  })

  it('方言契约：parameters/output.schema 经官方 enforced subset 校验在位（失败支 oneOf 包裹）', () => {
    const t = makeTool()
    expect(() => assertObjectJsonSchema(t.parameters)).not.toThrow()
    expect(() => assertSupportedJsonSchema(t.output.schema)).not.toThrow()
    expect(t.output.schema).toHaveProperty('oneOf')
  })
})

describe('requeue_task 原子修订并重新排队', () => {
  it('无在飞（无活循环登记）：in_progress → pending + 新简报落库，返回快照 taskStatus=pending', async () => {
    const id = seedTask(h, 'alpha', '8', {
      status: 'in_progress',
      brief: '旧简报',
    })
    const snap = (await makeTool().execute(
      {
        slug: 'alpha',
        local_id: '8',
        brief: '新简报：补禁令',
        reason: '复核后修订重派',
      },
      exec,
    )) as { taskStatus: string; brief: string }
    expect(snap).toMatchObject({
      taskId: id,
      taskStatus: 'pending',
      brief: '新简报：补禁令',
    })
    const row = h.db
      .prepare(`SELECT task_status, brief FROM task_tasks WHERE id = ?`)
      .get(id) as {
      task_status: string
      brief: string
    }
    expect(row).toMatchObject({
      task_status: 'pending',
      brief: '新简报：补禁令',
    })
  })

  it('interrupted 同样可用：直转 pending + 新简报', async () => {
    const id = seedTask(h, 'alpha', '9', { status: 'interrupted' })
    const snap = (await makeTool(makeLoopHarness({}).loop).execute(
      { slug: 'alpha', local_id: '9', brief: '新简报', reason: '打断后修订' },
      exec,
    )) as { taskStatus: string }
    expect(snap.taskStatus).toBe('pending')
    expect(
      h.db.prepare(`SELECT task_status FROM task_tasks WHERE id = ?`).get(id),
    ).toMatchObject({ task_status: 'pending' })
  })

  it('有在飞（record.inFlight 挂该卡）被拒：ERR_TASK_LOCKED 失败 DTO（同动词其它拒绝同一类型化面——bug 4e90284f），状态与简报不变', async () => {
    const id = seedTask(h, 'alpha', '8', {
      status: 'in_progress',
      brief: '旧简报',
    })
    const lh = makeLoopHarness({ taskId: id })
    const r = (await makeTool(lh.loop).execute(
      { slug: 'alpha', local_id: '8', brief: '新简报', reason: 'r' },
      exec,
    )) as unknown
    expect(isForgeToolFailure(r)).toBe(true)
    expect((r as { code: string }).code).toBe('ERR_TASK_LOCKED')
    expect(
      h.db
        .prepare(`SELECT task_status, brief FROM task_tasks WHERE id = ?`)
        .get(id),
    ).toMatchObject({
      task_status: 'in_progress',
      brief: '旧简报',
    })
  })

  it('在飞位挂他卡 = 放行（守卫判据是 record.inFlight 未挂该卡，不误伤同容器其它卡）', async () => {
    seedTask(h, 'alpha', '10', { status: 'in_progress' })
    const otherId = seedTask(h, 'alpha', '11', { status: 'in_progress' })
    const lh = makeLoopHarness({ taskId: otherId, localId: '11' })
    const snap = (await makeTool(lh.loop).execute(
      { slug: 'alpha', local_id: '10', brief: '新简报', reason: 'r' },
      exec,
    )) as { taskStatus: string }
    expect(snap.taskStatus).toBe('pending')
  })

  it('pending/completed 等其它状态被拒（失败 DTO），状态不变', async () => {
    seedTask(h, 'alpha', '12', { status: 'pending' })
    const r = (await makeTool().execute(
      { slug: 'alpha', local_id: '12', brief: 'x', reason: 'r' },
      exec,
    )) as unknown
    expect(isForgeToolFailure(r)).toBe(true)
    expect(
      h.db
        .prepare(`SELECT task_status, brief FROM task_tasks WHERE id = ?`)
        .get('t-alpha-12'),
    ).toMatchObject({
      task_status: 'pending',
      brief: null,
    })
  })
})
