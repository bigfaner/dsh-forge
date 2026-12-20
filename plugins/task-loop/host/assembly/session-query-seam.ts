// 会话读取缝（audit-efficiency 2.2）：装配期 ctx.inject(['sessionQuery']) 子 fiber 只把 fiber 上下文存进持有位——工具注册走独立的同步路径不被子 fiber 阻塞；子 fiber 在服务缺席时静默挂起（「没被回调」不是可判定信号），缺席判定只来自消费点的每次调用现查、不缓存（AGENTS 1.6）。先例：ui/index.ts apply 期子 fiber 持有位、tool-family.ts agentsRegistryOf 现查闭包。
import type { SessionQueryEngine } from '@deepseek-ai/dsh-session-query'
import type { HostCtxFace, HostEventResult } from '../faces.js'

export interface SessionQueryFiberScope {
  readonly sessionQuery?: SessionQueryEngine
}

type SessionQueryInjectFace = (
  deps: readonly string[],
  cb: (scope: SessionQueryFiberScope) => void,
) => HostEventResult

/** 会话查询缝：消费点现查官方 sessionQuery 引擎，缺席返回 undefined（每次调用求值） */
export interface SessionQuerySeam {
  sessionQueryOf(): SessionQueryEngine | undefined
}

export function sessionQuerySeamOf(
  ctx: HostCtxFace,
  diag?: (line: string, level?: 'info' | 'warn' | 'error') => void,
): SessionQuerySeam {
  const injectFn = ctx.inject as SessionQueryInjectFace | undefined
  if (typeof injectFn !== 'function') {
    diag?.(
      '[task-loop] ctx.inject 缺席（非 cordis 宿主）——sessionQuery 缝不开，audit 读面按服务不可得降级',
      'warn',
    )
    return { sessionQueryOf: () => undefined }
  }
  let fiberCtx: SessionQueryFiberScope | undefined
  injectFn.call(ctx, ['sessionQuery'], (scope) => {
    fiberCtx = scope
  })
  return {
    sessionQueryOf: () => {
      try {
        const query = fiberCtx?.sessionQuery
        return query !== undefined && typeof query.readSession === 'function'
          ? query
          : undefined
      } catch {
        return undefined
      }
    },
  }
}
