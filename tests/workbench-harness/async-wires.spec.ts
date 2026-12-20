// 数据异步到达后连线不出现：?delayed=1 延迟读面复现真机时序
// ——挂载时无数据，随后到达；连线应出现且窗口（容器宽度）尺寸变化时重画。禁 window 监听，
// 断言锚一律 data-dswf-* 稳定属性。
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

test.use({ viewport: { width: 2200, height: 1200 } })

function control(page: Page, key: string, value: string) {
  return page.locator(
    `[data-dswf-ctl='${key}'][data-dswf-ctl-value='${value}']`,
  )
}

async function waitDelayedLoaded(page: Page): Promise<void> {
  // 全量套件串行跑时 vite 冷变换可能吃掉秒级——到货等待放宽到 20s（数据 400ms 到达为标称值）
  await expect(page.locator('[data-dswf-fx-delay-loaded]')).toHaveAttribute(
    'data-dswf-fx-delay-loaded',
    '',
    { timeout: 20_000 },
  )
}

async function firstPathD(page: Page, containerSel: string): Promise<string> {
  return page.evaluate((sel) => {
    const path = document.querySelector(`${sel} .dswf-lc-wires path`)
    if (!(path instanceof SVGPathElement)) return ''
    return path.getAttribute('d') ?? ''
  }, containerSel)
}

test('AC 连线视图：挂载时无数据、数据异步到达后连线出现', async ({ page }) => {
  await page.goto('/?delayed=1')
  await control(page, 'blocks', 'ac-wire').click()
  // 数据到货前：无连线（挂载时无数据——真机时序前提）
  await expect(page.locator('[data-dswf-ac-wire]')).toBeVisible()
  await waitDelayedLoaded(page)
  await expect(
    page.locator('[data-dswf-ac-wire] .dswf-acw-wires path'),
  ).toHaveCount(3)
})

test('Roadmap 详情浮层：数据异步到达后左列 AC 与右列里程碑连线出现', async ({
  page,
}) => {
  await page.goto('/?delayed=1')
  await control(page, 'blocks', 'detail-links').click()
  await page.locator('[data-dswf-rmd-real-open]').click()
  await expect(page.locator('[data-dswf-rmd]')).toBeVisible()
  await waitDelayedLoaded(page)
  // 真实形态夹具：m1 承载 AC-1、m2 承载 AC-2 → 2 条连线
  await expect(page.locator('[data-dswf-rmd] .dswf-lc-wires path')).toHaveCount(
    2,
  )
})

test('Spec 详情（真实 wire 形态）：records 不带判据、判据在 detail 顶层——异步到数后连线出现', async ({
  page,
}) => {
  await page.goto('/?delayed=1&wire-shape=real')
  await page.locator(`[data-dswf-spec-row='forge-workbench-panorama']`).click()
  // 到货锚：夹具 tasks.list 延迟 400ms 后打点（所见即所得——不靠超时猜）
  await expect(page.locator('[data-dswf-wire-real-loaded]')).toHaveCount(1, {
    timeout: 20_000,
  })
  // 判据 '四块区位排布（夹具）' 精确对齐 Goal AC → 1 条连线；修前 records 读不到判据 = 零连线
  await expect(
    page.locator('[data-dswf-ac-wire] .dswf-acw-wires path'),
  ).toHaveCount(1)
})

test('窗口（容器宽度）尺寸变化时连线重画', async ({ page }) => {
  await page.goto('/?delayed=1')
  await control(page, 'blocks', 'detail-links').click()
  await page.locator('[data-dswf-rmd-real-open]').click()
  await waitDelayedLoaded(page)
  await expect(page.locator('[data-dswf-rmd] .dswf-lc-wires path')).toHaveCount(
    2,
  )
  const dBefore = await firstPathD(page, '[data-dswf-rmd]')
  expect(dBefore, '连线 d 应非空').not.toBe('')

  // 窗口尺寸变化（浮层宽 = min(1120px, 100%)：窗口 2200→1000 收窄时浮层随窗口变窄 →
  // 容器宽变化 → 容器观测重画；放大到 2600 不改浮层宽——收窄方向才有几何变化）
  await page.setViewportSize({ width: 1000, height: 1200 })
  // 重画经 ResizeObserver 回调 + React commit 异步完成，同步读 path d 早于回调触发——
  // 必须条件等待「d 已变化」，不能收窄后立即读。
  await expect
    .poll(() => firstPathD(page, '[data-dswf-rmd]'), {
      message: `窗口 2200→1000 后连线应重画（前 ${dBefore}）`,
      timeout: 5_000,
    })
    .not.toBe(dBefore)
})
