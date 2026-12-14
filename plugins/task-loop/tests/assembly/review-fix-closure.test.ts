// 修复闭环装配级测试（ac-projection-alignment-and-review §2.4 t12——真库 :memory: 全序列钉）：
// 复核 met=false → 修复卡派生（既有 fix 链 blockSource 径）+ 源任务 blocked → 修复卡 success
// → 源任务恢复（auto-restore）→ 新 worker 结算成为最新行、投影以它为准（复核行保留为历史）。
// 装配级 = 真实 TasksService（域动词全集）+ 真实 settlement-repo，零桩注入。
import { beforeEach, describe, expect, it } from 'vitest'
import type { DiagEventPayload } from '../../host/domain/tasks/types.js'
import {
  createTasksService,
  type TasksService,
} from '../../host/domain/tasks/service.js'
import { createSettlementRepo } from '../../host/db/repositories/settlement-repo.js'
import {
  createTasksHarness,
  type TasksHarness,
} from '../domain-tasks/harness.js'

const DEF_A = 'AC 投影以最新结算行为准'
const DEF_B = '复核未达成派生修复卡'

let h: TasksHarness
let svc: TasksService
let repo: ReturnType<typeof createSettlementRepo>
beforeEach(() => {
  h = createTasksHarness()
  svc = createTasksService({
    db: h.db,
    events: h.events,
    resolveWsPath: () => '',
  })
  repo = createSettlementRepo(h.db)
})

const claim = (sessionId = 'sess-1') =>
  svc.claimTask({
    projectKey: h.projectKey,
    sessionId,
    source: { slug: 'feat-x' },
  })

async function seedReviewedTask(): Promise<{
  taskId: string
  localId: string
}> {
  const added = await svc.addTask({
    projectKey: h.projectKey,
    slug: 'feat-x',
    title: '投影对齐',
    type: 'coding-feature',
    acceptanceCriteria: [DEF_A, DEF_B],
  })
  await claim()
  // worker 自报全达成（漂移场景由 t10 覆盖闸单测承载——本序列用精确对齐判据，聚焦闭环本身）
  await svc.submitTask({
    projectKey: h.projectKey,
    taskRef: { slug: 'feat-x', localId: added.localId },
    result: 'success',
    summary: 'worker 自报达成',
    gate: { test: true },
    acceptanceCriteria: [
      { criterion: DEF_A, met: true, evidence: 'worker 自报' },
      { criterion: DEF_B, met: true, evidence: 'worker 自报' },
    ],
    commitHash: 'c0',
  })
  return { taskId: added.taskId, localId: added.localId }
}

describe('修复闭环（ac-projection-alignment-and-review §2.4）', () => {
  it('复核 met=false → 修复卡派生 + 源任务 blocked → 修复卡 success → 源恢复 → 新结算行成为最新行、投影以它为准', async () => {
    const src = await seedReviewedTask()

    // ① 主会话复核：DEF_B 判未达成 → 复核行落库（blocked）+ 修复卡派生 + 源任务 blocked
    const review = await svc.reviewTaskAc({
      projectKey: h.projectKey,
      taskRef: { slug: 'feat-x', localId: src.localId },
      results: [
        { criterion: DEF_A, met: true, evidence: '投影单测绿' },
        {
          criterion: DEF_B,
          met: false,
          evidence: 'grep 全域零派生点：tests 断言在场而实现缺席',
        },
      ],
      note: '复核未达成',
    })
    expect(review.result).toBe('blocked')
    expect(review.derivedFixTaskRef).toEqual({
      slug: 'feat-x',
      localId: 'fix-1',
    })
    const srcRow = () =>
      h.db
        .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
        .get(src.taskId) as { task_status: string }
    expect(srcRow().task_status).toBe('blocked') // blockSource 同事务锁源置 blocked
    const fixRow = h.db
      .prepare(
        `SELECT id, brief, ac_json, fix_of_task_id FROM task_tasks WHERE slug = 'feat-x' AND local_id = 'fix-1'`,
      )
      .get() as {
      id: string
      brief: string
      ac_json: string | null
      fix_of_task_id: string
    }
    expect(fixRow.fix_of_task_id).toBe(src.taskId) // fix 链挂在源任务上
    expect(fixRow.brief).toContain(DEF_B) // 修复卡简报含未达成判据
    expect(fixRow.brief).toContain('grep 全域零派生点') // 与复核证据
    // 派生修复卡携带 AC = 未达成判据（域层 AC 门不被空 AC 拒绝）
    expect(JSON.parse(fixRow.ac_json!)).toEqual([DEF_B])
    // 复核行 = 源任务最新结算行（result=blocked，source=review）
    const srcSettlements = repo.listByTask(src.taskId)
    const reviewRow = srcSettlements[srcSettlements.length - 1]!
    expect(reviewRow.result).toBe('blocked')
    expect(
      (JSON.parse(reviewRow.evidence_json!) as { source?: string }).source,
    ).toBe('review')

    // ② 修复卡收口：fix success → 源任务恢复（auto-restore blocked→pending）
    await claim('sess-fix')
    await svc.submitTask({
      projectKey: h.projectKey,
      taskRef: { slug: 'feat-x', localId: 'fix-1' },
      result: 'success',
      summary: '补上派生修复卡',
      gate: { test: true },
      acceptanceCriteria: [
        { criterion: '修复面复跑绿', met: true, evidence: 'vitest run 绿' },
      ],
      commitHash: 'c1',
    })
    expect(srcRow().task_status).toBe('pending')

    // ③ 源任务重派：claim → in_progress → worker 重新结算 success（判据精确对齐）
    await claim('sess-2')
    await svc.submitTask({
      projectKey: h.projectKey,
      taskRef: { slug: 'feat-x', localId: src.localId },
      result: 'success',
      summary: '修复后重结算',
      gate: { test: true },
      acceptanceCriteria: [
        { criterion: DEF_A, met: true, evidence: '对齐单测绿' },
        { criterion: DEF_B, met: true, evidence: '派生点单测绿' },
      ],
      commitHash: 'c2',
    })

    // ④ 新结算行取代复核行成为最新行；复核行保留为历史
    const after = repo.listByTask(src.taskId)
    expect(after).toHaveLength(3) // worker success → review blocked → 新 worker success
    const latest = after[after.length - 1]!
    expect(latest.result).toBe('success')
    expect(
      (JSON.parse(latest.evidence_json!) as { source?: string }).source,
    ).toBeUndefined()
    const latestAc = JSON.parse(latest.ac_results_json) as {
      criterion: string
      evidence: string
    }[]
    expect(latestAc.map((r) => r.evidence)).toEqual([
      '对齐单测绿',
      '派生点单测绿',
    ])
    // 投影以最新行为准：matchAcSettlements 两判据均满足（spec AC 集合 = 定义判据）
    const projection = await svc.matchAcSettlements(h.projectKey, [
      DEF_A,
      DEF_B,
    ])
    expect(projection.matches.map((m) => m.criterion)).toEqual([DEF_A, DEF_B])
    expect(projection.unmatched).toEqual([])
  })

  it('派生失败 fail-soft：源任务在飞（in_progress）→ 复核行照常落库，derivedFixTaskRef 缺席 + diag warn 留痕', async () => {
    const added = await svc.addTask({
      projectKey: h.projectKey,
      slug: 'feat-x',
      title: '在飞源',
      type: 'coding-feature',
      acceptanceCriteria: [DEF_A],
    })
    // 源置在飞（human 边 pending→in_progress——blockSource 守卫对 in_progress fail-loud 的命中面）
    await svc.transitionTask({
      projectKey: h.projectKey,
      taskId: added.taskId,
      toStatus: 'in_progress',
      reason: '测试：源在飞',
    })
    // 直种一条 success 结算行（源保持 in_progress，命中 blockSource 守卫）
    repo.appendSettlement({
      taskId: added.taskId,
      result: 'success',
      acResults: [{ criterion: DEF_A, met: true, evidence: 'w' }],
      evidence: { summary: 's' },
    })
    const diagCalls: Array<Omit<DiagEventPayload, 'process'>> = []
    const svcWithDiag = createTasksService({
      db: h.db,
      events: h.events,
      resolveWsPath: () => '',
      onDiag: (payload) => diagCalls.push(payload),
    })
    const review = await svcWithDiag.reviewTaskAc({
      projectKey: h.projectKey,
      taskRef: { slug: 'feat-x', localId: added.localId },
      results: [{ criterion: DEF_A, met: false, evidence: '复现路径在案' }],
    })
    expect(review.result).toBe('blocked')
    expect(review.derivedFixTaskRef).toBeUndefined() // fail-soft——不回滚已落复核行
    expect(
      diagCalls.some((d) =>
        String((d as { message: string }).message).includes(
          'fix card derivation failed',
        ),
      ),
    ).toBe(true)
    const row = h.db
      .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
      .get(added.taskId) as { task_status: string }
    expect(row.task_status).toBe('in_progress') // 源状态零变化
  })
})
