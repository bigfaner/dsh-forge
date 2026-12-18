// follow 帧风暴与在途抑制——独立壳真浏览器取证（fixture 模式，真实页面装配 + 真实 hooks）：
// 密集帧（N 帧在在途读未返回时到达）合并为一次尾随补读——forgeSpecs/list 读次数不随帧数线性增长。
import { expect, test } from '@playwright/test'

const FRAME = '[data-dswf-workbench-frame]'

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

test('密集帧合并：30 帧在在途读期间到达 → forgeSpecs/list 至多多读一次（不随帧数线性增长）', async ({
  page,
}) => {
  test.setTimeout(60_000)
  await page.goto('/')
  await expect(page.locator(FRAME)).toBeVisible()
  await page.waitForFunction(() => window.__fixturePerf !== undefined)
  // 首屏就绪（既有读次完成）后再布置实验
  await page.waitForTimeout(800)
  await page.evaluate(() => {
    window.__fixturePerf?.setReadDelay('forgeSpecs.list', 500)
    window.__fixturePerf?.resetRpcLog()
  })
  await page.evaluate(() => {
    window.__fixturePerf?.pushFrames(30)
  })
  // 等全部帧被 follow 流消费 + 尾随补读落地
  await page.waitForFunction(
    () => (window.__fixturePerf?.framesConsumed() ?? 0) >= 30,
    { timeout: 20_000 },
  )
  await page.waitForTimeout(1_500)
  const listReads = await page.evaluate(() =>
    (window.__fixturePerf?.rpcLog() ?? []).filter(
      (row) => row.ns === 'forgeSpecs' && row.method === 'list',
    ),
  )
  const consumed = await page.evaluate(
    () => window.__fixturePerf?.framesConsumed() ?? 0,
  )
  expect(consumed).toBeGreaterThanOrEqual(30)
  expect(
    listReads.length,
    `30 帧应合并为至多一次尾随补读，实测 forgeSpecs/list 读 ${listReads.length} 次（耗时 ${listReads.map((r) => r.ms).join(',')}ms）`,
  ).toBeLessThanOrEqual(2)
})

test('单帧即时重取不丢：帧在无在途读时到达 → 触发一次重取且数据刷新', async ({
  page,
}) => {
  test.setTimeout(60_000)
  await page.goto('/')
  await expect(page.locator(FRAME)).toBeVisible()
  await page.waitForFunction(() => window.__fixturePerf !== undefined)
  await page.waitForTimeout(800)
  await page.evaluate(() => {
    window.__fixturePerf?.setReadDelay('forgeSpecs.list', 0)
    window.__fixturePerf?.resetRpcLog()
  })
  await page.evaluate(() => {
    window.__fixturePerf?.pushFrames(1)
  })
  await page.waitForFunction(
    () =>
      (window.__fixturePerf?.rpcLog() ?? []).filter(
        (row) => row.ns === 'forgeSpecs' && row.method === 'list',
      ).length >= 1,
    { timeout: 10_000 },
  )
  const listReads = await page.evaluate(() =>
    (window.__fixturePerf?.rpcLog() ?? []).filter(
      (row) => row.ns === 'forgeSpecs' && row.method === 'list',
    ),
  )
  expect(listReads.length).toBe(1)
})
