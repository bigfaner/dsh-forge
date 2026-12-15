// @dsh-forge/plugin-dep-watcher —— 插件入口（Node，cordis loader 装载面）。
// 形态：cordis Plugin.Function（loader 只认 default 导出），**零 inject 声明**——
// 观察面不消费任何服务，其装载不依赖任何服务在场（依赖缺席自举悖论定义域为空）。
// apply 内挂接线层 attachPluginDepWatcher（订阅/去抖/求值/发诊断），诊断经 emitDiag
// 走 diag/log 事件域（process = 'main'——宿主主进程 cordis 根，仓内插件 host 面
// emit 点先例同值），返回合并 disposer（fiber 卸载即随级联摘除，cordis ctx.on 登记面）。
import type { Context } from '@deepseek-ai/cordis'
import { diagConsoleFallback, emitDiag } from '@dsh-forge/lib-diag'
import { type DiagEventPayload } from '@dsh-forge/lib-api/diag'
import { attachPluginDepWatcher } from './watcher.js'

// diag/log 事件域的 cordis Events 类型化登记（emitDiag(ctx, …) 消费面——契约单源
// lib-api/diag，事件域名 DIAG_EVENT）。
declare module '@deepseek-ai/cordis' {
  interface Events {
    'diag/log': (payload: DiagEventPayload) => void
  }
}

export default function pluginDepWatcher(ctx: Context): () => void {
  try {
    const handle = attachPluginDepWatcher(ctx, {
      onDiag: (payload) => emitDiag(ctx, { ...payload, process: 'main' }),
    })
    return () => handle.dispose()
  } catch (err) {
    // 挂载自身失败：fail-soft 不阻载（观察面失能 = 零诊断但不影响宿主与其它插件），
    // 经 console 兜底按级分流留痕——不静默。
    diagConsoleFallback({
      level: 'warn',
      event: 'plugin-dep-watcher-error',
      message: `[plugin-dep/attach] ${err instanceof Error ? err.message : String(err)}`,
    })
    return () => {}
  }
}
