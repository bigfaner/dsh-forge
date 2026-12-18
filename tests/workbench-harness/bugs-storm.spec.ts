// 缺陷块读失败不循环——独立壳真浏览器取证（fixture 模式，真实页面装配 + 真实 hooks）：
// workbenchPage 持续失败时调用次数有界（不随帧/重渲染增长），失败落「暂不可用 + 重试」态，
// 点重试恰好再读一次，成功即恢复（请求风暴回归钉——disc-30）。
import { expect, test } from '@playwright/test'

const FRAME = '[data-dswf-workbench-frame]'
const BUG_UNAVAILABLE = '[data-dswf-block-unavailable="缺陷"]'
const BUG_RETRY = '[data-dswf-block-retry="缺陷"]'

interface FixtureRpcRow {
  readonly ns: string
  readonly method: string
  readonly ms: number
}

interface FixturePerfHooks {
  pushFrames(count: number): void
  setReadDelay(ns: string, ms: number): void
  setBugsFailure(fail: boolean): void
  rpcLog(): readonly FixtureRpcRow[]
  resetRpcLog(): void
  framesConsumed(): number
}

declare global {
  interface Window {
    __fixturePerf?: FixturePerfHooks
  }
}

test('读面持续失败：30 帧密集重渲染下 forgeBugs/workbenchPage 调用有界，落暂不可用态', async ({
  page,
}) => {
  test.setTimeout(60_000)
  await page.goto('/?blocks=page&bugs-fail=1')
  await expect(page.locator(FRAME)).toBeVisible()
  await page.waitForFunction(() => window.__fixturePerf !== undefined)
  await page.waitForTimeout(800)
  await page.evaluate(() => {
    window.__fixturePerf?.resetRpcLog()
  })
  await page.evaluate(() => {
    window.__fixturePerf?.pushFrames(30)
  })
  await page.waitForFunction(
    () => (window.__fixturePerf?.framesConsumed() ?? 0) >= 30,
    { timeout: 20_000 },
  )
  await page.waitForTimeout(1_500)
  const reads = await page.evaluate(
    () =>
      (window.__fixturePerf?.rpcLog() ?? []).filter(
        (row) => row.ns === 'forgeBugs' && row.method === 'workbenchPage',
      ).length,
  )
  expect(
    reads,
    `持续失败 + 30 帧重渲染应调用有界，实测 forgeBugs/workbenchPage ${reads} 次`,
  ).toBeLessThanOrEqual(4)
  await expect(page.locator(BUG_UNAVAILABLE)).toBeVisible()
  await expect(page.locator(BUG_RETRY)).toBeVisible()
})

test('失败落重试态：点重试恰好再读一次，成功即恢复', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('/?blocks=page&bugs-fail=1')
  await expect(page.locator(FRAME)).toBeVisible()
  await page.waitForFunction(() => window.__fixturePerf !== undefined)
  await expect(page.locator(BUG_UNAVAILABLE)).toBeVisible()
  await page.waitForTimeout(500)
  await page.evaluate(() => {
    window.__fixturePerf?.setBugsFailure(false)
    window.__fixturePerf?.resetRpcLog()
  })
  await page.locator(BUG_RETRY).click()
  await page.waitForTimeout(1_000)
  const reads = await page.evaluate(
    () =>
      (window.__fixturePerf?.rpcLog() ?? []).filter(
        (row) => row.ns === 'forgeBugs' && row.method === 'workbenchPage',
      ).length,
  )
  expect(
    reads,
    `点一次重试应恰好触发重读（follow 流首帧属数据变更信号，至多合并一次尾随补读），实测 ${reads} 次`,
  ).toBeLessThanOrEqual(2)
  await expect(page.locator(BUG_UNAVAILABLE)).toHaveCount(0)
})
