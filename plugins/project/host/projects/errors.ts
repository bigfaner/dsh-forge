// 注册域 typed error 面——code 字面量锚定 @dsh-forge/lib-api
// ERROR_CODES 单源（禁本地词表复制）；RPC 边界经宿主序列化为 RpcErrorPayload（code/message/data）。
import { emitDiagOrFallback } from '@dsh-forge/lib-diag'
import { DIAG_EVENT } from '@dsh-forge/lib-api/diag'
import type { DiagEmitFace } from '@dsh-forge/lib-diag'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import type { CompensatedInfo } from '@dsh-forge/lib-api/dto/project'
import type { ErrorCode, SuspectedMoveData } from '@dsh-forge/lib-api/errors'

type DiagPayload = Omit<DiagEventPayload, 'process'>

export interface WorkspaceCreateErrorData {
  readonly cause: string
  readonly wsPath: string
}

export interface ProjectWriteErrorData {
  readonly compensated?: CompensatedInfo | undefined
}

export interface CompensationErrorData {
  readonly workspaceId: string
  readonly reason: string
}

export type ProjectErrorData =
  | SuspectedMoveData
  | WorkspaceCreateErrorData
  | ProjectWriteErrorData
  | CompensationErrorData

export interface ProjectErrorDetails {
  readonly guidance?: string
  readonly existingDir?: string
  readonly derivedDir?: string
  readonly cause?: string
  readonly wsPath?: string
  readonly compensated?: CompensatedInfo | undefined
  readonly workspaceId?: string
  readonly reason?: string
}

/**
 * 注册域 typed error 基类（code ∈ ERROR_CODES 字面量池；data 结构化附载原样透传）。
 * 官方 RemoteError 形：isDSHRemoteError 结构标记 + string code + details
 * 三件套满足官方 TypertGateway rpcFailure 的 remoteErrorOf 结构判定——网关对命中者原样
 * 放行 code/message/details，未命中折为 gateway/internal 只保 message。跨 realm 判定恒
 * 结构式（官方包注释明证），本面以同形字段复用该缝，不改官方包。
 */
export class ProjectDomainError extends Error {
  readonly isDSHRemoteError: true = true
  readonly code: ErrorCode
  readonly data?: ProjectErrorData
  /** wire 附载（= data 同源；官方 RemoteFailure.details 通道，UI 侧投影回 data 消费） */
  readonly details: ProjectErrorDetails

  constructor(code: ErrorCode, message: string, data?: ProjectErrorData) {
    super(message)
    this.name = code
    this.code = code
    this.data = data
    this.details = data ?? {}
  }
}

/** ERR_SUSPECTED_MOVE：注册碰撞三态非 normal（present 未确认 / suspected-move）——零副作用拒绝。 */
export class SuspectedMoveError extends ProjectDomainError {
  constructor(data: SuspectedMoveData) {
    super('ERR_SUSPECTED_MOVE', data.guidance, data)
  }
}

/** ERR_WORKSPACE_CREATE：步 3 registry.create 失败（注册中止，无补偿需要——dsh 侧零副作用）。 */
export class WorkspaceCreateError extends ProjectDomainError {
  constructor(message: string, data?: WorkspaceCreateErrorData) {
    super('ERR_WORKSPACE_CREATE', message, data)
  }
}

/** ERR_PROJECT_WRITE：步 4 双表事务写失败（触发补偿链；data.compensated = CompensatedInfo）。 */
export class ProjectWriteError extends ProjectDomainError {
  constructor(message: string, data?: ProjectWriteErrorData) {
    super('ERR_PROJECT_WRITE', message, data)
  }
}

/** ERR_COMPENSATION：补偿删除失败——emitDiag error 留痕交启动对账（不自动删，可重入）。 */
export class CompensationError extends ProjectDomainError {
  constructor(message: string, data?: CompensationErrorData) {
    super('ERR_COMPENSATION', message, data)
  }
}

interface RemoteCauseFace {
  readonly name?: string
  readonly isDSHRemoteError?: boolean
  readonly code?: string
  readonly message?: string
  readonly data?: ProjectErrorData
}

/**
 * typed 抛错 → 官方 RemoteError 形翻译（Remote 边界缝）：集成态注册委托
 * core 服务，core 域 typed error（code + data 附载）与
 * 本插件域 ProjectDomainError 同走 forgeProjects/* 端点过网关。官方 TypertGateway rpcFailure
 * 只对结构识别的 RemoteError（isDSHRemoteError===true ∧ typeof code==='string'）原样放行
 * code/message/details，其余折 gateway/internal 只保 message——本缝把带 ERROR_CODES 码位的
 * 抛错统一翻译为该形（details = data 同源，UI 侧投影回 data 消费）；已具结构标记者与
 * 非 typed 抛错原样透传（不改 message、不造码位；泛型承载透传——catch 变量实型不进本缝签名）。
 */
export function asRemoteErrorShape<T>(cause: T): T {
  if (typeof cause !== 'object' || cause === null) return cause
  const err = cause as RemoteCauseFace
  if (err.isDSHRemoteError === true) return cause
  if (typeof err.code !== 'string') return cause
  const shaped = new Error(
    typeof err.message === 'string' ? err.message : String(cause),
  )
  shaped.name =
    typeof err.name === 'string' && err.name !== 'Error' ? err.name : err.code
  return Object.assign(shaped, {
    isDSHRemoteError: true as const,
    code: err.code,
    data: err.data,
    details: (err.data ?? {}) as ProjectErrorDetails,
  }) as T
}

/**
 * 诊断缝发射（fire-and-forget）——onDiag 缺席走 console 兜底（诊断不静默，lib-diag 单源）。
 * DiagEmitFace 形状的 ctx 直接透传 emitDiag；测试注入收集闭包。
 */
export function diag(
  ctx: DiagEmitFace | ((payload: DiagPayload) => void) | undefined,
  payload: DiagPayload,
): void {
  if (ctx === undefined) {
    emitDiagOrFallback(undefined, payload)
    return
  }
  if (typeof ctx === 'function') {
    emitDiagOrFallback(ctx, payload)
    return
  }
  emitDiagOrFallback(
    (p) =>
      ctx.emit(DIAG_EVENT, {
        ...p,
        process: 'main',
      }) /* 进程位由装配侧单面补齐——插件域恒 main 进程 */,
    payload,
  )
}
