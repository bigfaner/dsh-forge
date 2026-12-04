// 任务 1.5 e2e 自证（Playwright _electron，S2 spike 实跑判定）：
//  AC1+AC2 自有壳 dist 于 dsh-forge://app/ 载入；宿关注入的官方 ui-* bundle 于壳内渲染
//    （官方 ui-theme 令牌样式入页 + 官方 sidebar 组件可见）
//  AC3 carrier 承载 dsh 面 RPC 往返（__DSH_TRANSPORT__ 就位 + 连接层 /api 通道一往返）
//  掌舵链自证：产品 client 插件入图激活（__DSH_FORGE_CLIENT__ 标记 = Loader 激活证据）
//  【重建（sidebar-official-workspace-browser/14）】官方 WorkspaceBrowser 直渲左栏（产品影子
//  退役）——B1/B3/零残留三断言全改官方面，产品侧栏退役锚（SIDEBAR_ANY 族）零消费：
//   B1 区锚在场：官方 sidebar.workspaces 槽渲染点 + [data-sidebar-workspace-header]
//     / [data-sidebar-list-area]（WorkspaceBrowser JSX 锚，官方 ui-workspace bundle 内正本）；
//   渲染树零残留：整页 DOM 扫 .dswf-sidebar- 前缀 class，白名单 = 品牌件
//     .dswf-sidebar-brand-mark / .dswf-sidebar-brand-name（壳侧 ForgeBrand 在役件）；
//   B3 添加入口激活：段头「+」按钮在场可点（directoryFlowAvailable = directoryFlow 洞
//     entries>0 驱动——入口激活只在真实装配可观察）→ 点击打开缝组件 Modal（.dswf-ap
//     product 锚承载 AddProjectFlow）。
//  【增补（sidebar-official-workspace-browser/16）】官方能力走查断言（test-strategy §4
//  web-shell 行③「能力走查」）：groupBy 切换菜单可开且含「按目录树」（zh-CN 语言包覆盖
//  groupBy.workspaceTree 后文案）、workspace 行菜单含「重命名」（官方 t('rename')，zh-CN
//  不覆盖、两形态同词）、会话行族「置顶会话/归档会话」（官方快捷钮——非 blank 会话才渲染，
//  首轮建档物化见用例内注记）、Cmd/Ctrl+O 打开添加项目 Modal（官方 workspace.add 快捷键 →
//  directoryFlow 洞 → 产品缝 Modal 为后效锚）、拖拽排序可触发（列表序变化为后效）。
//  全部官方锚 + 可观察结果断言，零视觉坐标断言。
//  【改写（sidebar-official-followups/7）】添加入口两段（B3 / Ctrl+O）按 browse 形态断言：
//   e2e 宿主 launch 缺省 directoryPickerOff=true（launch.ts，无 preload 桥）——remoteAccess
//   门下恒落 browse 径，Modal 相位恒为 browser（native-pick 相位不可达于本宿主——「pick
//   在途 Modal 未挂载」与「pick 确被调用」归单测 nativePicker 桩与 Desktop 实机取证）；
//   Esc 取消零写入经 forge:projects/list 前后快照校验（projects 台账零新增）。
// 隔离：独立 userData（e2e 单实例纪律，沿 host-boot.spec）。
// 载体面（launch/close/端口）经 e2e/support（fix-37 支撑层——端口走分配器，closeApp 全员强制）。
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect, type Locator, type Page } from '@playwright/test'
import { closeApp, launchElectron } from '../support/launch.js'
import { dismissOnboardingModals } from '../support/modals.js'
import { forgeInvoke, registerProject } from '../support/rpc.js'
import {
  addProjectPhase,
  COMPOSER_INPUT,
  KNOWLEDGE_ENTRY,
  NAV_SHELL,
  SESSION_TREE_ROW,
  SIDEBAR_LIST_AREA,
  SIDEBAR_WORKSPACE_HEADER,
  SIDEBAR_WORKSPACES_SLOT,
  WORKSPACE_TREE_ITEM,
} from '../support/anchors.js'

/** 段头「+」按钮可访问名（环境形态分支：zh-CN 覆盖包在场 = 「添加项目」，fallback 官方 zh
 *  = 「添加工作区」——两形态语义同一动作，取 /添加/ 相交面；haveText 不适用 aria-label）。 */
const ADD_BUTTON_NAME = /添加/

/** 默认工作区行名（环境形态分支：Goal 1 wrap 命中创建期调用 = 「默认项目」；创建先于
 *  wrap apply 的 userData = 官方 zh fallback「默认工作区」——两形态语义同一行，取相交面）。 */
const DEFAULT_ROW_NAME = /默认(?:项目|工作区)/

/** projects 台账快照（Esc 取消零写入断言面——forgeInvoke list 正门） */
function projectsSnapshot(page: Page): Promise<readonly { id: string }[]> {
  return forgeInvoke<readonly { id: string }[]>(page, 'forge:projects/list')
}

test('AC1–AC3 dev 形态：自有壳载入 + 官方 ui-* 渲染 + carrier RPC 往返 + 产品插件掌舵激活', async () => {
  test.setTimeout(180_000)
  const userData = mkdtempSync(join(tmpdir(), 'dsh-forge-e2e-shell-'))
  const app = await launchElectron({
    env: {
      DSH_FORGE_DEV_PROFILE: 'dev',
      DSH_FORGE_USER_DATA: userData,
    },
  })
  try {
    const page = await app.firstWindow()
    // 自有壳（非官方 webserver 前端）：自定义 scheme 载入 + 就绪门预建
    await page.waitForFunction(() => (globalThis as { __DSH_BOOT_READY__?: unknown }).__DSH_BOOT_READY__ !== undefined, undefined, { timeout: 60_000 })
    // AC2 前置链：注入表生效（门放行）→ 模块系统 live → 官方组合 + 产品插件激活（掌舵链）
    await page.waitForFunction(() => {
      const g = globalThis as { __ModuleLoader__?: { mode: string }; __DSH_FORGE_CLIENT__?: unknown }
      return g.__ModuleLoader__?.mode === 'live' && g.__DSH_FORGE_CLIENT__ !== undefined
    }, undefined, { timeout: 90_000 })

    // AC2a 官方 ui-theme 激活（令牌样式入页 = 官方 client bundle 于壳内生效的 DOM 证据）
    const themeSheets = await page.evaluate(() =>
      document.querySelectorAll('style[data-plugin="@deepseek-ai/dsh-client-ui-theme"]').length)
    expect(themeSheets).toBeGreaterThan(0)

    // AC2b 官方组件可见：ui-sidebar 面板导航（官方布局渲染进 #root）
    await expect(page.locator(NAV_SHELL).first()).toBeVisible({ timeout: 30_000 })

    // AC3 carrier 就位（G1 第 2 项：ownsHost + streamBaseUrl = 已认证 web 面 origin）
    const carrier = await page.evaluate(() =>
      (globalThis as { __DSH_TRANSPORT__?: { ownsHost: boolean; streamBaseUrl: string } }).__DSH_TRANSPORT__)
    expect(carrier?.ownsHost).toBe(true)
    expect(carrier?.streamBaseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)

    // AC3 一条 dsh 自有面调用往返：连接层 /api 通道（文档相对路由 → 壳 scheme → Host 转发 + cookie）
    const rpc = await page.evaluate(async () => {
      const response = await fetch('api/session/list', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'client-request', rpcId: crypto.randomUUID(), method: 'session/list', payload: { args: { _request: {} } } }),
      })
      const body = (await response.json()) as { type?: string; rpcId?: string; result?: { ok?: boolean; value?: { items?: unknown[] } } }
      return { status: response.status, type: body.type, ok: body.result?.ok, items: body.result?.value?.items }
    })
    expect(rpc.status).toBe(200)
    expect(rpc.type).toBe('server-response')
    expect(rpc.ok).toBe(true)
    expect(Array.isArray(rpc.items)).toBe(true)

    // 知识库入口 = 官方 panellist 行（fix-25：产品 nav 行迁官方 PanelRow）
    await expect(page.locator(KNOWLEDGE_ENTRY).first()).toBeVisible({ timeout: 30_000 })

    // ── B1 官方 WorkspaceBrowser 直渲区锚在场（sidebar.workspaces 槽渲染点 + 段头 + 列表 seat；
    //    产品影子退役后官方 priority 0 直渲胜出——已退役影子面板零消费） ──
    await expect(page.locator(SIDEBAR_WORKSPACES_SLOT).first(), '官方 sidebar.workspaces 槽渲染点在场')
      .toBeAttached({ timeout: 30_000 })
    await expect(page.locator(SIDEBAR_WORKSPACE_HEADER).first(), '官方 workspace 段头在场（B1 直渲区锚）')
      .toBeAttached({ timeout: 30_000 })
    await expect(page.locator(SIDEBAR_LIST_AREA).first(), '官方列表 seat 在场（B1 直渲区锚）')
      .toBeVisible({ timeout: 30_000 })

    // ── 渲染树零残留：整页 DOM 无 .dswf-sidebar- 前缀 class（品牌件两 class 白名单——
    //    壳侧 ForgeBrand 在役件经 sidebar.brand 洞渲染；其余产品侧栏类全部随影子退役） ──
    const offenders = await page.evaluate(() => {
      const whitelist = new Set(['dswf-sidebar-brand-mark', 'dswf-sidebar-brand-name'])
      const found = new Set<string>()
      for (const el of Array.from(document.querySelectorAll('*'))) {
        for (const cls of Array.from(el.classList)) {
          if (cls.startsWith('dswf-sidebar-') && !whitelist.has(cls)) found.add(cls)
        }
      }
      return Array.from(found)
    })
    expect(offenders, '左栏渲染树零残留（.dswf-sidebar- 前缀 class 仅品牌件白名单两员）').toEqual([])

    // ── B3 添加入口激活：「+」按钮在场可点（directoryFlow 洞有产品条目才渲染——官方
    //    WorkspaceBrowser header 条件渲染）→ 点击打开缝组件 Modal，断言落 browse 形态
    //    （.dswf-ap[data-dswf-ap="browser"]）+ Esc 取消零写入。入口激活只在真实装配可观察：
    //    单测只能断言注册参数，此断言 = 装配链端到端证据。 ──
    // 首用 userData 挂官方 onboarding Modal「开始使用」（探针定谳：晚挂载——段头出现数秒后才
    //  入树，mask 恒拦指针）：canonical 收口（就绪锚 + 晚挂载观测窗单源）后再交互
    await dismissOnboardingModals(page)
    const header = page.locator(SIDEBAR_WORKSPACE_HEADER).first()
    const addButton = header.getByRole('button', { name: ADD_BUTTON_NAME })
    await expect(addButton, '段头「+」按钮在场（directoryFlowAvailable 驱动——B3 激活前提）')
      .toHaveCount(1, { timeout: 30_000 })
    await expect(addButton, '「+」按钮可点（enabled）').toBeEnabled()
    await addButton.click()
    // browse 形态断言：本宿主（无桥 + directoryPickerOff 缺省）remoteAccess 门下恒落 browse
    // 径——Modal 相位恒 browser，native-pick 相位不可达（「pick 在途 Modal 未挂载」归单测
    // nativePicker 桩与 Desktop 实机取证，不在此宿主断言）。
    const seamModal = page.locator(addProjectPhase('browser'))
    await expect(seamModal, '缝组件 Modal 打开且落 browse 形态（.dswf-ap[data-dswf-ap="browser"]——remoteAccess 门下 browse 回退）')
      .toBeVisible({ timeout: 15_000 })
    // 取消零写入基线：Modal 打开在途的 projects 台账快照（ forgeInvoke list 正门）
    const projectsBefore = await projectsSnapshot(page)
    // 收口：Esc 关断 Modal（官方 Modal 缝——非 busy 期 Esc = 取消语义），零残留
    await page.keyboard.press('Escape')
    await expect(seamModal, 'Esc 关断后 Modal 退场（取消语义，无残留）').toBeHidden({ timeout: 15_000 })
    const projectsAfter = await projectsSnapshot(page)
    expect(projectsAfter.map((p) => p.id), 'Esc 取消零写入：projects 台账零新增（id 集与打开前逐项一致）')
      .toEqual(projectsBefore.map((p) => p.id))
    await expect(page.locator(SIDEBAR_LIST_AREA).first(), '关断后官方列表 seat 仍在（壳未受损）').toBeVisible()
  } finally {
    await closeApp(app)
    rmSync(userData, { recursive: true, force: true })
  }
})

// ═══════════════════ 官方能力走查（sidebar-official-workspace-browser/16） ═══════════════════
// 官方锚核销 = 官方检出 packages/client/ui-workspace/src/client 逐字：
//   ViewOptionsMenu 触发钮 aria = viewOptions.label「视图选项」（zh-CN 不覆盖，两形态同词）；
//   菜单行 = button[role="menuitem"]（官方 Menu portal 于 document.body）；
//   覆盖键 groupBy.workspaceTree = 「按目录树」（zh-cn.ts 覆盖字典逐字）；
//   workspace 行操作钮 aria = actions.workspace.aria「{Worktree|工作区}“{name}”的操作」
//     （zh-CN 覆盖 actions.workspace.aria——环境形态分支，两候选互斥取其一）；
//   菜单项「重命名」= t('rename')（zh-CN 不覆盖，两形态同词）；
//   会话行族快捷钮 aria = menu.pinSession「置顶会话」/ menu.archiveSession「归档会话」
//     （zh-CN 不覆盖，两形态同词；非 blank 会话行才渲染——首轮建档物化见用例内注记）；
//   拖拽：行 onDragStart 置 DataTransfer + 组 section onDragOver/onDrop 提交
//     insertWorkspaceBefore——列表序变化为可观察后效（官方 commitWorkspaceDrag 语义：
//     anchor = 目标行 before 半取目标 id；source 恰在 anchor 前 = 恒等序零提交）。

/** 官方 workspace 树行语义择行（hasText 行名——文案锚，不锁 key 编码格式；tri-state 同律） */
function rowByName(tree: Locator, name: string): Locator {
  return tree.locator(WORKSPACE_TREE_ITEM, { hasText: name })
}

/** 行尾操作菜单钮可访问名（环境形态分支：zh-CN 覆盖包 Worktree 语境 | fallback 官方 zh
 *  工作区语境——两形态语义同一动作，单环境恒只命中其一） */
const ROW_MENU_NAME = (name: string): RegExp => new RegExp(`(?:Worktree|工作区)“${name}”的操作`)

/** 官方 workspace 行序读取（data-row-key 序——拖拽后效的可观察面） */
function workspaceRowOrder(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-row-key^="workspace:"]'))
      .map((el) => el.getAttribute('data-row-key') ?? ''))
}

test('AC4 官方能力走查：groupBy 菜单「按目录树」/ 行菜单重命名·置顶·归档 / Cmd+O / 拖拽排序', async () => {
  test.setTimeout(300_000)
  const userData = mkdtempSync(join(tmpdir(), 'dsh-forge-e2e-shell-cap-ud-'))
  const wsRoot = mkdtempSync(join(tmpdir(), 'dsh-forge-e2e-shell-cap-ws-'))
  const dirA = join(wsRoot, 'cap-乙')
  const dirB = join(wsRoot, 'cap-丙')
  mkdirSync(dirA, { recursive: true })
  mkdirSync(dirB, { recursive: true })
  const app = await launchElectron({
    env: {
      DSH_FORGE_DEV_PROFILE: 'dev',
      DSH_FORGE_USER_DATA: userData,
    },
  })
  try {
    const page = await app.firstWindow()
    await page.waitForFunction(() => (globalThis as { __DSH_BOOT_READY__?: unknown }).__DSH_BOOT_READY__ !== undefined, undefined, { timeout: 60_000 })
    await page.waitForFunction(() => {
      const g = globalThis as { __ModuleLoader__?: { mode: string }; __DSH_FORGE_CLIENT__?: unknown }
      return g.__ModuleLoader__?.mode === 'live' && g.__DSH_FORGE_CLIENT__ !== undefined
    }, undefined, { timeout: 90_000 })
    await expect(page.locator(SIDEBAR_WORKSPACE_HEADER).first()).toBeAttached({ timeout: 30_000 })
    await dismissOnboardingModals(page)
    const tree = page.locator(`${SIDEBAR_LIST_AREA} [role="tree"]`)

    // ① groupBy 切换菜单可开且含「按目录树」（zh-CN 语言包覆盖键——Goal 3 覆盖链端到端证据）
    const header = page.locator(SIDEBAR_WORKSPACE_HEADER).first()
    const viewOptions = header.getByRole('button', { name: '视图选项' })
    await expect(viewOptions, '段头视图选项钮在场（官方 ViewOptionsMenu 触发锚）').toHaveCount(1, { timeout: 30_000 })
    await viewOptions.click()
    const groupMenu = page.locator('[role="menu"]').first()
    await expect(groupMenu, 'groupBy 菜单打开').toBeVisible({ timeout: 15_000 })
    await expect(groupMenu.getByRole('menuitem', { name: '按目录树' }),
      '菜单含「按目录树」项恰一枚（groupBy.workspaceTree 覆盖文案——语义择行唯一）')
      .toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(groupMenu, 'Esc 收起 groupBy 菜单').toBeHidden({ timeout: 15_000 })

    // 两个工作区就位（RPC 注册正门——tri-state 同径；官方行在官方列表收敛后走查）
    await registerProject(page, dirA, 'cap-乙')
    await registerProject(page, dirB, 'cap-丙')
    const rowA = rowByName(tree, 'cap-乙')
    const rowB = rowByName(tree, 'cap-丙')
    await expect(rowA, 'workspace 行 cap-乙 在场').toBeVisible({ timeout: 30_000 })
    await expect(rowB, 'workspace 行 cap-丙 在场').toBeVisible({ timeout: 30_000 })

    // ② workspace 行菜单含「重命名」（官方 contextMenu.button → 菜单 portal）
    await rowA.hover()
    const menuButton = rowA.getByRole('button', { name: ROW_MENU_NAME('cap-乙') })
    await expect(menuButton, '行尾操作菜单钮在场（官方 hover 动作带）').toHaveCount(1, { timeout: 15_000 })
    await menuButton.click()
    const rowMenu = page.locator('[role="menu"]').first()
    await expect(rowMenu, 'workspace 行菜单打开').toBeVisible({ timeout: 15_000 })
    await expect(rowMenu.getByRole('menuitem', { name: '重命名' }),
      '行菜单含「重命名」项恰一枚（语义择行唯一）').toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(rowMenu, 'Esc 收起行菜单').toBeHidden({ timeout: 15_000 })

    // ③ 会话行族「置顶/归档」（官方置顶/归档快捷钮只在非 blank 会话行渲染——ui-workspace
    //    Rows.tsx !row.blank 门）：新建会话后经 composer 发首轮物化非 blank 会话（e2e 零凭据
    //    Hard Rule：模型调用失败不影响会话建档——launch.ts 头注同口径），再走完整走查：
    //    置顶 → 钮 aria 翻转为「取消置顶」后效 + 归档钮在场
    const rowNewSession = rowA.getByRole('button', { name: `在“cap-乙”中新建会话` })
    if ((await rowNewSession.count()) === 0) await rowA.hover()
    await rowNewSession.click()
    const sessionRow = rowA.locator('xpath=ancestor::div[1]').locator(SESSION_TREE_ROW).first()
    await expect(sessionRow, '新会话行在组内在场').toBeVisible({ timeout: 30_000 })
    const composer = page.locator(COMPOSER_INPUT).last()
    await expect(composer, '官方会话面 composer 在场（首轮发射宿主）').toBeVisible({ timeout: 30_000 })
    await composer.fill('e2e 能力走查首轮')
    await composer.press('Enter')
    const nonBlankRow = tree.locator(SESSION_TREE_ROW).filter({ hasNotText: '新会话' }).first()
    await expect(nonBlankRow, '首轮建档后非 blank 会话行在场（标题随首轮更新）')
      .toBeVisible({ timeout: 60_000 })
    await nonBlankRow.hover()
    const pinButton = nonBlankRow.getByRole('button', { name: '置顶会话' })
    const archiveButton = nonBlankRow.getByRole('button', { name: '归档会话' })
    await expect(pinButton, '会话行「置顶会话」快捷钮在场').toHaveCount(1, { timeout: 15_000 })
    await expect(archiveButton, '会话行「归档会话」快捷钮在场').toHaveCount(1)
    await pinButton.click()
    await expect(nonBlankRow.getByRole('button', { name: '取消置顶' }),
      '置顶后效：钮 aria 翻转为「取消置顶」（置顶语义端到端）').toHaveCount(1, { timeout: 15_000 })

    // ④ Cmd/Ctrl+O 打开工作区添加流（官方 workspace.add 快捷键 → directoryFlow 洞 →
    //    产品缝 Modal 为后效锚——入口激活只在真实装配可观察）。
    //    chord 环境形态分支（探针定谳 16/001-walkthrough/probe-ctrlO3.txt）：本宿主形态
    //    active defaults = web 族（web:windows = primary+alt），desktop:windows 的 Ctrl+O 在此
    //    形态无绑定——两 chord 均官方 workspace.add defaults 原值，按实测形态取命中者
    //    （desktop 形态命中 Control+O、本形态命中 Control+Alt+O），非断言稀释。
    //    打开按 browse 形态断言（同 B3——本宿主无桥 + directoryPickerOff 缺省恒落 browse 径），
    //    Esc 取消零写入经 forge:projects/list 前后快照校验（cap-乙/丙 两行零新增）。
    const seamModal = page.locator(addProjectPhase('browser'))
    const projectsBefore = await projectsSnapshot(page)
    await page.keyboard.press('Control+O')
    let viaShortcut = await seamModal.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true).catch(() => false)
    if (!viaShortcut) {
      await page.keyboard.press('Control+Alt+O')
      viaShortcut = await seamModal.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true).catch(() => false)
    }
    await expect(seamModal, 'Cmd/Ctrl(+Alt)+O 打开添加项目 Modal 且落 browse 形态（官方 workspace.add 快捷键 → 产品 directoryFlow 缝激活后效）')
      .toBeVisible({ timeout: 15_000 })
    await page.keyboard.press('Escape')
    await expect(seamModal, 'Esc 关断后 Modal 退场（取消语义，无残留）').toBeHidden({ timeout: 15_000 })
    const projectsAfter = await projectsSnapshot(page)
    expect(projectsAfter.map((p) => p.id), 'Esc 取消零写入：projects 台账零新增（id 集与打开前逐项一致）')
      .toEqual(projectsBefore.map((p) => p.id))

    // ⑤ 拖拽排序可触发（列表序变化为后效——成员集不变、仅序变化）。
    //    源 = 默认项目、目标 = cap-乙（before 半）：官方 commitWorkspaceDrag 在「source 恰在
    //    anchor 前」时零提交（恒等序）——探针证伪「乙→默认项目 before」恰为该恒等形；
    //    默认项目在末位、乙在其前，此对恒非恒等序，必产生真实插入。
    const before = await workspaceRowOrder(page)
    expect(before.length, '拖拽前置：≥2 个 workspace 行').toBeGreaterThanOrEqual(2)
    // Playwright dragTo（真鼠标驱动 HTML5 dnd——手动 DragEvent 派发落 drop 后 insert 不达，
    //    探针 16/001-walkthrough/probe-drag*.txt 证伪；dragTo 走 CDP 拖拽指令全链等价真机）
    //    落点 targetPosition 贴目标行上缘 = before 半（官方 workspaceGroupHalf 按 clientY 对
    //    组 section 半分）；源 = 默认项目、目标 = cap-乙——官方 commitWorkspaceDrag 在 source
    //    恰在 anchor 前时零提交（恒等序），此对恒非恒等序。
    await tree.locator(WORKSPACE_TREE_ITEM, { hasText: DEFAULT_ROW_NAME }).dragTo(rowByName(tree, 'cap-乙'), { targetPosition: { x: 40, y: 4 } })
    await expect
      .poll(async () => workspaceRowOrder(page), { timeout: 30_000, message: '拖拽排序后效：行序变化' })
      .not.toEqual(before)
    const after = await workspaceRowOrder(page)
    expect([...after].sort(), '拖拽成员集不变（零增删，仅序变化）').toEqual([...before].sort())
  } finally {
    await closeApp(app)
    rmSync(userData, { recursive: true, force: true })
    rmSync(wsRoot, { recursive: true, force: true })
  }
})
