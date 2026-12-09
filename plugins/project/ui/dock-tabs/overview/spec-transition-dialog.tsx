// spec 状态流转对话框（spec 子 tab 行头入口）：官方 Modal 形制 + 目标态允许集（七态机
// 矩阵窄镜像——形状权威 = plugins/spec host/domain/status-machines SPEC_STATES，跨插件零
// import → 本面只持 UI 消费边表；服务端同门校验为超集，UI 恒不送非法目标）+ 驳回/退回/废弃/
// 恢复边 note 必填 + 空因拒绝留场。提交 = forgeSpecs.transition 唯一通道（actor='ui'——
// human-only 边由 UI 径承载）；成功关闭 + 上抛新状态（消费面重取），失败错误条留场。
// 目标状态控件 = 官方 Menu 下拉（spec-discard-and-delete 21——官方 primitives 无 Select，
// 下拉同语义形态 = Menu；先例 ViewDropdown：锚钮直出当前值 + ▾、selection='check'、
// portal 弹层挂 document.body + minWidthFromAnchor；Modal 内 Escape 先归菜单 = 官方保证）。
import { useCallback, useState, type ReactNode } from 'react'
import { Button, Menu, Modal, Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import {
  SPEC_STATUS_LABELS,
  SPEC_STATUS_TAG_TONE,
  type SpecStatus,
} from './spec-tab.js'
import type { TagTone } from '@deepseek-ai/dsh-client-ui-primitives'

/** 七态词汇取值（六态 SPEC_STATUS_LABELS + discarded——chips 词汇表扩容归任务 24，本面自持；
 *  调用期惰性取词——spec-tab ↔ 本面循环 import，模块求值期展开 spread 会命中未初始化绑定） */
type SpecUiStatus = SpecStatus | 'discarded'

function specStatusLabel(status: SpecUiStatus): string {
  return status === 'discarded' ? '已废弃' : SPEC_STATUS_LABELS[status]
}

/** 当前状态 → Tag tone（discarded = quiet——ui.md §5：终态留档语义，非健康/非告警） */
function specStatusTone(status: SpecUiStatus): TagTone {
  return status === 'discarded' ? 'quiet' : SPEC_STATUS_TAG_TONE[status]
}

/** 七态机允许集（行序 = 生命周期序在前、回退边在后、废弃居末——design/ui.md §2.1 派生表；
 *  discarded 源行 = 恢复边，恢复交互文案承接任务 22，本表先按 host 形状权威对齐） */
export const SPEC_TRANSITION_MATRIX: Readonly<
  Record<SpecUiStatus, readonly SpecUiStatus[]>
> = {
  draft: ['awaiting_approval', 'discarded'],
  awaiting_approval: ['approved', 'draft', 'discarded'],
  approved: ['in_progress', 'discarded'],
  in_progress: ['awaiting_acceptance', 'discarded'],
  awaiting_acceptance: ['completed', 'in_progress', 'discarded'],
  discarded: ['draft'],
  completed: [],
}

/** 菜单 id 守卫（未知 id = undefined 不派发——Menu onSelect 防御面，ViewDropdown 同形） */
export function asSpecUiStatus(id: string): SpecUiStatus | undefined {
  return (Object.keys(SPEC_TRANSITION_MATRIX) as readonly SpecUiStatus[]).find(
    (status) => status === id,
  )
}

/** note 必填边（驳回 awaiting_approval→draft / 退回 awaiting_acceptance→in_progress /
 *  废弃任一未完成态→discarded / 恢复 discarded→draft——design/ui.md §2.1 理由必填列） */
export function specNoteRequired(
  from: SpecUiStatus,
  to: SpecUiStatus,
): boolean {
  return (
    (from === 'awaiting_approval' && to === 'draft') ||
    (from === 'awaiting_acceptance' && to === 'in_progress') ||
    to === 'discarded' ||
    from === 'discarded'
  )
}

/** 边说明（目标态下拉后的语义提示——human-only 边显式点名；废弃/恢复两行 = ui.md §2.1） */
export function specTransitionHint(
  from: SpecUiStatus,
  to: SpecUiStatus | undefined,
): string | undefined {
  if (to === undefined) return undefined
  if (from === 'awaiting_approval' && to === 'draft')
    return '驳回：spec 退回 draft 修订，须填写理由。'
  if (from === 'awaiting_acceptance' && to === 'completed')
    return '验收通过：spec 冻结为 completed，之后不再改动。'
  if (from === 'awaiting_acceptance' && to === 'in_progress')
    return '退回：spec 回到实现中，须填写理由。'
  if (from !== 'discarded' && to === 'discarded')
    return '废弃：spec 停止推进并留档，须填写理由。'
  if (from === 'discarded')
    return '恢复：spec 回到草稿，各 Goal 保持废弃前状态，须填写理由。'
  return undefined
}

export type SpecTransitionSubmitError = 'note-required' | 'rpc'

export interface SpecTransitionDialogProps {
  readonly projectId: string
  readonly slug: string
  readonly title: string
  readonly from: SpecStatus
  /** forgeSpecs 消费切片（缺省真身；注入 = 测试面） */
  readonly transition: (q: {
    readonly projectId: string
    readonly slug: string
    readonly to: string
    readonly note?: string
  }) => Promise<{ readonly slug: string; readonly specStatus: string }>
  readonly onCancel: () => void
  /** 提交成功（新状态回传——消费面重取清单；目标态可含 discarded——v3 七态机） */
  readonly onDone: (to: SpecUiStatus) => void
  /** 诊断缝（rpc 失败留痕——emitDiag 面） */
  readonly onDiag?: (line: string) => void
}

export function SpecTransitionDialog({
  projectId,
  slug,
  title,
  from,
  transition,
  onCancel,
  onDone,
  onDiag,
}: SpecTransitionDialogProps): ReactNode {
  const options = SPEC_TRANSITION_MATRIX[from]
  const [to, setTo] = useState<SpecUiStatus | undefined>(options[0])
  const [menuOpen, setMenuOpen] = useState(false)
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<SpecTransitionSubmitError | undefined>(
    undefined,
  )

  const handleConfirm = useCallback((): void => {
    if (submitting || to === undefined) return
    if (specNoteRequired(from, to) && note.trim() === '') {
      setError('note-required')
      return
    }
    setSubmitting(true)
    setError(undefined)
    void transition({
      projectId,
      slug,
      to,
      ...(note.trim() !== '' ? { note: note.trim() } : {}),
    })
      .then(() => {
        onDone(to)
      })
      .catch((cause: unknown) => {
        const message = cause instanceof Error ? cause.message : String(cause)
        onDiag?.(
          `[spec-tab] forgeSpecs/transition 失败（slug=${slug} to=${to}）：${message}`,
        )
        setSubmitting(false)
        setError('rpc')
      })
  }, [submitting, to, from, note, transition, projectId, slug, onDone, onDiag])

  const hint = specTransitionHint(from, to)
  const noteRequired = to !== undefined && specNoteRequired(from, to)
  return (
    <Modal
      open
      onClose={onCancel}
      closeLabel="关闭"
      title="状态流转"
      description={title}
      footer={
        <>
          <Button
            variant="outline"
            size="sm"
            data-dswf-ov-std-cancel=""
            disabled={submitting}
            onClick={onCancel}
          >
            取消
          </Button>
          <Button
            variant="primary"
            size="sm"
            data-dswf-ov-std-confirm=""
            disabled={submitting}
            onClick={handleConfirm}
          >
            确认流转
          </Button>
        </>
      }
    >
      <div className="dswf-ov-std" data-dswf-ov-std="">
        <div className="dswf-ov-std-row">
          <span className="dswf-ov-std-label">当前状态</span>
          <Tag tone={specStatusTone(from)}>{specStatusLabel(from)}</Tag>
        </div>
        <div className="dswf-ov-std-row">
          <span className="dswf-ov-std-label">目标状态</span>
          <Menu
            open={menuOpen}
            side="bottom"
            portal
            minWidthFromAnchor
            items={options.map((status) => ({
              id: status,
              label: specStatusLabel(status),
            }))}
            selectedId={to}
            selection="check"
            onClose={() => {
              setMenuOpen(false)
            }}
            onSelect={(id) => {
              setMenuOpen(false)
              const next = asSpecUiStatus(id)
              if (next !== undefined) setTo(next)
            }}
            anchor={
              <button
                type="button"
                className="dswf-ov-std-dd"
                data-dswf-ov-std-to={to ?? ''}
                data-modal-autofocus
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                disabled={submitting}
                onClick={() => {
                  setMenuOpen(!menuOpen)
                }}
              >
                {to !== undefined ? specStatusLabel(to) : ''}
                <span className="dswf-ov-std-dd-caret" aria-hidden="true">
                  ▾
                </span>
              </button>
            }
          />
        </div>
        {hint !== undefined ? (
          <p className="dswf-ov-std-hint" data-dswf-ov-std-hint="">
            {hint}
          </p>
        ) : null}
        <div className="dswf-ov-std-row">
          <label className="dswf-ov-std-label" htmlFor="dswf-ov-std-note">
            {noteRequired ? '理由（必填）' : '理由（可选）'}
          </label>
          <textarea
            id="dswf-ov-std-note"
            className="dswf-ov-std-note"
            data-dswf-ov-std-note=""
            value={note}
            disabled={submitting}
            placeholder="如：评审通过 / 需补充修订 / 验收通过…"
            onChange={(event) => {
              setNote(event.target.value)
            }}
          />
        </div>
        {error !== undefined ? (
          <p
            className="dswf-ov-std-err"
            role="alert"
            data-dswf-ov-std-error={error}
          >
            {error === 'note-required'
              ? '理由必填——填写后重试（已选目标保留）'
              : '流转失败——请重试（详见诊断日志）'}
          </p>
        ) : null}
      </div>
    </Modal>
  )
}
