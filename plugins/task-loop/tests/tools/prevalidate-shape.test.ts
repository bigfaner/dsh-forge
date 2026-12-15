// 12 员前置校验用例（tool-contract-m3-task-loop 任务 8）：每员一条——传入已声明键的
// 形状违规入参（必填字符串给数字 / 必填键缺失），断言 defineTool 前置校验以 ToolArgsError
// 拒绝且执行体未触达（注入的依赖缝 resolveProjectKey / driver.stopLoop / 域服务 spy 零调用）。
// 只断言已声明键的形状违规；未知键不拒（入参根放开已裁决，由注册缝丢弃层过滤）。
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import { createAddTasksTool } from '../../host/tools/add-tasks.js'
import { createListTasksTool } from '../../host/tools/list-tasks.js'
import { createQueryTaskTool } from '../../host/tools/query-task.js'
import { createUpdateTaskTool } from '../../host/tools/update-task.js'
import { createTransitionTaskTool } from '../../host/tools/transition-task.js'
import { createReviewTaskAcTool } from '../../host/tools/review-task-ac.js'
import { createSubmitTaskTool } from '../../host/tools/submit-task.js'
import { createTaskStatsTool } from '../../host/tools/task-stats.js'
import {
  createRecordImplCheckpointTool,
  createQueryImplCheckpointsTool,
} from '../../host/tools/impl-checkpoint.js'
import { createDispatchTaskTool } from '../../host/tools/dispatch-task.js'
import { createStopTaskLoopTool } from '../../host/tools/stop-task-loop.js'
import type { LoopDriver, LoopToolDeps } from '../../host/loop/driver-face.js'
import type { LoopAwaitingRegistry } from '../../host/loop/registry.js'
import type { TaskToolExecFace } from '../../host/tools/faces.js'
import type { TasksService } from '../../host/domain/tasks/service.js'
import type { CheckpointsService } from '../../host/domain/checkpoints/service.js'
import type { TasksListFace } from '../../host/tools/impl-checkpoint.js'
import {
  createTasksHarness,
  type TasksHarness,
} from '../domain-tasks/harness.js'

let h: TasksHarness

beforeEach(() => {
  h = createTasksHarness()
})

const exec: TaskToolExecFace = {} as TaskToolExecFace
const execWithSession: TaskToolExecFace = {
  sessionId: 'me',
} as TaskToolExecFace

/** resolveProjectKey 依赖缝 spy——执行体一经触达必先调用此缝取 projectKey；
 *  前置校验拒绝 ⇒ 该缝零调用 = 执行体未触达的直接证据 */
function projectKeySpy(): (exec: TaskToolExecFace) => string {
  return vi.fn(() => h.projectKey)
}

const verbDeps = () => h.verbDeps

describe('12 员 defineTool 前置校验（已声明键形状违规 → ToolArgsError，执行体未触达）', () => {
  it('add_tasks：slug 必填字符串给数字 → ToolArgsError，域服务缝零调用', async () => {
    const batchAddTasks = vi.fn()
    const spy = projectKeySpy()
    const tool = createAddTasksTool({
      tasks: { batchAddTasks, validateBatchAddTasks: vi.fn() } as Pick<
        TasksService,
        'batchAddTasks' | 'validateBatchAddTasks'
      >,
      resolveProjectKey: spy,
    })
    await expect(
      tool.execute(
        {
          slug: 123,
          tasks: [
            { local_id: '1', title: 'A', expert: 'x', tiers: ['function'] },
          ],
        },
        exec,
      ),
    ).rejects.toThrow(ToolArgsError)
    expect(spy).not.toHaveBeenCalled()
    expect(batchAddTasks).not.toHaveBeenCalled()
  })

  it('list_tasks：slug 必填字符串给数字 → ToolArgsError，执行体未触达', async () => {
    const spy = projectKeySpy()
    const tool = createListTasksTool({
      verbDeps: verbDeps(),
      resolveProjectKey: spy,
    })
    await expect(tool.execute({ slug: 123 }, exec)).rejects.toThrow(
      ToolArgsError,
    )
    expect(spy).not.toHaveBeenCalled()
  })

  it('query_task：必填 slug 缺失 → ToolArgsError，执行体未触达', async () => {
    const spy = projectKeySpy()
    const tool = createQueryTaskTool({
      verbDeps: verbDeps(),
      resolveProjectKey: spy,
    })
    await expect(tool.execute({ local_id: '1' }, exec)).rejects.toThrow(
      ToolArgsError,
    )
    expect(spy).not.toHaveBeenCalled()
  })

  it('update_task：必填 slug 缺失 → ToolArgsError，执行体未触达', async () => {
    const spy = projectKeySpy()
    const tool = createUpdateTaskTool({
      verbDeps: verbDeps(),
      resolveProjectKey: spy,
    })
    await expect(tool.execute({ local_id: '1' }, exec)).rejects.toThrow(
      ToolArgsError,
    )
    expect(spy).not.toHaveBeenCalled()
  })

  it('transition_task：to_status 必填字符串给数字 → ToolArgsError，执行体未触达', async () => {
    const spy = projectKeySpy()
    const tool = createTransitionTaskTool({
      verbDeps: verbDeps(),
      resolveProjectKey: spy,
      loop: { driver: {}, registry: {} } as LoopToolDeps,
    })
    await expect(
      tool.execute(
        { slug: 'alpha', local_id: '1', to_status: 7, reason: 'x' },
        exec,
      ),
    ).rejects.toThrow(ToolArgsError)
    expect(spy).not.toHaveBeenCalled()
  })

  it('review_task_ac：results 必填数组给数字 → ToolArgsError，域服务缝零调用', async () => {
    const reviewTaskAc = vi.fn()
    const spy = projectKeySpy()
    const tool = createReviewTaskAcTool({
      tasks: { reviewTaskAc } as Pick<TasksService, 'reviewTaskAc'>,
      resolveProjectKey: spy,
    })
    await expect(
      tool.execute({ slug: 'alpha', local_id: '1', results: 5 }, exec),
    ).rejects.toThrow(ToolArgsError)
    expect(spy).not.toHaveBeenCalled()
    expect(reviewTaskAc).not.toHaveBeenCalled()
  })

  it('submit_task：slug 必填字符串给数字 → ToolArgsError，执行体未触达', async () => {
    const spy = projectKeySpy()
    const tool = createSubmitTaskTool({
      verbDeps: verbDeps(),
      resolveProjectKey: spy,
    })
    await expect(
      tool.execute({ slug: 123, local_id: '1', result: 'success' }, exec),
    ).rejects.toThrow(ToolArgsError)
    expect(spy).not.toHaveBeenCalled()
  })

  it('task_stats：slug 必填字符串给数字 → ToolArgsError，执行体未触达', async () => {
    const spy = projectKeySpy()
    const tool = createTaskStatsTool({
      verbDeps: verbDeps(),
      resolveProjectKey: spy,
    })
    await expect(tool.execute({ slug: 123 }, exec)).rejects.toThrow(
      ToolArgsError,
    )
    expect(spy).not.toHaveBeenCalled()
  })

  it('record_impl_checkpoint：slug 必填字符串给数字 → ToolArgsError，执行体未触达', async () => {
    const spy = projectKeySpy()
    const tool = createRecordImplCheckpointTool({
      checkpoints: {} as CheckpointsService,
      tasks: {} as TasksListFace &
        Pick<TasksService, 'taskStats' | 'taskSettlements'>,
      resolveProjectKey: spy,
    })
    await expect(
      tool.execute({ slug: 123, mark: 'merged' }, execWithSession),
    ).rejects.toThrow(ToolArgsError)
    expect(spy).not.toHaveBeenCalled()
  })

  it('query_impl_checkpoints：slug 必填字符串给数字 → ToolArgsError，执行体未触达', async () => {
    const spy = projectKeySpy()
    const tool = createQueryImplCheckpointsTool({
      checkpoints: {} as CheckpointsService,
      tasks: {} as TasksListFace &
        Pick<TasksService, 'taskStats' | 'taskSettlements'>,
      resolveProjectKey: spy,
    })
    await expect(tool.execute({ slug: 123 }, execWithSession)).rejects.toThrow(
      ToolArgsError,
    )
    expect(spy).not.toHaveBeenCalled()
  })

  it('dispatch_task：slug 必填字符串给数字 → ToolArgsError，执行体未触达', async () => {
    const spy = projectKeySpy()
    const tool = createDispatchTaskTool({
      verbDeps: verbDeps(),
      resolveProjectKey: spy,
      loop: { driver: {}, registry: {} } as LoopToolDeps,
    })
    await expect(tool.execute({ slug: 42 }, execWithSession)).rejects.toThrow(
      ToolArgsError,
    )
    expect(spy).not.toHaveBeenCalled()
  })

  it('stop_task_loop：slug 必填字符串给数字 → ToolArgsError，driver.stopLoop 零调用（执行体未触达）', async () => {
    const stopLoop = vi.fn()
    const driver: LoopDriver = {
      start: async () => ({ ok: true, loopId: 'loop-x' }),
      stop: async () => ({ ok: true, stopped: true, hadInFlight: false }),
      stopLoop,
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
    const tool = createStopTaskLoopTool({
      loop: { driver, registry: {} as LoopAwaitingRegistry },
    })
    await expect(tool.execute({ slug: 42 }, execWithSession)).rejects.toThrow(
      ToolArgsError,
    )
    expect(stopLoop).not.toHaveBeenCalled()
  })
})
