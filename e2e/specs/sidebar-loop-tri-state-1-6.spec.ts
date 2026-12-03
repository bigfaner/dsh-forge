// loop-consol-flywheel-improvement fix-1（1.6 解锁）—— sidebar 列表三态 e2e 旅程。
// 【重建（sidebar-official-workspace-browser/14）】官方 WorkspaceBrowser 直渲左栏（产品影子
// 退役）：旧产品会话行锚（data-dswf-session* / data-dswf-session-loop* 三件套——ForgeWorkspacePanel
// SessionRow）随影子整体退役，产品源码零消费面；本 spec 重建为官方列表三态（test-strategy §4
// 「sidebar-loop-tri-state-1-6」行），断言面 = 官方结构锚（ui-workspace bundle 内正本 JSX）：
//   态① 空态——新注册工作区组内零会话行（[data-row-key^="session:"] 组内零命中）；
//   态② 有行——官方行尾新会话钮（actions.newSession.aria）点击后官方会话行在场
//        （blank 会话标题 = session.new「新会话」——zh-CN 包不覆盖会话级键，zh/zh-CN 同文案）；
//   态③ 删除——官方行菜单「删除 Worktree」（delete.workspace，zh-CN 覆盖键；fallback 官方
//        zh =「删除工作区」，两环境形态分支）→ 确认 Modal → 官方行消失 + forge projects 行
//        同步删行（B8 真机端际半边，Goal 4 事件级联——处置单态 = 删行，非 archived 降级）。
// 官方锚集（核销 = 官方检出 ui-workspace/src/client/rows/{WorkspaceBrowser,Rows}.tsx 逐字）：
//   [data-sidebar-list-area]（列表 seat）；[role="tree"]；行锚 [data-row-key^="workspace:"]
//   [role="treeitem"] / [data-row-key^="session:"]；官方 Modal role=dialog。
// 驱动：共享 launch fixture（e2e-fast-shared-launch）——launchHost 整 spec 一次 + 用例间重播种；
// 公开接口驱动（官方 UI 交互 + forge projects RPC 读面），零内部触达、零进程内替身。
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator } from '@playwright/test'
import { registerProject, forgeInvoke } from '../support/rpc.js'
import { createSharedLaunchFixture } from '../support/fixtures.js'
import { PROJECTS_CHANNELS } from '@dsh-forge/lib-api/channels'
import { SESSION_TREE_ROW, SIDEBAR_LIST_AREA, WORKSPACE_TREE_ITEM } from '../support/anchors.js'

// 共享 launch fixture：夹具 ws 播种 乙/丙 两个子目录工作区（根 ws 由 fixture 基准注册）
const { test } = createSharedLaunchFixture({
  seedWorkspace: (dir) => {
    for (const sub of ['乙', '丙']) {
      mkdirSync(join(dir, sub, '.knowledge'), { recursive: true })
      writeFileSync(join(dir, sub, 'fixture-file.txt'), 'sentinel', 'utf8')
    }
  },
  workspaceName: 'ws-looptri',
})

const TREE = `${SIDEBAR_LIST_AREA} [role="tree"]`

/** 官方树内按行名取 workspace 行（role=treeitem 语义择行——文案锚，不锁 key 编码格式） */
function rowByName(tree: Locator, name: string): Locator {
  return tree.locator(WORKSPACE_TREE_ITEM, { hasText: name })
}

/** 行所在 groupSection（行 div 的最近 div 祖先——官方 renderGroup 根） */
function groupSectionOf(row: Locator): Locator {
  return row.locator('xpath=ancestor::div[1]')
}

/**
 * 环境形态分支取词（删除项/行菜单钮可访问名）：zh-CN 覆盖包在场 = Worktree 语境，
 * fallback 官方 zh = 工作区语境——两形态语义同一动作（Goal 3 覆盖链的呈现分支，非断言稀释：
 * 两候选互斥，单环境恒只命中其一，另一形态命中即红）。
 */
const DELETE_ITEM_NAME = /删除 (Worktree|工作区)/
const ROW_MENU_NAME = (name: string): RegExp => new RegExp(`(?:Worktree|工作区)“${name}”的操作`)

// ═══════════════ 态① 空态 → 态② 有行（官方会话行生命周期前两态） ═══════════════

test('@web-e2e @loop-consol-flywheel-improvement fix-1 sidebar 列表三态·态①空态→态②有行（官方组内零会话行→新会话行在场）', async ({ sharedLaunch }) => {
  test.setTimeout(240_000)
  const { page, wsDir } = sharedLaunch
  const project = await registerProject(page, join(wsDir, '乙'), '乙项目')
  const tree = page.locator(TREE)
  const row = rowByName(tree, project.name)
  await expect(row, '官方 workspace 行在场').toBeVisible({ timeout: 30_000 })

  // 展开组（官方 treeitem aria-expanded——展开态是组内会话行可见前提）
  if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click()
  await expect(row, '行展开态（组内容可见前提）').toHaveAttribute('aria-expanded', 'true', { timeout: 15_000 })
  const section = groupSectionOf(row)

  // 态① 空态：该组零会话行（新注册工作区——官方列表组内 [data-row-key^="session:"] 零命中）
  await expect(section.locator(SESSION_TREE_ROW), '态① 空态：组内零会话行').toHaveCount(0, { timeout: 15_000 })

  // 态② 动作：行尾新会话钮（官方 actions.newSession.aria——zh-CN 包不覆盖，zh/zh-CN 同文案）
  await row.hover()
  const newSessionButton = row.getByRole('button', { name: `在“${project.name}”中新建会话` })
  await expect(newSessionButton, '行尾新会话钮在场（官方 hover 动作带）').toHaveCount(1, { timeout: 15_000 })
  await newSessionButton.click()

  // 态② 有行：官方会话行在组内在场，标题 = blank 会话词「新会话」
  const sessionRow = section.locator(SESSION_TREE_ROW).first()
  await expect(sessionRow, '态② 有行：官方会话行在场').toBeVisible({ timeout: 30_000 })
  await expect(sessionRow, '会话行标题 = blank 会话词「新会话」').toContainText('新会话', { timeout: 15_000 })
})

// ═══════════════ 态③ 删除（官方删除 → 行消失 + forge 行同步——B8 真机端际半边） ═══════════════

test('@web-e2e @loop-consol-flywheel-improvement fix-1 sidebar 列表三态·态③删除（官方删除 Worktree→行消失+forge 行同步删行 B8 端际）', async ({ sharedLaunch }) => {
  test.setTimeout(240_000)
  const { page, wsDir, udDir } = sharedLaunch
  const project = await registerProject(page, join(wsDir, '丙'), '丙项目')
  const tree = page.locator(TREE)
  const row = rowByName(tree, project.name)
  await expect(row, '官方 workspace 行在场').toBeVisible({ timeout: 30_000 })

  // 动作：行尾操作菜单钮（官方 actions.workspace.aria——两环境形态见取词注记）
  await row.hover()
  const menuButton = row.getByRole('button', { name: ROW_MENU_NAME(project.name) })
  await expect(menuButton, '行尾操作菜单钮在场（官方 hover 动作带）').toHaveCount(1, { timeout: 15_000 })
  await menuButton.click()
  const menu = page.locator('[role="menu"]').first()
  await expect(menu, '官方上下文菜单打开').toBeVisible({ timeout: 15_000 })
  const deleteItem = menu.getByRole('menuitem', { name: DELETE_ITEM_NAME })
  await expect(deleteItem, '菜单含删除项恰一枚（语义择行唯一）').toHaveCount(1, { timeout: 15_000 })
  await deleteItem.click()

  // 确认 Modal（官方 WorkspaceDialogs：title = delete.workspace 覆盖/回退同词；确认钮同词）
  const dialog = page.locator('[role="dialog"][aria-modal="true"]', { hasText: DELETE_ITEM_NAME })
  await expect(dialog, '官方删除确认 Modal 打开').toBeVisible({ timeout: 15_000 })
  const confirmButton = dialog.getByRole('button', { name: DELETE_ITEM_NAME }).last()
  await expect(confirmButton, '确认钮在场').toBeVisible()
  await confirmButton.click()

  // 后效①：官方行消失（Modal 待删除列表投影收敛后自关——官方 WorkspaceDialogs 提交语义）
  await expect(row, '官方删除后行消失').toHaveCount(0, { timeout: 60_000 })
  await expect(dialog, '确认 Modal 自关（提交语义收敛）').toBeHidden({ timeout: 30_000 })

  // 取证留痕：host 诊断汇（{userData}/logs/app-*.jsonl）中 workspace-follow / domain 相关行
  // （级联链是否收到删除事件的可观察证据——B12/B13 fail-soft 不静默，留痕必查）
  await page.waitForTimeout(3_000)
  const logsDir = join(udDir, 'logs')
  if (existsSync(logsDir)) {
    for (const name of readdirSync(logsDir)) {
      if (!/^app-\d{8}\.jsonl$/.test(name)) continue
      for (const raw of readFileSync(join(logsDir, name), 'utf8').split('\n')) {
        if (raw.trim() === '') continue
        if (/project-seams|workspace-follow|domain.changed|workspace.{0,12}(删|delete)/i.test(raw)) console.log(`[looptri-C diag] ${raw.slice(0, 500)}`)
      }
    }
  } else {
    console.log('[looptri-C diag] 无 logs 目录（host 诊断汇缺席）')
  }

  // 后效②（B8 真机端际半边）：官方删除事件级联 → forge projects 行整行删行（Goal 4 处置
  // 单态 = 删行——workspace-follow.ts followWorkspaceDeleted；活跃行集零残留）
  await expect
    .poll(
      async () => {
        const rows = await forgeInvoke<readonly { id: string; name: string; archived?: boolean }[]>(
          page, PROJECTS_CHANNELS.list,
        )
        return rows.filter((r) => r.name === project.name).length
      },
      { timeout: 60_000, message: 'forge 行集零残留（官方删除→forge 行同步删行）' },
    )
    .toBe(0)

})
