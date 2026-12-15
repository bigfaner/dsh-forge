// review_task_ac 工具面单测（ac-projection-alignment-and-review §2.3 t9）：
// ① 仅主会话可用——worker 会话（dispatch-core workerSourceTasks 注册表在册）调用被拒；
// ② 判据校验（纯任务域）：每条 criterion 归一化后等于该任务定义判据或该任务任一历史
//    结算项判据，否则拒收并列出可用定义判据；
// ③ met 与 evidence 必填——met 非布尔 / evidence 缺席或空串均拒收；
// ④ t10 起受理即追加落库（evidence_json.source=review、commit_hash 空）——合法入参追加
//    一条结算记录，原记录保留。
import { describe, expect, it } from 'vitest'
import {
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
  ToolArgsError,
} from '@deepseek-ai/dsh-tools'
import {
  createReviewTaskAcTool,
  REVIEW_TASK_AC_TOOL,
} from '../../host/tools/review-task-ac.js'
import {
  forgetWorkerSourceTask,
  rememberWorkerSourceTask,
} from '../../host/dispatch-core/assemble.js'
import {
  createTasksService,
  type TasksService,
} from '../../host/domain/tasks/service.js'
import { createTasksHarness, seedTask } from '../domain-tasks/harness.js'
import { createSettlementRepo } from '../../host/db/repositories/settlement-repo.js'
import type { TaskToolExecFace } from '../../host/tools/faces.js'
import type { SQLInputValue } from 'node:sqlite'

const execOf = (sessionId: string): TaskToolExecFace =>
  ({ sessionId }) as TaskToolExecFace

const DEF_A = '对齐函数单测覆盖相等与前缀'
const DEF_B = '复核动词仅主会话可用'
const SETTLED = '句末标点漂移判据原文Ａ。'

function seed(): ReturnType<typeof createTasksHarness> {
  const h = createTasksHarness()
  seedTask(h, 'feat-x', '2.1')
  h.db
    .prepare(
      `UPDATE task_tasks SET ac_json = ? WHERE project_key = ? AND slug = 'feat-x' AND local_id = '2.1'`,
    )
    .run(JSON.stringify([DEF_A, DEF_B]), h.projectKey)
  const id = h.db
    .prepare<
      SQLInputValue[],
      { id: string }
    >(`SELECT id FROM task_tasks WHERE project_key = ? AND slug = 'feat-x' AND local_id = '2.1'`)
    .get(h.projectKey)!.id
  createSettlementRepo(h.db).appendSettlement({
    taskId: id,
    result: 'success',
    acResults: [{ criterion: SETTLED, met: true, evidence: 'worker 结算原文' }],
    evidence: { summary: 's' },
  })
  return h
}

function serviceOf(h: ReturnType<typeof createTasksHarness>) {
  return createTasksService({
    db: h.db,
    events: h.events,
    resolveWsPath: () => '',
  })
}

function toolOf(tasks: Pick<TasksService, 'reviewTaskAc'>, projectKey = 'pk') {
  return createReviewTaskAcTool({
    tasks,
    resolveProjectKey: () => projectKey,
  })
}

const validResults: {
  criterion: string
  met: boolean
  evidence: string
  sources?: string[]
}[] = [
  { criterion: DEF_A, met: true, evidence: 'vitest run ac-match —— 全绿' },
  {
    criterion: SETTLED,
    met: false,
    evidence: '句末句号丢失，未达成',
    sources: [SETTLED],
  },
]

describe('review_task_ac schema 面与入参前置校验（defineTool）', () => {
  it('方言契约：parameters/output.schema 经官方 enforced subset 校验在位（defineTool 定义时已编译）', () => {
    const h = seed()
    try {
      const tool = toolOf(serviceOf(h))
      expect(() => assertObjectJsonSchema(tool.parameters)).not.toThrow()
      expect(() => assertSupportedJsonSchema(tool.output.schema)).not.toThrow()
      expect(tool.parameters.required).toEqual(['slug', 'local_id', 'results'])
      // 失败支经 withFailureVariantSpec 单源包裹（oneOf 第二支 = forge 失败 DTO）
      expect(tool.output.schema).toHaveProperty('oneOf')
    } finally {
      h.dispose()
    }
  })

  it('results 缺席被前置校验拒（ToolArgsError，执行体不触达）', async () => {
    const h = seed()
    try {
      const tool = toolOf(serviceOf(h))
      await expect(
        tool.execute({ slug: 'feat-x', local_id: '2.1' }, execOf('main-1')),
      ).rejects.toThrow(ToolArgsError)
      await expect(
        tool.execute({ slug: 'feat-x', local_id: '2.1' }, execOf('main-1')),
      ).rejects.toThrow(/results/)
    } finally {
      h.dispose()
    }
  })

  it('results 空数组在执行点被拒（方言外约束 minItems 降执行点——spec 已裁决）', async () => {
    const h = seed()
    try {
      const tool = toolOf(serviceOf(h))
      await expect(
        tool.execute(
          { slug: 'feat-x', local_id: '2.1', results: [] },
          execOf('main-1'),
        ),
      ).rejects.toThrow(/non-empty array/)
    } finally {
      h.dispose()
    }
  })
})

describe('review_task_ac 仅主会话可用', () => {
  it('worker 会话（workerSourceTasks 在册）调用被拒', async () => {
    const h = seed()
    try {
      rememberWorkerSourceTask('wsess-1', 't-1')
      const tool = toolOf(serviceOf(h))
      await expect(
        tool.execute(
          { slug: 'feat-x', local_id: '2.1', results: validResults },
          execOf('wsess-1'),
        ),
      ).rejects.toThrow(/main session only/i)
    } finally {
      forgetWorkerSourceTask('wsess-1')
      h.dispose()
    }
  })

  it('主会话（未登记 worker）同一入参通过', async () => {
    const h = seed()
    try {
      const tool = toolOf(serviceOf(h), h.projectKey)
      const out = (await tool.execute(
        { slug: 'feat-x', local_id: '2.1', results: validResults },
        execOf('main-1'),
      )) as { taskId: string; accepted: boolean }
      expect(out.accepted).toBe(true)
      expect(out.taskId).toBe('t-feat-x-2_1')
    } finally {
      h.dispose()
    }
  })
})

describe('review_task_ac 判据校验（归一化：定义判据 ∪ 历史结算项）', () => {
  it('等于定义判据 → 受理（matched=definition）', async () => {
    const h = seed()
    try {
      const out = (await serviceOf(h).reviewTaskAc({
        projectKey: h.projectKey,
        taskRef: { slug: 'feat-x', localId: '2.1' },
        results: [
          { criterion: DEF_A, met: true, evidence: 'e', sources: [SETTLED] },
        ],
      })) as { results: readonly { matched: string }[] }
      expect(out.results[0]!.matched).toBe('definition')
    } finally {
      h.dispose()
    }
  })

  it('等于历史结算项（trim + 全半角折叠归一化后）→ 受理（matched=settlement）', async () => {
    const h = seed()
    try {
      const drifted = SETTLED.replace('Ａ', 'A')
      const out = (await serviceOf(h).reviewTaskAc({
        projectKey: h.projectKey,
        taskRef: { slug: 'feat-x', localId: '2.1' },
        results: [
          {
            criterion: drifted,
            met: false,
            evidence: '漂移原文复核',
            sources: [SETTLED],
          },
        ],
      })) as { results: readonly { matched: string }[] }
      expect(out.results[0]!.matched).toBe('settlement')
    } finally {
      h.dispose()
    }
  })

  it('不可归一的判据 → 拒收并列出可用定义判据', async () => {
    const h = seed()
    try {
      await expect(
        serviceOf(h).reviewTaskAc({
          projectKey: h.projectKey,
          taskRef: { slug: 'feat-x', localId: '2.1' },
          results: [
            { criterion: '完全无关的判据文本', met: true, evidence: 'e' },
          ],
        }),
      ).rejects.toThrow(
        new RegExp(`${DEF_A.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`),
      )
    } finally {
      h.dispose()
    }
  })
})

describe('review_task_ac met 与 evidence 必填（工具面拒收）', () => {
  it('met 非布尔拒收', async () => {
    const h = seed()
    try {
      const tool = toolOf(serviceOf(h))
      await expect(
        tool.execute(
          {
            slug: 'feat-x',
            local_id: '2.1',
            results: [{ criterion: DEF_A, met: 'true', evidence: 'e' }],
          },
          execOf('main-1'),
        ),
      ).rejects.toThrow(/met/)
    } finally {
      h.dispose()
    }
  })

  it('evidence 缺席 / 空串拒收', async () => {
    const h = seed()
    try {
      const tool = toolOf(serviceOf(h))
      await expect(
        tool.execute(
          {
            slug: 'feat-x',
            local_id: '2.1',
            results: [{ criterion: DEF_A, met: true }],
          },
          execOf('main-1'),
        ),
      ).rejects.toThrow(/evidence/)
      await expect(
        tool.execute(
          {
            slug: 'feat-x',
            local_id: '2.1',
            results: [{ criterion: DEF_A, met: true, evidence: '' }],
          },
          execOf('main-1'),
        ),
      ).rejects.toThrow(/evidence/)
    } finally {
      h.dispose()
    }
  })
})

describe('review_task_ac 落库（t10 起受理即追加结算行）', () => {
  it('合法入参追加一条结算记录：原记录保留 + source=review + commit_hash 空 + result=blocked', async () => {
    const h = seed()
    try {
      const before = (
        h.db
          .prepare<
            SQLInputValue[],
            { n: number }
          >(`SELECT COUNT(*) AS n FROM task_settlements`)
          .get() as { n: number }
      ).n
      const tool = toolOf(serviceOf(h), h.projectKey)
      await tool.execute(
        { slug: 'feat-x', local_id: '2.1', results: validResults, note: 'n' },
        execOf('main-1'),
      )
      const rows = h.db
        .prepare<
          SQLInputValue[],
          {
            result: string
            commit_hash: string | null
            evidence_json: string | null
          }
        >(
          `SELECT result, commit_hash, evidence_json FROM task_settlements ORDER BY created_at, seq, id`,
        )
        .all()
      expect(rows).toHaveLength(before + 1)
      const latest = rows[1]!
      expect(latest.result).toBe('blocked')
      expect(latest.commit_hash).toBeNull()
      expect(
        (JSON.parse(latest.evidence_json!) as { source?: string }).source,
      ).toBe('review')
    } finally {
      h.dispose()
    }
  })

  it('注册名常量 = review_task_ac（snake_case 单源）', () => {
    expect(REVIEW_TASK_AC_TOOL).toBe('review_task_ac')
  })
})
