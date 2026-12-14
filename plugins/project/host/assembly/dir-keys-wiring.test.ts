// dirKeys 声明表装配 + 装配诊断桥接面单测（严格接收者真类替身——脱 this 裸调必抛）。
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import {
  FORGE_DIR_KEYS_DECLARED,
  FORGE_DIR_KEYS_REQUEST,
  FORGE_DIR_KEYS_WITHDRAWN,
  type DirKeysDeclaredPayload,
  type DirKeysEntryLocal,
  type DirKeysRequestPayload,
  type DirKeysWithdrawnPayload,
} from '@dsh-forge/lib-api/plugin-events'
import { DIAG_EVENT, type DiagEventPayload } from '@dsh-forge/lib-diag'
import { createAssemblyBootstrap } from './diag-bridge.js'
import { createDirKeysWiring } from './dir-keys-wiring.js'
import type { TypertAssemblyCtxFace } from './typert-remotes.js'
import type { ProjectPluginCtx } from './ctx-service-faces.js'
import type { SeamDiag } from './seams.js'

type StrictHostPayload =
  | DirKeysDeclaredPayload
  | DirKeysRequestPayload
  | DirKeysWithdrawnPayload
  | DiagEventPayload

class StrictHostEventFace extends Context {
  readonly emitted: Array<{
    readonly event: string
    readonly payload: StrictHostPayload
  }> = []
  private readonly listeners = new Map<
    string,
    Set<(payload: StrictHostPayload) => void>
  >()
  private readonly self = this
  emit(event: string, payload: StrictHostPayload): void {
    if (this !== this.self) throw new TypeError('emit: receiver lost')
    this.emitted.push({ event, payload })
  }
  on(event: string, handler: (payload: StrictHostPayload) => void): () => void {
    if (this !== this.self) throw new TypeError('on: receiver lost')
    let set = this.listeners.get(event)
    if (set === undefined) {
      set = new Set()
      this.listeners.set(event, set)
    }
    set.add(handler)
    const observed = set
    return () => {
      observed.delete(handler)
    }
  }
  trigger(event: string, payload: StrictHostPayload): void {
    for (const handler of this.listeners.get(event) ?? []) handler(payload)
  }
  listenerCount(event: string): number {
    return this.listeners.get(event)?.size ?? 0
  }
}

function hostFace(): { face: ProjectPluginCtx; strict: StrictHostEventFace } {
  const strict = new StrictHostEventFace()
  return { face: strict, strict }
}

const DIR_KEY_ENTRY: DirKeysEntryLocal = {
  description: '测试目录键',
  deps: ['spec.base'],
  resolve: () => '/tmp/forge',
}

describe('createDirKeysWiring（严格接收者替身——on/emit 提取保接收者）', () => {
  it('declared/withdrawn 监听挂接 + 启动 request 广播（onFace 以 face 为接收者调用）', () => {
    const { face, strict } = hostFace()
    const diag = vi.fn<SeamDiag>()
    const declareDiag = vi.fn()
    const wiring = createDirKeysWiring(face, diag, declareDiag)
    expect(strict.listenerCount(FORGE_DIR_KEYS_DECLARED)).toBe(1)
    expect(strict.listenerCount(FORGE_DIR_KEYS_WITHDRAWN)).toBe(1)
    expect(diag).not.toHaveBeenCalled()
    expect(
      strict.emitted.some(({ event }) => event === FORGE_DIR_KEYS_REQUEST),
    ).toBe(true)
    expect(wiring.table.snapshot()).toEqual([])
  })

  it('declared 事件落表 + 变化回调（refresh 钩子触发）；withdrawn 删行', () => {
    const { face, strict } = hostFace()
    const diag = vi.fn<SeamDiag>()
    const declareDiag = vi.fn()
    const wiring = createDirKeysWiring(face, diag, declareDiag)
    let refreshes = 0
    wiring.setRefreshForgePaths(() => {
      refreshes += 1
      return true
    })
    const declared: DirKeysDeclaredPayload = {
      declarer: 'spec',
      entries: { 'spec.session-dir': DIR_KEY_ENTRY },
    }
    strict.trigger(FORGE_DIR_KEYS_DECLARED, declared)
    expect(wiring.table.snapshot()).toEqual([
      {
        source: 'spec',
        entries: { 'spec.session-dir': DIR_KEY_ENTRY },
      },
    ])
    expect(refreshes).toBe(1)
    const withdrawn: DirKeysWithdrawnPayload = { declarer: 'spec' }
    strict.trigger(FORGE_DIR_KEYS_WITHDRAWN, withdrawn)
    expect(wiring.table.snapshot()).toEqual([])
    expect(refreshes).toBe(2)
  })

  it('malformed 条目跳过（warn 诊断）不落表，合法条目照常落', () => {
    const { face, strict } = hostFace()
    const diag = vi.fn<SeamDiag>()
    const declareDiag = vi.fn()
    const wiring = createDirKeysWiring(face, diag, declareDiag)
    const malformed: DirKeysEntryLocal = {
      description: '缺 resolve',
      deps: [],
      resolve: DIR_KEY_ENTRY.resolve,
    }
    Reflect.deleteProperty(malformed, 'resolve')
    strict.trigger(FORGE_DIR_KEYS_DECLARED, {
      declarer: 'spec',
      entries: { 'spec.bad': malformed, 'spec.good': DIR_KEY_ENTRY },
    } satisfies DirKeysDeclaredPayload)
    expect(declareDiag).toHaveBeenCalledTimes(1)
    expect(wiring.table.snapshot()[0]!.entries['spec.bad']).toBeUndefined()
    expect(typeof wiring.table.snapshot()[0]!.entries['spec.good']).toBe(
      'object',
    )
  })
})

describe('createAssemblyBootstrap（严格接收者替身——emit 提取保接收者）', () => {
  it('diagEmit 发射直达 StrictHostEventFace（DIAG_EVENT + process main），不被 fallback 吞掉', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const strict = new StrictHostEventFace()
    const face = strict as Context & TypertAssemblyCtxFace
    const bridge = createAssemblyBootstrap(
      face,
      { forgeHome: 'Z:/home/forge' },
      vi.fn<SeamDiag>(),
    )
    expect(typeof bridge.diagEmit).toBe('function')
    bridge.diagEmit!({ event: 'probe', level: 'warn', message: 'm' })
    expect(strict.emitted).toHaveLength(1)
    expect(strict.emitted[0]!.event).toBe(DIAG_EVENT)
    expect(strict.emitted[0]!.payload).toEqual(
      expect.objectContaining({
        event: 'probe',
        level: 'warn',
        process: 'main',
      }),
    )
    expect(warn).not.toHaveBeenCalled()
  })
})
