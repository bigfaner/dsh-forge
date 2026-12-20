// Spec 关联文档按相对路径聚合目录树纯函数（D11 读面出参单源）——每层文件在前、子目录
// 在后、组内按名字典序；悬空态与 file 节点 absPath（宿主在项目根解析）由调用方传入。
// 结构以 lib/api 同名契约为基（extends 在编译期钉住逐字段同形）；递归边必须留在本包声明——
// typert generator 要求 @Remote 出参里的递归类型归因到本 face 的源码，直接引用 lib 的递归类型
// 会在生成期报「not owned by this face」使打包中断。
import type {
  SpecDocTreeNode,
  SpecDocTreeDto,
} from '@dsh-forge/lib-api/dto/spec-remote'

export interface DocTreeNode extends SpecDocTreeNode {
  readonly children?: readonly DocTreeNode[]
}

export interface DocTreeAggregate extends SpecDocTreeDto {
  readonly root: readonly DocTreeNode[]
}

export interface DocTreeEntry {
  readonly relPath: string
  readonly absPath: string
  readonly specSlug: string
  readonly exists: boolean
}

interface DirLevel {
  readonly dirs: Map<string, DirLevel>
  readonly files: Map<string, DocTreeNode>
}

export function aggregateDocTree(
  entries: readonly DocTreeEntry[],
  baseDir?: string,
): DocTreeAggregate {
  const scoped =
    baseDir === undefined
      ? entries
      : entries.flatMap((entry) => {
          const prefix = `${baseDir}/`
          if (!entry.relPath.startsWith(prefix)) return []
          return [{ ...entry, relPath: entry.relPath.slice(prefix.length) }]
        })
  const root: DirLevel = { dirs: new Map(), files: new Map() }
  let dangling = 0
  for (const entry of scoped) {
    const segments = entry.relPath.split('/').filter((s) => s !== '')
    if (segments.length === 0) continue
    const leaf: DocTreeNode = {
      name: segments[segments.length - 1]!,
      kind: 'file',
      absPath: entry.absPath,
      dangling: !entry.exists,
      specSlug: entry.specSlug,
    }
    if (!entry.exists) dangling += 1
    let level = root
    for (let i = 0; i < segments.length - 1; i += 1) {
      const name = segments[i]!
      const existing = level.dirs.get(name)
      if (existing !== undefined) {
        level = existing
        continue
      }
      const dir: DirLevel = { dirs: new Map(), files: new Map() }
      level.dirs.set(name, dir)
      level = dir
    }
    if (!level.files.has(leaf.name)) level.files.set(leaf.name, leaf)
  }
  const build = (level: DirLevel): DocTreeNode[] => {
    const dirNodes = [...level.dirs.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(
        ([name, child]): DocTreeNode => ({
          name,
          kind: 'dir',
          children: build(child),
        }),
      )
    const fileNodes = [...level.files.values()].sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    )
    return [...fileNodes, ...dirNodes]
  }
  const registered = scoped.length
  return {
    root: build(root),
    registered,
    dangling,
    countLabel: `${registered - dangling} 篇在册 · ${dangling} 篇悬空`,
  }
}

export function docTreeBaseDirOf(relPath: string): string | undefined {
  const cut = relPath.lastIndexOf('/')
  return cut <= 0 ? undefined : relPath.slice(0, cut)
}
