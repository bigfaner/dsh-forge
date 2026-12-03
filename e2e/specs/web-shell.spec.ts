// 任务 1.5 e2e 自证（Playwright _electron，S2 spike 实跑判定）：
//  AC1+AC2 自有壳 dist 于 dsh-forge://app/ 载入；宿关注入的官方 ui-* bundle 于壳内渲染
//    （官方 ui-theme 令牌样式入页 + 官方 sidebar 组件可见）
//  AC3 carrier 承载 dsh 面 RPC 往返（__DSH_TRANSPORT__ 就位 + 连接层 /api 通道一往返）
//  掌舵链自证：产品 client 插件入图激活（__DSH_FORGE_CLIENT__ 标记 = Loader 激活证据）
//  【重建（sidebar-official-workspace-browser/14）】官方 WorkspaceBrowser 直渲左栏（产品影子
//  退役）——B1/B3/零残留三断言全改官方面，产品侧栏锚（SIDEBAR_ANY/data-dswf-sidebar*）零消费：
//   B1 区锚在场：官方 sidebar.workspaces 槽渲染点 + [data-sidebar-workspace-header]
//     / [data-sidebar-list-area]（WorkspaceBrowser JSX 锚，官方 ui-workspace bundle 内正本）；
//   渲染树零残留：整页 DOM 扫 .dswf-sidebar- 前缀 class，白名单 = 品牌件
//     .dswf-sidebar-brand-mark / .dswf-sidebar-brand-name（壳侧 ForgeBrand 在役件）；
//   B3 添加入口激活：段头「+」按钮在场可点（directoryFlowAvailable = directoryFlow 洞
//     entries>0 驱动——入口激活只在真实装配可观察）→ 点击打开缝组件 Modal（.dswf-ap
//     product 锚承载 AddProjectFlow）。
// 隔离：独立 userData（e2e 单实例纪律，沿 host-boot.spec）。
// 载体面（launch/close/端口）经 e2e/support（fix-37 支撑层——端口走分配器，closeApp 全员强制）。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import { closeApp, launchElectron } from '../support/launch.js'
import { dismissOnboardingModals } from '../support/modals.js'
import {
  AP_ANY,
  KNOWLEDGE_ENTRY,
  NAV_SHELL,
  SIDEBAR_LIST_AREA,
  SIDEBAR_WORKSPACE_HEADER,
  SIDEBAR_WORKSPACES_SLOT,
} from '../support/anchors.js'

/** 段头「+」按钮可访问名（环境形态分支：zh-CN 覆盖包在场 = 「添加项目」，fallback 官方 zh
 *  = 「添加工作区」——两形态语义同一动作，取 /添加/ 相交面；haveText 不适用 aria-label）。 */
const ADD_BUTTON_NAME = /添加/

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
    //    产品影子退役后官方 priority 0 直渲胜出——data-dswf-sidebar 影子面板零消费） ──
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
    //    WorkspaceBrowser header 条件渲染）→ 点击打开缝组件 Modal（产品 seam 锚 .dswf-ap）。
    //    入口激活只在真实装配可观察：单测只能断言注册参数，此断言 = 装配链端到端证据。 ──
    // 首用 userData 挂官方 onboarding Modal「开始使用」（探针定谳：晚挂载——段头出现数秒后才
    //  入树，mask 恒拦指针）：canonical 收口（就绪锚 + 晚挂载观测窗单源）后再交互
    await dismissOnboardingModals(page)
    const header = page.locator(SIDEBAR_WORKSPACE_HEADER).first()
    const addButton = header.getByRole('button', { name: ADD_BUTTON_NAME })
    await expect(addButton, '段头「+」按钮在场（directoryFlowAvailable 驱动——B3 激活前提）')
      .toHaveCount(1, { timeout: 30_000 })
    await expect(addButton, '「+」按钮可点（enabled）').toBeEnabled()
    await addButton.click()
    const seamModal = page.locator(AP_ANY).first()
    await expect(seamModal, '缝组件 Modal 打开（.dswf-ap 承载 AddProjectFlow——B3 激活后效）')
      .toBeVisible({ timeout: 15_000 })
    const phase = await seamModal.getAttribute('data-dswf-ap')
    expect(phase, 'Modal 处向导相位（browser|native-pick——两 picker 形态均合法）').toMatch(/^(browser|native-pick|repick)$/)
    // 收口：Esc 关断 Modal（官方 Modal 缝——非 busy 期 Esc = 取消语义），零残留
    await page.keyboard.press('Escape')
    await expect(seamModal, 'Esc 关断后 Modal 退场（取消语义，无残留）').toBeHidden({ timeout: 15_000 })
    await expect(page.locator(SIDEBAR_LIST_AREA).first(), '关断后官方列表 seat 仍在（壳未受损）').toBeVisible()
  } finally {
    await closeApp(app)
    rmSync(userData, { recursive: true, force: true })
  }
})
