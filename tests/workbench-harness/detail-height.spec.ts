// Spec 详情卡片高度自适应回归（bug 台账 9eff40ac）：
// 断言外层滚动到底时底部空白不超过阈值（修前根因 = 详情态 blocks=[] 时空 .dswf-wb-blocks
// 网格仍保留 388/388/444 三行轨道，滚动尾出现 1244px 无意义空白）；
// 断言详情卡不承 392px 块基线（内容少时不强行撑高留白）；
// 断言窗口高度变化后几何重算（纯 CSS flex/grid 自适应，无 JS 高度缓存；frame 既有
// ResizeObserver 观测容器尺寸且卸载即断——不设 window 级监听）。
// 取证截图按 DETAIL_EVIDENCE_PHASE（before|after）前缀落任务证据目录。
import fs from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'

const EVIDENCE_DIR = 'Z:/project/dsh/dsh-forge/.forge/tmp/m2-evidence/disc-64'
const PHASE = process.env.DETAIL_EVIDENCE_PHASE ?? 'after'
const BLANK_TAIL_LIMIT = 24

function evidenceFile(name: string): string {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true })
  return path.join(EVIDENCE_DIR, `${PHASE}-${name}`)
}

/**
 * 外层滚动到底后的底部空白高度 = scrollHeight − 页面内容最深底缘。
 * 页面内容 = 页视图 .dswf-wb-pageviews（真实装配：Spec 详情三卡）与块组 .dswf-wb-blocks
 * （夹具场景经 blocks 注入）两者取深者——修前空块组保留三行轨道 1244px 即本口径下的空白尾。
 */
async function blankTailOf(page: Page): Promise<number> {
  return page.evaluate(() => {
    const scroll = document.querySelector<HTMLElement>('.dswf-wb-scroll')
    if (scroll === null) throw new Error('外层滚动容器未找到')
    scroll.scrollTop = scroll.scrollHeight
    const scrollRect = scroll.getBoundingClientRect()
    const bottomOf = (sel: string): number => {
      const el = scroll.querySelector<HTMLElement>(sel)
      if (el === null || el.children.length === 0) return 0
      return (
        el.getBoundingClientRect().bottom - scrollRect.top + scroll.scrollTop
      )
    }
    const bottom = Math.max(
      bottomOf('.dswf-wb-pageviews'),
      bottomOf('.dswf-wb-blocks'),
    )
    return Math.round(scroll.scrollHeight - bottom)
  })
}

/** 详情态壳页（prototype 数据集，真实三卡装配）+ 视口高度设定。 */
async function openRealDetail(
  page: Page,
  viewportHeight: number,
): Promise<void> {
  await page.setViewportSize({ width: 1440, height: viewportHeight })
  await page.goto('/?dataset=prototype')
  await page.waitForSelector('[data-dswf-spec-row]')
  await page.locator('[data-dswf-spec-row]').first().click()
  await page.waitForSelector('[data-dswf-spec-detail]')
  await page.waitForSelector('[data-dswf-block-kind="spec-basic"]')
}

test('Spec 详情外层滚动到底：底部空白不超过阈值（内容多 × 窗口高/低两档）', async ({
  page,
}) => {
  await openRealDetail(page, 1400)
  await page.screenshot({ path: evidenceFile('detail-many-tall.png') })
  const tailTall = await blankTailOf(page)
  expect(
    tailTall,
    `窗口高 1400 外层滚动到底空白 ${tailTall}px 应 ≤ ${BLANK_TAIL_LIMIT}px（空块组轨道不再保留）`,
  ).toBeLessThanOrEqual(BLANK_TAIL_LIMIT)

  await page.setViewportSize({ width: 1440, height: 700 })
  await page.screenshot({ path: evidenceFile('detail-many-low.png') })
  const tailLow = await blankTailOf(page)
  expect(
    tailLow,
    `窗口高 700（ResizeObserver 观测容器重排后）空白 ${tailLow}px 应 ≤ ${BLANK_TAIL_LIMIT}px`,
  ).toBeLessThanOrEqual(BLANK_TAIL_LIMIT)

  // 根因件：详情态块组为空时不再保留三行轨道高度
  const blocksH = await page.evaluate(() => {
    const blocks = document.querySelector<HTMLElement>('.dswf-wb-blocks')
    return blocks?.offsetHeight ?? -1
  })
  expect(
    blocksH,
    `详情态空块组高度 ${blocksH}px 应为 0（:empty 不再保留 388/388/444 行轨道）`,
  ).toBe(0)

  // 详情卡不承 392px 块基线：内容多时卡高 = 内容高（不加内部空白）
  const cardMinH = await page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        '.dswf-spec-detail > .dswf-wb-block',
      ),
    ].map((card) => getComputedStyle(card).minHeight),
  )
  expect(
    cardMinH,
    `详情卡 computed min-height 应全为 0px（实测 ${JSON.stringify(cardMinH)}）`,
  ).toEqual(['0px', '0px', '0px'])
})

test('Spec 详情内容少：占位卡不强行撑高、无空白尾（夹具场景 × 窗口高/低两档）', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1400 })
  await page.goto('/')
  await page
    .locator("[data-dswf-ctl='blocks'][data-dswf-ctl-value='spec-detail']")
    .click()
  await page.waitForSelector('[data-dswf-spec-detail]')
  await page.screenshot({ path: evidenceFile('detail-few-tall.png') })
  const few = await page.evaluate(() => ({
    cards: [
      ...document.querySelectorAll<HTMLElement>('[data-dswf-spec-placeholder]'),
    ].map((card) => {
      const head = card.querySelector<HTMLElement>('.dswf-block-head')
      return {
        cardH: card.offsetHeight,
        minH: Number.parseFloat(getComputedStyle(card).minHeight),
        contentH: Math.round(head?.getBoundingClientRect().height ?? 0),
      }
    }),
  }))
  expect(few.cards.length, '占位卡应有目标与任务、复盘两张').toBe(2)
  for (const [index, card] of few.cards.entries()) {
    expect(
      card.minH,
      `占位卡 ${index + 1} computed min-height ${card.minH} 应为 0`,
    ).toBe(0)
    expect(
      card.cardH,
      `占位卡 ${index + 1} 卡高 ${card.cardH}px 应贴合卡头 ${card.contentH}px（不承 392px 基线强行撑高）`,
    ).toBeLessThanOrEqual(card.contentH + 4)
  }
  expect(
    await blankTailOf(page),
    `内容少窗口高 1400 滚动到底空白应 ≤ ${BLANK_TAIL_LIMIT}px`,
  ).toBeLessThanOrEqual(BLANK_TAIL_LIMIT)

  await page.setViewportSize({ width: 1440, height: 700 })
  await page.screenshot({ path: evidenceFile('detail-few-low.png') })
  expect(
    await blankTailOf(page),
    `内容少窗口高 700 空白应 ≤ ${BLANK_TAIL_LIMIT}px`,
  ).toBeLessThanOrEqual(BLANK_TAIL_LIMIT)
})
