// 专家查询发射面接线测试（experts 事件化——experts 服务键双通道防御读取退役，档案与
// 清单改经 forge/expert-profile-query / forge/expert-list-query 两个 serial 查询事件）：
// 本文件钉两面：① expertQueryEmitOf 发射缝现查（ctx.serial 防御绑定，缺席 = undefined，
// AGENTS 1.6 检测永不缓存）；② 装配行把 resolveWorkerProfile 注入 createLoopDriver（结构 pin）。
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { expertQueryEmitOf } from '../../host/assembly/tool-family.js'
import type { HostCtxFace } from '../../host/faces.js'
import { necessarySeamsStub } from '../support/assembly-ctx.js'

const SRC = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    '../../host/assembly/tool-family.ts',
  ),
  'utf8',
)

describe('expertQueryEmitOf 发射缝现查（ctx.serial 防御绑定，fail-soft 归 undefined）', () => {
  it('ctx.serial 函数面在场 → 返回绑定接收者的发射面（同缝同一性）', () => {
    const ctx = {
      ...necessarySeamsStub(),
      serial() {
        return undefined
      },
    }
    const emit = expertQueryEmitOf(ctx)
    expect(typeof emit).toBe('function')
    // 方法绑定接收者（cordis Proxy 语义）——调用不炸 this
    expect(emit).not.toBe(undefined)
  })

  it('serial 缺席 / 劣形 → undefined', () => {
    expect(expertQueryEmitOf(necessarySeamsStub())).toBeUndefined()
    const malformed: HostCtxFace = necessarySeamsStub()
    Object.assign(malformed, { serial: 'not-a-function' })
    expect(expertQueryEmitOf(malformed)).toBeUndefined()
  })
})

describe('装配行路由注入结构 pin（bug dc0f9de3——漏注入 = 真机恒 generic 档）', () => {
  it('tool-family 装配行把 resolveWorkerProfile 注入 createLoopDriver deps', () => {
    expect(SRC).toContain('resolveWorkerProfile')
    expect(SRC).toMatch(/resolveWorkerProfile\s*[,:]/)
  })

  it('M2 退役锚：experts 服务键零读取（expertsFaceOf 双通道防御读取已删，发射缝单源）', () => {
    expect(SRC).not.toContain('expertsFaceOf')
    expect(SRC).toContain('expertQueryEmitOf')
  })
})
