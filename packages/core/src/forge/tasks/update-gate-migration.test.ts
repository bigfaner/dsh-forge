// gate-task-type-retirement 补钉（bug 3fde75bc 覆盖真空）：历史 gate 行改型路径——
// task_type='gate' 存量非终态行经 updateTask 改型到词表内类型（退役处置出口）。
// 临时 SQLite 夹具（update.test.ts harness 形制）。
import { afterEach, describe, expect, it } from 'vitest'
import { updateTask } from './update.js'
import { createTasksHarness, seedFeature, seedTask, type TasksHarness } from './harness.js'

let h: TasksHarness | undefined
afterEach(() => {
  h?.dispose()
  h = undefined
})

function svc() {
  h ??= createTasksHarness()
  return (input: Parameters<typeof updateTask>[1]) => updateTask({ store: h!.store, events: h!.events }, input)
}

const P = () => h!.projectId
const rows = (sql: string, ...args: unknown[]): unknown[] =>
  h!.db.prepare(sql).all(...args) as unknown[]

describe('AC（gate 退役改型出口）历史 gate 行改型到词表内类型', () => {
  it('task_type=gate 存量 pending 行 updateTask type→doc：改型落库 + 快照所见即所得 + 审计行', async () => {
    const update = svc()
    seedFeature(h!.db, { slug: 'fg', status: 'tasks' })
    const id = seedTask(h!.db, 'fg', '1.1')
    // 词表退役后 seedTask 无法种 gate（type: TaskType）——直写列模拟历史存量行
    h!.db.prepare(`UPDATE tasks SET task_type = 'gate' WHERE id = ?`).run(id)
    const snap = await update({ projectId: P(), taskRef: { slug: 'fg', localId: '1.1' }, type: 'doc' })
    expect(snap.taskType).toBe('doc')
    expect(snap.taskStatus).toBe('pending')
    expect(
      h!.db.prepare<unknown[], { task_type: string }>(`SELECT task_type FROM tasks WHERE id = ?`).get(id),
    ).toEqual({ task_type: 'doc' })
    expect(rows(`SELECT verb, actor FROM task_records WHERE task_id = ?`, id)).toEqual([
      { verb: 'updateTask', actor: 'plugin-tool' },
    ])
  })

  it('gate 行同改型调用事件单发（tasks.changed 消费面刷新不丢）', async () => {
    const update = svc()
    seedFeature(h!.db, { slug: 'fg2', status: 'tasks' })
    const id = seedTask(h!.db, 'fg2', '1.1')
    h!.db.prepare(`UPDATE tasks SET task_type = 'gate' WHERE id = ?`).run(id)
    await update({ projectId: P(), taskRef: { slug: 'fg2', localId: '1.1' }, type: 'coding-fix' })
    expect(h!.events.emitted).toEqual([{ projectId: P() }])
  })
})
