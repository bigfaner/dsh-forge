// @feature:dsh-forge-p1-mvp @web-e2e
// 【批次五裁定（e2e-fast-shared-launch）】保留原形态，不迁共享 launch fixture：安装器链
// （beforeAll NSIS 静默安装 + 安装产物 dsh-forge.exe 直启 + launchElectron 破坏启动面 +
// contract 机器复位纪律/破坏-恢复测试序）与 launchHost 共享会话生命周期（dev profile、
// fixture 自管 userData、用例间不 closeApp）整体不相容——同一 spec 级会话形态（单 launch
// 冷启一次提速本体）在本文件不成立（四 Outcome 互斥环境态按测试序承载）。
// gen-test-scripts 产物 —— Journey: installer-smoke（T-test-gen-scripts）。
// 断言源 = docs/features/dsh-forge-p1-mvp/testing/installer-smoke/contracts/step-{1..4}-*.md
// （eval-contract 1072/1150 通过）。
//
// 载体：NSIS 静默安装一次（beforeAll，文件级共享——四 Outcome 互斥环境态按 contract
// 「机器复位纪律」以测试序 + 破坏-恢复承载）→ 对安装产物跑 Playwright `_electron`。
//
// 归并注记（fix-37 ④）：原 e2e/specs/installer-smoke.spec.ts（任务 4.3 产物——安装/启动/
// 主界面三步 + 会话面板可用）覆盖面已并入本套件（双跑分钟级 NSIS 链终结——installer 链
// 单跑）：①安装/--check 与 ②启动零错（manifest + profile 四文件 + 插件行内容 + state.db）
// 归 beforeAll + 冒烟前半；③主界面三区 = 冒烟前半 Step 3 超集；④会话面板可用 = 冒烟后半
// 超集（注册 + composer 芯片流 + 回显 + 空提交拦截）。fail-fast 差异面（Step2c 破坏启动
// 路径）保留在本套件。SMOKE-LEDGER §6 G2 台账行随迁。
//
// 已知环境坑（4.1/4.3 实测，沿既有 spec 同径）：NSIS 载荷物化走 %TEMP%（盘余量不足 =
// 静默 exit 2 零输出）→ TEMP/TMP 统一重定向数据盘短路径根；MAX_PATH 260 → 盘根短前缀。
//
// 留痕 skip：Step 2b offline-launch-self-sufficient——断网观察通道 UNKNOWN（contract
// fact E2E_INFRA：无网络请求记录器设施，落地前不臆断通道）。
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect, type Page } from '@playwright/test'

// 【再禁用 2026-11-04 14:57；fix-4 后维持】fix-3（2b302624）静态全绿但真机仍复现强杀本 GUI
// ——fix-4 根因二查（纯静态）：14:51 产物自身已路径域（安装/卸载两上下文 PPO 展开均零按名
// taskkill），真机杀手 = installSection uninstallOldVersion 拉起机器注册的旧版卸载器
// （app-builder-lib installUtil.nsh ExecWait，appId 派生 HKCU 键跨版本恒定——冒烟静默安装
// 即对真机 GUI 本尊安装目录执行旧卸载器，查杀 + 反卸真机安装）。上游行为无宏缝可接管，
// 该径真机执行取证归 CI/停机窗口（bug 0ebcc9f8 / 167b5121 链）；本 spec 维持留痕 skip
//（用户硬禁令：GUI 运行期禁止 NSIS 静默安装）。复位纪律已改 rmSync（fix-4）。
test.skip(true, 'installer-smoke 维持禁用：uninstallOldVersion 拉起机器旧卸载器径未隔离（fix-4 静态裁定，执行取证归 CI/停机窗口）')
import { closeApp, launchElectron, launchHost } from '../../support/launch.js'
import { decodeSessionFile, findFixtureSession, sessionLogById, type SessionEvent } from '../../support/session-files.js'
import { forgeInvoke } from '../../support/rpc.js'
import {
  CTA_ADD_PROJECT,
  COMPOSER_INPUT,
  CONVERSATION_CONTENT,
  CONVERSATION_HEADER,
  HERO,
  KNOWLEDGE_ENTRY,
  MAIN_CONVERSATION,
  NAV_SHELL,
  RIGHTBAR_COLLAPSED,
  SIDEBAR_WORKSPACES_SLOT,
  WORKSPACE_UNGROUPED_BUCKET_ROW_KEY,
  WORKBENCH,
  workbenchOfView,
} from '../../support/anchors.js'

const ROOT = join(fileURLToPath(import.meta.url), '..', '..', '..', '..')
const INSTALLER_DIR = join(ROOT, 'release', 'installer')
const ASSEMBLE_SCRIPT = join(ROOT, 'scripts', 'assemble-installer-resources.mjs')
const SMOKE_ROOT = join(`${ROOT.split('\\')[0]}\\`, 'dsh-forge-smoke')
const PROFILE_FILES = ['cordis.patch.yml', 'package.json', 'pnpm-workspace.yaml', 'cordis.yml'] as const

/** NSIS 安装包定位（未构建即整套留痕 skip） */
function locateInstaller(): string | undefined {
  if (!existsSync(INSTALLER_DIR)) return undefined
  return readdirSync(INSTALLER_DIR).find((f) => /^dsh-forge-.+-win-x64\.exe$/.test(f))
}

/** 文件级安装态（beforeAll 建立——单 worker 串行消费） */
const installState: { exe?: string; installDir?: string; tmp?: string } = {}

test.beforeAll(async () => {
  // NSIS 安装分钟级——扩本 hook 所属 test 的超时预算（beforeAll 计入首 test 时限）
  test.setTimeout(900_000)
  const installerExe = locateInstaller()
  if (installerExe === undefined) return // 各 test 以 installState 判 skip
  const base = join(SMOKE_ROOT, `p1mvp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`)
  const installDir = join(base, 'app')
  const zTmp = join(base, 'tmp')
  mkdirSync(zTmp, { recursive: true })
  // Step 1 success：运行安装包——静默安装退出码 0 + 收尾件齐全 + --check 关键文件自证
  const install = spawnSync(join(INSTALLER_DIR, installerExe), ['/S', `/D=${installDir}`], {
    timeout: 600_000,
    env: { ...process.env, TEMP: zTmp, TMP: zTmp },
  })
  expect(
    install.status,
    `NSIS 静默安装退出码非 0（失败/回滚面）：stderr=${String(install.stderr)}`,
  ).toBe(0)
  await expect
    .poll(
      () => {
        const uninstaller =
          existsSync(installDir) &&
          readdirSync(installDir).some((f) => f.startsWith('Uninstall') && f.endsWith('.exe'))
        return existsSync(join(installDir, 'resources', 'staging-manifest.json')) && uninstaller
      },
      { timeout: 480_000, intervals: [3_000] },
    )
    .toBe(true)
  expect(existsSync(join(installDir, 'dsh-forge.exe')), '应用启动入口就位（主 exe——Step 2 行使）').toBe(true)
  const check = spawnSync('node', [ASSEMBLE_SCRIPT, '--check', join(installDir, 'resources')], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60_000,
  })
  expect(check.status, `安装后 resources --check 失败：${check.stdout}${check.stderr}`).toBe(0)
  expect(check.stdout).toContain('STAGING_CHECK_OK')
  installState.exe = join(installDir, 'dsh-forge.exe')
  installState.installDir = installDir
  installState.tmp = zTmp
})

test.afterAll(async () => {
  // fix-4（bug 0ebcc9f8）机器复位纪律：禁跑卸载器，rmSync 目录直收。卸载器静默执行
  // 属按名查杀残留面——修复前构建的卸载器 un.checkAppRunning 仍按
  // 名/其自身 INSTDIR 查杀 dsh-forge.exe；复位纪律不得依赖任何卸载器二进制。
  const installDir = installState.installDir
  if (installDir === undefined) return
  rmSync(join(installDir, '..'), { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
})

// 官方首启「预览版说明」预免 = 产品 boot overlay 内置等值确认（fix-12）——安装形态裸跑。

/** 安装形态启动（安装后 exe 直启 + TEMP/TMP 隔离 + 120s 慢盘就绪窗——e2e/support
 *  launchHost 的安装形态消费） */
async function launchInstalled(
  exe: string,
  userData: string,
  tmp: string,
  options?: { readonly dismiss?: boolean },
) {
  return launchHost({
    userData,
    executablePath: exe,
    devProfile: false,
    dismiss: options?.dismiss ?? true, // 零 UI boot 传 false（毒化面防护）
    env: { TEMP: tmp, TMP: tmp },
    // fix-7：firstWindow 随安装形态慢盘窗（launch.ts 契约「安装形态 120s」——缺省缺席即
    // playwright 30s 界，installed exe 直启两轮池同界超时实证 31.3s/31.1s；boot 链后续
    // 三门本就 120s/120s/60s——本行为契约缺项补齐，非窗口放宽）
    timeouts: { firstWindow: 120_000, bootReady: 120_000, loaderLive: 120_000, workbenchVisible: 60_000 },
  })
}

/** 夹具工作区会话事件集（无会话文件 = 空数组——两态皆零消息口径；e2e/support 解码族组装） */
function fixtureSessionEvents(dshHome: string, segment: string): readonly SessionEvent[] {
  const found = findFixtureSession(dshHome, segment)
  if (found === undefined) return []
  const log = sessionLogById(dshHome, found.sessionId)
  return log !== undefined ? decodeSessionFile(log) : []
}

/** 首次安装冒烟的 userData（second-launch 复用——冷重启前置） */
const smokeUserData: { dir?: string } = {}

// ─────────────────────────────────────────────────────────────────────────────
// 旅程冒烟·前半（Step 1 beforeAll + Step 2 启动零错 + Step 3 主界面可达）：
// 零 UI 交互（不收首启模态——收起动作写 dsh 侧客户态，同 userData 后续 boot 存在
// 工作台挂载竞态，实测坑；模态在场不影响 DOM 断言）。Step 4 面板走查 = 后续测试
// （同 userData 链路末位 UI boot），second-launch 冷重启插在其间（零 UI boot）。
// ─────────────────────────────────────────────────────────────────────────────
test('@web-e2e @p1mvp installer-smoke·冒烟前半：安装→启动零错→主界面可达（零 UI 交互）', async () => {
  const exe = installState.exe
  const tmp = installState.tmp
  test.skip(exe === undefined, 'NSIS 安装包未构建——先执行 pnpm dist:win（beforeAll 定位失败，整套留痕 skip）')
  test.setTimeout(420_000)
  const userData = mkdtempSync(join(SMOKE_ROOT, 'p1mvp-ud-'))
  smokeUserData.dir = userData
  let app: Awaited<ReturnType<typeof launchInstalled>>['app'] | undefined
  try {
    // ── Step 2 success：安装后 exe 直启——装载在等待窗口内完成、无报错弹窗、无白屏 ──
    const launched = await launchInstalled(exe as string, userData, tmp as string, { dismiss: false })
    app = launched.app
    const pageErrors = launched.pageErrors
    const page = launched.page
    // 白屏拦截面：boot manifest 注入（壳掌舵）+ 工作台可见（launchHost 就绪链已含——
    // manifest 断言为 AC3 载体独立面）
    const manifest = (await page.evaluate(() =>
      (window as unknown as { dshForge: { getBootManifest(): Promise<{ url: string; injections: unknown[] }> } })
        .dshForge.getBootManifest(),
    )) as { url: string; injections: unknown[] }
    expect(manifest.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\//)
    expect(manifest.injections.length).toBeGreaterThan(0)
    await expect(page.locator(WORKBENCH).first()).toBeVisible({ timeout: 60_000 })
    // 首启落地 profile（安装形态真实落地链回归——fix-37 ④ 归并面：4.3 套件的插件行内容
    // 断言随迁：patch 含 @dsh-forge/core 产品行；knowledge 行携带——knowledge-stage1
    // 1.9 A5 重开放：用户层全局行 + 随包（PRODUCT_PLUGINS userLayerRow: true））
    for (const f of PROFILE_FILES) {
      expect(existsSync(join(userData, 'profile', f)), `首启落地 profile/${f}`).toBe(true)
    }
    const patch = readFileSync(join(userData, 'profile', 'cordis.patch.yml'), 'utf8')
    expect(patch, 'profile patch 含 @dsh-forge/core 产品插件行（4.3 归并断言）').toContain("name: '@dsh-forge/core'")
    expect(patch, 'profile patch 含 @dsh-forge/knowledge 插件行（1.9 A5 重开放——独立装底稿携带）').toContain("name: '@dsh-forge/knowledge'")
    expect(existsSync(join(userData, 'state.db')), 'state.db 落盘（SQLite 句柄已开）').toBe(true)

    // ── Step 3 success：主界面可达——三区工作台骨架（零项目 hero 确定相位） ──
    await expect(page.locator(NAV_SHELL).first(), '左栏导航 rail 入口在位').toBeVisible({ timeout: 30_000 })
    await expect(page.locator(SIDEBAR_WORKSPACES_SLOT).first(), '官方工作区面板槽（左栏直渲区）').toBeVisible()
    // knowledge 1.9 A5 重开放：插件随包 + 用户层行装载 → 宿主插件位 true → 左栏
    // 「知识库」入口行登记（原 bug 2ffb0a82 隐藏态翻转——探测已改双形态两探针）
    await expect(page.locator(KNOWLEDGE_ENTRY).first(), '知识库入口（插件装载位 true = 在场）').toBeVisible({ timeout: 30_000 })
    await expect(
      page.locator(
        `[data-row-key^="workspace:"][role="treeitem"]:not([data-row-key="${WORKSPACE_UNGROUPED_BUCKET_ROW_KEY}"])`,
      ),
      '零项目态：项目树空（官方项目行定点，排除未分组桶行）',
    ).toHaveCount(0)
    // fix-7 定性收口（smoke-skeleton L44 同源矛盾）：view 镜像 = 官方面板态投影（hero 相位
    // 产品 'dswf-hero' 面板替换呈现 → 镜像恒 'hero'）；本组自带零项目 hero 确定相位（组题
    // 即证 + 下方 hero/CTA 断言组同真相）——镜像按相位断终态，无条件 session 断言退役。
    await expect(page.locator(workbenchOfView('hero')).first(), '中区结构位（hero 相位镜像终态）').toBeAttached()
    await expect(page.locator(HERO).first(), 'hero 空态 + CTA（零项目确定相位）').toBeVisible()
    await expect(page.locator(CTA_ADD_PROJECT)).toBeVisible()
    await expect(page.locator(RIGHTBAR_COLLAPSED).first(), '右栏默认收起（fix-23 官方右栏 frame 锚）').toBeAttached()
    expect(pageErrors, '全程无页面 JS 错误（pageerror 面）').toEqual([])
  } finally {
    if (app !== undefined) await closeApp(app)
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// 旅程冒烟·后半（Step 4 会话面板可用 + blank-send-blocked-min）——链路末位 UI boot
// ─────────────────────────────────────────────────────────────────────────────
test('@web-e2e @p1mvp installer-smoke·Step2d second-launch-consistent：冷重启同相位', async () => {
  const exe = installState.exe
  const tmp = installState.tmp
  test.skip(exe === undefined, 'NSIS 安装包未构建——留痕 skip（beforeAll 定位失败）')
  test.skip(smokeUserData.dir === undefined, '冒烟未执行（安装态缺失）——冷重启依赖首启终态')
  test.setTimeout(300_000)
  let app: Awaited<ReturnType<typeof launchInstalled>>['app'] | undefined
  try {
    // 同一安装入口 + 同一 userData（已初始化）冷重启——单实例锁无竞争（零 UI boot：
    // 本测试位于任何收模态 boot 之前——毒化面防护，见文件头注）
    const launched = await launchInstalled(exe as string, smokeUserData.dir as string, tmp as string, { dismiss: false })
    app = launched.app
    await expect(launched.page.locator(WORKBENCH).first()).toBeVisible({ timeout: 60_000 })
    // 与首次启动同相位（零项目 hero 确定相位——fact HERO_PHASE；注册走查在后续测试）
    await expect(launched.page.locator(WORKBENCH)).toHaveAttribute('data-dswf-phase', 'hero', { timeout: 30_000 })
    // 用户数据目录持久（无一次性首启依赖）：profile 四文件 + state.db 复在场
    for (const f of PROFILE_FILES) {
      expect(existsSync(join((smokeUserData.dir as string), 'profile', f)), `冷重启 profile/${f} 持久`).toBe(true)
    }
    expect(existsSync(join(smokeUserData.dir as string, 'state.db')), '冷重启 state.db 持久').toBe(true)
    expect(launched.pageErrors, '冷重启无首启异常回归（pageerror 面）').toEqual([])
  } finally {
    if (app !== undefined) await closeApp(app)
  }
})

test('@web-e2e @p1mvp installer-smoke·冒烟后半：会话面板可用（composer 回显 + 空提交拦截）', async () => {
  const exe = installState.exe
  const tmp = installState.tmp
  test.skip(exe === undefined, 'NSIS 安装包未构建——留痕 skip（beforeAll 定位失败）')
  test.skip(smokeUserData.dir === undefined, '冒烟前半未执行（安装态缺失）')
  test.setTimeout(600_000)
  const userData = smokeUserData.dir as string
  let app: Awaited<ReturnType<typeof launchInstalled>>['app'] | undefined
  try {
    const launched = await launchInstalled(exe as string, userData, tmp as string)
    app = launched.app
    const pageErrors = launched.pageErrors
    const page = launched.page
    // ── Step 4 success：会话面板可用（输入区可聚焦、键入即回显——发送不走查） ──
    // 工作区夹具（userData 本体含 dsh-home——注册 dsh-home 父目录实体不进官方账本菜单，
    // 实测坑；沿既有 installer-smoke 同径：独立 fixture 目录）
    const projDir = join(userData, '..', 'smoke-proj-fixture')
    mkdirSync(projDir, { recursive: true })
    const registered = await forgeInvoke<{ projectId: string; workspaceId: string }>(page, 'forge:projects/register', {
      workspaceDir: projDir,
      name: 'smoke-proj',
      forgeDir: join(projDir, '.forge'),
    })
    expect(registered.projectId, '安装形态注册落库（IPC → core 双服务 → registry → SQLite 全链）').toBeTruthy()
    await expect(page.locator(WORKBENCH)).toHaveAttribute('data-dswf-phase', 'session', { timeout: 60_000 })
    await expect(page.locator(MAIN_CONVERSATION).first(), '官方会话面渲染（fix-25）').toBeVisible({ timeout: 30_000 })
    await expect(page.locator(CONVERSATION_HEADER).first(), '官方头部链渲染点在场').toBeAttached()
    // 新会话入口：composer 工作区芯片流（首装真实路径——rail 钮锚跟随回跳归单测 pin）
    const composer = page.locator(COMPOSER_INPUT).last()
    await expect(composer).toBeVisible({ timeout: 30_000 })
    const chip = page.locator('button', { hasText: /^默认工作区$|^选择工作区$/ }).first()
    await expect(chip).toBeVisible({ timeout: 30_000 })
    // 菜单 = 开启瞬间的账本快照——注册实体经官方订阅传播有滞后，重开轮询（≤45s）
    const menu = page.locator('[role="menu"]').first()
    const wsItem = menu
      .locator('button, [role="menuitem"], [role="menuitemradio"], [role="option"]')
      .filter({ hasText: 'smoke-proj' })
      .first()
    let listed = false
    for (let i = 0; i < 9 && !listed; i++) {
      await chip.click()
      await expect(menu).toBeVisible({ timeout: 15_000 })
      listed = await wsItem.isVisible().catch(() => false)
      if (!listed) {
        await page.keyboard.press('Escape')
        await page.waitForTimeout(4_000)
      }
    }
    expect(listed, '注册工作区在列（安装形态 dsh create 实体——账本传播收敛）').toBe(true)
    await wsItem.click()
    await expect(page.locator(CONVERSATION_CONTENT).first(), '会话面接管（新会话就绪）').toBeAttached({ timeout: 30_000 })
    // 可用判据：输入区可聚焦、键入字符即回显
    // fix-2 定性收口（win-unpacked 同 runtime 树真机探针复现）：composer = shell Lexical
    // contenteditable（editable = live && !locked && !machineBusy），键入零回显非产品缺陷
    // ——原失败为会话 input binding 未收敛即键入的偶发竞态（探针证据：contentEditable=true
    // 即时在场、insertText 即时回显、零 pageerror）。键入前等可编辑态收敛（30s 门），断言
    // 语义不变（回显仍实键入实测）。
    await page
      .waitForFunction(
        () => {
          const els = document.querySelectorAll<HTMLElement>('[data-composer-input]')
          return els.length > 0 && [...els].every((el) => el.isContentEditable)
        },
        undefined,
        { timeout: 30_000 },
      )
      .catch(() => undefined) // 收敛失败不预失败——下方回显断言承载真实判据
    // fix-10 收敛复跑实证：journey 语境下 wsItem 切换后 composer 重挂载竞态吃掉首次
    // click+insertText（单文件跑零复现）——回显读数带重试收敛（重聚焦重插，断言语义不变）
    let echoed = ''
    for (let attempt = 0; attempt < 5 && !echoed.includes('回显探针'); attempt++) {
      await composer.click()
      await page.keyboard.insertText('回显探针')
      echoed = await composer.evaluate((el) => (el as HTMLTextAreaElement).value ?? el.textContent ?? '')
      if (!echoed.includes('回显探针')) await page.waitForTimeout(3_000)
    }
    expect(echoed, '键入字符即回显（会话面板可用）').toContain('回显探针')

    // ── Step 4 Outcome "blank-send-blocked-min"（冒烟最小口径空提交拦截） ──
    // 账本级断言（空提交零消息零往返——官方 composer 占位/草稿文案随输入态显隐，
    // 转录文本等值断言不可用——载体适配，session-workbench 同径）
    // fix-7 机制修订（断言零触碰）：清稿改真实用户等径（Ctrl+A + Backspace——Lexical 经
    // beforeinput deleteContent 消费，编辑器状态同步）。原 `composer.fill('')` 对 Lexical
    // contenteditable 为 no-op（execCommand insertText 空串不删选区——编辑器状态不变），
    // 首个 Enter 把上一步 insertText 的「回显探针」当草稿提交（失败票据：user/message 内容
    // 逐字 = 前序 insertText 载体；同 run 回显断言绿 + krf Step3b 真实键入空提交拦截绿
    // ——产品行为无缺陷，纯测试工具面阻抗）。
    await composer.click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Enter')
    await page.keyboard.insertText('   ')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(2_000)
    const events = fixtureSessionEvents(join(userData, 'dsh-home'), 'smoke-proj-fixture')
    const nonSystem = events.filter((e) => e.type !== 'system/message')
    expect(nonSystem.filter((e) => /message/i.test(e.type)), '空提交零用户/助手消息（冒烟最小口径）').toHaveLength(0)
    expect(nonSystem.filter((e) => e.type === 'tool/call'), '空提交零 agent 往返').toHaveLength(0)
    expect(pageErrors, '全程无页面 JS 错误（pageerror 面）').toEqual([])
  } finally {
    if (app !== undefined) await closeApp(app)
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// Step 2 Outcome "launch-failure-fail-fast"（启动路径破坏 → 冒烟即判失败可检出）
// 破坏预置 = 文件级（rename resources 目录）；结束还原（contract 机器复位纪律）
// ─────────────────────────────────────────────────────────────────────────────
test('@web-e2e @p1mvp installer-smoke·Step2c launch-failure-fail-fast：破坏启动路径失败可检出', async () => {
  const exe = installState.exe
  const installDir = installState.installDir
  const tmp = installState.tmp
  test.skip(exe === undefined, 'NSIS 安装包未构建——留痕 skip（beforeAll 定位失败）')
  test.setTimeout(300_000)
  const resourcesDir = join(installDir as string, 'resources')
  const resourcesBackup = `${resourcesDir}.bak-p1mvp`
  renameSync(resourcesDir, resourcesBackup)
  let app: Awaited<ReturnType<typeof launchElectron>> | undefined
  try {
    // 运行时树缺失（resources 改名）→ 启动异常：进程退出 / 白屏无首屏——失败可检出即冒烟失败口径
    let failDetected = false
    try {
      app = await launchElectron({
        executablePath: exe as string,
        env: {
          DSH_FORGE_USER_DATA: mkdtempSync(join(SMOKE_ROOT, 'p1mvp-ud-')),
          TEMP: tmp as string,
          TMP: tmp as string,
        },
      })
      const page = await Promise.race([
        app.firstWindow() as Promise<Page>,
        new Promise<Page>((_, reject) => setTimeout(() => reject(new Error('no-window')), 60_000)),
      ]).catch(() => undefined)
      if (page === undefined) {
        failDetected = true // 进程级失败（无主窗口）
      } else {
        // 窗口在场则首屏必不在等待窗口内呈现（工作台不可达 = 冒烟失败判定成立）
        const visible = await page
          .locator(WORKBENCH)
          .first()
          .isVisible({ timeout: 60_000 })
          .catch(() => false)
        failDetected = !visible
      }
    } catch {
      failDetected = true // launch 即失败（运行时缺失硬失败——可见失败呈现 = OS 级进程退出）
    }
    expect(failDetected, '启动路径破坏 → 冒烟即判失败（首屏未在等待窗口内呈现/进程退出）').toBe(true)
  } finally {
    if (app !== undefined) await closeApp(app)
    // 机器复位：还原破坏预置（second-launch 等后续场景不受污染——contract 复位纪律）
    if (existsSync(resourcesBackup)) renameSync(resourcesBackup, resourcesDir)
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// 留痕 skip：Step 2b offline-launch-self-sufficient（观察通道 UNKNOWN）
// ─────────────────────────────────────────────────────────────────────────────
test('@web-e2e @p1mvp installer-smoke·Step2b offline-launch-self-sufficient（留痕 skip）', async () => {
  test.skip(
    true,
    '断网观察通道 UNKNOWN（contract fact E2E_INFRA：既有探针 = boot ready / RPC / UI / session log，无网络请求记录器；断网实现通道 OS 级/拦截桩均需 harness 提供）——留痕 skip，转正 = 请求监听设施落地；安装产物侧离线自足由 --check（Step 1 beforeAll）承载',
  )
})
