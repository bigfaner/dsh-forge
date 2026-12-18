// 真实形态 UUID 数据的详情浮层断言（bug a129ab9b 回归锚）：左栏逐条判据文本、
// 不暴露 UUID 内部 id、承载判定正确（被指向不标「未承载」）。
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const UUID_SHAPE =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

const CRITERIA = [
  '工作台「Forge」在没有任何会话、没有任何工作区时即可打开并使用。',
  '窗口不小于 1440 宽且侧栏展开时，Roadmap 全景与需关注同屏可见。',
  '工作台跟随项目列表当前绑定的项目。',
]

function control(page: Page, key: string, value: string) {
  return page.locator(
    `[data-dswf-ctl='${key}'][data-dswf-ctl-value='${value}']`,
  )
}

test('Roadmap 详情浮层（真实形态 UUID）：判据文本直出、零 UUID 暴露、承载判定正确', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  await control(page, 'blocks', 'detail-links').click()
  await page.locator('[data-dswf-rmd-real-open]').click()
  const modal = page.locator('[data-dswf-rmd]')
  await expect(modal).toBeVisible()

  for (const criterion of CRITERIA) {
    await expect(modal).toContainText(criterion)
  }
  const modalText = await modal.textContent()
  expect(modalText, '浮层不得向用户暴露 UUID 形态内部 id').not.toMatch(
    UUID_SHAPE,
  )
  await expect(modal.locator('[data-dswf-rmd-un-carried]')).toHaveCount(1)
  await expect(modal).toContainText('AC 清单与承载里程碑')

  // 真机截图留证（bug a129ab9b 修复后形态——判据文本 + 承载连线）
  await page.screenshot({
    path: `.forge/tmp/m2-evidence/disc-21/roadmap-detail-realshape-${testInfo.project.name}.png`,
    fullPage: true,
  })
})
