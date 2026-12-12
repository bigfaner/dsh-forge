// rpc-channels.ts 退役防回流 pin：RpcClientError / RpcClientFactory 单源 = ui/rpc.js，
// ui-state 全码表单源 = @dsh-forge/lib-ui/rpc-ui-state；owner 码映射逐码断言，
// invalid-request / internal 端点码不在 ErrorCode 池（断言兜底径）。
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  RPC_UI_STATE_BY_CODE,
  rpcUiState,
  type RpcUiStateKind,
} from '@dsh-forge/lib-ui/rpc-ui-state'
import { RpcClientError, type RpcClientFactory } from './rpc.js'

const UI_DIR = fileURLToPath(new URL('.', import.meta.url))

const rpcSource = readFileSync(join(UI_DIR, 'rpc.ts'), 'utf8')

describe('rpc-channels.ts 退役（源码文本防回流）', () => {
  /** 全 ui 源码（防回流扫描面；本 pin 自身携带退役符号清单故排除） */
  const uiSources = readdirSync(UI_DIR)
    .filter(
      (f) =>
        f !== 'rpc-channels-surface.test.ts' &&
        (f.endsWith('.ts') || f.endsWith('.tsx')),
    )
    .map((f) => readFileSync(join(UI_DIR, f), 'utf8'))
    .join('\n')

  it('rpc-channels.ts 文件不存在', () => {
    expect(existsSync(join(UI_DIR, 'rpc-channels.ts'))).toBe(false)
  })

  it('包内零 rpc-channels import 残留', () => {
    const residuals: string[] = []
    for (const f of readdirSync(UI_DIR)) {
      if (f === 'rpc-channels-surface.test.ts') continue
      if (!f.endsWith('.ts') && !f.endsWith('.tsx')) continue
      if (
        readFileSync(join(UI_DIR, f), 'utf8').includes("from './rpc-channels")
      )
        residuals.push(f)
    }
    expect(residuals, 'rpc-channels import 残留零在场').toEqual([])
  })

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
    expect(uiSources).not.toContain(name)
  })

  it('RpcClientFactory 迁入 rpc.ts 再导出', () => {
    expect(rpcSource).toContain('export type RpcClientFactory')
    expect(rpcSource).toContain('export { RpcClientError }')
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

describe('rpcUiState 经 @dsh-forge/lib-ui/rpc-ui-state 正常映射', () => {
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

  it('RpcClientFactory 可构造 KnowledgeRpcClient（迁移后消费面取法不变）', () => {
    const factory: RpcClientFactory = () => ({
      knowledge: {
        browse: () => Promise.resolve([]),
        listEntries: () => Promise.resolve([]),
        entryDetail: () => Promise.reject(new Error('unused in pin')),
        heat: () => Promise.resolve([]),
        sessionRecall: () => Promise.resolve([]),
        entryAction: () => Promise.reject(new Error('unused in pin')),
        recallFeedback: () => Promise.reject(new Error('unused in pin')),
      },
      namespaces: {
        listNamespaces: () => Promise.resolve([]),
        getNamespace: () => Promise.reject(new Error('unused in pin')),
      },
    })
    expect(typeof factory()).toBe('object')
  })
})
