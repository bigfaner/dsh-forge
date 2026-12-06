// transition_task tool 用例（task-tools-transition Goal #1/#2）——schema 面（四键恰形 + enum）
// + 合法转移（状态真化 + 时间线 reason/actor）+ 非法拒绝（合法目标清单）+ completed/in_progress
// 占位守卫 + to_status 词表拒 + 在飞径循环面接线（slug 定位 / inFlight 身份核对 / driver.pause 接力）。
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
import { transitionTask } from '../../host/domain/tasks/transition.js'
import type {
  LoopDriver,
  LoopPauseResult,
} from '../../host/loop/driver-face.js'
import type { LoopRecord } from '../../host/loop/registry.js'
import { createLoopRegistry } from '../../host/loop/registry.js'
import { createTransitionTaskTool } from '../../host/tools/transition-task.js'
import {
  TASK_TRANSITION_TARGET_ENUM,
  type TaskToolExecFace,
} from '../../host/tools/faces.js'
import {
  createTasksHarness,
  seedTask,
  type TasksHarness,
} from '../domain-tasks/harness.js'

let h: TasksHarness

beforeEach(() => {
  h = createTasksHarness()
})

/** 循环面桩（在飞径消费——registry 登记 inFlight 卡 + driver.pause 真实形态镜像） */
function makeLoopHarness(taskId: string, slug = 'alpha', localId = '8') {
  const registry = createLoopRegistry()
  const record: LoopRecord = {
    id: 'loop-1',
    source: { slug },
    ownerSessionId: 'owner-1',
    projectId: h.projectKey,
    inFlight: {
      taskRef: { slug, localId },
      taskKey: `${slug}/${localId}`,
      taskId,
      title: '任务',
    },
    takeoverSessions: new Set<string>(),
  }
  registry.register(record)
  const pauseCalls: unknown[] = []
  const driver = {
    pause: async (input: {
      taskId?: string
      reason: string
      toStatus?: 'suspended' | 'interrupted'
      actor?: 'plugin-tool' | 'ui' | 'core'
    }): Promise<LoopPauseResult> => {
      pauseCalls.push(input)
      // 真实形态镜像（时序契约）：中断信号先行（桩无真实 worker）→ 状态真化 → 循环挂起
      await transitionTask(h.verbDeps, {
        projectKey: h.projectKey,
        taskId: input.taskId ?? taskId,
        toStatus: input.toStatus ?? 'suspended',
        reason: input.reason,
        actor: input.actor,
      })
      return {
        ok: true,
        paused: true,
        taskKey: `${slug}/${localId}`,
        taskStatus: input.toStatus ?? 'suspended',
      }
    },
  } as unknown as LoopDriver
  return { loop: { driver, registry }, pauseCalls, record }
}

function makeTool(loop?: ReturnType<typeof makeLoopHarness>['loop']) {
  return createTransitionTaskTool({
    verbDeps: h.verbDeps,
    resolveProjectKey: () => h.projectKey,
    ...(loop !== undefined
      ? { loop }
      : { loop: { driver: {} as LoopDriver, registry: createLoopRegistry() } }),
  })
}

const exec = {} as TaskToolExecFace
const ownerExec = { sessionId: 'owner-1' } as TaskToolExecFace

describe('transition_task schema 面', () => {
  it('顶层属性恰为 slug/local_id/to_status/reason，均必填（作者方言逐属性 required——入参根隐式开放）', () => {
    const t = makeTool()
    expect(
      Object.keys(t.parameters.properties as Record<string, unknown>).sort(),
    ).toEqual(['local_id', 'reason', 'slug', 'to_status'])
    expect(t.parameters.required).toEqual([
      'slug',
      'local_id',
      'to_status',
      'reason',
    ])
  })

  it('方言契约：parameters/output.schema 经官方 enforced subset 校验在位（defineTool 定义时已编译）', () => {
    const t = makeTool()
    expect(() => assertObjectJsonSchema(t.parameters)).not.toThrow()
    expect(() => assertSupportedJsonSchema(t.output.schema)).not.toThrow()
    // 失败支经 withFailureVariantSpec 单源包裹（oneOf 第二支 = forge 失败 DTO）
    expect(t.output.schema).toHaveProperty('oneOf')
  })

  it('to_status enum 含 in_progress 在飞目标 interrupted（completed 与 in_progress 不在词表）', () => {
    const t = makeTool()
    const props = t.parameters.properties as Record<string, { enum?: string[] }>
    expect(props.to_status!.enum).toEqual([...TASK_TRANSITION_TARGET_ENUM])
    expect(props.to_status!.enum).toContain('interrupted')
    expect(props.to_status!.enum).not.toContain('completed')
    expect(props.to_status!.enum).not.toContain('in_progress')
  })
})

describe('transition_task 合法转移', () => {
  it('pending → blocked：状态真化，时间线新增带 reason 的 transition 记录（actor=plugin-tool）', async () => {
    seedTask(h, 'alpha', '1', { status: 'pending' })
    const snap = await makeTool().execute(
      {
        slug: 'alpha',
        local_id: '1',
        to_status: 'blocked',
        reason: '上游阻塞',
      },
      exec,
    )
    expect(snap).toMatchObject({
      slug: 'alpha',
      localId: '1',
      taskStatus: 'blocked',
    })
    const rows = h.db
      .prepare(
        `SELECT verb, from_status, to_status, note, actor FROM task_records WHERE task_id = ?`,
      )
      .all(`t-alpha-1`) as {
      verb: string
      from_status: string
      to_status: string
      note: string
      actor: string
    }[]
    const last = rows[rows.length - 1]
    expect(last).toMatchObject({
      verb: 'transition',
      from_status: 'pending',
      to_status: 'blocked',
      note: '上游阻塞',
      actor: 'plugin-tool',
    })
  })

  it('suspended → pending：重新入队', async () => {
    seedTask(h, 'alpha', '2', { status: 'suspended' })
    const snap = (await makeTool().execute(
      { slug: 'alpha', local_id: '2', to_status: 'pending', reason: 'resume' },
      exec,
    )) as { taskStatus: string }
    expect(snap.taskStatus).toBe('pending')
  })

  it('skipped → rejected / rejected → pending：终态间人工纠偏边', async () => {
    seedTask(h, 'alpha', '3', { status: 'skipped' })
    expect(
      (
        (await makeTool().execute(
          { slug: 'alpha', local_id: '3', to_status: 'rejected', reason: 'r' },
          exec,
        )) as { taskStatus: string }
      ).taskStatus,
    ).toBe('rejected')
    seedTask(h, 'alpha', '4', { status: 'rejected' })
    expect(
      (
        (await makeTool().execute(
          { slug: 'alpha', local_id: '4', to_status: 'pending', reason: 'r' },
          exec,
        )) as { taskStatus: string }
      ).taskStatus,
    ).toBe('pending')
  })
})

describe('transition_task 非法转移拒绝', () => {
  it('无边的转移被拒且状态不变（typed 域错误 → 失败 DTO），错误信息列出当前态全部合法目标', async () => {
    seedTask(h, 'alpha', '5', { status: 'blocked' })
    const r = (await makeTool().execute(
      { slug: 'alpha', local_id: '5', to_status: 'suspended', reason: 'x' },
      exec,
    )) as unknown
    expect(isForgeToolFailure(r)).toBe(true)
    expect((r as ForgeToolFailure).message).toMatch(
      /合法目标 \[pending, skipped, rejected\]/,
    )
    const row = h.db
      .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
      .get(`t-alpha-5`) as { task_status: string }
    expect(row.task_status).toBe('blocked')
  })

  it('completed 任务一律被拒（typed 域错误 → 失败 DTO）', async () => {
    seedTask(h, 'alpha', '6', { status: 'completed' })
    for (const to of [
      'pending',
      'suspended',
      'blocked',
      'skipped',
      'rejected',
    ]) {
      const r = (await makeTool().execute(
        { slug: 'alpha', local_id: '6', to_status: to, reason: 'x' },
        exec,
      )) as unknown
      expect(isForgeToolFailure(r)).toBe(true)
    }
  })

  it('to_status = completed / in_progress 被词表拒（作者方言 enum——defineTool 前置校验 ToolArgsError，执行体不触达）', async () => {
    seedTask(h, 'alpha', '7', { status: 'pending' })
    await expect(
      makeTool().execute(
        { slug: 'alpha', local_id: '7', to_status: 'completed', reason: 'x' },
        exec,
      ),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      makeTool().execute(
        { slug: 'alpha', local_id: '7', to_status: 'completed', reason: 'x' },
        exec,
      ),
    ).rejects.toThrow(/to_status/)
    await expect(
      makeTool().execute(
        { slug: 'alpha', local_id: '7', to_status: 'in_progress', reason: 'x' },
        exec,
      ),
    ).rejects.toThrow(ToolArgsError)
    await expect(
      makeTool().execute(
        { slug: 'alpha', local_id: '7', to_status: 'in_progress', reason: 'x' },
        exec,
      ),
    ).rejects.toThrow(/to_status/)
  })

  it('非 in_progress 任务转 interrupted 被拒（typed 域错误 → 失败 DTO；interrupted 仅在飞目标——经循环面）', async () => {
    seedTask(h, 'alpha', '13', { status: 'pending' })
    const r = (await makeTool().execute(
      { slug: 'alpha', local_id: '13', to_status: 'interrupted', reason: 'x' },
      exec,
    )) as unknown
    expect(isForgeToolFailure(r)).toBe(true)
    expect((r as ForgeToolFailure).message).toMatch(
      /合法目标 \[suspended, blocked, skipped, rejected\]/,
    )
  })

  it('in_progress 任务非循环目标被拒：pending/blocked/skipped/rejected 列出在飞合法目标；无活动循环 = 拒且指路对账，状态不变', async () => {
    seedTask(h, 'alpha', '8', { status: 'in_progress' })
    for (const to of ['pending', 'blocked', 'skipped', 'rejected'] as const) {
      await expect(
        makeTool().execute(
          { slug: 'alpha', local_id: '8', to_status: to, reason: 'x' },
          exec,
        ),
      ).rejects.toThrow(/suspended and interrupted/)
    }
    // 无活动循环（孤儿 in_progress）：拒绝 + 改法指路（重新 dispatch 启动对账回收为 interrupted）
    await expect(
      makeTool().execute(
        {
          slug: 'alpha',
          local_id: '8',
          to_status: 'suspended',
          reason: 'pause it',
        },
        makeTool() as unknown as TaskToolExecFace,
      ),
    ).rejects.toThrow(/no active loop for container alpha/)
    const row = h.db
      .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
      .get(`t-alpha-8`) as { task_status: string }
    expect(row.task_status).toBe('in_progress')
  })
})

describe('transition_task 在飞径（Goal #2——经循环面执行）', () => {
  it('suspended 目标：按 slug 定位循环 → inFlight 身份核对 → driver.pause 接力（reason/to_status/taskId/actor=plugin-tool/requesterSessionId），真值回读 suspended', async () => {
    const taskId = seedTask(h, 'alpha', '8', { status: 'in_progress' })
    const lh = makeLoopHarness(taskId)
    const snap = await makeTool(lh.loop).execute(
      {
        slug: 'alpha',
        local_id: '8',
        to_status: 'suspended',
        reason: '改写简报重派',
      },
      ownerExec,
    )
    expect(lh.pauseCalls).toEqual([
      {
        loopId: 'loop-1',
        requesterSessionId: 'owner-1',
        reason: '改写简报重派',
        toStatus: 'suspended',
        taskId,
        actor: 'plugin-tool',
      },
    ])
    expect(snap).toMatchObject({
      taskId,
      slug: 'alpha',
      localId: '8',
      taskStatus: 'suspended',
    })
    const row = h.db
      .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
      .get(taskId) as { task_status: string }
    expect(row.task_status).toBe('suspended')
  })

  it('interrupted 目标：同缝接力 driver.pause（toStatus=interrupted），真化 interrupted', async () => {
    const taskId = seedTask(h, 'alpha', '9', { status: 'in_progress' })
    const lh = makeLoopHarness(taskId)
    const snap = (await makeTool(lh.loop).execute(
      {
        slug: 'alpha',
        local_id: '9',
        to_status: 'interrupted',
        reason: '改判中断',
      },
      ownerExec,
    )) as { taskStatus: string }
    expect(snap.taskStatus).toBe('interrupted')
    const rows = h.db
      .prepare(
        `SELECT to_status, note, actor FROM task_records WHERE task_id = ?`,
      )
      .all(taskId) as {
      to_status: string
      note: string
      actor: string
    }[]
    expect(
      rows.some(
        (r) =>
          r.to_status === 'interrupted' &&
          r.note === '改判中断' &&
          r.actor === 'plugin-tool',
      ),
    ).toBe(true)
  })

  it('非在飞位任务被拒：指名卡不在 record.inFlight（不挂另一张任务），状态不变', async () => {
    const taskId = seedTask(h, 'alpha', '10', { status: 'in_progress' })
    seedTask(h, 'alpha', '11', { status: 'in_progress' })
    const lh = makeLoopHarness(taskId) // 在飞位 = t-alpha-10
    await expect(
      makeTool(lh.loop).execute(
        { slug: 'alpha', local_id: '11', to_status: 'suspended', reason: 'x' },
        ownerExec,
      ),
    ).rejects.toThrow(/not the current in-flight task/)
    const row = h.db
      .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
      .get('t-alpha-11') as { task_status: string }
    expect(row.task_status).toBe('in_progress')
    expect(lh.pauseCalls).toHaveLength(0)
  })

  it('循环已在飞卡被摘（无在飞位）= 同拒', async () => {
    const taskId = seedTask(h, 'alpha', '12', { status: 'in_progress' })
    const lh = makeLoopHarness(taskId)
    lh.loop.registry.get('loop-1')!.inFlight = undefined
    await expect(
      makeTool(lh.loop).execute(
        { slug: 'alpha', local_id: '12', to_status: 'suspended', reason: 'x' },
        ownerExec,
      ),
    ).rejects.toThrow(/not the current in-flight task/)
  })
})
