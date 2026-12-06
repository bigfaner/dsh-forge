// reviseAndRequeue 域动词单测（bug f7843d54 候选 b——一步原子「修订并重新排队」）：
// in_progress / interrupted 任务在无在飞 worker 守卫下，单事务内 直转 pending + 写新简报
// + transition 审计行（note = reason）。核心面直转通道（releaseClaimedTask 同径——
// in_progress → pending 非 agent/human 状态机面）；守卫闭包在转移事务内复验在飞位。
import { describe, expect, it } from 'vitest'
import { TaskLockedError } from '../../host/domain/tasks/errors.js'
import { reviseAndRequeue } from '../../host/domain/tasks/requeue.js'
import { createTasksHarness, seedTask, type TasksHarness } from './harness.js'

function lastTransition(
  h: TasksHarness,
  taskId: string,
): { from_status: string; to_status: string; note: string; actor: string } {
  return h.db
    .prepare(
      `SELECT verb, from_status, to_status, note, actor FROM task_records WHERE task_id = ? AND verb = 'transition'
       ORDER BY created_at DESC, id DESC LIMIT 1`,
    )
    .get(taskId) as {
    from_status: string
    to_status: string
    note: string
    actor: string
  }
}

describe('reviseAndRequeue（一步原子修订并重新排队——bug f7843d54）', () => {
  it('无在飞（守卫闭包放行）：in_progress 直转 pending + 新简报同事务落库 + transition 审计行 + emitTasksChanged', async () => {
    const h = createTasksHarness()
    try {
      const id = seedTask(h, 'feat-x', '2.5', {
        status: 'in_progress',
        brief: '旧简报',
      })
      const snap = await reviseAndRequeue(h.verbDeps, {
        projectKey: h.projectKey,
        taskRef: { slug: 'feat-x', localId: '2.5' },
        brief: '新简报：补禁令约束',
        reason: '复核 worker 汇报后修订简报重派',
        assertNotInFlight: () => {},
      })
      expect(snap).toMatchObject({
        slug: 'feat-x',
        localId: '2.5',
        taskStatus: 'pending',
        brief: '新简报：补禁令约束',
      })
      const row = h.db
        .prepare(`SELECT task_status, brief FROM task_tasks WHERE id = ?`)
        .get(id) as {
        task_status: string
        brief: string
      }
      expect(row.task_status).toBe('pending')
      expect(row.brief).toBe('新简报：补禁令约束')
      const record = lastTransition(h, id)
      expect(record).toMatchObject({
        from_status: 'in_progress',
        to_status: 'pending',
        note: '复核 worker 汇报后修订简报重派',
        actor: 'plugin-tool',
      })
      expect(h.events.emitted).toContain(h.projectKey)
    } finally {
      h.dispose()
    }
  })

  it('interrupted 同样可用：直转 pending + 新简报落库（被打断卡不再需要二次转移）', async () => {
    const h = createTasksHarness()
    try {
      const id = seedTask(h, 'feat-x', '3', {
        status: 'interrupted',
        brief: '旧简报',
      })
      const snap = await reviseAndRequeue(h.verbDeps, {
        projectKey: h.projectKey,
        taskRef: { slug: 'feat-x', localId: '3' },
        brief: '新简报',
        reason: '打断后修订',
        assertNotInFlight: () => {},
      })
      expect(snap).toMatchObject({ taskStatus: 'pending', brief: '新简报' })
      expect(lastTransition(h, id)).toMatchObject({
        from_status: 'interrupted',
        to_status: 'pending',
      })
    } finally {
      h.dispose()
    }
  })

  it('守卫拒绝（在飞位挂着该卡）：typed 抛错，状态与简报零写入零事件（事务回滚）', async () => {
    const h = createTasksHarness()
    try {
      const id = seedTask(h, 'feat-x', '4', {
        status: 'in_progress',
        brief: '旧简报',
      })
      await expect(
        reviseAndRequeue(h.verbDeps, {
          projectKey: h.projectKey,
          taskRef: { slug: 'feat-x', localId: '4' },
          brief: '新简报',
          reason: 'r',
          assertNotInFlight: () => {
            throw new Error(
              'requeue_task: task feat-x/4 currently has an in-flight worker',
            )
          },
        }),
      ).rejects.toThrow(/in-flight worker/)
      const row = h.db
        .prepare(`SELECT task_status, brief FROM task_tasks WHERE id = ?`)
        .get(id) as {
        task_status: string
        brief: string
      }
      expect(row.task_status).toBe('in_progress')
      expect(row.brief).toBe('旧简报')
      expect(h.events.emitted).toHaveLength(0)
    } finally {
      h.dispose()
    }
  })

  it('非 in_progress/interrupted 状态（pending/blocked/completed）被拒（TaskLockedError），零写入', async () => {
    const h = createTasksHarness()
    try {
      const pendingId = seedTask(h, 'feat-x', '5', { status: 'pending' })
      const blockedId = seedTask(h, 'feat-x', '6', { status: 'blocked' })
      const completedId = seedTask(h, 'feat-x', '7', { status: 'completed' })
      for (const [localId, id] of [
        ['5', pendingId],
        ['6', blockedId],
        ['7', completedId],
      ] as const) {
        await expect(
          reviseAndRequeue(h.verbDeps, {
            projectKey: h.projectKey,
            taskRef: { slug: 'feat-x', localId },
            brief: 'x',
            reason: 'r',
            assertNotInFlight: () => {},
          }),
        ).rejects.toThrow(TaskLockedError)
        expect(h.events.emitted).toHaveLength(0)
        const row = h.db
          .prepare(`SELECT brief FROM task_tasks WHERE id = ?`)
          .get(id) as { brief: string | null }
        expect(row.brief).toBeNull()
      }
    } finally {
      h.dispose()
    }
  })
})
