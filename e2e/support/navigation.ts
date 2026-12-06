// e2e 向导浏览器导航族（fix-37 ① 收编——dirRow/enterDir ×7 同源拷贝单源）。
// 边界口径（探针 7 实测）：「已注册」标记与目录名零空白拼接（行文本 = "comp-a已注册"），
// 尾界放宽为 空白|行尾|非名字字符（防 'Local' 误中 'LocalLow' 的前缀碰撞保持不变）。
// 5.2 增 dock 导航面：openOverviewDock（右栏官方 guide 入口卡 → 产品概览 tab body 挂载）。
// fix-11 增夹具导航段推导面：pickerStartRoot/fixtureDirSegments——去 ['AppData','Local','Temp']
// %TEMP% 位置假设（fix-10 dispatch TMP 重定向后夹具落 .e2e-tmp，硬编码段恒脱节）。
// e2e-sidebar-anchor-migration：左栏影子锚退役——官方 WorkspaceBrowser 建会话入口 helper
// （workspaceRowOfProject / startSessionInProject）落此（与 ensureOfficialSessionBound 同域）；
// 纯函数半（行选择器构造 / 折叠态判读 / realpath 归一 / 会话行键差集）由 e2e-support vitest
// 池单测（navigation.test.ts）。
import { expect, type Page } from '@playwright/test'
import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, relative, resolve } from 'node:path'
import type { ProjectSummary } from '@dsh-forge/lib-api/dto/project'
import {
  COMPOSER_INPUT,
  DOCKKIT_STRIP_TAB,
  OV_PANEL,
  RIGHTBAR_COLLAPSED,
  RIGHTBAR_COL,
  WORKSPACE_TREE,
  WORKSPACE_TREE_ITEM,
  WORKSPACE_UNGROUPED_BUCKET_ROW_KEY,
  addProjectPhase,
} from './anchors.js'

/**
 * 回退浏览器起始根（host listDir 缺省 = os.homedir() 的 spec 侧镜像）。
 * fix-10 TMP 重定向在期（env 标记随进程树继承）→ 起始根 = 重定向根（launch 侧宿主
 * USERPROFILE 对齐该根——同盘符可达）；真实终端无标记 → homedir()（行为不变）。
 */
export function pickerStartRoot(): string {
  const redirected = process.env.__E2E_TMP_REDIRECTED__
  return redirected !== undefined && redirected !== ''
    ? resolve(redirected)
    : homedir()
}

/**
 * 夹具绝对路径 → picker 导航段序列（自 picker 起始根起算，含夹具目录名自身）。
 * Windows 盘符跨根处理：path.relative 跨盘符返回绝对结果/逃逸上级——回退浏览器无跨盘符
 * 导航面（行双击仅限当前列举子目录），此形 fail-fast 报因（替代 30s dblclick 超时谜团）。
 */
export function fixtureDirSegments(
  fixtureAbsPath: string,
  pickerRoot: string,
): string[] {
  const fixture = resolve(fixtureAbsPath)
  const root = resolve(pickerRoot)
  const rel = relative(root, fixture)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(
      `夹具不在 picker 起始根之下（回退浏览器无法跨盘符导航）：fixture=${fixture} pickerRoot=${root}`,
    )
  }
  return rel.split(/[\\/]+/).filter((segment) => segment !== '')
}

/** 浏览器行定位（名称精确匹配——防前缀碰撞） */
export function dirRow(page: Page, name: string): ReturnType<Page['locator']> {
  return page
    .locator('.dswf-fb-item', {
      hasText: new RegExp(`(?:^|\\s)${name}(?=\\s|$|[^\\w.-])`),
    })
    .first()
}

/** 双击进入目录并等待列举就绪（面包屑出现目标段） */
export async function enterDir(page: Page, name: string): Promise<void> {
  await dirRow(page, name).dblclick()
  await expect(page.locator('.dswf-fb-crumb-current')).toHaveText(name, {
    timeout: 15_000,
  })
}

// ─── 官方 WorkspaceBrowser 建会话入口（spec e2e-sidebar-anchor-migration G1-3） ───

/**
 * 行选择器构造（纯函数半）：官方项目行锚（WORKSPACE_TREE_ITEM）+ 行文本过滤语义。
 * 返回 {base, hasText} 而非 Locator——Locator 化留交互半（单测零 page 依赖）。
 * hasText 为字面串（Playwright 子串匹配，非正则）——名字含正则特殊字符（`$*(`）零歧义。
 * 注意：hasText='未分组' 时未分组桶行（data-row-key="workspace:" 字面键）会命中——
 * 交互半消费前必须再过 isUngroupedBucketRow 排除（桶行无 backing Workspace，不可建会话）。
 */
export function workspaceRowSelector(name: string): {
  base: string
  hasText: string
} {
  return { base: WORKSPACE_TREE_ITEM, hasText: name }
}

/** 未分组桶行判读（纯函数半）：行键字面 `workspace:` = key '' 的未分组桶（tree.ts UNGROUPED_KEY）。 */
export function isUngroupedBucketRow(rowKey: string | null): boolean {
  return rowKey === WORKSPACE_UNGROUPED_BUCKET_ROW_KEY
}

/** 折叠态判读谓词（纯函数半）：aria-expanded 仅 'true' 为展开；'false'/null/undefined 均判折叠。 */
export function isGroupExpanded(attr: string | null): boolean {
  return attr === 'true'
}

/**
 * workspace path 归一键（纯函数半；bug 9d2905a4 防回归点——双侧 realpathSync.native 归一）。
 * realpath 失败（ENOENT 等）→ 退原始 resolve() 比较并标 unverified（调用方自行取舍）。
 */
export function normalizeWorkspacePathKey(
  a: string,
  b: string,
): { left: string; right: string; equal: boolean; verified: boolean } {
  const canon = (p: string): { key: string; verified: boolean } => {
    try {
      return { key: realpathSync.native(p), verified: true }
    } catch {
      return { key: resolve(p), verified: false }
    }
  }
  const left = canon(a)
  const right = canon(b)
  return {
    left: left.key,
    right: right.key,
    equal: left.key === right.key,
    verified: left.verified && right.verified,
  }
}

/**
 * 新会话行键差集（纯函数半）：keys 中首个不在 prev 的行键；无新键返回 null
 * （官方 blank 复用语义下差集恒空——null 是合法结果，非异常，见 startSessionInProject）。
 */
export function findNewSessionKey(
  prev: readonly string[],
  keys: readonly string[],
): string | null {
  return keys.find((k) => !prev.includes(k)) ?? null
}

/**
 * 组作用域会话行键（纯函数半）：行键扁平序列中，工作区行之后、下一工作区行之前的
 * 首个 `session:` 行（官方无「组内作用域」选择器，DOM 序即组员序）。
 * 工作区行键不在序列中（水化窗）返回 null；组内无会话行返回 null。
 */
export function groupSessionKeyOf(
  rowKeys: readonly string[],
  workspaceRowKey: string,
): string | null {
  const idx = rowKeys.indexOf(workspaceRowKey)
  if (idx === -1) return null
  for (let i = idx + 1; i < rowKeys.length; i++) {
    const key = rowKeys[i] ?? ''
    if (key.startsWith('workspace:')) return null
    if (key.startsWith('session:')) return key
  }
  return null
}

/** 官方项目行键快照签名（交互半内聚）：行数 + 键序列——树稳定前置的比较基元。 */
function workspaceTreeSignature(page: Page): Promise<string> {
  return page.evaluate(() => {
    const rows = [
      ...document.querySelectorAll(
        '[data-row-key^="workspace:"][role="treeitem"]',
      ),
    ]
    return `${rows.length}:${rows.map((r) => r.getAttribute('data-row-key')).join(',')}`
  })
}

/**
 * 树行集稳定前置（fix-2 建模判别——bug 5eb1a5b1）：registerProject 的 RPC 收敛先于树水化
 * （探针 #3 实测 namedCount=0 水化窗），行计数读早了会误入 hover 消歧循环；且水化 churn
 * （行插入/重排→行元素重挂载）会清掉官方 HoverCard 的 800ms dwell 计时器（指针不再移动
 * 即无新 enter）→ 卡永不打开。行键签名连续两次采样一致才算稳定（300ms 间隔，上界 6s——
 * 稳定态代价 ~600ms，非加长超时而是消抖前置）。
 */
const TREE_SETTLE_INTERVAL_MS = 300
const TREE_SETTLE_MAX_MS = 6_000

async function waitForTreeSettled(page: Page): Promise<void> {
  const deadline = Date.now() + TREE_SETTLE_MAX_MS
  let prev = await workspaceTreeSignature(page)
  while (Date.now() < deadline) {
    await page.waitForTimeout(TREE_SETTLE_INTERVAL_MS)
    const next = await workspaceTreeSignature(page)
    if (next === prev) return
    prev = next
  }
}

/**
 * 消歧 hover 观测窗内的持续重触发（fix-2 bug 5eb1a5b1 判别修法）：共享 launch 长宿主下
 * 树 churn 持续（会话活动轮询驱动行重排/行元素重挂载——失败 trace 实测 hover 连续 2-3s
 * 「元素不稳定」重试），单次 hover 的 800ms dwell 计时器会被重挂载清理且指针不再移动
 * → 卡永不打开。DOM 级 mouseover 重派发（bubbles——React 由 pointerover/pointerout 合成
 * enter/leave，触发 HoverCard onPointerEnter 重启计时；与 ensureOfficialSessionBound 的
 * MouseEvent 直派同径）绕命中测试，每 600ms 重启一次，卡文本出现即读；总窗
 * HOVER_CARD_WINDOW_MS。
 */
const HOVER_CARD_WINDOW_MS = 6_000
const HOVER_CARD_RETRIGGER_MS = 600

async function hoverCardPath(
  page: Page,
  rowKey: string | null,
): Promise<string> {
  const deadline = Date.now() + HOVER_CARD_WINDOW_MS
  for (;;) {
    if (rowKey !== null) {
      await page
        .evaluate((rk) => {
          document
            .querySelector(`[data-row-key="${rk}"]`)
            ?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
        }, rowKey)
        .catch(() => undefined)
    }
    const path = await page
      .waitForFunction(
        () =>
          document.querySelector('[class*="hoverPath"]')?.textContent?.trim() ??
          '',
        undefined,
        { timeout: HOVER_CARD_RETRIGGER_MS },
      )
      .then((handle) => handle.jsonValue())
      .catch(() => '')
    if (path !== '' || Date.now() >= deadline) return path
  }
}

/**
 * hover card 路径 '~' 缩写展开（官方 home-tilde 显示口径——home 后代工作区呈现 '~/…'，
 * 官方 e2e home-path-tilde 实证）。宿主 homedir 经 launch 侧 USERPROFILE 对齐
 * 重定向根（pickerStartRoot 同锚），展开镜像同源；非 '~' 前缀零变化。
 */
function expandTildePath(p: string): string {
  if (!p.startsWith('~')) return p
  return pickerStartRoot() + p.slice(1)
}

/**
 * 官方项目行定位（交互半）：以 ProjectSummary.name 对行文本择行。
 * 前置断言：官方树域 wide 态在场（WORKSPACE_TREE 可见——rail 态树本体整域卸载、
 * groupBy=flat 态无工作区行，两者都落在该断言上）；其后树行集稳定前置（fix-2——
 * bug 5eb1a5b1 水化窗 named 计数失真判别根因，探针 #3 复现）。
 * 择行序：⓪ wsPath→workspaceId 直锚（fix-2 根治径）：官方行键 = workspace:<id> 且 id 与
 * forge projects 的 workspaceId 同源（探针 rowKey=workspaceId 实证）——经应用自身 RPC 桥
 * （forge:projects/list，registerProject 同通道）解析后唯一定行，hover 卡 churn 敏感面
 * 整体绕开；RPC miss（未注册/通道缺席/行未渲染）回退 ①②。① 行文本命中 name 的非桶行
 * （未分组桶行文本 =「未分组」，显式 isUngroupedBucketRow 再排除）；② 零/多候选（歧义）
 * → wsPath 消解：逐候选 hover 取官方 hover card 路径文本（观测窗持续重触发——见
 * hoverCardPath），normalizeWorkspacePathKey 归一比对，唯一命中即返回。
 * 已知形态（单测与注释记此）：官方行文本 = workspace title，**≠ ProjectSummary.name**——
 * 默认工作区经 workspaceDisplayTitle 替换为「默认工作区」（WorkspaceBrowser.tsx:950-957）；
 * 新注册工作区初始 title 可为目录名（探针 anchor-dom-facts.json 实证）。行文本失配由 ② 兜底。
 */
export async function workspaceRowOfProject(
  page: Page,
  project: Pick<ProjectSummary, 'name' | 'wsPath'>,
): Promise<ReturnType<Page['locator']>> {
  await expect(
    page.locator(WORKSPACE_TREE).first(),
    '官方 workspace 树域 wide 态在场（rail/flat 态前置失配）',
  ).toBeVisible({ timeout: 30_000 })
  await waitForTreeSettled(page)
  // ⓪ wsPath→workspaceId 直锚（确定性——churn 不敏感）
  const { forgeInvoke } = await import('./rpc.js')
  const projects = await forgeInvoke<readonly ProjectSummary[]>(
    page,
    'forge:projects/list',
  ).catch(() => [])
  const direct = projects.find(
    (p) =>
      p.wsPath !== '' &&
      normalizeWorkspacePathKey(p.wsPath, project.wsPath).equal,
  )
  if (direct !== undefined) {
    const row = page.locator(`[data-row-key="workspace:${direct.workspaceId}"]`)
    if ((await row.count()) === 1) return row
  }
  const { base, hasText } = workspaceRowSelector(project.name)
  const named = page.locator(base).filter({ hasText: hasText })
  const namedRows = await named.count()
  if (
    namedRows === 1 &&
    !isUngroupedBucketRow(await named.first().getAttribute('data-row-key'))
  ) {
    return named.first()
  }
  // wsPath 歧义消解：全树非桶工作区行逐行 hover 读 hover card path（有界 20 行防长树拖死）。
  // 前置模态收口（晚挂 API Key onboarding mask 面——bug 09f5b987 族；0 成本，无模态零操作）。
  const { ensureNoBlockingDialog } = await import('./modals.js')
  await ensureNoBlockingDialog(page)
  const all = page.locator(base)
  const total = Math.min(await all.count(), 20)
  let matched: ReturnType<Page['locator']> | undefined
  const seen: Array<{
    rowKey: string | null
    text: string
    hoverPath: string
  }> = []
  for (let i = 0; i < total; i++) {
    const candidate = all.nth(i)
    const candidateKey = await candidate.getAttribute('data-row-key')
    if (isUngroupedBucketRow(candidateKey)) continue
    await candidate.hover().catch(() => undefined)
    const hoverPath = await hoverCardPath(page, candidateKey)
    const text = (await candidate.textContent().catch(() => '')) ?? ''
    seen.push({ rowKey: candidateKey, text, hoverPath })
    if (
      normalizeWorkspacePathKey(expandTildePath(hoverPath), project.wsPath)
        .equal
    ) {
      if (matched !== undefined) {
        throw new Error(
          `wsPath 消解仍歧义（多行同 path）：${JSON.stringify(seen)}`,
        )
      }
      matched = candidate
    }
  }
  if (matched === undefined) {
    throw new Error(
      `官方项目行未定位（name="${project.name}" wsPath="${project.wsPath}"；采样=${JSON.stringify(seen)}）`,
    )
  }
  return matched
}

/**
 * 官方建会话入口（交互半）：组折叠态判读（aria-expanded）→ 未展开先点行展开 →
 * 行内「在“X”中新建会话」钮点击 → 返回组内新出现的 `data-row-key^="session:"` 会话行
 * （blank 行置顶，官方 session id 与 forge sessions list id 同源）。
 * 新会话行判定 = 点击前后行键差集（官方无「组内作用域」选择器，差集语义精确且免结构假设）。
 * fix-2（bug 1bbdb592）：差集等待改有界手轮询——原 waitForFunction 对 null（blank 复用
 * 语义下的合法结果，1.27 判例）恒续轮询直至 TimeoutError 抛出，复用回退分支不可达（死代码）；
 * 轮询以 null 收敛后回退可达：组作用域既有会话行（groupSessionKeyOf）优先，全树首个兜底
 * （原语义保持）。
 */
export async function startSessionInProject(
  page: Page,
  project: Pick<ProjectSummary, 'name' | 'wsPath'>,
): Promise<ReturnType<Page['locator']>> {
  const row = await workspaceRowOfProject(page, project)
  if (!isGroupExpanded(await row.getAttribute('aria-expanded'))) {
    // 零凭据形态：API Key onboarding 遮罩可晚挂拦截行点击（pr-compensation 同径收口）
    const { ensureNoBlockingDialog } = await import('./modals.js')
    await ensureNoBlockingDialog(page)
    await row.click()
    await expect(
      row,
      '项目组展开（官方组缺省折叠——stores.ts groupExpansion={}）',
    )
      .toHaveAttribute('aria-expanded', 'true', { timeout: 10_000 })
      .catch(async () => {
        // 二轮重试（M1 首跑实测：首轮点击静默不翻转——遮罩竞态/事件吞噬面；收口后再点）
        await ensureNoBlockingDialog(page)
        await page.keyboard.press('Escape').catch(() => undefined)
        await row.click()
        await expect(row, '项目组展开（二轮重试）').toHaveAttribute(
          'aria-expanded',
          'true',
          { timeout: 10_000 },
        )
      })
  }
  const before: string[] = await page.evaluate(() =>
    [...document.querySelectorAll('[data-row-key^="session:"]')]
      .map((r) => r.getAttribute('data-row-key'))
      .filter((k): k is string => k !== null),
  )
  await row.hover().catch(() => undefined)
  // 首选 DOM 级直点（行 hover 面在裁剪树内，locator 可见性过滤不稳）；aria 文案 locale
  // 耦合（中/英）——正则双语义；locator 径作挂载竞速兜底。
  const clicked = await page.evaluate(
    (rowKey) => {
      const el = document.querySelector(`[data-row-key="${rowKey}"]`)
      const btn = [...(el?.querySelectorAll('button[aria-label]') ?? [])].find(
        (b) =>
          /在.+新建会话|New session in /.test(
            b.getAttribute('aria-label') ?? '',
          ),
      )
      if (btn === undefined) return false
      ;(btn as HTMLButtonElement).click()
      return true
    },
    await row.getAttribute('data-row-key'),
  )
  if (!clicked) {
    const btn = row
      .locator(
        'button[aria-label*="新建会话"], button[aria-label*="New session in"]',
      )
      .first()
    await expect(btn, '行内新建会话钮在场（官方行 hover 呈现面）')
      .toBeVisible({ timeout: 10_000 })
      .catch(() => undefined)
    await btn.click({ timeout: 5_000 }).catch(() => undefined)
  }
  // 有界差集轮询（fix-2 bug 1bbdb592）：250ms 步进、30s 上界，null = 无新行键（合法——
  // 官方 blank 复用），替代 waitForFunction（null falsy 恒轮询→超时抛错→回退死代码）。
  const SESSION_DIFF_TIMEOUT_MS = 30_000
  const SESSION_DIFF_INTERVAL_MS = 250
  let newRowKey: string | null = null
  for (
    const deadline = Date.now() + SESSION_DIFF_TIMEOUT_MS;
    Date.now() < deadline;

  ) {
    const keys = await page.evaluate(() =>
      [...document.querySelectorAll('[data-row-key^="session:"]')]
        .map((r) => r.getAttribute('data-row-key'))
        .filter((k): k is string => k !== null),
    )
    newRowKey = findNewSessionKey(before, keys)
    if (newRowKey !== null) break
    await page.waitForTimeout(SESSION_DIFF_INTERVAL_MS)
  }
  if (newRowKey === null) {
    // 官方 blank 复用语义（1.27 判例口径）：注册随动 blank 已在场时 startSession 复用
    // 当前 blank、不产生新行键——回退组内既有会话行（blank 行 = 复用载体），组作用域
    // 优先（工作区行后首个 session: 行），全树首个兜底（原语义保持）。
    const rowKey = await row.getAttribute('data-row-key')
    if (rowKey !== null) {
      const allRowKeys = await page.evaluate(() =>
        [...document.querySelectorAll('[data-row-key]')]
          .map((r) => r.getAttribute('data-row-key'))
          .filter((k): k is string => k !== null),
      )
      const groupKey = groupSessionKeyOf(allRowKeys, rowKey)
      if (groupKey !== null) return page.locator(`[data-row-key="${groupKey}"]`)
    }
    const existing = page.locator('[data-row-key^="session:"]')
    if ((await existing.count()) > 0) return existing.first()
    throw new Error(`建会话后组内无新会话行（project="${project.name}"）`)
  }
  return page.locator(`[data-row-key="${newRowKey}"]`)
}

/**
 * fix-10 会话绑定收敛门（探针实证——注册与官方会话物化竞速：胜者 ~30s 内
 * data-conversation-content 绑上 data-conversation-session；败者恒 hero/headerSessionless，
 * corner 槽 ExpandButton 无载体恒缺席）。绑定期 15s；缺席则经官方建会话入口强制物化
 * （e2e-sidebar-anchor-migration：兜底径改走官方 WorkspaceBrowser 行内新建会话——
 * 原产品行尾 action 锚已随影子退役），再等 30s。返回绑定是否收敛（调用方自行决定放行语义）。
 * fix-2 增补第二兜底：回放环境实证（bug 4af56ed4 探针）hero 工作区芯片未锚定时行尾
 * 行动点击不物化——先经 hero「选择工作区」picker 选中项目行挂芯片，再经官方建会话入口
 * 创建活跃会话（空白会话同样承载 corner 槽），后再等 30s。
 */
export async function ensureOfficialSessionBound(page: Page): Promise<boolean> {
  const bound = () =>
    document
      .querySelector('[data-conversation-content]')
      ?.hasAttribute('data-conversation-session') === true
  if (
    await page
      .waitForFunction(bound, undefined, { timeout: 15_000 })
      .then(() => true)
      .catch(() => false)
  )
    return true
  // 兜底一：官方 WorkspaceBrowser 行内建会话（DOM 级直点 onClick 载体——候选钮在侧栏行
  // hover 面/裁剪树内，locator 可见性过滤不稳；首个非桶工作区行先展开再点行内钮）
  await page
    .evaluate(() => {
      const rows = [
        ...document.querySelectorAll('[data-row-key^="workspace:"]'),
      ].filter((r) => (r.getAttribute('data-row-key') ?? '') !== 'workspace:')
      const row =
        rows.find((r) => r.getAttribute('aria-expanded') !== 'true') ?? rows[0]
      row?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      const btn = [
        ...document.querySelectorAll(
          '[data-row-key^="workspace:"] button[aria-label]',
        ),
      ].find((b) =>
        /在.+新建会话|New session in /.test(b.getAttribute('aria-label') ?? ''),
      )
      if (btn === undefined) return
      ;(btn as HTMLButtonElement).click()
    })
    .catch(() => undefined)
  if (
    await page
      .waitForFunction(bound, undefined, { timeout: 15_000 })
      .then(() => true)
      .catch(() => false)
  )
    return true
  // 兜底二（fix-2）：hero「选择工作区」picker 选中首个项目行挂芯片（run10 探针实证：
  // picker 开 + 行点击命中；芯片锚 = [data-dswt-hero-trigger]，bug-hero spec ① 同径）
  // → 官方行内新建会话创建活跃会话（壳顶「新建会话」仅落引导态不绑定——run10 实证）
  // → 等绑定。
  await page
    .locator('button[aria-label="选择工作区"]')
    .first()
    .click({ timeout: 15_000 })
    .catch(() => undefined)
  await page
    .locator(
      '.dswf-hero-picker-list button, .dswf-hero-picker-list [role="option"]',
    )
    .filter({ hasNotText: '添加项目' })
    .first()
    .click({ timeout: 15_000 })
    .catch(() => undefined)
  await page
    .locator('[data-dswt-hero-trigger]')
    .first()
    .waitFor({ state: 'visible', timeout: 30_000 })
    .catch(() => undefined)
  await page
    .evaluate(() => {
      const row = [
        ...document.querySelectorAll('[data-row-key^="workspace:"]'),
      ].find((r) => (r.getAttribute('data-row-key') ?? '') !== 'workspace:')
      row?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      const btn = [
        ...document.querySelectorAll(
          '[data-row-key^="workspace:"] button[aria-label]',
        ),
      ].find((b) =>
        /在.+新建会话|New session in /.test(b.getAttribute('aria-label') ?? ''),
      )
      if (btn === undefined) return
      ;(btn as HTMLButtonElement).click()
    })
    .catch(() => undefined)
  return page
    .waitForFunction(bound, undefined, { timeout: 30_000 })
    .then(() => true)
    .catch(() => false)
}

/**
 * 右栏展开前置（5.2 实测口径）：零开页签态右栏官方休眠——会话面 corner「打开右侧边栏」
 * 钮承载 reveal（aria 文案非 data-* 台账锚，留字面量）。已展开 = 幂等跳过。
 * fix-7 前置收敛门：展开钮 = 官方 ui-sidebar-right ExpandButton（conversation.session.header
 * .corner 注入——官方会话面板被选中 + 面内有会话才渲染）。全部消费面位于 registerProject
 * 之后（注册成功 → projects 写推送 → 工作台 phase 翻 session → heroPanelDrive
 * selectPanel(null) 官方面板选中）——先等相位驱动收敛再断言展开钮（消除「注册驱动 + 首用
 * 会话面就位」竞态的盲等；门超时静默放行原断言——语义零改，只吃时序）。
 */
export async function revealRightbar(page: Page): Promise<void> {
  // fix-2 摘除 fix-1 误判捷径：SIDEBAR_COLLAPSE_BUTTON（aria「收起侧边栏」）= 官方左栏
  // sidebar toggle 词条（anchors.ts 分区口径），与右栏展开态零因果——「暂无会话」态右栏
  // 仍休眠，捷径提前返回致 openOverviewDock 概览入口恒缺席（bug 4af56ed4）。展开判定
  // 只认 RIGHTBAR_COL 可见；不可见即走完整 reveal 径（会话物化兜底 + 展开钮点击）。
  if (
    (await page
      .locator(RIGHTBAR_COL)
      .first()
      .isVisible()
      .catch(() => false)) === true
  )
    return
  await page
    .waitForFunction(
      () =>
        document
          .querySelector('[data-dswf-workbench]')
          ?.getAttribute('data-dswf-phase') === 'session',
      undefined,
      { timeout: 60_000 },
    )
    .catch(() => undefined)
  // fix-10 收敛门（探针实证——注册与官方会话物化竞速，败者 corner ExpandButton 恒缺席）：
  // 先等官方会话视图绑上会话（绑定期 + 新建会话兜底）再断言展开钮。
  await ensureOfficialSessionBound(page)
  const expand = page.locator('button[aria-label="打开右侧边栏"]').first()
  await expect(expand, '右栏休眠态展开钮在场（banner 面）').toBeVisible({
    timeout: 30_000,
  })
  await expand.click()
  await expect(
    page.locator(RIGHTBAR_COLLAPSED),
    '右栏展开（休眠标记退场）',
  ).toHaveCount(0, { timeout: 30_000 })
  await expect(page.locator(RIGHTBAR_COL).first()).toBeVisible({
    timeout: 30_000,
  })
}

/** 重复 reveal 轮数（fix-2：入口水化缺席时重走 reveal 物化径——首轮会话竞速败者兜底窗） */
const REVEAL_RETRY = 3

/**
 * 右栏 dock 概览 tab 开启（5.2——M2 dswf-overview body 挂载门）。先 reveal 右栏（休眠
 * 常态）。两入口按在场性择一：
 *   · strip 页签（已开过的概览 tab——reveal 激活，非重开；keyed body 非激活即卸载，
 *     文档 tab 激活期 OV_PANEL 不在场是常态）；
 *   · 官方开始页 guide 入口卡（首开径——产品 sidebarRightTabs.register guide entry
 *     order 0 最前；title = locale『项目概览』——locale 文案非 data-* 台账锚，留字面量）。
 * 已激活（body 在场）= 幂等直接返回。
 * 两入口互斥呈现（tab 已开 = strip 在、guide 卡恒缺席）——reveal 后 strip 水化有时差，
 * 短窗先等其一在场再择一（瞬时 isVisible 会误落 guide 分支 → tab 已开时入口卡 30s 空等
 * ——fix-3 会话行回访后右栏收起再 reveal 的实证形态）。
 */
export async function openOverviewDock(page: Page): Promise<void> {
  if (
    (await page
      .locator(OV_PANEL)
      .first()
      .isVisible()
      .catch(() => false)) === true
  )
    return
  const stripTab = page
    .locator(DOCKKIT_STRIP_TAB)
    .filter({ hasText: /项目概览|任务概览/ })
    .first()
  const entry = page
    .locator(RIGHTBAR_COL)
    .locator('button', { hasText: /项目概览|任务概览/ })
    .first()
  // fix-2 重试形态：reveal 后入口未水化（右栏休眠/零内容——revealRightbar 内会话物化竞速
  // 败者窗）时重走 reveal 物化径再等入口，限 REVEAL_RETRY 轮，取代「仅判右栏展开」的
  // 一次性时序假设。
  for (let attempt = 0; attempt < REVEAL_RETRY; attempt++) {
    await revealRightbar(page)
    const appeared = await stripTab
      .or(entry)
      .waitFor({ state: 'visible', timeout: 10_000 })
      .then(() => true)
      .catch(() => false)
    if (appeared) break
  }
  await expect(
    stripTab.or(entry),
    '右栏 dock 概览入口在场（strip 页签 | guide 入口卡）',
  ).toBeVisible({ timeout: 10_000 })
  if ((await stripTab.isVisible().catch(() => false)) === true) {
    await stripTab.click()
  } else {
    await entry.click()
  }
  await expect(
    page.locator(OV_PANEL).first(),
    '概览 tab body 挂载（dswf-overview）',
  ).toBeVisible({ timeout: 30_000 })
}

/**
 * 会话相位添加项目入口（fix-8 锚迁移：侧栏「＋」入口随 37fef243 收敛退役——
 * 空态 CTA 之外唯一残存添加径 = hero 芯片弹层 footer「添加项目…」）。composer 宿主在场的
 * 会话相位打开弹层 → 点 footer 项 → 注册两段模态 browser 相位就位。
 */
export async function openAddProjectViaHeroMenu(page: Page): Promise<void> {
  // 双径（fix-8 入口锚迁移）：侧栏空态「添加项目」CTA 在场优先（37fef243 收敛后唯一残存
  // 添加入口——注册后侧栏空态形态亦承载）；缺席 = 会话相位 hero 芯片弹层 footer 径。
  const { CTA_ADD_PROJECT } = await import('./anchors.js')
  const cta = page.locator(CTA_ADD_PROJECT).first()
  if ((await cta.isVisible().catch(() => false)) === true) {
    await cta.click()
    await expect(
      page.locator(addProjectPhase('browser')),
      '添加项目模态 browser 相位（注册流入口）',
    ).toBeVisible({ timeout: 30_000 })
    return
  }
  const composer = page.locator(COMPOSER_INPUT).last()
  await expect(composer, '官方会话面 composer 在场（chip 宿主）').toBeVisible({
    timeout: 60_000,
  })
  // 晚到模态处置（openRealSession 同径）：零凭据形态 API Key onboarding 可晚挂 mask 拦 chip 点击
  const { ensureNoBlockingDialog } = await import('./modals.js')
  await ensureNoBlockingDialog(page)
  // 弹层锚双锚（fix-3② 判别——bug 5ea038be 同族收编：官方 Menu role=menu ∪ 产品
  // .dswf-hero-picker-list 同体在场；单锚在官方 Menu portal 面下会漏）
  const menu = page.locator('[role="menu"], .dswf-hero-picker-list').first()
  // 产品芯片锚 = data-dswt-hero-trigger（bug-hero 判例锚——官方 blank composer 自带同名
  // aria「选择工作区」钮，aria .first() 会误中官方面；触发器锚唯一定位产品弹层宿主；
  // 缺席回退 aria 面——hero 相位变体）
  const chip = page.locator('[data-dswt-hero-trigger]').first()
  const chipTarget =
    (await chip.isVisible().catch(() => false)) === true
      ? chip
      : page.locator('button[aria-label="选择工作区"]').first()
  // 开边沿有界重开（fix-3② 判别——开请求可被瞬时吞没：owner pickerOpen 翻转后 Menu 外点/
  // blur 收口或 addOnly 陈旧空集 openAdd→onClose；探针实证锚契约完好，开成时双锚同体）。
  // 快轮询 2s×5 有界补点（芯片点击 = 开关翻转，仅弹层缺席时补点，已开零打扰）——
  // selectWorkspaceViaChip（rpc.ts）同型，语义零改。
  const menuVisible = (timeout: number): Promise<boolean> =>
    menu
      .waitFor({ state: 'visible', timeout })
      .then(() => true)
      .catch(() => false)
  // 模态在场侦测（fix-3② 补形）：弹层空集 addIsTheOnlyEntry 效应直达 = openAdd→onClose
  // 直接开注册模态（hero-workspace-picker addOnly——弹层不呈现），芯片点击命中此形时
  // browser 相位已在场，点「添加项目…」菜单项的路径整段跳过（终态断言同归）。
  const modalUp = (): Promise<boolean> =>
    page
      .locator(addProjectPhase('browser'))
      .first()
      .waitFor({ state: 'visible', timeout: 2_000 })
      .then(() => true)
      .catch(() => false)
  if (!(await menuVisible(2_000)) && !(await modalUp())) {
    for (
      let attempt = 0;
      attempt < 5 && !(await menuVisible(2_000)) && !(await modalUp());
      attempt++
    ) {
      await ensureNoBlockingDialog(page)
      await chipTarget.click()
    }
  }
  if ((await modalUp()) === false) {
    await expect(menu, 'hero 芯片弹层卡在场').toBeVisible({ timeout: 10_000 })
    await menu
      .locator('[role="menuitem"]', { hasText: '添加项目…' })
      .first()
      .click()
  }
  await expect(
    page.locator(addProjectPhase('browser')),
    '添加项目模态 browser 相位（注册流入口）',
  ).toBeVisible({ timeout: 30_000 })
}
