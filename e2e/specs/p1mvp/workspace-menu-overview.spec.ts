// @feature:project-officialization-closing @web-e2e
// 官方项目行右键菜单「打开项目概览」→ 右栏概览 tab 打开 + 锚定被点项目（spec
// project-officialization-closing §3.2 / 卡 2.3——脚本撰写，真机执行归 test-run 2.4）。
// 断言一律后效 data 锚（testing/core e2e 纪律）：
//   · 概览面板项目标识：[data-dswf-ov-project="<projectId>"]（OverviewTab.tsx:207——
//     data-dswf-ov-panel 同节点随行值锚）；
//   · 右栏展开态：[data-sidebar-right-open]（ui-sidebar-right SidebarRight.tsx:346——
//     expanded 时置属性，休眠态缺席）；
//   · 工作区行：官方 WorkspaceBrowser 行键 [data-row-key^="workspace:"]（navigation.ts
//     workspaceRowOfProject 三径定位——复用既有辅助，不重复定位逻辑）。
// 触发面：右键菜单辅助 e2e/support/workspace-menu.ts——菜单项按文字定位（官方菜单项
// DOM 零 data 锚，context-menu View.tsx/MenuRow 核销），仅作触发不注入标记元素。
// 契约断言（§2.2）：
//   C1 主项目行右键点「打开项目概览」→ 概览面板可见且 data-dswf-ov-project = 被点项目；
//   C2 右栏休眠（data-sidebar-right-open 缺席）时点击后 data-sidebar-right-open 在场；
//   C3 worktree 成员行右键 → 菜单内无「打开项目概览」项（resolve 空数组——非主项目行
//      返回空）；清场后概览面板计数不变（负向面——菜单触发零打开）。
// 载体：共享 launch fixture（e2e-fast-shared-launch 形态——夹具工作区 = 隔离 git 仓，
// worktree 经 forge:worktree/create RPC 建立 + ensure-workspace 物化官方 workspace 行）。
import { execFileSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { createSharedLaunchFixture } from '../../support/fixtures.js'
import { forgeInvoke } from '../../support/rpc.js'
import { workspaceRowOfProject } from '../../support/navigation.js'
import { ensureNoBlockingDialog } from '../../support/modals.js'
import { WORKSPACE_TREE_ITEM } from '../../support/anchors.js'
import {
  CONTEXT_MENU,
  CONTEXT_MENU_ITEM,
  closeWorkspaceContextMenu,
  openProjectOverviewViaMenu,
  openWorkspaceContextMenu,
} from '../../support/workspace-menu.js'

/** 概览面板项目标识锚（data-dswf-ov-project 值 = 锚定项目 id——spec §2.2 意向锚已落 2.2） */
const OV_PROJECT_ANCHOR = '[data-dswf-ov-project]'
/** 右栏展开态锚（expanded 时置属性、休眠态缺席——ui-sidebar-right 实锚） */
const RIGHTBAR_OPEN = '[data-sidebar-right-open]'

/**
 * 隔离 git 仓夹具（真 git CLI——最小基准态：main 单提交）。worktree create 的
 * fetch 前置无 remote 时 fail-soft（本地基准分支直用），零 upstream 即零 ahead/behind
 * ——本 spec 只消费行归属，不消费计数面。
 */
function makeGitRepo(dir: string): void {
  const git = (args: string[], cwd: string): void => {
    execFileSync('git', ['-c', 'user.email=menu@test', '-c', 'user.name=menu', ...args], { cwd, stdio: 'pipe' })
  }
  writeFileSync(join(dir, 'README.md'), 'workspace-menu fixture\n')
  git(['init', '-b', 'main'], dir)
  git(['add', '.'], dir)
  git(['commit', '-m', 'init'], dir)
}

// ── 共享 launch fixture（夹具工作区 = git 仓本体；项目注册由 fixture 层首注册承载）──
const { test } = createSharedLaunchFixture({
  seedWorkspace: makeGitRepo,
  workspaceName: 'menu-repo',
})

/** renderer 侧 forge RPC（preload 面真身——worktree-hero-chip 同径） */
async function forgeRpc<T>(page: Page, channel: string, payload?: unknown): Promise<T> {
  return forgeInvoke<T>(page, channel, payload)
}

interface ProjectRow {
  readonly id: string
  readonly wsPath: string
}

test('@web-e2e @p1mvp 右键菜单·打开项目概览：主项目行触发锚定 + 休眠右栏展开 + worktree 行零项零打开', async ({ sharedLaunch }) => {
  test.setTimeout(300_000)
  const { page, wsDir } = sharedLaunch
  // worktree 落夹具兄弟目录（git worktree add 拒绝嵌套主树内可写路径歧义面——盘外一跳）
  const wtPath = `${wsDir}-wt-menu`
  try {
    // ── 前置：fixture 层已注册 menu-repo（workspaceName）——RPC 读回项目行（id 锚定面）──
    const projects = await forgeRpc<readonly ProjectRow[]>(page, 'forge:projects/list')
    const project = projects.find((p) => p.wsPath.replaceAll('\\', '/').toLowerCase() === wsDir.replaceAll('\\', '/').toLowerCase())
    expect(project, 'menu-repo 注册行在读回清单中（wsPath 归一比对）').toBeDefined()
    const projectId = project!.id

    // ── C1/C2：主项目行右键点「打开项目概览」──
    // 右栏休眠前置：data-sidebar-right-open 缺席（休眠态锚缺席——C2 的方向性前提）
    await expect(page.locator(RIGHTBAR_OPEN).first(), '前置：右栏休眠（展开态锚缺席）').toHaveCount(0, { timeout: 10_000 })
    const row = await workspaceRowOfProject(page, { name: 'menu-repo', wsPath: wsDir })
    await openProjectOverviewViaMenu(page, row)
    // C2 后效：右栏展开态锚在场（菜单点击 → isExpanded 补判 toggleExpanded 展开）
    await expect(page.locator(RIGHTBAR_OPEN).first(), 'C2：右栏休眠态点击后 data-sidebar-right-open 在场').toBeVisible({ timeout: 30_000 })
    // C1 后效：概览面板可见且锚定被点项目（openTab + setOverviewContext 锚定）
    const panel = page.locator(`[data-dswf-ov-project="${projectId}"]`).first()
    await expect(panel, 'C1：概览面板可见且 data-dswf-ov-project = 被点项目').toBeVisible({ timeout: 30_000 })

    // ── C3：worktree 成员行右键 → 菜单项缺席 → 概览面板计数不变 ──
    // 晚到模态防拦截（零凭据形态 onboarding 可晚挂拦行点击——既有口径）
    await ensureNoBlockingDialog(page)
    // 经 RPC 建 worktree（分支 wt-menu）+ ensure-workspace 物化官方 workspace 行
    await forgeRpc(page, 'forge:worktree/create', { projectRoot: wsDir, branch: 'wt-menu', base: 'main', path: wtPath })
    const ensured = await forgeRpc<{ workspaceId?: string }>(page, 'forge:worktree/ensure-workspace', {
      projectRoot: wsDir,
      path: wtPath,
    })
    expect(typeof ensured.workspaceId === 'string' && ensured.workspaceId !== '', 'worktree 官方 workspace 行已物化（流程 A 闭环）').toBe(true)
    const wtRow = page.locator(`${WORKSPACE_TREE_ITEM}[data-row-key="workspace:${ensured.workspaceId}"]`)
    await expect(wtRow, 'worktree 成员行在官方树中呈现').toBeVisible({ timeout: 30_000 })
    // 右键 worktree 成员行：菜单开，但 forge 菜单项缺席（resolve 对非主项目行返回空数组）
    const menu = await openWorkspaceContextMenu(page, wtRow)
    await expect(
      menu.locator(CONTEXT_MENU_ITEM).filter({ hasText: '打开项目概览' }),
      'C3：worktree 成员行菜单内无「打开项目概览」项（resolve 空数组）',
    ).toHaveCount(0, { timeout: 10_000 })
    expect(await page.locator(CONTEXT_MENU).count(), 'worktree 行菜单本体在场（阳性对照——菜单机制未被跳过）').toBeGreaterThan(0)
    await closeWorkspaceContextMenu(page)
    // 负向后效：概览面板计数不变（菜单触发零打开——触发辅助零注入标记元素的实锚面）
    await expect(page.locator(OV_PROJECT_ANCHOR), 'C3：概览面板计数不变（worktree 行触发零打开）').toHaveCount(1, { timeout: 10_000 })
    await expect(page.locator(`[data-dswf-ov-project="${projectId}"]`).first(), 'C3：既开面板锚定不变（仍 = 主项目）').toBeVisible({ timeout: 10_000 })
  } finally {
    // worktree 兄弟目录清理（fixture 层只收 wsDir；rm best-effort 不阻断判读留痕）
    rmSync(wtPath, { recursive: true, force: true })
  }
})
