// ctx 夹具：SpecHostContext 消费面桩（provide/register/事件面记录）与官方 Context 装载。
import { Context } from '@deepseek-ai/cordis'
import {
  FORGE_TASK_SETTLEMENTS_QUERY,
  type PluginEventEmit,
  type PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import type { SpecHostContext } from '../../host/faces.js'

export type SpecHostCtxStub = Partial<SpecHostContext>

export type ProvidedServiceValue = SpecHostContext[keyof SpecHostContext]

export type PluginEventHandler = Parameters<PluginEventOn>[1]

export interface SpecHostCtxStubCaptures {
  readonly ctx: SpecHostCtxStub
  readonly provided: Array<{
    readonly name: string
    readonly value: ProvidedServiceValue
  }>
  readonly registered: string[]
  readonly listeners: Map<string, PluginEventHandler[]>
  readonly emitSerial: (
    event: string,
    payload: Parameters<PluginEventEmit>[1],
  ) => ReturnType<PluginEventEmit>
}

export function createSpecHostCtxStub(
  opts: {
    tools?: boolean
    settlements?: boolean
    on?: boolean
  } = {},
): SpecHostCtxStubCaptures {
  const provided: SpecHostCtxStubCaptures['provided'] = []
  const registered: string[] = []
  const disposeFns: Array<() => void> = []
  const listeners = new Map<string, PluginEventHandler[]>()
  if (opts.settlements !== false) {
    listeners.set(FORGE_TASK_SETTLEMENTS_QUERY, [
      () => Promise.resolve({ matches: [], unmatched: [] }),
    ])
  }
  const ctx: SpecHostCtxStub = {
    reflect: {
      provide: (name: string, value: ProvidedServiceValue) =>
        provided.push({ name, value }),
      get: () => undefined,
    },
    emit: () => {},
  }
  if (opts.tools !== false) {
    ctx.tools = {
      register: (definition: { readonly name: string }) => {
        registered.push(definition.name)
        const dispose = () => {
          const at = registered.indexOf(definition.name)
          if (at >= 0) registered.splice(at, 1)
        }
        disposeFns.push(dispose)
        return dispose
      },
    }
  }
  ctx.systemPrompt = { section: () => () => {} }
  ctx.sessionProjections = {
    register: async () => ({ stateOf: () => ({ active: false, slug: null }) }),
  }
  if (opts.on !== false) {
    ctx.on = (event: string, handler: PluginEventHandler) => {
      const list = listeners.get(event) ?? []
      list.push(handler)
      listeners.set(event, list)
      return () => {
        const at = list.indexOf(handler)
        if (at >= 0) list.splice(at, 1)
      }
    }
  }
  const emitSerial = (
    event: string,
    payload: Parameters<PluginEventEmit>[1],
  ): ReturnType<PluginEventEmit> => {
    for (const handler of listeners.get(event) ?? []) {
      const response = handler(payload)
      if (response !== undefined) return response
    }
    return undefined
  }
  ctx.serial = emitSerial
  return { ctx, provided, registered, listeners, emitSerial }
}

export interface CommandsLayersStub {
  effect: (ctx: SpecHostCtxStub, action: () => () => void) => () => void
}

export interface CommandsRegistryStub {
  readonly layers?: CommandsLayersStub
  register(
    this: CommandsRegistryStub,
    definition: { readonly name: string },
  ): () => void
}

export function createServiceLifecycleContext(): Context {
  return new Context()
}
