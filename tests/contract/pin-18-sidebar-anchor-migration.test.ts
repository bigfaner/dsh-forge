// pin-18：左栏影子锚迁移静态守卫（spec e2e-sidebar-anchor-migration）。
// G1 静态半：anchors.ts 官方锚清单成文 + 旧分区锚零残留 + 纯常量面。
// （原 G2-2 过渡态守卫——SKIP_NOTE 消费面 23 文件 + skip 行位置——已随退役提交
// （e2e-sidebar-anchor-migration 2.2 撤跳过）同批撤销：skip 已全撤，两常量已删。）
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(import.meta.dirname, '..', '..')
const ANCHORS = join(ROOT, 'e2e', 'support', 'anchors.ts')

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
      expect(anchorsSource, `旧锚常量 ${name} 应已删/改指`).not.toMatch(
        new RegExp(`\\b${name}\\b`),
      )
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
