// dock-tabs 通道键同钉 pin（knowledge-plugin-migration 1.4——CT-KN-CH 双侧同钉）：
// knowledge 切片通道键与 contracts KNOWLEDGE_CHANNELS 本尊双侧同钉。传输面逐字 hash 对账
// 随 knowledge rpc-channels 瘦身退役（knowledge-typert-data-path 9——transport 五符号已删，
// dock-tabs 副本归 plugins-remediation-rpc-channels-single-source 另案收敛）。
import { describe, expect, it } from 'vitest'
import { KNOWLEDGE_CHANNELS } from '@dsh-forge/lib-api/channels'
import { createForgeRpcClient } from './rpc-channels.js'

describe('CT-KN-CH 通道键双侧同钉（dock-tabs 侧切片 = contracts 本尊）', () => {
  const noopTransport = async (): Promise<unknown> => ({ ok: true, data: null })
  const client = createForgeRpcClient(noopTransport)

  it('dock-tabs knowledge 切片键集合逐字 = KNOWLEDGE_CHANNELS 键', () => {
    expect(Object.keys(client.knowledge).sort()).toEqual(
      Object.keys(KNOWLEDGE_CHANNELS).sort(),
    )
  })
})
