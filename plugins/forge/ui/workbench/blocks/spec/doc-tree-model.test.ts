import { describe, expect, it } from 'vitest'
import {
  allDocDirKeys,
  docDirFileCount,
  docRowIndentPx,
  flattenDocTree,
  joinDocPath,
  toggleDocDirRow,
  type DocTreeNodeDto,
} from './doc-tree-model.js'

const TREE: readonly DocTreeNodeDto[] = [
  { name: 'notes.md', kind: 'file', dangling: false },
  {
    name: 'docs',
    kind: 'dir',
    children: [
      { name: 'a.md', kind: 'file', dangling: false },
      { name: 'b.md', kind: 'file', dangling: true },
      {
        name: 'sub',
        kind: 'dir',
        children: [{ name: 'd.md', kind: 'file', dangling: true }],
      },
    ],
  },
]

describe('docRowIndentPx', () => {
  it('缩进 = 14 + 16×层（根级 14px）', () => {
    expect(docRowIndentPx(0)).toBe(14)
    expect(docRowIndentPx(1)).toBe(30)
    expect(docRowIndentPx(2)).toBe(46)
  })
})

describe('joinDocPath', () => {
  it('根级零前缀拼接，深层 / 连接', () => {
    expect(joinDocPath('', 'notes.md')).toBe('notes.md')
    expect(joinDocPath('docs', 'a.md')).toBe('docs/a.md')
  })
})

describe('docDirFileCount', () => {
  it('目录行「N 篇」= 直接子文件数（原型 dir.files.length 同构，含悬空）', () => {
    const docs = TREE[1]!
    expect(docDirFileCount(docs)).toBe(2)
    expect(docDirFileCount(docs.children![2]!)).toBe(1)
    expect(docDirFileCount({ name: 'x', kind: 'file' })).toBe(0)
  })
})

describe('allDocDirKeys', () => {
  it('默认展开态收集全部目录键', () => {
    expect([...allDocDirKeys(TREE)].sort()).toEqual(['docs', 'docs/sub'])
    expect(allDocDirKeys([{ name: 'only.md', kind: 'file' }]).size).toBe(0)
  })
})

describe('flattenDocTree', () => {
  it('全展开：先根后子树、每层文件在前目录在后、深度与相对路径齐备', () => {
    const rows = flattenDocTree(TREE, allDocDirKeys(TREE))
    expect(rows.map((row) => `${row.depth}:${row.relPath}`)).toEqual([
      '0:notes.md',
      '0:docs',
      '1:docs/a.md',
      '1:docs/b.md',
      '1:docs/sub',
      '2:docs/sub/d.md',
    ])
    expect(
      rows.filter((row) => row.depth === 1).map((row) => row.node.kind),
    ).toEqual(['file', 'file', 'dir'])
  })

  it('收起 docs：子树整体不投影，目录行自身保留', () => {
    const expanded = toggleDocDirRow(allDocDirKeys(TREE), 'docs')
    expect(flattenDocTree(TREE, expanded).map((row) => row.relPath)).toEqual([
      'notes.md',
      'docs',
    ])
  })

  it('收起深层目录不影响外层展开', () => {
    const expanded = toggleDocDirRow(allDocDirKeys(TREE), 'docs/sub')
    expect(flattenDocTree(TREE, expanded).map((row) => row.relPath)).toEqual([
      'notes.md',
      'docs',
      'docs/a.md',
      'docs/b.md',
      'docs/sub',
    ])
  })

  it('悬空标记原样透传（不在此层判定）', () => {
    const rows = flattenDocTree(TREE, allDocDirKeys(TREE))
    const dangling = rows.find((row) => row.relPath === 'docs/sub/d.md')
    expect(dangling?.node.dangling).toBe(true)
    const registered = rows.find((row) => row.relPath === 'notes.md')
    expect(registered?.node.dangling).toBe(false)
  })
})

describe('toggleDocDirRow', () => {
  it('展开↔收起往返还原且不改写入参集合', () => {
    const base = allDocDirKeys(TREE)
    const collapsed = toggleDocDirRow(base, 'docs')
    expect(collapsed.has('docs')).toBe(false)
    expect(base.has('docs')).toBe(true)
    const restored = toggleDocDirRow(collapsed, 'docs')
    expect(restored.has('docs')).toBe(true)
    expect(restored).not.toBe(collapsed)
  })
})
