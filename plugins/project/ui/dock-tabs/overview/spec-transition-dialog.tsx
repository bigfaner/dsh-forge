// spec 状态流转对话框（spec 子 tab 行头入口）：官方 Modal 形制 + 目标态允许集（六态机
// 矩阵窄镜像——形状权威 = plugins/spec host/domain/status-machines SPEC_STATES，跨插件零
// import → 本面只持 UI 消费边表；服务端同门校验为超集，UI 恒不送非法目标）+ 驳回/退回边
// note 必填 + 空因拒绝留场。提交 = forgeSpecs.transition 唯一通道（actor='ui'——human-only
// 边由 UI 径承载）；成功关闭 + 上抛新状态（消费面重取），失败错误条留场。
import { useCallback, useState, type ReactNode } from 'react'
import { Button, Modal, Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import {
  SPEC_STATUS_LABELS,
  SPEC_STATUS_TAG_TONE,
  type SpecStatus,
} from './spec-tab.js'

/** 六态机允许集（行序 = 生命周期序在前、回退边在后） */
export const SPEC_TRANSITION_MATRIX: Readonly<
  Record<SpecStatus, readonly SpecStatus[]>
> = {
  draft: ['awaiting_approval'],
  awaiting_approval: ['approved', 'draft'],
  approved: ['in_progress'],
  in_progress: ['awaiting_acceptance'],
  awaiting_acceptance: ['completed', 'in_progress'],
  completed: [],
}

/** note 必填边（驳回 awaiting_approval→draft / 退回 awaiting_acceptance→in_progress） */
export function specNoteRequired(from: SpecStatus, to: SpecStatus): boolean {
  return (
    (from === 'awaiting_approval' && to === 'draft') ||
    (from === 'awaiting_acceptance' && to === 'in_progress')
  )
}

/** 边说明（目标态下拉后的语义提示——human-only 边显式点名） */
export function specTransitionHint(
  from: SpecStatus,
  to: SpecStatus | undefined,
): string | undefined {
  if (to === undefined) return undefined
  if (from === 'awaiting_approval' && to === 'draft')
    return '驳回：spec 退回 draft 修订，须填写理由。'
  if (from === 'awaiting_acceptance' && to === 'completed')
    return '验收通过：spec 冻结为 completed，之后不再改动。'
  if (from === 'awaiting_acceptance' && to === 'in_progress')
    return '退回：spec 回到实现中，须填写理由。'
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
  /** 提交成功（新状态回传——消费面重取清单） */
  readonly onDone: (to: SpecStatus) => void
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
  const [to, setTo] = useState<SpecStatus | undefined>(options[0])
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
          <Tag tone={SPEC_STATUS_TAG_TONE[from]}>
            {SPEC_STATUS_LABELS[from]}
          </Tag>
        </div>
        <div className="dswf-ov-std-row">
          <label className="dswf-ov-std-label" htmlFor="dswf-ov-std-to">
            目标状态
          </label>
          <select
            id="dswf-ov-std-to"
            className="dswf-ov-std-select"
            data-dswf-ov-std-to=""
            data-modal-autofocus
            value={to ?? ''}
            disabled={submitting}
            onChange={(event) => {
              setTo(event.target.value as SpecStatus)
            }}
          >
            {options.map((status) => (
              <option key={status} value={status}>
                {SPEC_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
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
