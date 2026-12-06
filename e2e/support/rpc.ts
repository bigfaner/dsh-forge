// e2e renderer RPC 面（fix-37 ① 收编）——forgeInvoke（×9 同体）/ invokeHeat /
// registerProject（RPC 直注 + 等待收敛）/ selectWorkspaceViaChip 单源。
// DTO 手抄面（ProjectSummaryLike/RegisterResultLike ×5——fix-37 ⑤）改 import contracts
// typed DTO（纯类型单源，两侧各自引包防 schema 漂移——TECH-rpc-002）。
import { join } from 'node:path'
import { expect, type Page } from '@playwright/test'
import type {
  ProjectSummary,
  RegisterResult,
} from '@dsh-forge/lib-api/dto/project'
import {
  COMPOSER_INPUT,
  HERO_WORKSPACE_CHIP_NAME,
  TAB_ITEM,
  workbenchOfView,
} from './anchors.js'
import { ensureNoBlockingDialog } from './modals.js'

/** renderer forge RPC 面（preload dshForge.invoke——信封 {ok,data} 由本面解包） */
export async function forgeInvoke<T>(
  page: Page,
  channel: string,
  payload?: unknown,
): Promise<T> {
  const data = await page.evaluate(
    async ({ ch, args }) => {
      const forge = (
        globalThis as {
          dshForge?: {
            invoke(
              c: string,
              p?: unknown,
            ): Promise<{ ok: boolean; data?: unknown; message?: string }>
          }
        }
      ).dshForge
      if (forge === undefined) throw new Error('dshForge preload 面缺席')
      const envelope = await forge.invoke(ch, args)
      if (!envelope.ok)
        throw new Error(`forge RPC ${ch} 失败：${JSON.stringify(envelope)}`)
      return envelope.data
    },
    { ch: channel, args: payload },
  )
  return data as T
}

/** heat 通道专用（Map 经 Playwright 通道退化为普通对象——页内先转 entries，Node 侧重建） */
export async function invokeHeat(
  page: Page,
  projectId: string,
): Promise<Map<number, number>> {
  const entries = await page.evaluate(async (id) => {
    const forge = (
      globalThis as {
        dshForge?: {
          invoke(
            c: string,
            p?: unknown,
          ): Promise<{ ok: boolean; data?: unknown; message?: string }>
        }
      }
    ).dshForge
    const envelope = await forge!.invoke('forge:knowledge/heat', {
      projectId: id,
    })
    if (!envelope.ok)
      throw new Error(`forge RPC heat 失败：${JSON.stringify(envelope)}`)
    const heat = envelope.data as Map<number, number>
    return heat instanceof Map
      ? [...heat.entries()]
      : Object.entries(heat as Record<string, number>).map(
          ([k, v]) => [Number(k), v] as [number, number],
        )
  }, projectId)
  return new Map(entries as readonly [number, number][])
}

/**
 * deriveTaskStoreDir typed-code 探针（疑似移动族契约门控——信封 error code 原样读出不解包）。
 * 返回 resolved(dir) / rejected(code)；code 缺席 = typed 信封丢失（产品侧缺陷探针）。
 */
export async function deriveTypedCode(
  page: Page,
  workspaceDir: string,
): Promise<
  | { state: 'resolved'; dir: string }
  | { state: 'rejected'; code: string | null }
> {
  return page.evaluate(async (ws) => {
    const forge = (
      globalThis as {
        dshForge?: {
          invoke(
            c: string,
            p?: unknown,
          ): Promise<{
            ok: boolean
            data?: { dir: string }
            error?: { code?: string }
          }>
        }
      }
    ).dshForge
    if (forge === undefined) return { state: 'rejected' as const, code: null }
    const envelope = await forge.invoke('forge:projects/deriveTaskStoreDir', {
      workspaceDir: ws,
    })
    return envelope.ok
      ? { state: 'resolved' as const, dir: envelope.data!.dir }
      : { state: 'rejected' as const, code: envelope.error?.code ?? null }
  }, workspaceDir)
}

/** 注册负载（输入同表单面——workspaceDir canonical 化由注册链承接） */
function registerPayload(dir: string, name: string): Record<string, string> {
  return {
    workspaceDir: dir,
    name,
    forgeDir: join(dir, '.forge'),
  }
}

/** RPC 直注注册——返回 RegisterResult（挂接/补偿语义断言面） */
export async function registerProjectRaw(
  page: Page,
  dir: string,
  name: string,
): Promise<RegisterResult> {
  return forgeInvoke<RegisterResult>(
    page,
    'forge:projects/register',
    registerPayload(dir, name),
  )
}

/**
 * RPC 直注注册 + 等待收敛——返回应用库行（ProjectSummary）。
 * 显式 expect toBeDefined（fix-37 ⑦：`projects.find(...)!` 非空断言 → 显式断言后收窄）。
 */
export async function registerProject(
  page: Page,
  dir: string,
  name: string,
): Promise<ProjectSummary> {
  const result = await forgeInvoke<{ projectId: string }>(
    page,
    'forge:projects/register',
    registerPayload(dir, name),
  )
  const projects = await forgeInvoke<readonly ProjectSummary[]>(
    page,
    'forge:projects/list',
  )
  const row = projects.find((p) => p.id === result.projectId)
  expect(row, `注册行入列（RPC 收敛——${name}）`).toBeDefined()
  return row as ProjectSummary
}

/**
 * composer 工作区芯片流（选定工作区 = 官方会话面新会话入口——installer/flywheel/krf/sw 同径）。
 * 菜单 = 开启瞬间的账本快照（注册实体传播滞后 → 需要时调用侧重开轮询）。
 *
 * 契约（1.8 显式化）：前置模态收口（ensureNoBlockingDialog）是本函数契约的一部分，非
 * 可选加固——共享 launch 零凭据形态下 API Key onboarding 可晚数十秒挂载、mask 恒拦
 * chip 点击（bug 09f5b987 族）。移除前置收口 = 破坏本函数在本 e2e 环境下的可用性。
 * hero chip 锚 = anchors.ts HERO_WORKSPACE_CHIP_NAME 单源（fixtures 复位判读同锚）。
 */
export async function selectWorkspaceViaChip(
  page: Page,
  workspaceName: string,
): Promise<void> {
  const composer = page.locator(COMPOSER_INPUT).last()
  await expect(composer, '官方会话面 composer 在场').toBeVisible({
    timeout: 60_000,
  })
  // 晚到模态防拦截（bug 09f5b987 族拦截面）：共享 launch 用例间零凭据模型失败面可晚
  // 数十秒挂载 API Key onboarding——mask 恒拦 chip 点击（30s click 超时实证）；chip 面
  // 单源前置收口（无模态零操作）。
  await ensureNoBlockingDialog(page)
  // Root cause: 项目绑定后芯片 innerText 是项目名、「选择工作区/默认工作区」在 aria-label
  // 可访问名（error-context.md:51 证 button "选择工作区": telem-obs-ws）——hasText 不匹配
  // aria-label，须走 getByRole name（可访问名，非 ^…$ 精确锚，带后缀仍命中）。
  const chip = page
    .getByRole('button', { name: HERO_WORKSPACE_CHIP_NAME })
    .first()
  await expect(chip).toBeVisible({ timeout: 30_000 })
  await chip.click()
  // Root cause（bug 5ea038be）: 开请求可被瞬时吞没（owner pickerOpen 翻转后 Menu 外点/
  // blur 收口或 addOnly 陈旧空集 openAdd→onClose）——1.49 失败快照芯片未 [expanded] 且树内
  // 无 role=menu，而探针实证弹层锚契约完好（开成时 role=menu + .dswf-hero-picker-list 同体
  // 在场、行集含注册项目）。故菜单锚 = 双锚兼容（官方 Menu role=menu ∪ 影子弹层卡
  // .dswf-hero-picker-list），开边沿未兑现则有界重开（重开轮询——芯片点击 = 开关翻转，
  // 仅在弹层缺席时补点，已开时零打扰）。
  const menu = page.locator('[role="menu"], .dswf-hero-picker-list').first()
  const menuVisible = (timeout: number) =>
    menu
      .waitFor({ state: 'visible', timeout })
      .then(() => true)
      .catch(() => false)
  if (!(await menuVisible(2_000))) {
    for (
      let attempt = 0;
      attempt < 4 && !(await menuVisible(2_000));
      attempt++
    ) {
      await chip.click()
    }
  }
  await expect(menu, `工作区弹层在场（${workspaceName}）`).toBeVisible({
    timeout: 5_000,
  })
  const item = menu
    .locator(
      'button, [role="menuitem"], [role="menuitemradio"], [role="option"]',
    )
    .filter({ hasText: workspaceName })
    .first()
  await expect(item, `夹具工作区在列（${workspaceName}）`).toBeVisible({
    timeout: 15_000,
  })
  await item.click()
  await expect(page.locator(workbenchOfView('session')).first()).toBeAttached()
}

/** 会话页签点击厂（TAB_ITEM + 文案过滤——对话/轨迹/知识召回三签） */
export function conversationTab(
  page: Page,
  text: string,
): ReturnType<Page['locator']> {
  return page.locator(TAB_ITEM, { hasText: text })
}
