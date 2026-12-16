import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { computeMetrics } from '../../host/domain/checkpoints/metrics.js'
import { createReviewReadFace } from '../../host/domain/checkpoints/review.js'
import { createTasksService } from '../../host/domain/tasks/service.js'
import { createSettlementRepo } from '../../host/db/repositories/settlement-repo.js'
import {
  ForgeTasksRemote,
  type ForgeProjectsIdentityFace,
  type TasksServiceFace,
} from '../../host/assembly/typert-remotes.js'
import type { BugsListFace } from '../../host/assembly/bugs-face.js'
import type { BugCard } from '@dsh-forge/lib-api/dto/bugs'
import {
  createTasksHarness,
  seedTask,
  type TasksHarness,
} from '../domain-tasks/harness.js'

let h: TasksHarness
beforeEach(() => {
  h = createTasksHarness()
})

function buildService(): TasksServiceFace {
  return createTasksService({
    db: h.db,
    events: h.events,
    resolveWsPath: () => 'Z:\\ws\\domain-tasks',
  })
}

function remoteOf(deps: {
  readonly tasks: () => TasksServiceFace
  readonly review?: () => ReturnType<typeof createReviewReadFace> | undefined
  readonly bugs?: () => Promise<BugsListFace | undefined>
  readonly projects?: ForgeProjectsIdentityFace
}): ForgeTasksRemote {
  const projects: ForgeProjectsIdentityFace = deps.projects ?? {
    getProject: async () => ({ wsPath: 'Z:\\ws\\domain-tasks' }),
  }
  return new ForgeTasksRemote(new Context(), {
    projects: () => projects,
    tasks: deps.tasks,
    ...(deps.review !== undefined ? { review: deps.review } : {}),
    ...(deps.bugs !== undefined ? { bugs: deps.bugs } : {}),
  })
}

function seedCheckpoint(o: {
  slug: string
  mark: string
  waveSeq?: number
  createdAt: string
}): void {
  h.db
    .prepare(
      `INSERT INTO task_checkpoints (id, project_key, slug, mark, wave_seq, created_at, base_commit_hash,
         tasks_total, commits_total, fixes_total, evidence_debts_total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      `cp-${o.mark}-${o.createdAt}`,
      h.projectKey,
      o.slug,
      o.mark,
      o.waveSeq ?? null,
      o.createdAt,
      'b1',
      3,
      2,
      0,
      0,
    )
}

function bugCardOf(o: {
  bugId: string
  summary: string
  sourceTaskId?: string
  errorType?: string
}): BugCard {
  return {
    bugId: o.bugId,
    summary: o.summary,
    bugDesc: 'd',
    triggerDesc: 't',
    expected: 'e',
    actual: 'a',
    bugStatus: 'open',
    reporter: 'r',
    createdAt: '2026-01-01T00:00:02.500Z',
    updatedAt: '2026-01-01T00:00:02.500Z',
    ...(o.sourceTaskId !== undefined ? { sourceTaskId: o.sourceTaskId } : {}),
    ...(o.errorType !== undefined ? { errorType: o.errorType } : {}),
  }
}

const bugsFaceOf = (
  rows: readonly BugCard[],
): (() => Promise<BugsListFace>) => {
  const face: BugsListFace = { listBugs: async () => [...rows] }
  return () => Promise.resolve(face)
}

describe('reviewTimeline（D5 三源归并出参）', () => {
  it('检查点/任务事件/缺陷登记交错升序归并；同秒批量创建合并为一条并列任务；时间截断到秒', async () => {
    const t1 = seedTask(h, 'alpha', '1', {
      createdAt: '2026-01-01T00:00:00.100Z',
    })
    const t2 = seedTask(h, 'alpha', '2', {
      createdAt: '2026-01-01T00:00:00.900Z',
    })
    const t3 = seedTask(h, 'alpha', '3', {
      createdAt: '2026-01-01T00:00:05.000Z',
    })
    const repo = createSettlementRepo(h.db)
    repo.appendSettlement({
      taskId: t1,
      result: 'blocked',
      evidence: { reason: 'AC 2 条未核销' },
      createdAt: '2026-01-01T00:00:03.250Z',
    })
    repo.appendSettlement({
      taskId: t1,
      result: 'success',
      commitHash: 'c1',
      evidence: { summary: '全绿' },
      createdAt: '2026-01-01T00:00:04.750Z',
    })
    repo.appendSettlement({
      taskId: t3,
      result: 'success',
      commitHash: 'c2',
      evidence: { summary: '一次过' },
      createdAt: '2026-01-01T00:00:06.000Z',
    })
    seedCheckpoint({
      slug: 'alpha',
      mark: 'review-wave-N',
      waveSeq: 1,
      createdAt: '2026-01-01T00:00:01.000Z',
    })
    const remote = remoteOf({
      tasks: buildService,
      review: () => createReviewReadFace({ db: h.db }),
      bugs: bugsFaceOf([
        bugCardOf({ bugId: 'b-in', summary: '容器内缺陷', sourceTaskId: t1 }),
        bugCardOf({
          bugId: 'b-out',
          summary: '容器外缺陷',
          sourceTaskId: 't-other',
        }),
        bugCardOf({ bugId: 'b-standalone', summary: '无源任务缺陷' }),
      ]),
    })
    const dto = await remote.reviewTimeline({
      projectId: 'uuid-1',
      slug: 'alpha',
    })
    const created = dto.entries.filter((e) => e.kind === 'task-created')
    expect(created).toHaveLength(2)
    const batch = created[0]
    if (batch?.kind !== 'task-created') return
    expect(batch.at).toBe('2026-01-01T00:00:00Z')
    expect(batch.tasks.map((t) => t.taskId)).toEqual([t1, t2])
    expect(dto.entries.map((e) => `${e.kind}@${e.at}`)).toEqual([
      'task-created@2026-01-01T00:00:00Z',
      'checkpoint@2026-01-01T00:00:01Z',
      'bug@2026-01-01T00:00:02Z',
      'settlement@2026-01-01T00:00:03Z',
      'settlement@2026-01-01T00:00:04Z',
      'task-created@2026-01-01T00:00:05Z',
      'settlement@2026-01-01T00:00:06Z',
    ])
    const blocked = dto.entries[3]
    if (blocked?.kind !== 'settlement') return
    expect(blocked.result).toBe('blocked')
    expect(blocked.blockedReason).toBe('AC 2 条未核销')
    expect(blocked.summary).toBeUndefined()
    const successOfT1 = dto.entries[4]
    if (successOfT1?.kind !== 'settlement') return
    expect(successOfT1.summary).toBe('全绿')
    expect(successOfT1.blockedReason).toBeUndefined()
    if (dto.entries[2]?.kind !== 'bug') return
    expect(dto.entries[2].bugId).toBe('b-in')
    expect(dto.entries[1]).toMatchObject({
      kind: 'checkpoint',
      mark: 'review-wave-N',
      waveSeq: 1,
      baseCommitHash: 'b1',
    })
  })

  it('阻塞处置条目带根因归类（台账 blockClassification.kind）；键面无处理方式/处理结果', async () => {
    const t1 = seedTask(h, 'alpha', '1')
    createSettlementRepo(h.db).appendSettlement({
      taskId: t1,
      result: 'blocked',
      evidence: {
        reason: '评审退回',
        fields: {
          blockClassification: {
            kind: 'same-family-recurrence',
            recurrenceOf: 'bug-1',
          },
        },
      },
      createdAt: '2026-01-01T00:00:03.000Z',
    })
    const remote = remoteOf({
      tasks: buildService,
      review: () => createReviewReadFace({ db: h.db }),
      bugs: bugsFaceOf([]),
    })
    const dto = await remote.reviewTimeline({
      projectId: 'uuid-1',
      slug: 'alpha',
    })
    const blocked = dto.entries.find((e) => e.kind === 'settlement')
    if (blocked === undefined) throw new Error('阻塞处置条目缺失')
    if (blocked?.kind !== 'settlement') return
    expect(blocked.result).toBe('blocked')
    expect(blocked.blockedReason).toBe('评审退回')
    expect(blocked.rootCause).toBe('same-family-recurrence')
    expect(Object.keys(blocked).sort()).toEqual([
      'at',
      'blockedReason',
      'kind',
      'localId',
      'result',
      'rootCause',
      'slug',
      'taskId',
      'title',
    ])
  })

  it('bugs 缝缺席降级空集 + 诊断留痕（不静默、不炸读面）', async () => {
    seedTask(h, 'alpha', '1')
    const diag = vi.fn()
    const remote = new ForgeTasksRemote(new Context(), {
      tasks: buildService,
      projects: () => ({
        getProject: async () => ({ wsPath: 'Z:\\ws\\domain-tasks' }),
      }),
      review: () => createReviewReadFace({ db: h.db }),
      diag,
    })
    const dto = await remote.reviewTimeline({
      projectId: 'uuid-1',
      slug: 'alpha',
    })
    expect(dto.entries.filter((e) => e.kind === 'bug')).toHaveLength(0)
    expect(diag).toHaveBeenCalled()
  })
})

describe('checkpointRead（D8 标记 + 四项硬指标 + 四项流程计数）', () => {
  it('出参与 computeMetrics 直算同源对照（含非 fix 链根限定与最新 success commit 去重）+ marks + counts', async () => {
    const t1 = seedTask(h, 'alpha', '1')
    const s1 = createSettlementRepo(h.db).appendSettlement({
      taskId: t1,
      result: 'blocked',
      evidence: { reason: 'r1' },
      createdAt: '2026-01-01T00:00:01.000Z',
    })
    createSettlementRepo(h.db).appendSettlement({
      taskId: t1,
      result: 'success',
      commitHash: 'cA',
      evidence: { summary: 'ok' },
      createdAt: '2026-01-01T00:00:02.000Z',
    })
    const f1 = seedTask(h, 'alpha', 'fix-1', {
      type: 'coding-fix',
      fixOfTaskId: t1,
    })
    createSettlementRepo(h.db).appendSettlement({
      taskId: f1,
      result: 'blocked',
      fixRootId: s1.id,
      evidence: { reason: 'fix 红——不计返工分子' },
      createdAt: '2026-01-01T00:00:03.000Z',
    })
    createSettlementRepo(h.db).appendSettlement({
      taskId: f1,
      result: 'success',
      commitHash: 'cA',
      fixRootId: s1.id,
      evidence: { summary: '同 commit 跨链去重源' },
      createdAt: '2026-01-01T00:00:04.000Z',
    })
    const t2 = seedTask(h, 'alpha', '2')
    const s2 = createSettlementRepo(h.db).appendSettlement({
      taskId: t2,
      result: 'blocked',
      evidence: { reason: 'r2' },
      createdAt: '2026-01-01T00:00:05.000Z',
    })
    const f2 = seedTask(h, 'alpha', 'fix-2', {
      type: 'coding-fix',
      fixOfTaskId: t2,
    })
    createSettlementRepo(h.db).appendSettlement({
      taskId: f2,
      result: 'success',
      commitHash: 'cB',
      fixRootId: s2.id,
      evidence: { summary: '第二链' },
      createdAt: '2026-01-01T00:00:06.000Z',
    })
    seedCheckpoint({
      slug: 'alpha',
      mark: 'stabilized',
      createdAt: '2026-01-01T00:00:07.000Z',
    })
    const remote = remoteOf({
      tasks: buildService,
      review: () => createReviewReadFace({ db: h.db }),
      bugs: bugsFaceOf([
        bugCardOf({
          bugId: 'b1',
          summary: 's',
          sourceTaskId: t1,
          errorType: 'logic',
        }),
        bugCardOf({ bugId: 'b2', summary: 's', sourceTaskId: 't-out' }),
      ]),
    })
    const dto = await remote.checkpointRead({
      projectId: 'uuid-1',
      slug: 'alpha',
    })
    const direct = computeMetrics(h.db, {
      projectKey: h.projectKey,
      slug: 'alpha',
    })
    expect(dto.metrics).toEqual(direct)
    expect(dto.metrics.reworkRatio).toBe(2 / 6)
    expect(dto.metrics.fixDensity).toBe(2 / 4)
    expect(dto.metrics.firstPassRate).toBe(1 / 4)
    expect(dto.metrics.reviewWaves).toBe(0)
    expect(dto.marks).toEqual([
      {
        mark: 'stabilized',
        createdAt: '2026-01-01T00:00:07Z',
        baseCommitHash: 'b1',
        tasksTotal: 3,
        commitsTotal: 2,
        fixesTotal: 0,
        evidenceDebtsTotal: 0,
      },
    ])
    expect(dto.counts).toEqual({
      tasks: 4,
      settled: 4,
      blocked: 3,
      bugs: 1,
    })
  })
})

describe('typed 失败面', () => {
  it('review 缝缺席 → typed unavailable；projectId 未命中 → typed unresolved', async () => {
    const absent = remoteOf({ tasks: buildService })
    await expect(
      absent.reviewTimeline({ projectId: 'uuid-1', slug: 'alpha' }),
    ).rejects.toMatchObject({ code: 'ERR_FORGE_TASKS_UNAVAILABLE' })
    await expect(
      absent.checkpointRead({ projectId: 'uuid-1', slug: 'alpha' }),
    ).rejects.toMatchObject({ code: 'ERR_FORGE_TASKS_UNAVAILABLE' })
    const unresolved = remoteOf({
      tasks: buildService,
      review: () => createReviewReadFace({ db: h.db }),
      projects: { getProject: async () => null },
    })
    await expect(
      unresolved.reviewTimeline({ projectId: 'uuid-1', slug: 'alpha' }),
    ).rejects.toMatchObject({ code: 'ERR_FORGE_TASKS_PROJECT_UNRESOLVED' })
  })
})
