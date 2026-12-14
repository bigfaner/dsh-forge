// forgeSettings 缺席诊断留痕（依赖声明清账——可降级依赖缺席补 warn）：
// settingsReadFaceOf 缺席 warn 去重状态落实例闭包——同一实例内多次触发仍只有一条。
// 替身 ctx（reflect.get 恒 undefined + emit 捕获诊断面）下连调 settings.get() 三次，
// 断言诊断面恰一条 warn 且 event 非空。
import { describe, expect, it } from 'vitest'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import { settingsReadFaceOf } from '../../host/index.js'
import type { HostCtxFace } from '../../host/faces.js'

describe('forgeSettings 缺席诊断留痕（依赖声明清账——可降级依赖缺席补 warn）', () => {
  it('替身 ctx 下连调 settings.get() 三次：诊断面恰一条 warn 且 event 非空（实例闭包去重）', async () => {
    const payloads: DiagEventPayload[] = []
    const ctx: HostCtxFace = {
      reflect: {
        provide() {},
        get(_name: string) {
          return undefined
        },
      },
      emit(_event: string, payload: DiagEventPayload) {
        payloads.push(payload)
      },
    }
    const settings = settingsReadFaceOf(ctx)
    await settings.get()
    await settings.get()
    await settings.get()
    const warns = payloads.filter(
      (p) => p.level === 'warn' && p.event === 'task-loop-settings-read',
    )
    expect(warns, '同一实例三次触发恰一条 warn').toHaveLength(1)
    const only = warns.at(0)
    if (only === undefined)
      throw new Error('expected exactly one settings-read warn')
    expect(only.event).not.toBe('')
    expect(only.message).not.toBe('')
    // 其余诊断面零 warn 噪声（三调只欠一条）
    expect(payloads.filter((p) => p.level === 'warn')).toHaveLength(1)
  })

  it('不同实例各计各的去重——新实例再次缺席仍发一条新 warn', async () => {
    const warns: DiagEventPayload[] = []
    const ctx: HostCtxFace = {
      reflect: { provide() {}, get: () => undefined },
      emit(_event: string, payload: DiagEventPayload) {
        if (payload.level === 'warn') warns.push(payload)
      },
    }
    await settingsReadFaceOf(ctx).get()
    await settingsReadFaceOf(ctx).get()
    expect(warns).toHaveLength(2)
  })
})
