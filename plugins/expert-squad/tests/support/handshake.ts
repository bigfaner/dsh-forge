// 双向握手集成夹具：fake 事件总线（emit = serial 同形——同步派发、取首个非空应答）与装配 ctx 窄面。
import type {
  PluginEventEmit,
  PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import expertSquadPlugin from '../../host/index.js'
import type { ConnectionLike } from '../../host/routes.js'
import type { Context } from '@deepseek-ai/cordis'
import type { ExpertsService } from '../../host/registry.js'

export type SquadCtx = Parameters<typeof expertSquadPlugin>[0]

export type Dispose = () => void

export type EffectCallback = () => void | Dispose

export interface SquadCtxMembers {
  readonly connection?: ConnectionLike
  readonly reflect?: {
    provide(name: string, value: ExpertsService): Dispose
  }
  readonly on?: PluginEventOn
  readonly events?: { on: PluginEventOn }
  readonly emit?: PluginEventEmit
  readonly effect?: (dispose: Dispose) => void
}

export function fakeSquadCtx(members: SquadCtxMembers): SquadCtx {
  return Object.assign({} as SquadCtx, members)
}

export function fakeContext(): Context {
  return {} as Context
}

/** 装配替身 ctx：官方 Context 消费切片——空 Context 之上按需覆盖成员（运行时仅子集行为，
 * 依赖缺席径由插件自身降级语义承担）。 */
export function stubCtx<T extends object>(members: T): Context {
  return Object.assign({} as Context, members)
}

/** fake 事件总线：serial 同形 emit（同步派发、取首个非空应答——含 Promise）；on 挂接。 */
export function makeEventBus(): { on: PluginEventOn; emit: PluginEventEmit } {
  const listeners = new Map<string, Array<Parameters<PluginEventOn>[1]>>()
  const on: PluginEventOn = (event, listener) => {
    const list = listeners.get(event) ?? []
    list.push(listener)
    listeners.set(event, list)
    return () => {
      const at = list.indexOf(listener)
      if (at >= 0) list.splice(at, 1)
    }
  }
  const emit: PluginEventEmit = async (event, payload) => {
    for (const listener of listeners.get(event) ?? []) {
      const response = await listener(payload)
      if (response !== undefined && response !== null && response !== false)
        return response
    }
    return undefined
  }
  return { on, emit }
}

export type { PluginEventEmit, PluginEventOn }
