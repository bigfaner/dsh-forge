// @feature:dsh-forge-p1-mvp @web-e2e
// 【重建（sidebar-official-workspace-browser/15）】官方 WorkspaceBrowser 直渲左栏（产品影子
// 退役）——本 spec 全部改用官方结构锚断言，旧产品锚（data-dswf-sidebar* / data-dswf-project*
// / .dswf-sidebar-*）零消费。官方锚集（核销 = DSH Desktop 宿主 bundle 内 ui-sidebar 正本源，
// WorkspaceBrowser JSX 与 SidebarRoot JSX 逐字）：
//   - [data-sidebar-workspace-header]——workspace 段头（恒挂载）；
//   - [data-sidebar-list-area]——列表 seat（恒挂载；宽态兼滚动容器 = bindScrollerRef 同节点）；
//   - [data-sidebar-scrollport]——官方 SidebarRoot scrollArea 两态锚：宽态有值、rail 态
//     attribute 移除（data-sidebar-scrollport={wide ? '' : undefined}）；
//   - 壳 frame [data-sidebar-collapsed]——折叠态壳级锚；
//   - [role="tree"] + 行锚 [data-row-key^="workspace:"][role="treeitem"][aria-expanded]
//     / [data-row-key^="session:"]——宽态树内容（rail 态整域卸载）；
//   - 树层级：groupBy='workspace-tree'（nestWorkspaces）时子工作区渲染于父 groupSection 内
//     [role="group"] 容器，深度以 CSS 自定义属性 --dsh-workspace-indent（depth*12px）编码在
//     groupSection 上；默认 groupBy='workspace'（stores.ts:85）不嵌套。
// 三用例（测试策略 §4 p1mvp/sidebar-view-align 行）：①长列表滚动到底可达（滚动位置后效，
// 禁视觉坐标）；②rail 折叠两态容器锚（scrollport 两态 + collapsed 锚 + wide-only 卸载）；
// ③树层级锚（项目→子目录工作区嵌套 + 缩进深度结构编码）。真机两态对照截图 = 人工旁证
// （环境变量 DSH_E2E_WALKTHROUGH_DIR 在场时落盘 walkthrough/——e2e 判据只用结构锚）。
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, type Locator } from '@playwright/test'
import { registerProject } from '../../support/rpc.js'
import { createSharedLaunchFixture } from '../../support/fixtures.js'
import { SIDEBAR_COLLAPSE_BUTTON, SIDEBAR_EXPAND_BUTTON } from '../../support/anchors.js'

const WALKTHROUGH_DIR = process.env.DSH_E2E_WALKTHROUGH_DIR

// e2e-fast-shared-launch 批次五：共享 launch fixture——launchHost 整 spec 一次（冷启点 =
// 首用例 beginTest），userData/夹具 tmp 生命周期归 fixture 层。
const { test } = createSharedLaunchFixture({
  seedWorkspace: (dir) => {
    for (const sub of ['甲', '丙', join('丙', '一'), join('丙', '二')]) {
      mkdirSync(join(dir, sub, '.knowledge'), { recursive: true })
      writeFileSync(join(dir, sub, 'fixture-file.txt'), 'sentinel', 'utf8')
    }
  },
  workspaceName: 'ws-sva',
})

const HEADER = '[data-sidebar-workspace-header]'
const LIST_AREA = '[data-sidebar-list-area]'
const SCROLLPORT = '[data-sidebar-scrollport]'
const TREE = `${LIST_AREA} [role="tree"]`

/** 官方树内按行名取 workspace 行（role=treeitem 语义择行——文案锚，不锁 key 编码格式） */
function rowByName(tree: Locator, name: string): Locator {
  return tree.locator('[data-row-key^="workspace:"][role="treeitem"]', { hasText: name })
}

/** 行所在 groupSection（行 div 的最近 div 祖先——官方 renderGroup 根） */
function groupSectionOf(row: Locator): Locator {
  return row.locator('xpath=ancestor::div[1]')
}

/** 人工旁证截图（判据外——DSH_E2E_WALKTHROUGH_DIR 在场才落盘） */
async function archiveShot(page: Page, name: string): Promise<void> {
  if (WALKTHROUGH_DIR === undefined) return
  await page.screenshot({ path: join(WALKTHROUGH_DIR, name), fullPage: false })
}

test('@web-e2e @p1mvp sidebar-view-align·长列表滚动到底可达（官方滚动容器结构锚）', async ({ sharedLaunch }) => {
  test.setTimeout(240_000)
  const { page, wsDir } = sharedLaunch
  // 长列表：注册 24 个项目（唯一行名），溢出官方滚动容器
  for (let i = 1; i <= 24; i += 1) {
    const idx = String(i).padStart(2, '0')
    const name = `滚动行${idx}`
    mkdirSync(join(wsDir, `scroll-${idx}`, '.knowledge'), { recursive: true })
    await registerProject(page, join(wsDir, `scroll-${idx}`), name)
  }
  const first = '滚动行01'
  const last = '滚动行24'

  // 段头 + 滚动容器在场（官方结构锚）；宽态树挂载
  await expect(page.locator(HEADER), 'workspace 段头在场').toBeAttached({ timeout: 30_000 })
  await expect(page.locator(LIST_AREA), '官方列表 seat 在场（兼宽态滚动容器）').toBeVisible({ timeout: 30_000 })
  const tree = page.locator(TREE)
  await expect(tree, '宽态树挂载（role=tree）').toBeVisible({ timeout: 30_000 })
  await expect(rowByName(tree, first), '首行（树顶）在场').toBeVisible({ timeout: 30_000 })

  // 溢出成立：scrollHeight > clientHeight（长列表可滚——容器状态后效，非坐标断言）
  const scroller = page.locator(LIST_AREA)
  const overflow = await scroller.evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
    scrollTop: el.scrollTop,
  }))
  expect(overflow.scrollHeight, '长列表溢出滚动容器').toBeGreaterThan(overflow.clientHeight)

  // 滚动到底可达：scrollTop 推到底后贴底（余量 < 2px），末行行锚在场
  const bottom = await scroller.evaluate((el) => {
    el.scrollTop = el.scrollHeight
    return { scrollTop: el.scrollTop, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }
  })
  expect(bottom.scrollHeight - bottom.scrollTop - bottom.clientHeight, '滚动到底贴底（余量<2px）').toBeLessThan(2)
  await expect(rowByName(tree, last), '末行行锚在场（到底可达）').toBeVisible({ timeout: 10_000 })

  await archiveShot(page, 'sidebar-view-align-wide-list.png')
  // 复位：滚回顶（共享 launch，后续用例从顶起）
  await scroller.evaluate((el) => {
    el.scrollTop = 0
  })
})

test('@web-e2e @p1mvp sidebar-view-align·rail 折叠两态容器锚（scrollport 两态 + collapsed 壳锚）', async ({ sharedLaunch }) => {
  test.setTimeout(240_000)
  const { page, wsDir } = sharedLaunch
  const project = await registerProject(page, join(wsDir, '甲'), '甲项目')
  const tree = page.locator(TREE)
  await expect(rowByName(tree, project.name), '宽态项目行在场').toBeVisible({ timeout: 30_000 })
  await expect(page.locator(SCROLLPORT), '宽态 scrollport 锚在场（wide 有值）').toHaveCount(1, { timeout: 15_000 })

  // 收起 → rail：壳 frame 挂 [data-sidebar-collapsed]；scrollport attribute 移除
  // （官方 data-sidebar-scrollport={wide ? '' : undefined}）；列表 seat 恒挂载、宽态树卸载
  await page.locator(SIDEBAR_COLLAPSE_BUTTON).first().click()
  const collapsed = page.locator('[data-sidebar-collapsed]')
  await expect(collapsed, '折叠态壳锚（data-sidebar-collapsed）在场').toHaveCount(1, { timeout: 15_000 })
  await expect(page.locator(SCROLLPORT), 'rail 态 scrollport attribute 移除').toHaveCount(0, { timeout: 15_000 })
  await expect(page.locator(LIST_AREA), 'rail 态列表 seat 恒挂载（官方 seat 设计）').toBeAttached()
  await expect(tree, 'rail 态宽态树整域卸载（wide-only 内容）').toHaveCount(0, { timeout: 15_000 })
  await expect(page.locator(HEADER), 'rail 态段头恒挂载').toBeAttached()
  await archiveShot(page, 'sidebar-view-align-rail-collapsed.png')

  // 展开往返收口：scrollport 锚回归、collapsed 锚离场、项目行恢复
  await page.locator(SIDEBAR_EXPAND_BUTTON).first().click()
  await expect(collapsed, '展开后折叠壳锚离场').toHaveCount(0, { timeout: 15_000 })
  await expect(page.locator(SCROLLPORT), '展开回归 scrollport 锚').toHaveCount(1, { timeout: 15_000 })
  await expect(rowByName(tree, project.name), '展开恢复项目行').toBeVisible({ timeout: 15_000 })
})

test('@web-e2e @p1mvp sidebar-view-align·树层级锚：项目→子目录工作区嵌套与缩进深度结构编码', async ({ sharedLaunch }) => {
  test.setTimeout(240_000)
  const { page, wsDir } = sharedLaunch
  // 父目录丙 + 两子目录工作区（丙/一、丙/二）——workspace-tree 分组按路径嵌套
  const parent = await registerProject(page, join(wsDir, '丙'), '丙父项目')
  const childA = await registerProject(page, join(wsDir, '丙', '一'), '丙一项目')
  const childB = await registerProject(page, join(wsDir, '丙', '二'), '丙二项目')
  const tree = page.locator(TREE)
  const parentRow = rowByName(tree, parent.name)
  await expect(parentRow, '父项目行在场').toBeVisible({ timeout: 30_000 })

  // 切分组方式 → 按工作区树（官方默认 groupBy='workspace' 不嵌套，stores.ts:85；嵌套仅
  // nestWorkspaces=groupBy==='workspace-tree' 生效，WorkspaceBrowser.tsx:1412——用户经
  // 视图选项菜单切换，展开/折叠为用户动作）
  const optionsButton = page.getByRole('button', { name: '视图选项' })
  await expect(optionsButton, '视图选项按钮在场').toBeVisible({ timeout: 15_000 })
  await optionsButton.click()
  const treeModeItem = page.getByRole('menuitem', { name: '按目录树' })
  await expect(treeModeItem, '按目录树菜单项在场（语言包覆盖 workspace NS——任务 15 全键覆盖）').toBeVisible({ timeout: 15_000 })
  await treeModeItem.click()
  await expect(parentRow, '切树分组后父行仍择行唯一（语义锚）').toBeVisible({ timeout: 15_000 })

  // 官方树语义：父行 treeitem + aria-expanded。展开态两源（WorkspaceBrowser.tsx expandedGroups）：
  // 用户 toggle 写入的 groupExpansion（stores.ts:94 初始空）+ workspace-tree 模式下含子组的
  // 祖先键默认展开（ancestorKeys）——父行可能默认已展开，仅在折叠态执行用户展开动作
  await expect(parentRow, '父行 treeitem 语义').toHaveAttribute('role', 'treeitem')
  const expandedBefore = await parentRow.getAttribute('aria-expanded')
  if (expandedBefore !== 'true') {
    await parentRow.click()
  }
  await expect(parentRow, '展开态（默认祖先展开或用户 toggle 后）').toHaveAttribute('aria-expanded', 'true', {
    timeout: 15_000,
  })

  // 嵌套锚：子行渲染于父 groupSection 的 [role="group"] 容器内（官方 renderGroup childRows）
  const childARow = rowByName(tree, childA.name)
  const childBRow = rowByName(tree, childB.name)
  const parentSection = groupSectionOf(parentRow)
  const nestedGroup = parentSection.locator('[role="group"]')
  await expect(nestedGroup, '父组嵌套容器在场').toBeVisible({ timeout: 15_000 })
  await expect(
    nestedGroup.locator('[data-row-key^="workspace:"][role="treeitem"]', { hasText: childA.name }),
    '子工作区行（丙/一）嵌套于父组 role=group 容器',
  ).toHaveCount(1, { timeout: 15_000 })
  await expect(
    nestedGroup.locator('[data-row-key^="workspace:"][role="treeitem"]', { hasText: childB.name }),
    '子工作区行（丙/二）嵌套于父组 role=group 容器',
  ).toHaveCount(1, { timeout: 15_000 })

  // 缩进深度结构编码：groupSection 上的 --dsh-workspace-indent（官方 depth*12px 编码——
  // 结构属性断言，非视觉坐标）；父层 0px、子层非 0px 且与父可分辨
  const indentOf = async (row: Locator): Promise<string> =>
    groupSectionOf(row).evaluate((el) => el.style.getPropertyValue('--dsh-workspace-indent'))
  const parentIndent = await indentOf(parentRow)
  const childIndent = await indentOf(childARow)
  // 夹具几何：ws-sva 宿主工作区是树根（depth 0），丙嵌套其下（12px），子目录工作区再嵌一层
  const indentPx = (v: string): number => Number.parseFloat(v)
  expect(indentPx(parentIndent), '父组缩进深度非 0（嵌套于 ws-sva 根组之下，结构编码在案）').toBe(12)
  expect(indentPx(childIndent), '子组缩进深度 = 父 + 12px（嵌套层结构编码在案）').toBe(indentPx(parentIndent) + 12)
  const childBIndent = await indentOf(childBRow)
  expect(indentPx(childBIndent), '同层子组缩进一致（丙/一 vs 丙/二）').toBe(indentPx(childIndent))
})
