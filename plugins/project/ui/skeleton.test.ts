import { describe, expect, it } from 'vitest'
import { apply as clientApply, projectClient } from './index.js'

describe('client 半 bundle 声明结构镜像（cordis Loader / plugin-manager 识别面）', () => {
  it('client 半为组合 apply 插件面（DI 库件 → 真机 invalid plugin）', () => {
    expect(projectClient.apply).toBeTypeOf('function')
    expect(clientApply).toBeTypeOf('function')
  })

  it('client 静态 inject 边含 uiConversation（bug 2dde7c9e 候选 A——entry fiber 依赖表 Loader 级等待，官方 ui-secret-mask 同配方先例）', () => {
    expect(projectClient.inject).toContain('uiConversation')
  })
})
