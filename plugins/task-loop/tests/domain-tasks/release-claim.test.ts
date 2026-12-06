// releaseClaimedTask 单测（bug 479e3ec9 第二半——spawn 未启动认领退回）：claim 后 spawn
// 失败（worker 未真正启动）时把 in_progress 认领退回 pending 可重领；真实 :memory: 域库。
// 断言面：in_progress → pending 直转（核心面，非 agent/human 状态机面）+ transition 记录
// （note = reason）+ emitTasksChanged + 幂等/漂移防误释放（非 in_progress 行 = no-op false）。
import { describe, expect, it } from 'vitest'
import { releaseClaimedTask } from '../../host/domain/tasks/claim.js'
import {
  createTasksHarness,
  seedRecord,
  seedTask,
  type TasksHarness,
} from './harness.js'

function seededInProgress(h: TasksHarness): string {
  const id = seedTask(h, 'feat-x', '2.5', { status: 'in_progress' })
  seedRecord(h, id, {
    verb: 'claim',
    from: 'pending',
    to: 'in_progress',
    sessionId: 's-1',
  })
  return id
}

describe('releaseClaimedTask（spawn 未启动认领退回——bug 479e3ec9）', () => {
  it('in_progress 行：退回 pending + transition 记录（note=reason）+ emitTasksChanged', async () => {
    const h = createTasksHarness()
    try {
      const id = seededInProgress(h)
      const released = await releaseClaimedTask(h.verbDeps, {
        projectKey: h.projectKey,
        sessionId: 's-1',
        taskRef: { slug: 'feat-x', localId: '2.5' },
        reason: 'worker spawn failed (worker never started)',
      })
      expect(released).toBe(true)
      const row = h.db
        .prepare(`SELECT task_status, updated_at FROM task_tasks WHERE id = ?`)
        .get(id) as {
        task_status: string
        updated_at: string
      }
      expect(row.task_status).toBe('pending')
      const record = h.db
        .prepare(
          `SELECT verb, from_status, to_status, note, actor, session_id FROM task_records WHERE task_id = ? AND verb = 'transition' ORDER BY created_at DESC, id DESC LIMIT 1`,
        )
        .get(id) as {
        from_status: string
        to_status: string
        note: string
        actor: string
        session_id: string
      }
      expect(record.from_status).toBe('in_progress')
      expect(record.to_status).toBe('pending')
      expect(record.note).toContain('worker spawn failed')
      expect(record.actor).toBe('core')
      expect(record.session_id).toBe('s-1')
      expect(h.events.emitted).toContain(h.projectKey)
    } finally {
      h.dispose()
    }
  })

  it('非 in_progress 行（已 pending/completed/interrupted）：no-op false 零写入零事件（幂等——只退真正滞留的认领）', async () => {
    const h = createTasksHarness()
    try {
      const pendingId = seedTask(h, 'feat-x', '1', { status: 'pending' })
      const doneId = seedTask(h, 'feat-x', '2', { status: 'completed' })
      const released = await releaseClaimedTask(h.verbDeps, {
        projectKey: h.projectKey,
        sessionId: 's-1',
        taskRef: { slug: 'feat-x', localId: '1' },
        reason: 'worker spawn failed',
      })
      expect(released).toBe(false)
      expect(
        h.db
          .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
          .get(pendingId),
      ).toMatchObject({ task_status: 'pending' })
      expect(
        h.db
          .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
          .get(doneId),
      ).toMatchObject({ task_status: 'completed' })
      expect(h.events.emitted).toHaveLength(0)
    } finally {
      h.dispose()
    }
  })
})
