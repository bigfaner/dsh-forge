// rpc-channels.ts 瘦身导出面 pin（knowledge-typert-data-path 9）：preload 与 connection
// 运输面退役防回流——源码文本断言被删符号零在场 + 保留面四符号在场 + 三个退役 pin 文件
// 不存在。四码到 rpcUiState 的映射逐码断言（ERR_ENTRY_NOT_FOUND / ERR_WORKSPACE_NOT_REGISTERED
// 为服务层 owner 码；invalid-request / internal 为端点码——不在 ErrorCode 池，断言兜底径）。
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  RPC_UI_STATE_BY_CODE,
  RpcClientError,
  rpcUiState,
  type RpcUiStateKind,
} from './rpc-channels.js'

const UI_DIR = fileURLToPath(new URL('.', import.meta.url))

const source = readFileSync(join(UI_DIR, 'rpc-channels.ts'), 'utf8')

describe('导出面 pin：preload 与 connection 运输面退役（源码文本防回流）', () => {
  it.each([
    'preloadTransport',
    'preloadRpcClientFactory',
    'ForgeTransport',
    'createForgeRpcClient',
    'invokeRpc',
    'ForgeProjectsRpc',
    'ForgeRpcClient',
    'connectionRpcTransport',
    'connectionRpcClientFactory',
    'resolveRpcClientFactory',
    'installDefaultRpcClientFactory',
    'currentDefaultRpcClientFactory',
    'installedDefaultFactory',
    "from '../shared/connection-rpc.js'",
  ])('被删符号 %s 零在场', (name) => {
    expect(source).not.toContain(name)
  })

  it('保留面四符号在场（RpcClientError 再导出 + 状态表 + rpcUiState + factory 类型）', () => {
    expect(source).toContain("export { RpcClientError } from './rpc.js'")
    expect(source).toContain('export type RpcUiStateKind')
    expect(source).toContain('export const RPC_UI_STATE_BY_CODE')
    expect(source).toContain('export function rpcUiState')
    expect(source).toContain('export type RpcClientFactory')
  })

  it('退役 pin 三文件不存在', () => {
    for (const f of [
      'channels-pin.test.ts',
      'rpc-connection-transport.test.ts',
      'default-client-pin.test.ts',
    ]) {
      expect(existsSync(join(UI_DIR, f)), `${f} 已退役`).toBe(false)
    }
  })
})

describe('四码到 rpcUiState 映射（改前逐码一致）', () => {
  it.each([
    ['ERR_ENTRY_NOT_FOUND', 'empty-state'],
    ['ERR_WORKSPACE_NOT_REGISTERED', 'error-bar'],
  ] as const)('%s → %s（映射表落点态逐码）', (code, state) => {
    expect(RPC_UI_STATE_BY_CODE[code]).toBe(state)
    expect(rpcUiState(code)).toBe(state)
  })

  it('RpcClientError 保留 code（typed error 反序列化保真）', () => {
    const error = new RpcClientError({
      code: 'ERR_ENTRY_NOT_FOUND',
      message: 'entry missing',
    })
    expect(error.code).toBe('ERR_ENTRY_NOT_FOUND')
    expect(error.message).toBe('entry missing')
    expect(error.name).toBe('RpcClientError')
  })

  it('端点码 invalid-request / internal 不在映射表——兜底收敛 error-bar（传输层码永无裸泄漏）', () => {
    // gateway/端点码不在 ErrorCode 池（类型面排除）——运行期兜底语义以查表缺席表达
    const transportCodes = ['invalid-request', 'internal']
    for (const code of transportCodes) {
      expect(
        RPC_UI_STATE_BY_CODE[code as keyof typeof RPC_UI_STATE_BY_CODE],
      ).toBeUndefined()
      expect(rpcUiState(code as keyof typeof RPC_UI_STATE_BY_CODE)).toBe(
        'error-bar' satisfies RpcUiStateKind,
      )
    }
  })
})
