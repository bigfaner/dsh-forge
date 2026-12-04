// @feature:dsh-forge-m2-pipeline @web-e2e
// 5.1 录制-回放执行器运行面自证（回放基建——AC1/AC2/AC4/AC5 运行判据；spec 面 = 5.2 消费同径）：
//   ① 主侧测试钩子在位（env DSH_FORGE_TEST_BRIDGE=1 门控）——globalThis 挂点经
//      electronApp.evaluate 主进程面可达，经 host.services 桥代理直调写动词；
//   ② 手工夹具回放（同格式可用）：add×2（优先级定序）→ claim（dispatchPrompt 全文 +
//      digest 形状）→ submit success——动词链全程零模型；
//   ③ 即时判据本体（Hard Rule）：写入返回后单次重取即见新值——refetchOnce 单发产品
//      读面 invoke，无任何轮询/等待兜底；
//   ④ 事件记账面：退役——写推送事件广播链（child→main onEvent）在 task-loop 接管架构
//      已无生产者（装配 events 单例无宿主转发缝），断言面随观测载体退役（宿主侧事件
//      转发缺口范围外上报，bug 16b58953 台账承接）；≤500ms 计时归 5.2 同退役；
//   ⑤ G1 pin 相容口径（AC5）：钩子在位时产品 RPC 面仍拒绝写动词（preload allowlist 守卫
//      运行面自证）+ env 缺席启动 = 挂点零注册（发布构建零痕迹——缺席态审计）；
//   ⑥ 备选通道（AC2）：forge.db 直插——proposals 域随 a4664ccb 整域下线，list 读口 RPC
//      退役；直读保证改经 tasks 域单发重取承载（③ 同径）。
// M3 drift 台账（5.2 落定）：featureSlug → source:ContainerRef 容器化（1.1/2.4）+ INSERT 列
// source_kind/source_id（schema v1 直改）+ 4.6 v22 容器 pill/视图下拉锚随迁；claimTask 桥直调
// = core 服务 API 保留面（3.5 tool 退役——drift #1 处置：回放主径零波及）。
// e2e-fast-shared-launch 存量迁移复核（1.16 补迁移）：裁定保留原形态。技术理由：两用例
// launch env 语义互斥——首件被测语义 = DSH_FORGE_TEST_BRIDGE=1 门控钩子在位（回放主径
// 全程经钩子写动词），次件被测语义 = env 缺席启动 → globalThis 挂点零注册（发布构建零
// 痕迹审计）；共享 fixture 的 launch env 为 spec 级固定（无 per-test env 缝），任一形态
// 迁移必牺牲其一的被测语义。首件单迁则冷启 2 → 2（次件独立 launch 保留）零削减，按批次
// 六判据（零冷启削减不抵真机对账成本）整份保留。

import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import type { TaskCard } from '@dsh-forge/lib-api/dto/forge'
import { FEATURES_CHANNELS, TASKS_CHANNELS } from '@dsh-forge/lib-api/channels'
import { closeApp, launchHost, type Launched } from '../../support/launch.js'
import { forgeInvoke, registerProject } from '../../support/rpc.js'
import { projectKeyOf } from '../../../e2e/support/project-key.js'
import { rmDirBestEffort } from '../../support/cleanup.js'
import { createFixtureBuilder } from '../../support/replay/fixtures.js'
import { createBridgeDriver, refetchOnce, replayWrites } from '../../support/replay/executor.js'
import { openTaskLoopDbFull } from '../../support/sqlite.js'
import { randomUUID } from 'node:crypto'

test('@web-e2e @m2 5.1 回放主径：env 门控钩子 + 手工夹具回放 + 单次重取即见 + 事件记账 + 产品面守卫', async () => {
  test.setTimeout(300_000)
  const fixtureRoot = mkdtempSync(join(tmpdir(), 'dsh-forge-e2e-m2-replay-'))
  const wsDir = join(fixtureRoot, 'ws-demo')
  const userData = mkdtempSync(join(tmpdir(), 'dsh-forge-e2e-m2-replay-ud-'))
  const launched: Launched = await launchHost({ userData, expectPhase: 'hero', env: { DSH_FORGE_TEST_BRIDGE: '1' } })
  const { app, page, pageErrors } = launched
  try {
    // ── 夹具底座：产品面注册项目 + feature 登记（人类径 RPC——回放写动词外的产品写面） ──
    const project = await registerProject(page, wsDir, '回放演示')
    const projectId = project.id
    const projectKey = projectKeyOf(wsDir)
    await forgeInvoke(page, FEATURES_CHANNELS.register, { projectId, slug: 'demo-feature', title: '演示特性' })

    // ── ①③ 手工夹具回放：add×2（P0/P2 定序——就绪选择确定性）→ 单次重取即见 pending ──
    const driver = createBridgeDriver(app)
    const addFixture = createFixtureBuilder({ source: 'hand', note: '5.1 运行面自证·写段' })
      .verb('forgeTasks', 'addTask', { projectKey, slug: 'demo-feature', title: '任务甲（回放）', type: 'coding-feature', priority: 'P0', acceptanceCriteria: ['[AC-1] 回放主径建卡 + 就绪选择可判（回放演示）'] })
      .verb('forgeTasks', 'addTask', { projectKey, slug: 'demo-feature', title: '任务乙（回放）', type: 'test-run', priority: 'P2', acceptanceCriteria: ['[AC-1] 回放主径建卡（P2 就绪序对照）'] })
      .build()
    const addOutcomes = await replayWrites(driver, addFixture)
    expect(addOutcomes.map((o) => o.verb)).toEqual(['addTask', 'addTask'])
    const addA = addOutcomes[0]!.result as { taskId: string; slug: string; localId: string; reused: boolean }
    const addB = addOutcomes[1]!.result as { taskId: string; localId: string }
    expect(addA.reused).toBe(false)
    // 即时判据①：add 返回后单次重取即见两任务（pending——无轮询等待兜底）
    let cards = await refetchOnce<TaskCard[]>(page, TASKS_CHANNELS.list, { projectKey, slug: 'demo-feature' })
    expect(cards.map((c) => [c.localId, c.taskStatus]).sort()).toEqual([
      [addA.localId, 'pending'],
      [addB.localId, 'pending'],
    ])

    // ── ② claim：就绪选择（P0 优先）→ dispatchPrompt 全文 + digest 12hex（observed 载荷面同构） ──
    const claim = (await driver.call('forgeTasks', 'claimTask', { projectKey, source: { slug: 'demo-feature' }, sessionId: 'e2e-replay-dispatch' })) as {
      task: { taskId: string; slug: string; localId: string } | null
      dispatchPrompt: string
      digest: string
      reclaimed: boolean
    }
    expect(claim.task?.taskId).toBe(addA.taskId)
    expect(claim.reclaimed).toBe(false)
    expect(claim.dispatchPrompt, '全文简报（表格单源——| TASK_ID | 值 | 行 + 正文段）').toContain('| TASK_ID | demo-feature/')
    expect(claim.digest).toMatch(/^[0-9a-f]{12}$/)
    // 即时判据②：claim 返回后单次重取即见 in_progress
    cards = await refetchOnce<TaskCard[]>(page, TASKS_CHANNELS.list, { projectKey, slug: 'demo-feature' })
    expect(cards.find((c) => c.taskId === addA.taskId)?.taskStatus).toBe('in_progress')

    // ── ②③ submit success（夹具收尾段——taskRef 取 claim 结算自然键）→ 单次重取即见 completed ──
    const tailFixture = createFixtureBuilder({ source: 'hand', note: '5.1 运行面自证·结算段' })
      .verb('forgeTasks', 'submitTask', {
        projectKey,
        taskRef: { slug: claim.task!.slug, localId: claim.task!.localId },
        result: 'success',
        summary: '回放演示提交（5.1）',
        gate: { compile: true, fmt: true, lint: true, test: true },
        sessionId: 'e2e-replay-exec',
      })
      .build()
    const [submitOutcome] = await replayWrites(driver, tailFixture)
    expect((submitOutcome!.result as { status: string }).status).toBe('completed')
    cards = await refetchOnce<TaskCard[]>(page, TASKS_CHANNELS.list, { projectKey, slug: 'demo-feature' })
    expect(cards.find((c) => c.taskId === addA.taskId)?.taskStatus).toBe('completed')
    expect(cards.find((c) => c.localId === addB.localId)?.taskStatus).toBe('pending')

    // ── ④ 事件记账：退役（写推送事件广播链无生产者——头注口径）；账本面改经 task-loop.db
    //    直读断言承载：两任务行 + 结算行落账（域账单源）
    const db = openTaskLoopDbFull(userData)
    try {
      const rows = db.prepare<unknown[], { verb: string; n: number }>(
        `SELECT verb, COUNT(*) AS n FROM task_records WHERE task_id IN (?, ?) GROUP BY verb`,
      ).all(addA.taskId, addB.taskId)
      expect(rows.find((r) => r.verb === 'add')?.n, 'add 审计行×2（账本面在位）').toBe(2)
      expect(rows.find((r) => r.verb === 'claim')?.n, 'claim 审计行在场').toBe(1)
      expect(rows.find((r) => r.verb === 'submit')?.n, 'submit 审计行在场').toBe(1)
    } finally {
      db.close()
    }

    // ── ⑤ 产品面守卫：钩子在位，preload RPC 面仍拒绝写动词（不在 allowlist——fail-loud） ──
    const rejection = await page.evaluate(async () => {
      const forge = (globalThis as { dshForge?: { invoke(channel: string, payload?: unknown): Promise<unknown> } }).dshForge
      try {
        await forge!.invoke('forge:tasks/addTask', {})
        return 'unexpectedly-resolved'
      } catch (e) {
        return String((e as Error)?.message ?? e)
      }
    })
    expect(rejection).toContain('不在 allowlist')

    // ── ⑥ 备选通道（直读保证）：task-loop.db 受控直插 → 单次重取即见（直插无事件亦可单发读见） ──
    const seededId = randomUUID()
    const db2 = openTaskLoopDbFull(userData)
    try {
      const ts = '2026-10-06T00:00:00.000Z'
      db2.prepare(
        `INSERT INTO task_tasks (id, slug, local_id, title, task_type, task_status, project_key, created_at, updated_at)
         VALUES (?, ?, '9.9', '直插演示任务（直读保证）', 'doc', 'pending', ?, ?, ?)`,
      ).run(seededId, 'demo-feature', projectKey, ts, ts)
    } finally {
      db2.close()
    }
    const seeded = await refetchOnce<TaskCard[]>(page, TASKS_CHANNELS.list, { projectKey, slug: 'demo-feature' })
    expect(seeded.some((c) => c.taskId === seededId), '直插行单次重取即见（直读保证）').toBe(true)

    expect(pageErrors, `renderer 未捕获异常面须为空：${pageErrors.join(' | ')}`).toEqual([])
  } finally {
    await closeApp(app)
    rmDirBestEffort(fixtureRoot)
    rmDirBestEffort(userData)
  }
})

test('@web-e2e @m2 5.1 缺席态审计：env 缺席启动 → 测试钩子零注册（发布构建零痕迹——G1 pin 相容口径）', async () => {
  test.setTimeout(240_000)
  const userData = mkdtempSync(join(tmpdir(), 'dsh-forge-e2e-m2-replay-absent-ud-'))
  const launched: Launched = await launchHost({ userData, expectPhase: 'hero' }) // 不带 DSH_FORGE_TEST_BRIDGE
  const { app, pageErrors } = launched
  try {
    const present = await app.evaluate(() => (globalThis as { __DSH_FORGE_TEST_BRIDGE__?: unknown }).__DSH_FORGE_TEST_BRIDGE__ !== undefined)
    expect(present, 'env 缺席 = globalThis 挂点零注册（发布构建零痕迹）').toBe(false)
    expect(pageErrors).toEqual([])
  } finally {
    await closeApp(app)
    rmDirBestEffort(userData)
  }
})
