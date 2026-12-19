import { useState } from 'react'
import type { ReactNode } from 'react'
import { IconChevronDownOutlineMedium } from '../../atomic/icons.js'
import {
  docDirFileCount,
  docRowIndentPx,
  allDocDirKeys,
  flattenDocTree,
  toggleDocDirRow,
  type DocTreeDocsDto,
  type DocTreeRow,
} from './doc-tree-model.js'

const STROKE = '0.5px solid'

const DOC_TREE_CSS = `
/* 自含面板：卡头（blk-h 同刻度：13px/500 + 计数 11px 靠右 + 底边线）+ 树行滚动区（原型 L160-162、L728） */
.dswf-wb .dswf-dt { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
.dswf-wb .dswf-dt-h { flex: none; display: flex; align-items: center; gap: var(--dsw-radius-xs); min-height: 36px; box-sizing: border-box; padding: 3px 14px; border-bottom: ${STROKE} var(--dsw-alias-border-l2); font: var(--dsw-font-xs-13); font-weight: 500; color: var(--dsw-alias-label-primary); }
.dswf-wb .dswf-dt-h [data-dswf-doc-tree-count] { margin-left: auto; font: var(--dsw-font-xxxs-11); font-weight: 400; color: var(--dsw-alias-label-caption); }
.dswf-wb .dswf-dt-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding-bottom: 4px; }
/* 树行：行高 32px、行间零分隔线、行内件距 6px（原型 L401）；缩进经行内 padding-left 承载 */
.dswf-wb .dswf-dt-row { display: flex; align-items: center; gap: 6px; width: 100%; height: 32px; box-sizing: border-box; padding: 0 14px; border: none; background: transparent; font: var(--dsw-font-xs-13); font-weight: 500; color: var(--dsw-alias-label-primary); text-align: left; cursor: pointer; }
.dswf-wb .dswf-dt-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dswf-wb .dswf-dt-row:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: -2px; }
.dswf-wb .dswf-dt-name { flex: none; max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dswf-wb .dswf-dt-spacer { flex: 1 1 auto; min-width: 0; }
.dswf-wb .dswf-dt-name.is-dir { color: var(--dsw-alias-label-secondary); }
.dswf-wb .dswf-dt-name.is-dangling { color: var(--dsw-alias-state-error-primary); }
/* 目录行右端：计数在图标左（原型 L2672-2673；chev 12px、10px 字形 L407/L411） */
.dswf-wb .dswf-dt-count { flex: none; margin-left: auto; font: var(--dsw-font-xxxs-11); font-weight: 400; color: var(--dsw-alias-label-tertiary); }
.dswf-wb .dswf-dt-caret { flex: none; width: 12px; height: 12px; color: var(--dsw-alias-label-caption); transition: transform 0.15s ease; }
.dswf-wb .dswf-dt-row[aria-expanded='false'] .dswf-dt-caret { transform: rotate(-90deg); }
/* 同级无目录的文件行保留箭头占位保证名称对齐（原型 L2662） */
.dswf-wb .dswf-dt-caret-ph { flex: none; width: 12px; height: 12px; }
/* 悬空：琥珀描边胶囊（原型 chip.dangling L413） */
.dswf-wb .dswf-dt-chip { flex: none; padding: 0 6px; border: ${STROKE} var(--dsw-alias-state-warn-primary); border-radius: 999px; font-size: var(--dsw-font-xxxs-11-font-size); line-height: 16px; font-weight: 400; color: var(--dsw-alias-state-warn-primary); }
`

export function ensureDocTreeStyles(): void {
  if (typeof document === 'undefined') return
  if (document.querySelector('style[data-dswf-forge-doc-tree]') !== null) return
  const style = document.createElement('style')
  style.setAttribute('data-dswf-forge-doc-tree', '')
  style.textContent = DOC_TREE_CSS
  document.head.append(style)
}

function DirRow(props: {
  readonly row: DocTreeRow
  readonly expanded: boolean
  readonly onToggle: (key: string) => void
}): ReactNode {
  return (
    <button
      type="button"
      className="dswf-dt-row"
      style={{ paddingLeft: docRowIndentPx(props.row.depth) }}
      data-dswf-doc-row={props.row.relPath}
      data-dswf-doc-kind="dir"
      aria-expanded={props.expanded ? 'true' : 'false'}
      onClick={() => props.onToggle(props.row.key)}
    >
      <span className="dswf-dt-name is-dir">{props.row.node.name}/</span>
      <span className="dswf-dt-spacer" />
      <span className="dswf-dt-count">
        {docDirFileCount(props.row.node)} 篇
      </span>
      <IconChevronDownOutlineMedium className="dswf-dt-caret" />
    </button>
  )
}

function FileRow(props: {
  readonly row: DocTreeRow
  readonly onOpen: (absPath: string) => void
}): ReactNode {
  const dangling = props.row.node.dangling === true
  const open = (): void => {
    const absPath = props.row.node.absPath
    if (dangling || absPath === undefined) return
    props.onOpen(absPath)
  }
  return (
    <button
      type="button"
      className="dswf-dt-row"
      style={{ paddingLeft: docRowIndentPx(props.row.depth) }}
      data-dswf-doc-row={props.row.relPath}
      data-dswf-doc-kind="file"
      data-dswf-doc-dangling={dangling ? '' : undefined}
      onClick={open}
    >
      <span className={dangling ? 'dswf-dt-name is-dangling' : 'dswf-dt-name'}>
        {props.row.node.name}
      </span>
      <span className="dswf-dt-spacer" />
      {dangling ? <span className="dswf-dt-chip">悬空</span> : null}
      <span className="dswf-dt-caret-ph" />
    </button>
  )
}

export interface DocTreeProps {
  readonly docs: DocTreeDocsDto
  readonly onOpenFile: (absPath: string) => void
}

export function DocTree(props: DocTreeProps): ReactNode {
  ensureDocTreeStyles()
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() =>
    allDocDirKeys(props.docs.root),
  )
  const rows = flattenDocTree(props.docs.root, expanded)
  const toggle = (key: string): void =>
    setExpanded((current) => toggleDocDirRow(current, key))
  return (
    <div
      className="dswf-dt"
      data-dswf-doc-tree=""
      data-dswf-doc-count-label={props.docs.countLabel}
    >
      <div className="dswf-dt-h" data-dswf-doc-tree-head="">
        <span>关联文档</span>
        <span data-dswf-doc-tree-count="">{props.docs.countLabel}</span>
      </div>
      <div className="dswf-dt-scroll" data-dswf-doc-scroll="">
        {rows.map((row) =>
          row.node.kind === 'dir' ? (
            <DirRow
              key={row.key}
              row={row}
              expanded={expanded.has(row.key)}
              onToggle={toggle}
            />
          ) : (
            <FileRow key={row.key} row={row} onOpen={props.onOpenFile} />
          ),
        )}
      </div>
    </div>
  )
}
