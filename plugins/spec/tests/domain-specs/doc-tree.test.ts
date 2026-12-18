// doc-tree 单测（D11 目录树聚合纯函数——次序/嵌套/计数全分支）。
import { describe, expect, it } from 'vitest'
import { aggregateDocTree } from '../../host/domain/specs/doc-tree.js'

describe('aggregateDocTree（D11 关联文档目录树聚合）', () => {
  it('每层文件在前、子目录在后；组内按名字典序；根级文件不缩进（树根直接挂文件）', () => {
    const tree = aggregateDocTree([
      { relPath: 'specs/beta/spec.md', specSlug: 'beta', exists: true },
      { relPath: 'README.md', specSlug: 'alpha', exists: true },
      { relPath: 'docs/guide.md', specSlug: 'alpha', exists: true },
    ])
    expect(tree.root.map((n) => `${n.kind}:${n.name}`)).toEqual([
      'file:README.md',
      'dir:docs',
      'dir:specs',
    ])
    const specs = tree.root.find((n) => n.name === 'specs')!
    expect(specs.children!.map((n) => `${n.kind}:${n.name}`)).toEqual([
      'dir:beta',
    ])
    expect(
      specs.children![0]!.children!.map((n) => `${n.kind}:${n.name}`),
    ).toEqual(['file:spec.md'])
  })

  it('baseDir 裁根：真实形态路径以 Spec 登记文档所在目录为根——spec.md 落根级不缩进，同级目录/子文档逐层落位，目录外文档不入树', () => {
    const tree = aggregateDocTree(
      [
        {
          relPath: '.forge/specs/demo/spec.md',
          specSlug: 'demo',
          exists: true,
        },
        {
          relPath: '.forge/specs/demo/design/arch.md',
          specSlug: 'demo',
          exists: true,
        },
        {
          relPath: '.forge/specs/demo/design/deep/note.md',
          specSlug: 'demo',
          exists: false,
        },
        { relPath: '.forge/docs/guide.md', specSlug: 'demo', exists: true },
      ],
      '.forge/specs/demo',
    )
    expect(tree.root.map((n) => `${n.kind}:${n.name}`)).toEqual([
      'file:spec.md',
      'dir:design',
    ])
    const design = tree.root.find((n) => n.name === 'design')!
    expect(design.children!.map((n) => `${n.kind}:${n.name}`)).toEqual([
      'file:arch.md',
      'dir:deep',
    ])
    const note = design.children![1]!.children![0]!
    expect(note).toMatchObject({ name: 'note.md', dangling: true })
    expect(tree.registered).toBe(3)
    expect(tree.dangling).toBe(1)
    expect(tree.countLabel).toBe('2 篇在册 · 1 篇悬空')
  })

  it('深层嵌套逐层落位（多段路径共享中间目录不重复建层）', () => {
    const tree = aggregateDocTree([
      { relPath: 'a/b/one.md', specSlug: 'alpha', exists: true },
      { relPath: 'a/b/two.md', specSlug: 'beta', exists: true },
      { relPath: 'a/three.md', specSlug: 'alpha', exists: true },
    ])
    const a = tree.root.find((n) => n.name === 'a')!
    expect(a.children!.map((n) => `${n.kind}:${n.name}`)).toEqual([
      'file:three.md',
      'dir:b',
    ])
    const b = a.children!.find((n) => n.name === 'b')!
    expect(b.children!.map((n) => n.name)).toEqual(['one.md', 'two.md'])
  })

  it('悬空标记与计数：在册 = 全部 - 悬空，countLabel「N 篇在册 · M 篇悬空」', () => {
    const tree = aggregateDocTree([
      { relPath: 'keep.md', specSlug: 'alpha', exists: true },
      { relPath: 'gone.md', specSlug: 'beta', exists: false },
    ])
    expect(tree.registered).toBe(2)
    expect(tree.dangling).toBe(1)
    expect(tree.countLabel).toBe('1 篇在册 · 1 篇悬空')
    expect(tree.root[0]).toMatchObject({
      name: 'gone.md',
      kind: 'file',
      dangling: true,
      specSlug: 'beta',
    })
    expect(tree.root[1]).toMatchObject({ name: 'keep.md', dangling: false })
  })

  it('空清单 → 空树 + 「0 篇在册 · 0 篇悬空」', () => {
    const tree = aggregateDocTree([])
    expect(tree.root).toEqual([])
    expect(tree.countLabel).toBe('0 篇在册 · 0 篇悬空')
  })

  it("首尾分隔符与空段防形态（'/gone.md' 与 'gone.md' 同层落位）", () => {
    const tree = aggregateDocTree([
      { relPath: '/gone.md', specSlug: 'alpha', exists: true },
    ])
    expect(tree.root.map((n) => n.name)).toEqual(['gone.md'])
  })
})
