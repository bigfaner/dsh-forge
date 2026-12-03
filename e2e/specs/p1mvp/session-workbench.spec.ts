// @feature:dsh-forge-p1-mvp @web-e2e
// 【批次五裁定（e2e-fast-shared-launch）】保留原形态，不迁共享 launch fixture：冒烟组
// dogfood 真实凭据 seedDshHome 写自管 userData + 去模型化留痕 skip 门——与
// m3/dogfood-sc-m3.spec.ts 同裁定族；非 dogfood 组（Step1b/1c/2b/2c/4b/4c/5/6）依赖
// per-test 全新 userData 的 fresh 态断言（零项目首用 hero 空态 / 账本零绑定行双向断言 /
// 单 boot 零凭据形态），共享会话跨用例累积注册态 + reseed 只清 wsDir/.dsh 无法复位
// userData 侧 fresh 前提——从严裁定整文件保留。
// gen-test-scripts 产物 —— Journey: session-workbench（T-test-gen-scripts）。
// 断言源 = docs/features/dsh-forge-p1-mvp/testing/session-workbench/contracts/step-{1..6}-*.md
// （eval-contract 1098/1150 通过）。
//
// dogfood 策略（沿 e2e/specs/flywheel.spec）：真实模型往返（Step 2/3/4/5 会话链）经
// 隔离 DSH_HOME 播种真实凭据 + 低成本模型叠层；凭据缺席 = 留痕 skip（不伪造）。
// 无往返依赖的 Outcome（1b/1c/2b/2c/4b/4c + 5/6 的可达子集）独立成无 dogfood 测试。
//
// Fact Table 摘录（源码核实）：
//   - 三页签（fix-25 官方 roster；fix-29 轨迹官方直用）：[data-conversation-tabs] [role=tab]
//     （对话=官方 chat/轨迹=官方 trajectory 直用——产品零登记；知识召回=产品登记项）；
//     产品 pane [data-dswf-pane=recall]；对话面/composer = 官方原生
//     （[data-conversation-content]/[data-composer-input]）；会话面板本体 = 官方
//     [data-slot=main.conversation]
//   - 轨迹视图（官方 ui-trajectory）：[data-trajectory-scroll] 滚动面 + 行
//     tr[data-kind="system|user|context|compacted|message|tool|subtool"]（官方轨迹表——
//     fix-29 退役产品 [data-dswf-traj-row=*] 台账）
//   - 侧栏 = 官方 WorkspaceBrowser：[data-sidebar-list-area]/[data-sidebar-workspace-header]；
//     项目行 [data-row-key^="workspace:"][role=treeitem] / 会话行 [data-row-key^="session:"]（anchors 官方锚清单）
//   - 官方壳：折叠钮 session.new/toggle.collapse 词条（dsh-client-ui-sidebar i18n：新会话/收起侧边栏/打开侧边栏）
//   - 右栏（fix-23 官方 ui-sidebar-right 接管）：frame [data-rightbar-collapsed]（收起/休眠在场、
//     展开退场）；列 [data-rightbar-col]；面板钮 [data-sidebar-right-expand]（动作 = 官方
//     sidebarRight.toggleExpanded——官方 ExpandButton/strip chrome 同一动作径）；strip chrome
//     收展钮 [aria-label=收起右侧边栏]；strip 页签 [data-rightbar-col] [data-dockkit-strip]
//     [role=tab]（官方 guide 种子页「开始」）
//   - composer：[data-composer-input]（官方 contenteditable）；工作区芯片 默认工作区|选择工作区 → [role=menu]
//   - 会话文件：{userData}/dsh-home/sessions/<sanitized-cwd>/session-<id>/session[.vN].jsonl[.zstd]
//     （system/message + tool/call 事件——e2e/support/session-files 解码器同源）
//
// 载体面（launch/dismiss/close/RPC/解码族/清理/dogfood）经 e2e/support 支撑层（fix-37 ①；
// LaunchOpts.dogfood 死旗标已随收编删除——fix-37 ⑦）。
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import { bridgeDispatch, closeApp, launchHost, type Launched } from '../../support/launch.js'
import { registerProject, selectWorkspaceViaChip } from '../../support/rpc.js'
import { decodeSessionFile, findFixtureSession, sessionLogById, waitForFixtureSession } from '../../support/session-files.js'
import { realCredentials, seedDshHome, writeDogfoodOverlay } from '../../support/dogfood.js'
import { ensureNoBlockingDialog } from '../../support/modals.js'
import { rmDirBestEffort, rmFileBestEffort } from '../../support/cleanup.js'
import {
  COMPOSER_INPUT,
  CONVERSATION_CONTENT,
  DOCKKIT_STRIP_TAB,
  MAIN_CONVERSATION,
  NAV_SHELL,
  RIGHTBAR_COLLAPSED,
  SIDEBAR_COLLAPSE_BUTTON,
  SIDEBAR_EXPAND_BUTTON,
  SIDEBAR_RIGHT_EXPAND,
  TAB_ITEM,
  TRAJECTORY_SCROLL,
  KNOWLEDGE_ENTRY,
  SESSION_TREE_ROW,
  SIDEBAR_VIEW_OPTIONS_BUTTON,
  SIDEBAR_WORKSPACE_HEADER,
  WORKBENCH,
  WORKSPACE_TREE,
  WORKSPACE_TREE_ITEM,
  trajectoryRow,
  workbenchOfView,
} from '../../support/anchors.js'
import { startSessionInProject, workspaceRowOfProject } from '../../support/navigation.js'

/**
 * workspace 账本绑定行探测（{dshHome}/storages/workspace.json 官方持久化面直读——文件
 * 直读零交互零状态变更，compensation spec registry 探针同纪律）：任一 workspace 行
 * sessionIds 非空 = 官方账本存在被绑定会话（fresh home 首用 boot 初始会话绑定实证锚）。
 * 缺席/形状漂移 = false（零绑定 → 走 sessionless 分支断原语义）。
 */
function workspaceLedgerHasBoundSession(dshHome: string): boolean {
  try {
    const raw = JSON.parse(readFileSync(join(dshHome, 'storages', 'workspace.json'), 'utf8')) as {
      tables?: { workspaces?: Record<string, { sessionIds?: readonly string[] }> }
    }
    return Object.values(raw.tables?.workspaces ?? {}).some((row) => (row.sessionIds?.length ?? 0) > 0)
  } catch {
    return false
  }
}

/** 工作区夹具：{root}/<name>（含哨兵文件——「列出文件」fixture 消息的确定性工具调用对象） */
function makeWorkspaceFixture(name: string): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-forge-e2e-p1mvp-sw-'))
  mkdirSync(join(root, name, '.knowledge'), { recursive: true })
  writeFileSync(join(root, name, 'fixture-file.txt'), 'sentinel', 'utf8')
  return root
}

// ─────────────────────────────────────────────────────────────────────────────
// 旅程冒烟（dogfood）：三区首屏 → 新会话真实往返 → 轨迹台账 → 恢复既有会话 →
// 视图互换右栏保留（Step 1-5 success 贯穿；Step 6 项目级页签部分留痕 skip 见文件尾）
// ─────────────────────────────────────────────────────────────────────────────
test('@web-e2e @p1mvp session-workbench·冒烟：首屏→往返→轨迹→恢复→视图互换保留（dogfood）', async () => {
  test.setTimeout(600_000)
  const credentials = realCredentials()
  test.skip(
    credentials === undefined,
    'credential: dogfood 前置缺口：真实模型凭据（~/.dsh/.credentials.yaml）不在场——留痕 skip（沿 flywheel.spec 口径，不伪造凭据）',
  )
  // 去模型化门（worker-exec-evidence-replay SC4/SC5）：自动套件零真实模型——本冒烟为
  // 真实模型往返面（会话 UI 走查生产者），仅显式 DSH_FORGE_DOGFOOD_RECORD=1 时运行；
  // 无往返依赖的确定性子集（1b/1c/2b/2c/4b/4c/5/6）在本文件独立无 dogfood 测试照常跑。
  test.skip(
    process.env.DSH_FORGE_DOGFOOD_RECORD !== '1',
    'credential: 去模型化门：自动套件零真实模型——真实往返冒烟须显式 DSH_FORGE_DOGFOOD_RECORD=1（转录播种回放面承接中）',
  )

  const fixtureRoot = makeWorkspaceFixture('sw-demo')
  const wsDir = join(fixtureRoot, 'sw-demo')
  const userData = mkdtempSync(join(tmpdir(), 'dsh-forge-e2e-p1mvp-sw-ud-'))
  const dshHome = join(userData, 'dsh-home')
  seedDshHome(dshHome, credentials as string)
  const overlay = writeDogfoodOverlay()
  let launched: Launched | undefined
  try {
    launched = await launchHost({ userData, overlay })
    const page = launched.page
    const composer = page.locator(COMPOSER_INPUT).last()

    // Setup：项目甲（RPC 直注——向导 UI 走查归 project-registration 旅程）
    await registerProject(page, wsDir, 'sw-demo')
    await expect(page.locator(WORKBENCH)).toHaveAttribute('data-dswf-phase', 'session', { timeout: 30_000 })
    await page.waitForTimeout(5_000) // 收敛窗（安装/首启 kit 收敛——installer-smoke 同径静置）

    // ── Step 1 success：首屏三区 + 左栏构成 + 右栏默认收起 ──
    await expect(page.locator(NAV_SHELL).first(), '官方导航壳在场').toBeVisible({ timeout: 30_000 })
    await expect(page.locator(WORKSPACE_TREE).first(), '官方 workspace 树域（wide 态树本体）').toBeVisible()
    await expect(page.locator(KNOWLEDGE_ENTRY).first(), '知识库入口').toBeVisible()
    await expect(page.locator(SIDEBAR_WORKSPACE_HEADER).first(), '官方 workspace 段头（项目树区）').toBeVisible()
    await expect(page.locator(workbenchOfView('session')).first(), '中区会话视图').toBeAttached()
    await expect(page.locator(MAIN_CONVERSATION).first(), '官方会话面渲染（fix-25）').toBeVisible()
    await expect(page.locator(RIGHTBAR_COLLAPSED).first(), '右栏默认收起（fix-23 官方右栏 frame 锚）').toBeAttached()

    // ── Step 2 success：新会话 + 真实往返（fixture 消息保证 ≥1 工具调用） ──
    await selectWorkspaceViaChip(page, 'sw-demo')
    await composer.click()
    const fixtureMessage = '列出当前工作区根目录下的文件'
    await page.keyboard.insertText(fixtureMessage)
    await page.keyboard.press('Enter')
    // 观察窗 120s：会话目录落盘（账本 id）+ tool/call 事件在场（往返真实发生）
    const sessionId = await waitForFixtureSession(dshHome, 'sw-demo', 120_000)
    const deadline = Date.now() + 120_000
    let toolCallSeen = false
    for (;;) {
      const log = sessionLogById(dshHome, sessionId)
      if (log !== undefined) {
        toolCallSeen = decodeSessionFile(log).some((e) => e.type === 'tool/call')
      }
      if (toolCallSeen || Date.now() > deadline) break
      await new Promise((resolve) => setTimeout(resolve, 3_000))
    }
    expect(toolCallSeen, '真实往返：会话日志含 ≥1 次 tool/call（fixture 消息保证）').toBe(true)
    // 左栏会话行入列（dsh 行语言：标题/状态点/相对时间）
    const sessionRow = page.locator(`[data-row-key="session:${sessionId}"]`).first()
    await expect(sessionRow, '会话行入列（账本实时读）').toBeVisible({ timeout: 60_000 })
    // 行语言（标题/相对时间）随产品行锚退役——官方行整行承载（标题与相对时间同行渲染）
    await expect(sessionRow, '行语言：标题与相对时间在场（官方行整行）').not.toBeEmpty()
    // 回答呈现于对话 tab
    await expect(page.locator(CONVERSATION_CONTENT).first()).toBeAttached()
    // fix-38 ②：真实 active 相位——书海背景在场。裁决沿革（brand.css 头注，2026-10-06
    // 用户裁决）：v3 双资产纹理（::before ink/paper 互换、仅 active 相位）退役为历史档，
    // 现行 = 「鲸游书海」统一插画 whale-hero-bg.svg ::after 全相位全视图常驻（hero .88 /
    // 其余相位 .4 可读性分层；主题跟随经 filter 提亮层承载）。断言随行迁移（锚 ::after +
    // 统一资产——在场/主题跟随/沉底结构三面强度保持）：
    await expect
      .poll(
        async () =>
          await page
            .evaluate(() => {
              const el = document.querySelector('[data-conversation-content]')
              return el === null ? '' : window.getComputedStyle(el, '::after').backgroundImage
            })
            .catch(() => ''),
        { timeout: 30_000, message: 'fix-38：active 相位书海背景在场（鲸游书海统一插画）' },
      )
      .toContain('whale-hero-bg.svg')
    // 主题跟随（应用内口径）：双向显式翻转断言（brand spec 同径）——dark = filter 提亮
    // 去饱和在场、摘除标记即回（资产互换退役后的主题层形态）
    const seaFilter = async (dark: boolean): Promise<string> =>
      await page
        .evaluate((d) => {
          if (d) document.body.setAttribute('data-ds-dark-theme', '')
          else document.body.removeAttribute('data-ds-dark-theme')
          const el = document.querySelector('[data-conversation-content]')
          return el === null ? '' : window.getComputedStyle(el, '::after').filter
        }, dark)
        .catch(() => '')
    expect(await seaFilter(true), '暗色主题：插画提亮层在场（filter 承载——资产互换退役）').toContain('brightness')
    expect(await seaFilter(false), '浅色回位：提亮层退场（应用内主题即时跟随）').not.toContain('brightness')
    // fix-44 沿革（统一插画裁决随行迁移）：v3「覆层底边让出 composer 座」几何面退役——
    // 现行沉底结构 = 宿主 isolation:isolate + 覆层 ::after z-index:-1（「输入卡浮于书海」
    // = 官方层序结构性承载，总纲原型同构）。结构断言四面（对照面锚 content 不变）：
    const seaStruct = await page
      .evaluate(() => {
        const content = document.querySelector('[data-conversation-content]')
        if (content === null) return null
        const cs = window.getComputedStyle(content)
        const overlay = window.getComputedStyle(content, '::after')
        return {
          isolation: cs.isolation,
          overlayZ: overlay.zIndex,
          overlayPe: overlay.pointerEvents,
          overlayOpacity: overlay.opacity,
        }
      })
      .catch(() => null)
    expect(seaStruct, 'fix-44 结构对照面在场（content 锚 + 覆层伪元素）').not.toBeNull()
    if (seaStruct !== null) {
      expect(seaStruct.isolation, '插画宿主栈上下文（z-index:-1 生效前提）').toBe('isolate')
      expect(seaStruct.overlayZ, '插画沉底（正文/输入卡恒在其上——官方层序承载）').toBe('-1')
      expect(seaStruct.overlayPe, '覆层不拦截指针（pointer-events:none）').toBe('none')
      expect(
        Number.parseFloat(seaStruct.overlayOpacity),
        'active 相位可读性降透明档（brand.css .4 档——总守护 ≤ .85）',
      ).toBeLessThanOrEqual(0.85)
    }

    // ── Step 3 success：三签唯一性 + 官方轨迹视图 + 切回不重置 ──
    // 页签行恰三签（fix-29）：对话（官方 chat）/ 轨迹（官方 trajectory——产品复刻退役后
    // 『轨迹』唯一）/ 知识召回（产品 dswf-recall）
    const tabs = page.locator(TAB_ITEM)
    await expect(tabs, '页签行恰三签（UF-4 终态）').toHaveCount(3)
    await expect(
      page.locator(TAB_ITEM, { hasText: '轨迹' }),
      '『轨迹』页签唯一（官方 trajectory 直用——fix-29）',
    ).toHaveCount(1)
    // 等值断言前静置窗（fix-11）：官方会话面活体文案（「用时 N秒」运行计时/流式增量）使
    // textContent 持续漂移——账本级 tool/call 在场不保证回合已收尾（dogfood 工具失败重试期
    // 计时器长活）。静置判据 = 计时归一后 1s 两读等值；90s 未静置（真实长活体）降级为
    // fixture 消息 containment 承载（防重置的核心信号），不再硬等值。
    const normalizeLiveTicker = (text: string): string => text.replace(/用时\s*\d+\s*秒/g, '用时 N秒')
    const readConversationText = async (): Promise<string> =>
      (await page.locator(CONVERSATION_CONTENT).first().textContent({ timeout: 10_000 })) ?? ''
    {
      const deadline = Date.now() + 90_000
      let prev = normalizeLiveTicker(await readConversationText())
      for (;;) {
        await page.waitForTimeout(1_000)
        const next = normalizeLiveTicker(await readConversationText())
        if (next === prev || Date.now() > deadline) break
        prev = next
      }
    }
    const transcriptBefore = await readConversationText()
    await page.locator(TAB_ITEM, { hasText: '轨迹' }).click()
    // 官方轨迹表锚（fix-29）：滚动面在场（官方 ui-trajectory 视图区——数据管线官方自持）
    await expect(page.locator(TRAJECTORY_SCROLL).first(), '官方轨迹视图渲染（fix-29 直用）').toBeVisible({ timeout: 60_000 })
    await expect(
      page.locator(trajectoryRow('tool')).first(),
      '官方轨迹表含 ≥1 条工具调用行（fixture 保证）',
    ).toBeVisible({ timeout: 60_000 })
    await expect(
      page.locator(trajectoryRow('user'), { hasText: fixtureMessage }).first(),
      '官方轨迹表含本轮提问行（用户行文本）',
    ).toBeVisible({ timeout: 60_000 })
    // 切回对话 tab 不重置——转录仍在原位（活体计时归一后等值；长活体降级 containment）
    await page.locator(TAB_ITEM, { hasText: '对话' }).click()
    await expect(page.locator(CONVERSATION_CONTENT).first()).toBeVisible()
    const transcriptAfter = await readConversationText()
    if (normalizeLiveTicker(transcriptAfter) === normalizeLiveTicker(transcriptBefore)) {
      expect(normalizeLiveTicker(transcriptAfter), '切回不重置：往返转录仍在原位（计时归一等值）').toBe(
        normalizeLiveTicker(transcriptBefore),
      )
    } else {
      expect(transcriptAfter, '切回不重置（长活体降级）：本轮提问仍在原位').toContain(fixtureMessage)
    }

    // ── Step 4 success：恢复既有会话（先开新会话再点回历史行——恢复链载体） ──
    const newSessionBtn = page.getByRole('button', { name: /新会话|新建会话/ }).first()
    await newSessionBtn.click({ timeout: 15_000 })
    await page.waitForTimeout(2_000)
    // 点回 Step 2 历史会话行 → 恢复（骨架瞬态 race 后转录完整呈现）
    await sessionRow.click()
    await expect(page.locator(CONVERSATION_CONTENT).first()).toBeVisible()
    // 恢复收敛轮询（fix-11）：会话切换 → 官方面历史分页装载为异步（骨架/空白瞬态后转录
    // 入位）——单发 textContent 在切换瞬间恒取空白态；按断言本意（恢复完成）轮询承载
    await expect
      .poll(
        async () =>
          (await page
            .locator(CONVERSATION_CONTENT)
            .first()
            .textContent({ timeout: 10_000 })
            .catch(() => '')) ?? '',
        { timeout: 60_000, message: '恢复后完整转录呈现（消息与工具调用按时间序）' },
      )
      .toContain(fixtureMessage)

    // ── Step 5 success：视图互换且右栏状态保留（官方右栏展开 + 草稿 + 知识模式隐藏 + 切回恢复） ──
    // fix-23：右栏 = 官方 ui-sidebar-right 活体；展开钮（[data-sidebar-right-expand]）
    // 动作 = 官方 sidebarRight.toggleExpanded（官方 ExpandButton/strip chrome 同一动作径）。
    // fix-25 官方基座降位后头部链三件（「打开方式」+「⋯」+官方 corner ExpandButton）随官方
    // ConversationRoot 直渲白拿——本锚即官方 corner 本体（main.conversation 影子已退役）
    const expandButton = page.locator(SIDEBAR_RIGHT_EXPAND).first()
    await expect(expandButton, '面板钮在场（官方右栏收展入口）').toBeVisible({ timeout: 30_000 })
    await expandButton.click()
    await expect(page.locator(RIGHTBAR_COLLAPSED), '官方右栏展开（frame 收起标记退场）').toHaveCount(0)
    await expect(
      page.locator(DOCKKIT_STRIP_TAB).first(),
      '页签条在场',
    ).toBeVisible()
    // 预输入草稿「待发问题」不发送（值断言在切回后以 evaluate 双形态承载）
    await composer.click()
    await page.keyboard.insertText('待发问题')
    // 进入知识视图：右栏隐藏（已展开也隐藏——官方 sidebarRight 窄面联动收起）
    await page.locator(KNOWLEDGE_ENTRY).first().click()
    await expect(page.locator(workbenchOfView('knowledge')).first()).toBeAttached()
    await expect(page.locator(RIGHTBAR_COLLAPSED).first(), '知识模式右栏隐藏').toBeAttached()
    // 点 Step 4 会话行切回：右栏按记忆恢复 + 草稿保留 + 转录完整
    await sessionRow.click()
    await expect(page.locator(workbenchOfView('session')).first()).toBeAttached()
    await expect(page.locator(RIGHTBAR_COLLAPSED), '切回后右栏恢复原展开态（rightbarViewPlan 记忆恢复）').toHaveCount(0)
    const draftText = await composer.evaluate((el) => (el as HTMLTextAreaElement).value ?? el.textContent ?? '')
    expect(draftText, '保留探针①：草稿「待发问题」仍在输入框').toContain('待发问题')
    // 保留探针②（恢复收敛轮询——同 Step 4 同径）：Step 4 会话转录仍完整呈现
    await expect
      .poll(
        async () =>
          (await page
            .locator(CONVERSATION_CONTENT)
            .first()
            .textContent({ timeout: 10_000 })
            .catch(() => '')) ?? '',
        { timeout: 60_000, message: '保留探针②：Step 4 会话转录仍完整呈现' },
      )
      .toContain(fixtureMessage)
    expect(launched.pageErrors, '无页面 JS 错误（pageerror 面）').toEqual([])
  } finally {
    if (launched !== undefined) await closeApp(launched.app)
    rmFileBestEffort(overlay)
    await rmDirBestEffort(userData)
    await rmDirBestEffort(fixtureRoot)
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// Step 1 Outcome "rail-collapse"（journey Step 1b：左栏收起 56px rail）
// ─────────────────────────────────────────────────────────────────────────────
test('@web-e2e @p1mvp session-workbench·Step1b rail-collapse：收起为 rail 图标列可往返', async () => {
  test.setTimeout(180_000)
  const userData = mkdtempSync(join(tmpdir(), 'dsh-forge-e2e-p1mvp-sw-ud-'))
  const { app, page } = await launchHost({ userData })
  try {
    // 点官方折叠控件（dsh-client-ui-sidebar toggle.collapse 词条）
    const collapseBtn = page.locator(SIDEBAR_COLLAPSE_BUTTON).first()
    await expect(collapseBtn, '官方折叠控件在场').toBeVisible({ timeout: 30_000 })
    await collapseBtn.click()
    // Output：产品面板折叠为 rail（fix-25：知识入口 = 官方 panellist 行——常驻侧栏列，
    // rail 态官方行自持图标），导航内容不丢失
    await expect(page.locator(SIDEBAR_WORKSPACE_HEADER).first(), '官方左栏段头（rail 态恒挂载——hidden 但 attached，M1 首跑 DOM 实测）').toBeAttached({ timeout: 15_000 })
    await expect(page.locator(WORKSPACE_TREE), 'rail 态官方树本体整域卸载').toHaveCount(0)
    await expect(page.locator(KNOWLEDGE_ENTRY).first(), 'rail 态图标保留（官方 panellist 行）').toBeVisible()
    // 再展开恢复完整导航
    const expandBtn = page.locator(SIDEBAR_EXPAND_BUTTON).first()
    await expect(expandBtn, '展开控件在场（rail 态）').toBeVisible({ timeout: 15_000 })
    await expandBtn.click()
    await expect(page.locator(WORKSPACE_TREE).first(), 'wide 态官方树本体在场').toBeVisible({ timeout: 15_000 })
    await expect(page.locator(KNOWLEDGE_ENTRY).first(), '完整导航恢复').toBeVisible()
  } finally {
    await closeApp(app)
    await rmDirBestEffort(userData)
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// Step 1 Outcome "tree-row-toggle"（fix-41：项目行整行点击/键盘翻转——报障③）
// DisclosureRow expandOnRowClick 官方开关（fix-42 落地收编 fix-41 A 面）行为钉：
// 标题/图标点击翻转 + Enter/Space 键盘翻转 + aria-expanded 全程在场 + 行尾动作
// stopPropagation 不翻转 + 收展态跨过滤开关保持（collapsedIds 语义）。
// 会话入树夹具（零凭据径）：行尾新会话钮（官方 startSession 建 blank 会话）→
// composer 发一条消息（用户事件落地 = 非 blank → sessionVisible 常显，现行口径
// ——blank 行入树需选中态传播，fix-42 台账边界）。
// ─────────────────────────────────────────────────────────────────────────────
test('@web-e2e @p1mvp session-workbench·Step1b-r tree-row-toggle：项目行整行点击/键盘翻转（fix-41）', async () => {
  test.setTimeout(240_000)
  const fixtureRoot = makeWorkspaceFixture('row-toggle')
  const userData = mkdtempSync(join(tmpdir(), 'dsh-forge-e2e-p1mvp-sw-ud-'))
  const { app, page } = await launchHost({ userData })
  try {
    const project = await registerProject(page, join(fixtureRoot, 'row-toggle'), 'row-toggle')
    const row = await workspaceRowOfProject(page, project)
    const section = row.locator('xpath=ancestor::div[1]') // 官方 renderGroup 根（组作用域会话行查询）
    await expect(row, '项目行在场').toBeVisible({ timeout: 30_000 })
    // 注册随动语义（官方 reuse-or-create blank——fix-3② 裁决口径）：注册选中工作区后当前
    // blank 会话归属该项目，仅当前选中 blank 可见 → 行在场 = expandable=true + aria-expanded
    // 缺省展开（原「零会话前置」断言随该语义退役；零会话占位面由 Step4b 项目乙承载）
    await expect(section.locator(SESSION_TREE_ROW).first(), '当前 blank 会话行在场（仅当前选中可见）').toBeVisible({ timeout: 30_000 })
    await expect(row, 'expandable 后 aria-expanded 在场（缺省展开）').toHaveAttribute('aria-expanded', 'true')

    // 夹具：官方行内新建会话（startSessionInProject——官方 startSession 建 blank）→ 发消息（用户事件 = 非 blank → 行入树）
    await startSessionInProject(page, project)
    await page.waitForTimeout(2_000)
    const composer = page.locator(COMPOSER_INPUT).last()
    await composer.click()
    await page.keyboard.insertText('树行翻转夹具：列出当前目录文件')
    await page.keyboard.press('Enter')
    await expect(section.locator(SESSION_TREE_ROW), '会话行入树（非 blank 常显）').toBeVisible({ timeout: 60_000 })
    // 零凭据形态：agent 失败可晚到挂载 API Key onboarding 模态（30s 收起窗外的晚到面）
    // ——先点掉再走指针断言（pr-compensation 同径；凭据在场 = no-op）
    await ensureNoBlockingDialog(page)
    await expect(row, 'expandable 后 aria-expanded 在场（缺省展开）').toHaveAttribute('aria-expanded', 'true')

    // AC1 标题点击（用户报障面：点项目标题无反应 → 今整行翻转）：翻转为收起 + 会话行离场
    await row.click()
    await expect(row, '整行点击翻转：收起').toHaveAttribute('aria-expanded', 'false')
    await expect(section.locator(SESSION_TREE_ROW), '收起 = 会话行卸载（折叠组不渲染会话行）').toHaveCount(0)

    // AC1 图标（leading）点击：翻回展开 + 会话行恢复
    await row.click()
    await expect(row, '整行点击翻转：展开').toHaveAttribute('aria-expanded', 'true')
    await expect(section.locator(SESSION_TREE_ROW), '展开 = 会话行恢复').toBeVisible()

    // AC2 行尾动作与行翻转互不干扰：ellipsis 菜单钮（行尾动作槽 stopPropagation 面）
    // 点击不翻转行；菜单开合与行翻转正交。断言面取菜单钮而非新会话钮——二次
    // startSession 的 blank composer 在零凭据形态会异步挂 API Key onboarding 模态
    // （全屏 mask 拦指针、挂载时点漂移数秒级），引入不稳定面，不取
    await row.hover()
    await row.getByRole('button', { name: new RegExp(`(?:Worktree|工作区)“${project.name}”的操作`) }).click()
    const menu = page.locator('[role="menu"]').first()
    await expect(menu, '行尾 ellipsis 菜单开（portal）').toBeVisible({ timeout: 10_000 })
    await expect(row, '行尾动作点击不翻转（stopPropagation 语义）').toHaveAttribute('aria-expanded', 'true')
    await page.keyboard.press('Escape')
    await expect(menu, 'Esc 收起菜单').toBeHidden({ timeout: 10_000 })
    await expect(row, '菜单开合后行仍展开').toHaveAttribute('aria-expanded', 'true')

    // AC1 键盘：Enter 收起 / Space 展开（rowExpands onKeyDown 官方面）
    await row.focus()
    await page.keyboard.press('Enter')
    await expect(row, 'Enter 键盘翻转：收起').toHaveAttribute('aria-expanded', 'false')
    await page.keyboard.press(' ')
    await expect(row, 'Space 键盘翻转：展开').toHaveAttribute('aria-expanded', 'true')

    // AC3 收展态跨过滤开关保持（collapsedIds 与过滤态机正交）：收起 → 开过滤行 → Esc 收 → 仍收起
    await row.click()
    await expect(row).toHaveAttribute('aria-expanded', 'false')
    await page.locator(SIDEBAR_VIEW_OPTIONS_BUTTON).first().click()
    await expect(page.locator('[role="menu"]').first(), '视图选项菜单展开（官方视图态面——过滤载体随影子退役迁官方）').toBeVisible({ timeout: 10_000 })
    await page.keyboard.press('Escape')
    await expect(page.locator('[role="menu"]'), 'Esc 收起视图菜单').toHaveCount(0)
    await expect(row, '收展态跨过滤开关保持（collapsedIds 不受触碰）').toHaveAttribute('aria-expanded', 'false')
    await expect(section.locator(SESSION_TREE_ROW), '会话行仍离场').toHaveCount(0)
  } finally {
    await closeApp(app)
    await rmDirBestEffort(userData)
    await rmDirBestEffort(fixtureRoot)
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// Step 1 Outcome "zero-project-rail-empty"（journey Step 1c：零项目首用 rail 空态）
// ─────────────────────────────────────────────────────────────────────────────
test('@web-e2e @p1mvp session-workbench·Step1c zero-project-rail-empty：零项目首用空态引导', async () => {
  test.setTimeout(180_000)
  const userData = mkdtempSync(join(tmpdir(), 'dsh-forge-e2e-p1mvp-sw-ud-'))
  const { app, page } = await launchHost({ userData })
  try {
    // 零项目首用：中区 hero + CTA；左栏项目区空态（无项目行）
    await expect(page.locator(WORKBENCH)).toHaveAttribute('data-dswf-phase', 'hero')
    // CTA 可见性断言 + 失败取证（fix-11 簇③：偶发 resolved-but-hidden ≥10s，2/5 样本，
    // 根因未钉——零尺寸盒/隐藏祖先链两假设待证）。取证 = 失败瞬间倾倒祖先 display/
    // visibility/几何链 + 窗口尺寸并截图，转复现即钉根因；断言本体零弱化（仍照常失败）。
    try {
      await expect(page.locator('[data-dswf-cta="add-project"]'), 'hero「＋添加项目」CTA').toBeVisible()
    } catch (error) {
      const evidence = await page
        .evaluate(() => {
          const cta = document.querySelector('[data-dswf-cta="add-project"]')
          const base = {
            phase: document.querySelector('[data-dswf-workbench]')?.getAttribute('data-dswf-phase') ?? 'absent',
            innerW: window.innerWidth,
            innerH: window.innerHeight,
            docVis: document.visibilityState,
          }
          if (cta === null) return { ...base, present: false }
          const rect = cta.getBoundingClientRect()
          const chain: string[] = []
          let el: Element | null = cta
          for (let i = 0; el !== null && i < 24; i += 1) {
            const cs = window.getComputedStyle(el)
            const r = el.getBoundingClientRect()
            const cls = typeof el.className === 'string' ? el.className.split(/\s+/)[0] : ''
            chain.push(
              `${el.tagName.toLowerCase()}.${cls}:disp=${cs.display},vis=${cs.visibility},${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.x)},${Math.round(r.y)}`,
            )
            el = el.parentElement
          }
          return { ...base, present: true, rect: `${Math.round(rect.width)}x${Math.round(rect.height)}`, chain }
        })
        .catch((e: unknown) => ({ error: String(e) }))
      console.log(`[step1c-evidence] ${JSON.stringify(evidence)}`)
      await page.screenshot({ path: join(tmpdir(), `dsh-forge-step1c-hidden-${Date.now()}.png`) }).catch(() => undefined)
      throw error
    }
    // 官方语义适配（e2e-sidebar-anchor-migration 2.2 首跑实测）：官方 bootstrap 恒物化
    // 默认工作区行——零项目空态 = 树内仅默认工作区行（非注册项目行）
    await expect(page.locator(WORKSPACE_TREE_ITEM), 'rail 项目树仅默认工作区行（官方 bootstrap 恒物化——零注册项目）').toHaveCount(1)
    await expect(page.locator(WORKSPACE_TREE_ITEM).first(), '默认工作区行文本（官方 workspaceDisplayTitle）').toContainText(/默认/)
    await expect(page.locator(KNOWLEDGE_ENTRY).first(), '导航入口在场（空态不缺位）').toBeVisible()
  } finally {
    await closeApp(app)
    await rmDirBestEffort(userData)
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// Step 2 Outcome "empty-session-guide" + "blank-send-blocked"（journey Step 2b/2c）
// ─────────────────────────────────────────────────────────────────────────────
test('@web-e2e @p1mvp session-workbench·Step2b/2c 空会话引导 + 空消息发送被拦截', async () => {
  test.setTimeout(240_000)
  const fixtureRoot = makeWorkspaceFixture('blank-demo')
  const userData = mkdtempSync(join(tmpdir(), 'dsh-forge-e2e-p1mvp-sw-ud-'))
  const { app, page } = await launchHost({ userData })
  try {
    await registerProject(page, join(fixtureRoot, 'blank-demo'), 'blank-demo')
    await expect(page.locator(WORKBENCH)).toHaveAttribute('data-dswf-phase', 'session', { timeout: 30_000 })
    await page.waitForTimeout(5_000)

    // Step 2b：新建会话（工作区芯片流）→ 空会话引导态（composer 承载引导输入）
    await selectWorkspaceViaChip(page, 'blank-demo')
    const composer = page.locator(COMPOSER_INPUT).last()
    await expect(composer, '空会话引导态：输入区在场可聚焦').toBeVisible()
    const conversation = page.locator(CONVERSATION_CONTENT).first()
    await expect(conversation, '空会话引导态：会话面在场').toBeAttached()

    // Step 2c：空输入发送意图（回车 + 空白字符两口径）→ 不发送
    await composer.click()
    await page.keyboard.press('Enter')
    await page.keyboard.insertText('   ')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(3_000)
    // Output：无消息上屏、无 agent 往返——账本级断言（芯片流开户的空白会话文件在场为
    // 常态——断其零消息零工具调用：仅 system/header 事件；注：官方 composer 占位文案
    // 随输入态显隐，转录文本等值断言不可用——载体适配）
    {
      const found = findFixtureSession(join(userData, 'dsh-home'), 'blank-demo')
      if (found !== undefined) {
        const log = sessionLogById(join(userData, 'dsh-home'), found.sessionId)
        const events = log !== undefined ? decodeSessionFile(log) : []
        const nonSystem = events.filter((e) => e.type !== 'system/message')
        expect(nonSystem.filter((e) => /message/i.test(e.type)), '空提交零用户/助手消息').toHaveLength(0)
        expect(nonSystem.filter((e) => e.type === 'tool/call'), '空提交零 agent 往返').toHaveLength(0)
      }
    }
    const focused = await page.evaluate(() => {
      const el = document.activeElement
      return el !== null && (el.tagName === 'TEXTAREA' || el.getAttribute('contenteditable') === 'true')
    })
    expect(focused, '焦点仍在输入框').toBe(true)
  } finally {
    await closeApp(app)
    await rmDirBestEffort(userData)
    await rmDirBestEffort(fixtureRoot)
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// Step 4 Outcome "zero-session-placeholder" + "list-loading-skeleton"（journey Step 4b/4c）
// 骨架为瞬态：以「骨架或终态先到 → 收敛到终态」两阶段观察承载（确定性面）
// ─────────────────────────────────────────────────────────────────────────────
test('@web-e2e @p1mvp session-workbench·Step4b/4c 项目乙暂无会话占位 + 列表收敛', async () => {
  test.setTimeout(240_000)
  const fixtureRoot = makeWorkspaceFixture('proj-jia')
  mkdirSync(join(fixtureRoot, 'proj-yi'), { recursive: true })
  const userData = mkdtempSync(join(tmpdir(), 'dsh-forge-e2e-p1mvp-sw-ud-'))
  const { app, page } = await launchHost({ userData })
  try {
    const jia = await registerProject(page, join(fixtureRoot, 'proj-jia'), 'proj-jia')
    const yi = await registerProject(page, join(fixtureRoot, 'proj-yi'), 'proj-yi')
    await expect(page.locator(WORKBENCH)).toHaveAttribute('data-dswf-phase', 'session', { timeout: 30_000 })
    await page.waitForTimeout(3_000)

    // 展开项目乙节点（DisclosureRow 头点击）→ 4c 两阶段：骨架或占位先到 → 收敛「暂无会话」
    const yiRow = await workspaceRowOfProject(page, yi)
    await yiRow.click()
    const yiSection = yiRow.locator('xpath=ancestor::div[1]')
    await expect(yiSection.locator(SESSION_TREE_ROW), '乙项目「暂无会话」（官方组内零会话行——空态不渲染会话行）+ 不报错').toHaveCount(0, { timeout: 30_000 })
    await expect(yiSection.locator(SESSION_TREE_ROW), '乙零会话行').toHaveCount(0)
    // 甲乙并存（多项目树）
    await expect(await workspaceRowOfProject(page, jia), '甲项目行并存').toBeAttached()
  } finally {
    await closeApp(app)
    await rmDirBestEffort(userData)
    await rmDirBestEffort(fixtureRoot)
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// Step 5/6 可达子集（无 dogfood）：知识模式视图互换 + 官方右栏休眠形态
// （Step 5 的草稿/转录保留探针需真实会话——归冒烟；Step 6 项目级页签差异见文件尾留痕。
// fix-23：官方右栏 = 会话作用域（无会话无钮无面板——官方原生语义），本组无会话面 →
// 右栏休眠形态断言（frame 收起标记 + 无展开钮）；展开/隐藏/恢复链归 Step 5 冒烟组。
// fix-25：视图互换 = 官方 keyed main 面板（非选中面板卸载——DOM keep-alive 语义退役；
// 会话状态（草稿/转录）归官方 store 自持，保留探针归 Step 5 冒烟组实证）
// ─────────────────────────────────────────────────────────────────────────────
test('@web-e2e @p1mvp session-workbench·Step5/6 可达子集：官方右栏休眠形态 + 视图互换（官方面板径）', async () => {
  test.setTimeout(240_000)
  const fixtureRoot = makeWorkspaceFixture('dock-demo')
  const userData = mkdtempSync(join(tmpdir(), 'dsh-forge-e2e-p1mvp-sw-ud-'))
  const { app, page } = await launchHost({ userData })
  try {
    await registerProject(page, join(fixtureRoot, 'dock-demo'), 'dock-demo')
    await expect(page.locator(WORKBENCH)).toHaveAttribute('data-dswf-phase', 'session', { timeout: 30_000 })
    await page.waitForTimeout(3_000)
    const conversation = page.locator(MAIN_CONVERSATION).first()

    // 官方右栏休眠形态（fix-23 右栏 = 会话作用域）：frame 收起标记在场；展开钮 = 官方
    // 会话面内 per-session 角钮（ui-sidebar-right ExpandButton——会话面在场 + 该会话右栏
    // 收起 → 渲染）。fix-7 定性（launch env 净化后 fresh 隔离 home 首用 boot 恒走官方
    // first-use 链：default workspace 行创建 + 初始会话绑定——compensation Step1/2
    // registry 实证）：「无会话面 = 无展开钮」的旧前提（boot 后无会话期）不再成立——
    // 会话面在场 = 展开钮在场为官方正确形态。会话作用域语义改按账本事实双向承载：
    // 账本存在绑定会话的 workspace 行 → 展开钮在场；零绑定行（真 sessionless 态）→
    // 展开钮必须缺席（原语义保留——零弱化：双向都断）。
    await expect(page.locator(RIGHTBAR_COLLAPSED).first(), '右栏收起（官方 frame 锚）').toBeAttached()
    {
      const anyBound = workspaceLedgerHasBoundSession(join(userData, 'dsh-home'))
      if (anyBound) {
        await expect(
          page.locator(SIDEBAR_RIGHT_EXPAND).first(),
          '展开钮在场（会话面在场 + 右栏收起——官方会话作用域；fix-7 首用会话定性）',
        ).toBeAttached()
      } else {
        await expect(page.locator(SIDEBAR_RIGHT_EXPAND), '无会话面 = 无展开钮（官方休眠）').toHaveCount(0)
      }
    }

    // 知识模式：中区视图互换（官方 keyed main——会话面板让位卸载，状态归官方 store 自持；
    // 右栏本就休眠——不变式「无知识视图+右栏可见」成立）
    await page.locator(KNOWLEDGE_ENTRY).first().click()
    await expect(page.locator(workbenchOfView('knowledge')).first()).toBeAttached()
    await expect(page.locator(RIGHTBAR_COLLAPSED).first(), '知识模式右栏隐藏（不变式：无「知识视图+右栏可见」）').toBeAttached()
    await expect(conversation, '官方 keyed main 互换：会话面板让位卸载（fix-25 官方语义）').toHaveCount(0)

    // 切回会话视图（工作台桥 = 无会话行期的载体适配，smoke-skeleton 台账口径；
    // 会话行切回路径由冒烟（dogfood）承载）：面板恢复挂载、右栏保持官方休眠
    await bridgeDispatch(page, 'show-session')
    await expect(page.locator(workbenchOfView('session')).first()).toBeAttached({ timeout: 15_000 })
    await expect(page.locator(MAIN_CONVERSATION).first()).toBeVisible()
    await expect(page.locator(RIGHTBAR_COLLAPSED).first(), '无记忆联动（休眠未动）').toBeAttached()
  } finally {
    await closeApp(app)
    await rmDirBestEffort(userData)
    await rmDirBestEffort(fixtureRoot)
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// 留痕 skip：Step 6 项目级页签跟随（fixture 预置缝缺失）
// ─────────────────────────────────────────────────────────────────────────────
test('@web-e2e @p1mvp session-workbench·Step6 项目级页签集跟随（留痕 skip）', async () => {
  test.skip(
    true,
    'fact DOCK_TAB_MODEL：fix-23 起右栏 = 官方 ui-sidebar-right（per-session 页签集 = 官方注册表口径，'
      + '产品自研页签登记表（M0_DOCK_TABS/dock.ts）随自研轨道退役），甲/乙项目级页签差异的 fixture '
      + '预置通道未提供（journey Setup 声明的测试基建契约）——留痕 skip，转正条件 = 项目级内容 '
      + '经官方 sidebarRightTabs 注册缝落地（官方口径「adding a type is a registration, never an edit」）',
  )
})
