// 独立壳真浏览器断言（fixture 模式，秒级快门，不挂 FORGE_COMBO_E2E=1）：
// 布局几何与断点、主题、激活态、会话位三态、四态覆盖层——断言锚一律 data-dswf-* 稳定属性，
// 禁文案正则与坐标点击；每条断言带状态后效断言。几何结果断言不落 vitest（无布局引擎）。
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

test.use({ viewport: { width: 2200, height: 1200 } })

const FRAME = '[data-dswf-workbench-frame]'
const BLOCKS = '[data-dswf-workbench-blocks]'
const SESSION = '[data-dswf-workbench-session]'
const OVERLAY = '[data-dswf-overlay]'

function control(page: Page, key: string, value: string) {
  return page.locator(
    `[data-dswf-ctl='${key}'][data-dswf-ctl-value='${value}']`,
  )
}

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => ({
    document:
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
    fixture:
      document.querySelector('[data-dswf-fixture-viewport]')?.scrollWidth ?? 0,
    fixtureClient:
      document.querySelector('[data-dswf-fixture-viewport]')?.clientWidth ?? 0,
  }))
  expect(overflow.document).toBeLessThanOrEqual(0)
  expect(overflow.fixture).toBeLessThanOrEqual(overflow.fixtureClient)
}

test('真实页面装配挂载：1440 预设并排、四占位块、无横向溢出', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator(FRAME)).toHaveAttribute(
    'data-dswf-arrange',
    'side-by-side',
  )
  await expect(page.locator(`${BLOCKS} [data-dswf-block]`)).toHaveCount(4)
  await assertNoHorizontalOverflow(page)
  // 状态后效：主区与顶栏落位，覆盖层默认不渲染
  await expect(page.locator('[data-dswf-workbench-main]')).toBeVisible()
  await expect(page.locator(OVERLAY)).toHaveCount(0)
})

test('宽度预设：788 → 纵向堆叠；2100 → 并排，双向均无横向溢出', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'width', '788').click()
  await expect(page.locator(FRAME)).toHaveAttribute(
    'data-dswf-arrange',
    'stacked',
  )
  await assertNoHorizontalOverflow(page)
  // 状态后效：控制条显示态跟随（所见即所得）
  await expect(control(page, 'width', '788')).toHaveAttribute(
    'data-dswf-ctl-selected',
    '',
  )

  await control(page, 'width', '2100').click()
  await expect(page.locator(FRAME)).toHaveAttribute(
    'data-dswf-arrange',
    'side-by-side',
  )
  await assertNoHorizontalOverflow(page)
  await expect(control(page, 'width', '2100')).toHaveAttribute(
    'data-dswf-ctl-selected',
    '',
  )
})

test('浅/深主题切换：body 属性与框架底色后效', async ({ page }) => {
  await page.goto('/')
  const bgBefore = await page
    .locator(FRAME)
    .evaluate((el) => getComputedStyle(el).backgroundColor)
  await control(page, 'theme', 'light').click()
  await expect(page.locator('body')).not.toHaveAttribute('data-ds-dark-theme')

  await control(page, 'theme', 'dark').click()
  await expect(page.locator('body')).toHaveAttribute('data-ds-dark-theme', '')
  // 状态后效：框架实际底色随官方暗色令牌切换
  await expect
    .poll(async () =>
      page
        .locator(FRAME)
        .evaluate((el) => getComputedStyle(el).backgroundColor),
    )
    .not.toBe(bgBefore)
})

test('激活/非激活切换：data-dswf-active 随显示态增减', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator(FRAME)).toHaveAttribute('data-dswf-active', '')
  await control(page, 'active', 'off').click()
  await expect(page.locator(FRAME)).not.toHaveAttribute('data-dswf-active')
  await expect(page.locator('[data-dswf-fixture-bar]')).toHaveAttribute(
    'data-dswf-fixture-active',
    'off',
  )
  await control(page, 'active', 'on').click()
  await expect(page.locator(FRAME)).toHaveAttribute('data-dswf-active', '')
})

test('会话位三态：可见节点 / 隐藏节点 / 空位', async ({ page }) => {
  await page.goto('/')

  await control(page, 'session', 'visible').click()
  await expect(page.locator(SESSION)).toBeVisible()
  await expect(page.locator('[data-dswf-fixture-session-node]')).toBeVisible()

  await control(page, 'session', 'hidden').click()
  // 状态后效：节点仍在会话位内但不显示（宿主决定可见性，壳零显示切换）
  await expect(page.locator(SESSION)).toHaveCount(1)
  await expect(page.locator('[data-dswf-fixture-session-node]')).toBeHidden()

  await control(page, 'session', 'empty').click()
  // 状态后效：空态 = 会话位就地呈现引导创建占位（M1 装配语义），非空 aside 缺席
  await expect(page.locator('[data-dswf-session-guide]')).toBeVisible()
})

test('四态覆盖层：加载不卸载内容、空态、错误带重试、回到有数据', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator(OVERLAY)).toHaveCount(0)

  await control(page, 'phase', 'loading').click()
  await expect(page.locator(OVERLAY)).toHaveAttribute(
    'data-dswf-overlay',
    'loading',
  )
  // 状态后效：覆盖层之下既有内容恒挂载零重排
  await expect(page.locator(BLOCKS)).toBeVisible()
  await expect(page.locator(`${BLOCKS} [data-dswf-block]`)).toHaveCount(4)

  await control(page, 'phase', 'empty').click()
  await expect(page.locator(OVERLAY)).toHaveAttribute(
    'data-dswf-overlay',
    'empty',
  )
  await expect(page.locator(BLOCKS)).toBeVisible()

  await control(page, 'phase', 'error').click()
  await expect(page.locator(OVERLAY)).toHaveAttribute(
    'data-dswf-overlay',
    'error',
  )
  await expect(page.locator('[data-dswf-overlay-retry]')).toBeVisible()
  await expect(page.locator('[data-dswf-fixture-bar]')).toHaveAttribute(
    'data-dswf-fixture-retry-count',
    '0',
  )

  await page.locator('[data-dswf-overlay-retry]').click()
  await expect(page.locator('[data-dswf-fixture-bar]')).toHaveAttribute(
    'data-dswf-fixture-retry-count',
    '1',
  )

  await control(page, 'phase', 'ready').click()
  await expect(page.locator(OVERLAY)).toHaveCount(0)
  await expect(page.locator(BLOCKS)).toBeVisible()
})
