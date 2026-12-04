// @feature:dsh-forge-m3-bootstrap-presets @web-e2e
// M3 5.2 SC7 规格域提交定式（PRD Goals SC7 / db-schema §6-24/§6-31）：
//   ① 带 AC 任务 submit 缺测试证据被拒（ERR_TEST_EVIDENCE_REQUIRED——错误信息含 AC 清单
//      逐行·Hard Rule 禁裸错误码）；补齐 gate.test 后放行；
//   ② success 结算缺 gate 载荷照常放行（gate 摘要门已随 gate 类型退役摘除——非 gate 型
//      任务无摘要门）；带全四门 → gate_json 结构化落账（compile/fmt/lint/test 布尔四项）；
//   ③ commit 两态：submit 携 commit_hash → task_records.commit_hash 落账；缺席 → NULL
//      （提交定式「submit 记录含 commit_hash」= worker 侧定式产物——Conventional Commits
//      信息面归 5.3 dogfood 运行期断言，本件断账本两态）。
// 载体：写动词经测试钩子直调（回放主径——与 tool 面同一服务路径）；错误面捕获 =
// bridge 直调 typed error 文案（formatErr 渲染前同源）。
import { randomUUID } from 'node:crypto'
import { expect } from '@playwright/test'
import { registerProject, forgeInvoke } from '../../support/rpc.js'
import { createSharedLaunchFixture } from '../../support/fixtures.js'
import { createBridgeDriver } from '../../support/replay/executor.js'
import { openTaskLoopDb, openTaskLoopDbFull } from '../../support/sqlite.js'
import { projectKeyOf } from '../../support/project-key.js'

const WS_NAME = 'ws-sc7'
const FEATURE = 'sc7-feat'

// e2e-fast-shared-launch 存量迁移（批次四b）：共享 launch fixture——launchHost 整 spec 一次；
// 夹具工作区 = 空白目录（单用例 spec——账本 slug 隔离即天然成立）。
const { test } = createSharedLaunchFixture({
  seedWorkspace: () => undefined,
  workspaceName: WS_NAME,
  launch: { expectPhase: 'hero', env: { DSH_FORGE_TEST_BRIDGE: '1' } },
})

/** 写动词拒绝面捕获（bridge 直调错误 message = core typed error 文案） */
async function rejectMessage(promise: Promise<unknown>): Promise<string> {
  return promise.then(() => 'unexpectedly-resolved', (cause: unknown) => String((cause as Error)?.message ?? cause))
}

test('@web-e2e @m3 SC7·提交定式：AC 拒含清单 + gate_json 落账 + commit 两态', async ({ sharedLaunch }) => {
  test.setTimeout(420_000)
  const { app, page, pageErrors, wsDir, udDir } = sharedLaunch
  try {
    const project = await registerProject(page, wsDir, WS_NAME)
    const projectId = project.id
    const projectKey = projectKeyOf(wsDir)
    const driver = createBridgeDriver(app)
    await forgeInvoke(page, 'forge:features/register', { projectId, slug: FEATURE, title: 'SC7 提交定式演示' })
    const add = async (title: string, type: string, acceptanceCriteria?: string[]): Promise<{ taskId: string; slug: string; localId: string }> =>
      (await driver.call('forgeTasks', 'addTask', {
        projectKey, slug: FEATURE, title, type,
        acceptanceCriteria: acceptanceCriteria ?? ['[AC-1] SC7 提交定式断言可判（e2e 夹具契约判据）'],
      })) as { taskId: string; slug: string; localId: string }
    /** 0 判据存量卡种行（受控初态——「缺 gate 载荷放行」场景在现行建卡契约下不可经 addTask 承载） */
    const seedPlainCard = (title: string, localId: string): { taskId: string; slug: string; localId: string } => {
      const taskId = randomUUID()
      const db = openTaskLoopDbFull(udDir)
      try {
        db.prepare(
          `INSERT INTO task_tasks (id, slug, local_id, title, task_type, task_status, project_key, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'doc', 'in_progress', ?, '2026-10-06T00:00:00.000Z', '2026-10-06T00:00:00.000Z')`,
        ).run(taskId, FEATURE, localId, title, projectKey)
      } finally {
        db.close()
      }
      return { taskId, slug: FEATURE, localId }
    }

    // ── ① AC 双门：缺测试证据拒（清单逐行）→ 补齐放行 ──
    const AC = ['[AC-1] 断言甲在场（SC7 演示）', '[AC-2] 断言乙含清单呈现（SC7 演示）']
    const acTask = await add('SC7 带验收清单任务', 'doc', AC)
    await driver.call('forgeTasks', 'claimTask', { projectKey, taskRef: { slug: acTask.slug, localId: acTask.localId }, sessionId: 'e2e-sc7-dispatch' })
    const noEvidence = await rejectMessage(driver.call('forgeTasks', 'submitTask', {
      projectKey, taskRef: { slug: acTask.slug, localId: acTask.localId }, result: 'success',
      summary: '缺测试证据的结算（应被拒）', gate: { compile: true, fmt: true, lint: true, test: false },
      sessionId: 'e2e-sc7-executor',
    }))
    expect(noEvidence, 'AC 拒 = ERR_TEST_EVIDENCE_REQUIRED 面').toContain('expected gate.test=true')
    expect(noEvidence, '错误信息含 AC 清单逐行（甲）').toContain(AC[0] as string)
    expect(noEvidence, '错误信息含 AC 清单逐行（乙）').toContain(AC[1] as string)
    const COMMIT_A = '2468ace13579bdf02468ace13579bdf02468ace1'
    await driver.call('forgeTasks', 'submitTask', {
      projectKey, taskRef: { slug: acTask.slug, localId: acTask.localId }, result: 'success',
      summary: 'SC7 补齐测试证据结算', gate: { compile: true, fmt: true, lint: true, test: true },
      commitHash: COMMIT_A, sessionId: 'e2e-sc7-executor',
    })

    // ── ② 非 gate 型任务：缺 gate 载荷照常结算（摘要门已退役）；带全四门 → gate_json 落账 ──
    const payloadTask = await add('SC7 四门落账任务', 'doc')
    await driver.call('forgeTasks', 'claimTask', { projectKey, taskRef: { slug: payloadTask.slug, localId: payloadTask.localId }, sessionId: 'e2e-sc7-dispatch' })
    await driver.call('forgeTasks', 'submitTask', {
      projectKey, taskRef: { slug: payloadTask.slug, localId: payloadTask.localId }, result: 'success',
      summary: 'SC7 四门结算', gate: { compile: true, fmt: true, lint: false, test: true },
      sessionId: 'e2e-sc7-executor',
    })
    // 缺载荷放行独立任务（success 结算后不可重复结算——completed → completed 非法转移）
    // —— 0 判据存量卡（种行承载：AC 卡的 success 结算被测试证据门拒，缺载荷放行仅对无判据卡可达）
    const relaxedTask = seedPlainCard('SC7 缺载荷放行任务', '2')
    await driver.call('forgeTasks', 'claimTask', { projectKey, taskRef: { slug: relaxedTask.slug, localId: relaxedTask.localId }, sessionId: 'e2e-sc7-dispatch' })
    const relaxed = await driver.call('forgeTasks', 'submitTask', {
      projectKey, taskRef: { slug: relaxedTask.slug, localId: relaxedTask.localId }, result: 'success',
      summary: '缺 gate 载荷的结算（非 gate 型——照常放行）', sessionId: 'e2e-sc7-executor',
    })
    expect(relaxed, '非 gate 型任务缺 gate 载荷结算放行（摘要门已退役）').toBeTruthy()

    // ── ③ commit 两态 + gate 账本断言（task-loop.db task_settlements 域账——域写点单源） ──
    const plainTask = seedPlainCard('SC7 无 commit 结算任务', '3')
    await driver.call('forgeTasks', 'claimTask', { projectKey, taskRef: { slug: plainTask.slug, localId: plainTask.localId }, sessionId: 'e2e-sc7-dispatch' })
    await driver.call('forgeTasks', 'submitTask', {
      projectKey, taskRef: { slug: plainTask.slug, localId: plainTask.localId }, result: 'success',
      summary: 'SC7 无 commit 结算（缺席态）', sessionId: 'e2e-sc7-executor',
    })
    const db = openTaskLoopDb(udDir)
    try {
      const acRow = db.prepare<unknown[], { commit_hash: string | null; evidence_json: string | null }>(
        `SELECT commit_hash, evidence_json FROM task_settlements WHERE task_id = ? ORDER BY id DESC LIMIT 1`,
      ).get(acTask.taskId)
      expect(acRow?.commit_hash, 'commit_hash 落账（携带态）').toBe(COMMIT_A)
      const gatesOf = (taskId: string): Record<string, unknown> | undefined => {
        const row = db.prepare<unknown[], { evidence_json: string | null }>(
          `SELECT evidence_json FROM task_settlements WHERE task_id = ? ORDER BY id DESC LIMIT 1`,
        ).get(taskId)
        const evidence = row?.evidence_json == null ? undefined : (JSON.parse(row.evidence_json) as { gates?: Record<string, unknown> })
        return evidence?.gates
      }
      expect(gatesOf(acTask.taskId), 'AC 任务 gate 四布尔（evidence_json.gates 聚合）').toMatchObject({ compile: true, fmt: true, lint: true, test: true })
      expect(gatesOf(payloadTask.taskId), '四门结算 gate 结构化（lint=false 如实）').toMatchObject({ compile: true, fmt: true, lint: false, test: true })
      const plainRow = db.prepare<unknown[], { commit_hash: string | null }>(
        `SELECT commit_hash FROM task_settlements WHERE task_id = ? ORDER BY id DESC LIMIT 1`,
      ).get(plainTask.taskId)
      expect(plainRow?.commit_hash, 'commit 缺席态 = NULL（两态账本）').toBeNull()
    } finally {
      db.close()
    }

    expect(pageErrors, `renderer 未捕获异常面须为空：${pageErrors.join(' | ')}`).toEqual([])
  } finally {
    // 共享 launch 形态：app/夹具生命周期归 fixture 层收尾（用例退出不 closeApp）
  }
})
