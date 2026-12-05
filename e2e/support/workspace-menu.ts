// 官方项目行右键菜单触发辅助（spec project-officialization-closing §3.2 / 卡 2.3）：
// 右键工作区行 → 官方 context menu（portal 于 document.body 的 [role="menu"]）→
// 按文字点击指定菜单项（「打开项目概览」——官方菜单项 DOM 不带任何 data 属性，
// context-menu src/client/View.tsx:22-31 / primitives MenuRow:43-53 核销，官方包
// 0.2.2-rc.5）。边界口径：本辅助只作触发（打开菜单 + 点项），不注入任何标记元素；
// 行为断言一律由 spec 侧用后效 data 锚承载（data-dswf-ov-project /
// data-sidebar-right-open——navigation.ts revealRightbar / openOverviewDock 同族锚面）。
// 工作区行定位复用 navigation.ts 既有 workspaceRowOfProject（wsPath→workspaceId 直锚
// + 行文本 + hover path 消解三径）；本文件不重复定位逻辑。
import { expect, type Locator, type Page } from '@playwright/test'

/** 官方 context menu 容器（portal 于 body 的 role=menu——MenuRow 载体） */
export const CONTEXT_MENU = '[role="menu"]'
/** 官方菜单项（button[role="menuitem"]——官方项零 data 锚，按文字定位） */
export const CONTEXT_MENU_ITEM = '[role="menu"] button[role="menuitem"]'

/**
 * 菜单项选择器构造（纯函数半——单测零 page 依赖）：官方菜单项无 data 锚，按文字
 * 定位是唯一触发行。返回 {base, hasText} 而非 Locator——Locator 化留交互半
 * （navigation.ts workspaceRowSelector 同型口径）。
 */
export function workspaceMenuItemSelector(label: string): { base: string; hasText: string } {
  return { base: CONTEXT_MENU_ITEM, hasText: label }
}

/**
 * 右键工作区行打开官方上下文菜单（交互半）：row.click({ button: 'right' }) 命中
 * 官方行 getTriggerProps 注入的 onContextMenu（workspace Rows.tsx:284/322 核销）；
 * 菜单挂载 = [role="menu"] 可见（portal 挂 body，不在行子树）。返回菜单 Locator
 * ——调用方可做菜单内负向断言（如主项目行以外行菜单项缺席）。
 */
export async function openWorkspaceContextMenu(page: Page, row: Locator): Promise<Locator> {
  await row.click({ button: 'right' })
  const menu = page.locator(CONTEXT_MENU).first()
  await expect(menu, '官方上下文菜单开（role=menu portal 挂 body）').toBeVisible({ timeout: 10_000 })
  return menu
}

/**
 * 按文字点击官方菜单项（交互半——仅触发）：菜单项无 data 锚，文字是定位面；
 * hasText 子串匹配 + first（同文字多候选取首个——官方同菜单无重名项）。点击后
 * 菜单关闭（官方 MenuRow 选中即收），等菜单退场作触发完成的边界（非行为断言
 * ——行为断言由 spec 侧后效 data 锚承担）。
 */
export async function clickWorkspaceMenuItem(page: Page, label: string): Promise<void> {
  const { base, hasText } = workspaceMenuItemSelector(label)
  const item = page.locator(base).filter({ hasText }).first()
  await expect(item, `菜单项「${hasText}」在场（按文字定位——官方项无 data 锚）`).toBeVisible({ timeout: 10_000 })
  await item.click()
  await expect(page.locator(CONTEXT_MENU), '菜单项点击后官方菜单收起').toBeHidden({ timeout: 10_000 })
}

/** 关闭官方上下文菜单（交互半——负向断言前置清场：Escape 收起，菜单退场核验） */
export async function closeWorkspaceContextMenu(page: Page): Promise<void> {
  await page.keyboard.press('Escape')
  await expect(page.locator(CONTEXT_MENU).first(), 'Escape 后官方菜单收起').toBeHidden({ timeout: 10_000 })
}

/**
 * 组合触发（交互半）：右键工作区行 → 点击「打开项目概览」（缺省文字，与
 * workspace-menu-face.ts WORKSPACE_OVERVIEW_LABEL 同文案）→ 菜单收起。概览打开
 * 与锚定断言归 spec 侧（data-dswf-ov-project / data-sidebar-right-open 后效锚）。
 */
export async function openProjectOverviewViaMenu(
  page: Page,
  row: Locator,
  label = '打开项目概览',
): Promise<void> {
  await openWorkspaceContextMenu(page, row)
  await clickWorkspaceMenuItem(page, label)
}
