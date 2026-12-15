// review_task_ac t10 单测（ac-projection-alignment-and-review §2.3）：
// ① sources 覆盖闸——results 各条 sources 并集须覆盖该任务最新结算中全部不可对齐项
//    （按 ac-match 对齐函数判定），否则拒收并列出未覆盖项；未知来源原文同样拒收。
// ② 回执预演——每条结论对齐到哪条任务定义判据（exact/prefix/none）+ 仍未对齐的定义判据。
// ③ 落库——追加一条结算记录，原记录保留；evidence_json 含 source=review；commit_hash 为空；
//    全部达成 result=success，任一未达成 result=blocked。
import { describe, expect, it } from 'vitest'
import type { SQLInputValue } from 'node:sqlite'
import { createTasksService } from '../../host/domain/tasks/service.js'
import { createTasksHarness, seedTask } from '../domain-tasks/harness.js'
import { createSettlementRepo } from '../../host/db/repositories/settlement-repo.js'

const DEF_A = '对齐函数单测覆盖相等与前缀'
const DEF_B = '复核动词仅主会话可用'
const DEF_C = '回执预演列出对齐面'
const SETTLED = '句末标点漂移判据原文Ａ。'

function seed(): ReturnType<typeof createTasksHarness> {
  const h = createTasksHarness()
  seedTask(h, 'feat-x', '2.1')
  h.db
    .prepare(
      `UPDATE task_tasks SET ac_json = ? WHERE project_key = ? AND slug = 'feat-x' AND local_id = '2.1'`,
    )
    .run(JSON.stringify([DEF_A, DEF_B, DEF_C]), h.projectKey)
  const id = h.db
    .prepare<
      SQLInputValue[],
      { id: string }
    >(`SELECT id FROM task_tasks WHERE project_key = ? AND slug = 'feat-x' AND local_id = '2.1'`)
    .get(h.projectKey)!.id
  createSettlementRepo(h.db).appendSettlement({
    taskId: id,
    result: 'success',
    acResults: [
      { criterion: DEF_A, met: true, evidence: 'worker 结算原文' },
      { criterion: SETTLED, met: false, evidence: '句末句号丢失' },
    ],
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

describe('review_task_ac sources 覆盖闸（t10）', () => {
  it('未覆盖最新结算不可对齐项 → 拒收并列出未覆盖项', async () => {
    const h = seed()
    try {
      await expect(
        serviceOf(h).reviewTaskAc({
          projectKey: h.projectKey,
          taskRef: { slug: 'feat-x', localId: '2.1' },
          results: [{ criterion: DEF_A, met: true, evidence: 'e' }],
        }),
      ).rejects.toThrow(
        new RegExp(`${SETTLED.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`),
      )
    } finally {
      h.dispose()
    }
  })

  it('sources 吸收全部不可对齐项 → 受理', async () => {
    const h = seed()
    try {
      const out = (await serviceOf(h).reviewTaskAc({
        projectKey: h.projectKey,
        taskRef: { slug: 'feat-x', localId: '2.1' },
        results: [
          { criterion: DEF_A, met: true, evidence: 'e' },
          { criterion: SETTLED, met: true, evidence: 'e2', sources: [SETTLED] },
        ],
      })) as { accepted: boolean }
      expect(out.accepted).toBe(true)
    } finally {
      h.dispose()
    }
  })

  it('sources 含非结算项原文 → 拒收', async () => {
    const h = seed()
    try {
      await expect(
        serviceOf(h).reviewTaskAc({
          projectKey: h.projectKey,
          taskRef: { slug: 'feat-x', localId: '2.1' },
          results: [
            {
              criterion: DEF_A,
              met: true,
              evidence: 'e',
              sources: ['凭空捏造的结算项'],
            },
          ],
        }),
      ).rejects.toThrow(/source/i)
    } finally {
      h.dispose()
    }
  })
})

describe('review_task_ac 回执预演（t10）', () => {
  it('每条结论携带对齐面（exact/prefix/none）+ 仍未对齐的定义判据清单', async () => {
    const h = seed()
    try {
      const out = (await serviceOf(h).reviewTaskAc({
        projectKey: h.projectKey,
        taskRef: { slug: 'feat-x', localId: '2.1' },
        results: [
          { criterion: SETTLED, met: true, evidence: 'e2', sources: [SETTLED] },
          { criterion: DEF_A, met: true, evidence: 'e' },
        ],
      })) as {
        results: readonly {
          criterion: string
          alignedTo: string | null
          alignment: string
        }[]
        unaligned: readonly string[]
      }
      const byCriterion = new Map(out.results.map((r) => [r.criterion, r]))
      const defAVerdict = byCriterion.get(DEF_A)!
      expect(defAVerdict.alignedTo).toBe(DEF_A)
      expect(defAVerdict.alignment).toBe('exact')
      const settledVerdict = byCriterion.get(SETTLED)!
      // SETTLED 对齐到其漂移来源判据——此处定义判据集中无前缀关系，判不可对齐
      expect(settledVerdict.alignedTo).toBeNull()
      expect(settledVerdict.alignment).toBe('none')
      expect(out.unaligned).toEqual([DEF_B, DEF_C])
    } finally {
      h.dispose()
    }
  })
})

describe('review_task_ac 落库（t10）', () => {
  it('追加一条结算记录：原记录保留 + evidence_json 含 source=review + commit_hash 为空', async () => {
    const h = seed()
    try {
      const svc = serviceOf(h)
      await svc.reviewTaskAc({
        projectKey: h.projectKey,
        taskRef: { slug: 'feat-x', localId: '2.1' },
        results: [
          { criterion: DEF_A, met: true, evidence: 'e' },
          { criterion: SETTLED, met: true, evidence: 'e2', sources: [SETTLED] },
        ],
        note: '复核收口',
      })
      const rows = h.db
        .prepare<
          SQLInputValue[],
          {
            id: string
            result: string
            commit_hash: string | null
            evidence_json: string | null
          }
        >(
          `SELECT id, result, commit_hash, evidence_json FROM task_settlements ORDER BY created_at, seq, id`,
        )
        .all()
      expect(rows).toHaveLength(2)
      const latest = rows[1]!
      expect(latest.result).toBe('success')
      expect(latest.commit_hash).toBeNull()
      const evidence = JSON.parse(latest.evidence_json!) as {
        source?: string
        summary?: string
      }
      expect(evidence.source).toBe('review')
      expect(evidence.summary).toBe('复核收口')
    } finally {
      h.dispose()
    }
  })

  it('任一未达成 → result=blocked（reason 必填仍满足两形校验）', async () => {
    const h = seed()
    try {
      await serviceOf(h).reviewTaskAc({
        projectKey: h.projectKey,
        taskRef: { slug: 'feat-x', localId: '2.1' },
        results: [
          { criterion: DEF_A, met: true, evidence: 'e' },
          {
            criterion: SETTLED,
            met: false,
            evidence: 'e2',
            sources: [SETTLED],
          },
        ],
      })
      const latest = h.db
        .prepare<
          SQLInputValue[],
          { result: string; evidence_json: string | null }
        >(`SELECT result, evidence_json FROM task_settlements ORDER BY created_at DESC, seq DESC LIMIT 1`)
        .get()
      expect(latest!.result).toBe('blocked')
      const evidence = JSON.parse(latest!.evidence_json!) as {
        source?: string
        reason?: string
      }
      expect(evidence.source).toBe('review')
      expect(evidence.reason).not.toBe('')
    } finally {
      h.dispose()
    }
  })

  it('复核行成为该任务最新结算行（seq 链内递增，ac_results 为复核结论）', async () => {
    const h = seed()
    try {
      await serviceOf(h).reviewTaskAc({
        projectKey: h.projectKey,
        taskRef: { slug: 'feat-x', localId: '2.1' },
        results: [
          { criterion: DEF_A, met: true, evidence: 'e', sources: [SETTLED] },
        ],
      })
      const rows = h.db
        .prepare<
          SQLInputValue[],
          { seq: number; ac_results_json: string }
        >(`SELECT seq, ac_results_json FROM task_settlements ORDER BY seq`)
        .all()
      expect(rows.map((r) => r.seq)).toEqual([1, 2])
      const acResults = JSON.parse(rows[1]!.ac_results_json) as {
        criterion: string
        met: boolean
      }[]
      expect(acResults).toEqual([
        { criterion: DEF_A, met: true, evidence: 'e' },
      ])
    } finally {
      h.dispose()
    }
  })
})
