// 发送拦截编排（plugin-project 1.13 单体拆解——自 session-send-wrap 迁入，R5 判据承载件）：
// sessionController.prompt / updateQueue wrap——assertSendable 前置封存校验。
// R5（拦截回调内现查）：sealOf 回调执行时点经 service.sealForSendGuard → listPresentFresh()
// 实时在场清单判定（绕过清单缓存——每次实时 git worktree list，project-git-read-caching 1.4）；
// 不消费切换时点快照；回调执行前删树（git worktree remove）发送仍被拒（TOCTOU
// 窗口不存在的判据面，send-guard.test.ts 临时 git 仓 fixture 锚）。
// 依赖方向红线：零 * import，官方控制器一律经 SessionControllerFace 注入。
import type { WorktreeSealResult } from '@dsh-forge/lib-api/dto/worktree'
import { assertSendable } from './seal-guard.js'
import { consoleDiagFallback } from './diag-fallback.js'
import type { SessionControllerFace } from './service.js'

type PromptFn = SessionControllerFace['prompt']
type QueueFn = SessionControllerFace['updateQueue']

/** 封存校验一步（SessionSealedError 原样上抛；其余判读链异常 fail-open 放行） */
async function guardSealedOrPass(
  sealOf: (sessionId: string) => Promise<WorktreeSealResult>,
  warn: (message: string) => void,
  methodName: 'prompt' | 'updateQueue',
  sessionId: string,
): Promise<void> {
  try {
    const state = await sealOf(sessionId)
    assertSendable({ sealed: state.sealed })
  } catch (cause) {
    // SessionSealedError 原样上抛（明确错误提示）；其余判读链异常 fail-open 放行。
    if ((cause as Error)?.name === 'SessionSealedError') {
      // bug bc81f4b8 可观测性：封存拒发是正确性拦截，必须留痕（不静默）——
      // 非 git 误封存拒发的现场排查面（seal 判定链入参/结果随 bindDiag 对账）。
      warn(
        `[git-worktree] 发送拦截拒绝（会话封存）：sessionId=${sessionId} method=${methodName}`,
      )
      throw cause
    }
    warn(`[git-worktree] 发送拦截判读失败（fail-open 放行）：${String(cause)}`)
  }
}

/**
 * 发送拦截接线（child 侧——「不可发送」的硬保证）：sessionController.prompt / updateQueue
 * 前置 assertSendable（挂靠 worktree 不在场 → SessionSealedError——host 拒绝 + 明确错误
 * 提示经官方 Remote 错误面回传 composer）。无绑定会话 / 封存判读失败 = 放行。返回补撤销面
 * （wrap 替换官方实例方法——装配级恢复原方法引用）。
 */
export function interceptSessionSends(
  controller: SessionControllerFace,
  sealOf: (sessionId: string) => Promise<WorktreeSealResult>,
  warn: (message: string) => void = consoleDiagFallback,
): () => void {
  const originalPrompt = controller.prompt
  const originalQueue = controller.updateQueue
  const prompt: PromptFn = async (request, source) => {
    if (typeof request.sessionId === 'string')
      await guardSealedOrPass(sealOf, warn, 'prompt', request.sessionId)
    return originalPrompt.call(controller, request, source)
  }
  const queue: QueueFn = async (request) => {
    if (typeof request.sessionId === 'string')
      await guardSealedOrPass(sealOf, warn, 'updateQueue', request.sessionId)
    return originalQueue.call(controller, request)
  }
  controller.prompt = prompt
  controller.updateQueue = queue
  return () => {
    controller.prompt = originalPrompt
    controller.updateQueue = originalQueue
  }
}
