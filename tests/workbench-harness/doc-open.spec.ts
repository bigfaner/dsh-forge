// 独立壳真浏览器断言：工作台关联文档打开——宿主真实路径直用取证。
// 点击 Spec 详情关联文档文件行：页面接线现查在屏会话（壳无 anchor fiber = 空），
// 直接使用 docTree 文件行携带的宿主解析登记绝对路径（含 specs/<slug>/ 段）调端口，
// 不读 forgeDirs、不做 forgeDir × relPath 拼接；会话缺席时端口拒开 → 页面呈可见
// 错误条、零未捕获异常（页面存活）。
import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 2100, height: 1200 } })

const SPEC_ROW = "[data-dswf-spec-row='forge-workbench-panorama']"
const DOC_ROW = "[data-dswf-doc-row='spec.md']"
const OPEN_DOC_ANCHOR = '[data-dswf-fixture-open-doc]'
const OPEN_ERROR_ANCHOR = '[data-dswf-doc-open-error]'

test('关联文档行点击：端口收到 在屏会话+绝对路径 口径请求；会话缺席呈可见错误且页面存活', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator(SPEC_ROW)).toBeVisible()
  await page.locator(SPEC_ROW).click()
  await expect(page.locator(DOC_ROW)).toBeVisible({ timeout: 10_000 })

  // 点击前：端口零请求
  await expect(page.locator(OPEN_DOC_ANCHOR)).toHaveCount(0)

  await page.locator(DOC_ROW).click()

  // 端口请求 = 会话（壳无在屏会话快照 = 空）+ docTree 节点携带的宿主解析登记绝对路径
  const request = await page
    .locator(OPEN_DOC_ANCHOR)
    .getAttribute('data-dswf-fixture-open-doc-request')
  expect(request, '端口应收到打开请求').not.toBeNull()
  expect(
    JSON.parse(request!) satisfies { sessionId: string; path: string },
  ).toEqual({
    sessionId: '',
    path: 'Z:/fixture/.forge/specs/forge-workbench-panorama/spec.md',
  })

  // 可见错误条（端口拒开——会话缺席）且不抛未捕获异常：详情页与文档行仍存活
  await expect(page.locator(OPEN_ERROR_ANCHOR)).toBeVisible()
  await expect(page.locator(OPEN_ERROR_ANCHOR)).toContainText('在屏会话缺席')
  await expect(page.locator('[data-dswf-spec-detail]')).toBeVisible()
  await expect(page.locator(DOC_ROW)).toBeVisible()
})
