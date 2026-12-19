// Roadmap 清单装配零逐行 roadmapDetail：装配期请求数与行数无关（?roadmap-storm=1
// 真实规模样本 24 行）；点开单条 Roadmap 详情浮层才发 1 次 roadmapDetail
//（真实 wire 形态夹具 + 夹具 RPC 计数面 __fixturePerf.rpcLog——所见即所得取数计数）。
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

test.use({ viewport: { width: 2200, height: 1200 } })

function rpcCount(page: Page, ns: string, method: string): Promise<number> {
  return page.evaluate(
    ([ns, method]) => {
      const rows = window.__fixturePerf?.rpcLog() ?? []
      return rows.filter((row) => row.ns === ns && row.method === method).length
    },
    [ns, method],
  )
}

test('概览 Roadmap 块 24 行装配：roadmaps 每帧一次、roadmapDetail 为 0；点开浮层后为 1', async ({
  page,
}) => {
  await page.goto('/?wire-shape=real&roadmap-storm=1')
  // 装配完成锚：夹具 roadmaps 打点稳定（初始快照 + follow 基线帧各一次——所见即所得）
  await expect
    .poll(() => rpcCount(page, 'forgeSpecs', 'roadmaps'), { timeout: 20_000 })
    .toBe(2)
  // 行渲染锚：清单行呈现（块默认完整显示 10 条——装配期逐行 detail 若存在此时已全部发出）
  await expect(page.locator('[data-dswf-rm-item]').first()).toBeAttached({
    timeout: 20_000,
  })
  // 初始快照 1 次 + follow 基线帧 1 次（每帧成本 = 一次快照读，与行数无关）
  expect(await rpcCount(page, 'forgeSpecs', 'roadmaps')).toBe(2)
  expect(await rpcCount(page, 'forgeSpecs', 'roadmapDetail')).toBe(0)
  // 点开单条 Roadmap 详情浮层 → 恰 1 次 roadmapDetail
  await page.evaluate(() => window.__fixturePerf?.resetRpcLog())
  await page.locator("[data-dswf-rm-row='storm-rm-1']").click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(await rpcCount(page, 'forgeSpecs', 'roadmapDetail')).toBe(1)
})
