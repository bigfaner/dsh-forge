// registry-adapter——官方 workspaceRegistry 注入缝（plugin-project 1.10，code-design §2）：
// 注册域三方一致性链条（register / reconcile / queries）统一消费本窄端口 ProjectRegistryPort；
// 官方 Workspace/WorkspaceRegistry 按官方类型 Pick 投影消费（type-only import
// @deepseek-ai/dsh-workspace——AGENTS 官方服务取法裁决：零结构同型本地镜像）。
import {
  WorkspaceId,
  type Workspace,
  type WorkspaceRegistry,
} from '@deepseek-ai/dsh-workspace'

/** 官方 Workspace 消费切片（官方类型 Pick 投影——id/path/title + 挂账集 + 改名缝） */
export type OfficialWorkspaceFace = Pick<
  Workspace,
  'id' | 'path' | 'title' | 'sessionIds' | 'setTitle'
>

/**
 * 官方 WorkspaceRegistry 消费切片（官方类型 Pick 投影——list/get/create/delete/
 * resolveByPath 五动词；WorkspaceId 品牌入参按官方签名取法，调用点以 WorkspaceId() 过桥）。
 */
export type OfficialRegistryFace = Pick<
  WorkspaceRegistry,
  'list' | 'get' | 'create' | 'delete' | 'resolveByPath'
>

/** registry entry 端口投影（id→workspaceId / path→wsPath 驼列口径——调用方零官方形状耦合）。 */
export interface RegistryEntry {
  readonly workspaceId: string
  readonly wsPath: string
  readonly title: string
  /** 官方 durable 挂账会话集（缺席 = 旧替身/降级面——workspace-follow prime 消费） */
  readonly sessionIds?: readonly string[]
}

export type RegistryEntryMutable = RegistryEntry & {
  setTitle?(title: string): Promise<void>
}

/**
 * 注册域 registry 端口（注入缝）——register 补偿链 / reconcile 对账 / queries 标题读面的
 * 唯一 registry 出入口；单测以 fake 实现构造注入（零官方依赖）。
 */
export interface ProjectRegistryPort {
  list(): Promise<readonly RegistryEntry[]>
  get(workspaceId: string): Promise<RegistryEntryMutable | undefined>
  /** 幂等 find-or-create；返回 entry */
  create(wsPath: string, title?: string): Promise<RegistryEntryMutable>
  /** 补偿删除（步 4 失败且 createdNow 时点唯一消费者） */
  delete(workspaceId: string): Promise<void>
  resolveByPath(wsPath: string): Promise<RegistryEntryMutable | undefined>
}

/** 官方实体 → 端口 entry 投影（品牌 id 展平 string；setTitle/sessionIds 透传可缺席）。 */
function toEntry(w: OfficialWorkspaceFace): RegistryEntryMutable {
  return {
    workspaceId: w.id,
    wsPath: w.path,
    title: w.title,
    sessionIds: w.sessionIds,
    setTitle: w.setTitle,
  }
}

/**
 * 官方 workspaceRegistry face → ProjectRegistryPort 适配（装配期唯一缝合点——
 * 域服务只认端口，测试与未来替身注入面）。官方 WorkspaceId 品牌入参经 WorkspaceId()
 * 工厂过桥（string → brand）。
 */
export function createRegistryAdapter(
  face: OfficialRegistryFace,
): ProjectRegistryPort {
  return {
    list: async () => (await face.list()).map(toEntry),
    get: async (workspaceId) => {
      const w = await face.get(WorkspaceId(workspaceId))
      return w ? toEntry(w) : undefined
    },
    create: async (wsPath, title) => toEntry(await face.create(wsPath, title)),
    delete: async (workspaceId) => {
      await face.delete(WorkspaceId(workspaceId))
    },
    resolveByPath: async (wsPath) => {
      const w = await face.resolveByPath?.(wsPath)
      return w ? toEntry(w) : undefined
    },
  }
}
