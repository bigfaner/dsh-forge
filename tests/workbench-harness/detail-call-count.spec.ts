// Spec 详情装配零 detail：装配期只发 list 与 graph，用户点开任务详情弹窗才发 1 次 detail
//（真实 wire 形态夹具 + 夹具 RPC 计数面 __fixturePerf.rpcLog——所见即所得取数计数）。
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

test.use({ viewport: { width: 2200, height: 1200 } })

async function detailRpcCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const rows = window.__fixturePerf?.rpcLog() ?? []
    return rows.filter(
      (row) => row.ns === 'forgeTasks' && row.method === 'detail',
    ).length
  })
}

test('Spec 详情装配 forgeTasks/detail 调用次数为 0；点开任务详情后为 1', async ({
  page,
}) => {
  await page.goto('/?wire-shape=real')
  await page.locator(`[data-dswf-spec-row='forge-workbench-panorama']`).click()
  // 到货锚：夹具 tasks.list 打点（所见即所得——不靠超时猜）
  await expect(
    page.locator('[data-dswf-wire-real-loaded]').first(),
  ).toBeAttached({ timeout: 20_000 })
  // 装配完成锚：AC 连线出现（判据到数——装配期若存在逐任务 detail 循环此时已全部发出）
  await expect(
    page.locator('[data-dswf-ac-wire] .dswf-acw-wires path'),
  ).toHaveCount(1, { timeout: 20_000 })
  expect(await detailRpcCount(page)).toBe(0)
  // 点开任务详情弹窗 → 恰 1 次 detail
  await page.evaluate(() => window.__fixturePerf?.resetRpcLog())
  await page.locator('[data-dswf-acw-task]').first().click()
  await expect(page.locator('[data-dswf-task-detail="wire-t1"]')).toBeVisible()
  expect(await detailRpcCount(page)).toBe(1)
})
