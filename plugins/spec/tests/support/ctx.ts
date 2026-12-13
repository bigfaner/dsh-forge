// ctx 夹具：SpecHostContext 消费面桩（provide/register/事件面记录）与官方 Context 装载。
import { Context } from '@deepseek-ai/cordis'
import { SessionSeq } from '@deepseek-ai/dsh-session/types'
import type { TurnBoundaryProjection } from '@deepseek-ai/dsh-agent'
import {
  FORGE_TASK_SETTLEMENTS_QUERY,
  type PluginEventEmit,
  type PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import type { SpecHostContext } from '../../host/faces.js'

export type SpecHostCtxStub = Partial<SpecHostContext>

/** 官方 cordis serial 消费面（Pick<Context,'serial'>——泛型事件键，返回 Promisify） */
type SpecSerialFace = NonNullable<SpecHostContext['serial']>

export function turnBoundaryFace(
  openTurnStartSeq: number | null = null,
): SpecHostContext['agents'] {
  const projection: TurnBoundaryProjection = {
    openTurnStartSeq:
      openTurnStartSeq === null ? null : SessionSeq(openTurnStartSeq),
    lastStepStartSeq: null,
    lastStepBoundary: null,
    lastTurn: 0,
  }
  return {
    turnBoundaryOf: () => projection,
    get: () => undefined,
  }
}

export type ProvidedServiceValue = SpecHostContext[keyof SpecHostContext]

export type PluginEventHandler = Parameters<PluginEventOn>[1]

export interface SpecHostCtxStubCaptures {
  readonly ctx: SpecHostContext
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
    settlements?: boolean
    on?: boolean
    emit?: PluginEventEmit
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
  const reflect = createServiceLifecycleContext().reflect
  const realProvide = reflect.provide.bind(reflect)
  reflect.provide = (name: string, value: ProvidedServiceValue) => {
    provided.push({ name, value })
    return realProvide(name, value)
  }
  // ctx.serial 消费面：官方 serial 语义（异步派发、取首个非空应答）——监听表同步现查后
  // 以 Promise 承载应答（真实 cordis serial 返回 Promisify，消费方 await 后取值）。
  const serialFace: SpecSerialFace = (name, ...args) =>
    Promise.resolve(emitSerial(String(name), args[0]))
  const ctx: SpecHostContext = {
    reflect,
    emit: opts.emit ?? (() => {}),
    tools: {
      register: (definition: { readonly name: string }) => {
        registered.push(definition.name)
        const dispose = () => {
          const at = registered.indexOf(definition.name)
          if (at >= 0) registered.splice(at, 1)
        }
        disposeFns.push(dispose)
        return dispose
      },
      get: () => undefined,
    },
    agents: turnBoundaryFace(),
    workspaceRegistry: { list: () => [], get: () => undefined },
    systemPrompt: { section: () => () => {} },
    sessionProjections: {
      register: async () => ({
        stateOf: () => ({ active: false, slug: null }),
      }),
    },
    ...(opts.on === false
      ? {}
      : {
          on: (event: string, handler: PluginEventHandler) => {
            const list = listeners.get(event) ?? []
            list.push(handler)
            listeners.set(event, list)
            return () => {
              const at = list.indexOf(handler)
              if (at >= 0) list.splice(at, 1)
            }
          },
        }),
    serial: serialFace,
  }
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
