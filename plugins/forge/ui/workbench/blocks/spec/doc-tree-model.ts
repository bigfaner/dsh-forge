export interface DocTreeNodeDto {
  readonly name: string
  readonly kind: 'file' | 'dir'
  readonly children?: readonly DocTreeNodeDto[]
  readonly absPath?: string
  readonly dangling?: boolean
  readonly specSlug?: string
}

export interface DocTreeDocsDto {
  readonly root: readonly DocTreeNodeDto[]
  readonly registered: number
  readonly dangling: number
  readonly countLabel: string
}

export interface DocTreeRow {
  readonly key: string
  readonly relPath: string
  readonly depth: number
  readonly node: DocTreeNodeDto
}

export function joinDocPath(parent: string, name: string): string {
  return parent === '' ? name : `${parent}/${name}`
}

export function docDirFileCount(node: DocTreeNodeDto): number {
  let count = 0
  for (const child of node.children ?? []) {
    if (child.kind === 'file') count += 1
    else count += docDirFileCount(child)
  }
  return count
}

export function allDocDirKeys(
  nodes: readonly DocTreeNodeDto[],
  parent = '',
): ReadonlySet<string> {
  const keys = new Set<string>()
  const walk = (level: readonly DocTreeNodeDto[], prefix: string): void => {
    for (const node of level) {
      if (node.kind !== 'dir') continue
      const key = joinDocPath(prefix, node.name)
      keys.add(key)
      walk(node.children ?? [], key)
    }
  }
  walk(nodes, parent)
  return keys
}

export function flattenDocTree(
  nodes: readonly DocTreeNodeDto[],
  expanded: ReadonlySet<string>,
): readonly DocTreeRow[] {
  const rows: DocTreeRow[] = []
  const walk = (
    level: readonly DocTreeNodeDto[],
    prefix: string,
    depth: number,
  ): void => {
    for (const node of level) {
      const relPath = joinDocPath(prefix, node.name)
      rows.push({ key: relPath, relPath, depth, node })
      if (node.kind === 'dir' && expanded.has(relPath))
        walk(node.children ?? [], relPath, depth + 1)
    }
  }
  walk(nodes, '', 0)
  return rows
}

export function toggleDocDirRow(
  expanded: ReadonlySet<string>,
  key: string,
): ReadonlySet<string> {
  const next = new Set(expanded)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return next
}

export function docRowIndentPx(depth: number): number {
  return 14 + depth * 16
}
