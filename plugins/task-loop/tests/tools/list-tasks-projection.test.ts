// list_tasks 工具输出瘦身单测（N-7——工具侧轻投影）：输出值只含 agent 列表场景字段
// （自然键/标题/状态/优先级/专家/前置 localId 摘要/会话数/fix 源标）；AC 全文、会话 id 集、
// 时长、taskId/taskType/containerSlug 等大字段或冗余键不进输出——按需读走 query_task。
import { beforeEach, describe, expect, it } from 'vitest'
import { createListTasksTool } from '../../host/tools/list-tasks.js'
import type { ToolArgValue } from '../../host/tools/args.js'
import {
  createTasksHarness,
  seedFixPair,
  seedLink,
  seedRecord,
  seedReviewedCard,
  seedTask,
  type TasksHarness,
} from '../domain-tasks/harness.js'

let h: TasksHarness
beforeEach(() => {
  h = createTasksHarness()
})

function tool() {
  return createListTasksTool({
    verbDeps: h.verbDeps,
    resolveProjectKey: () => h.projectKey,
  })
}

/** 工具输出行（defineTool 值域——ToolArgValue 对象支投影，逐键断言面） */
type RowCard = { readonly [K in string]: ToolArgValue }

const ALLOWED_KEYS = new Set([
  'slug',
  'localId',
  'title',
  'taskStatus',
  'priority',
  'expert',
  'sessionCount',
  'prerequisites',
  'sourceTask',
])

const FORBIDDEN_KEYS = [
  'acceptanceCriteria',
  'sessionIds',
  'actualDurationMs',
  'taskId',
  'taskType',
  'containerSlug',
] as const

describe('list_tasks 输出轻投影（N-7）', () => {
  it('卡值只含白名单键；AC 全文/会话 id 集/时长/冗余键不进输出；前置投影仅 localId', async () => {
    seedReviewedCard(h, {
      ac: ['判据全文一很长……', '判据全文二更长……'],
      settlementAc: [{ criterion: '判据全文一很长……', met: true }],
    })
    seedTask(h, 'alpha', '0', { status: 'completed' })
    const fix = seedFixPair(h, { slug: 'alpha', sourceLocalId: '1' })
    seedRecord(h, fix.fixId, { verb: 'claim', sessionId: 's-1' })
    seedLink(h, fix.fixId, 's-2')
    seedTask(h, 'alpha', '9', { priority: 'P1' })

    const value = (await tool().execute({}, {})) as {
      cards: RowCard[]
    }
    expect(value.cards).toHaveLength(5)
    for (const card of value.cards) {
      for (const key of Object.keys(card)) {
        expect(ALLOWED_KEYS.has(key), `键 ${key} 不在白名单`).toBe(true)
      }
      for (const key of FORBIDDEN_KEYS) {
        expect(key in card, `${key} 应被摘除`).toBe(false)
      }
      expect(['alpha', 'feat-x']).toContain(card.slug)
      expect(card.title).toContain('任务')
      for (const p of card.prerequisites as readonly RowCard[]) {
        expect(Object.keys(p)).toEqual(['localId'])
      }
    }
    const fixCard = value.cards.find((c) => c.localId === 'fix-1')
    expect(fixCard?.sourceTask).toEqual({ slug: 'alpha', localId: '1' })
    expect(fixCard?.sessionCount).toBe(2)
    const p1Card = value.cards.find((c) => c.localId === '9')
    expect(p1Card?.priority).toBe('P1')
  })

  it('render 文本面保留列表行信息（键/状态/优先级/标题/前置/会话数/fix 源）', async () => {
    const fix = seedFixPair(h, { slug: 'alpha', sourceLocalId: '1' })
    seedRecord(h, fix.fixId, { verb: 'claim', sessionId: 's-1' })
    const value = (await tool().execute({}, {})) as { cards: RowCard[] }
    const def = tool()
    const rendered = def.output.render({}, value)
    const first = rendered[0]!
    const text = 'text' in first ? first.text : ''
    expect(text).toContain('✓')
    expect(text).toContain('alpha/fix-1 [pending]')
    expect(text).toContain('fix from: alpha/1')
    expect(text).toContain('sessions: 1')
  })
})
