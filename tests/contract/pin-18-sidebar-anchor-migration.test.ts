// pin-18：左栏影子锚迁移过渡态守卫（spec e2e-sidebar-anchor-migration）。
// G1-1/G1-2 静态半：anchors.ts 官方锚清单成文 + 旧分区锚零残留 + 纯常量面。
// G2-2 过渡态守卫：SIDEBAR_SHADOW_SKIP_NOTE 消费面 == 23 spec 文件（集合精确相等），
// 且每文件 skip 行位于最后一个 import 之后、首个 test/describe 之前；
// createSharedLaunchFixture 文件另须位于夹具解构行之后（TDZ 防护）。
// 少一个或多一个即红；退役提交（Goal 2 收口）同批删除两常量并撤本守卫的过渡态断言组。
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(import.meta.dirname, '..', '..')
const ANCHORS = join(ROOT, 'e2e', 'support', 'anchors.ts')
const SPECS_DIR = join(ROOT, 'e2e', 'specs')

/** 递归收集 .spec.ts 文件（e2e/specs/**） */
function collectSpecFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...collectSpecFiles(full))
    else if (name.endsWith('.spec.ts')) out.push(full)
  }
  return out
}

/** spec.md G2-1 清单 23 文件（相对 e2e/specs/ 的正斜杠路径） */
const EXPECTED_23 = [
  'bug-hero-project-switch-send.spec.ts',
  'blitz/input-history-plugin.spec.ts',
  'blitz/super-composer-walkthrough.spec.ts',
  'flywheel.spec.ts',
  'loop-event-delivery-walk-112.spec.ts',
  'loop-event-delivery-panel-walkthrough.spec.ts',
  'loop-msg-consol-walk14.spec.ts',
  'remote-approval-journey.spec.ts',
  'p1mvp/knowledge-recall-flywheel.spec.ts',
  'm2/workspace-registration-derived-path.spec.ts',
  'm3/dogfood-sc-m3-replay.spec.ts',
  'p1mvp/session-workbench-replay.spec.ts',
  'm3/bug-quick-add-single-effect.spec.ts',
  'p1mvp/project-registration.spec.ts',
  'p1mvp/project-registration-compensation.spec.ts',
  'p1mvp/session-workbench.spec.ts',
  'm2/sc6-session-links.spec.ts',
  'worktree-mandatory-bind-1-27.spec.ts',
  'm3/sc1-hero-projection.spec.ts',
  'smoke-skeleton.spec.ts',
  'worktree-hero-chip.spec.ts',
  'worktree-pure-selection-1-29.spec.ts',
  'worktree-row-interlude.spec.ts',
]

const anchorsSource = readFileSync(ANCHORS, 'utf8')

describe('G1 静态半：anchors.ts 官方锚单源（左栏影子退役后形态）', () => {
  it('anchors.ts 零产品左栏影子锚字面量（sidebar/project/session 分区锚全族）', () => {
    expect(anchorsSource).not.toMatch(/data-dswf-sidebar/)
    expect(anchorsSource).not.toMatch(/data-dswf-project/)
    expect(anchorsSource).not.toMatch(/data-dswf-session/)
    expect(anchorsSource).not.toMatch(/data-dswf-rail-project/)
    expect(anchorsSource).not.toMatch(/data-dswf-flatlist/)
    expect(anchorsSource).not.toMatch(/data-dswf-view-menu/)
  })

  it('11 个旧锚常量名零残留（改指官方锚或删除——SIDEBAR_SKELETON 零消费方直删）', () => {
    for (const name of [
      'sidebarOf',
      'SIDEBAR_ANY',
      'SIDEBAR_SKELETON',
      'projectRowOf',
      'PROJECT_ROW_ANY',
      'projectActionOf',
      'sessionRowOf',
      'SESSION_ROW_ANY',
      'RAIL_PROJECT_ANY',
      'SIDEBAR_FLATLIST',
      'RENAME_INPUT',
    ]) {
      expect(anchorsSource, `旧锚常量 ${name} 应已删/改指`).not.toMatch(new RegExp(`\\b${name}\\b`))
    }
  })

  it('纯常量面：零 import 语句', () => {
    expect(anchorsSource).not.toMatch(/^import\s/m)
  })

  it('官方锚增补在场：role=tree 组合锚 + aria-selected 选中态锚 + 复用既有树行锚', () => {
    expect(anchorsSource).toMatch(/export const WORKSPACE_TREE =/)
    expect(anchorsSource).toMatch(/aria-selected/)
    expect(anchorsSource).toMatch(/export const WORKSPACE_TREE_ITEM =/)
    expect(anchorsSource).toMatch(/export const SESSION_TREE_ROW =/)
    expect(anchorsSource).toMatch(/export const SIDEBAR_VIEW_OPTIONS_BUTTON =/)
  })

  it('G1-1 官方锚清单注释块成文（7 项：项目行/会话行/行内新建会话/选中态/分组视图/wide-rail 边界 + 脆弱级与取证来源）', () => {
    for (const marker of [
      '官方 WorkspaceBrowser 锚清单',
      '项目行',
      '会话行',
      '行内新建会话',
      '选中态',
      '分组视图',
      'wide-rail 边界',
      '脆弱级',
      '取证',
    ]) {
      expect(anchorsSource, `清单条目「${marker}」缺席`).toContain(marker)
    }
  })
})

describe('G2-2 过渡态守卫：SKIP_NOTE 消费面 23 文件 + skip 行位置（退役提交同批撤）', () => {
  const specFiles = collectSpecFiles(SPECS_DIR)
  const consumers = specFiles.filter((f) => readFileSync(f, 'utf8').includes('SIDEBAR_SHADOW_SKIP_NOTE'))
  const rel = (f: string) => f.slice(SPECS_DIR.length + 1).replaceAll('\\', '/')

  it('消费面 spec 文件数 == 23 且集合精确相等（少一个或多一个即红）', () => {
    const actual = new Set(consumers.map(rel))
    const expected = new Set(EXPECTED_23)
    const missing = [...expected].filter((x) => !actual.has(x))
    const extra = [...actual].filter((x) => !expected.has(x))
    expect(missing, `缺消费面文件：${missing.join(', ')}`).toEqual([])
    expect(extra, `多出的消费面文件：${extra.join(', ')}`).toEqual([])
    expect(consumers.length).toBe(23)
  })

  it('每文件恰一条 test.skip( 两常量，位于最后一个 import 之后、首个 test/describe 调用之前', () => {
    for (const file of consumers) {
      const src = readFileSync(file, 'utf8')
      const lines = src.split('\n')
      const skipLines = lines
        .map((text, i) => ({ text: text.trim(), no: i + 1 }))
        .filter((l) => l.text.startsWith('test.skip(') && l.text.includes('SIDEBAR_SHADOW_SKIP_NOTE'))
      expect(skipLines, `${rel(file)}：test.skip 行数`).toHaveLength(1)
      const skipNo = skipLines[0]!.no
      const importNos = lines
        .map((text, i) => ({ text: text.trim(), no: i + 1 }))
        .filter((l) => l.text.startsWith('import '))
        .map((l) => l.no)
      const firstCall = lines
        .map((text, i) => ({ text: text.trim(), no: i + 1 }))
        .filter((l) => /^\s*(test|describe)\./.test(l.text) && !l.text.startsWith('test.skip('))
        .map((l) => l.no)
      expect(importNos.length, `${rel(file)}：import 缺席？`).toBeGreaterThan(0)
      expect(skipNo, `${rel(file)}：skip 行须在最后一个 import 之后`).toBeGreaterThan(Math.max(...importNos))
      expect(firstCall.length, `${rel(file)}：无 test/describe 调用`).toBeGreaterThan(0)
      expect(skipNo, `${rel(file)}：skip 行须在首个 test/describe 之前`).toBeLessThan(Math.min(...firstCall))
      const skipText = skipLines[0]!.text
      expect(skipText, `${rel(file)}：skip 条件应为 SIDEBAR_SHADOW_RETIRED`).toContain('SIDEBAR_SHADOW_RETIRED')
    }
  })

  it('5 个 shared-launch 文件：skip 行位于 createSharedLaunchFixture 解构之后（TDZ 防护）', () => {
    const sharedLaunch = consumers.filter((f) => readFileSync(f, 'utf8').includes('createSharedLaunchFixture'))
    expect(sharedLaunch.length, 'shared-launch 识别封闭集漂移').toBe(5)
    for (const file of sharedLaunch) {
      const lines = readFileSync(file, 'utf8').split('\n')
      const fixtureNo = lines.findIndex((text) => text.includes('const { test } = createSharedLaunchFixture(')) + 1
      const skipNo = lines.findIndex((text) => text.trim().startsWith('test.skip(')) + 1
      expect(fixtureNo, `${rel(file)}：夹具解构行缺席`).toBeGreaterThan(0)
      expect(skipNo, `${rel(file)}：skip 行须在夹具解构之后（TDZ）`).toBeGreaterThan(fixtureNo)
    }
  })
})
