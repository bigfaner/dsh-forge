// @feature:dsh-forge-m3-bootstrap-presets @web-e2e
// M3 5.2 UF-3 派发入口四断言（PRD UF-3 / 图 13 v22 ㊱–㊳ / ui-design v24 ㊵）：
//   ① 新开 + 自动发送：容器对应模式（feature → 远征——突击提案 → 突击轨随 proposal 域退役，
//      容器 pill 菜单单源 = features 轨投影）+ 「/run-dag-tasks
//      <标识>」指令单行自动发送（S5 缓切——known command 经上游 slash 仲裁路由至 command
//      plane 执行宿主派发循环）；
//   ② 执行中在场跳转不重发：执行中任务有最新派发挂接 → jump（openSession 按会话 id
//      ——不新建不重发不切模式；观测面 = 主会话面切换至挂接会话 + 转录零派发指令）；
//   ③ 全终态置灰：stats 单源终态判定 → disabled + 深灰实底自释（data-dswf-tt-dispatch=
//      "off"）；D37 控件自释零 Tooltip——置灰说明气泡随裁决退役（悬停零气泡断言）；
//   ④ 任务行详情无单任务执行入口（Hard Rule v22 ㊳——抽屉面零「执行」动作）。
// 载体：写动词经测试钩子直调（回放主径）；会话夹具 = 零凭据 composer 消息（M2 SC6③ 同径）。
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { registerProject, selectWorkspaceViaChip } from '../../support/rpc.js'
import { archiveActiveProjects, createSharedLaunchFixture, requireInSharedUdRoot, wsSegment as wsSegmentOf } from '../../support/fixtures.js'
import { FEATURES_CHANNELS, PROJECTS_CHANNELS } from '@dsh-forge/lib-api/channels'
import { ensureNoBlockingDialog } from '../../support/modals.js'
import { findFixtureSession } from '../../support/session-files.js'
import { openOverviewDock } from '../../support/navigation.js'
import { createBridgeDriver } from '../../support/replay/executor.js'
import { COMPOSER_INPUT, CONVERSATION_CONTENT, OV_PANEL, TD_DRAWER, ovSubtabOf, ttItemOf } from '../../support/anchors.js'
import { awaitNoLateModals, awaitPresetHeaderLabel, newBlankSession } from '../../support/m3.js'
import { OFFICIAL_STACK_GATE_NOTE, officialStackConverged } from '../../support/official-stack-gate.js'
import { forgeInvoke } from '../../support/rpc.js'
import { projectKeyOf } from '../../support/project-key.js'

const WS_NAME = 'ws-uf3'
const FEATURE = 'uf3-feat'
const MARKER = 'UF3-JUMP-MARKER 跳转目标会话夹具消息'

// e2e-fast-shared-launch 存量迁移（批次四b）：共享 launch fixture——launchHost 整 spec 一次；
// 跳转目标会话判读经支撑层单源定位（SharedLaunchHandle.udDir 透传）内
// dsh-home：段锚 = wsDir 末段（mkdtemp 随机后缀跨 worker 唯一——共享形态会话 cwd = 共享
// wsDir 本体，原始形态的 ws-uf3 命名段不复存在；workers=2 下他 worker 无此后缀段零串扰）。
const { test } = createSharedLaunchFixture({
  seedWorkspace: () => undefined,
  workspaceName: WS_NAME,
  launch: { expectPhase: 'hero', env: { DSH_FORGE_TEST_BRIDGE: '1' } },
})

function sharedUf3DshHome(udDir: string, wsDir: string): string {
  const segment = wsSegmentOf(wsDir)
  return requireInSharedUdRoot(udDir, (ud) => {
    const sessions = join(ud, 'dsh-home', 'sessions')
    if (existsSync(sessions) && readdirSync(sessions).some((d) => d.includes(segment))) {
      return join(ud, 'dsh-home')
    }
    return undefined
  }, `shared-launch: 段 ${segment} 会话目录未找到（共享 userData 根缺失）`)
}

/**
 * 概览锚定收敛（C8 对账定谳，先例 task-overview-review.spec.ts:91）：注册前归档其余
 * 活跃项目——注册写推送随后的快照刷新里锚定收敛于本用例唯一活跃项目，消除多项目
 * 在场导致的 chip 锚漂移（selectWorkspaceViaChip 解析回 root）。
 * 豁免差异：本 spec 夹具 root 行 = workspaceName WS_NAME 与用例注册行同目录同名
 * （registerProject 幂等返回同一行）——归档该行会把工作区任务库置隔离
 * （ERR_WORKSPACE_DB_UNAVAILABLE，run2 实证），故按名豁免夹具 root 行。
 */
async function anchorConverge(page: Page): Promise<void> {
  const rows = await forgeInvoke<readonly { id: string; name: string; archived?: boolean }[]>(page, PROJECTS_CHANNELS.list)
  const root = rows.find((row) => row.name === WS_NAME && row.archived !== true)
  await archiveActiveProjects(page, root?.id)
}

test('@web-e2e @m3 UF-3·派发入口：执行中跳转不重发 + 全终态置灰 + 无单任务执行入口', async ({ sharedLaunch }) => {
  // 会话夹具判据（夹具消息入转录 = 用户消息入转录投影）挂官方栈世代门（族① gate-environment
  // 先例——input-history-plugin 等 13 spec 同径）：rc.2 世代用户消息不入转录，整代 co-upgrade 后复跑。
  test.skip(!officialStackConverged(), OFFICIAL_STACK_GATE_NOTE)
  test.setTimeout(480_000)
  const { app, page, pageErrors, wsDir, udDir } = sharedLaunch
  try {
    // 概览锚定收敛（共享 launch 形态，先例 task-overview-review.spec.ts:91）：
    // 注册前归档其余活跃项目（豁免本 spec 夹具 root 同名行）——注册写推送随后的
    // 快照刷新里锚定收敛，消除多项目在场导致的 chip 锚漂移
    await anchorConverge(page)
    const project = await registerProject(page, wsDir, WS_NAME)
    const projectId = project.id
    const projectKey = projectKeyOf(wsDir)
    const driver = createBridgeDriver(app)
    await forgeInvoke(page, 'forge:features/register', { projectId, slug: FEATURE, title: 'UF-3 派发入口演示' })
    const t1 = (await driver.call('forgeTasks', 'addTask', {
      projectKey, slug: FEATURE, title: 'UF-3 演示任务甲', type: 'doc',
      acceptanceCriteria: ['[AC-1] UF-3 派发入口联动断言可判（甲）'],
    })) as { taskId: string; slug: string; localId: string }
    const t2 = (await driver.call('forgeTasks', 'addTask', {
      projectKey, slug: FEATURE, title: 'UF-3 演示任务乙', type: 'doc', dependsOn: [t1.localId],
      acceptanceCriteria: ['[AC-1] UF-3 派发入口联动断言可判（乙·依赖方）'],
    })) as { taskId: string; slug: string; localId: string }

    // ── 跳转目标会话夹具：芯片流 → 夹具消息（会话 A·非 blank）→ 新开 blank（会话 B·hero 面）──
    await selectWorkspaceViaChip(page, WS_NAME)
    const composer = page.locator(COMPOSER_INPUT).last()
    await composer.click()
    await page.keyboard.insertText(MARKER)
    await page.keyboard.press('Enter')
    // fix-10 收敛门（fix-6 e2e :85 实证形态——composer Enter 与官方面会话绑定存在装载竞态，
    // 高载下指令未入转录即盲走 → 跳转断言落 hero 面）：先等用户事件入转录（tsl openRealSession
    // 「会话行入树」同判据族），再做后续跳转编排。
    await expect(page.locator(CONVERSATION_CONTENT).first(), '夹具消息入转录（用户事件落地 = 非 blank）').toContainText(MARKER, { timeout: 60_000 })
    await ensureNoBlockingDialog(page)
    // dsh-home 根惰性求值（会话 A 此刻已开户——段目录在盘可锚定；过早求值会 miss）；
    // fixtureSegment 同取 wsDir 末段（findFixtureSession 按段过滤 flattened cwd——
    // 共享形态 cwd = 共享 wsDir 本体，原始形态 ws-uf3 段不复存在）
    const wsSegment = wsSegmentOf(wsDir)
    const sessionA = findFixtureSession(sharedUf3DshHome(udDir, wsDir), wsSegment)
    expect(sessionA, '跳转目标会话在盘').toBeDefined()
    const jumpSessionId = (sessionA as { sessionId: string }).sessionId
    await newBlankSession(page)
    await expect(page.locator(CONVERSATION_CONTENT).first(), '新 blank 会话转录空（hero 面）').not.toContainText(MARKER)
    await awaitNoLateModals(page)

    // ── 任务子 tab 装载 ──
    await openOverviewDock(page)
    await page.locator(ovSubtabOf('tasks')).click()
    await expect(page.locator(ovSubtabOf('tasks'))).toHaveAttribute('aria-selected', 'true', { timeout: 15_000 })
    await expect(page.locator(ttItemOf(t1.taskId)).first(), '任务行在场').toBeVisible({ timeout: 30_000 })

    // ── ④ 无单任务执行入口：行 → 抽屉（零「执行」动作——Hard Rule v22 ㊳）──
    await page.locator(ttItemOf(t1.taskId)).first().click()
    const drawer = page.locator(TD_DRAWER).first()
    await expect(drawer, '任务抽屉开').toBeVisible({ timeout: 15_000 })
    await expect(drawer.getByRole('button', { name: /执行/ }), '抽屉零单任务执行入口').toHaveCount(0)
    await drawer.locator('[data-dswf-td-close]').click()
    await expect(drawer).toBeHidden({ timeout: 10_000 })

    // ── ② 执行中在场跳转不重发：claim（挂接 = 会话 A）→ 派发 → jump ──
    await driver.call('forgeTasks', 'claimTask', { projectKey, taskRef: { slug: t1.slug, localId: t1.localId }, sessionId: jumpSessionId })
    const dispatchOn = page.locator('[data-dswf-tt-dispatch="on"]').first()
    await expect(dispatchOn, '派发按钮亮起（执行中在场）').toBeVisible({ timeout: 30_000 })
    await dispatchOn.click()
    // jump 观测面：主会话面切换至挂接会话 A（转录含夹具消息）+ 零派发指令（不重发）
    await expect(page.locator(CONVERSATION_CONTENT).first(), '跳转至派发挂接会话（转录 = 会话 A）').toContainText(MARKER, { timeout: 30_000 })
    await expect(page.locator(CONVERSATION_CONTENT).first(), '跳转不重发（转录零派发指令）').not.toContainText('/run-dag-tasks')

    // ── ③ 全终态置灰：结算双任务 → 终态全集 → 深灰实底 + tooltip ──
    await driver.call('forgeTasks', 'submitTask', {
      projectKey, taskRef: { slug: t1.slug, localId: t1.localId }, result: 'success',
      summary: 'UF-3 甲结算', gate: { compile: true, fmt: true, lint: true, test: true }, sessionId: jumpSessionId,
    })
    await driver.call('forgeTasks', 'claimTask', { projectKey, taskRef: { slug: t2.slug, localId: t2.localId }, sessionId: jumpSessionId })
    await driver.call('forgeTasks', 'submitTask', {
      projectKey, taskRef: { slug: t2.slug, localId: t2.localId }, result: 'success',
      summary: 'UF-3 乙结算', gate: { compile: true, fmt: true, lint: true, test: true }, sessionId: jumpSessionId,
    })
    const dispatchOff = page.locator('[data-dswf-tt-dispatch="off"]').first()
    await awaitNoLateModals(page)
    await openOverviewDock(page) // 会话编排后 dock 激活面可被取代——幂等重开（keyed body 官方语义）
    await page.locator(ovSubtabOf('tasks')).click()
    await expect(dispatchOff, '全终态置灰（data-dswf-tt-dispatch=off）').toBeVisible({ timeout: 30_000 })
    await expect(dispatchOff).toBeDisabled()
    // D37 更替（原 D30 迁移补收 fix-7「悬停出泡载注」断言随裁决退役）：置灰 = 深灰实底
    // 自释——控件自释零 Tooltip（title= 反断言保留 + 悬停零气泡；结构 pin =
    // tests/structure/d30 TOOLTIP_RETIRED_FILES）
    await expect(dispatchOff).not.toHaveAttribute('title', /.+/)
    await dispatchOff.hover()
    await expect(page.locator('body > span[role="tooltip"]'), '全终态置灰零气泡（D37 控件自释）').toHaveCount(0)
    await expect(page.locator(OV_PANEL).first(), '概览面板持续在场（读路径活跃）').toBeVisible()

    if (pageErrors.length > 0) console.log(`[uf3-diagnostic] pageerror（零凭据模型失败面）：${pageErrors.slice(-3).join(' | ')}`)
  } finally {
    // 共享 launch 形态：app/夹具生命周期归 fixture 层收尾（用例退出不 closeApp）
  }
})

test('@web-e2e @m3 UF-3·新开路由：容器派发 → 容器对应模式新会话 + /run-dag-tasks 指令单行自动发送（feature 容器 → 远征——proposal 突击轨随域退役）', async ({ sharedLaunch }) => {
  // 自动发送指令单行判据（转录含派发指令 = 用户消息入转录投影）挂官方栈世代门（族① 同上）。
  test.skip(!officialStackConverged(), OFFICIAL_STACK_GATE_NOTE)
  test.setTimeout(480_000)
  const { app, page, pageErrors, wsDir } = sharedLaunch
  const PROP = 'uf3-dispatch-prop'
  try {
    // 同上：注册前归档其余活跃项目（豁免夹具 root 同名行）——chip 锚定收敛
    await anchorConverge(page)
    const project = await registerProject(page, wsDir, WS_NAME)
    const projectId = project.id
    const projectKey = projectKeyOf(wsDir)
    const driver = createBridgeDriver(app)
    // 容器播种（proposal 域退役——容器 pill 菜单单源 = features 轨投影，features 域注册同标识）
    await forgeInvoke(page, FEATURES_CHANNELS.register, { projectId, slug: PROP, title: 'UF-3 派发容器演示' })
    await driver.call('forgeTasks', 'addTask', {
      projectKey, slug: PROP, title: 'UF-3 派发容器任务', type: 'doc',
      acceptanceCriteria: ['[AC-1] 容器 pill 切换断言可判（UF-3 派发容器）'],
    })
    await selectWorkspaceViaChip(page, WS_NAME)

    // 任务子 tab → 切容器（feature 轨——蓝点容器 pill）
    await openOverviewDock(page)
    await page.locator(ovSubtabOf('tasks')).click()
    await expect(page.locator(ovSubtabOf('tasks'))).toHaveAttribute('aria-selected', 'true', { timeout: 15_000 })
    await page.locator('[data-dswf-tt-contpill]').first().click()
    const menuItem = page.locator(`[data-dswf-tt-mcont="feature:${PROP}"]`).first()
    await expect(menuItem, '容器菜单含注册容器').toBeVisible({ timeout: 15_000 })
    await menuItem.click()
    await expect(page.locator(`[data-dswf-tt-contpill="feature:${PROP}"]`), '容器切换收敛').toBeVisible({ timeout: 15_000 })

    // 派发 → 新开（容器对应模式 = feature → 远征）+ 单行指令自动发送
    const dispatchOn = page.locator('[data-dswf-tt-dispatch="on"]').first()
    await expect(dispatchOn, '派发按钮亮起').toBeVisible({ timeout: 30_000 })
    await dispatchOn.click()
    await expect(page.locator(CONVERSATION_CONTENT).first(), '自动发送 /run-dag-tasks 指令单行（任务源标识 = 容器 slug）').toContainText(`/run-dag-tasks ${PROP}`, { timeout: 30_000 })
    await awaitPresetHeaderLabel(page, '远征模式')

    if (pageErrors.length > 0) console.log(`[uf3b-diagnostic] pageerror（零凭据模型失败面）：${pageErrors.slice(-3).join(' | ')}`)
  } finally {
    // 共享 launch 形态：app/夹具生命周期归 fixture 层收尾（用例退出不 closeApp）
  }
})
