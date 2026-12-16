import { describe, expect, it } from 'vitest'
import type { TaskCard } from '@dsh-forge/lib-api/dto/forge'
import { swimColumnsOf } from './swim-columns.js'

/** TaskCard 夹具（最小形状 + 覆盖位） */
function card(over: Partial<TaskCard> = {}): TaskCard {
  return {
    taskId: 't-1',
    slug: 'm2-pipeline',
    localId: '2.4',
    title: 'tool 半身对接',
    taskType: 'coding-feature',
    taskStatus: 'completed',
    prerequisites: [],
    sessionCount: 0,
    ...over,
  }
}

describe('swimColumnsOf（AC3 八态横向列投影）', () => {
  it('八态行序（contracts TASK_STATUSES——S3 +interrupted）；0 计数列 = 空卡列（折叠归组件）', () => {
    const columns = swimColumnsOf([
      card({ taskId: 'a', taskStatus: 'pending' }),
      card({ taskId: 'b', taskStatus: 'completed' }),
      card({ taskId: 'c', taskStatus: 'pending' }),
    ])
    expect(columns.map((col) => col.status)).toEqual([
      'pending',
      'in_progress',
      'completed',
      'blocked',
      'suspended',
      'interrupted',
      'skipped',
      'rejected',
    ])
    expect(columns[0]?.cards.map((t) => t.taskId)).toEqual(['a', 'c'])
    expect(columns[1]?.cards).toEqual([])
    expect(columns[2]?.cards.map((t) => t.taskId)).toEqual(['b'])
  })

  it('空卡集 = 全列空卡（列集不塌缩）', () => {
    const columns = swimColumnsOf([])
    expect(columns).toHaveLength(8)
    for (const col of columns) expect(col.cards).toEqual([])
  })
})
