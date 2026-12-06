// fix 链结算构造测试（plugin-task-loop 1.8——entities.md §3.2「fix 链构造详解」）：
// fix_root_id = 链首 blocked 结算行 id（根，非父）；fix 任务自身多结算同链同 root；
// 非 fix 任务 fix_root_id NULL；根任务无 blocked 结算 = 无锚链零链身份（NULL，不拒写）；批内/单条拒裸 fix-% 前缀。
import { beforeEach, describe, expect, it } from 'vitest'
import { addTask, batchAddTasks } from '../../host/domain/tasks/add.js'
import { claimTask } from '../../host/domain/tasks/claim.js'
import { createSettlementRepo } from '../../host/db/repositories/settlement-repo.js'
import { submitTask } from '../../host/domain/tasks/submit.js'
import {
  createTasksHarness,
  seedTask,
  type TasksHarness,
} from '../domain-tasks/harness.js'

let h: TasksHarness
beforeEach(() => {
  h = createTasksHarness()
})

const claim = () =>
  claimTask(h.verbDeps, {
    projectKey: h.projectKey,
    sessionId: 'sess-1',
    source: { slug: 'alpha' },
  })

const blockedSubmit = (slug: string, localId: string, reason: string) =>
  submitTask(h.verbDeps, {
    gate: { test: true },
    projectKey: h.projectKey,
    taskRef: { slug, localId },
    result: 'blocked',
    reason,
    blockClassification: { kind: 'new-problem' },
  })

const successSubmit = (slug: string, localId: string, commitHash: string) =>
  submitTask(h.verbDeps, {
    projectKey: h.projectKey,
    taskRef: { slug, localId },
    result: 'success',
    summary: 'fixed',
    gate: { test: true },
    // fix 任务核销门（bug faf0ca57②）起效后：success 结算必带自报核销快照（零判据 = 未核销拒写）
    acceptanceCriteria: [{ criterion: '修复面复跑绿', met: true }],
    commitHash,
  })

describe('rescue fix 核销门（bug faf0ca57②——fix 任务 success 零判据 = 未核销拒写）', () => {
  const blockedThenFix = async (): Promise<{
    taskId: string
    localId: string
  }> => {
    const t1 = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'T1',
      type: 'coding-feature',
    })
    await claim()
    await blockedSubmit('alpha', t1.localId, '红')
    const t2 = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'fix',
      type: 'coding-fix',
      sourceTask: { slug: 'alpha', localId: t1.localId },
      blockSource: true,
    })
    await claim()
    return { taskId: t2.taskId, localId: t2.localId }
  }

  it('fix 任务 success 零判据（ac_results 缺席）→ 拒写（ERR_FIX_TASK_AC_REQUIRED）+ 零结算行', async () => {
    const { taskId, localId } = await blockedThenFix()
    await expect(
      submitTask(h.verbDeps, {
        projectKey: h.projectKey,
        taskRef: { slug: 'alpha', localId },
        result: 'success',
        summary: 'fixed',
        gate: { test: true },
      }),
    ).rejects.toMatchObject({ code: 'ERR_FIX_TASK_AC_REQUIRED' })
    expect(
      (
        h.db.prepare(`SELECT COUNT(*) AS n FROM task_settlements`).get() as {
          n: number
        }
      ).n,
    ).toBe(1) // 仅根 blocked 行
    expect(
      h.db
        .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
        .get(taskId),
    ).toMatchObject({ task_status: 'in_progress' })
  })

  it('fix 任务 success 空数组 ac_results → 同门拒写', async () => {
    const { localId } = await blockedThenFix()
    await expect(
      submitTask(h.verbDeps, {
        projectKey: h.projectKey,
        taskRef: { slug: 'alpha', localId },
        result: 'success',
        summary: 'fixed',
        gate: { test: true },
        acceptanceCriteria: [],
      }),
    ).rejects.toMatchObject({ code: 'ERR_FIX_TASK_AC_REQUIRED' })
  })

  it('存量 0 判据 fix 卡（定义侧 ac_json 空，建卡门之前产生）success 结算不被核销门拒——工具层要求 ac_results 恰 0 项，核销门不得同时要求非空（bug 441b5007）', async () => {
    const t1 = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'T1',
      type: 'coding-feature',
    })
    await claim()
    await blockedSubmit('alpha', t1.localId, '红')
    // 绕过建卡门直插历史形态：fix 卡 0 判据
    h.db
      .prepare(
        `INSERT INTO task_tasks (id, slug, local_id, title, task_type, task_status, fix_of_task_id, complexity, project_key, created_at, updated_at)
         VALUES ('t-legacy-fix', 'alpha', 'fix-9', 'legacy fix', '', 'in_progress', ?, 'medium', ?, ?, ?)`,
      )
      .run(
        t1.taskId,
        h.projectKey,
        '2026-01-01T00:00:00.000Z',
        '2026-01-01T00:00:00.000Z',
      )
    const r = await submitTask(h.verbDeps, {
      projectKey: h.projectKey,
      taskRef: { slug: 'alpha', localId: 'fix-9' },
      result: 'success',
      summary: 'fixed',
      gate: { test: true },
    })
    expect(r.status).toBe('completed')
  })

  it('fix 任务 success 带自报核销快照（ac_json 缺席 = 无定义侧锚，跳过逐字交叉）→ 走通', async () => {
    const { taskId, localId } = await blockedThenFix()
    const r = await submitTask(h.verbDeps, {
      projectKey: h.projectKey,
      taskRef: { slug: 'alpha', localId },
      result: 'success',
      summary: 'fixed',
      gate: { test: true },
      acceptanceCriteria: [
        {
          criterion: '修复面复跑绿',
          met: true,
          evidence: 'vitest run 3 passed',
        },
      ],
    })
    expect(r.status).toBe('completed')
    const row = h.db
      .prepare(`SELECT ac_results_json FROM task_settlements WHERE task_id = ?`)
      .get(taskId) as {
      ac_results_json: string
    }
    expect(JSON.parse(row.ac_results_json)).toHaveLength(1)
  })
})

describe('fix 链构造（fix_root_id × fix_of_task_id 分工）', () => {
  it('T1 blocked → T2(fix of T1) success：S2.fix_root_id = S1.id（链首，非父结算歧义）', async () => {
    const t1 = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'T1',
      type: 'coding-feature',
    })
    await claim()
    await blockedSubmit('alpha', t1.localId, 'test 红')
    const repo = createSettlementRepo(h.db)
    const s1 = repo.listByTask(t1.taskId)[0]!
    expect(s1.fix_root_id).toBeNull() // 非 fix 任务：根结算行零链身份

    const t2 = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'fix',
      type: 'coding-fix',
      sourceTask: { slug: 'alpha', localId: t1.localId },
      blockSource: true,
    })
    await claim()
    await successSubmit('alpha', t2.localId, 'c1')
    const s2 = repo.listByTask(t2.taskId)[0]!
    expect(s2.fix_root_id).toBe(s1.id)
  })

  it('两跳链：T3(fix of T2) 与 T2 同挂链首 S1.id（无论链深——root 由任务归属决定）', async () => {
    const t1 = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'T1',
      type: 'coding-feature',
    })
    await claim()
    await blockedSubmit('alpha', t1.localId, '红')
    const repo = createSettlementRepo(h.db)
    const s1 = repo.listByTask(t1.taskId)[0]!
    const t2 = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'fix',
      type: 'coding-fix',
      sourceTask: { slug: 'alpha', localId: t1.localId },
      blockSource: true,
    })
    // T3：对 fix 结果再修（直种行绕开 completed 源建链守卫——链形态本身由 entities ③① 承载）
    const t3 = seedTask(h, 'alpha', 'fix-2', {
      status: 'in_progress',
      type: 'coding-fix',
      fixOfTaskId: t2.taskId,
    })
    await claim()
    await successSubmit('alpha', t2.localId, 'c1')
    await successSubmit('alpha', 'fix-2', 'c2')
    expect(repo.listByTask(t2.taskId)[0]!.fix_root_id).toBe(s1.id)
    expect(repo.listByTask(t3)[0]!.fix_root_id).toBe(s1.id)
  })

  it('fix 任务自身 blocked→再 success：两结算同挂链首（root 由任务归属非结算结果决定）', async () => {
    const t1 = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'T1',
      type: 'coding-feature',
    })
    await claim()
    await blockedSubmit('alpha', t1.localId, '红')
    const repo = createSettlementRepo(h.db)
    const s1 = repo.listByTask(t1.taskId)[0]!
    const t2 = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'fix',
      type: 'coding-fix',
      sourceTask: { slug: 'alpha', localId: t1.localId },
      blockSource: true,
    })
    await claim()
    await blockedSubmit('alpha', t2.localId, 'fix 也没修好')
    // blocked → completed 直达（agent 面矩阵格）——无需再 claim
    await successSubmit('alpha', t2.localId, 'c1')
    const [saRow, sbRow] = repo.listByTask(t2.taskId)
    const sa = saRow!
    const sb = sbRow!
    expect(sa.fix_root_id).toBe(s1.id)
    expect(sb.fix_root_id).toBe(s1.id)
    expect(sa.seq).toBe(1)
    expect(sb.seq).toBe(2)
  })

  // bug 0de1f459：根任务无 blocked 结算行并非不变量违例——disc 径（终态/在飞源上派整改继任）
  // 与 pending 源 fix 径（auto-block 只写 records 行不写 settlements 行）均为合法到达路径；
  // 无锚链零链身份（fix_root_id NULL），不拒写。
  it('bug: 直种 fix 行（根任务从未 blocked 结算）→ 结算放行，fix_root_id NULL', async () => {
    seedTask(h, 'alpha', '1.1', { status: 'completed', type: 'coding-feature' })
    const rootId = (
      h.db
        .prepare(
          `SELECT id FROM task_tasks WHERE slug = 'alpha' AND local_id = '1.1'`,
        )
        .get() as { id: string }
    ).id
    seedTask(h, 'alpha', 'fix-1', {
      status: 'in_progress',
      type: 'coding-fix',
      fixOfTaskId: rootId,
    })
    const r = await successSubmit('alpha', 'fix-1', 'c1')
    expect(r.status).toBe('completed')
    const repo = createSettlementRepo(h.db)
    expect(repo.listByTask(r.taskId)[0]!.fix_root_id).toBeNull()
  })

  it('bug: 已 completed 源上派 disc-1（block_source=false）→ 建成、源保持 completed、claim 后正常结算', async () => {
    const t1 = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'T1',
      type: 'coding-feature',
    })
    await claim()
    await submitTask(h.verbDeps, {
      projectKey: h.projectKey,
      taskRef: { slug: 'alpha', localId: t1.localId },
      result: 'success',
      summary: 'ok',
      gate: { test: true },
      commitHash: 'c0',
    })
    const d = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'D',
      type: 'coding-fix',
      sourceTask: { slug: 'alpha', localId: t1.localId },
    })
    expect(d.localId).toBe('disc-1')
    expect(
      h.db
        .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
        .get(t1.taskId),
    ).toEqual({ task_status: 'completed' })
    await claim()
    const r = await successSubmit('alpha', d.localId, 'c1')
    expect(r.status).toBe('completed')
    expect(
      createSettlementRepo(h.db).listByTask(d.taskId)[0]!.fix_root_id,
    ).toBeNull()
    expect(
      h.db
        .prepare(`SELECT task_status FROM task_tasks WHERE id = ?`)
        .get(t1.taskId),
    ).toEqual({ task_status: 'completed' })
  })

  it('bug: pending 源上派 fix（block_source=true → auto-block 仅 records 行）→ fix 正常结算，fix_root_id NULL', async () => {
    const t1 = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'T1',
      type: 'coding-feature',
    })
    const fix = await addTask(h.verbDeps, {
      acceptanceCriteria: ['验收判据'],
      projectKey: h.projectKey,
      slug: 'alpha',
      title: 'fix',
      type: 'coding-fix',
      sourceTask: { slug: 'alpha', localId: t1.localId },
      blockSource: true,
    })
    await claim()
    const r = await successSubmit('alpha', fix.localId, 'c1')
    expect(r.status).toBe('completed')
    expect(
      createSettlementRepo(h.db).listByTask(fix.taskId)[0]!.fix_root_id,
    ).toBeNull()
  })

  it('批内/单条拒裸 fix-% 前缀容器 slug（fix 判别单源化）', async () => {
    await expect(
      addTask(h.verbDeps, {
        acceptanceCriteria: ['验收判据'],
        projectKey: h.projectKey,
        slug: 'fix-9',
        title: 'X',
        type: 'coding-feature',
      }),
    ).rejects.toMatchObject({ code: 'ERR_CONTAINER_SLUG_INVALID' })
    await expect(
      batchAddTasks(h.verbDeps, {
        projectKey: h.projectKey,
        slug: 'fix-9',
        tasks: [{ localId: '1', title: 'B', type: 'coding-feature' }],
      }),
    ).rejects.toMatchObject({ code: 'ERR_CONTAINER_SLUG_INVALID' })
  })
})
