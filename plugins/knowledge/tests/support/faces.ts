// knowledge 测试替身构造面（官方消费面按真实类型装配——零逃逸）。
import type {
  PluginEventEmit,
  PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import type { KnowledgeContextFace } from '../../host/tools/faces.js'

export interface BusStub {
  readonly emit?: PluginEventEmit
  readonly on?: PluginEventOn
}

export interface ContextStubExtras {
  readonly tools?: KnowledgeContextFace['tools']
  readonly reflect?: KnowledgeContextFace['reflect']
}

export function expertBusContext(
  bus: BusStub,
  extras?: ContextStubExtras,
): KnowledgeContextFace {
  const ctx: KnowledgeContextFace = Object.create(null)
  Object.assign(ctx, {
    tools: extras?.tools ?? { register: () => () => {} },
    systemPrompt: { section: () => () => {} },
    workspaceRegistry: { list: () => [], get: () => undefined },
    ...(extras?.reflect !== undefined ? { reflect: extras.reflect } : {}),
    ...bus,
  })
  return ctx
}
