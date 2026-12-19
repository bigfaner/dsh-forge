import { beforeEach, describe, expect, it } from 'vitest'
import Database from '@dsh-forge/lib-db'
import { taskDetail } from '../../host/domain/tasks/detail.js'
import { hydrateTaskCards, listTasks } from '../../host/domain/tasks/list.js'
import {
  createTasksHarness,
  seedEdge,
  seedLink,
  seedRecord,
  seedTask,
  type TasksHarness,
} from './harness.js'

let h: TasksHarness
beforeEach(() => {
  h = createTasksHarness()
})

const executedSql: string[] = []
class RecordingDb extends Database {
  override prepare<P, R>(sql: string): Database.Statement<P, R> {
    executedSql.push(sql)
    return super.prepare<P, R>(sql)
  }
}

function withSqlRecording(): RecordingDb {
  executedSql.length = 0
  Object.setPrototypeOf(h.db, RecordingDb.prototype)
  return h.db as RecordingDb
}

const AGGREGATE_SHAPES: readonly RegExp[] = [
  /GROUP BY task_id/,
  /FROM task_edges e JOIN task_tasks t ON t\.id = e\.prerequisite_id/,
  /UNION/,
]

function seedNoiseTasks(count: number): void {
  for (let i = 0; i < count; i++) {
    const id = seedTask(h, 'noise', `${i + 1}`, {})
    seedRecord(h, id, { verb: 'submit', sessionId: `noise-rec-${i}` })
    seedLink(h, id, `noise-link-${i}`)
    if (i > 0) seedEdge(h, id, seedTask(h, 'noise-prereq', `${i}`, {}))
  }
}

describe('hydrateTaskCards 聚合限定请求行集', () => {
  it('单任务 detail 水化：三条聚合带 task_id IN 行集过滤；无关任务的副行不进入结果', async () => {
    const target = seedTask(h, 'alpha', '1.1', {})
    seedNoiseTasks(40)
    const spyDb = withSqlRecording()
    const detail = await taskDetail(
      { db: spyDb, resolveWsPath: () => '.' },
      { projectKey: h.projectKey, taskId: target },
    )
    const aggregates = executedSql.filter((sql) =>
      AGGREGATE_SHAPES.some((re) => re.test(sql)),
    )
    expect(aggregates.length).toBeGreaterThanOrEqual(3)
    for (const sql of aggregates) {
      expect(sql).toContain('task_id IN (')
    }
    expect(detail.prerequisites).toEqual([])
    expect(detail.waitingOnMe).toEqual([])
    expect(detail.sessions).toEqual([])
    expect(detail.sessionCount).toBe(0)
    expect('sessionIds' in detail).toBe(false)
  })

  it('空行集零 SQL：不发任何聚合查询直接返回空', () => {
    seedNoiseTasks(5)
    const spyDb = withSqlRecording()
    expect(hydrateTaskCards(spyDb, [])).toEqual([])
    expect(executedSql).toEqual([])
  })

  it('行集超分块上限仍完整水化：520 条噪声任务逐卡 sessionCount/前置齐全', async () => {
    seedNoiseTasks(520)
    const cards = await listTasks(h.verbDeps, { projectKey: h.projectKey })
    expect(cards).toHaveLength(520 + 519)
    for (const card of cards) {
      expect(card.sessionCount).toBe(card.slug === 'noise' ? 2 : 0)
    }
  })
})
