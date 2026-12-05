// workspace-menu 辅助单测（vitest 项目 e2e-support）：①选择器构造纯函数半——菜单项
// 按文字定位（官方项零 data 锚）不注入标记元素；②交互半 Page 桩承载——右键 button:'right'
// 直达行、菜单/菜单项 locator 按选择器分流、点击落点逐项记账（同文字不误点他项）。
// expect 以桩承载（vi.mock '@playwright/test'——断言调用面记账，不跑真 Playwright）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Locator, Page } from '@playwright/test'

const expectCalls: Array<{ actual: unknown; message?: string; method: string }> = []

vi.mock('@playwright/test', () => ({
  expect: (actual: unknown, message?: string) => ({
    toBeVisible: (_opts?: unknown) => {
      expectCalls.push({ actual, message, method: 'toBeVisible' })
      return Promise.resolve(undefined)
    },
    toBeHidden: (_opts?: unknown) => {
      expectCalls.push({ actual, message, method: 'toBeHidden' })
      return Promise.resolve(undefined)
    },
  }),
}))

import {
  CONTEXT_MENU,
  CONTEXT_MENU_ITEM,
  clickWorkspaceMenuItem,
  closeWorkspaceContextMenu,
  openProjectOverviewViaMenu,
  openWorkspaceContextMenu,
  workspaceMenuItemSelector,
} from './workspace-menu.js'

/** stub locator：选择器与操作记账（filter/first 直通；click 记 opts） */
function stubLocator(tag: string, clicks: string[] = []): Locator {
  const loc = {
    __tag: tag,
    filter: vi.fn(({ hasText }: { hasText: string }) => {
      clicks.push(`filter(${tag}):${hasText}`)
      return loc
    }),
    first: vi.fn(() => loc),
    click: vi.fn((opts?: { button?: string }) => {
      clicks.push(`click(${tag}):${opts?.button ?? 'left'}`)
      return Promise.resolve(undefined)
    }),
  }
  return loc as unknown as Locator
}

/** stub page：locator 按选择器分流——[role="menu"] 容器与菜单项各自持桩；行桩共享记账序 */
function stubPage() {
  const clicks: string[] = []
  const menu = stubLocator('menu', clicks)
  const item = stubLocator('item', clicks)
  const row = stubLocator('row', clicks)
  const page = {
    locator: vi.fn((selector: string) => (selector === CONTEXT_MENU ? menu : item)),
    keyboard: { press: vi.fn((key: string) => clicks.push(`key:${key}`)) },
  } as unknown as Page
  return { page, clicks, menu, item, row }
}

beforeEach(() => {
  expectCalls.length = 0
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('workspaceMenuItemSelector', () => {
  it('纯函数半：base = 官方 role=menu 菜单项锚，hasText = 菜单文字（零 data 锚注入面）', () => {
    expect(workspaceMenuItemSelector('打开项目概览')).toEqual({
      base: '[role="menu"] button[role="menuitem"]',
      hasText: '打开项目概览',
    })
    expect(CONTEXT_MENU).toBe('[role="menu"]')
    expect(CONTEXT_MENU_ITEM).toBe('[role="menu"] button[role="menuitem"]')
  })
})

describe('openWorkspaceContextMenu', () => {
  it('交互半：行右键（button right）→ 等 [role="menu"] 可见 → 返回菜单 locator', async () => {
    const { page, menu, row } = stubPage()
    const returned = await openWorkspaceContextMenu(page, row)
    expect(row.click).toHaveBeenCalledWith({ button: 'right' })
    expect(page.locator).toHaveBeenCalledWith('[role="menu"]')
    expect(returned).toBe(menu.first())
    const visible = expectCalls.filter((c) => c.method === 'toBeVisible')
    expect(visible).toHaveLength(1)
    expect(visible[0]?.message).toContain('官方上下文菜单开')
  })
})

describe('clickWorkspaceMenuItem', () => {
  it('交互半：菜单项按文字 filter + first 点击（不注入标记、不点他项）→ 等菜单退场', async () => {
    const { page, clicks } = stubPage()
    await clickWorkspaceMenuItem(page, '打开项目概览')
    expect(clicks).toContain('filter(item):打开项目概览')
    const itemClicks = clicks.filter((c) => c.startsWith('click(item)'))
    expect(itemClicks).toEqual(['click(item):left'])
    const hidden = expectCalls.filter((c) => c.method === 'toBeHidden')
    expect(hidden.some((c) => c.message?.includes('菜单项点击后官方菜单收起'))).toBe(true)
  })
})

describe('closeWorkspaceContextMenu', () => {
  it('交互半：Escape 清场 → 菜单退场核验（负向断言前置）', async () => {
    const { page, clicks } = stubPage()
    await closeWorkspaceContextMenu(page)
    expect(clicks).toContain('key:Escape')
    const hidden = expectCalls.filter((c) => c.method === 'toBeHidden')
    expect(hidden).toHaveLength(1)
    expect(hidden[0]?.message).toContain('Escape 后官方菜单收起')
  })
})

describe('openProjectOverviewViaMenu', () => {
  it('组合触发：右键 + 点「打开项目概览」+ 菜单收起（行为断言留 spec 侧后效锚）', async () => {
    const { page, clicks, row } = stubPage()
    await openProjectOverviewViaMenu(page, row)
    expect(clicks).toContain('click(row):right')
    expect(clicks).toContain('filter(item):打开项目概览')
    expect(clicks).toContain('click(item):left')
    expect(expectCalls.some((c) => c.method === 'toBeVisible')).toBe(true)
    expect(expectCalls.some((c) => c.message?.includes('菜单项点击后官方菜单收起'))).toBe(true)
  })

  it('组合触发（单点项径）：同文字多候选取 first——组合面恒单次 item click', async () => {
    const { page, clicks, row } = stubPage()
    await openProjectOverviewViaMenu(page, row, '打开项目概览')
    expect(clicks.filter((c) => c.startsWith('click(item)'))).toHaveLength(1)
  })
})
