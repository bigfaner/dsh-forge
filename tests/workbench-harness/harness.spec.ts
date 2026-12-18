// 独立壳真浏览器断言（fixture 模式，秒级快门，不挂 FORGE_COMBO_E2E=1）：
// 布局几何与断点、主题、激活态、会话位三态、四态覆盖层、堆叠不折叠、单字竖排与控件裁切——
// 断言锚一律 data-dswf-* 稳定属性，禁文案正则与坐标点击；几何断言 getBoundingClientRect 实测并把数值写进断言消息。
// 每条断言带状态后效断言。几何结果断言不落 vitest（无布局引擎）。
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { SPEC_DOCS } from './fixtures/prototype-dataset.js'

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
  expect(
    overflow.document,
    `整页横向溢出 documentElement(scrollWidth-clientWidth)=${overflow.document} 应 ≤ 0`,
  ).toBeLessThanOrEqual(0)
  expect(
    overflow.fixture,
    `壳视口横向溢出 fixture(scrollWidth=${overflow.fixture} clientWidth=${overflow.fixtureClient}) 应无溢出`,
  ).toBeLessThanOrEqual(overflow.fixtureClient)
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

test('1440（侧栏展开等效主区宽度）主区首行免滚动可见且高度不小于最小高度', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator(FRAME)).toHaveAttribute(
    'data-dswf-arrange',
    'side-by-side',
  )
  const firstRow = await page.evaluate(() => {
    const scroller = document.querySelector('.dswf-wb-scroll')
    const block = document.querySelector('[data-dswf-block]')
    if (scroller === null || block === null) return null
    const scrollRect = scroller.getBoundingClientRect()
    const blockRect = block.getBoundingClientRect()
    return {
      scrollTop: scroller.scrollTop,
      visible:
        blockRect.top >= scrollRect.top && blockRect.top < scrollRect.bottom,
      blockHeight: blockRect.height,
      minHeight: Number.parseFloat(getComputedStyle(block).minHeight),
    }
  })
  if (firstRow === null) throw new Error('主区首行块未找到')
  expect(
    firstRow.scrollTop,
    `主区滚动容器初始未滚动 scrollTop=${firstRow.scrollTop} 应为 0（免滚动取证）`,
  ).toBe(0)
  expect(
    firstRow.visible,
    `主区首行未免滚动可见（块顶未落在滚动容器可视带内）`,
  ).toBe(true)
  expect(
    firstRow.blockHeight,
    `主区首行高度 ${firstRow.blockHeight}px 应不小于占位最小高度 ${firstRow.minHeight}px`,
  ).toBeGreaterThanOrEqual(firstRow.minHeight)
})

test('≥900 并排几何：首尾块通栏、行二两列同顶、块组无横向溢出', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator(FRAME)).toHaveAttribute(
    'data-dswf-arrange',
    'side-by-side',
  )
  const geo = await page.evaluate(() => {
    const rectOf = (el: Element) => {
      const r = el.getBoundingClientRect()
      return { left: r.left, right: r.right, top: r.top, width: r.width }
    }
    const group = document.querySelector('[data-dswf-workbench-blocks]')
    const blocks = [
      ...document.querySelectorAll(
        '[data-dswf-workbench-blocks] > [data-dswf-block]',
      ),
    ]
    if (group === null || blocks.length !== 4) return null
    const g = rectOf(group)
    const [b0, b1, b2, b3] = blocks.map(rectOf)
    if (
      b0 === undefined ||
      b1 === undefined ||
      b2 === undefined ||
      b3 === undefined
    )
      return null
    return {
      groupWidth: g.width,
      firstFullSpan: Math.abs(b0.width - g.width) < 1,
      lastFullSpan: Math.abs(b3.width - g.width) < 1,
      rowPairSameTop: Math.abs(b1.top - b2.top) < 1,
      rowPairSideBySide: b1.right <= b2.left + 1,
      columnNarrowerThanFull: b1.width < b0.width,
    }
  })
  if (geo === null) throw new Error('并排几何取样失败（块组或四块未找到）')
  expect(geo.firstFullSpan, `首块未通栏（块组宽 ${geo.groupWidth}）`).toBe(true)
  expect(geo.lastFullSpan, `末块未通栏（块组宽 ${geo.groupWidth}）`).toBe(true)
  expect(geo.rowPairSameTop, '行二两列未顶对齐（块2/块3 top 差 ≥ 1px）').toBe(
    true,
  )
  expect(geo.rowPairSideBySide, '行二两列未并排（块2 右缘越过块3 左缘）').toBe(
    true,
  )
  expect(geo.columnNarrowerThanFull, '两列块宽未窄于通栏块宽').toBe(true)
  await assertNoHorizontalOverflow(page)
})

// 用户裁决 2026-12-17（A）：堆叠态按 M2 原型不折叠——M1 占位期用例（次要块带 data-collapsed 且块体
// 收窄到 336px）按新判据改写，判据文本以外的行为断言逐条说明：
// ①「块 2/3 带 data-collapsed」→「四块均无 data-collapsed」——折叠标记退役；
// ②「块体高 < 内容高（收窄折叠生效）」→「块体高 ≥ 内容高（高内容完整呈现）」且 scrollHeight == clientHeight
//   （不收窄即无裁剪，内滚语义由列表区承担）；
// ③新增「块体高 ≥ 最小高度」与「列表区内滚（缺陷块列表 340px 上限内滚）」——M2 spec 堆叠判据。
test('<900 堆叠不折叠：788 四块无折叠标记、块体不收窄且不低于最小高、列表区内滚；并排态行为不变', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'secondary').click()
  await expect(page.locator('[data-dswf-fixture-bar]')).toHaveAttribute(
    'data-dswf-fixture-blocks',
    'secondary',
  )

  // 并排态：无任何折叠标记；块体保持行轨道定高（388 行轨道收束，不随夹具内容撑高——M2 内滚约束：
  // 块体不滚动，只有列表区内部滚动），高于块体的高内容被裁剪（scrollHeight > clientHeight）
  await expect(page.locator(FRAME)).toHaveAttribute(
    'data-dswf-arrange',
    'side-by-side',
  )
  await expect(page.locator('[data-dswf-block][data-collapsed]')).toHaveCount(0)
  const expanded = await page.evaluate(() => {
    const block = document.querySelector('[data-dswf-block="2"]')
    const body = block?.querySelector('.dswf-wb-block-body') ?? null
    const tall = document.querySelector('[data-dswf-fx-tall="secondary-watch"]')
    if (block === null || body === null || tall === null) return null
    return {
      blockHeight: block.clientHeight,
      bodyHeight: body.clientHeight,
      bodyScrollHeight: body.scrollHeight,
      tallHeight: tall.getBoundingClientRect().height,
    }
  })
  if (expanded === null) throw new Error('并排态块体取样失败')
  expect(
    expanded.blockHeight,
    `并排态次要块体高 ${expanded.blockHeight}px 应被行轨道定高收束（388px），不随内容高 ${expanded.tallHeight}px 撑高`,
  ).toBeLessThanOrEqual(388)
  expect(
    expanded.bodyScrollHeight,
    `并排态次要块体 scrollHeight=${expanded.bodyScrollHeight} 应大于块体高 ${expanded.bodyHeight}px（高内容被块体裁剪，列表区内部滚动语义）`,
  ).toBeGreaterThan(expanded.bodyHeight)

  // 堆叠态（用户裁决 A：不折叠）：四块均无折叠标记；块体不收窄——高内容完整呈现（无裁剪）且不低于最小高
  await control(page, 'width', '788').click()
  await expect(page.locator(FRAME)).toHaveAttribute(
    'data-dswf-arrange',
    'stacked',
  )
  await expect(page.locator('[data-dswf-block][data-collapsed]')).toHaveCount(0)
  const stacked = await page.evaluate(() => {
    const block = document.querySelector('[data-dswf-block="2"]')
    const body = block?.querySelector('.dswf-wb-block-body') ?? null
    const tall = document.querySelector('[data-dswf-fx-tall="secondary-watch"]')
    if (block === null || body === null || tall === null) return null
    return {
      blockHeight: block.clientHeight,
      minHeight: Number.parseFloat(getComputedStyle(block).minHeight),
      bodyHeight: body.clientHeight,
      bodyScrollHeight: body.scrollHeight,
      tallHeight: tall.getBoundingClientRect().height,
    }
  })
  if (stacked === null) throw new Error('堆叠态块体取样失败')
  expect(
    stacked.blockHeight,
    `堆叠态块体高 ${stacked.blockHeight}px 应不低于最小高度 ${stacked.minHeight}px（堆叠各块保持自身最小高）`,
  ).toBeGreaterThanOrEqual(stacked.minHeight)
  expect(
    stacked.bodyHeight,
    `堆叠态块体高 ${stacked.bodyHeight}px 应完整呈现内容高 ${stacked.tallHeight}px（不折叠收窄——用户裁决 A）`,
  ).toBeGreaterThanOrEqual(stacked.tallHeight)
  expect(
    stacked.bodyScrollHeight,
    `堆叠态块体 scrollHeight=${stacked.bodyScrollHeight} 应等于 clientHeight=${stacked.bodyHeight}（内容无裁剪，内滚归列表区）`,
  ).toBe(stacked.bodyHeight)

  // 堆叠态列表区内滚：缺陷块列表在 340px 上限内滚（M2 spec：堆叠只规定顺序与统计栏在上、列表在下）
  await control(page, 'blocks', 'bugs').click()
  await expect(page.locator('[data-dswf-fixture-bar]')).toHaveAttribute(
    'data-dswf-fixture-blocks',
    'bugs',
  )
  await expect(page.locator(FRAME)).toHaveAttribute(
    'data-dswf-arrange',
    'stacked',
  )
  const list = await page.evaluate(() => {
    const el = document.querySelector('.dswf-bg-list')
    if (!(el instanceof HTMLElement)) return null
    return {
      maxHeightPx: getComputedStyle(el).maxHeight,
      clientH: el.clientHeight,
      scrollH: el.scrollHeight,
    }
  })
  if (list === null) throw new Error('堆叠态缺陷列表取样失败')
  expect(
    list.maxHeightPx,
    `堆叠态缺陷列表 max-height ${list.maxHeightPx} 应为 340px 上限（原型 stacked .bug-list-pane）`,
  ).toBe('340px')
  expect(
    list.scrollH,
    `堆叠态缺陷列表内容高 ${list.scrollH} 应超出可视高 ${list.clientH}（内滚前提）`,
  ).toBeGreaterThan(list.clientH)
  await page.locator('.dswf-bg-list').evaluate((el) => {
    el.scrollTop = 60
  })
  const scrolled = await page
    .locator('.dswf-bg-list')
    .evaluate((el) => el.scrollTop)
  expect(
    scrolled,
    `堆叠态缺陷列表应可内部滚动（scrollTop=${scrolled}）`,
  ).toBeGreaterThan(0)
  await assertNoHorizontalOverflow(page)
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

test('侧栏展开与窄排布下无单字竖排且关键控件无裁切', async ({ page }) => {
  await page.goto('/')

  // 展开态（1440 + 会话节点在位）与窄排布态（788 + 空位引导）两种取证条件；
  // M1 会话位无独立收起形态，展开/收起以宽度预设 × 会话位三态等效取证。
  const scenarios = [
    { width: '1440', session: 'visible', label: '1440 侧栏展开' },
    { width: '788', session: 'empty', label: '788 窄排布' },
  ] as const

  for (const scenario of scenarios) {
    await control(page, 'width', scenario.width).click()
    await control(page, 'session', scenario.session).click()
    await control(page, 'phase', 'error').click()
    await expect(page.locator(OVERLAY)).toHaveAttribute(
      'data-dswf-overlay',
      'error',
    )
    await expect(page.locator('[data-dswf-fixture-session-node]')).toHaveCount(
      scenario.session === 'visible' ? 1 : 0,
    )

    // 单字竖排 = 文本节点被挤成逐字换行（一个文本节点拆成多个行盒）；
    // 取工作台锚下所有非空白文本节点，各自行盒数应为 1。
    const lineBoxes = await page.evaluate(() => {
      const roots = [
        ...document.querySelectorAll(
          '[data-dsh-workbench-toolbar], [data-dswf-workbench-session], [data-dswf-overlay], [data-dswf-workbench-blocks]',
        ),
      ]
      const boxes: number[] = []
      for (const root of roots) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
        const range = document.createRange()
        let node = walker.nextNode()
        while (node !== null) {
          if ((node.textContent ?? '').trim().length > 0) {
            range.selectNodeContents(node)
            boxes.push(range.getClientRects().length)
          }
          node = walker.nextNode()
        }
      }
      return { counts: boxes, total: boxes.length }
    })
    expect(
      lineBoxes.total,
      `${scenario.label}：文本节点取样为空（锚面缺失）`,
    ).toBeGreaterThan(0)
    expect(
      lineBoxes.counts.filter((count) => count !== 1),
      `${scenario.label}：发现单字竖排（文本节点被逐字换行）`,
    ).toEqual([])

    // 关键控件矩形完整落在其容器内（1px 容差）：顶栏在框架内、重试钮在覆盖层宿主内、会话位内容在会话位内
    const clipping = await page.evaluate(() => {
      const rectOf = (el: Element) => el.getBoundingClientRect()
      const contains = (outer: DOMRect, inner: DOMRect) =>
        inner.left >= outer.left - 1 &&
        inner.right <= outer.right + 1 &&
        inner.top >= outer.top - 1 &&
        inner.bottom <= outer.bottom + 1
      const frame = document.querySelector('[data-dswf-workbench-frame]')
      const toolbar = document.querySelector('[data-dsh-workbench-toolbar]')
      const overlayHost = document.querySelector('[data-dswf-overlay-host]')
      const retry = document.querySelector('[data-dswf-overlay-retry]')
      const session = document.querySelector('[data-dswf-workbench-session]')
      const sessionGuide = document.querySelector('[data-dswf-session-guide]')
      const sessionNode = document.querySelector(
        '[data-dswf-fixture-session-node]',
      )
      if (frame === null || toolbar === null || overlayHost === null)
        return null
      const issues: string[] = []
      if (!contains(rectOf(frame), rectOf(toolbar)))
        issues.push('toolbar escapes frame')
      if (retry !== null && !contains(rectOf(overlayHost), rectOf(retry)))
        issues.push('retry escapes overlay-host')
      if (
        sessionGuide !== null &&
        session !== null &&
        !contains(rectOf(session), rectOf(sessionGuide))
      )
        issues.push('session-guide escapes session')
      if (
        sessionNode !== null &&
        session !== null &&
        !contains(rectOf(session), rectOf(sessionNode))
      )
        issues.push('session-node escapes session')
      return { issues }
    })
    if (clipping === null) throw new Error(`${scenario.label}：裁切取证锚缺失`)
    expect(
      clipping.issues,
      `${scenario.label}：关键控件被裁切 ${JSON.stringify(clipping.issues)}`,
    ).toEqual([])

    await control(page, 'phase', 'ready').click()
  }
})

const PROJECT_CHIP = "[data-dswf-crumb-chip='project']"
const SPEC_CHIP = "[data-dswf-crumb-chip='spec']"

// 目标与任务三视图卡（任务 15）：卡头分段切换、收起锚点、悬停高亮变淡、<900 连线隐藏
const GOAL_CARD = '[data-dswf-goal-task-card]'
const AC_WIRE = '[data-dswf-ac-wire]'

async function wireStartSnapshot(page: Page) {
  return page.evaluate(() => {
    const container = document.querySelector('[data-dswf-ac-wire]')
    const path = container?.querySelector('.dswf-acw-wires path')
    const acAnchor = document.querySelector(
      "[data-dswf-acw-ac='a1'] .dswf-acw-anchor",
    )
    const headAnchor = document.querySelector(
      "[data-dswf-acw-goal='g1'] .dswf-acw-goal-head .dswf-acw-anchor",
    )
    if (
      container === null ||
      !(container instanceof HTMLElement) ||
      !(path instanceof SVGPathElement) ||
      !(acAnchor instanceof HTMLElement) ||
      !(headAnchor instanceof HTMLElement)
    ) {
      return null
    }
    const c = container.getBoundingClientRect()
    const m = /M\s+([\d.]+)\s+([\d.]+)/.exec(path.getAttribute('d') ?? '')
    if (m === null) return null
    const centerOf = (el: Element) => {
      const r = el.getBoundingClientRect()
      return {
        x: r.left - c.left + r.width / 2,
        y: r.top - c.top + r.height / 2,
      }
    }
    const rightEdgeOf = (el: Element) => {
      const r = el.getBoundingClientRect()
      return { x: r.right - c.left, y: centerOf(el).y }
    }
    return {
      startX: Number.parseFloat(m[1] ?? '0'),
      startY: Number.parseFloat(m[2] ?? '0'),
      // 连线起点贴锚右缘（原型 L2817/L2813 x1=ar.right），y 取锚心
      ac: rightEdgeOf(acAnchor),
      head: rightEdgeOf(headAnchor),
      pathCount: container.querySelectorAll('.dswf-acw-wires path').length,
    }
  })
}

test('目标与任务卡头：标题与条数、官方分段切换三视图且切换不重新取数', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'ac-wire').click()
  await expect(
    page.locator(`${GOAL_CARD} .dswf-block-head-title`),
  ).toContainText('目标与任务')
  await expect(page.locator(`${GOAL_CARD} .dswf-block-head-count`)).toHaveText(
    '4 条',
  )
  // 官方 SegmentedControl：tablist 三段、默认选中「AC 连线」
  const tablist = page.locator(`${GOAL_CARD} [role='tablist']`)
  const tabs = tablist.locator("[role='tab']")
  await expect(tabs).toHaveCount(3)
  await expect(tabs).toHaveText(['AC 连线', 'DAG', '泳道'])
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true')
  await expect(
    page.locator("[data-dswf-goal-pane='wires'] [data-dswf-ac-wire]"),
  ).toBeVisible()

  // 切换 DAG / 泳道：显示态 = 实际生效视图态（所见即所得）；DAG/泳道插槽未接线时段体为空，按 hidden 属性断言
  await tabs.nth(1).click()
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator("[data-dswf-goal-pane='dag']")).not.toHaveAttribute(
    'hidden',
  )
  await expect(page.locator("[data-dswf-goal-pane='wires']")).toHaveAttribute(
    'hidden',
  )
  await tabs.nth(2).click()
  await expect(
    page.locator("[data-dswf-goal-pane='swimlane']"),
  ).not.toHaveAttribute('hidden')

  // 切换不重新取数：三视图常挂载零重建——收起态跨视图往返保留（同一份数据、同一组件状态）
  await tabs.nth(0).click()
  await expect(
    page.locator("[data-dswf-goal-pane='wires'] [data-dswf-ac-wire]"),
  ).toBeVisible()
  await page.locator("[data-dswf-acw-goal-head='g1']").click()
  await expect(
    page.locator("[data-dswf-acw-goal='g1'] .dswf-acw-acs"),
  ).toHaveCount(0)
  await tabs.nth(1).click()
  await tabs.nth(0).click()
  await expect(page.locator("[data-dswf-acw-goal='g1']")).toBeVisible()
  await expect(
    page.locator("[data-dswf-acw-goal='g1'] .dswf-acw-acs"),
  ).toHaveCount(0)
})

test('目标卡收起锚点：连线起点从卡头锚点出发；展开回到 AC 行锚点', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'ac-wire').click()
  await expect(
    page.locator(`${AC_WIRE} .dswf-acw-wires path`).first(),
  ).toBeVisible()

  const expanded = await wireStartSnapshot(page)
  if (expanded === null) throw new Error('展开态连线取样失败')
  expect(expanded.pathCount, '展开态应有 3 条连线').toBe(3)
  expect(
    Math.abs(expanded.startX - expanded.ac.x),
    `展开态起点 x=${expanded.startX} 应对齐 AC 行锚点 x=${expanded.ac.x}`,
  ).toBeLessThanOrEqual(1.5)
  expect(
    Math.abs(expanded.startY - expanded.ac.y),
    `展开态起点 y=${expanded.startY} 应对齐 AC 行锚点 y=${expanded.ac.y}`,
  ).toBeLessThanOrEqual(1.5)

  await page.locator("[data-dswf-acw-goal-head='g1']").click()
  const collapsed = await page.evaluate(() => {
    const container = document.querySelector('[data-dswf-ac-wire]')
    const path = container?.querySelector('.dswf-acw-wires path')
    const headAnchor = document.querySelector(
      "[data-dswf-acw-goal='g1'] .dswf-acw-goal-head .dswf-acw-anchor",
    )
    if (
      !(container instanceof HTMLElement) ||
      !(path instanceof SVGPathElement) ||
      !(headAnchor instanceof HTMLElement)
    ) {
      return null
    }
    const c = container.getBoundingClientRect()
    const m = /M\s+([\d.]+)\s+([\d.]+)/.exec(path.getAttribute('d') ?? '')
    if (m === null) return null
    const r = headAnchor.getBoundingClientRect()
    return {
      startX: Number.parseFloat(m[1] ?? '0'),
      startY: Number.parseFloat(m[2] ?? '0'),
      // 卡头锚右缘为连线起点（原型 L2813 x1=ar.right）
      headX: r.right - c.left,
      headY: r.top - c.top + r.height / 2,
    }
  })
  if (collapsed === null) throw new Error('收起态连线取样失败')
  expect(
    Math.abs(collapsed.startX - collapsed.headX),
    `收起态起点 x=${collapsed.startX} 应对齐卡头锚点 x=${collapsed.headX}`,
  ).toBeLessThanOrEqual(1.5)
  expect(
    Math.abs(collapsed.startY - collapsed.headY),
    `收起态起点 y=${collapsed.startY} 应对齐卡头锚点 y=${collapsed.headY}`,
  ).toBeLessThanOrEqual(1.5)

  await page.locator("[data-dswf-acw-goal-head='g1']").click()
  const reexpanded = await wireStartSnapshot(page)
  if (reexpanded === null) throw new Error('再展开态连线取样失败')
  expect(
    Math.abs(reexpanded.startX - reexpanded.ac.x),
    '再展开态起点应回到 AC 行锚点',
  ).toBeLessThanOrEqual(1.5)
})

test('悬停与点击钉选：对应连线与对端高亮、其余连线透明度 .25', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'ac-wire').click()
  const acRow = page.locator("[data-dswf-acw-ac='a1']")

  // 悬停 AC 行：容器进入高亮态，对应边 is-active，无关边透明度 .25，对端任务卡高亮
  await acRow.hover()
  await expect(page.locator(`${AC_WIRE}.has-active`)).toHaveCount(1)
  await expect(page.locator('.dswf-acw-wires path.is-active')).toHaveCount(2)
  const dimPath = page.locator('.dswf-acw-wires path:not(.is-active)').first()
  await expect
    .poll(
      async () =>
        Number.parseFloat(
          await dimPath.evaluate((el) => getComputedStyle(el).opacity),
        ),
      { message: '无关连线透明度应变淡至 0.25（0.12s 过渡收敛）' },
    )
    .toBeCloseTo(0.25, 5)
  await expect(page.locator("[data-dswf-acw-task='t1'].is-peer")).toBeVisible()
  await expect(page.locator("[data-dswf-acw-task='t4'].is-peer")).toBeVisible()
  await expect(page.locator("[data-dswf-acw-task='t2'].is-peer")).toHaveCount(0)

  // 悬停任务行：反向高亮——对端 AC 行高亮
  await page.locator("[data-dswf-acw-task='t2'] .dswf-acw-task-main").hover()
  await expect(page.locator("[data-dswf-acw-ac='a2'].is-peer")).toBeVisible()

  // 点击钉选：悬停移出容器后高亮保持；再点同端取消钉选（悬停也移出后回到无高亮态）
  await acRow.click()
  await page.locator(`${GOAL_CARD} .dswf-block-head-title`).hover()
  await expect(page.locator(`${AC_WIRE}.has-active`)).toHaveCount(1)
  await expect(page.locator('.dswf-acw-wires path.is-active')).toHaveCount(2)
  await acRow.hover()
  await acRow.click()
  await page.locator(`${GOAL_CARD} .dswf-block-head-title`).hover()
  await expect(page.locator(`${AC_WIRE}.has-active`)).toHaveCount(0)
  const idleOpacity = await page
    .locator('.dswf-acw-wires path')
    .first()
    .evaluate((el) => getComputedStyle(el).opacity)
  expect(
    Number.parseFloat(idleOpacity),
    `无高亮态连线透明度应为 1（实测 ${idleOpacity}）`,
  ).toBeCloseTo(1, 5)
})

test('点任务行首行在行内展开/收起任务详情；运行中会话可点开、已结束与不可用不可点', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'ac-wire').click()
  const row = page.locator("[data-dswf-acw-task='t2']")
  const main = row.locator('.dswf-acw-task-main')

  // AC-1：点首行展开（aria-expanded 同步、详情在场），再点收起
  await expect(main).toHaveAttribute('aria-expanded', 'false')
  await expect(row.locator('[data-dswf-task-detail]')).toHaveCount(0)
  await main.click()
  await expect(main).toHaveAttribute('aria-expanded', 'true')
  await expect(row.locator('[data-dswf-task-detail="t2"]')).toBeVisible()
  const detail = row.locator('[data-dswf-task-detail="t2"]')
  const keys = detail.locator('.dswf-task-k')
  await expect(keys).toHaveText(['状态', '执行会话', '验收判据'])
  await main.click()
  await expect(main).toHaveAttribute('aria-expanded', 'false')
  await expect(row.locator('[data-dswf-task-detail]')).toHaveCount(0)

  // AC-2：再展开——运行中会话徽标可点，点击打开该会话（夹具端口记录到状态条）
  await main.click()
  const live = detail.locator("[data-dswf-task-sess='s-live']")
  await expect(live).toHaveAttribute('data-dswf-task-sess-open', '')
  await live.click()
  await expect(page.locator('[data-dswf-fx-opened-session]')).toHaveText(
    '已打开 s-live',
  )

  // AC-2：已结束会话与概要缺席会话不可点（无打开锚、非 button）
  const ended = detail.locator("[data-dswf-task-sess='s-ended']")
  await expect(ended).toContainText('会话已结束')
  await expect(ended).not.toHaveAttribute('data-dswf-task-sess-open', '')
  await ended.click({ force: true })
  await expect(page.locator('[data-dswf-fx-opened-session]')).toHaveText(
    '已打开 s-live',
  )

  // AC-2：概要缺席会话不可点（t3 只挂 s-gone）
  const row3 = page.locator("[data-dswf-acw-task='t3']")
  await row3.locator('.dswf-acw-task-main').click()
  const gone = row3.locator("[data-dswf-task-sess='s-gone']")
  await expect(gone).toContainText('会话不可用')
  await expect(gone).not.toHaveAttribute('data-dswf-task-sess-open', '')
  await gone.click({ force: true })
  await expect(page.locator('[data-dswf-fx-opened-session]')).toHaveText(
    '已打开 s-live',
  )
})

test('DAG 节点与泳道卡片打开任务详情浮层；键盘回车/空格同等触发；内容与行内展开一致', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'ac-wire').click()
  const tabs = page.locator(`${GOAL_CARD} [role='tab']`)
  const modalTitle = page.locator('[role="dialog"][aria-modal="true"]')

  // 点 DAG 节点（任务 18 真实视图）：浮层打开、标题「任务 · 编号 标题」、
  // 内容 = 行内展开同一业务组件锚
  await tabs.nth(1).click()
  await page.locator("[data-dswf-wb-dag-node='t1']").click()
  await expect(modalTitle).toContainText('任务 · 3.1 AC 连线视图精确对齐呈现')
  await expect(
    page.locator("[data-dswf-task-detail='t1'] [data-dswf-task-crit]"),
  ).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(modalTitle).toHaveCount(0)

  // 键盘回车同等触发（泳道卡片）：focus + Enter 打开同一浮层
  await tabs.nth(2).click()
  const card = page.locator("[data-dswf-wb-swim-card='t2']")
  await card.focus()
  await page.keyboard.press('Enter')
  await expect(modalTitle).toContainText(
    '任务 · 3.2 连线按判据对齐规则逐条推导的连线呈现',
  )
  await page.keyboard.press('Escape')
  await expect(modalTitle).toHaveCount(0)

  // 空格同等触发（DAG 节点）
  await tabs.nth(1).click()
  const node = page.locator("[data-dswf-wb-dag-node='t1']")
  await node.focus()
  await page.keyboard.press(' ')
  await expect(modalTitle).toContainText('任务 · 3.1')
  await page.keyboard.press('Escape')
  await expect(modalTitle).toHaveCount(0)
})

test('主区 <900px 连线隐藏（容器观测）：788 无连线、1440 恢复', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'ac-wire').click()
  await control(page, 'width', '1440').click()
  await expect(
    page.locator(`${AC_WIRE} .dswf-acw-wires path`).first(),
  ).toBeVisible()
  await expect(page.locator(AC_WIRE)).not.toHaveAttribute(
    'data-dswf-acw-narrow',
  )

  await control(page, 'width', '788').click()
  await expect(page.locator(`${AC_WIRE} .dswf-acw-wires path`)).toHaveCount(0)
  await expect(page.locator(AC_WIRE)).toHaveAttribute(
    'data-dswf-acw-narrow',
    '',
  )
  // 状态后效：锚点行仍在（只隐藏连线），行内容可读
  await expect(page.locator("[data-dswf-acw-ac='a1']")).toBeVisible()

  await control(page, 'width', '1440').click()
  await expect(
    page.locator(`${AC_WIRE} .dswf-acw-wires path`).first(),
  ).toBeVisible()
})

test('面包屑两级与三级、胶囊等宽刻度与回概览回调', async ({ page }) => {
  await page.goto('/')
  await control(page, 'blocks', 'crumb').click()

  // 概览页两级：Forge › 项目名称，末级 slug 缺席
  await expect(page.locator('[data-dswf-crumb-root]')).toHaveText('Forge')
  await expect(page.locator(PROJECT_CHIP)).toHaveText('dsh-forge')
  await expect(page.locator(SPEC_CHIP)).toHaveCount(0)
  await expect(page.locator('[data-dswf-fixture-viewport]')).toHaveAttribute(
    'data-dswf-fixture-crumb-view',
    'overview',
  )

  // 胶囊刻度：等宽字体族 + 24px 高（原型 .crumb-chip）
  const chip = await page.locator(PROJECT_CHIP).evaluate((el) => {
    const style = getComputedStyle(el)
    const rect = el.getBoundingClientRect()
    return {
      fontFamily: style.fontFamily,
      height: rect.height,
      monospace: style.fontFamily.toLowerCase().includes('mono'),
    }
  })
  expect(chip.monospace, `胶囊字体族 ${chip.fontFamily} 应为等宽族`).toBe(true)
  expect(
    chip.height,
    `胶囊高 ${chip.height}px 应为 24px（原型 .crumb-chip 刻度）`,
  ).toBeGreaterThanOrEqual(23)
  expect(chip.height).toBeLessThanOrEqual(25)

  // 详情页三级 + slug Tooltip 三行不换行（非原生 title）
  await control(page, 'view', 'detail').click()
  await expect(page.locator(SPEC_CHIP)).toHaveText('forge-workbench-panorama')
  await expect(page.locator('[data-dswf-fixture-viewport]')).toHaveAttribute(
    'data-dswf-fixture-crumb-view',
    'spec-detail',
  )
  await page.locator(SPEC_CHIP).hover()
  const tooltip = page.locator('[role="tooltip"]').filter({
    hasText: '标题：工作台 M2',
  })
  await expect(tooltip).toBeVisible()
  const tipText = await tooltip.innerText()
  expect(tipText).toContain('Spec')
  expect(tipText).toContain('归属：')
  const tipLines = await tooltip.evaluate((el) => el.getClientRects().length)
  expect(tipLines, 'Tooltip 气泡整体应为单行盒（行内不换行）').toBe(1)

  // 点 Forge 回概览（回调 props）：末级消失
  await page.locator('[data-dswf-crumb-root]').click()
  await expect(page.locator(SPEC_CHIP)).toHaveCount(0)
})

test('项目信息卡：四目录行、不可达异常无复制图标、复制 Toast 居中', async ({
  page,
}) => {
  await page.goto('/')
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await control(page, 'blocks', 'crumb').click()

  await page.locator(PROJECT_CHIP).hover()
  const card = page.locator('[data-dswf-project-tip]')
  await expect(card).toBeVisible()
  // 首行「项目 <名称>」+ 四目录行（三可达 + 一不可达）
  await expect(card.locator("[data-dswf-dir-row='ok']")).toHaveCount(3)
  await expect(card.locator("[data-dswf-dir-row='bad']")).toHaveCount(1)
  await expect(card.locator('[data-dswf-project-tip-head]')).toContainText(
    '项目 dsh-forge',
  )
  // 不可达行：红字「异常」标注、无复制图标；可达行均有复制图标
  await expect(
    card.locator("[data-dswf-dir-row='bad'] .dswf-crumb-tip-bad"),
  ).toHaveText('异常')
  await expect(
    card.locator("[data-dswf-dir-row='bad'] [data-dswf-dir-copy]"),
  ).toHaveCount(0)
  await expect(card.locator('[data-dswf-dir-copy]')).toHaveCount(3)
  // 汇总行「N 项目录服务降级」
  await expect(card.locator('[data-dswf-dir-degraded]')).toHaveText(
    '1 项目录服务降级',
  )

  // 点复制图标：剪贴板 = 目录路径，官方 Toast 在屏幕中央上方提示「已复制<标签>」
  await card.locator("[data-dswf-dir-copy='文档位置']").click()
  const clipboard = await page.evaluate(() => navigator.clipboard.readText())
  expect(clipboard, '剪贴板应为该目录路径').toBe(
    'Z:\\project\\dsh\\dsh-forge\\.forge',
  )
  const toast = page.locator('[role="alert"]').filter({ hasText: '已复制' })
  await expect(toast).toBeVisible()
  await expect(toast).toHaveText('已复制文档位置')
  const toastBox = await toast.boundingBox()
  if (toastBox === null) throw new Error('Toast 取框失败')
  const viewportWidth = await page.evaluate(() => window.innerWidth)
  expect(
    Math.abs(toastBox.x + toastBox.width / 2 - viewportWidth / 2),
    `Toast 水平中心应居中（偏移应 ≤ 4px）`,
  ).toBeLessThanOrEqual(4)
  expect(toastBox.y, `Toast 顶部 ${toastBox.y}px 应在屏幕上方`).toBeLessThan(
    100,
  )
})

// detail/ 壳（任务 9）：三层叠开、Esc 逐层、焦点恢复、滚动恢复、叠层 blur 收敛与 Esc 捕获缝
const STACK_SCROLL = '[data-dswf-stack-scroll]'
const DIALOGS = "[role='dialog'][aria-modal='true']"

// 官方 mask blur 实机形态：主题本体 --dsw-mask-blur: none（gradient-shadow-text.css L19，
// blocking mask 只压暗不模糊）；backdropBlur=false 的差异落在 inline backdrop-filter 收口。
async function maskFiltersOf(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('.dswf-ovl')].map((dialog) => {
      const root = dialog.parentElement
      const mask = root?.firstElementChild
      return mask instanceof HTMLElement
        ? (mask.style.backdropFilter ?? '')
        : ''
    }),
  )
}

test('叠层浮层：三层叠开、Esc 只关最顶层、焦点落浮层并回触发元素、滚动恢复、仅底层保 blur', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'stack').click()

  // 滚动主区夹具滚容器（离开顶部），打开任务弹窗后关闭——滚动位置应恢复
  const scroller = page.locator(STACK_SCROLL)
  await scroller.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  const scrollTopBefore = await scroller.evaluate((el) => el.scrollTop)
  expect(
    scrollTopBefore,
    `夹具滚容器应已离开顶部（scrollTop=${scrollTopBefore}）`,
  ).toBeGreaterThan(0)

  // 触发元素在滚容器深处：preventScroll 聚焦后派发点击，避免自动滚入视改写快照
  const trigger = page.locator('[data-dswf-stack-open]')
  await trigger.evaluate((el) => {
    el.focus({ preventScroll: true })
  })
  await trigger.dispatchEvent('click')
  await expect(page.locator(DIALOGS)).toHaveCount(1)
  // 打开时焦点落在浮层本身（data-modal-autofocus 焦点壳）
  await expect(page.locator('[data-dswf-detail-body]').last()).toBeFocused()
  // 底层（唯一层）不设 inline 收口，走官方默认 mask 形态
  let masks = await maskFiltersOf(page)
  expect(masks[0], '单层底层 mask 应无 inline blur 收口').toBe('')

  await page.locator('[data-dswf-stack-open-detail]').click()
  await expect(page.locator(DIALOGS)).toHaveCount(2)
  await expect(page.locator('[data-dswf-detail-body]').last()).toBeFocused()
  await page.locator('[data-dswf-stack-open-status]').click()
  await expect(page.locator(DIALOGS)).toHaveCount(3)
  await expect(page.locator('[data-dswf-detail-body]').last()).toBeFocused()

  // 叠层 blur 收敛：底层保官方默认形态，其上各层显式收口（backdropBlur=false）
  masks = await maskFiltersOf(page)
  expect(masks[0], '三层叠开底层 mask 应无 inline blur 收口').toBe('')
  expect(masks[1], '中层 mask 应显式收口 backdrop-filter:none').toBe('none')
  expect(masks[2], '顶层 mask 应显式收口 backdrop-filter:none').toBe('none')

  // Esc 只关最顶层，其余层保持；焦点逐层回触发元素
  await page.keyboard.press('Escape')
  await expect(page.locator(DIALOGS)).toHaveCount(2)
  await expect(page.locator('[data-dswf-stack-open-status]')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator(DIALOGS)).toHaveCount(1)
  await expect(page.locator('[data-dswf-stack-open-detail]')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator(DIALOGS)).toHaveCount(0)
  await expect(page.locator('[data-dswf-stack-open]')).toBeFocused()

  // 关闭后滚动位置回到原值（焦点恢复不以滚动位移为代价）
  const scrollTopAfter = await scroller.evaluate((el) => el.scrollTop)
  expect(
    Math.abs(scrollTopAfter - scrollTopBefore),
    `滚动位置应恢复：关前 ${scrollTopBefore} 关后 ${scrollTopAfter}`,
  ).toBeLessThanOrEqual(1)
})

test('弹窗内非 dialog 层经 Modal.onKeyDownCapture 缝先吃 Esc：层收起而弹窗保持', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'stack').click()
  await page.locator('[data-dswf-stack-open]').click()
  await expect(page.locator(DIALOGS)).toHaveCount(1)

  await page.locator('[data-dswf-stack-popover-btn]').click()
  await expect(page.locator('[data-dswf-stack-popover]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-dswf-stack-popover]')).toHaveCount(0)
  await expect(page.locator(DIALOGS)).toHaveCount(1)

  // 缝不消费时 Esc 落到官方 Esc 监听，弹窗关闭
  await page.keyboard.press('Escape')
  await expect(page.locator(DIALOGS)).toHaveCount(0)
})

// 任务弹窗（任务 17）：「任务」按钮打开官方 Modal、1120px 上限、标题行（标题 / slug / N 条任务 /
// 三视图切换）、主体与详情页中段同一业务组件（默认 AC 连线、弹窗变体连线 .22）、0 任务态。
test('任务弹窗：任务按钮打开、1120px 上限、标题行齐备、主体默认 AC 连线（弹窗变体）', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'task-modal').click()
  await page.locator('[data-dswf-task-modal-open]').click()
  const dialog = page.locator(DIALOGS)
  await expect(dialog).toHaveCount(1)

  // 宽度上限：dswf-ovl-wide = min(1120px, 100%)，实测卡面宽 ≤ 1120
  const width = await page.evaluate(() => {
    const ovl = document.querySelector('.dswf-ovl.dswf-ovl-wide')
    if (!(ovl instanceof HTMLElement)) throw new Error('未找到宽档弹窗卡面')
    return ovl.getBoundingClientRect().width
  })
  expect(
    width,
    `任务弹窗卡面宽度 ${width}px 应 ≤ 1120px 上限`,
  ).toBeLessThanOrEqual(1120)

  // 标题行：标题「任务 · <Spec 标题>」+ slug + 「N 条任务」+ 三视图切换
  await expect(
    dialog.getByText('任务 · 工作台 M2：概览与 Spec 详情', { exact: true }),
  ).toBeVisible()
  await expect(dialog.locator('[data-dswf-task-modal-slug]')).toHaveText(
    'forge-workbench-panorama',
  )
  await expect(dialog.locator('[data-dswf-task-modal-count]')).toHaveText(
    '4 条任务',
  )
  const tabs = dialog.locator("[role='tab']")
  await expect(tabs).toHaveCount(3)
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true')

  // 主体 = 同一业务组件：AC 连线视图默认呈现、弹窗变体（连线高亮 --accent / 无关线 .22）
  const wires = dialog.locator('[data-dswf-ac-wire]')
  await expect(wires).toHaveAttribute('data-dswf-acw-variant', 'modal')
  await expect(wires.locator('[data-dswf-acw-ac]')).toHaveCount(3)
  await wires.locator('[data-dswf-acw-ac]').first().hover()
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const dim = document.querySelector(
            ".dswf-ovl [data-dswf-acw-variant='modal'] .dswf-acw-wires path:not(.is-active)",
          )
          return dim === null ? null : getComputedStyle(dim).opacity
        }),
      { timeout: 2000 },
    )
    .toBe('0.22')
  // 状态后效：Esc 关闭弹窗
  await page.keyboard.press('Escape')
  await expect(page.locator(DIALOGS)).toHaveCount(0)
})

test('任务弹窗 0 任务态：DAG 与泳道视图显示「该 Spec 暂无任务」', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'task-modal').click()
  await page.locator('[data-dswf-task-modal-open-empty]').click()
  const dialog = page.locator(DIALOGS)
  await expect(dialog).toHaveCount(1)
  await expect(dialog.locator('[data-dswf-task-modal-count]')).toHaveText(
    '0 条任务',
  )

  const tabs = dialog.locator("[role='tab']")
  await tabs.nth(1).click()
  await expect(dialog.locator("[data-dswf-goal-pane='dag']")).toBeVisible()
  await expect(
    dialog.locator("[data-dswf-goal-pane='dag'] [data-dswf-empty]"),
  ).toHaveText('该 Spec 暂无任务')

  await tabs.nth(2).click()
  await expect(dialog.locator("[data-dswf-goal-pane='swimlane']")).toBeVisible()
  await expect(
    dialog.locator("[data-dswf-goal-pane='swimlane'] [data-dswf-empty]"),
  ).toHaveText('该 Spec 暂无任务')

  // 状态后效：切回 AC 连线视图正常呈现空任务区
  await tabs.nth(0).click()
  await expect(
    dialog.locator("[data-dswf-goal-pane='wires'] [data-dswf-acw-empty]"),
  ).toHaveText('该 Spec 暂无任务')
  await page.keyboard.press('Escape')
  await expect(page.locator(DIALOGS)).toHaveCount(0)
})

// ── DAG / 泳道真实视图（任务 18）：几何、状态语义与滚动行为（AC-1..AC-5）──
const DAG_PANE = "[data-dswf-goal-pane='dag']"
const SWIM_PANE = "[data-dswf-goal-pane='swimlane']"
const DAG_WRAP = '[data-dswf-wb-dag-wrap]'

async function selectView(page: Page, index: number): Promise<void> {
  await page.locator(`${GOAL_CARD} [role='tab']`).nth(index).click()
}

test('DAG 视图（AC-1）：节点 190×72、间距 14/40、前置完成绿边、完成节点淡化、底部图例、零 AC 连线', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'ac-wire').click()
  await selectView(page, 1)

  // 只展示任务：DAG 面内零 AC 连线锚
  await expect(page.locator(`${DAG_PANE} [data-dswf-ac-wire]`)).toHaveCount(0)

  const geo = await page.evaluate(() => {
    const rectOf = (el: Element) => el.getBoundingClientRect()
    const node = (id: string) =>
      document.querySelector(`[data-dswf-wb-dag-node='${id}']`)
    const canvas = document.querySelector('[data-dswf-wb-dag-canvas]')
    const t1 = node('t1')
    const t2 = node('t2')
    const t5 = node('t5')
    const doneEdge = document.querySelector("[data-dswf-wb-dag-edge='t1->t2']")
    const backEdge = document.querySelector("[data-dswf-wb-dag-edge='t3->t2']")
    if (
      !(canvas instanceof HTMLElement) ||
      !(t1 instanceof HTMLElement) ||
      !(t2 instanceof HTMLElement) ||
      !(t5 instanceof HTMLElement) ||
      !(doneEdge instanceof SVGPathElement) ||
      !(backEdge instanceof SVGPathElement)
    ) {
      return null
    }
    return {
      t1: {
        w: rectOf(t1).width,
        h: rectOf(t1).height,
        x: t1.offsetLeft,
        y: t1.offsetTop,
      },
      t5x: t5.offsetLeft,
      t2x: t2.offsetLeft,
      t2y: t2.offsetTop,
      doneIsGreen: doneEdge.classList.contains('is-done'),
      backIsGreen: backEdge.classList.contains('is-done'),
      backPresent: true,
      t1Opacity: getComputedStyle(t1).opacity,
      t2Opacity: getComputedStyle(t2).opacity,
      canvasW: canvas.offsetWidth,
      canvasH: canvas.offsetHeight,
    }
  })
  if (geo === null) throw new Error('DAG 几何取样失败（节点/边锚缺失）')
  expect(
    `${Math.round(geo.t1.w)}x${Math.round(geo.t1.h)}`,
    `节点尺寸 ${Math.round(geo.t1.w)}x${Math.round(geo.t1.h)} 应为 190x72（lib DAG_NODE_W/H）`,
  ).toBe('190x72')
  expect(
    Math.round(geo.t5x - geo.t1.x),
    `同行横距 ${(geo.t5x - geo.t1.x).toFixed(0)}px 应为 190+14（DAG_GAP_X）`,
  ).toBe(204)
  expect(
    Math.round(geo.t2y - geo.t1.y),
    `跨层纵距 ${(geo.t2y - geo.t1.y).toFixed(0)}px 应为 72+40（DAG_GAP_Y）`,
  ).toBe(112)
  expect(geo.doneIsGreen, '前置 t1 已完成的边 t1->t2 应为绿边').toBe(true)
  expect(geo.backIsGreen, '回边 t3->t2 非完成前置不应为绿').toBe(false)
  expect(
    Number.parseFloat(geo.t1Opacity),
    `完成节点 t1 透明度 ${geo.t1Opacity} 应淡化 0.7`,
  ).toBeCloseTo(0.7, 5)
  expect(
    Number.parseFloat(geo.t2Opacity),
    `未完成节点 t2 透明度应为 1`,
  ).toBeCloseTo(1, 5)
  // 画布尺寸 = lib layoutDag 行主序产物（8 内距×2 + 层宽列数×204 - 14 / 16 + 11 层×112 - 40）
  expect(Math.round(geo.canvasW)).toBe(614)
  expect(Math.round(geo.canvasH)).toBe(1208)

  await expect(page.locator('[data-dswf-wb-dag-legend]')).toBeVisible()
  await expect(page.locator('[data-dswf-wb-dag-legend]')).toContainText(
    '前置在上 · 箭头指向后续',
  )
})

test('DAG 画布（AC-2）：高度上限 62vh、超出内滚、回边不致布局失败', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'ac-wire').click()
  await selectView(page, 1)

  const wrap = await page.evaluate(() => {
    const el = document.querySelector('[data-dswf-wb-dag-wrap]')
    if (!(el instanceof HTMLElement)) return null
    return {
      maxHeightPx: getComputedStyle(el).maxHeight,
      vh: window.innerHeight,
      clientH: el.clientHeight,
      scrollH: el.scrollHeight,
    }
  })
  if (wrap === null) throw new Error('DAG wrap 取样失败')
  expect(
    wrap.maxHeightPx,
    `画布 max-height ${wrap.maxHeightPx} 应为 62vh（${Math.round(wrap.vh * 0.62)}px）`,
  ).toBe(`${Math.round(wrap.vh * 0.62)}px`)
  expect(
    wrap.scrollH,
    `画布内容高 ${wrap.scrollH} 应超出视口帽 ${wrap.clientH}（内滚前提）`,
  ).toBeGreaterThan(wrap.clientH)
  await page.locator(DAG_WRAP).evaluate((el) => {
    el.scrollTop = 120
  })
  const scrolled = await page.locator(DAG_WRAP).evaluate((el) => el.scrollTop)
  expect(
    scrolled,
    `画布应可在内部滚动（scrollTop=${scrolled}）`,
  ).toBeGreaterThan(0)
})

test('泳道列（AC-3）：TASK_STATUSES 八态分列、非空列 178px、空列收窄只留列头、零 AC 连线', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'ac-wire').click()
  await selectView(page, 2)

  await expect(page.locator(`${SWIM_PANE} [data-dswf-ac-wire]`)).toHaveCount(0)
  await expect(
    page.locator(`${SWIM_PANE} [data-dswf-wb-swim-col]`),
  ).toHaveCount(8)
  const cols = await page.evaluate(() => {
    const widthOf = (status: string) =>
      document
        .querySelector(`[data-dswf-wb-swim-col='${status}']`)
        ?.getBoundingClientRect().width ?? 0
    const emptyHeadsOnly = (status: string) => {
      const col = document.querySelector(`[data-dswf-wb-swim-col='${status}']`)
      return col?.querySelectorAll('.dswf-wb-swimcard').length ?? -1
    }
    return {
      completed: widthOf('completed'),
      pending: widthOf('pending'),
      rejected: widthOf('rejected'),
      rejectedCards: emptyHeadsOnly('rejected'),
      interruptedCards: emptyHeadsOnly('interrupted'),
      skippedCards: emptyHeadsOnly('skipped'),
    }
  })
  expect(
    Math.round(cols.completed),
    `非空列宽 ${Math.round(cols.completed)}px 应为 178px`,
  ).toBe(178)
  expect(Math.round(cols.pending)).toBe(178)
  expect(
    cols.rejected,
    `空列宽 ${Math.round(cols.rejected)}px 应收窄（< 178px）`,
  ).toBeLessThan(178)
  expect(cols.rejectedCards, '空列零卡片').toBe(0)
  expect(cols.interruptedCards).toBe(0)
  expect(cols.skippedCards).toBe(0)
})

test('泳道列头（AC-4）：26px 胶囊、粘顶不透明底色、纵向滚动无缝隙露出', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'ac-wire').click()
  await selectView(page, 2)

  // 列头内容：状态点 + 状态名 + 计数
  const head = page.locator("[data-dswf-wb-swim-col-head='completed']")
  await expect(head).toContainText('已完成')
  await expect(head).toContainText('12')

  const before = await page.evaluate(() => {
    const swim = document.querySelector('[data-dswf-wb-swim]')
    const headEl = document.querySelector(
      "[data-dswf-wb-swim-col-head='completed']",
    )
    // 原型 L576 结构：列头外包不透明 sticky 容器（padding 6 0 8 + margin-bottom -6），
    // 粘顶不透明底色在容器上——缝隙露出判据按容器取样。
    const stickyEl = document.querySelector(
      "[data-dswf-wb-swim-col='completed'] [data-dswf-wb-swim-colsticky]",
    )
    if (
      !(swim instanceof HTMLElement) ||
      !(headEl instanceof HTMLElement) ||
      !(stickyEl instanceof HTMLElement)
    ) {
      return null
    }
    const s = swim.getBoundingClientRect()
    const h = headEl.getBoundingClientRect()
    const st = stickyEl.getBoundingClientRect()
    return {
      headH: h.height,
      radius: getComputedStyle(headEl).borderRadius,
      bg: getComputedStyle(headEl).backgroundColor,
      stickyBg: getComputedStyle(stickyEl).backgroundColor,
      gap: st.top - s.top,
    }
  })
  if (before === null) throw new Error('泳道列头取样失败')
  expect(
    Math.round(before.headH),
    `列头高 ${Math.round(before.headH)}px 应为 26px`,
  ).toBe(26)
  expect(before.radius, `列头圆角 ${before.radius} 应为 9px（dsw-raw）`).toBe(
    '9px',
  )
  expect(before.bg, `列头底色 ${before.bg} 应不透明（非透明色）`).not.toBe(
    'rgba(0, 0, 0, 0)',
  )
  expect(
    before.stickyBg,
    `粘顶容器底色 ${before.stickyBg} 应不透明（非透明色）`,
  ).not.toBe('rgba(0, 0, 0, 0)')
  expect(
    Math.abs(before.gap),
    `未滚动时粘顶容器与滚动面顶部缝隙 ${before.gap}px 应 ≤ 1px（不从缝隙露出）`,
  ).toBeLessThanOrEqual(1)

  // 纵向滚动：sticky 容器粘在滚动面顶部（列头随容器粘顶），带不透明底色裁切卡片
  await page.locator('[data-dswf-wb-swim]').evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  const after = await page.evaluate(() => {
    const swim = document.querySelector('[data-dswf-wb-swim]')
    const stickyEl = document.querySelector(
      "[data-dswf-wb-swim-col='completed'] [data-dswf-wb-swim-colsticky]",
    )
    if (!(swim instanceof HTMLElement) || !(stickyEl instanceof HTMLElement)) {
      return null
    }
    const s = swim.getBoundingClientRect()
    const st = stickyEl.getBoundingClientRect()
    return { scrollTop: swim.scrollTop, gap: st.top - s.top }
  })
  if (after === null) throw new Error('泳道滚动态取样失败')
  expect(after.scrollTop, '泳道应发生纵向滚动').toBeGreaterThan(0)
  expect(
    Math.abs(after.gap),
    `滚动后粘顶容器应粘在滚动面顶部（缝隙 ${after.gap}px ≤ 1px）`,
  ).toBeLessThanOrEqual(1)
})

test('泳道卡片（AC-5）：编号 / fix 章 / 两行标题 / 完成耗时 / ⟞挂接计数；超宽横向滚动', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'ac-wire').click()
  await selectView(page, 2)

  const card1 = page.locator("[data-dswf-wb-swim-card='t1']")
  await expect(card1).toContainText('3.1')
  await expect(card1).toContainText('⏱ 1h30m')
  await expect(card1).toContainText('⟞1')
  // fix 章（修复任务）：源任务在场的卡显 fix
  const fixCard = page.locator("[data-dswf-wb-swim-card='sc1']")
  await expect(fixCard.locator('.dswf-wb-fixchip')).toHaveText('fix')
  // 两行标题截断：长标题卡 line-clamp 2 且高度不超过两行
  const clamp = await page
    .locator("[data-dswf-wb-swim-card='sc0'] .dswf-wb-swimcard-title")
    .evaluate((el) => ({
      clamp: getComputedStyle(el).webkitLineClamp,
      h: el.getBoundingClientRect().height,
    }))
  expect(clamp.clamp, `标题 line-clamp ${clamp.clamp} 应为 2（两行截断）`).toBe(
    '2',
  )
  expect(
    clamp.h,
    `标题盒高 ${clamp.h}px 应不超过两行（≤ 40px）`,
  ).toBeLessThanOrEqual(40)

  // 超宽横向滚动：788 窄视口下列宽和超出视图，scrollLeft 可滚动
  await control(page, 'width', '788').click()
  const overflow = await page.evaluate(() => {
    const el = document.querySelector('[data-dswf-wb-swim]')
    if (!(el instanceof HTMLElement)) return null
    return { scrollW: el.scrollWidth, clientW: el.clientWidth }
  })
  if (overflow === null) throw new Error('泳道横滚取样失败')
  expect(
    overflow.scrollW,
    `泳道内容宽 ${overflow.scrollW} 应超出视图宽 ${overflow.clientW}（横向滚动前提）`,
  ).toBeGreaterThan(overflow.clientW)
  await page.locator('[data-dswf-wb-swim]').evaluate((el) => {
    el.scrollLeft = 200
  })
  const scrollLeft = await page
    .locator('[data-dswf-wb-swim]')
    .evaluate((el) => el.scrollLeft)
  expect(
    scrollLeft,
    `泳道应可在视图内横向滚动（scrollLeft=${scrollLeft}）`,
  ).toBe(200)
})

// ── 筛选原子（任务 6）：卡头与条数口径、状态多选与 forge 状态枚举 ──
const FILTER_CARD = (kind: string) => `[data-dswf-fx-filter-card='${kind}']`
const FILTER_MENU = (kind: string) =>
  `[data-dswf-multiselect='${kind}'] [role='listbox']`
const FILTER_BTN = (kind: string) =>
  `[data-dswf-multiselect='${kind}'] > button`
const FILTER_VALUE = (kind: string) =>
  `[data-dswf-multiselect='${kind}'] .dswf-select-value`
const EVIDENCE_DIR = '.forge/tmp/m2-evidence/6'

const ENUM_LABELS: Record<string, readonly string[]> = {
  roadmap: ['全部', '待开始', '进行中', '待验收', '已完成'],
  spec: [
    '全部',
    '草稿',
    '待评审',
    '已批准',
    '实现中',
    '待验收',
    '已完成',
    '已废弃',
  ],
  bug: ['全部', '待修复', '已修复', '无法复现', '已关闭'],
}

async function openFilterMenu(page: Page, kind: string): Promise<void> {
  await page.locator(FILTER_BTN(kind)).click()
  await expect(page.locator(FILTER_MENU(kind))).toBeVisible()
}

async function clickOption(
  page: Page,
  kind: string,
  label: string,
): Promise<void> {
  await page
    .locator(FILTER_MENU(kind))
    .getByText(label, { exact: true })
    .click()
}

test('筛选卡头（AC-1/AC-2）：标题左计数右筛选不换行、最小高 36px、条数 N 条 ↔ 命中/总数 条', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'filters').click()

  const heads = await page.evaluate(() => {
    return [...document.querySelectorAll('[data-dswf-fx-filter-card]')].map(
      (card) => {
        const head = card.querySelector('[data-dswf-block-head]')
        const trailing = card.querySelector('.dswf-block-head-trailing')
        if (!(head instanceof HTMLElement)) return null
        return {
          headHeight: head.getBoundingClientRect().height,
          minHeight: Number.parseFloat(getComputedStyle(head).minHeight),
          trailingNowrap:
            trailing instanceof HTMLElement
              ? getComputedStyle(trailing).whiteSpace
              : '',
          count: card.querySelector('[data-dswf-block-head-count]')
            ?.textContent,
        }
      },
    )
  })
  expect(
    heads.filter((head) => head === null),
    '三张筛选卡头均应取样成功',
  ).toEqual([])
  for (const head of heads) {
    if (head === null) continue
    expect(
      head.headHeight,
      `卡头实高 ${head.headHeight}px 应 ≥ 最小高 ${head.minHeight}px（36px 刻度）`,
    ).toBeGreaterThanOrEqual(head.minHeight)
    expect(
      head.minHeight,
      `卡头最小高应解析为 36px（实测 ${head.minHeight}px）`,
    ).toBe(36)
    expect(head.trailingNowrap, '右侧筛选工具组应不换行').toBe('nowrap')
    expect(head.count, `未筛选条数应为「4 条」（实测 ${head.count}）`).toBe(
      '4 条',
    )
  }

  // 筛选生效：勾选 Roadmap「进行中」→ 条数切「命中 / 总数 条」；取消勾选回「N 条」
  await openFilterMenu(page, 'roadmap')
  await clickOption(page, 'roadmap', '进行中')
  await expect(
    page.locator(`${FILTER_CARD('roadmap')} [data-dswf-block-head-count]`),
  ).toHaveText('1 / 4 条')
  await expect(
    page.locator(`${FILTER_CARD('roadmap')} [data-dswf-block-head]`),
  ).toHaveAttribute('data-dswf-block-head-filtered', '')
  await clickOption(page, 'roadmap', '进行中')
  await expect(
    page.locator(`${FILTER_CARD('roadmap')} [data-dswf-block-head-count]`),
  ).toHaveText('4 条')
  await expect(
    page.locator(`${FILTER_CARD('roadmap')} [data-dswf-block-head]`),
  ).not.toHaveAttribute('data-dswf-block-head-filtered')
})

test('状态多选（AC-3）：「状态：」前缀、多选保持展开显「已选 N 项」、「全部」清空其余', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'filters').click()

  // 引导词前缀
  await expect(
    page.locator(`${FILTER_BTN('roadmap')} .dswf-select-leading`),
  ).toHaveText('状态：')

  await openFilterMenu(page, 'roadmap')
  await clickOption(page, 'roadmap', '待开始')
  await clickOption(page, 'roadmap', '进行中')
  // 多选勾选后下拉保持展开
  await expect(page.locator(FILTER_MENU('roadmap'))).toBeVisible()
  await expect(page.locator(FILTER_VALUE('roadmap'))).toHaveText('已选 2 项')

  // 「全部」清空其余勾选，条数口径随之回「N 条」
  await clickOption(page, 'roadmap', '全部')
  await expect(page.locator(FILTER_VALUE('roadmap'))).toHaveText('全部')
  await expect(
    page.locator(`${FILTER_CARD('roadmap')} [data-dswf-block-head-count]`),
  ).toHaveText('4 条')
  const checks = await page.evaluate(() => {
    const menu = document.querySelector("[data-dswf-multiselect='roadmap']")
    return [...(menu?.querySelectorAll('input[type="checkbox"]') ?? [])].map(
      (box) => (box instanceof HTMLInputElement ? box.checked : null),
    )
  })
  expect(checks, '选「全部」后仅「全部」勾选、其余清空').toEqual([
    true,
    false,
    false,
    false,
    false,
  ])

  // Esc 收起、焦点回按钮
  await page.keyboard.press('Escape')
  await expect(page.locator(FILTER_MENU('roadmap'))).toHaveCount(0)
  await expect(page.locator(FILTER_BTN('roadmap'))).toBeFocused()
})

test('状态枚举（AC-4）：三域选项与 forge 状态枚举逐一一致', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'filters').click()

  for (const kind of ['roadmap', 'spec', 'bug'] as const) {
    await openFilterMenu(page, kind)
    // 多选行文本在官方 Checkbox 的 label 内（无 .dswf-select-row-label span），取行整体文本
    const labels = await page
      .locator(`${FILTER_MENU(kind)} .dswf-select-row`)
      .allInnerTexts()
    expect(
      labels.map((text) => text.trim()),
      `${kind} 选项应与 forge 状态枚举逐一一致`,
    ).toEqual([...(ENUM_LABELS[kind] ?? [])])
    await page.keyboard.press('Escape')
    await expect(page.locator(FILTER_MENU(kind))).toHaveCount(0)
  }
})

test('筛选原子双主题取证截图：浅色 / 深色落 .forge/tmp/m2-evidence/6/', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'filters').click()
  await expect(page.locator('[data-dswf-fx-filters]')).toBeVisible()

  await page.screenshot({
    path: `${EVIDENCE_DIR}/filters-light.png`,
    fullPage: true,
  })
  await control(page, 'theme', 'dark').click()
  await expect(page.locator('body')).toHaveAttribute('data-ds-dark-theme', '')
  await page.screenshot({
    path: `${EVIDENCE_DIR}/filters-dark.png`,
    fullPage: true,
  })
})

// ── 筛选原子（任务 7）：勾选即时刷新与保持展开、按钮定宽、MenuSurface 与按钮等宽
// 行高 34px 与选中底色、键盘 ↑/↓/Enter/Esc、焦点移出即收起、搜索框 280px 上限与
// 「清除全部筛选」重置；取证落 .forge/tmp/m2-evidence/7/ ──
const FILTER_SEARCH = (kind: string) => `[data-dswf-search='${kind}']`
const FILTER_SEARCH_RESET = (kind: string) =>
  `${FILTER_SEARCH(kind)} [data-dswf-search-reset]`
const EVIDENCE_DIR_7 = '.forge/tmp/m2-evidence/7'

async function boxOf(page: Page, selector: string): Promise<number> {
  const box = await page.locator(selector).boundingBox()
  if (box === null) throw new Error(`取样失败：${selector}`)
  return box.width
}

test('多选勾选（AC-1）：列表即时刷新、下拉保持展开、按钮宽度固定不随选中项变化', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'filters').click()

  const btn = FILTER_BTN('roadmap')
  const widthBefore = await boxOf(page, btn)
  await openFilterMenu(page, 'roadmap')
  await clickOption(page, 'roadmap', '待开始')
  // 勾选后下拉保持展开、条数口径即时刷新
  await expect(page.locator(FILTER_MENU('roadmap'))).toBeVisible()
  await expect(
    page.locator(`${FILTER_CARD('roadmap')} [data-dswf-block-head-count]`),
  ).toHaveText('1 / 4 条')
  await clickOption(page, 'roadmap', '进行中')
  await expect(page.locator(FILTER_VALUE('roadmap'))).toHaveText('已选 2 项')
  await expect(page.locator(FILTER_MENU('roadmap'))).toBeVisible()
  await expect(
    page.locator(`${FILTER_CARD('roadmap')} [data-dswf-block-head-count]`),
  ).toHaveText('2 / 4 条')
  // 按钮宽度固定：显示文案从「全部」→「已选 2 项」宽度零变化
  const widthAfter = await boxOf(page, btn)
  expect(widthAfter, `按钮宽 ${widthBefore} → ${widthAfter} 应不变`).toBe(
    widthBefore,
  )
})

test('下拉浮面（AC-2）：复用 MenuSurface、与按钮等宽、行高 34px、选中项底色', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'filters').click()

  await openFilterMenu(page, 'roadmap')
  await clickOption(page, 'roadmap', '待开始')
  const btn = FILTER_BTN('roadmap')
  const menu = FILTER_MENU('roadmap')
  const widths = await page.evaluate(
    ([btnSel, menuSel]) => {
      const button = document.querySelector(btnSel)
      const surface = document.querySelector(menuSel)
      if (!(button instanceof HTMLElement)) return null
      if (!(surface instanceof HTMLElement)) return null
      const surfaceTag = surface.tagName.toLowerCase()
      return {
        button: button.getBoundingClientRect().width,
        menu: surface.getBoundingClientRect().width,
        surfaceTag,
      }
    },
    [btn, menu] as const,
  )
  if (widths === null) throw new Error('下拉浮面几何取样失败')
  expect(widths.surfaceTag, '浮面应为官方 MenuSurface（div 载体）').toBe('div')
  expect(
    widths.menu,
    `菜单宽 ${widths.menu} 应与按钮宽 ${widths.button} 等宽`,
  ).toBeCloseTo(widths.button, 1)
  const rows = await page.evaluate((menuSel) => {
    return [
      ...document.querySelectorAll(`${menuSel} .dswf-select-row`),
    ].flatMap((row) => {
      if (!(row instanceof HTMLElement)) return []
      return [
        {
          height: row.getBoundingClientRect().height,
          selected: row.hasAttribute('data-dswf-selected'),
          bg: getComputedStyle(row).backgroundColor,
        },
      ]
    })
  }, menu)
  expect(rows.length, '全部五行取样齐全').toBe(5)
  for (const row of rows) {
    expect(row.height, `行高 ${row.height}px 应为 34px 刻度`).toBeCloseTo(34, 0)
  }
  const selectedRow = rows.find((row) => row.selected)
  const plainRow = rows.find((row) => !row.selected)
  if (selectedRow === undefined || plainRow === undefined)
    throw new Error('选中/未选中行取样失败')
  expect(selectedRow.bg, '选中项应以底色标示').not.toBe(plainRow.bg)
  expect(selectedRow.bg, '选中项底色非透明').not.toBe('rgba(0, 0, 0, 0)')
})

test('键盘与焦点（AC-2）：↑/↓ 移活动项、Enter 选中刷新、Esc 回焦按钮、焦点移出即收起', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'filters').click()

  const btn = page.locator(FILTER_BTN('roadmap'))
  await btn.focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.locator(FILTER_MENU('roadmap'))).toBeVisible()
  await expect(
    page.locator(`${FILTER_MENU('roadmap')} .dswf-select-row.is-active`),
  ).toHaveText(/全部/)
  await page.keyboard.press('ArrowDown')
  await expect(
    page.locator(`${FILTER_MENU('roadmap')} .dswf-select-row.is-active`),
  ).toHaveText(/待开始/)
  await page.keyboard.press('Enter')
  // 多选 Enter 勾选后保持展开、条数口径即时刷新
  await expect(page.locator(FILTER_MENU('roadmap'))).toBeVisible()
  await expect(
    page.locator(`${FILTER_CARD('roadmap')} [data-dswf-block-head-count]`),
  ).toHaveText('1 / 4 条')
  await page.keyboard.press('Escape')
  await expect(page.locator(FILTER_MENU('roadmap'))).toHaveCount(0)
  await expect(btn).toBeFocused()

  // 重开后活动项落回首行；↑ 反向移动后 Esc 收起、焦点回按钮
  await page.keyboard.press('ArrowDown')
  await expect(page.locator(FILTER_MENU('roadmap'))).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowUp')
  await expect(
    page.locator(`${FILTER_MENU('roadmap')} .dswf-select-row.is-active`),
  ).toHaveText(/待开始/)
  await page.keyboard.press('Escape')
  await expect(page.locator(FILTER_MENU('roadmap'))).toHaveCount(0)
  await expect(btn).toBeFocused()

  // 焦点移出根即收起（焦点落到根外元素）
  await page.keyboard.press('ArrowDown')
  await expect(page.locator(FILTER_MENU('roadmap'))).toBeVisible()
  await page.locator(`${FILTER_SEARCH('roadmap')} input`).focus()
  await expect(page.locator(FILTER_MENU('roadmap'))).toHaveCount(0)
})

test('搜索框（AC-3/AC-4）：官方 Input 包裹、宽上限 280px、输入焦点保持、重置「清除全部筛选」清全量并刷新', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'filters').click()

  const search = FILTER_SEARCH('roadmap')
  const input = page.locator(`${search} input`)
  // 无筛选条件时不显示重置图标
  await expect(page.locator(FILTER_SEARCH_RESET('roadmap'))).toHaveCount(0)
  // 宽度上限 280px
  const cap = await page.evaluate((sel) => {
    const el = document.querySelector(sel)
    return el instanceof HTMLElement
      ? Number.parseFloat(getComputedStyle(el).maxWidth)
      : null
  }, search)
  expect(cap, `搜索框 max-width ${cap} 应解析为 280px 上限`).toBe(280)
  // 输入过滤即时刷新且焦点保持在框内
  await input.click()
  await input.fill('rm-1')
  await expect(
    page.locator('[data-dswf-fx-filter-row]', { hasText: 'rm-1' }),
  ).toBeVisible()
  await expect(
    page.locator('[data-dswf-fx-filter-row]', { hasText: 'rm-2' }),
  ).toHaveCount(0)
  await expect(
    page.locator(`${FILTER_CARD('roadmap')} [data-dswf-block-head-count]`),
  ).toHaveText('1 / 4 条')
  await expect(input).toBeFocused()
  // 重置图标出现，可访问名称「清除全部筛选」
  const reset = page.locator(FILTER_SEARCH_RESET('roadmap'))
  await expect(reset).toBeVisible()
  await expect(reset).toHaveAttribute('aria-label', '清除全部筛选')
  // 重置清掉关键词与状态筛选全量并刷新
  await openFilterMenu(page, 'roadmap')
  await clickOption(page, 'roadmap', '进行中')
  await expect(
    page.locator(`${FILTER_CARD('roadmap')} [data-dswf-block-head-count]`),
  ).toHaveText('0 / 4 条')
  await reset.click()
  await expect(input).toHaveValue('')
  await expect(
    page.locator(`${FILTER_CARD('roadmap')} [data-dswf-block-head-count]`),
  ).toHaveText('4 条')
  await expect(
    page.locator(`${FILTER_CARD('roadmap')} [data-dswf-fx-filter-row]`),
  ).toHaveCount(4)
  await expect(input).toBeFocused()
  // 筛选条件清零后重置图标随之隐藏（显示 = 实际生效筛选）
  await expect(page.locator(FILTER_SEARCH_RESET('roadmap'))).toHaveCount(0)
})

test('筛选原子（任务 7）双主题取证截图：浅色 / 深色落 .forge/tmp/m2-evidence/7/', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'filters').click()
  await expect(page.locator('[data-dswf-fx-filters]')).toBeVisible()
  await openFilterMenu(page, 'roadmap')
  await clickOption(page, 'roadmap', '进行中')
  await page.locator(FILTER_SEARCH('roadmap') + ' input').fill('rm')

  await page.screenshot({
    path: `${EVIDENCE_DIR_7}/filters-light.png`,
    fullPage: true,
  })
  await control(page, 'theme', 'dark').click()
  await expect(page.locator('body')).toHaveAttribute('data-ds-dark-theme', '')
  await page.screenshot({
    path: `${EVIDENCE_DIR_7}/filters-dark.png`,
    fullPage: true,
  })
})

// 概览三行四块（任务 10）取证：布局骨架双主题 × 并排/堆叠截图落盘；
// 依赖真实布局引擎的几何断言（388/388/444、单滚动条、堆叠统计栏位次）归任务 28 的 Playwright。
const OVERVIEW_EVIDENCE_DIR = '.forge/tmp/m2-evidence/10'

test('概览三行四块取证截图：双主题 × 并排/堆叠落 .forge/tmp/m2-evidence/10/', async ({
  page,
}) => {
  await page.goto('/')
  await expect(
    page.locator(`${BLOCKS} [data-dswf-block-kind='roadmap']`),
  ).toHaveCount(1)
  await expect(
    page.locator(
      `${BLOCKS} [data-dswf-block-kind='bugs'] [data-dswf-bug-split]`,
    ),
  ).toHaveCount(1)
  await expect(page.locator(FRAME)).toHaveAttribute(
    'data-dswf-arrange',
    'side-by-side',
  )
  await page.screenshot({
    path: `${OVERVIEW_EVIDENCE_DIR}/overview-side-by-side-light.png`,
  })

  await control(page, 'width', '788').click()
  await expect(page.locator(FRAME)).toHaveAttribute(
    'data-dswf-arrange',
    'stacked',
  )
  await page.screenshot({
    path: `${OVERVIEW_EVIDENCE_DIR}/overview-stacked-light.png`,
  })

  await control(page, 'theme', 'dark').click()
  await expect(page.locator('body')).toHaveAttribute('data-ds-dark-theme', '')
  await page.screenshot({
    path: `${OVERVIEW_EVIDENCE_DIR}/overview-stacked-dark.png`,
  })

  await control(page, 'width', '1440').click()
  await page.screenshot({
    path: `${OVERVIEW_EVIDENCE_DIR}/overview-side-by-side-dark.png`,
  })
  await control(page, 'theme', 'light').click()
})

// ── Spec 详情三卡装配壳 + 基本信息卡（任务 22）：三卡顺序与零独立小节标题、
// 248px 固定高、54% 两栏、6+2 格排列与格边框分隔线、标题同款式不加粗、
// 不显示文档路径与代码落位；双主题取证截图落 .forge/tmp/m2-evidence/22/ ──
const SPEC_DETAIL = '[data-dswf-spec-detail]'
const BI = '[data-dswf-bi]'
const BI_EVIDENCE_DIR = '.forge/tmp/m2-evidence/22'

test('Spec 详情三卡自上而下：基本信息、目标与任务、复盘；卡间零独立小节标题', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'spec-detail').click()

  const cards = page.locator(`${SPEC_DETAIL} > section.dswf-wb-block`)
  await expect(cards).toHaveCount(3)
  await expect(cards.nth(0).locator('.dswf-block-head-title')).toHaveText(
    '基本信息',
  )
  await expect(cards.nth(1).locator('.dswf-block-head-title')).toHaveText(
    '目标与任务',
  )
  await expect(cards.nth(2).locator('.dswf-block-head-title')).toHaveText(
    '复盘',
  )
  // 后两卡为占位（Goal 9 / Goal 10 业务组件由后续任务接入）
  await expect(
    page.locator("[data-dswf-spec-placeholder='goals-tasks']"),
  ).toBeVisible()
  await expect(
    page.locator("[data-dswf-spec-placeholder='review']"),
  ).toBeVisible()
  // 装配壳内除三张卡的卡头外无其它标题元素（各段之间没有独立的小节标题）
  const headTexts = await page
    .locator(`${SPEC_DETAIL} h1, ${SPEC_DETAIL} h2`)
    .count()
  expect(headTexts, '装配壳内应零 h1/h2 独立小节标题').toBe(0)
  await assertNoHorizontalOverflow(page)
})

test('基本信息卡：248px 固定高、左字段区 54%、两栏竖分隔、堆叠态高度自适应', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'spec-detail').click()

  const geo = await page.evaluate(() => {
    const card = document.querySelector('[data-dswf-bi]')
    // 248px 固定高落卡体（原型 #card-bi .blk-b height:248px，卡头在外）——断言对象为 .dswf-wb-block-body
    const body = card?.querySelector(':scope > .dswf-wb-block-body')
    const split = document.querySelector('.dswf-bi-split')
    const fields = document.querySelector('.dswf-bi-fields')
    const sub = document.querySelector('.dswf-bi-sub')
    if (
      !(card instanceof HTMLElement) ||
      !(body instanceof HTMLElement) ||
      !(split instanceof HTMLElement) ||
      !(fields instanceof HTMLElement) ||
      !(sub instanceof HTMLElement)
    ) {
      return null
    }
    return {
      bodyH: body.getBoundingClientRect().height,
      cardH: card.getBoundingClientRect().height,
      fieldsW: fields.getBoundingClientRect().width,
      splitW: split.getBoundingClientRect().width,
      subBorderLeft: getComputedStyle(sub).borderLeftWidth,
    }
  })
  if (geo === null) throw new Error('基本信息卡几何取样失败')
  expect(
    Math.round(geo.bodyH),
    `卡体高 ${Math.round(geo.bodyH)}px 应为 248px（原型 #card-bi .blk-b 固定高，卡头在外）`,
  ).toBe(248)
  expect(
    Math.round(geo.cardH),
    `整卡高 ${Math.round(geo.cardH)}px 应为卡体 248px + 卡头 38px（原型 1071 宽下 286px）`,
  ).toBe(286)
  expect(
    geo.fieldsW / geo.splitW,
    `左字段区占比 ${(geo.fieldsW / geo.splitW).toFixed(3)} 应为 54%`,
  ).toBeCloseTo(0.54, 2)
  const subBorder = Number.parseFloat(geo.subBorderLeft)
  expect(
    subBorder,
    `右关联文档栏左分隔线宽 ${geo.subBorderLeft} 应为可见竖分隔线（0.5px 刻度，DPR 取整可计 1px）`,
  ).toBeGreaterThan(0)
  expect(
    subBorder,
    `左分隔线 ${geo.subBorderLeft} 不应超过 1px 刻度`,
  ).toBeLessThanOrEqual(1.1)

  // 堆叠态：< 900 转上下排列、高度自适应（脱离 248 固定高）
  await control(page, 'width', '788').click()
  await expect(page.locator(FRAME)).toHaveAttribute(
    'data-dswf-arrange',
    'stacked',
  )
  const stacked = await page.evaluate(() => {
    const split = document.querySelector('.dswf-bi-split')
    const card = document.querySelector('[data-dswf-bi]')
    const body = card?.querySelector(':scope > .dswf-wb-block-body')
    if (
      !(split instanceof HTMLElement) ||
      !(card instanceof HTMLElement) ||
      !(body instanceof HTMLElement)
    ) {
      return null
    }
    return {
      cols: getComputedStyle(split).gridTemplateColumns.split(' ').length,
      bodyH: body.getBoundingClientRect().height,
    }
  })
  if (stacked === null) throw new Error('堆叠态取样失败')
  expect(stacked.cols, '堆叠态两栏应转上下排列（单列）').toBe(1)
  expect(
    Math.round(stacked.bodyH),
    `堆叠态卡体高 ${Math.round(stacked.bodyH)}px 应脱离 248 固定高（高度自适应）`,
  ).not.toBe(248)
  await control(page, 'width', '1440').click()
})

test('基本信息字段网格：6+2 格排列、格边框分隔线、标题同款式不加粗、缺席显「—」', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'spec-detail').click()

  // 排列：主网格 标题｜标识（slug）、Roadmap｜里程碑、状态｜档位；次网格 AC｜创建 / 更新
  const mainNames = page.locator('[data-dswf-bi-grid="main"] .dswf-bi-name')
  await expect(mainNames).toHaveText([
    '标题',
    '标识（slug）',
    'Roadmap',
    '里程碑',
    '状态',
    '档位',
  ])
  await expect(
    page.locator('[data-dswf-bi-grid="aux"] .dswf-bi-name'),
  ).toHaveText(['AC', '创建 / 更新'])

  const cellStyle = await page.evaluate(() => {
    const cells = [
      ...document.querySelectorAll('[data-dswf-bi-grid="main"] .dswf-bi-cell'),
    ]
    const aux = [
      ...document.querySelectorAll('[data-dswf-bi-grid="aux"] .dswf-bi-cell'),
    ]
    const styleOf = (el: Element) => {
      const s = getComputedStyle(el)
      const r = el.getBoundingClientRect()
      return {
        borderBottom: Number.parseFloat(s.borderBottomWidth),
        borderRight: Number.parseFloat(s.borderRightWidth),
        nameSize: el.querySelector('.dswf-bi-name')
          ? getComputedStyle(el.querySelector('.dswf-bi-name') as Element)
              .fontSize
          : '',
        nameWeight: el.querySelector('.dswf-bi-name')
          ? getComputedStyle(el.querySelector('.dswf-bi-name') as Element)
              .fontWeight
          : '',
        w: r.width,
      }
    }
    return { main: cells.map(styleOf), aux: aux.map(styleOf) }
  })
  if (cellStyle === null || cellStyle.main.length !== 6) {
    throw new Error('字段网格取样失败')
  }
  // 分隔线 = 格边框（0.5px 刻度，DPR 取整可计 1px）在网格间隙透出：首格双边、每行第 2 格无右边线
  const isDivided = (width: number | undefined): boolean =>
    width !== undefined && width > 0 && width <= 1.1
  const isUndivided = (width: number | undefined): boolean =>
    width !== undefined && width < 0.1
  expect(
    isDivided(cellStyle.main[0]?.borderBottom),
    `主网格首格底边 ${cellStyle.main[0]?.borderBottom} 应为分隔线`,
  ).toBe(true)
  expect(
    isDivided(cellStyle.main[0]?.borderRight),
    `主网格首格右边 ${cellStyle.main[0]?.borderRight} 应为分隔线`,
  ).toBe(true)
  expect(
    isUndivided(cellStyle.main[1]?.borderRight),
    `每行第 2 格右边 ${cellStyle.main[1]?.borderRight} 应无分隔线`,
  ).toBe(true)
  expect(
    isDivided(cellStyle.main[4]?.borderBottom),
    `主网格末行仍应保留底边分隔线（${cellStyle.main[4]?.borderBottom}）`,
  ).toBe(true)
  // 次网格无底边分隔线
  for (const [index, cell] of cellStyle.aux.entries()) {
    expect(
      isUndivided(cell.borderBottom),
      `次网格第 ${index + 1} 格底边 ${cell.borderBottom} 应无分隔线`,
    ).toBe(true)
  }
  // 标题与其他字段同样式：字段名同为 11px、不加粗、不独占一行（宽度 ≈ 半栏）
  const fieldsW = cellStyle.main[0]!.w * 2
  for (const cell of cellStyle.main) {
    expect(cell.nameSize, `字段名应 11px（实测 ${cell.nameSize}）`).toBe('11px')
    expect(cell.nameWeight, '字段名不应加粗').toBe('400')
    expect(
      cell.w,
      `每格宽 ${cell.w}px 应约半栏（栏宽 ${fieldsW}px，一字段一格不跨行）`,
    ).toBeLessThan(fieldsW * 0.75)
  }
})

test('基本信息字段值：slug 等宽 12px、状态与档位胶囊、AC 条数、时间戳、缺席「—」、不显示文档路径与代码落位', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'spec-detail').click()

  const slug = page.locator(
    "[data-dswf-bi-cell='标识（slug）'] .dswf-bi-val-mono",
  )
  await expect(slug).toHaveText('forge-workbench-panorama')
  const slugStyle = await slug.evaluate((el) => {
    const s = getComputedStyle(el)
    return { fontSize: s.fontSize, mono: s.fontFamily.toLowerCase() }
  })
  expect(
    slugStyle.fontSize,
    `slug 字号应为 12px（实测 ${slugStyle.fontSize}）`,
  ).toBe('12px')
  expect(slugStyle.mono, 'slug 应为等宽字体族').toContain('mono')

  await expect(
    page.locator("[data-dswf-bi-cell='Roadmap'] .dswf-bi-val"),
  ).toHaveText('—')
  await expect(
    page.locator("[data-dswf-bi-cell='里程碑'] .dswf-bi-val"),
  ).toHaveText('—')
  await expect(page.locator("[data-dswf-bi-cell='状态']")).toContainText(
    '实现中',
  )
  await expect(page.locator("[data-dswf-bi-chips='tiers'] > *")).toHaveText([
    'ui',
    'internal-api',
    'function',
  ])
  await expect(
    page.locator("[data-dswf-bi-cell='AC'] .dswf-bi-val"),
  ).toHaveText('61 条')
  await expect(
    page.locator("[data-dswf-bi-cell='创建 / 更新'] .dswf-bi-val"),
  ).toHaveText('2026-12-16 / 2026-12-16')

  // 不显示文档路径与代码落位（spec「不呈现的内容」）：关联文档栏只落占位栏头
  const biText = await page.locator(BI).innerText()
  expect(biText, '基本信息卡不应出现代码落位字样').not.toContain('代码落位')
  expect(biText, '基本信息卡不应出现文档路径').not.toMatch(/\.(md|ts|tsx)\b/)
  await expect(page.locator('[data-dswf-bi-docs]')).toContainText('关联文档')
})

test('基本信息卡取证截图：双主题 × 并排/堆叠落 .forge/tmp/m2-evidence/22/', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'spec-detail').click()
  await expect(page.locator(SPEC_DETAIL)).toBeVisible()

  await page.screenshot({ path: `${BI_EVIDENCE_DIR}/spec-detail-light.png` })
  await control(page, 'width', '788').click()
  await page.screenshot({
    path: `${BI_EVIDENCE_DIR}/spec-detail-stacked-light.png`,
  })
  await control(page, 'theme', 'dark').click()
  await expect(page.locator('body')).toHaveAttribute('data-ds-dark-theme', '')
  await page.screenshot({
    path: `${BI_EVIDENCE_DIR}/spec-detail-stacked-dark.png`,
  })
  await control(page, 'width', '1440').click()
  await page.screenshot({ path: `${BI_EVIDENCE_DIR}/spec-detail-dark.png` })
  await control(page, 'theme', 'light').click()
})

// ── 复盘卡（任务 24）：左右两栏、卡体 560px 上限、竖线贯通、原地展开、阻塞/缺陷标签、
// 指标计数；双主题取证截图落 .forge/tmp/m2-evidence/24/ ──
const RETRO = '[data-dswf-retro]'
const RETRO_EVIDENCE_DIR = '.forge/tmp/m2-evidence/24'

async function openRetro(page: Page): Promise<void> {
  await page.goto('/')
  await control(page, 'blocks', 'retro').click()
  await expect(page.locator(RETRO)).toBeVisible()
}

test('复盘卡布局（AC-1）：左右两栏 58/42、卡体高上限 560px、竖线从顶到底贯通', async ({
  page,
}) => {
  await openRetro(page)

  const geo = await page.evaluate(() => {
    const split = document.querySelector('.dswf-retro-split')
    const left = document.querySelector('.dswf-retro-left')
    const right = document.querySelector('.dswf-retro-right')
    const tl = document.querySelector('.dswf-retro-tl')
    if (
      !(split instanceof HTMLElement) ||
      !(left instanceof HTMLElement) ||
      !(right instanceof HTMLElement) ||
      !(tl instanceof HTMLElement)
    ) {
      return null
    }
    const s = split.getBoundingClientRect()
    const l = left.getBoundingClientRect()
    const r = right.getBoundingClientRect()
    const before = getComputedStyle(tl, '::before')
    const t = tl.getBoundingClientRect()
    return {
      splitH: s.height,
      splitMaxH: getComputedStyle(split).maxHeight,
      leftRatio: l.width / (l.width + r.width),
      leftBorderRight: getComputedStyle(left).borderRightWidth,
      lineHeight: before.height,
      tlH: t.height,
      linePos: before.position,
    }
  })
  if (geo === null) throw new Error('复盘卡几何取样失败')
  expect(
    geo.splitMaxH,
    `卡体 max-height ${geo.splitMaxH} 应为 560px 上限`,
  ).toBe('560px')
  expect(
    geo.splitH,
    `卡体实高 ${Math.round(geo.splitH)}px 应 ≤ 560px`,
  ).toBeLessThanOrEqual(560)
  expect(
    geo.leftRatio,
    `左栏占比 ${geo.leftRatio.toFixed(3)} 应为 58%（原型 .rt-left flex 58%）`,
  ).toBeCloseTo(0.58, 2)
  const leftBorderRight = Number.parseFloat(geo.leftBorderRight)
  expect(
    leftBorderRight,
    `分隔线应在左栏右缘：.dswf-retro-left border-right ${geo.leftBorderRight} 应为可见竖线（0.5px 刻度）`,
  ).toBeGreaterThan(0)
  expect(
    geo.linePos,
    '时间线竖线应为绝对定位贯通元素（::before top:0/bottom:0）',
  ).toBe('absolute')
  expect(
    Number.parseFloat(geo.lineHeight),
    `竖线高度 ${geo.lineHeight} 应贯通时间线容器全高 ${Math.round(geo.tlH)}px`,
  ).toBeCloseTo(geo.tlH, 0)
})

test('时间线标签与展开（AC-2/AC-3）：阻塞处置红点标签 + 行内原因/根因两行、缺陷标「缺陷」、原地展开且同一时刻一条、Esc/↑/↓ 键盘', async ({
  page,
}) => {
  await openRetro(page)

  // 阻塞处置条目：红点 + 「阻塞处置」标签 + 行内仅原因与根因归类两行
  const blocked = page.locator("[data-dswf-retro-ev='3']")
  await expect(blocked).toHaveAttribute('data-dswf-retro-kind', 'blocked')
  await expect(blocked.locator('.dswf-retro-kg.is-err')).toHaveText('阻塞处置')
  await expect(blocked.locator('.dswf-retro-sub')).toContainText('原因')
  await expect(blocked.locator('.dswf-retro-sub')).toContainText('根因归类')

  // 缺陷条目标「缺陷」
  await expect(page.locator("[data-dswf-retro-ev='4']")).toHaveAttribute(
    'data-dswf-retro-kind',
    'bug',
  )
  await expect(
    page.locator("[data-dswf-retro-ev='4'] .dswf-retro-kg.is-bug"),
  ).toHaveText('缺陷')

  // 点条目原地展开：详情在条目正下方同一行容器内，同一时刻只展开一条
  await page.locator("[data-dswf-retro-ev='1']").click()
  await expect(page.locator('[data-dswf-retro-detail]')).toHaveCount(1)
  const inline = await page.evaluate(() => {
    const row = document.querySelector(
      "[data-dswf-retro-ev='1']",
    )?.parentElement
    return row?.querySelector('[data-dswf-retro-detail]') !== null
  })
  expect(inline, '详情应为条目正下方（同一行容器内紧随条目）').toBe(true)

  // 切到另一条：原详情收起、新详情展开（仍只有一条）
  await page.locator("[data-dswf-retro-ev='3']").click()
  await expect(page.locator('[data-dswf-retro-detail]')).toHaveCount(1)
  await expect(page.locator("[data-dswf-retro-ev='1']")).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  // 阻塞处置详情附阻塞原因与根因归类
  await expect(page.locator('[data-dswf-retro-detail]')).toContainText(
    '阻塞原因',
  )
  await expect(page.locator('[data-dswf-retro-detail]')).toContainText(
    '根因归类',
  )

  // 再点同一条收起
  await page.locator("[data-dswf-retro-ev='3']").click()
  await expect(page.locator('[data-dswf-retro-detail]')).toHaveCount(0)

  // 键盘：↑/↓ 在条目间移动焦点；Esc 收起已展开详情
  await page.locator("[data-dswf-retro-ev='2']").focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.locator("[data-dswf-retro-ev='3']")).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-dswf-retro-detail]')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-dswf-retro-detail]')).toHaveCount(0)
  await page.keyboard.press('ArrowUp')
  await expect(page.locator("[data-dswf-retro-ev='2']")).toBeFocused()
})

test('任务事件与缺陷详情字段（AC-4）：两套字段清单逐一呈现', async ({
  page,
}) => {
  await openRetro(page)

  // 任务事件详情：时间、类型、任务、任务状态、归属、执行会话、内容（夹具条目 2 = 成功结算）
  await page.locator("[data-dswf-retro-ev='2']").click()
  const taskKeys = await page
    .locator('[data-dswf-retro-detail] .dswf-retro-k')
    .allInnerTexts()
  expect(taskKeys, '任务事件详情字段清单').toEqual([
    '时间',
    '类型',
    '任务',
    '任务状态',
    '归属',
    '执行会话',
    '内容',
  ])

  // 缺陷详情：时间、类型、缺陷、缺陷状态、错误类型、疑似位置、来源任务
  await page.locator("[data-dswf-retro-ev='4']").click()
  const bugKeys = await page
    .locator('[data-dswf-retro-detail] .dswf-retro-k')
    .allInnerTexts()
  expect(bugKeys, '缺陷详情字段清单').toEqual([
    '时间',
    '类型',
    '缺陷',
    '缺陷状态',
    '错误类型',
    '疑似位置',
    '来源任务',
  ])
})

test('右栏指标（AC-5）：四项硬指标与流程计数两组四格；无「动态追加」标签与计数', async ({
  page,
}) => {
  await openRetro(page)
  await expect(page.locator('[data-dswf-retro-metric]')).toHaveCount(4)
  await expect(page.locator('[data-dswf-retro-count]')).toHaveCount(4)
  const names = await page
    .locator(
      '[data-dswf-retro-metric] .dswf-retro-mn, [data-dswf-retro-count] .dswf-retro-mn',
    )
    .allInnerTexts()
  expect(names.slice(0, 4), '四项硬指标名').toEqual([
    '首过完成率',
    '返工提交比',
    '评审波数',
    '修复密度',
  ])
  expect(names.slice(4), '流程计数名').toEqual([
    '任务',
    '已结算',
    '阻塞处置',
    '缺陷',
  ])
  await expect(
    page.locator("[data-dswf-retro-metric='首过完成率'] .dswf-retro-mv"),
  ).toHaveText('71%')

  const retroText = await page.locator(RETRO).innerText()
  expect(retroText, '首版不呈现「动态追加」').not.toContain('动态追加')
})

test('复盘卡取证截图：双主题落 .forge/tmp/m2-evidence/24/', async ({
  page,
}) => {
  await openRetro(page)
  await page.locator("[data-dswf-retro-ev='1']").click()
  await expect(page.locator('[data-dswf-retro-detail]')).toHaveCount(1)
  await page.screenshot({ path: `${RETRO_EVIDENCE_DIR}/retro-light.png` })
  await control(page, 'theme', 'dark').click()
  await expect(page.locator('body')).toHaveAttribute('data-ds-dark-theme', '')
  await page.screenshot({ path: `${RETRO_EVIDENCE_DIR}/retro-dark.png` })
  await control(page, 'theme', 'light').click()
})

// ── 需关注块（任务 19）：三域轻组合、灰点置底、下钻回调、单域降级 ──
const ATTENTION_BODY = '[data-dswf-attention-body]'
const ATT_EVIDENCE_DIR = '.forge/tmp/m2-evidence/19'

function attRow(page: Page, key: string) {
  return page.locator(`[data-dswf-att-row='${key}']`)
}

async function openAttention(
  page: Page,
  scenario = 'attention',
): Promise<void> {
  await page.goto('/')
  await control(page, 'blocks', scenario).click()
  await expect(page.locator(ATTENTION_BODY)).toBeVisible()
}

test('需关注块（AC-1）：三域子区块按 任务→缺陷→流转 排列、块头计数 9 条', async ({
  page,
}) => {
  await openAttention(page)
  const tops = await page.evaluate(() => {
    const topOf = (sel: string) =>
      document
        .querySelector(`[data-dswf-att-domain='${sel}']`)
        ?.getBoundingClientRect().top ?? -1
    return {
      tasks: topOf('tasks'),
      bugs: topOf('bugs'),
      flows: topOf('flows'),
    }
  })
  expect(
    tops.tasks < tops.bugs && tops.bugs < tops.flows,
    `三域子区块应按 任务(${tops.tasks}) → 缺陷(${tops.bugs}) → 流转(${tops.flows}) 纵向排列`,
  ).toBe(true)
  await expect(
    page.locator('[data-dswf-attention] [data-dswf-block-head-count]'),
  ).toHaveText('9 条')
  await expect(
    page.locator(`${ATTENTION_BODY} [data-dswf-att-row]`),
  ).toHaveCount(9)
})

test('需关注块（AC-2）：每域未了结在前、已了结灰点置底；状态点 7px 刻度', async ({
  page,
}) => {
  await openAttention(page)
  const order = await page.evaluate(() => {
    const topOf = (key: string) =>
      document
        .querySelector(`[data-dswf-att-row='${key}']`)
        ?.getBoundingClientRect().top ?? -1
    return {
      tasksActive: topOf('forge-workbench-panorama#3.2'),
      tasksResolved: topOf('forge-workbench-panorama#3.1'),
      bugsActive: topOf('bug-a1'),
      bugsResolved: topOf('bug-c3'),
      flowsActive: topOf('forge-workbench'),
      flowsResolved: topOf('forge-workbench#M2'),
    }
  })
  expect(
    order.tasksActive < order.tasksResolved &&
      order.bugsActive < order.bugsResolved &&
      order.flowsActive < order.flowsResolved,
    `三域均已了结灰点应排在未了结之后（实测 ${JSON.stringify(order)}）`,
  ).toBe(true)
  // 灰点行带 resolved tone、未了结行 err / warn tone
  await expect(attRow(page, 'forge-workbench-panorama#3.1')).toHaveAttribute(
    'data-dswf-att-row-tone',
    'resolved',
  )
  await expect(attRow(page, 'forge-workbench-panorama#3.2')).toHaveAttribute(
    'data-dswf-att-row-tone',
    'err',
  )
  await expect(attRow(page, 'bug-a1')).toHaveAttribute(
    'data-dswf-att-row-tone',
    'err',
  )
  await expect(attRow(page, 'bug-b2')).toHaveAttribute(
    'data-dswf-att-row-tone',
    'warn',
  )
  // 状态点 7px（原型 .att-row dot 刻度，非缺陷行 8px）
  const dot = await attRow(page, 'bug-a1')
    .locator('.dswf-att-dot')
    .evaluate((el) => el.getBoundingClientRect().width)
  expect(Math.round(dot), `需关注行状态点 ${Math.round(dot)}px 应为 7px`).toBe(
    7,
  )
})

test('需关注块（AC-3）：点条目下钻回调——缺陷 / 任务 / 流转各自目标形态', async ({
  page,
}) => {
  await openAttention(page)
  const drill = page.locator('[data-dswf-fx-opened-drill]')
  await expect(drill).toHaveText('未下钻')

  await attRow(page, 'bug-a1').click()
  await expect(drill).toHaveText('已下钻 bug:bug-a1')
  await attRow(page, 'forge-workbench-panorama#3.2').click()
  await expect(drill).toHaveText(
    '已下钻 spec:forge-workbench-panorama@task:3.2',
  )
  await attRow(page, 'forge-workbench-panorama').click()
  await expect(drill).toHaveText('已下钻 spec:forge-workbench-panorama@ac')
  await attRow(page, 'forge-workbench').click()
  await expect(drill).toHaveText('已下钻 roadmap:forge-workbench')
  await attRow(page, 'forge-workbench#M2').click()
  await expect(drill).toHaveText(
    '已下钻 milestone:forge-workbench#forge-workbench#M2',
  )
})

test('需关注块（AC-4）：单域缺席只降级该域子区块（「未关闭缺陷暂不可用」+ 重试），其余域照常', async ({
  page,
}) => {
  await openAttention(page, 'attention-degraded')
  await expect(page.locator('[data-dswf-att-degraded="bugs"]')).toContainText(
    '未关闭缺陷暂不可用',
  )
  await expect(
    page.locator(`${ATTENTION_BODY} [data-dswf-att-row]`),
  ).toHaveCount(6)
  await expect(page.locator("[data-dswf-att-row='bug-a1']")).toHaveCount(0)

  await page.locator('[data-dswf-att-retry="bugs"]').click()
  await expect(
    page.locator('[data-dswf-fx-attention-retry-count="1"]'),
  ).toHaveCount(1)
})

test('需关注块取证截图：双主题落 .forge/tmp/m2-evidence/19/', async ({
  page,
}) => {
  await openAttention(page)
  await page.screenshot({ path: `${ATT_EVIDENCE_DIR}/attention-light.png` })
  await control(page, 'theme', 'dark').click()
  await expect(page.locator('body')).toHaveAttribute('data-ds-dark-theme', '')
  await page.screenshot({ path: `${ATT_EVIDENCE_DIR}/attention-dark.png` })
  await control(page, 'theme', 'light').click()
})

// ── 关联文档树（任务 23）：树行几何（缩进 14+16×层、行高 32、行间零分隔线、
// 同级文件在目录前、计数在图标左）、点目录展开/收起（回车同等）、点文件/悬空文件
// 开文档缝回调、卡头计数与列表内滚；双主题截图落 .forge/tmp/m2-evidence/23/ ──
const DOC_TREE = '[data-dswf-doc-tree]'
const DOC_TREE_SCROLL = '[data-dswf-doc-scroll]'
const DOC_TREE_HEAD_COUNT = '[data-dswf-doc-tree-count]'
const DOC_EVIDENCE_DIR = '.forge/tmp/m2-evidence/23'

async function openDocTree(page: Page): Promise<void> {
  await page.goto('/')
  await control(page, 'blocks', 'doc-tree').click()
  await expect(page.locator(DOC_TREE)).toBeVisible()
}

test('关联文档树行几何：缩进 14+16×层、行高 32、行间零分隔线、每层文件在前目录后、名称左缘对齐、计数在图标左', async ({
  page,
}) => {
  await openDocTree(page)

  const rows = await page.evaluate((rootSel) => {
    return [...document.querySelectorAll(`${rootSel} [data-dswf-doc-row]`)].map(
      (el) => {
        if (!(el instanceof HTMLElement)) return null
        const style = getComputedStyle(el)
        const rect = el.getBoundingClientRect()
        const name = el.querySelector('.dswf-dt-name')
        const count = el.querySelector('.dswf-dt-count')
        const caret = el.querySelector('.dswf-dt-caret')
        return {
          key: el.getAttribute('data-dswf-doc-row') ?? '',
          kind: el.getAttribute('data-dswf-doc-kind') ?? '',
          pad: Number.parseFloat(style.paddingLeft),
          h: rect.height,
          borderTop: Number.parseFloat(style.borderTopWidth),
          borderBottom: Number.parseFloat(style.borderBottomWidth),
          nameLeft: (name as HTMLElement | null)?.getBoundingClientRect().left,
          countLeft: (count as HTMLElement | null)?.getBoundingClientRect()
            .left,
          caretLeft: (caret as HTMLElement | null)?.getBoundingClientRect()
            .left,
        }
      },
    )
  }, DOC_TREE)
  if (rows.some((row) => row === null)) throw new Error('树行取样失败')
  const tree = rows as NonNullable<(typeof rows)[number]>[]

  // 次序：根级文件在前（notes.md、spec.md）、目录后（design）；同层 design 内文件在 arch 前
  expect(
    tree.map((row) => row.key),
    '树行次序应每层文件在前、目录在后',
  ).toEqual([
    'notes.md',
    'spec.md',
    'design',
    'design/design.md',
    'design/ui-usage.md',
    'design/arch',
    'design/arch/architecture.md',
    'design/arch/missing.md',
  ])

  // 缩进 = 14 + 16×层（根级 14px）；行高 32px；行间零分隔线
  const expectPad = (key: string, depth: number): void => {
    const row = tree.find((entry) => entry.key === key)
    if (row === undefined) throw new Error(`树行 ${key} 未找到`)
    expect(row.pad, `${key} 缩进 ${row.pad}px 应为 ${14 + depth * 16}px`).toBe(
      14 + depth * 16,
    )
    expect(row.h, `${key} 行高 ${row.h}px 应为 32px`).toBe(32)
    expect(row.borderTop, `${key} 顶边应为零分隔线`).toBe(0)
    expect(row.borderBottom, `${key} 底边应为零分隔线`).toBe(0)
  }
  expectPad('notes.md', 0)
  expectPad('spec.md', 0)
  expectPad('design', 0)
  expectPad('design/design.md', 1)
  expectPad('design/arch', 1)
  expectPad('design/arch/architecture.md', 2)
  expectPad('design/arch/missing.md', 2)

  // 名称左缘对齐：同层各行名称左缘一致（目录与文件、悬空与否同刻度）
  const nameLeftsByDepth = new Map<number, number[]>()
  for (const row of tree) {
    const depth = (row.pad - 14) / 16
    const list = nameLeftsByDepth.get(depth) ?? []
    if (row.nameLeft !== undefined) list.push(row.nameLeft)
    nameLeftsByDepth.set(depth, list)
  }
  for (const [depth, lefts] of nameLeftsByDepth) {
    expect(
      new Set(lefts).size,
      `第 ${depth} 层各行名称左缘应对齐（${lefts.join(',')}）`,
    ).toBe(1)
  }

  // 目录行右端：计数在展开图标左
  for (const row of tree.filter((entry) => entry.kind === 'dir')) {
    expect(
      row.countLeft !== undefined &&
        row.caretLeft !== undefined &&
        row.countLeft < row.caretLeft,
      `${row.key} 目录行计数应在图标左（count=${row.countLeft} caret=${row.caretLeft}）`,
    ).toBe(true)
  }
})

test('关联文档树展开/收起：点目录行切换子树、回车同等、目录计数「N 篇」为递归子孙文件数（根目录计数 = 全部在册数）', async ({
  page,
}) => {
  await openDocTree(page)
  const design = page.locator("[data-dswf-doc-row='design']")
  await expect(design).toHaveAttribute('aria-expanded', 'true')
  await expect(
    page.locator("[data-dswf-doc-row='design/design.md']"),
  ).toBeVisible()
  // design 递归子文件 = design.md、ui-usage.md、arch/architecture.md、arch/missing.md = 4
  await expect(design.locator('.dswf-dt-count')).toHaveText('4 篇')
  await expect(
    page.locator("[data-dswf-doc-row='design/arch'] .dswf-dt-count"),
  ).toHaveText('2 篇')

  // 点目录行收起：子树整体隐藏、目录行自身保留
  await design.click()
  await expect(design).toHaveAttribute('aria-expanded', 'false')
  await expect(
    page.locator("[data-dswf-doc-row='design/design.md']"),
  ).toHaveCount(0)
  await expect(page.locator("[data-dswf-doc-row='design/arch']")).toHaveCount(0)
  await expect(page.locator("[data-dswf-doc-row='notes.md']")).toBeVisible()

  // 键盘 Enter 同等展开（原生 button 语义）
  await design.focus()
  await page.keyboard.press('Enter')
  await expect(design).toHaveAttribute('aria-expanded', 'true')
  await expect(
    page.locator("[data-dswf-doc-row='design/design.md']"),
  ).toBeVisible()

  // 收起深层目录不影响外层展开
  await page.locator("[data-dswf-doc-row='design/arch']").click()
  await expect(
    page.locator("[data-dswf-doc-row='design/arch/missing.md']"),
  ).toHaveCount(0)
  await expect(
    page.locator("[data-dswf-doc-row='design/design.md']"),
  ).toBeVisible()
})

test('关联文档树点文件：经打开文档缝回调打开；悬空行琥珀胶囊 + 红字文件名且同样打开', async ({
  page,
}) => {
  await openDocTree(page)
  const opened = page.locator('[data-dswf-fx-opened-doc]')
  await expect(opened).toHaveText('未打开文档')

  await page.locator("[data-dswf-doc-row='notes.md']").click()
  await expect(opened).toHaveText('已打开 notes.md')

  // 悬空行：琥珀描边胶囊「悬空」+ 文件名红字；点击同样经缝打开
  const dangling = page.locator("[data-dswf-doc-row='spec.md']")
  await expect(dangling).toHaveAttribute('data-dswf-doc-dangling', '')
  await expect(dangling.locator('.dswf-dt-chip')).toHaveText('悬空')
  const colors = await dangling.evaluate((el) => {
    const name = el.querySelector('.dswf-dt-name')
    const chip = el.querySelector('.dswf-dt-chip')
    const regular = document.querySelector(
      "[data-dswf-doc-row='notes.md'] .dswf-dt-name",
    )
    if (
      !(chip instanceof HTMLElement) ||
      !(name instanceof HTMLElement) ||
      !(regular instanceof HTMLElement)
    ) {
      return null
    }
    return {
      chipBorder: getComputedStyle(chip).borderTopWidth,
      danglingColor: getComputedStyle(name).color,
      regularColor: getComputedStyle(regular).color,
    }
  })
  if (colors === null) throw new Error('悬空行样式取样失败')
  expect(
    Number.parseFloat(colors.chipBorder),
    '悬空胶囊应有可见描边',
  ).toBeGreaterThan(0)
  expect(
    colors.danglingColor,
    `悬空文件名应红字（${colors.danglingColor}），区别于在册文件名`,
  ).not.toBe(colors.regularColor)
  await dangling.click()
  await expect(opened).toHaveText('已打开 spec.md')
})

test('关联文档树卡头计数与列表内滚：卡头「N 篇在册 · M 篇悬空」、超出卡高在列表内滚动', async ({
  page,
}) => {
  await openDocTree(page)
  await expect(page.locator(DOC_TREE_HEAD_COUNT)).toHaveText(
    '5 篇在册 · 2 篇悬空',
  )
  await expect(page.locator('[data-dswf-doc-tree-head]')).toContainText(
    '关联文档',
  )

  const scroll = await page.evaluate((sel) => {
    const el = document.querySelector(sel)
    if (!(el instanceof HTMLElement)) return null
    return { clientH: el.clientHeight, scrollH: el.scrollHeight }
  }, DOC_TREE_SCROLL)
  if (scroll === null) throw new Error('树滚动区取样失败')
  expect(
    scroll.scrollH,
    `树内容高 ${scroll.scrollH} 应超出滚动区 ${scroll.clientH}（内滚前提）`,
  ).toBeGreaterThan(scroll.clientH)
  await page.locator(DOC_TREE_SCROLL).evaluate((el) => {
    el.scrollTop = 80
  })
  const scrolled = await page
    .locator(DOC_TREE_SCROLL)
    .evaluate((el) => el.scrollTop)
  expect(scrolled, `列表应可在卡内滚动（scrollTop=${scrolled}）`).toBe(80)
})

test('关联文档树取证截图：双主题落 .forge/tmp/m2-evidence/23/', async ({
  page,
}) => {
  await openDocTree(page)
  await page.screenshot({ path: `${DOC_EVIDENCE_DIR}/doc-tree-light.png` })
  await control(page, 'theme', 'dark').click()
  await expect(page.locator('body')).toHaveAttribute('data-ds-dark-theme', '')
  await page.screenshot({ path: `${DOC_EVIDENCE_DIR}/doc-tree-dark.png` })
  await control(page, 'theme', 'light').click()
})

// ── 详情页关联文档树装配（disc-15）：基本信息卡右栏不再是空占位——
// 树在卡内渲染、点目录展开/收起、卡头计数、点文件经 D6 打开缝回调 ──
async function openSpecDetailDocs(page: Page): Promise<void> {
  await page.goto('/')
  await control(page, 'blocks', 'spec-detail-docs').click()
  await expect(
    page.locator('[data-dswf-bi] [data-dswf-doc-tree]'),
  ).toBeVisible()
}

test('详情页关联文档树渲染：树在基本信息卡右栏卡内、卡头「N 篇在册 · M 篇悬空」、右栏占位头不再出现', async ({
  page,
}) => {
  await openSpecDetailDocs(page)
  const tree = page.locator('[data-dswf-bi] [data-dswf-doc-tree]')
  await expect(tree.locator('[data-dswf-doc-tree-count]')).toHaveText(
    '5 篇在册 · 2 篇悬空',
  )
  await expect(tree.locator('[data-dswf-doc-tree-head]')).toContainText(
    '关联文档',
  )
  // 空占位降级头不在场（docs 喂入后由 DocTree 自带卡头承载）
  await expect(page.locator('.dswf-bi-sub-h')).toHaveCount(0)
  // 树滚动区随卡体 248px 内收（不撑破卡高）
  const geo = await page.evaluate(() => {
    const body = document
      .querySelector('[data-dswf-bi]')
      ?.querySelector(':scope > .dswf-wb-block-body')
    const scroll = document.querySelector(
      '[data-dswf-bi] [data-dswf-doc-scroll]',
    )
    if (!(body instanceof HTMLElement) || !(scroll instanceof HTMLElement)) {
      return null
    }
    return {
      bodyH: body.getBoundingClientRect().height,
      scrollH: scroll.clientHeight,
    }
  })
  if (geo === null) throw new Error('详情文档树几何取样失败')
  expect(
    Math.round(geo.bodyH),
    `卡体高 ${Math.round(geo.bodyH)}px 应保持 248px 固定高`,
  ).toBe(248)
  expect(
    geo.scrollH,
    '树滚动区应在卡体内可见（clientHeight > 0）',
  ).toBeGreaterThan(0)
})

test('详情页关联文档树交互：点目录展开/收起、点文件行经打开文档缝回调', async ({
  page,
}) => {
  await openSpecDetailDocs(page)
  const design = page.locator("[data-dswf-doc-row='design']")
  await expect(design).toHaveAttribute('aria-expanded', 'true')
  await expect(
    page.locator("[data-dswf-doc-row='design/design.md']"),
  ).toBeVisible()
  await design.click()
  await expect(design).toHaveAttribute('aria-expanded', 'false')
  await expect(
    page.locator("[data-dswf-doc-row='design/design.md']"),
  ).toHaveCount(0)
  await design.click()
  await expect(
    page.locator("[data-dswf-doc-row='design/design.md']"),
  ).toBeVisible()

  const opened = page.locator('[data-dswf-fx-opened-doc]')
  await page.locator("[data-dswf-doc-row='notes.md']").click()
  await expect(opened).toHaveText('已打开 notes.md')
})

test('prototype 数据集详情页关联文档树喂入：docTree 读面经装配层进卡、计数与原型样例一致', async ({
  page,
}) => {
  const registered = SPEC_DOCS.filter((doc) => !doc.missing).length
  const dangling = SPEC_DOCS.filter((doc) => doc.missing).length
  await page.goto('/?dataset=prototype')
  await page.waitForSelector('[data-dswf-spec-row]')
  await page.locator('[data-dswf-spec-row]').first().click()
  await page.waitForSelector('[data-dswf-page-view="spec-detail"]')
  const tree = page.locator('[data-dswf-bi] [data-dswf-doc-tree]')
  await expect(tree).toBeVisible()
  await expect(tree.locator('[data-dswf-doc-tree-count]')).toHaveText(
    `${registered} 篇在册 · ${dangling} 篇悬空`,
  )
  await expect(tree.locator('[data-dswf-doc-row]').first()).toBeVisible()
})

// ── Roadmap 全景块（任务 11）：两行行形态、里程碑卡单行省略、Spec 行回调、展开更多 ──
const ROADMAP = '[data-dswf-roadmap]'
const ROADMAP_BODY = '[data-dswf-roadmap-body]'
const ROADMAP_EVIDENCE_DIR = '.forge/tmp/m2-evidence/11'

async function openRoadmap(page: Page): Promise<void> {
  await page.goto('/')
  await control(page, 'blocks', 'roadmap').click()
  await expect(page.locator(ROADMAP)).toBeVisible()
}

test('Roadmap 行（AC-1）：每条两行（slug + 状态胶囊 + AC 条数 + 展开/收起、次行简介单行省略）、活跃优先终态垫底、默认 10 条与展开更多', async ({
  page,
}) => {
  await openRoadmap(page)
  await expect(
    page.locator(`${ROADMAP} [data-dswf-block-head-count]`),
  ).toHaveText('12 条')
  const rows = page.locator(`${ROADMAP_BODY} [data-dswf-rm-item]`)
  await expect(rows).toHaveCount(10)

  // 活跃优先终态垫底：in_progress 与 awaiting_acceptance 在 pending/completed 之前
  const order = await page.evaluate(() => {
    const topOf = (slug: string) =>
      document
        .querySelector(`[data-dswf-rm-item='${slug}']`)
        ?.getBoundingClientRect().top ?? -1
    return {
      inProgress: topOf('forge-workbench'),
      awaiting: topOf('forge-workbench-panorama'),
      pending: topOf('forge-npm-publish'),
      completed: topOf('forge-single-package-install'),
    }
  })
  expect(
    order.inProgress < order.awaiting &&
      order.awaiting < order.pending &&
      order.pending < order.completed,
    `排序应活跃优先终态垫底（实测 ${JSON.stringify(order)}）`,
  ).toBe(true)

  const row = page.locator("[data-dswf-rm-item='forge-workbench']")
  await expect(row.locator('.dswf-rm-slug')).toHaveText('forge-workbench')
  await expect(row.locator('.dswf-rm-acnt')).toHaveText('AC 18 条')
  await expect(row.locator('[data-dswf-rm-toggle]')).toHaveText('展开')

  const brief = await page.evaluate(() => {
    const el = document.querySelector(
      "[data-dswf-rm-item='forge-workbench'] .dswf-rm-brief",
    )
    if (!(el instanceof HTMLElement)) return null
    const style = getComputedStyle(el)
    return {
      white: style.whiteSpace,
      overflow: style.textOverflow,
      singleLine: el.getBoundingClientRect().height < 32,
    }
  })
  if (brief === null) throw new Error('简介行取样失败')
  expect(
    brief.white === 'nowrap' &&
      brief.overflow === 'ellipsis' &&
      brief.singleLine,
    `简介行应单行省略（实测 ${JSON.stringify(brief)}）`,
  ).toBe(true)

  await page.locator("[data-dswf-rm-toggle='forge-npm-publish']").click()
  await expect(
    page.locator("[data-dswf-rm-toggle='forge-npm-publish']"),
  ).toHaveText('收起')
  await expect(
    page.locator("[data-dswf-rm-expanded='forge-npm-publish']"),
  ).toHaveCount(1)
  await page.locator("[data-dswf-rm-toggle='forge-npm-publish']").click()
  await expect(
    page.locator("[data-dswf-rm-expanded='forge-npm-publish']"),
  ).toHaveCount(0)

  await page.locator('[data-dswf-expand-more]').click()
  await expect(rows).toHaveCount(12)
  await expect(
    page.locator('[data-dswf-rm-item][data-dswf-rm-open]'),
  ).toHaveCount(0)
})

test('Roadmap 展开区（AC-2）：里程碑卡按序横排、标题行单行（编号+标题+状态胶囊）、超长省略不换行、in_progress now 态', async ({
  page,
}) => {
  await openRoadmap(page)
  await page.locator("[data-dswf-rm-toggle='forge-workbench']").click()
  const expanded = page.locator("[data-dswf-rm-expanded='forge-workbench']")
  await expect(expanded).toHaveCount(1)
  await expect(expanded.locator('[data-dswf-rm-ms]')).toHaveCount(10)

  // 单行标题：编号（等宽）→ 标题（超长省略）→ 状态胶囊，行高单行
  const header = await page.evaluate(() => {
    const el = document.querySelector("[data-dswf-rm-ms-h='wm-2']")
    if (!(el instanceof HTMLElement)) return null
    const title = el.querySelector('.dswf-rm-ms-ti')
    if (!(title instanceof HTMLElement)) return null
    const no = el.querySelector('.dswf-rm-ms-no')
    if (!(no instanceof HTMLElement)) return null
    const slug = document.querySelector('.dswf-rm-slug')
    return {
      titleOverflow: getComputedStyle(title).textOverflow,
      titleWhite: getComputedStyle(title).whiteSpace,
      singleLine: el.getBoundingClientRect().height < 29,
      noMono:
        slug !== null &&
        getComputedStyle(no).fontFamily === getComputedStyle(slug).fontFamily,
      chipInside: el.querySelector('.dswf-status-chip') !== null,
    }
  })
  if (header === null) throw new Error('里程碑卡头取样失败')
  expect(
    header.titleOverflow === 'ellipsis' &&
      header.titleWhite === 'nowrap' &&
      header.singleLine,
    `卡头标题应单行省略不换行（实测 ${JSON.stringify(header)}）`,
  ).toBe(true)
  expect(
    header.noMono && header.chipInside,
    `编号等宽、胶囊同行（实测 ${JSON.stringify(header)}）`,
  ).toBe(true)

  await expect(
    page.locator("[data-dswf-rm-ms='wm-2'][data-dswf-rm-ms-now]"),
  ).toHaveCount(1)
  await expect(
    page.locator("[data-dswf-rm-ms='wm-1'][data-dswf-rm-ms-now]"),
  ).toHaveCount(0)

  // 里程碑卡分页 +10：12 个里程碑展示 10 个 + 展开更多
  await page.locator("[data-dswf-rm-ms-more='forge-workbench']").click()
  await expect(
    page.locator("[data-dswf-rm-expanded='forge-workbench'] [data-dswf-rm-ms]"),
  ).toHaveCount(12)
})

test('Roadmap 展开区（AC-3）：卡内按 D10 直接关联列所挂 Spec、点 Spec 行进 Spec 详情回调、空关联显「暂无 Spec」', async ({
  page,
}) => {
  await openRoadmap(page)
  await page.locator("[data-dswf-rm-toggle='forge-workbench']").click()
  const expanded = page.locator("[data-dswf-rm-expanded='forge-workbench']")

  // wm-2 所挂 Spec（D10 直接关联）：实现中与草稿两行，7px 状态点
  await expect(
    expanded.locator("[data-dswf-rm-ms='wm-2'] [data-dswf-rm-spec]"),
  ).toHaveCount(2)
  await expect(
    expanded.locator("[data-dswf-rm-ms='wm-3'] [data-dswf-rm-spec-none]"),
  ).toHaveText('暂无 Spec')

  await expanded
    .locator("[data-dswf-rm-spec='forge-workbench-panorama']")
    .click()
  await expect(page.locator('[data-dswf-fx-opened-roadmap]')).toHaveAttribute(
    'data-dswf-fx-opened-roadmap',
    'spec:forge-workbench-panorama',
  )

  await page.locator("[data-dswf-rm-ms-h='wm-2']").click()
  await expect(page.locator('[data-dswf-fx-opened-roadmap]')).toHaveAttribute(
    'data-dswf-fx-opened-roadmap',
    'milestone:forge-workbench#wm-2',
  )
  await page.locator("[data-dswf-rm-row='forge-workbench']").click()
  await expect(page.locator('[data-dswf-fx-opened-roadmap]')).toHaveAttribute(
    'data-dswf-fx-opened-roadmap',
    'roadmap:forge-workbench',
  )

  // 翻页后（wm-12、wm-1 在第 2 页）wm-1 所挂 Spec 同样可点
  await page.locator("[data-dswf-rm-ms-more='forge-workbench']").click()
  await page
    .locator("[data-dswf-rm-ms='wm-1']")
    .locator("[data-dswf-rm-spec='forge-workbench-page-shell']")
    .click()
  await expect(page.locator('[data-dswf-fx-opened-roadmap]')).toHaveAttribute(
    'data-dswf-fx-opened-roadmap',
    'spec:forge-workbench-page-shell',
  )
})

test('Roadmap 全景块取证截图：双主题落 .forge/tmp/m2-evidence/11/', async ({
  page,
}) => {
  await openRoadmap(page)
  await page.locator("[data-dswf-rm-toggle='forge-workbench']").click()
  await page.screenshot({ path: `${ROADMAP_EVIDENCE_DIR}/roadmap-light.png` })
  await control(page, 'theme', 'dark').click()
  await expect(page.locator('body')).toHaveAttribute('data-ds-dark-theme', '')
  await page.screenshot({ path: `${ROADMAP_EVIDENCE_DIR}/roadmap-dark.png` })
  await control(page, 'theme', 'light').click()
})

// ── Roadmap 卡头筛选条（AC 六-1）：状态多选 + 关键词生效、条数切「命中 / 总数 条」、
// 空态「清除过滤」复位、卡头右侧不换行最小高 36px ──
const RM_MULTI = "[data-dswf-multiselect='roadmap-status']"
const RM_SEARCH = "[data-dswf-search='roadmap']"

test('Roadmap 卡头筛选条（AC 六-1）：状态多选与关键词前端过滤即生效、条数切「命中 / 总数 条」、重置与空态清除过滤', async ({
  page,
}) => {
  await openRoadmap(page)
  const block = page.locator(ROADMAP)
  const head = page.locator(`${ROADMAP} [data-dswf-block-head]`)
  const rows = page.locator(`${ROADMAP_BODY} [data-dswf-rm-item]`)

  // 未筛选：条数「N 条」，筛选组件齐备（状态多选 + 关键词框）
  await expect(head.locator('[data-dswf-block-head-count]')).toHaveText('12 条')
  await expect(head.locator(`${RM_MULTI} button`)).toContainText('状态：')
  await expect(head.locator(`${RM_MULTI} button`)).toContainText('全部')
  await expect(head.locator(`${RM_SEARCH} input`)).toBeVisible()
  await expect(
    head.locator(`${RM_SEARCH} [data-dswf-search-reset]`),
  ).toHaveCount(0)

  // 卡头几何：右侧不换行、卡头最小高 36px
  const headGeo = await head.evaluate((el) => {
    const trailing = el.querySelector('.dswf-block-head-trailing')
    const tops = trailing
      ? [...trailing.children].map((child) => child.getBoundingClientRect().top)
      : []
    return {
      minHeight: Number.parseFloat(getComputedStyle(el).minHeight),
      height: el.getBoundingClientRect().height,
      wrapped: tops.some((top) => Math.abs(top - (tops[0] ?? 0)) > 1),
    }
  })
  expect(
    headGeo.minHeight,
    `卡头 min-height ${headGeo.minHeight}px 应为 36px`,
  ).toBe(36)
  expect(
    headGeo.height,
    `卡头高 ${headGeo.height}px 应 ≥ 36px`,
  ).toBeGreaterThanOrEqual(36)
  expect(headGeo.wrapped, '卡头右侧筛选组件应不换行').toBe(false)

  // 状态多选勾「进行中」：命中 1 / 12 条，仅 forge-workbench 在列
  await head.locator(`${RM_MULTI} button`).click()
  const menu = page.locator(`${RM_MULTI} [role='listbox']`)
  await menu.getByText('进行中', { exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(block.locator('[data-dswf-block-head-filtered]')).toHaveCount(1)
  await expect(head.locator('[data-dswf-block-head-count]')).toHaveText(
    '1 / 12 条',
  )
  await expect(rows).toHaveCount(1)
  await expect(
    page.locator("[data-dswf-rm-item='forge-workbench']"),
  ).toBeVisible()

  // 重置图标清全部筛选：回到「12 条」
  await head.locator(`${RM_SEARCH} [data-dswf-search-reset]`).click()
  await expect(head.locator('[data-dswf-block-head-count]')).toHaveText('12 条')
  await expect(rows).toHaveCount(10)

  // 关键词：命中 slug → 1 / 12 条
  await head.locator(`${RM_SEARCH} input`).fill('panorama')
  await expect(head.locator('[data-dswf-block-head-count]')).toHaveText(
    '1 / 12 条',
  )
  await expect(
    page.locator("[data-dswf-rm-item='forge-workbench-panorama']"),
  ).toBeVisible()

  // 无命中：空态「无匹配 Roadmap——调整筛选或关键词」+ 清除过滤复位
  await head.locator(`${RM_SEARCH} input`).fill('zzz-无命中')
  await expect(page.locator(`${ROADMAP_BODY} [data-dswf-empty]`)).toContainText(
    '无匹配 Roadmap——调整筛选或关键词',
  )
  await page.locator(`${ROADMAP_BODY} [data-dswf-clear-filters]`).click()
  await expect(head.locator('[data-dswf-block-head-count]')).toHaveText('12 条')
  await expect(head.locator(`${RM_SEARCH} input`)).toHaveValue('')
  await expect(rows).toHaveCount(10)
})

// ── 详情连线浮层（任务 12）：Roadmap 详情（AC｜里程碑承载指向）与里程碑详情（AC｜Spec 判据对齐）──

const LC_EVIDENCE_DIR = '.forge/tmp/m2-evidence/12'
const LC = '[data-dswf-lc]'

async function openDetailLinks(page: Page): Promise<void> {
  await page.goto('/')
  await control(page, 'blocks', 'detail-links').click()
}

/** 连线端点几何实测（不进 vitest——依赖真实布局引擎）：找起终点匹配目标行的 path，回读 d 段坐标。 */
async function wireEndpointSnapshot(
  page: Page,
  leftKey: string,
  rightKey: string,
): Promise<{
  startX: number
  startY: number
  tailX: number
  tailY: number
  endX: number
  endY: number
  rowX: number
  rowY: number
} | null> {
  return page.evaluate(
    ({ leftKey, rightKey }) => {
      const container = document.querySelector('[data-dswf-lc]')
      const left = container?.querySelector(`[data-dswf-lc-left='${leftKey}']`)
      const right = container?.querySelector(
        `[data-dswf-lc-right='${rightKey}']`,
      )
      if (
        !(container instanceof HTMLElement) ||
        !(left instanceof Element) ||
        !(right instanceof Element)
      ) {
        return null
      }
      const c = container.getBoundingClientRect()
      const tail = left.querySelector('.dswf-lc-tail') ?? left
      const lr = left.getBoundingClientRect()
      const tr = tail.getBoundingClientRect()
      const rr = right.getBoundingClientRect()
      const tailX = tr.right - c.left + 6
      const tailY = lr.top - c.top + lr.height / 2
      const rowX = rr.left - c.left - 6
      const rowY = rr.top - c.top + rr.height / 2
      const wire = [...container.querySelectorAll('path')].find((p) => {
        const segs = (p.getAttribute('d') ?? '').split(/(?=[MC])/).map((seg) =>
          seg
            .trim()
            .split(/[\s,]+/)
            .map(Number.parseFloat),
        )
        const start = segs[0]
        const end = segs[segs.length - 1]
        if (start === undefined || end === undefined) return false
        return (
          Math.abs((start[1] ?? NaN) - tailX) < 2 &&
          Math.abs((end[end.length - 1] ?? NaN) - rowY) < 2 &&
          Math.abs((end[end.length - 2] ?? NaN) - rowX) < 2
        )
      })
      if (!(wire instanceof SVGPathElement)) return null
      const segs = (wire.getAttribute('d') ?? '').split(/(?=[MC])/).map((seg) =>
        seg
          .trim()
          .split(/[\s,]+/)
          .map(Number.parseFloat),
      )
      const start = segs[0]
      const end = segs[segs.length - 1]
      if (start === undefined || end === undefined) return null
      return {
        startX: start[1] ?? 0,
        startY: start[2] ?? 0,
        tailX,
        tailY,
        endX: end[end.length - 2] ?? 0,
        endY: end[end.length - 1] ?? 0,
        rowX,
        rowY,
      }
    },
    { leftKey, rightKey },
  )
}

test('Roadmap 详情浮层：AC｜里程碑承载连线、未承载徽标、1120 上限随窗口拉伸', async ({
  page,
}) => {
  await openDetailLinks(page)
  await page.locator('[data-dswf-rmd-open]').click()
  await expect(page.locator('[data-dswf-rmd]')).toBeVisible()

  // 宽度上限：dswf-ovl-wide = min(1120px, 100%)，随窗口拉伸
  const wide = await page
    .locator('.dswf-ovl.dswf-ovl-wide')
    .evaluate((el) => el.getBoundingClientRect().width)
  expect(
    wide,
    `Roadmap 详情卡面宽度 ${wide}px 应 ≤ 1120 上限`,
  ).toBeLessThanOrEqual(1120)
  await page.setViewportSize({ width: 900, height: 1200 })
  const stretched = await page
    .locator('.dswf-ovl.dswf-ovl-wide')
    .evaluate((el) => el.getBoundingClientRect().width)
  expect(
    stretched,
    `窗口 900px 时卡面宽度 ${stretched}px 应随窗口拉伸（100% 收口）`,
  ).toBeGreaterThan(800)
  await page.setViewportSize({ width: 2200, height: 1200 })

  // 承载连线：AC-1→dm-1、AC-3→dm-1、AC-3→dm-2 共 3 条；AC-2 零承载标「未承载」
  await expect(page.locator(`${LC} path`)).toHaveCount(3)
  await expect(page.locator('[data-dswf-rmd-un-carried]')).toHaveCount(1)
  await expect(page.locator("[data-dswf-lc-left='AC-2']")).toContainText(
    '未承载',
  )
  await expect(page.locator("[data-dswf-lc-left='AC-1']")).not.toContainText(
    '未承载',
  )

  // 端点几何：起点贴左行文字尾 +6、终点停右行 −6（容差 1.5px）
  const geo = await wireEndpointSnapshot(page, 'AC-3', 'dm-2')
  if (geo === null) throw new Error('Roadmap 详情连线几何取样失败')
  expect(
    Math.abs(geo.startX - geo.tailX),
    `起点 x=${geo.startX} 应贴左行文字尾 +6（${geo.tailX}）`,
  ).toBeLessThanOrEqual(1.5)
  expect(
    Math.abs(geo.startY - geo.tailY),
    `起点 y=${geo.startY} 应对齐左行中心（${geo.tailY}）`,
  ).toBeLessThanOrEqual(1.5)
  expect(
    Math.abs(geo.endX - geo.rowX),
    `终点 x=${geo.endX} 应停右行左缘 −6（${geo.rowX}）`,
  ).toBeLessThanOrEqual(1.5)
  expect(
    Math.abs(geo.endY - geo.rowY),
    `终点 y=${geo.endY} 应对齐右行中心（${geo.rowY}）`,
  ).toBeLessThanOrEqual(1.5)
})

test('Roadmap 详情悬停高亮：悬停 AC 高亮其连线与承载里程碑；悬停里程碑高亮承载的 AC', async ({
  page,
}) => {
  await openDetailLinks(page)
  await page.locator('[data-dswf-rmd-open]').click()
  await expect(page.locator(`${LC} path`)).toHaveCount(3)

  // 悬停 AC-3（双承载）：两条连线 is-active、对端 dm-1/dm-2 高亮、其余连线淡化 .25
  await page.locator("[data-dswf-lc-left='AC-3']").hover()
  await expect(page.locator(`${LC}.has-active`)).toHaveCount(1)
  await expect(page.locator(`${LC} path.is-active`)).toHaveCount(2)
  await expect(
    page.locator("[data-dswf-lc-right='dm-1'].is-peer"),
  ).toBeVisible()
  await expect(
    page.locator("[data-dswf-lc-right='dm-2'].is-peer"),
  ).toBeVisible()
  await expect(page.locator("[data-dswf-lc-right='dm-3'].is-peer")).toHaveCount(
    0,
  )
  await expect
    .poll(
      async () =>
        Number.parseFloat(
          await page
            .locator(`${LC} path:not(.is-active)`)
            .first()
            .evaluate((el) => getComputedStyle(el).opacity),
        ),
      { message: '无关连线透明度应变淡至 0.25（0.15s 过渡收敛）' },
    )
    .toBeCloseTo(0.25, 5)

  // 悬停里程碑 dm-1：反向高亮承载的 AC-1 与 AC-3
  await page.locator("[data-dswf-lc-right='dm-1']").hover()
  await expect(page.locator(`${LC} path.is-active`)).toHaveCount(2)
  await expect(page.locator("[data-dswf-lc-left='AC-1'].is-peer")).toBeVisible()
  await expect(page.locator("[data-dswf-lc-left='AC-3'].is-peer")).toBeVisible()
  await expect(page.locator("[data-dswf-lc-left='AC-2'].is-peer")).toHaveCount(
    0,
  )

  // 移出后回到无高亮态
  await page.locator('[data-dswf-rmd-sec]').hover()
  await expect(page.locator(`${LC}.has-active`)).toHaveCount(0)
})

test('里程碑详情浮层：AC｜Spec 判据对齐连线、未覆盖徽标、暂无 Goal AC、提示行与悬停高亮', async ({
  page,
}) => {
  await openDetailLinks(page)
  await page.locator('[data-dswf-msd-open]').click()
  await expect(page.locator('[data-dswf-msd]')).toBeVisible()

  // 连线按读面判定（covered m1→spec-a）：1 条；m2 未覆盖徽标；spec-b 行「暂无 Goal AC」
  await expect(page.locator(`${LC} path`)).toHaveCount(1)
  await expect(page.locator('[data-dswf-msd-uncovered]')).toHaveCount(1)
  await expect(page.locator("[data-dswf-lc-left='m2']")).toContainText('未覆盖')
  await expect(page.locator("[data-dswf-lc-left='m1']")).not.toContainText(
    '未覆盖',
  )
  await expect(page.locator('[data-dswf-msd-no-goal-acs]')).toHaveCount(1)
  await expect(page.locator("[data-dswf-lc-right='spec-b']")).toContainText(
    '暂无 Goal AC',
  )
  await expect(page.locator('[data-dswf-msd-note]')).toHaveCount(0)

  // 悬停双向高亮：AC m1 ↔ spec-a
  await page.locator("[data-dswf-lc-left='m1']").hover()
  await expect(page.locator(`${LC} path.is-active`)).toHaveCount(1)
  await expect(
    page.locator("[data-dswf-lc-right='spec-a'].is-peer"),
  ).toBeVisible()
  await page.locator("[data-dswf-lc-right='spec-a']").hover()
  await expect(page.locator("[data-dswf-lc-left='m1'].is-peer")).toBeVisible()
  await expect(page.locator("[data-dswf-lc-left='m2'].is-peer")).toHaveCount(0)

  const geo = await wireEndpointSnapshot(page, 'm1', 'spec-a')
  if (geo === null) throw new Error('里程碑详情连线几何取样失败')
  expect(
    Math.abs(geo.startX - geo.tailX),
    `起点 x=${geo.startX} 应贴左行文字尾 +6（${geo.tailX}）`,
  ).toBeLessThanOrEqual(1.5)
  expect(
    Math.abs(geo.endX - geo.rowX),
    `终点 x=${geo.endX} 应停右行左缘 −6（${geo.rowX}）`,
  ).toBeLessThanOrEqual(1.5)

  await page.keyboard.press('Escape')

  // 所挂 Spec 均无 Goal AC：不标「未覆盖」，Spec 行「暂无 Goal AC」+ 提示行
  await page.locator('[data-dswf-msd-open-no-goal]').click()
  await expect(page.locator('[data-dswf-msd]')).toBeVisible()
  await expect(page.locator('[data-dswf-msd-uncovered]')).toHaveCount(0)
  await expect(page.locator('[data-dswf-msd-no-goal-acs]')).toHaveCount(1)
  await expect(page.locator('[data-dswf-msd-note]')).toContainText(
    '所挂 Spec 尚无 Goal AC，暂无法按判据对齐',
  )
})

test('详情连线浮层取证截图：双主题落 .forge/tmp/m2-evidence/12/', async ({
  page,
}) => {
  await openDetailLinks(page)
  await page.locator('[data-dswf-rmd-open]').click()
  await expect(page.locator('[data-dswf-rmd]')).toBeVisible()
  await page.screenshot({ path: `${LC_EVIDENCE_DIR}/roadmap-detail-light.png` })
  await page.keyboard.press('Escape')
  await page.locator('[data-dswf-msd-open]').click()
  await expect(page.locator('[data-dswf-msd]')).toBeVisible()
  await page.screenshot({
    path: `${LC_EVIDENCE_DIR}/milestone-detail-light.png`,
  })
  await page.keyboard.press('Escape')
  await control(page, 'theme', 'dark').click()
  await expect(page.locator('body')).toHaveAttribute('data-ds-dark-theme', '')
  await page.locator('[data-dswf-msd-open]').click()
  await expect(page.locator('[data-dswf-msd]')).toBeVisible()
  await page.screenshot({
    path: `${LC_EVIDENCE_DIR}/milestone-detail-dark.png`,
  })
  await page.keyboard.press('Escape')
  await page.locator('[data-dswf-rmd-open]').click()
  await expect(page.locator('[data-dswf-rmd]')).toBeVisible()
  await page.screenshot({ path: `${LC_EVIDENCE_DIR}/roadmap-detail-dark.png` })
  await page.keyboard.press('Escape')
  await control(page, 'theme', 'light').click()
})

// ── Spec 列表块（任务 13）：两行行形态、行尾「任务」钮不触发行点击、空态 EmptyState + 清除过滤、
// 默认 10 条 + 展开更多；取证截图落 .forge/tmp/m2-evidence/13/ ──
const SPECLIST = '[data-dswf-spec]'
const SPECLIST_BODY = '[data-dswf-spec-body]'
const SPECLIST_EVIDENCE_DIR = '.forge/tmp/m2-evidence/13'

async function openSpecList(page: Page): Promise<void> {
  await page.goto('/')
  await control(page, 'blocks', 'spec-list').click()
  await expect(page.locator(SPECLIST).first()).toBeVisible()
}

test('Spec 行（AC-1/AC-2）：两行（名称+状态胶囊+AC 条数+行尾任务钮、次行 Roadmap › 里程碑）、无编号无进度条无执行态文字', async ({
  page,
}) => {
  await openSpecList(page)
  const block = page.locator(SPECLIST).first()
  await expect(block.locator('[data-dswf-block-head-count]')).toHaveText(
    '12 条',
  )
  const rows = page.locator(`${SPECLIST_BODY} [data-dswf-spec-item]`)
  await expect(rows).toHaveCount(10)

  // 活跃优先终态垫底：in_progress → awaiting_acceptance → ... → completed
  const order = await page.evaluate(() => {
    const topOf = (slug: string) =>
      document
        .querySelector(`[data-dswf-spec-item='${slug}']`)
        ?.getBoundingClientRect().top ?? -1
    return {
      inProgress: topOf('forge-workbench-panorama'),
      awaiting: topOf('forge-workbench-milestone-ops'),
      draft: topOf('forge-workbench-detached'),
      completed: topOf('forge-workbench-page-shell'),
    }
  })
  expect(
    order.inProgress < order.awaiting &&
      order.awaiting < order.draft &&
      order.draft < order.completed,
    `排序应活跃优先终态垫底（实测 ${JSON.stringify(order)}）`,
  ).toBe(true)

  const row = page.locator("[data-dswf-spec-item='forge-workbench-panorama']")
  await expect(row.locator('.dswf-sp-name')).toHaveText(
    '工作台 M2：概览与 Spec 详情',
  )
  await expect(row.locator('.dswf-sp-acnt')).toHaveText('AC 61 条')
  await expect(row.locator('.dswf-sp-chip .dswf-status-chip')).toContainText(
    '实现中',
  )
  await expect(row.locator('[data-dswf-spec-tasks]')).toHaveText('任务')
  await expect(row.locator('[data-dswf-spec-trail]')).toHaveText(
    'forge-workbench › M2 概览与 Spec 详情',
  )

  // 未挂里程碑与挂 Roadmap 未挂里程碑变体
  await expect(
    page.locator("[data-dswf-spec-trail='forge-workbench-detached']"),
  ).toHaveText('未挂里程碑')
  await expect(
    page.locator("[data-dswf-spec-trail='forge-workbench-orphan-rm']"),
  ).toHaveText('forge-npm-publish')

  // 无编号、无进度条、无执行态文字：行内文本不含执行态词汇与编号形态
  const rowText = await rows.first().innerText()
  expect(rowText, 'Spec 行不应出现执行态文字').not.toMatch(/执行中会话|执行态/)
  expect(
    await page.locator(`${SPECLIST_BODY} .dswf-sp-item progress`).count(),
    'Spec 行不应有进度条',
  ).toBe(0)

  // 展开更多统一文案：默认 10 条，每次再展开 10 条
  await expect(
    page.locator(`${SPECLIST_BODY} [data-dswf-expand-more]`),
  ).toHaveText('展开更多（还有 2 条）')
  await page.locator(`${SPECLIST_BODY} [data-dswf-expand-more]`).click()
  await expect(rows).toHaveCount(12)
  await expect(
    page.locator(`${SPECLIST_BODY} [data-dswf-expand-more]`),
  ).toHaveCount(0)
})

test('Spec 行点击与「任务」钮（AC-3/AC-4）：点行进 Spec 详情回调；点「任务」停留概览、不触发行点击', async ({
  page,
}) => {
  await openSpecList(page)
  const opened = page.locator('[data-dswf-fx-opened-spec]')
  await expect(opened).toHaveText('未打开')

  // 点行 → Spec 详情回调
  await page.locator("[data-dswf-spec-row='forge-workbench-panorama']").click()
  await expect(opened).toHaveAttribute(
    'data-dswf-fx-opened-spec',
    'spec:forge-workbench-panorama',
  )

  // 点「任务」钮：只触发任务回调、不触发行点击（stopPropagation）且停留概览（无浮层）
  await page
    .locator("[data-dswf-spec-tasks='forge-workbench-panorama']")
    .click()
  await expect(opened).toHaveAttribute(
    'data-dswf-fx-opened-spec',
    'tasks:forge-workbench-panorama',
  )
  await expect(page.locator(DIALOGS)).toHaveCount(0)
})

test('Spec 列表空态（AC-5）：EmptyState 统一文案「无匹配Spec——调整筛选或关键词」+ 清除过滤', async ({
  page,
}) => {
  await openSpecList(page)

  // 空 Spec 列表块：复用 lib-ui EmptyState（data-dswf-empty）
  const emptyBlock = page.locator(SPECLIST).nth(1)
  const empty = emptyBlock.locator('[data-dswf-empty]')
  await expect(empty).toBeVisible()
  await expect(empty.locator('.dswf-empty-title')).toHaveText(
    '无匹配Spec——调整筛选或关键词',
  )
  await expect(empty.locator('[data-dswf-clear-filters]')).toHaveText(
    '清除过滤',
  )

  // EmptyList 共享件（需关注块空态同款）：同一文案句式 + 清除过滤按钮
  const sharedEmpty = page.locator("[data-dswf-empty-list='attention-fx']")
  await expect(sharedEmpty.locator('.dswf-empty-title')).toHaveText(
    '无匹配需关注条目——调整筛选或关键词',
  )
  await expect(sharedEmpty.locator('[data-dswf-clear-filters]')).toBeVisible()

  // 状态后效：点「清除过滤」触发回调计数
  await emptyBlock.locator('[data-dswf-clear-filters]').click()
  await expect(page.locator('[data-dswf-fx-spec-clear-count="1"]')).toHaveCount(
    1,
  )
  await sharedEmpty.locator('[data-dswf-clear-filters]').click()
  await expect(page.locator('[data-dswf-fx-spec-clear-count="2"]')).toHaveCount(
    1,
  )
})

test('Spec 列表取证截图：双主题落 .forge/tmp/m2-evidence/13/', async ({
  page,
}) => {
  await openSpecList(page)
  await page.locator(`${SPECLIST_BODY} [data-dswf-expand-more]`).click()
  await page.screenshot({
    path: `${SPECLIST_EVIDENCE_DIR}/spec-list-light.png`,
    fullPage: true,
  })
  await control(page, 'theme', 'dark').click()
  await expect(page.locator('body')).toHaveAttribute('data-ds-dark-theme', '')
  await page.screenshot({
    path: `${SPECLIST_EVIDENCE_DIR}/spec-list-dark.png`,
    fullPage: true,
  })
  await control(page, 'theme', 'light').click()
})

// ── Spec 列表卡头筛选条（AC 六-1）：状态七态多选 + 关键词生效、条数切「命中 / 总数 条」、
// 空态「清除过滤」复位 ──
const SP_MULTI = "[data-dswf-multiselect='spec-status']"
const SP_SEARCH = "[data-dswf-search='spec']"

test('Spec 列表卡头筛选条（AC 六-1）：状态多选与关键词前端过滤即生效、条数切「命中 / 总数 条」、重置与空态清除过滤', async ({
  page,
}) => {
  await openSpecList(page)
  const block = page.locator(SPECLIST).first()
  const head = block.locator('[data-dswf-block-head]')
  const rows = page.locator(`${SPECLIST_BODY} [data-dswf-spec-item]`)

  // 未筛选：条数「N 条」，筛选组件齐备
  await expect(head.locator('[data-dswf-block-head-count]')).toHaveText('12 条')
  await expect(head.locator(`${SP_MULTI} button`)).toContainText('状态：')
  await expect(head.locator(`${SP_SEARCH} input`)).toBeVisible()

  // 状态多选勾「草稿」：fixture 中 detached + sp-2 + sp-5 三条 → 3 / 12 条
  await head.locator(`${SP_MULTI} button`).click()
  const menu = page.locator(`${SP_MULTI} [role='listbox']`)
  await menu.getByText('草稿', { exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(block.locator('[data-dswf-block-head-filtered]')).toHaveCount(1)
  await expect(head.locator('[data-dswf-block-head-count]')).toHaveText(
    '3 / 12 条',
  )
  await expect(rows).toHaveCount(3)
  await expect(
    page.locator("[data-dswf-spec-item='forge-workbench-detached']"),
  ).toBeVisible()

  // 重置图标清全部筛选：回到「12 条」
  await head.locator(`${SP_SEARCH} [data-dswf-search-reset]`).click()
  await expect(head.locator('[data-dswf-block-head-count]')).toHaveText('12 条')
  await expect(rows).toHaveCount(10)

  // 关键词命中标题 → 1 / 12 条
  await head.locator(`${SP_SEARCH} input`).fill('里程碑操作')
  await expect(head.locator('[data-dswf-block-head-count]')).toHaveText(
    '1 / 12 条',
  )
  await expect(
    page.locator("[data-dswf-spec-item='forge-workbench-milestone-ops']"),
  ).toBeVisible()

  // 无命中：空态文案 + 清除过滤复位（首个块未接 onClearFilters 回调——回调计数由空态块用例覆盖）
  await head.locator(`${SP_SEARCH} input`).fill('zzz-无命中')
  await expect(
    block.locator(`${SPECLIST_BODY} [data-dswf-empty]`),
  ).toContainText('无匹配Spec——调整筛选或关键词')
  await block.locator(`${SPECLIST_BODY} [data-dswf-clear-filters]`).click()
  await expect(head.locator('[data-dswf-block-head-count]')).toHaveText('12 条')
  await expect(head.locator(`${SP_SEARCH} input`)).toHaveValue('')
  await expect(rows).toHaveCount(10)
})

// ── 缺陷块（任务 20）：左右两栏各半、列表行（StateDot + 摘要 + error_type 标签，无编号/位置/时间）、
// 复发链折叠一行「复发 N 次」徽标、点链根展开/收起子行、点孤条或子行开详情回调、
// 状态/来源/关键词服务端筛选与「命中 / 总数 条」口径、展开更多；取证截图落 .forge/tmp/m2-evidence/20/ ──
const BUGS = '[data-dswf-bug]'
const BUGS_LIST = '[data-dswf-bug-list]'
const BUGS_EVIDENCE_DIR = '.forge/tmp/m2-evidence/20'

async function openBugs(page: Page): Promise<void> {
  await page.goto('/')
  await control(page, 'blocks', 'bugs').click()
  await expect(page.locator(BUGS).first()).toBeVisible()
  await expect(
    page.locator(`${BUGS_LIST} [data-dswf-bug-row]`).first(),
  ).toBeVisible()
}

test('缺陷块两栏（AC-1）与列表行形态（AC-2）：StateDot + 摘要 + error_type 标签，无编号/位置/时间', async ({
  page,
}) => {
  await openBugs(page)
  const block = page.locator(BUGS).first()

  // 左右两栏各占一半：左列表右统计栏
  const split = page.locator('[data-dswf-bug-split]')
  await expect(split).toBeVisible()
  await expect(page.locator('[data-dswf-bug-list]')).toBeVisible()
  await expect(page.locator('[data-dswf-bug-stats]')).toBeVisible()
  const widths = await page.evaluate(() => {
    const left = document
      .querySelector('[data-dswf-bug-list]')
      ?.getBoundingClientRect()
    const right = document
      .querySelector('[data-dswf-bug-stats]')
      ?.getBoundingClientRect()
    return { left: left?.width ?? 0, right: right?.width ?? 0 }
  })
  const ratio = widths.left / widths.right
  expect(
    ratio,
    `左右两栏宽度应各半（左=${widths.left}px 右=${widths.right}px）`,
  ).toBeGreaterThan(0.85)
  expect(ratio).toBeLessThan(1.15)

  // 条数口径：未筛选「N 条」（链根计数 = 13）
  await expect(block.locator('[data-dswf-block-head-count]')).toHaveText(
    '13 条',
  )

  // 默认 10 条链根行 + 展开更多
  const rows = page.locator(`${BUGS_LIST} [data-dswf-bug-row]`)
  await expect(rows).toHaveCount(10)
  await expect(page.locator('[data-dswf-bug-more]')).toHaveText(
    '展开更多（还有 3 条）',
  )
  await page.locator('[data-dswf-bug-more]').click()
  await expect(rows).toHaveCount(13)
  await expect(page.locator('[data-dswf-bug-more]')).toHaveCount(0)

  // 行形态：状态点 + 「复发 N 次」徽标 + 摘要 + error_type 标签
  const rootRow = page.locator("[data-dswf-bug-row='bg-root']")
  await expect(rootRow.locator('.dswf-bg-rbadge')).toHaveText('复发 2 次')
  await expect(rootRow.locator('[data-dswf-bug-badge]')).toHaveClass(/is-err/)
  await expect(rootRow.locator('.dswf-bg-sum')).toHaveText(
    '连线端点错位（夹具链根）',
  )
  await expect(rootRow.locator('[data-dswf-bug-etchip]')).toHaveText(
    'geometry-drift',
  )
  const dot = rootRow.locator('.dswf-status-dot')
  await expect(dot).toBeVisible()

  // 行内不显示缺陷编号、位置与时间
  const rowText = await rootRow.innerText()
  expect(rowText, '缺陷行不应出现编号/时间').not.toMatch(/bg-|2026-/)
  expect(
    await page.locator(`${BUGS_LIST} [data-dswf-bug-row] code`).count(),
    '缺陷行不应有位置等宽元素',
  ).toBe(0)
})

test('复发链折叠与展开（AC-3/AC-4）：链根行展开/收起子行（定位词 链根/复发N），点孤条或子行开详情回调', async ({
  page,
}) => {
  await openBugs(page)
  const opened = page.locator('[data-dswf-fx-opened-bug]')
  await expect(opened).toHaveText('未打开')

  // 链根行默认折叠：无子行；点链根行展开
  await expect(page.locator(`${BUGS_LIST} [data-dswf-bug-sub]`)).toHaveCount(0)
  await page.locator("[data-dswf-bug-row='bg-root']").click()
  const subs = page.locator(`${BUGS_LIST} [data-dswf-bug-sub]`)
  await expect(subs).toHaveCount(3)
  await expect(
    page.locator("[data-dswf-bug-sub='bg-root'] .dswf-bg-loc"),
  ).toHaveText('链根')
  await expect(
    page.locator("[data-dswf-bug-sub='bg-rec1'] .dswf-bg-loc"),
  ).toHaveText('复发1')
  await expect(
    page.locator("[data-dswf-bug-sub='bg-rec2'] .dswf-bg-loc"),
  ).toHaveText('复发2')
  await expect(
    page.locator("[data-dswf-bug-sub='bg-rec2'] .dswf-bg-sum"),
  ).toHaveText('连线端点错位复发二（夹具）')

  // 再点链根行收起
  await page.locator("[data-dswf-bug-row='bg-root']").click()
  await expect(page.locator(`${BUGS_LIST} [data-dswf-bug-sub]`)).toHaveCount(0)

  // 点链根行只展开/收起，不开详情浮层
  await expect(opened).toHaveText('未打开')

  // 点孤条行 → 详情浮层（详情见任务 21 断言）
  await page.locator("[data-dswf-bug-row='bg-solo']").click()
  await expect(opened).toHaveAttribute('data-dswf-fx-opened-bug', 'bug:bg-solo')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-dswf-bugd]')).toHaveCount(0)

  // 点子行 → 详情浮层；Esc 只关浮层
  await page.locator("[data-dswf-bug-row='bg-root']").click()
  await page.locator("[data-dswf-bug-sub='bg-rec1']").click()
  await expect(opened).toHaveAttribute('data-dswf-fx-opened-bug', 'bug:bg-rec1')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-dswf-bugd]')).toHaveCount(0)
})

test('筛选（AC-5）：来源下拉带计数并服务端筛选，条数切「命中 / 总数 条」，状态多选与关键词同步口径', async ({
  page,
}) => {
  await openBugs(page)
  const headCount = page
    .locator(BUGS)
    .first()
    .locator('[data-dswf-block-head-count]')

  // 来源单选下拉：选项与计数来自读面，选中即过滤
  await page.locator("[data-dswf-select='bugs-source'] button").click()
  const menu = page.locator("[data-dswf-select='bugs-source'] [role='listbox']")
  await expect(menu).toBeVisible()
  await expect(menu.locator('[role="option"]').first()).toContainText('全部')
  const sourceOption = menu.getByRole('option', { name: /3\.1/ })
  await expect(sourceOption).toContainText('3')
  await sourceOption.click()
  await expect(headCount).toHaveText('1 / 13 条')
  await expect(page.locator(`${BUGS_LIST} [data-dswf-bug-row]`)).toHaveCount(1)

  // 点搜索框重置图标 = 清全部筛选（状态、关键词、来源），条数回「N 条」
  await page
    .locator("[data-dswf-search='bugs'] [data-dswf-search-reset]")
    .click()
  await expect(headCount).toHaveText('13 条')
  await expect(page.locator(`${BUGS_LIST} [data-dswf-bug-row]`)).toHaveCount(10)
  await expect(page.locator('[data-dswf-fx-bug-clear-count="1"]')).toHaveCount(
    1,
  )

  // 状态多选：勾「待修复」→ 含 open 条目的链根计数
  await page.locator("[data-dswf-multiselect='bugs-status'] button").click()
  const statusMenu = page.locator(
    "[data-dswf-multiselect='bugs-status'] [role='listbox']",
  )
  await statusMenu.getByText('待修复', { exact: true }).click()
  await expect(headCount).toHaveText('2 / 13 条')

  // 关键词（摘要 / 错误类型）
  await page.locator("[data-dswf-multiselect='bugs-status'] button").click()
  await page.locator("[data-dswf-search='bugs'] input").fill('复发一')
  await expect(headCount).toHaveText('1 / 13 条')
  await expect(page.locator(`${BUGS_LIST} [data-dswf-bug-row]`)).toHaveCount(1)
})

test('缺陷块取证截图：双主题落 .forge/tmp/m2-evidence/20/', async ({
  page,
}) => {
  await openBugs(page)
  await page.locator("[data-dswf-bug-row='bg-root']").click()
  await expect(page.locator(`${BUGS_LIST} [data-dswf-bug-sub]`)).toHaveCount(3)
  await page.screenshot({ path: `${BUGS_EVIDENCE_DIR}/bugs-light.png` })
  await control(page, 'theme', 'dark').click()
  await expect(page.locator('body')).toHaveAttribute('data-ds-dark-theme', '')
  await page.screenshot({ path: `${BUGS_EVIDENCE_DIR}/bugs-dark.png` })
  await control(page, 'theme', 'light').click()
})

// ── 缺陷统计栏三面板与缺陷详情浮层（任务 21）：三面板由 host 聚合读面（fixtureBugPage
// 进程内镜像）提供；点链行清空其他筛选并定位展开该链；点状态图例按该状态筛选并同步勾选卡头
// 多选、再点取消；点类型行按类型筛选再点取消；统计栏超高纵向滚动；详情浮层列全字段与
// 修复方式/无法复现原因（琥珀）/关闭方式/复发链。取证落 .forge/tmp/m2-evidence/21/ ──
const BUG_STATS_EVIDENCE_DIR = '.forge/tmp/m2-evidence/21'
const BUG_DETAIL = '[data-dswf-bugd]'

async function selectStatus(page: Page, label: string): Promise<void> {
  await page.locator("[data-dswf-multiselect='bugs-status'] button").click()
  await page
    .locator("[data-dswf-multiselect='bugs-status'] [role='listbox']")
    .getByText(label, { exact: true })
    .click()
  await page.keyboard.press('Escape')
}

test('统计栏面板一「未根治的复发链」（AC-2）：链行 + 未关闭 N；点链行清空其他筛选并定位展开该链', async ({
  page,
}) => {
  await openBugs(page)
  const headCount = page
    .locator(BUGS)
    .first()
    .locator('[data-dswf-block-head-count]')
  const chainRow = page.locator("[data-dswf-bug-stat-chain='bg-root']")
  await expect(chainRow.locator('.dswf-bg-rbadge')).toHaveText('复发 2 次')
  await expect(chainRow.locator('.dswf-bst-chrow-sum')).toHaveText(
    '连线端点错位（夹具链根）',
  )
  await expect(chainRow.locator('.dswf-bst-chrow-cnt')).toHaveText('未关闭 2')

  // 先勾「待修复」+ 关键词「错位」（链行仍在读面内），再点链行：筛选清空 + 该链展开 + 定位可见
  await selectStatus(page, '待修复')
  await page.locator("[data-dswf-search='bugs'] input").fill('错位')
  await expect(headCount).toHaveText('1 / 13 条')
  await expect(
    page.locator("[data-dswf-multiselect='bugs-status'] button"),
  ).toContainText('待修复')
  await chainRow.click()
  await expect(headCount).toHaveText('13 条')
  await expect(
    page.locator("[data-dswf-multiselect='bugs-status'] button"),
  ).toContainText('全部')
  await expect(page.locator("[data-dswf-search='bugs'] input")).toHaveValue('')
  await expect(page.locator(`${BUGS_LIST} [data-dswf-bug-sub]`)).toHaveCount(3)
  const row = page.locator("[data-dswf-bug-row='bg-root']")
  await expect(row).toBeVisible()
  const inView = await page.evaluate(() => {
    const list = document.querySelector('[data-dswf-bug-list]')
    const target = document.querySelector("[data-dswf-bug-row='bg-root']")
    if (list === null || target === null) return false
    const a = list.getBoundingClientRect()
    const b = target.getBoundingClientRect()
    return b.top >= a.top && b.bottom <= a.bottom
  })
  expect(inView, '点链行后链根行应滚动定位在列表可视带内').toBe(true)
})

test('统计栏面板二「待处理」（AC-3）：大数 + 堆叠比例条 + 图例；点状态图例筛选并同步勾选卡头，再点取消', async ({
  page,
}) => {
  await openBugs(page)
  const headCount = page
    .locator(BUGS)
    .first()
    .locator('[data-dswf-block-head-count]')
  // 夹具口径：未关闭 4（open 3 / unresolved 1），其中复发 2
  const big = page.locator('[data-dswf-bug-stat-unclosed]')
  await expect(big).toContainText('4')
  await expect(big).toContainText('条未关闭')
  await expect(big.locator('small')).toHaveText('条未关闭')
  await expect(
    page.locator("[data-dswf-bug-stat-status='open']").first(),
  ).toHaveAttribute('style', /width:\s*75%/)
  await expect(
    page.locator("[data-dswf-bug-stat-status='unresolved']").first(),
  ).toHaveAttribute('style', /width:\s*25%/)
  await expect(
    page.locator("[data-dswf-bug-stat-status='open']").last(),
  ).toContainText('待修复 3')
  await expect(
    page.locator("[data-dswf-bug-stat-status='unresolved']").last(),
  ).toContainText('无法复现 1')
  await expect(page.locator('[data-dswf-bug-stat-rec]')).toHaveText(
    '其中复发 2',
  )

  // 点「待修复」图例 → 服务端筛选生效 + 卡头多选同步勾选（所见即所得）
  await page.locator("[data-dswf-bug-stat-status='open']").last().click()
  await expect(headCount).toHaveText('2 / 13 条')
  await expect(
    page.locator("[data-dswf-multiselect='bugs-status'] button"),
  ).toContainText('待修复')
  await expect(
    page.locator("[data-dswf-bug-stat-status='open']").last(),
  ).toHaveClass(/is-on/)

  // 再点 → 取消
  await page.locator("[data-dswf-bug-stat-status='open']").last().click()
  await expect(headCount).toHaveText('13 条')
  await expect(
    page.locator("[data-dswf-multiselect='bugs-status'] button"),
  ).toContainText('全部')
  await expect(
    page.locator("[data-dswf-bug-stat-status='open']").last(),
  ).not.toHaveClass(/is-on/)
})

test('统计栏面板三「未关闭问题集中的类型」（AC-4）：类型行 + 比例条 + 计数；点行按类型筛选再点取消', async ({
  page,
}) => {
  await openBugs(page)
  const headCount = page
    .locator(BUGS)
    .first()
    .locator('[data-dswf-block-head-count]')
  // 夹具口径：未关闭缺陷类型分布 geometry-drift 2 / flaky-build 1 / count-drift 1
  const drift = page.locator("[data-dswf-bug-stat-type='geometry-drift']")
  await expect(drift).toContainText('geometry-drift')
  await expect(drift.locator('.dswf-bst-etc')).toHaveText('2')
  const flaky = page.locator("[data-dswf-bug-stat-type='flaky-build']")
  await expect(flaky.locator('.dswf-bst-etc')).toHaveText('1')

  // 点类型行 → 服务端类型筛选生效（条数切换），再点取消
  await drift.click()
  await expect(headCount).toHaveText('1 / 13 条')
  await expect(page.locator(`${BUGS_LIST} [data-dswf-bug-row]`)).toHaveCount(1)
  await expect(drift).toHaveClass(/is-on/)
  await drift.click()
  await expect(headCount).toHaveText('13 条')
  await expect(drift).not.toHaveClass(/is-on/)
})

test('统计栏超高纵向滚动：overflow-y:auto（AC-4 尾项）', async ({ page }) => {
  await openBugs(page)
  const style = await page.evaluate(() => {
    const stats = document.querySelector('[data-dswf-bug-stats]')
    if (stats === null) return null
    return { overflowY: getComputedStyle(stats).overflowY }
  })
  expect(style, '统计栏容器应存在').not.toBeNull()
  expect(style!.overflowY, '统计栏应可纵向滚动').toBe('auto')
})

test('缺陷详情浮层（AC-1）：摘要/状态/错误类型/疑似位置/登记时间/描述/触发/期望/实际 + 无法复现原因琥珀色；孤条无复发链节', async ({
  page,
}) => {
  await openBugs(page)
  await page.locator("[data-dswf-bug-row='bg-solo']").click()
  const modal = page.locator(BUG_DETAIL)
  await expect(modal).toBeVisible()
  await expect(page.locator('[role="dialog"]')).toContainText('缺陷 · bg-solo')
  await expect(modal.locator('[data-dswf-bugd-summary] b')).toHaveText(
    '偶发构建失败（夹具孤条）',
  )
  await expect(modal.locator('[data-dswf-bugd-summary]')).toContainText(
    '无法复现',
  )
  await expect(modal.locator('[data-dswf-bugd-error-type]')).toHaveText(
    'flaky-build',
  )
  await expect(modal.locator('[data-dswf-bugd-suspected]')).toHaveText('—')
  await expect(modal.locator('[data-dswf-bugd-created-at]')).toContainText(
    '2026-12-16',
  )
  await expect(modal.locator('[data-dswf-bugd-body]')).toContainText(
    '缺陷：夹具描述',
  )
  await expect(modal.locator('[data-dswf-bugd-body]')).toContainText(
    '触发：夹具触发',
  )
  await expect(modal.locator('[data-dswf-bugd-body]')).toContainText(
    '期望：夹具期望',
  )
  await expect(modal.locator('[data-dswf-bugd-body]')).toContainText(
    '实际：夹具实际',
  )
  const unresolved = modal.locator('[data-dswf-bugd-unresolved]')
  await expect(unresolved).toHaveText('三次独立复现尝试均未触发（夹具）')
  const warnColor = await unresolved.evaluate(
    (el) => getComputedStyle(el).color,
  )
  const bodyColor = await page
    .locator('[data-dswf-bugd-body]')
    .evaluate((el) => getComputedStyle(el).color)
  expect(
    warnColor,
    `无法复现原因应琥珀色（${warnColor}），不与正文 ${bodyColor} 同色`,
  ).not.toBe(bodyColor)
  await expect(modal.locator('[data-dswf-bugd-chain]')).toHaveCount(0)
  await expect(modal.locator('[data-dswf-bugd-fix-approach]')).toHaveCount(0)
  await expect(modal.locator('[data-dswf-bugd-close]')).toHaveCount(0)

  // Esc 关浮层（回调清空打开态）
  await page.keyboard.press('Escape')
  await expect(page.locator(BUG_DETAIL)).toHaveCount(0)
  await expect(page.locator('[data-dswf-fx-opened-bug]')).toHaveAttribute(
    'data-dswf-fx-opened-bug',
    '',
  )
})

test('缺陷详情浮层复发链与回填字段（AC-1 续）：前驱标注、修复方式（含 commit）、关闭方式、复发链条目', async ({
  page,
}) => {
  await openBugs(page)
  // 复发一：前驱标注 + 复发链三节（链根/复发1/复发2）
  await page.locator("[data-dswf-bug-row='bg-root']").click()
  await page.locator("[data-dswf-bug-sub='bg-rec1']").click()
  const modal = page.locator(BUG_DETAIL)
  await expect(modal.locator('[data-dswf-bugd-recflag]')).toHaveText(
    '复发 · 前驱 bg-root',
  )
  await expect(modal.locator('[data-dswf-bugd-chain]')).toContainText(
    '复发链（3 条 · 沿前驱指针回溯）',
  )
  await expect(
    modal.locator("[data-dswf-bugd-chain-entry='bg-root']"),
  ).toHaveText('链根 · bg-root · 待修复 · 连线端点错位（夹具链根）')
  await expect(
    modal.locator("[data-dswf-bugd-chain-entry='bg-rec1']"),
  ).toHaveText('复发1 · bg-rec1 · 待修复 · 连线端点错位复发一（夹具）')
  await expect(
    modal.locator("[data-dswf-bugd-chain-entry='bg-rec2']"),
  ).toHaveText('复发2 · bg-rec2 · 已修复 · 连线端点错位复发二（夹具）')
  await page.keyboard.press('Escape')

  // 复发二（fixed）：修复方式含 commit 等宽
  await page.locator("[data-dswf-bug-sub='bg-rec2']").click()
  await expect(modal.locator('[data-dswf-bugd-fix-approach]')).toContainText(
    '改回连线锚点计算并补回归断言（夹具）',
  )
  await expect(modal.locator('[data-dswf-bugd-fix-approach]')).toContainText(
    'commit',
  )
  await expect(
    modal.locator('[data-dswf-bugd-fix-approach] .dswf-ovl-mono'),
  ).toHaveText('abc1234567def0')
  await page.keyboard.press('Escape')

  // 已关闭填充缺陷：关闭方式（bg-c10 为登记时间最新的已关闭夹具，在默认 10 条内）
  await page.locator("[data-dswf-bug-row='bg-c10']").click()
  await expect(modal.locator('[data-dswf-bugd-close]')).toHaveText(
    'wont-fix · 判定不修（夹具）',
  )
  await page.keyboard.press('Escape')
  await expect(page.locator(BUG_DETAIL)).toHaveCount(0)
})

test('缺陷统计栏与详情浮层取证截图：双主题落 .forge/tmp/m2-evidence/21/', async ({
  page,
}) => {
  await openBugs(page)
  await page.locator("[data-dswf-bug-row='bg-root']").click()
  await expect(page.locator(`${BUGS_LIST} [data-dswf-bug-sub]`)).toHaveCount(3)
  await page.screenshot({
    path: `${BUG_STATS_EVIDENCE_DIR}/bug-stats-light.png`,
  })
  await control(page, 'theme', 'dark').click()
  await expect(page.locator('body')).toHaveAttribute('data-ds-dark-theme', '')
  await page.screenshot({
    path: `${BUG_STATS_EVIDENCE_DIR}/bug-stats-dark.png`,
  })
  await control(page, 'theme', 'light').click()

  // 详情浮层取证（双主题；遮罩会拦截页面控件，先关浮层再切主题）
  await page.locator("[data-dswf-bug-sub='bg-rec2']").click()
  await expect(page.locator(BUG_DETAIL)).toBeVisible()
  await page.screenshot({
    path: `${BUG_STATS_EVIDENCE_DIR}/bug-detail-light.png`,
  })
  await page.keyboard.press('Escape')
  await expect(page.locator(BUG_DETAIL)).toHaveCount(0)
  await control(page, 'theme', 'dark').click()
  await expect(page.locator('body')).toHaveAttribute('data-ds-dark-theme', '')
  await page.locator("[data-dswf-bug-sub='bg-rec2']").click()
  await expect(page.locator(BUG_DETAIL)).toBeVisible()
  await page.screenshot({
    path: `${BUG_STATS_EVIDENCE_DIR}/bug-detail-dark.png`,
  })
  await page.keyboard.press('Escape')
  await expect(page.locator(BUG_DETAIL)).toHaveCount(0)
  await control(page, 'theme', 'light').click()
})

test('M2 页面装配取证：四块真实数据呈装与降级诊断锚、双主题截图落 .forge/tmp/m2-evidence/25/', async ({
  page,
}) => {
  const dir = '.forge/tmp/m2-evidence/25'
  await page.goto('/')
  await control(page, 'blocks', 'page').click()
  await expect(
    page.locator(`${BLOCKS} [data-dswf-block-kind='roadmap']`),
  ).toHaveCount(1)
  await expect(
    page.locator(`${BLOCKS} [data-dswf-block-kind='spec']`),
  ).toHaveCount(1)
  await expect(
    page.locator(`${BLOCKS} [data-dswf-block-kind='attention']`),
  ).toHaveCount(1)
  await expect(
    page.locator(`${BLOCKS} [data-dswf-block-kind='bugs']`),
  ).toHaveCount(1)
  await expect(
    page.locator(`${BLOCKS} [data-dswf-rm-item]`).first(),
  ).toBeVisible()
  await expect(
    page.locator(`${BLOCKS} [data-dswf-spec-item]`).first(),
  ).toBeVisible()
  await expect(
    page.locator(`${BLOCKS} [data-dswf-att-row]`).first(),
  ).toBeVisible()
  await assertNoHorizontalOverflow(page)
  await page.screenshot({ path: `${dir}/page-side-by-side-light.png` })
  await control(page, 'theme', 'dark').click()
  await expect(page.locator('body')).toHaveAttribute('data-ds-dark-theme', '')
  await page.screenshot({ path: `${dir}/page-side-by-side-dark.png` })
  await control(page, 'theme', 'light').click()
})

// ── 概览整页几何与边界夹具（任务 28）：三行最小高 388/388/444px、默认完整显示 5 条、
// 页面单滚动条（列表无二级滚动条）、无整页横向溢出、堆叠态统计在上列表在下、
// 快速切换竞态（冻结不闪空 + 迟到的过时响应作废）、任务弹窗连线端点对齐、
// 浮层挂裁剪容器外与焦点恢复；截图落 .forge/tmp/m2-evidence/28/ ──
const PAGE_SPEC_BLOCK = "[data-dswf-block-kind='spec']"
const PAGE_SPEC_ROWS = `${PAGE_SPEC_BLOCK} [data-dswf-spec-item]`
const EVIDENCE_DIR_28 = '.forge/tmp/m2-evidence/28'
const PROJECT_A = 'fixture-project'
const PROJECT_B = 'fixture-project-b'
const PROJECT_A_SLUG = 'forge-workbench-panorama'
const PROJECT_B_SLUG = 'race-b-spec-1'

const pageSpecRow = (slug: string): string => `[data-dswf-spec-item='${slug}']`

test('概览几何：三行最小高 388/388/444px、默认完整显示 5 条、页面单滚动条、无横向溢出', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator(FRAME)).toHaveAttribute(
    'data-dswf-arrange',
    'side-by-side',
  )
  await expect(page.locator(PAGE_SPEC_ROWS)).toHaveCount(5)

  const geo = await page.evaluate(() => {
    const kindInfo = (kind: string) => {
      const el = document.querySelector(`[data-dswf-block-kind='${kind}']`)
      if (!(el instanceof HTMLElement)) return null
      return {
        minHeight: getComputedStyle(el).minHeight,
        height: el.getBoundingClientRect().height,
      }
    }
    const body = document.querySelector(
      "[data-dswf-block-kind='spec'] .dswf-wb-block-body",
    )
    const scroller = document.querySelector('.dswf-wb-scroll')
    const scrollers: string[] = []
    if (scroller instanceof HTMLElement) {
      const all: Element[] = [scroller, ...scroller.querySelectorAll('*')]
      for (const el of all) {
        const style = getComputedStyle(el)
        if (
          el instanceof HTMLElement &&
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          el.scrollHeight > el.clientHeight
        ) {
          scrollers.push(
            el === scroller
              ? 'page'
              : (el.getAttribute('data-dswf-spec') ??
                  el.getAttribute('data-dswf-bug-list') ??
                  el.className),
          )
        }
      }
    }
    return {
      roadmap: kindInfo('roadmap'),
      specs: kindInfo('spec'),
      attention: kindInfo('attention'),
      bugs: kindInfo('bugs'),
      specBody:
        body instanceof HTMLElement
          ? { clientH: body.clientHeight, scrollH: body.scrollHeight }
          : null,
      pageScrolls:
        scroller instanceof HTMLElement
          ? scroller.scrollHeight > scroller.clientHeight
          : false,
      scrollers,
    }
  })
  if (
    geo.roadmap === null ||
    geo.specs === null ||
    geo.attention === null ||
    geo.bugs === null ||
    geo.specBody === null
  ) {
    throw new Error('概览几何取样失败（块锚缺失）')
  }
  for (const [name, info] of [
    ['roadmap', geo.roadmap],
    ['spec', geo.specs],
    ['attention', geo.attention],
  ] as const) {
    expect(
      info.minHeight,
      `${name} 行最小高应解析为 388px（实测 ${info.minHeight}）`,
    ).toBe('388px')
    expect(
      info.height,
      `${name} 行实高 ${info.height}px 应不小于最小高 388px`,
    ).toBeGreaterThanOrEqual(388)
  }
  expect(
    geo.bugs.minHeight,
    `bugs 行最小高应解析为 444px（实测 ${geo.bugs.minHeight}）`,
  ).toBe('444px')
  expect(
    geo.bugs.height,
    `bugs 行实高 ${geo.bugs.height}px 应不小于最小高 444px`,
  ).toBeGreaterThanOrEqual(444)

  // 默认完整显示 5 条：5 行 Spec 全部落在列表可视带内、列表无内部滚动
  expect(
    geo.specBody.scrollH,
    `Spec 列表内容高 ${geo.specBody.scrollH} 应不超出可视高 ${geo.specBody.clientH}（5 条完整显示）`,
  ).toBeLessThanOrEqual(geo.specBody.clientH)
  const rowBounds = await page.evaluate((rootSel) => {
    const list = document.querySelector(`${rootSel} .dswf-wb-block-body`)
    return [
      ...document.querySelectorAll(`${rootSel} [data-dswf-spec-item]`),
    ].map((row) => {
      const a = list?.getBoundingClientRect()
      const b = row.getBoundingClientRect()
      return {
        top: b.top,
        bottom: b.bottom,
        listTop: a?.top,
        listBottom: a?.bottom,
      }
    })
  }, PAGE_SPEC_BLOCK)
  expect(
    rowBounds.filter(
      (bounds) =>
        bounds.listTop === undefined ||
        bounds.listBottom === undefined ||
        bounds.top < bounds.listTop - 1 ||
        bounds.bottom > bounds.listBottom + 1,
    ),
    '5 条 Spec 行应全部完整落在列表可视带内',
  ).toEqual([])

  // 单滚动条：页面级滚动承载（主区滚容器滚动），块内无第二级纵向滚动条
  expect(
    geo.pageScrolls,
    '主区滚容器应承载页面级纵向滚动（内容超出视口）',
  ).toBe(true)
  expect(
    geo.scrollers,
    `纵向滚动容器应恰为主区滚容器一个（实测 ${JSON.stringify(geo.scrollers)}）`,
  ).toEqual(['page'])

  await assertNoHorizontalOverflow(page)
})

test('堆叠态（<900）：四块纵向堆叠、缺陷块统计在上列表在下、无横向溢出', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'width', '788').click()
  await expect(page.locator(FRAME)).toHaveAttribute(
    'data-dswf-arrange',
    'stacked',
  )
  const geo = await page.evaluate(() => {
    const rectOf = (sel: string) => {
      const el = document.querySelector(sel)
      return el?.getBoundingClientRect()
    }
    const kinds = [...document.querySelectorAll('[data-dswf-block-kind]')].map(
      (el) => el.getAttribute('data-dswf-block-kind') ?? '',
    )
    const stats = rectOf("[data-dswf-block-kind='bugs'] [data-dswf-bug-stats]")
    const list = rectOf("[data-dswf-block-kind='bugs'] [data-dswf-bug-list]")
    return {
      kinds,
      stats,
      list,
    }
  })
  expect(
    geo.kinds,
    '四块纵向堆叠次序应为 roadmap → spec → attention → bugs',
  ).toEqual(['roadmap', 'spec', 'attention', 'bugs'])
  if (geo.stats === undefined || geo.list === undefined) {
    throw new Error('堆叠态缺陷块取样失败')
  }
  expect(
    geo.stats.top < geo.list.top,
    `堆叠态统计栏顶 ${geo.stats.top} 应在列表顶 ${geo.list.top} 之上`,
  ).toBe(true)
  expect(
    geo.stats.bottom <= geo.list.top + 1,
    `统计栏底 ${geo.stats.bottom} 不应与列表顶 ${geo.list.top} 重叠`,
  ).toBe(true)
  expect(
    Math.abs(geo.stats.left - geo.list.left) < 1 &&
      Math.abs(geo.stats.width - geo.list.width) < 1,
    '堆叠态统计栏与列表应同宽同左（单列上下排列）',
  ).toBe(true)
  await assertNoHorizontalOverflow(page)
  await control(page, 'width', '1440').click()
})

test('快速切换竞态：块级加载覆盖层在切换期间出现（冻结提示守卫，缺陷 a5cc33d3 在场即红）', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator(PAGE_SPEC_ROWS).first()).toBeVisible()
  await expect(
    page.locator(`${PAGE_SPEC_BLOCK} [data-dswf-block-loading]`),
  ).toHaveCount(0)

  // 切到慢项目 B：600ms 读面期间，Spec 列表应显块级加载覆盖层（中间态冻结既有展示面经覆盖层提示）
  await control(page, 'project', PROJECT_B).click()
  await expect(
    page.locator(`${PAGE_SPEC_BLOCK} [data-dswf-block-loading]`),
  ).toBeVisible()
})

test('快速切换竞态：切换期间既有展示面冻结不闪空；回切后迟到的过时响应被作废', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator(PAGE_SPEC_ROWS).first()).toBeVisible()

  // B 读面延迟 600ms：点 B 后立即回点 A（A 60ms 先结算），B 的迟到响应晚于 A 结算
  await control(page, 'project', PROJECT_B).click()
  await control(page, 'project', PROJECT_A).click()

  // 切换 pending 期间既有展示面冻结：A 行全程在场（不闪空）、B 行不出现
  await expect(page.locator(pageSpecRow(PROJECT_A_SLUG)).first()).toBeVisible()
  await expect(page.locator(pageSpecRow(PROJECT_B_SLUG))).toHaveCount(0)

  // A 结算且 B 迟到响应（600ms）被作废后：展示面保持 A 数据 5 条
  await page.waitForTimeout(900)
  await expect(
    page.locator(`${PAGE_SPEC_BLOCK} [data-dswf-block-loading]`),
  ).toHaveCount(0)
  await expect(page.locator(pageSpecRow(PROJECT_B_SLUG))).toHaveCount(0)
  await expect(page.locator(pageSpecRow(PROJECT_A_SLUG))).toBeVisible()
  await expect(page.locator(PAGE_SPEC_ROWS)).toHaveCount(5)
})

test('任务弹窗连线端点对齐：每条连线起点贴 AC 行锚、终点贴任务行锚（弹窗变体）', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'task-modal').click()
  await page.locator('[data-dswf-task-modal-open]').click()
  await expect(page.locator(DIALOGS)).toHaveCount(1)

  const geo = await page.evaluate(() => {
    const container = document.querySelector(
      ".dswf-ovl [data-dswf-acw-variant='modal']",
    )
    if (!(container instanceof HTMLElement)) return null
    const c = container.getBoundingClientRect()
    const centerOf = (el: Element) => {
      const r = el.getBoundingClientRect()
      return {
        x: r.left - c.left + r.width / 2,
        y: r.top - c.top + r.height / 2,
      }
    }
    // 连线端点贴锚缘而非圆心（原型 L2817-2818）：起点 = AC 锚右缘、终点 = 任务锚左缘
    const rightEdgeOf = (el: Element) => {
      const r = el.getBoundingClientRect()
      return { x: r.right - c.left, y: centerOf(el).y }
    }
    const leftEdgeOf = (el: Element) => {
      const r = el.getBoundingClientRect()
      return { x: r.left - c.left, y: centerOf(el).y }
    }
    const acs = [
      ...container.querySelectorAll('[data-dswf-acw-ac] .dswf-acw-anchor'),
    ].map(rightEdgeOf)
    const tasks = [
      ...container.querySelectorAll(
        '[data-dswf-acw-task] .dswf-acw-task-main .dswf-acw-anchor',
      ),
    ].map(leftEdgeOf)
    const wires = [...container.querySelectorAll('.dswf-acw-wires path')].map(
      (path) => {
        const segs = (path.getAttribute('d') ?? '')
          .trim()
          .split(/[\s,]+/)
          .map(Number.parseFloat)
        return {
          sx: segs[1] ?? Number.NaN,
          sy: segs[2] ?? Number.NaN,
          ex: segs[segs.length - 2] ?? Number.NaN,
          ey: segs[segs.length - 1] ?? Number.NaN,
        }
      },
    )
    return { acCount: acs.length, taskCount: tasks.length, acs, tasks, wires }
  })
  if (geo === null) throw new Error('弹窗连线取样失败（容器锚缺失）')
  expect(
    geo.wires.length,
    `弹窗内应有 3 条 AC 连线（实测 ${geo.wires.length}）`,
  ).toBe(3)
  expect(geo.acCount, 'AC 行锚应齐备').toBeGreaterThan(0)
  expect(geo.taskCount, '任务行锚应齐备').toBeGreaterThan(0)
  for (const [index, wire] of geo.wires.entries()) {
    const nearAc = geo.acs.some(
      (anchor) =>
        Math.abs(anchor.x - wire.sx) <= 1.5 &&
        Math.abs(anchor.y - wire.sy) <= 1.5,
    )
    const nearTask = geo.tasks.some(
      (anchor) =>
        Math.abs(anchor.x - wire.ex) <= 1.5 &&
        Math.abs(anchor.y - wire.ey) <= 1.5,
    )
    expect(
      nearAc,
      `连线 ${index} 起点 (${wire.sx}, ${wire.sy}) 应对齐某条 AC 行锚（容差 1.5px）`,
    ).toBe(true)
    expect(
      nearTask,
      `连线 ${index} 终点 (${wire.ex}, ${wire.ey}) 应对齐某条任务行锚（容差 1.5px）`,
    ).toBe(true)
  }

  await page.keyboard.press('Escape')
  await expect(page.locator(DIALOGS)).toHaveCount(0)
})

test('浮层挂裁剪容器外：弹窗不在主区滚动容器内、滚动深处打开仍完整可见、Esc 关闭焦点回触发钮', async ({
  page,
}) => {
  await page.goto('/')
  await control(page, 'blocks', 'task-modal').click()
  const trigger = page.locator('[data-dswf-task-modal-open]')

  // 主区滚容器滚到深处：触发元素可能滚出可视带，经 preventScroll 聚焦 + 派发点击打开
  await page.locator('.dswf-wb-scroll').evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await trigger.evaluate((el) => {
    el.focus({ preventScroll: true })
  })
  await trigger.dispatchEvent('click')
  await expect(page.locator(DIALOGS)).toHaveCount(1)

  const info = await page.evaluate(() => {
    const dialog = document.querySelector("[role='dialog'][aria-modal='true']")
    if (!(dialog instanceof Element)) return null
    const r = dialog.getBoundingClientRect()
    return {
      insideScroll: dialog.closest('.dswf-wb-scroll') !== null,
      fullyVisible:
        r.top >= 0 &&
        r.left >= 0 &&
        r.right <= window.innerWidth &&
        r.bottom <= window.innerHeight,
      width: r.width,
    }
  })
  if (info === null) throw new Error('浮层取样失败')
  expect(
    info.insideScroll,
    '弹窗不应挂在主区滚动容器内（裁剪容器外覆盖层宿主承载）',
  ).toBe(false)
  expect(
    info.fullyVisible,
    '主区滚深处打开的弹窗应完整可见（不被滚动容器裁剪）',
  ).toBe(true)
  expect(
    info.width,
    `弹窗卡面宽 ${info.width}px 应 ≤ 1120 上限`,
  ).toBeLessThanOrEqual(1120)

  await page.keyboard.press('Escape')
  await expect(page.locator(DIALOGS)).toHaveCount(0)
  await expect(trigger).toBeFocused()
})

test('概览整页取证截图：并排/堆叠 × 双主题落 .forge/tmp/m2-evidence/28/', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator(PAGE_SPEC_ROWS)).toHaveCount(5)
  await expect(page.locator(FRAME)).toHaveAttribute(
    'data-dswf-arrange',
    'side-by-side',
  )
  await page.screenshot({
    path: `${EVIDENCE_DIR_28}/page-side-by-side-light.png`,
  })
  await control(page, 'theme', 'dark').click()
  await expect(page.locator('body')).toHaveAttribute('data-ds-dark-theme', '')
  await page.screenshot({
    path: `${EVIDENCE_DIR_28}/page-side-by-side-dark.png`,
  })

  await control(page, 'width', '788').click()
  await expect(page.locator(FRAME)).toHaveAttribute(
    'data-dswf-arrange',
    'stacked',
  )
  await page.screenshot({ path: `${EVIDENCE_DIR_28}/page-stacked-dark.png` })

  await control(page, 'theme', 'light').click()
  await control(page, 'width', '1440').click()
})
