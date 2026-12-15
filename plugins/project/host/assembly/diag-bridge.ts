// host 装配前段单点（从 index.ts 装配根拆出）：诊断 emit 桥接、清单缓存诊断发射面、
// 声明拉取降级诊断与 forge 根解析（§2.4 单点）。插件域进程位恒 main——errors.ts 既有先例同径。
import type { Context } from '@deepseek-ai/cordis'
import type { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import type { PluginEventEmit } from '@dsh-forge/lib-api/plugin-events'
import { emitDiagOrFallback } from '@dsh-forge/lib-diag'
import { DIAG_EVENT, type DiagEventPayload } from '@dsh-forge/lib-api/diag'
import { resolveForgeHome } from '../dirs/self-anchors.js'
import type { TypertAssemblyCtxFace } from './typert-remotes.js'
import type { SeamDiag } from './seams.js'

/** 官方 dshHomePath 服务类型（type-only——官方登记在 dsh-app-boot，expert-squad 同型扩充先例） */
type DshHomePathService = typeof dshHomePath

/** Context 同形扩充：dshHomePath 官方登记在未安装的 dsh-app-boot——消费切片同型扩充 */
declare module '@deepseek-ai/cordis' {
  interface Context {
    dshHomePath?: DshHomePathService
  }
}

/** 声明拉取降级诊断（forge-paths 双工具与 dirFacts 声明缝共消费同一桥接） */
export type DeclareDiag = (p: {
  readonly level: 'warn'
  readonly event: string
  readonly message: string
}) => void

/** 装配前段产物：诊断发射面组 + forge 根（§2.4 单点解析结果） */
export interface AssemblyDiagBridge {
  readonly diagEmit:
    | ((payload: Omit<DiagEventPayload, 'process'>) => void)
    | undefined
  readonly worktreeCacheDebugDiag: ((message: string) => void) | undefined
  readonly worktreeCacheInfoDiag: ((message: string) => void) | undefined
  readonly declareDiag: DeclareDiag
  readonly forgeHome: string
}

/**
 * 装配前段装配：诊断 emit 桥接（ctx.emit 在场即 typed emit，缺席 emitDiagOrFallback
 * console 兜底——forge 根降级 warn、Typert 遥控器与 forge-paths 双工具共消费）；forge 根
 * 解析 = config.forgeHome > tasksHome dirname > 运行期现查官方 dshHomePath 服务（缺席 =
 * 降级 ~/.dsh/forge + warn 诊断，不直落 console）。
 */
export function createAssemblyBootstrap(
  face: Context & TypertAssemblyCtxFace,
  config: { readonly forgeHome?: string; readonly tasksHome?: string },
  diag: SeamDiag,
): AssemblyDiagBridge {
  const emitFaceRaw = (face as { readonly emit?: PluginEventEmit }).emit
  const emitFace =
    typeof emitFaceRaw === 'function' ? emitFaceRaw.bind(face) : undefined
  const diagEmit =
    emitFace !== undefined
      ? (payload: Omit<DiagEventPayload, 'process'>): void =>
          emitDiagOrFallback(
            (p) => void emitFace(DIAG_EVENT, { ...p, process: 'main' }),
            payload,
          )
      : undefined
  // 清单缓存诊断发射面——emit 缺席 = undefined（debug 零发射，info 退 warn）
  const worktreeCacheDiagOf = (
    level: 'debug' | 'info',
  ): ((message: string) => void) | undefined =>
    diagEmit === undefined
      ? undefined
      : (message: string): void =>
          diagEmit({ event: 'worktree-cache', level, message })
  const dshHomePathOf = (): string | undefined => {
    try {
      const svc = face.get?.('dshHomePath')
      return typeof svc === 'function' ? svc('forge') : undefined
    } catch {
      return undefined
    }
  }
  const forgeHome = resolveForgeHome(
    { forgeHome: config.forgeHome, tasksHome: config.tasksHome, dshHomePathOf },
    (message) => {
      diag(message, 'warn')
      diagEmit?.({ event: 'forge-home-fallback', level: 'warn', message })
    },
  )
  const declareDiag: DeclareDiag = (p) => {
    diag(`[project-forge-paths] ${p.message}`, p.level)
    diagEmit?.({ event: p.event, level: p.level, message: p.message })
  }
  return {
    diagEmit,
    worktreeCacheDebugDiag: worktreeCacheDiagOf('debug'),
    worktreeCacheInfoDiag: worktreeCacheDiagOf('info'),
    declareDiag,
    forgeHome,
  }
}
