// ProjectDomainError RemoteError 形 pin（bug 7bf81ee2——typed code 经官方 TypertGateway 保真）：
// 官方网关 rpcFailure 只对结构识别的 RemoteError（isDSHRemoteError===true ∧ typeof code==='string'）
// 原样放行 code/message/details，其余折为 gateway/internal 只保 message。注册域四 typed error
// 须以官方 RemoteError 形抛出（结构标记 + code + details），UI 侧才能按 code 分支出具体失败原因。
import { describe, expect, it } from 'vitest'
import {
  CompensationError,
  ProjectDomainError,
  ProjectWriteError,
  SuspectedMoveError,
  WorkspaceCreateError,
  type ProjectErrorDetails,
} from './errors.js'

interface RemoteErrorProbe {
  readonly isDSHRemoteError?: boolean
  readonly code?: string
  readonly message?: string
  readonly details?: ProjectErrorDetails
}

/** 官方 remoteErrorOf 结构判定（packages/typert/protocol/src/remote-error.ts:45-49 同构） */
function remoteErrorShapeOf(
  value: RemoteErrorProbe,
): { code: string; message: string; details: ProjectErrorDetails } | undefined {
  if (value.isDSHRemoteError !== true) return undefined
  if (typeof value.code !== 'string') return undefined
  return {
    code: value.code,
    message: value.message ?? '',
    details: value.details ?? {},
  }
}

describe('ProjectDomainError 官方 RemoteError 形（bug 7bf81ee2）', () => {
  it('结构标记在场：isDSHRemoteError === true（跨 realm 结构识别契约）', () => {
    const err = new ProjectDomainError('ERR_PROJECT_WRITE', '写入失败', {
      compensated: { workspaceId: 'ws-1', reason: 'r' },
    })
    expect(err.isDSHRemoteError).toBe(true)
  })

  it('code 以 string 在场（网关 remoteErrorOf 第二判据）', () => {
    const err = new ProjectDomainError('ERR_WORKSPACE_CREATE', '创建中止')
    expect(typeof err.code).toBe('string')
    expect(err.code).toBe('ERR_WORKSPACE_CREATE')
    expect(err.name).toBe('ERR_WORKSPACE_CREATE') // 既有 name=code 语义保持
  })

  it('details = data 附载原样（compensated 判据过网关不丢；data 缺席 = 空对象）', () => {
    const withData = new ProjectDomainError('ERR_COMPENSATION', '补偿失败', {
      workspaceId: 'ws-2',
      reason: 'r',
    })
    expect(withData.data).toEqual({ workspaceId: 'ws-2', reason: 'r' })
    expect(withData.details).toEqual({
      workspaceId: 'ws-2',
      reason: 'r',
    })
    const bare = new ProjectDomainError('ERR_PROJECT_WRITE', '写入失败')
    expect(bare.details).toEqual({})
  })

  it('四子类各带本码且满足官方结构判定（四码全过网关保真）', () => {
    const suspects: readonly [string, ProjectDomainError][] = [
      [
        'ERR_SUSPECTED_MOVE',
        new SuspectedMoveError({
          existingDir: 'Z:\\tasks\\x@bbbbbbbb',
          derivedDir: 'Z:\\tasks\\x@aaaaaaaa',
          guidance: 'g',
        }),
      ],
      ['ERR_WORKSPACE_CREATE', new WorkspaceCreateError('创建失败')],
      [
        'ERR_PROJECT_WRITE',
        new ProjectWriteError('写入失败', {
          compensated: { workspaceId: 'ws-3', reason: 'r' },
        }),
      ],
      ['ERR_COMPENSATION', new CompensationError('补偿失败')],
    ]
    for (const [code, err] of suspects) {
      expect(err.code).toBe(code)
      expect(remoteErrorShapeOf(err)).toEqual({
        code,
        message: err.message,
        details: expect.any(Object),
      })
    }
  })
})
