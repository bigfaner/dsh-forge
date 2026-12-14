// updateTask 终态守卫测试（spec ac-projection-alignment-and-review §2.8——终态任务不允许
// 任何更改，验收标准也在其内；用户裁决 2026-11-29）。钉现行行为：状态门（update.ts
// UPDATABLE_TASK_STATUSES = pending/blocked/suspended）在任何写入前拒绝，终态一律 ERR_TASK_LOCKED。
import { beforeEach, describe, expect, it } from 'vitest'
import type { SQLInputValue } from 'node:sqlite'
import {
  updateTask,
  type UpdateTaskInput,
} from '../../host/domain/tasks/update.js'
import { createTasksHarness, seedTask, type TasksHarness } from './harness.js'

let h: TasksHarness
beforeEach(() => {
  h = createTasksHarness()
})

interface TaskTasksWideRow {
  title: string
  task_type: string
  task_status: string
  priority: string
  brief: string
  ac_json: string | null
  scope_json: string | null
  context_json: string | null
  complexity: string
  expert: string | null
  tiers: string | null
  fix_of_task_id: string | null
}

/** snapshot 杂讯面（id/时间戳/状态以外全量）——变更即守卫语义失效，须同步更新 */
function wideFields(taskId: string): TaskTasksWideRow {
  return h.db
    .prepare<SQLInputValue | undefined, TaskTasksWideRow>(
      `SELECT title, task_type, task_status, priority, brief, ac_json, scope_json, context_json,
              complexity, expert, tiers, fix_of_task_id FROM task_tasks WHERE id = ?`,
    )
    .get(taskId) as TaskTasksWideRow
}

describe('updateTask 终态守卫（spec §2.8：终态任何字段一律拒写）', () => {
  const TERMINAL_STATUSES = ['completed', 'rejected', 'skipped'] as const

  for (const status of TERMINAL_STATUSES) {
    it(`${status}：逐字段（含 acceptance_criteria）全部被拒（ERR_TASK_LOCKED），零落库`, async () => {
      const t = seedTask(h, 'alpha', '1', { status })
      const ref = {
        projectKey: h.projectKey,
        taskRef: { slug: 'alpha', localId: '1' },
      }
      const before = wideFields(t)

      // 逐字段尝试改写——验收标准（acceptanceCriteria）显式在内
      const fieldWrites: Array<Partial<UpdateTaskInput>> = [
        { title: '改标题' },
        { expert: 'tech-writer' },
        { priority: 'P0' },
        { complexity: 'low' },
        { brief: '改简报' },
        { acceptanceCriteria: ['被偷换的判据'] },
        { scope: { created: ['a.ts'], modified: [], removed: [] } },
        { context: { K: 'V' } },
        { tiers: ['internal-api'] },
        { dependsOn: [] },
        { dependsOnAppend: ['2'] },
      ]
      for (const patch of fieldWrites) {
        await expect(
          updateTask(h.verbDeps, { ...ref, ...patch }),
        ).rejects.toMatchObject({ code: 'ERR_TASK_LOCKED' })
      }

      // 零落库：宽字段逐列不变、审计零行
      expect(wideFields(t)).toEqual(before)
      expect(
        h.db
          .prepare(`SELECT COUNT(*) AS n FROM task_records WHERE task_id = ?`)
          .get(t),
      ).toMatchObject({ n: 0 })
      expect(
        h.db
          .prepare(`SELECT COUNT(*) AS n FROM task_edges WHERE task_id = ?`)
          .get(t),
      ).toMatchObject({ n: 0 })
    })
  }

  it('interrupted（中断态，同属不可改集）：改写被拒（ERR_TASK_LOCKED）', async () => {
    seedTask(h, 'alpha', '2', { status: 'interrupted' })
    await expect(
      updateTask(h.verbDeps, {
        projectKey: h.projectKey,
        taskRef: { slug: 'alpha', localId: '2' },
        title: 'x',
      }),
    ).rejects.toMatchObject({ code: 'ERR_TASK_LOCKED' })
  })
})
