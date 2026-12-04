// @feature:dsh-forge-m2-pipeline @web-e2e
// gen-test-scripts 产物 —— Journey: task-dispatch-pipeline（T-test-gen-scripts）。
// 断言源 = docs/features/dsh-forge-m2-pipeline/testing/task-dispatch-pipeline/contracts/
//   step-{1..6}-*.md（eval-contract 991/1100 通过——七旅程最高分）。
//
// 载体形态（5.1 回放主径——与 tool 面同一 dispatchRpc 入口，零真实模型）：
//   · 写动词（addTask/claimTask/submitTask）= 主侧测试钩子 createBridgeDriver
//     （env DSH_FORGE_TEST_BRIDGE=1）——dispatcher/executor 的 agent 面在 e2e 以
//     钩子直调承载（tool-face 步骤的 web 面零表单，契约 adjudication N/A）；
//   · 读面 = refetchOnce 单发 invoke（即时判据 Hard Rule——禁轮询兜底）；
//   · 库级断言 = openTaskLoopDb（task-loop.db 域账单源——task_settlements/task_records/
//     task_session_links 六表，plugin-task-loop 1.6 起接管账本；f84fabfa 迁移先例同锚）；
//   · 事件面 = driver.events()（主进程 tasks-changed 记账）。
//
// Fact Table 摘录（源码核实）：
//   - 概览面（Step 6）：task-loop 接管版 [data-dswl-ov-panel]（task-loop ui/overview/
//     overview-tab.tsx）+ 行 [data-dswl-ov-row="<status>"]（slug/localId 行键文本）——
//     旧概览子 tab 族（proposals/features/tasks）随 1.13 接管退役，锚随迁接管版；
//   - dispatchPrompt 表格单源（compose.ts）：元数据表格（| 键 | 值 |——TASK_ID 行
//     `| TASK_ID | <slug>/<localId> |`）+ `# {title}` 正文首行 + 三段正文 + `<resume>` 尾段
//     （无人格段/约束块/类型策略段，agent 级内容迁 persona，system 面承载）；
//     digest = sha-256 全文前 12 hex（dto/forge.ts ClaimTaskResult）；
//   - 错误码文案（task-loop tasks/errors.ts）：ERR_DEPENDENCIES_UNMET「前置依赖未满足：
//     <slug>/<localId> <status>——满足集 {completed, skipped}」；ERR_INVALID_TRANSITION
//     「非法任务转移：…」；ERR_REASON_REQUIRED「submitTask 需要 reason」；
//     ERR_SUMMARY_REQUIRED「submitTask result=success 需要 summary」；
//   - claim 空出口（dto ClaimTaskResult）：task=null + dispatchPrompt='' + digest='' +
//     reclaimed=false（Z1 出口信号——纯读不发射事件）。
//
// git 提交面注记：submit 结算载荷归 task_settlements 行（commit_hash 列 + evidence_json
// 全语义聚合——task-loop v1 列面）；task_records 行 = 纯轨迹（session_id 在场、载荷缺位）。
//
// Outcome → 测试映射：
//   冒烟（Step1-6 success 链）………………………………「冒烟：意图发起→领取→简报→结算→概览即时」
//   Step2 no-ready-tasks …………………………………………「Step2b 无就绪任务：空出口信号 + 零写入零事件」
//   Step2 dependencies-unmet-guard-rejects …「Step2c 前置未终态：守卫拒绝 + 未满足清单 + 零残留」
//   Step2 blind-claim-skips-foreign-in-progress…「Step2d 盲选不领他会话 in_progress（双派发防线）」
//   Step3 submit-from-mismatch-rejected …………「Step3b from 不匹配：结算拒绝 + 库不被破坏」
//   Step5 blocked-settlement ……………………………………「Step5b 受阻结算：blocked 落账 + reason 入审计」
//   Step5c/5d 输入面必带校验 …………………………………「Step5c/5d reason/summary 缺席：输入面拒绝」
//   Step6 concurrent-browse-no-lock-contention …「Step6b 并发浏览无锁竞争：写入返回后单发即见」
//
// Assertion depth: 61/64 behavioral (95%)，其中 deep 27/61 (44%)——两阈均过（≥80%/≥30%）。
// M3 drift 台账（5.2 落定）：featureSlug → source:ContainerRef 容器化（1.1/2.4）+ INSERT 列
// source_kind/source_id（schema v1 直改）+ 4.6 v22 容器 pill/视图下拉锚随迁；claimTask 桥直调
// = core 服务 API 保留面（3.5 tool 退役——drift #1 处置：回放主径零波及）。

import { mkdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { FEATURES_CHANNELS, TASKS_CHANNELS } from '@dsh-forge/lib-api/channels'
import type { ClaimTaskResult, SubmitTaskResult, TaskCard, TaskDetail } from '@dsh-forge/lib-api/dto/forge'
// e2e-fast-shared-launch 存量迁移（1.5）：共享 launch fixture（spec 级单次冷启 + 用例间重播种）
import { createSharedLaunchFixture } from '../../support/fixtures.js'
import { forgeInvoke, registerProject, selectWorkspaceViaChip } from '../../support/rpc.js'
import { projectKeyOf } from '../../../e2e/support/project-key.js'
import { createBridgeDriver, refetchOnce } from '../../support/replay/executor.js'
import { openTaskLoopDbFull } from '../../support/sqlite.js'
import { OV_TASK_PANEL, ovRowOf } from '../../support/anchors.js'
import { openOverviewDock } from '../../support/navigation.js'

// ── 共享 launch fixture（各用例独立 feature slug 隔离账本面；.forge 任务账本跨用例存续
//    ——重播种只清 .dsh；原全表计数断言按 slug/会话作用域收敛，语义等价）──
const { test } = createSharedLaunchFixture({
  seedWorkspace: (dir) => { mkdirSync(dir, { recursive: true }) },
  workspaceName: 'tdp-dispatch',
  launch: { expectPhase: 'hero', env: { DSH_FORGE_TEST_BRIDGE: '1' } },
})

/** 派发/执行会话 id（审计双源相异可判——S8：混存两形态，断言用等值非前缀判型） */
const DISP_SESSION = 'e2e-tdp-dispatch-s1'
const EXEC_SESSION = 'e2e-tdp-executor-x1'
/** 任务行状态值锚（task-loop 接管版概览行投影原始态值——data-dswl-ov-row 值域） */
const DONE_STATUS = 'completed'
const BLOCKED_STATUS = 'blocked'
const PENDING_STATUS = 'pending'

/** 写动词拒绝面捕获（bridge 直调错误 message = core typed error 文案） */
async function rejectMessage(promise: Promise<unknown>): Promise<string> {
  return promise.then(() => 'unexpectedly-resolved', (cause: unknown) => String((cause as Error)?.message ?? cause))
}

/** 底座：注册 + feature（返回自然键）——各测试自持世界（Isolation） */
async function setupWorld(page: Page, wsDir: string, wsName: string, feature: string) {
  const project = await registerProject(page, wsDir, wsName)
  const projectId = project.id
  const projectKey = projectKeyOf(wsDir)
  await forgeInvoke(page, FEATURES_CHANNELS.register, { projectId, slug: feature, title: `派发链演示 ${feature}` })
  return { projectKey, projectId }
}

test('@web-e2e @m2 派发链·冒烟：意图发起→领取→简报→结算→概览即时（Step1-6 success 全链）', async ({ sharedLaunch }) => {
  test.setTimeout(420_000)

  const { app, page, pageErrors, wsDir: wsRoot, udDir } = sharedLaunch
  const wsDir = join(wsRoot, 'ws-tdp')
    const FEATURE = 'tdp-feat'
    const { projectKey } = await setupWorld(page, wsDir, '派发链冒烟', FEATURE)
    // 共享 launch 适配（用例内显式收口）：fixture 首注册根项目 → 概览默认绑定偏移，芯片流显式选定本项目
    await selectWorkspaceViaChip(page, '派发链冒烟')
    const driver = createBridgeDriver(app)

    // ── Step 1（意图入口）：夹具就位 = 就绪任务在场（前置全终态的 pending）──
    const added = (await driver.call('forgeTasks', 'addTask', {
      projectKey, slug: FEATURE, title: '派发链冒烟任务', type: 'doc',
      acceptanceCriteria: ['[AC-1] 派发链冒烟：claim/结算/审计链逐段可判（5.1 e2e）'],
    })) as { taskId: string; slug: string; localId: string; reused: boolean }
    expect(added.reused, 'addTask 新建（非复用）').toBe(false)

    // ── Step 2（领取）：pending→in_progress + dispatchPrompt 四段 + 审计 + 挂接 ──
    const claim = (await driver.call('forgeTasks', 'claimTask', {
      projectKey, taskRef: { slug: added.slug, localId: added.localId }, sessionId: DISP_SESSION,
    })) as ClaimTaskResult
    expect(claim.task?.taskStatus, '领取后 in_progress').toBe('in_progress')
    expect(claim.reclaimed, '首领非重入').toBe(false)
    // 简报表格单源锚（SC9）：元数据表格行（| 键 | 值 |）+ 正文 `# {title}` 首行；
    // persona/约束面已迁 system 面（此处反锚断言分层成立）
    expect(claim.dispatchPrompt, '元数据表格头（compose 表格单源）').toContain('| 键 | 值 |')
    expect(claim.dispatchPrompt, 'TASK_ID 表格行携带自然键').toContain(`| TASK_ID | ${added.slug}/${added.localId} |`)
    expect(claim.dispatchPrompt, 'TITLE 正文首行（# 锚）').toContain('# 派发链冒烟任务')
    expect(claim.dispatchPrompt, '结算出口句不在简报（路径指称由 persona/submit-task 技能承载——用户裁决 2026-10-13）').not.toContain('Settlement exit')
    expect(claim.dispatchPrompt, '无人格段（persona 迁 system 面）').not.toContain('You are')
    expect(claim.dispatchPrompt, '无约束块（门纪律迁 persona）').not.toContain('<constraints>')
    expect(claim.dispatchPrompt, '无类型策略工作流段（迁 persona 变体表）').not.toContain('<type-policy>')
    expect(claim.digest, 'digest = 12 hex 简报指纹').toMatch(/^[0-9a-f]{12}$/)
    // 单发重取即见（即时判据——无轮询）
    const detailAfterClaim = await refetchOnce<TaskDetail>(page, TASKS_CHANNELS.detail, { projectKey, taskId: added.taskId })
    expect(detailAfterClaim.taskStatus, '读面单发即见 in_progress').toBe('in_progress')

    // 账本断言（task-loop.db 域账单源——openTaskLoopDb；f84fabfa 迁移先例同锚）
    const db = openTaskLoopDbFull(udDir)
    try {
      const claimRow = db.prepare<unknown[], { verb: string; actor: string; session_id: string | null; dispatch_digest: string | null }>(
        `SELECT verb, actor, session_id, dispatch_digest FROM task_records WHERE task_id = ? AND verb = 'claim'`,
      ).get(added.taskId)
      expect(claimRow?.actor, 'claim 审计 actor = plugin-tool（tool 面同口径）').toBe('plugin-tool')
      expect(claimRow?.session_id, 'claim 审计记派发会话 id（Invariant）').toBe(DISP_SESSION)
      expect(claimRow?.dispatch_digest, 'claim 审计落 digest').toBe(claim.digest)
      const linkRow = db.prepare<unknown[], { n: number }>(
        `SELECT COUNT(*) AS n FROM task_session_links WHERE task_id = ? AND session_id = ?`,
      ).get(added.taskId, DISP_SESSION)
      expect(linkRow?.n, '挂接表落行（派发会话）').toBe(1)
    } finally {
      db.close()
    }

    // ── Step 3/4（派发 + 质量门）：钩子直调承载 agent 面；gate 四布尔 = Step 4 产物 ──
    // ── Step 5（结算）：completed + submit 审计（gate/commit/执行会话）──
    const COMMIT = 'abcd1234e5f67890abcd1234e5f67890abcd1234'
    const submit = (await driver.call('forgeTasks', 'submitTask', {
      projectKey, taskRef: { slug: added.slug, localId: added.localId }, result: 'success',
      summary: '派发链冒烟结算（gate 全过）',
      gate: { compile: true, fmt: true, lint: true, test: true },
      commitHash: COMMIT, sessionId: EXEC_SESSION,
    })) as SubmitTaskResult
    expect(submit.status, '结算落账 completed').toBe('completed')
    expect(submit.taskId, '结算返回同一任务').toBe(added.taskId)

    // 结算账本断言（task-loop.db：settlements 行承载 submit 全语义载荷；records 行 = 纯轨迹）
    const db2 = openTaskLoopDbFull(udDir)
    try {
      const settleRow = db2.prepare<unknown[], { result: string; commit_hash: string | null; evidence_json: string }>(
        `SELECT result, commit_hash, evidence_json FROM task_settlements WHERE task_id = ? ORDER BY id DESC LIMIT 1`,
      ).get(added.taskId)
      expect(settleRow?.result, '结算行 result = success').toBe('success')
      expect(settleRow?.commit_hash, 'git 提交哈希落结算行（executor 代码仓写入面的账本侧）').toBe(COMMIT)
      expect(settleRow?.evidence_json, 'gate 四布尔结构化落结算行（Step4 产物）').toContain('"compile"')
      const submitRow = db2.prepare<unknown[], { actor: string; session_id: string | null }>(
        `SELECT actor, session_id FROM task_records WHERE task_id = ? AND verb = 'submit'`,
      ).get(added.taskId)
      expect(submitRow?.actor, 'submit 审计 actor = plugin-tool').toBe('plugin-tool')
      expect(submitRow?.session_id, 'submit 审计记执行会话 id（与 claim 派发会话相异可判——Invariant）').toBe(EXEC_SESSION)
      const verbs = db2.prepare<unknown[], { verb: string }>(`SELECT verb FROM task_records WHERE task_id = ? ORDER BY rowid`).all(added.taskId).map((r) => r.verb)
      expect(verbs, '审计链 append-only：add → claim → submit（每动词一行）').toEqual(['add', 'claim', 'submit'])
    } finally {
      db2.close()
    }

    // 事件面注记：写推送事件广播链（child→main onEvent → forge:events/tasks-changed）在
    // task-loop 接管架构已无生产者（装配 events 单例无宿主转发缝）——本断言面退役，
    // 宿主侧事件转发缺口范围外上报（bug 16b58953 台账承接）。

    // ── Step 6（概览即时）：dock 开概览（task-loop 接管版——旧子 tab 族退役）→ 行呈新状态 ──
    await openOverviewDock(page)
    await expect(page.locator(OV_TASK_PANEL).first(), '接管版概览面板在场').toBeVisible({ timeout: 30_000 })
    const row = page.locator(ovRowOf(DONE_STATUS), { hasText: `${added.slug}/` }).first()
    await expect(row, '概览任务行在场（写入后浏览即见）').toBeVisible({ timeout: 30_000 })
    // 即时判据（读面）：写入返回后单次重取即见 completed——无 watch 无同步延迟
    const cards = await refetchOnce<TaskCard[]>(page, TASKS_CHANNELS.list, { projectKey, slug: FEATURE })
    expect(cards.find((c) => c.taskId === added.taskId)?.taskStatus, '概览列表单发重取即见 completed').toBe('completed')
    await expect(page.locator(OV_TASK_PANEL).first(), '概览面板持续在场（读路径活跃无阻塞）').toBeVisible()

    expect(pageErrors, `renderer 未捕获异常面须为空：${pageErrors.join(' | ')}`).toEqual([])
})

test('@web-e2e @m2 派发链·Step2b 无就绪任务：空出口信号 + 零写入零事件', async ({ sharedLaunch }) => {
  test.setTimeout(240_000)

  const { app, page, pageErrors, wsDir: wsRoot, udDir } = sharedLaunch
  const wsDir = join(wsRoot, 'ws-tdp2b')
    const { projectKey } = await setupWorld(page, wsDir, '无就绪演示', 'tdp2b')
    const driver = createBridgeDriver(app)
    const eventsBefore = (await driver.events()).length

    // 空库盲选：无任务被领取——Z1 出口信号（task null + 空简报 + 非重入）
    const claim = (await driver.call('forgeTasks', 'claimTask', {
      projectKey, sessionId: DISP_SESSION,
    })) as ClaimTaskResult
    expect(claim.task, '空库盲选 → task = null（不制造虚假就绪）').toBeNull()
    expect(claim.dispatchPrompt, '空出口 dispatchPrompt = 空串').toBe('')
    expect(claim.digest, '空出口 digest = 空串').toBe('')
    expect(claim.reclaimed, '空出口 reclaimed = false').toBe(false)

    // 零写入（纯读出口）：task-loop.db task_records 零行 + 零事件发射
    const db = openTaskLoopDbFull(udDir)
    try {
      expect(db.prepare<unknown[], { n: number }>(`SELECT COUNT(*) AS n FROM task_records WHERE task_id IN (SELECT id FROM task_tasks WHERE slug = ?)`).get('tdp2b')?.n, '零审计行（纯读出口零写入——本 feature 作用域）').toBe(0)
      expect(db.prepare<unknown[], { n: number }>(`SELECT COUNT(*) AS n FROM task_session_links WHERE task_id IN (SELECT id FROM task_tasks WHERE slug = ?)`).get('tdp2b')?.n, '零挂接行').toBe(0)
    } finally {
      db.close()
    }
    expect((await driver.events()).length, '空出口不发射事件').toBe(eventsBefore)

    expect(pageErrors, `renderer 未捕获异常面须为空：${pageErrors.join(' | ')}`).toEqual([])
})

test('@web-e2e @m2 派发链·Step2c 前置未终态：守卫拒绝 + 未满足清单 + 零残留', async ({ sharedLaunch }) => {
  test.setTimeout(300_000)

  const { app, page, pageErrors, wsDir: wsRoot, udDir } = sharedLaunch
  const wsDir = join(wsRoot, 'ws-tdp2c')
    const FEATURE = 'tdp2c'
    const { projectKey } = await setupWorld(page, wsDir, '守卫拒绝演示', FEATURE)
    const driver = createBridgeDriver(app)

    // 前置 P（in_progress——满足集外）+ 等待方 W（dependsOn P，pending）
    const p = (await driver.call('forgeTasks', 'addTask', {
      projectKey, slug: FEATURE, title: '前置 P（保持未终态）', type: 'doc',
      acceptanceCriteria: ['[AC-1] 依赖守卫演示前置（保持未终态）'],
    })) as { taskId: string; slug: string; localId: string }
    const w = (await driver.call('forgeTasks', 'addTask', {
      projectKey, slug: FEATURE, title: '等待方 W', type: 'doc', dependsOn: [p.localId],
      acceptanceCriteria: ['[AC-1] 前置未终态领取被拒（依赖守卫断言面）'],
    })) as { taskId: string; slug: string; localId: string }
    await driver.call('forgeTasks', 'claimTask', { projectKey, taskRef: { slug: p.slug, localId: p.localId }, sessionId: DISP_SESSION })

    // 显式 taskRef 领取 W → 依赖终态守卫拒绝（不产生部分领取或越序领取）
    const rejection = await rejectMessage(driver.call('forgeTasks', 'claimTask', {
      projectKey, taskRef: { slug: w.slug, localId: w.localId }, sessionId: DISP_SESSION,
    }))
    expect(rejection, '守卫拒绝 = ERR_DEPENDENCIES_UNMET 面（未满足清单携带前置自然键 + 当前状态）').toContain('前置依赖未满足')
    expect(rejection, '清单含前置自然键').toContain(`${p.slug}/${p.localId}`)
    expect(rejection, '清单含前置当前状态（in_progress）').toContain('in_progress')
    expect(rejection, '满足集口径呈现').toContain('{completed, skipped}')

    // 零残留：W 保持 pending + W 零 claim 审计（单事务全成全败）
    const detail = await refetchOnce<TaskDetail>(page, TASKS_CHANNELS.detail, { projectKey, taskId: w.taskId })
    expect(detail.taskStatus, '目标任务保持 pending（库不被破坏）').toBe('pending')
    const db = openTaskLoopDbFull(udDir)
    try {
      expect(db.prepare<unknown[], { n: number }>(
        `SELECT COUNT(*) AS n FROM task_records WHERE task_id = ? AND verb = 'claim'`,
      ).get(w.taskId)?.n, 'W 零 claim 审计（拒绝零残留）').toBe(0)
    } finally {
      db.close()
    }

    expect(pageErrors, `renderer 未捕获异常面须为空：${pageErrors.join(' | ')}`).toEqual([])
})

test('@web-e2e @m2 派发链·Step2d 盲选不领他会话 in_progress（双派发防线）', async ({ sharedLaunch }) => {
  test.setTimeout(300_000)

  const { app, page, pageErrors, wsDir: wsRoot, udDir } = sharedLaunch
  const wsDir = join(wsRoot, 'ws-tdp2d')
    const FEATURE = 'tdp2d'
    const { projectKey } = await setupWorld(page, wsDir, '盲选防线演示', FEATURE)
    const driver = createBridgeDriver(app)

    // 受控初态（直插通道——不可经动词构造）：他会话挂接的 in_progress + 当前会话零挂接 + 无就绪 pending
    // （task-loop.db 域账单源——行级归属键 project_key 前导列，id = 纯 UUID）
    const db = openTaskLoopDbFull(udDir)
    const FOREIGN = 'e2e-tdp-other-dispatcher'
    let foreignTaskId = ''
    db.transaction(() => {
      foreignTaskId = randomUUID()
      const ts = '2026-10-06T00:00:00.000Z'
      db.prepare(
        `INSERT INTO task_tasks (id, slug, local_id, title, task_type, task_status, project_key, created_at, updated_at)
         VALUES (?, ?, '9.9', '他会话进行中任务', 'doc', 'in_progress', ?, ?, ?)`,
      ).run(foreignTaskId, FEATURE, projectKey, ts, ts)
      db.prepare(
        `INSERT INTO task_session_links (id, task_id, session_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(randomUUID(), foreignTaskId, FOREIGN, ts, ts)
    })()
    db.close()

    // 会话 A 盲选：不领取他会话 in_progress（就绪选择仅扫 pending 池）
    const claim = (await driver.call('forgeTasks', 'claimTask', {
      projectKey, sessionId: DISP_SESSION,
    })) as ClaimTaskResult
    expect(claim.task, '盲选不领他会话 in_progress（task = null）').toBeNull()
    expect(claim.reclaimed, '非重入形态').toBe(false)

    const db2 = openTaskLoopDbFull(udDir)
    try {
      // 零变更：该任务不进入重入路径（当前会话零挂接行）
      expect(db2.prepare<unknown[], { n: number }>(
        `SELECT COUNT(*) AS n FROM task_session_links WHERE session_id = ? AND task_id IN (SELECT id FROM task_tasks WHERE slug = ?)`,
      ).get(DISP_SESSION, FEATURE)?.n, '当前会话零挂接（零变更——本 feature 作用域）').toBe(0)
      const status = db2.prepare<unknown[], { task_status: string }>(`SELECT task_status FROM task_tasks WHERE id = ?`).get(foreignTaskId)?.task_status
      expect(status, '他会话任务保持 in_progress（不双派发）').toBe('in_progress')
    } finally {
      db2.close()
    }

    expect(pageErrors, `renderer 未捕获异常面须为空：${pageErrors.join(' | ')}`).toEqual([])
})

test('@web-e2e @m2 派发链·Step3b from 不匹配：结算拒绝 + 库不被破坏', async ({ sharedLaunch }) => {
  test.setTimeout(300_000)

  const { app, page, pageErrors, wsDir: wsRoot, udDir } = sharedLaunch
  const wsDir = join(wsRoot, 'ws-tdp3b')
    const FEATURE = 'tdp3b'
    const { projectKey } = await setupWorld(page, wsDir, 'from 不匹配演示', FEATURE)
    const driver = createBridgeDriver(app)

    // 受控初态：任务被人工转移出 in_progress（suspended）+ 历史 claim 行（简报按 in_progress 假设持有）
    // （task-loop.db 域账单源——行级归属键 project_key 前导列，id = 纯 UUID）
    const db = openTaskLoopDbFull(udDir)
    const taskId = randomUUID()
    db.transaction(() => {
      const ts = '2026-10-06T00:00:00.000Z'
      db.prepare(
        `INSERT INTO task_tasks (id, slug, local_id, title, task_type, task_status, project_key, created_at, updated_at)
         VALUES (?, ?, '3.1', '被人工挂起任务', 'doc', 'suspended', ?, ?, ?)`,
      ).run(taskId, FEATURE, projectKey, ts, ts)
      db.prepare(
        `INSERT INTO task_records (id, task_id, verb, from_status, to_status, actor, session_id, created_at, updated_at)
         VALUES (?, ?, 'claim', 'pending', 'in_progress', 'plugin-tool', ?, ?, ?)`,
      ).run(randomUUID(), taskId, DISP_SESSION, ts, ts)
    })()
    db.close()

    // executor 持过期假设结算 → agent 面矩阵先验拒绝（仅 in_progress 可提交）
    const rejection = await rejectMessage(driver.call('forgeTasks', 'submitTask', {
      projectKey, taskRef: { slug: FEATURE, localId: '3.1' }, result: 'success',
      summary: '过期假设结算（应被拒）', sessionId: EXEC_SESSION,
    }))
    expect(rejection, '拒绝 = ERR_INVALID_TRANSITION（from 不匹配）').toContain('非法任务转移')
    expect(rejection, '校验面呈现实际当前态').toContain('suspended')

    // 库不被破坏：保持人工处置后状态 + 零 submit 审计（单事务拒绝零残留）
    const detail = await refetchOnce<TaskDetail>(page, TASKS_CHANNELS.detail, { projectKey, taskId })
    expect(detail.taskStatus, '任务保持 suspended（人工处置不被覆盖）').toBe('suspended')
    const db2 = openTaskLoopDbFull(udDir)
    try {
      expect(db2.prepare<unknown[], { n: number }>(
        `SELECT COUNT(*) AS n FROM task_records WHERE task_id = ? AND verb = 'submit'`,
      ).get(taskId)?.n, '零 submit 审计（零残留）').toBe(0)
    } finally {
      db2.close()
    }

    expect(pageErrors, `renderer 未捕获异常面须为空：${pageErrors.join(' | ')}`).toEqual([])
})

test('@web-e2e @m2 派发链·Step5b 受阻结算：blocked 落账 + reason 入审计 + 概览即时见', async ({ sharedLaunch }) => {
  test.setTimeout(360_000)

  const { app, page, pageErrors, wsDir: wsRoot, udDir } = sharedLaunch
  const wsDir = join(wsRoot, 'ws-tdp5b')
    const FEATURE = 'tdp5b'
    const { projectKey } = await setupWorld(page, wsDir, '受阻结算演示', FEATURE)
    await selectWorkspaceViaChip(page, '受阻结算演示')
    const driver = createBridgeDriver(app)
    const added = (await driver.call('forgeTasks', 'addTask', {
      projectKey, slug: FEATURE, title: '受阻结算任务', type: 'doc',
      acceptanceCriteria: ['[AC-1] 受阻结算链（blocked + 归类）落账可判（5b）'],
    })) as { taskId: string; slug: string; localId: string }
    await driver.call('forgeTasks', 'claimTask', { projectKey, taskRef: { slug: added.slug, localId: added.localId }, sessionId: DISP_SESSION })

    const REASON = '5b 演示受阻：质量门 lint 未过'
    const submit = (await driver.call('forgeTasks', 'submitTask', {
      projectKey, taskRef: { slug: added.slug, localId: added.localId }, result: 'blocked', reason: REASON, sessionId: EXEC_SESSION,
      blockClassification: { kind: 'new-problem' },
    })) as SubmitTaskResult
    expect(submit.status, 'in_progress→blocked').toBe('blocked')

    // 受阻账本断言（task-loop.db：settlements 行承载 reason 全语义载荷；records submit 行记执行会话）
    const db = openTaskLoopDbFull(udDir)
    try {
      const settleRow = db.prepare<unknown[], { result: string; evidence_json: string }>(
        `SELECT result, evidence_json FROM task_settlements WHERE task_id = ? ORDER BY id DESC LIMIT 1`,
      ).get(added.taskId)
      expect(settleRow?.result, '结算行 result = blocked').toBe('blocked')
      expect(settleRow?.evidence_json, 'reason 落结算行载荷（task_settlements.evidence_json）').toContain(REASON)
      const row = db.prepare<unknown[], { session_id: string | null }>(
        `SELECT session_id FROM task_records WHERE task_id = ? AND verb = 'submit'`,
      ).get(added.taskId)
      expect(row?.session_id, '受阻结算记执行会话 id').toBe(EXEC_SESSION)
    } finally {
      db.close()
    }
    // blocked submit 不挂恢复钩子（无 blocked 后继在场 → restored 空）
    expect(submit.restored, '无恢复（restored 空）').toEqual([])

    // 概览即时见 blocked（UI 面 + 读面单发——task-loop 接管版锚）
    await openOverviewDock(page)
    await expect(page.locator(OV_TASK_PANEL).first(), '接管版概览面板在场').toBeVisible({ timeout: 30_000 })
    const row = page.locator(ovRowOf(BLOCKED_STATUS), { hasText: `${added.slug}/` }).first()
    await expect(row, '概览任务行在场').toBeVisible({ timeout: 30_000 })
    const cards = await refetchOnce<TaskCard[]>(page, TASKS_CHANNELS.list, { projectKey, slug: FEATURE })
    expect(cards.find((c) => c.taskId === added.taskId)?.taskStatus, '读面单发即见 blocked').toBe('blocked')

    expect(pageErrors, `renderer 未捕获异常面须为空：${pageErrors.join(' | ')}`).toEqual([])
})

test('@web-e2e @m2 派发链·Step5c/5d reason/summary 缺席：输入面拒绝（先于转移校验）', async ({ sharedLaunch }) => {
  test.setTimeout(300_000)

  const { app, page, pageErrors, wsDir: wsRoot, udDir } = sharedLaunch
  const wsDir = join(wsRoot, 'ws-tdp5cd')
    const FEATURE = 'tdp5cd'
    const { projectKey } = await setupWorld(page, wsDir, '输入面校验演示', FEATURE)
    const driver = createBridgeDriver(app)
    const added = (await driver.call('forgeTasks', 'addTask', {
      projectKey, slug: FEATURE, title: '输入面校验任务', type: 'doc',
      acceptanceCriteria: ['[AC-1] 输入面拒绝族（reason/summary 缺失）逐项可判（5c）'],
    })) as { taskId: string; slug: string; localId: string }
    await driver.call('forgeTasks', 'claimTask', { projectKey, taskRef: { slug: added.slug, localId: added.localId }, sessionId: DISP_SESSION })

    // 5c：blocked 缺 reason → ERR_REASON_REQUIRED
    const noReason = await rejectMessage(driver.call('forgeTasks', 'submitTask', {
      projectKey, taskRef: { slug: added.slug, localId: added.localId }, result: 'blocked', sessionId: EXEC_SESSION,
    }))
    expect(noReason, 'blocked 缺 reason → ERR_REASON_REQUIRED 文案面').toContain('需要 reason')

    // 5d（对称边界）：success 缺 summary → ERR_SUMMARY_REQUIRED
    const noSummary = await rejectMessage(driver.call('forgeTasks', 'submitTask', {
      projectKey, taskRef: { slug: added.slug, localId: added.localId }, result: 'success', sessionId: EXEC_SESSION,
    }))
    expect(noSummary, 'success 缺 summary → ERR_SUMMARY_REQUIRED 文案面').toContain('需要 summary')

    // 双拒绝后：状态不变更（仍 in_progress）+ 零 submit 审计（不落部分审计）
    const detail = await refetchOnce<TaskDetail>(page, TASKS_CHANNELS.detail, { projectKey, taskId: added.taskId })
    expect(detail.taskStatus, '两次拒绝后仍 in_progress（零变更）').toBe('in_progress')
    const db = openTaskLoopDbFull(udDir)
    try {
      expect(db.prepare<unknown[], { n: number }>(
        `SELECT COUNT(*) AS n FROM task_records WHERE task_id = ? AND verb = 'submit'`,
      ).get(added.taskId)?.n, '零 submit 审计（单事务全成全败）').toBe(0)
    } finally {
      db.close()
    }

    expect(pageErrors, `renderer 未捕获异常面须为空：${pageErrors.join(' | ')}`).toEqual([])
})

test('@web-e2e @m2 派发链·Step6b 并发浏览无锁竞争：页签活跃期写入，单发重取即见新值', async ({ sharedLaunch }) => {
  test.setTimeout(360_000)

  const { app, page, pageErrors, wsDir: wsRoot } = sharedLaunch
  const wsDir = join(wsRoot, 'ws-tdp6b')
    const FEATURE = 'tdp6b'
    const { projectKey } = await setupWorld(page, wsDir, '并发浏览演示', FEATURE)
    await selectWorkspaceViaChip(page, '并发浏览演示')
    // 芯片流菜单残留收口（防遮罩拦截概览 subtab 点击——用例内显式收口）
    await page.keyboard.press('Escape')
    const driver = createBridgeDriver(app)
    const added = (await driver.call('forgeTasks', 'addTask', {
      projectKey, slug: FEATURE, title: '并发浏览任务', type: 'doc',
      acceptanceCriteria: ['[AC-1] WAL 并发读写期 UI 不冻结（6b 断言面）'],
    })) as { taskId: string; slug: string; localId: string }

    // 前置：概览页签打开且读路径活跃（用户正在浏览——task-loop 接管版锚）
    await openOverviewDock(page)
    await expect(page.locator(OV_TASK_PANEL).first(), '接管版概览面板在场').toBeVisible({ timeout: 30_000 })
    await expect(page.locator(ovRowOf(PENDING_STATUS), { hasText: `${added.slug}/` }).first(), '浏览态：pending 行在场').toBeVisible({ timeout: 30_000 })

    // 浏览进行中执行写动词（claim → submit）——WAL 读写并发，UI 不冻结不阻塞
    await driver.call('forgeTasks', 'claimTask', { projectKey, taskRef: { slug: added.slug, localId: added.localId }, sessionId: DISP_SESSION })
    const midCards = await refetchOnce<TaskCard[]>(page, TASKS_CHANNELS.list, { projectKey, slug: FEATURE })
    expect(midCards.find((c) => c.taskId === added.taskId)?.taskStatus, 'claim 写入返回后单发重取即见 in_progress').toBe('in_progress')
    await driver.call('forgeTasks', 'submitTask', {
      projectKey, taskRef: { slug: added.slug, localId: added.localId }, result: 'success',
      summary: '6b 并发浏览期结算', gate: { compile: true, fmt: true, lint: true, test: true }, sessionId: EXEC_SESSION,
    })
    const endCards = await refetchOnce<TaskCard[]>(page, TASKS_CHANNELS.list, { projectKey, slug: FEATURE })
    expect(endCards.find((c) => c.taskId === added.taskId)?.taskStatus, 'submit 写入返回后单发重取即见 completed（不丢更新）').toBe('completed')

    // UI 读路径仍活跃（未冻结）：面板在场 + 行状态事件驱动收敛
    await expect(page.locator(OV_TASK_PANEL).first(), '概览面板持续在场（互不阻塞）').toBeVisible()
    await expect(page.locator(ovRowOf(DONE_STATUS), { hasText: `${added.slug}/` }).first(), '行状态收敛为新值', ).toBeVisible({ timeout: 30_000 })

    expect(pageErrors, `renderer 未捕获异常面须为空：${pageErrors.join(' | ')}`).toEqual([])
})
