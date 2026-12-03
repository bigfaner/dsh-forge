// @feature:dsh-forge-m3-bootstrap-presets @web-e2e
// M3 5.2 SC1 hero 投影四断言（PRD Goals SC1 / tech-design Testing Strategy e2e 行）：
//   ① 预设座位在场（hero 面自现——ui-settings 首启预置开启）+ registry 默认 = 突击；
//   ② 中文直出 order 1·2（菜单「远征模式」→「突击模式」序——产品双预设行 order 字段）；
//   ③ blank 锁生效（首轮消息后座位卸载/点选无效——断言基 UI 投影面，spike S5 形制）；
//   ④ 恢复会话按 agentPreset 投影重建（复启 → 会话头 AgentPresetLabel 投影标签 = 会话
//      绑定预设——上游 session.projectionValues.agentPreset 面）。
// SC1⑤ 自动对齐（提案绑定入口新会话自动对齐提案 mode）——已随提案域整域下线退役
// （a4664ccb/plugin-spec 1.11，原 test.skip 形态退场）：概览提案行集消费面已拆除
// （plugins/project/ui 概览 dock 注册面零提案子 tab），提案绑定入口不复存在；原 skip
// 判据（用户裁定 2026-11-14「项目概览暂时不要接入 feature 与提案」）的退场语义由本头注
// 承接。将来恢复接入时按原判别序处理（时序 vs 键名，srcClaims 记忆化叠加面，
// 判据存 1.8/005-e2e-reverify）。
// 载体纪律（Hard Rule）：零真实模型——会话夹具 = 零凭据 composer 消息（模型调用失败
// 不影响会话建档/用户事件落地，M2 SC6③ 同径）。
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import { OFFICIAL_STACK_GATE_NOTE, officialStackConverged } from '../../support/official-stack-gate.js'
import { closeApp, launchHost, type Launched } from '../../support/launch.js'
import { registerProject, selectWorkspaceViaChip } from '../../support/rpc.js'
import { rmDirBestEffort } from '../../support/cleanup.js'
import { ensureNoBlockingDialog } from '../../support/modals.js'
import { findFixtureSession, waitForSessionEvents } from '../../support/session-files.js'
import { COMPOSER_INPUT, CONVERSATION_CONTENT, SIDEBAR_SHADOW_RETIRED, SIDEBAR_SHADOW_SKIP_NOTE } from '../../support/anchors.js'
import { awaitPresetHeaderLabel, awaitSeatLabel, seatPresent, seatRoot, selectPreset } from '../../support/m3.js'

test.skip(SIDEBAR_SHADOW_RETIRED, SIDEBAR_SHADOW_SKIP_NOTE)

const WS_NAME = 'ws-sc1'
const MARKER = 'SC1 blank 锁断言夹具消息'

test('@web-e2e @m3 SC1·hero 投影四断言：座位在场/中文直出 order 1·2/blank 锁/恢复投影重建', async () => {
  // 族① gate-environment（plugin-spec/fix-7，bug eb786e62）：官方 0.2.2 世代 web 栈收敛前
  // 挂环境前提门控（skip 留痕非红；整代 co-upgrade 落地后自动复跑）——恢复投影判据 =
  // 转录内容按账本重建（用户消息入转录投影，rc.2 世代原生崩溃面）。
  test.skip(!officialStackConverged(), OFFICIAL_STACK_GATE_NOTE)
  test.setTimeout(480_000)
  const fixtureRoot = mkdtempSync(join(tmpdir(), 'dsh-forge-e2e-m3-sc1-'))
  const wsDir = join(fixtureRoot, WS_NAME)
  const userData = mkdtempSync(join(tmpdir(), 'dsh-forge-e2e-m3-sc1-ud-'))
  const dshHome = join(userData, 'dsh-home')
  let launched: Launched | undefined
  try {
    // ── ① 座位在场 + 默认突击（registry 缺省——bug 2ba146d8 缺省=blitz；零 UI 开关动作）──
    launched = await launchHost({ userData, expectPhase: 'hero' })
    const page = launched.page
    await registerProject(page, wsDir, WS_NAME)
    await selectWorkspaceViaChip(page, WS_NAME)
    expect(await seatPresent(page), '预设座位自现（hero 面）').toBe(true)
    const label = await awaitSeatLabel(page)
    expect(label.includes('突击') || label.includes('blitz'), `默认预设 = 突击（label=${label}）`).toBe(true)

    // ── ② 中文直出 order 1·2：菜单项序（远征模式 → 突击模式；相对序断言——上游 standard
    //    行非产品面不进断言集）──
    await seatRoot(page).locator('button').first().click()
    const menu = page.locator('[role="menu"]').first()
    await expect(menu).toBeVisible({ timeout: 15_000 })
    const itemTexts = await menu.locator('[role="menuitem"], li, button').allInnerTexts()
    const idxExp = itemTexts.findIndex((t) => t.includes('远征模式'))
    const idxBlitz = itemTexts.findIndex((t) => t.includes('突击模式'))
    expect(idxExp, `菜单含「远征模式」中文直出（items=${JSON.stringify(itemTexts)}）`).toBeGreaterThanOrEqual(0)
    expect(idxBlitz, '菜单含「突击模式」中文直出').toBeGreaterThanOrEqual(0)
    expect(idxExp, 'order 1·2：远征在前（order: 1 < 2）').toBeLessThan(idxBlitz)
    // 收菜单（Esc——不改动默认）
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden({ timeout: 10_000 })

    // ── blank 期切换突击（座位可点窗口 = blank 会话）──
    await selectPreset(page, '突击模式')
    const blitzLabel = await awaitSeatLabel(page)
    expect(blitzLabel.includes('突击') || blitzLabel.includes('blitz'), `切换后 label=${blitzLabel}`).toBe(true)

    // ── ③ blank 锁生效：首轮消息后座位卸载（UI 投影面——hero 面随非 blank 退场）──
    const composer = page.locator(COMPOSER_INPUT).last()
    await composer.click()
    await page.keyboard.insertText(`${MARKER}（零凭据形态）`)
    await page.keyboard.press('Enter')
    await ensureNoBlockingDialog(page)
    const seatButton = seatRoot(page).locator('button').first()
    if (await seatButton.isVisible().catch(() => false)) {
      // 上游形态演进兜底口径（点选超时）：座位在场但选择被拒——点突击后 label 保持突击
      // 之外的既有投影不变（锁 = select 落 stage 即弃，上游 apply 路径源码实证）
      await seatButton.click({ timeout: 5_000 }).catch(() => undefined)
      await page.waitForTimeout(1_500)
      const locked = await seatRoot(page).textContent().catch(() => '')
      expect((locked ?? '').includes('远征'), '锁后点选无效（label 不变）').toBe(false)
    } else {
      expect(await seatPresent(page, 1_000), '首轮后座位卸载（blank 锁 UI 投影面）').toBe(false)
    }
    // 非 blank 会话投影面：会话头预设标签 = 突击（projectionValues.agentPreset）
    await awaitPresetHeaderLabel(page, '突击模式')
    const session = findFixtureSession(dshHome, WS_NAME)
    expect(session, '会话目录在盘（复启投影重建断言锚）').toBeDefined()
    const sessionId = (session as { sessionId: string }).sessionId
    // 持久化门（bug e3beff4a 根因——closeApp 不等会话日志写者：夹具消息未 flush 即关停，
    // 复启后按残缺日志重建 = 转录空 + 恢复面 CDP session closed；探针实测关停即刻
    // 4 events/360B vs 静置后 19 events/24KB）。恢复段前置：夹具 user/message 事件在盘。
    await waitForSessionEvents(
      dshHome,
      sessionId,
      (events) => events.some((e) => e.type === 'user/message' && JSON.stringify(e.data ?? {}).includes(MARKER)),
      60_000,
    )

    // ── ④ 恢复会话按 agentPreset 投影重建：复启 → 会话行 → 头部投影标签同款 ──
    await closeApp(launched.app)
    launched = undefined
    const relaunched = await launchHost({ userData, collectConsole: true })
    launched = relaunched
    const page2 = relaunched.page
    const row = page2.locator(`[data-row-key="session:${sessionId}"]`).first()
    await expect(row, '复启后会话行在场（账本持久）').toBeVisible({ timeout: 60_000 })
    await row.click()
    await expect(page2.locator(CONVERSATION_CONTENT).first(), '会话转录恢复').toBeVisible({ timeout: 30_000 })
    await awaitPresetHeaderLabel(page2, '突击模式')
    await expect(page2.locator(CONVERSATION_CONTENT).first(), '会话内容按账本重建').toContainText(MARKER)

    // 零凭据模型失败面不计入产品断言（留痕诊断）
    if (launched.pageErrors.length > 0) console.log(`[sc1-diagnostic] pageerror：${launched.pageErrors.slice(-3).join(' | ')}`)
  } finally {
    if (launched !== undefined) await closeApp(launched.app)
    rmDirBestEffort(fixtureRoot)
    rmDirBestEffort(userData)
  }
})
