// spec 删除确认对话框（spec-discard-and-delete 23——spec 子 tab 行头删除入口二次确认）：
// 官方 Modal 形制逐位对照 worktree-picker delete-dialog 同款（footer Button outline 取消 /
// primary 确认删除；closeLabel="关闭"）。文案单源 design/ui.md §3.2：正文含 spec 标题与 slug；
// 取消/关闭/Escape/点遮罩 = 官方 Modal onClose 一径，零删除。确认 = forgeSpecs.deleteSpec
// 唯一通道（任务 30 端点）；失败弹框留场 + 错误条（role="alert"）：
// ERR_SPEC_TASK_CARDS_PRESENT = 任务卡守卫拒绝文案（§3.3），其余 rpc 失败同口径通用文案；
// 在途 disabled 双钮。不自绘组件——产品层只做组合与文案注入。
import { useCallback, useState, type ReactNode } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { RpcClientError } from '../../rpc.js'

/** 删除错误两支（ui.md §3.3：任务卡守卫拒绝 / 其余 rpc 失败同口径留场） */
export type SpecDeleteSubmitError = 'task-cards' | 'rpc'

/** 任务卡守卫拒绝码（plugins/spec host 域新码——wire 保真过信封；lib/api ERROR_CODES
 *  注册为上游欠账，UI 侧以字符串等值比对消费，不依赖客户端联合类型收窄） */
const SPEC_DELETE_GUARD_CODE = 'ERR_SPEC_TASK_CARDS_PRESENT'

/** 任务卡守卫拒绝错误条文案（design/ui.md §3.3 单点） */
export const SPEC_DELETE_TASK_CARDS_MESSAGE =
  '删除被拒绝——该 spec 容器下仍有任务卡（或任务状态不可查），先处理任务卡后重试。'

/** 其余 rpc 失败错误条文案（同流转弹框 rpc 错误形态） */
export const SPEC_DELETE_RPC_MESSAGE = '删除失败——请重试（详见诊断日志）'

export interface SpecDeleteDialogProps {
  readonly slug: string
  readonly title: string
  /** forgeSpecs 消费切片（缺省真身；注入 = 测试面） */
  readonly remove: (q: {
    readonly projectId: string
    readonly slug: string
  }) => Promise<{ readonly docRelPaths: readonly string[] }>
  readonly projectId: string
  readonly onCancel: () => void
  /** 确认删除成功（消费面缓存失效 + 清单重取） */
  readonly onDone: () => void
  /** 诊断缝（rpc 失败留痕——emitDiag 面，正文携 slug 与拒绝原因） */
  readonly onDiag?: (line: string) => void
}

export function SpecDeleteDialog({
  slug,
  title,
  remove,
  projectId,
  onCancel,
  onDone,
  onDiag,
}: SpecDeleteDialogProps): ReactNode {
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<SpecDeleteSubmitError | undefined>(
    undefined,
  )

  const handleConfirm = useCallback((): void => {
    if (submitting) return
    setSubmitting(true)
    setError(undefined)
    void remove({ projectId, slug })
      .then(() => {
        onDone()
      })
      .catch((cause: unknown) => {
        const message = cause instanceof Error ? cause.message : String(cause)
        onDiag?.(
          `[spec-tab] forgeSpecs/deleteSpec 失败（slug=${slug}）：${message}`,
        )
        setSubmitting(false)
        setError(
          cause instanceof RpcClientError &&
            String(cause.code) === SPEC_DELETE_GUARD_CODE
            ? 'task-cards'
            : 'rpc',
        )
      })
  }, [submitting, remove, projectId, slug, onDone, onDiag])

  return (
    <Modal
      open
      onClose={onCancel}
      closeLabel="关闭"
      title="删除 spec"
      description={title}
      footer={
        <>
          <Button
            variant="outline"
            size="sm"
            data-dswf-ov-sdel-cancel=""
            disabled={submitting}
            onClick={onCancel}
          >
            取消
          </Button>
          <Button
            variant="primary"
            size="sm"
            data-dswf-ov-sdel-confirm=""
            disabled={submitting}
            onClick={handleConfirm}
          >
            确认删除
          </Button>
        </>
      }
    >
      <div className="dswf-ov-sdel" data-dswf-ov-sdel="">
        <p className="dswf-ov-sdel-body" data-dswf-ov-sdel-body="">
          即将删除 spec「{title}」（{slug}）。此操作不可恢复：spec 及其
          Goals/AC、文档登记将从列表与盘上一并移除。
        </p>
        {error !== undefined ? (
          <p
            className="dswf-ov-sdel-err"
            role="alert"
            data-dswf-ov-sdel-error={error}
          >
            {error === 'task-cards'
              ? SPEC_DELETE_TASK_CARDS_MESSAGE
              : SPEC_DELETE_RPC_MESSAGE}
          </p>
        ) : null}
      </div>
    </Modal>
  )
}
