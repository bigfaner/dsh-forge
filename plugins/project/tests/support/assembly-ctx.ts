// project 装配测试共享夹具（host/index*.test.ts 六个装配测试共用——零逃逸 typed ctx 桩）：
// fakeRegistry 替身 + createAssemblyCtx 三形制（独立装配态 / inject 门守卫代理 / 集成态）。
import type { ProjectsServicePort } from '@dsh-forge/lib-api/ports'
import {
  FORGE_PROJECT_PORTS_QUERY,
  type PluginEventOn,
  type ProjectPortsSnapshot,
} from '@dsh-forge/lib-api/plugin-events'
import { WorkspaceId, type Workspace } from '@deepseek-ai/dsh-workspace'
import type { WorktreeIdentityAssembly } from '../../host/assembly/worktree-identity.js'
import type { GitWorktreeServiceFace } from '../../host/worktrees/index.js'
import type { OfficialRegistryFace } from '../../host/projects/registry-adapter.js'
import projectPlugin from '../../host/index.js'

/** 插件装配 ctx 参数面（host/index.ts ProjectPluginCtx 单源投影） */
export type ProjectAssemblyCtx = Parameters<typeof projectPlugin>[0]

/** 装配期 provide 面收集的服务（identity 产物 / gitWorktree 能力——typed 收集） */
type ProvidedService = WorktreeIdentityAssembly | GitWorktreeServiceFace

/** core forgeProjects 投影窄面（毒桩可满足——插件零消费判据面） */
export type CoreProjectsFace = Pick<
  ProjectsServicePort,
  | 'listProjects'
  | 'getProject'
  | 'registerProject'
  | 'updateProject'
  | 'deleteProject'
  | 'findProjectIdByWorkspace'
>

type QueryHandler = Parameters<PluginEventOn>[1]

export interface AssemblyCtxHandle {
  readonly ctx: ProjectAssemblyCtx
  readonly portsOf: () => ProjectPortsSnapshot
  readonly providedIdentity: () => WorktreeIdentityAssembly | undefined
}

export function fakeWorkspaceEntity(
  id: string,
  path: string,
  title: string,
): Workspace {
  return {
    id: WorkspaceId(id),
    path,
    title,
    createdAt: '',
    updatedAt: '',
    sessionIds: [],
    setTitle: async () => {},
    attachSession: async () => {},
    insertSessionBefore: async () => {},
    detachSession: async () => {},
    status: async () => 'ok',
  }
}

/** fake registry（官方 WorkspaceRegistry 五动词签名——create 派发 id、get/resolveByPath 现查） */
export function fakeRegistry(): OfficialRegistryFace {
  const registry = new Map<string, Workspace>()
  let seq = 0
  return {
    list: () => [...registry.values()],
    get: (id) => registry.get(id),
    create: async (path, title) => {
      const found = [...registry.values()].find((w) => w.path === path)
      if (found !== undefined) return found
      const id = `ws-${++seq}`
      const w = fakeWorkspaceEntity(id, path, title ?? path)
      registry.set(id, w)
      return w
    },
    delete: async (id) => registry.delete(id),
    resolveByPath: async (path) =>
      [...registry.values()].find((w) => w.path === path),
  }
}

/**
 * typed 装配 ctx 桩（三形制）：缺省 = 独立装配态（reflect 面 + workspaceRegistry，零顶层
 * provide/get——identity 不自注入，与既有桩语义逐位一致）；gateInject = cordis inject 门
 * 守卫代理（provide/get/reflect/on 直通，inject 声明外服务名恒 undefined）；topProvide =
 * 顶层 provide 面（identity provide 缝消费）；coreProjects = reflect.get('forgeProjects')
 * 覆写（毒桩形状）。on 捕获 project-ports-query 查询监听（M2 五缝消费面）。
 */
export function createAssemblyCtx(options: {
  readonly workspaceRegistry?: OfficialRegistryFace
  readonly gateInject?: boolean
  readonly topProvide?: boolean
  readonly coreProjects?: CoreProjectsFace
}): AssemblyCtxHandle {
  const provided = new Map<string, ProvidedService>()
  const queryListeners: QueryHandler[] = []
  const on: PluginEventOn = (event, handler) => {
    if (event === FORGE_PROJECT_PORTS_QUERY) queryListeners.push(handler)
    return () => undefined
  }
  const provide = (name: string, value?: ProvidedService): void => {
    if (value !== undefined) provided.set(name, value)
  }
  const reflectGet = (
    name: string,
  ): ProvidedService | CoreProjectsFace | undefined =>
    name === 'forgeProjects' && options.coreProjects !== undefined
      ? options.coreProjects
      : provided.get(name)
  const reflect = { provide, get: reflectGet }
  if (options.gateInject === true) {
    const target: ProjectAssemblyCtx = Object.assign({} as ProjectAssemblyCtx, {
      workspaceRegistry: options.workspaceRegistry,
    })
    const ctx: ProjectAssemblyCtx = new Proxy(target, {
      get(t, prop, receiver) {
        if (prop === 'provide') return provide
        if (prop === 'get') return reflectGet
        if (prop === 'reflect') return reflect
        if (prop === 'on') return on
        // inject 门：仅插件 inject 声明过的服务名放行（cordis get handler 同判据）
        if (typeof prop === 'string' && !projectPlugin.inject.includes(prop)) {
          return undefined
        }
        return Reflect.get(t, prop, receiver)
      },
    })
    return finalize(ctx, queryListeners, provided)
  }
  const ctx: ProjectAssemblyCtx = Object.assign({} as ProjectAssemblyCtx, {
    workspaceRegistry: options.workspaceRegistry,
    provide: options.topProvide === true ? provide : undefined,
    reflect,
    on,
  })
  return finalize(ctx, queryListeners, provided)
}

function finalize(
  ctx: ProjectAssemblyCtx,
  queryListeners: QueryHandler[],
  provided: Map<string, ProvidedService>,
): AssemblyCtxHandle {
  return {
    ctx,
    portsOf: () => {
      const handler = queryListeners.at(-1)
      if (handler === undefined)
        throw new Error('project-ports-query 监听未挂接')
      return handler({}) as ProjectPortsSnapshot
    },
    providedIdentity: () => {
      const value = provided.get('forgeWorktreeIdentity')
      return value !== undefined && 'resolveProject' in value
        ? value
        : undefined
    },
  }
}
