// task-loop 装配测试共享 typed ctx 桩（零逃逸 typed 面单源）。
// 接收者语义：provide/serial 为真方法（this === ctx 校验，脱 this 裸调必抛）；
// emit/on 不施校验——生产消费面存在裸提取径（host/index.ts dirKeys onOf 裸调、host/faces.ts
// createDiagEmitter 裸调 ctx.emit），其安全性由 cordis 4.1.0 mixin 预绑定承担（cordis
// lib/index.js mixin 逐键 Reflect.get → value.bind(...)），替身施校验只会对生产行为假红。
import { CommandId } from '@deepseek-ai/dsh-commands'
import type { Context } from '@deepseek-ai/cordis'
import type {
  CommandDefinition,
  CommandInvocation,
} from '@deepseek-ai/dsh-commands'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { FORGE_PROJECT_PORTS_QUERY } from '@dsh-forge/lib-api/plugin-events'
import type {
  HostCtxFace,
  HostEventPayload,
  HostEventResult,
} from '../../host/faces.js'
import {
  initForgeScheduleState,
  type ForgeScheduleState,
} from '../../host/schedule/projection.js'
import type { ForgeScheduleProjectionHandle } from '../../host/schedule/projection.js'
import type { ForgePromptSection } from '../../host/prompt/test-discipline.js'
import type { TaskToolDefinitionFace } from '../../host/tools/faces.js'

/** inject 消费回调（host/index.ts 官方 inject 缝投影——commands 窄面单源）与其 scope 形 */
export type AssemblyInjectCallback = Parameters<
  NonNullable<HostCtxFace['inject']>
>[1]
export type AssemblyCommandsScope = Parameters<AssemblyInjectCallback>[0]

/**
 * 必要依赖三成员（tools / systemPrompt / sessionProjections——cordis inject 声明保证装配后
 * 在场）的最小替身：夹具不关心其交互时展开注入；夹具自带同名成员时置于其后覆盖。
 */
export function necessarySeamsStub(): Pick<
  HostCtxFace,
  'tools' | 'systemPrompt' | 'sessionProjections'
> {
  return {
    tools: {
      register(): () => void {
        return () => {}
      },
    },
    systemPrompt: {
      section(): () => void {
        return () => {}
      },
    },
    sessionProjections: {
      register(): PromiseLike<ForgeScheduleProjectionHandle> {
        return Promise.resolve({
          stateOf: (): ForgeScheduleState => initForgeScheduleState(),
        })
      },
    },
  }
}

export interface AssemblyEmitted {
  readonly event: string
  readonly payload: HostEventPayload
}

export interface AssemblyCtxOptions {
  /** serial 查询应答缝（forge/project-ports-query 之外的事件按此应答） */
  readonly respond?: (
    event: string,
    payload: HostEventPayload,
  ) => HostEventResult
  /** forge/project-ports-query 应答体（ports 表快照应答——测试侧直填端口键） */
  readonly ports?: () => HostEventPayload
  readonly portsNoAnswer?: boolean
  readonly get?: (name: string) => HostEventResult
  readonly projectionState?: () => ForgeScheduleState
  readonly deferInjects?: boolean
  readonly noInject?: boolean
  readonly noSerial?: boolean
}

export interface AssemblyCtxHandle {
  readonly ctx: HostCtxFace
  readonly emitted: AssemblyEmitted[]
  readonly listeners: Map<
    string,
    Set<(payload: HostEventPayload) => HostEventResult>
  >
  readonly services: Map<string, HostEventResult>
  readonly tools: TaskToolDefinitionFace[]
  readonly sections: ForgePromptSection[]
  readonly mountedPlugins: string[]
  readonly commands: CommandDefinition[]
  readonly commandsFace: NonNullable<AssemblyCommandsScope['commands']>
  readonly commandsDisposed: () => readonly boolean[]
  readonly toolsDisposed: () => readonly boolean[]
  readonly pendingInjects: Array<{
    readonly key: string
    readonly cb: AssemblyInjectCallback
  }>
  readonly ports: Map<string, HostEventPayload>
  readonly projectionsRegistered: () => number
  readonly trigger: (event: string, payload: HostEventPayload) => void
  readonly activateInjects: (scope: AssemblyCommandsScope) => void
}

export function createAssemblyCtx(
  options: AssemblyCtxOptions = {},
): AssemblyCtxHandle {
  const services = new Map<string, HostEventResult>()
  const listeners = new Map<
    string,
    Set<(payload: HostEventPayload) => HostEventResult>
  >()
  const emitted: AssemblyEmitted[] = []
  const tools: TaskToolDefinitionFace[] = []
  const sections: ForgePromptSection[] = []
  const mountedPlugins: string[] = []
  const commands: CommandDefinition[] = []
  const pendingInjects: Array<{
    key: string
    cb: AssemblyInjectCallback
  }> = []
  const ports = new Map<string, HostEventPayload>()
  const toolsDisposed: boolean[] = []
  const commandsDisposed: boolean[] = []
  let projectionsRegistered = 0
  const commandsFace = {
    layers: {},
    register(
      this: { layers?: AssemblyCommandsScope['commands'] },
      definition: CommandDefinition,
    ): () => void {
      if (this?.layers === undefined)
        throw new TypeError(
          "Cannot read properties of undefined (reading 'layers')",
        )
      commands.push(definition)
      commandsDisposed.push(false)
      return () => {
        commandsDisposed[commands.indexOf(definition)] = true
      }
    },
  } as NonNullable<AssemblyCommandsScope['commands']>
  const ctx: HostCtxFace = {
    emit(event: string, payload: HostEventPayload): HostEventResult {
      emitted.push({ event, payload })
      return undefined
    },
    on(
      event: string,
      handler: (payload: HostEventPayload) => HostEventResult,
    ): () => void {
      const set = listeners.get(event) ?? new Set()
      set.add(handler)
      listeners.set(event, set)
      return () => {}
    },
    ...(options.noSerial === true
      ? {}
      : {
          serial(
            this: HostCtxFace,
            event: string,
            payload: HostEventPayload,
          ): HostEventResult {
            if (this !== ctx) throw new TypeError('serial: receiver lost')
            if (event === FORGE_PROJECT_PORTS_QUERY) {
              return Promise.resolve(
                options.portsNoAnswer === true
                  ? undefined
                  : Object.fromEntries(ports),
              )
            }
            return Promise.resolve(options.respond?.(event, payload))
          },
        }),
    get: options.get ?? ((name: string) => services.get(name)),
    ...(options.noInject === true
      ? {}
      : {
          inject(
            deps: readonly string[],
            cb: AssemblyInjectCallback,
          ): HostEventResult {
            const key = deps[0]
            if (key === undefined) return undefined
            if (key === 'commands' && options.deferInjects !== true) {
              cb({ commands: commandsFace })
              return undefined
            }
            pendingInjects.push({ key, cb })
            return undefined
          },
        }),
    plugin(named: { name: string }): HostEventResult {
      mountedPlugins.push(named.name)
      return undefined
    },
    tools: {
      register(definition: TaskToolDefinitionFace): () => void {
        tools.push(definition)
        toolsDisposed.push(false)
        return () => {
          toolsDisposed[tools.indexOf(definition)] = true
        }
      },
      schemas: () => [],
    },
    systemPrompt: {
      section(section: ForgePromptSection): () => void {
        sections.push(section)
        return () => {}
      },
    },
    sessionProjections: {
      register(
        definition: HostEventPayload,
      ): PromiseLike<ForgeScheduleProjectionHandle> {
        projectionsRegistered += 1
        void definition
        const readState =
          options.projectionState ??
          ((): ForgeScheduleState => initForgeScheduleState())
        return Promise.resolve({
          stateOf: (): ForgeScheduleState => readState(),
        })
      },
    },
  }
  return {
    ctx,
    emitted,
    listeners,
    services,
    tools,
    sections,
    mountedPlugins,
    commands,
    commandsFace,
    commandsDisposed: () => commandsDisposed,
    toolsDisposed: () => toolsDisposed,
    pendingInjects,
    ports,
    projectionsRegistered: () => projectionsRegistered,
    trigger: (event, payload) => {
      for (const handler of listeners.get(event) ?? []) handler(payload)
    },
    activateInjects: (scope: AssemblyCommandsScope) => {
      for (const pending of pendingInjects.splice(0)) pending.cb(scope)
    },
  }
}

/** 官方 cordis Context → HostCtxFace 面投影（真 Context 装配专用） */
export function hostFaceOf(ctx: Context): HostCtxFace {
  return ctx as HostCtxFace
}

export interface AgentStubSpec {
  readonly id: string
  readonly cwd?: string
  readonly origin?: string
  readonly createdAt?: number
  readonly append?: (type: string, data: HostEventPayload) => void
  readonly steer?: (message: HostEventPayload) => void
  readonly get?: HostCtxFace['get']
}

/** typed Agent/CommandInvocation 替身（Object.assign 部分装配——未消费成员保持缺席，替身只落测试进程） */
export function agentStubOf(spec: AgentStubSpec): Agent {
  const agent: Agent = Object.create(null)
  const session: Agent['session'] = Object.create(null)
  Object.assign(session, {
    id: spec.id,
    header: {
      ...(spec.cwd !== undefined ? { cwd: spec.cwd } : {}),
      ...(spec.origin !== undefined ? { origin: spec.origin } : {}),
      ...(spec.createdAt !== undefined ? { createdAt: spec.createdAt } : {}),
    },
    ...(spec.append !== undefined ? { append: spec.append } : {}),
  })
  Object.assign(agent, {
    id: spec.id,
    session,
    ctx: { get: spec.get ?? (() => undefined) },
    ...(spec.steer !== undefined ? { steer: spec.steer } : {}),
  })
  return agent
}

export function commandInvocationOf(input: {
  readonly agent: Agent
  readonly rawInput?: string
}): CommandInvocation {
  const invocation: CommandInvocation = Object.create(null)
  Object.assign(invocation, {
    commandId: CommandId('assembly-test'),
    agent: input.agent,
    rawInput: input.rawInput ?? '',
    attachments: [],
    signal: new AbortController().signal,
  })
  return invocation
}
