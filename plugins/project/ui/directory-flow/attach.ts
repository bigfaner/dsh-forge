// directoryFlow 缝·注册时序纯逻辑（定位：装配——spec sidebar-official-workspace-browser
// Goal 2 / architect §2.2）：官方先建 forge（createWorkspace({ path })）、产品后挂
// （projects.register 归并挂接）——onPicked 回呼后经官方 workspaces 快照 observable
// subscribe 等待（不轮询），判据 phase==='ready' 且 items 含 canonical path 才执行注册。
// 等待期无超时（spec OQ-2 裁决：随官方快照——官方错误路径自处理）；关闭 Modal（owner
// open 下降沿 / 非 busy onClose）= 取消放弃 → guard.abandoned() 置位后注册不再发生，
// 无半注册残留（spec AC「注册取消/失败不回呼 onPicked」）。
// RPC 工厂复用既有正典（flow-actions.ts rpcRegisterSource 同径）——makeClient 注入 = 测试缝（替身只落测试树）。官方快照形状 = WorkspaceSnapshot 消费切片窄结构类型
// （@deepseek-ai/dsh-client-ui-workspace src/client/contract/slots.ts 邻接模型镜像纪律
// ——禁 import dsh 运行期包，workspaces-snapshot/types.ts 同款）。
import type {
  RegisterProjectInput,
  RegisterResult,
} from '@dsh-forge/lib-api/dto/project'
import type { ForgeRpcClient } from '../rpc.js'

/** 官方 workspace 行消费切片（canonical path 归并键——LedgerWorkspaceRow.path 同源）。 */
export interface DirectoryFlowWorkspaceRow {
  readonly path?: string
}

/** 官方 workspaces 快照消费切片（WorkspaceSnapshot 窄镜像：phase + items.path）。 */
export interface DirectoryFlowWorkspaceSnapshot {
  readonly phase?: string
  readonly items?: readonly DirectoryFlowWorkspaceRow[]
}

/** 官方快照 observable 源窄形状（SnapshotSource 同型——React useSyncExternalStore 直连面）。 */
export interface WorkspaceSourceLike {
  getSnapshot(): DirectoryFlowWorkspaceSnapshot
  subscribe(fn: () => void): () => void
}

/** 依赖注入缝（architect §2.2 AttachDeps）：三根 prop 注入，测试替身只落测试树。 */
export interface AttachDeps {
  /** 官方快照 observable 工厂——生产 = ctx.workspaces.list 插件闭包；测试注入内存 fake。 */
  readonly workspacesSource: () => WorkspaceSourceLike | undefined
  /** RPC 工厂缝——attach 仅消费 projects.register（窄切片；生产 = createForgeRpcClient 全量满足） */
  readonly makeClient: () => {
    readonly projects: Pick<ForgeRpcClient['projects'], 'register'>
  }
  /**
   * host canonical 化通道（bug 9d2905a4——官方 createWorkspace 经 fs.realpath canonical 化，
   * 输入拼写 junction/subst/大小写不同则原样比对永不满足）：生产 = forgeFs.canonicalize
   * （lib-path canonicalizePath 单源）；测试注入 fake 投影。
   */
  readonly canonicalize: (path: string) => Promise<string>
}

/** 取消放弃守卫（缝组件关闭路径置位——等待期中断零注册）。 */
export interface AttachGuard {
  readonly abandoned?: () => boolean
  /**
   * 下降沿退订缝（bug ef048e81）：等待期 attach 注册放弃回调——持有方在 open 下降沿
   * 置 abandoned 的同一时点同步调用之，退订即时发生，不推迟到下一次快照事件。
   */
  readonly onAbandon?: (abandon: () => void) => void
}

/**
 * 落地等待 + 归并注册（注册时序 = 官方先建 forge 后挂）：
 * ① 快照源缺席 = 无法确认落地 → 返回 null（放弃，零注册——fail-soft）；
 * ② 已在场（phase==='ready' 且 items 含 canonical path）→ 即刻注册；
 * ③ 否则 subscribe 等待（不轮询），落地即退订并注册；guard.abandoned() = 退订零注册。
 * 注册失败原样抛（缝组件归一失败相位——不炸流程壳）。
 * @returns RegisterResult（注册成功）或 null（放弃——等待期取消/源缺席）。
 */
export async function attachAfterOfficialLand(
  deps: AttachDeps,
  input: RegisterProjectInput,
  guard?: AttachGuard,
): Promise<RegisterResult | null> {
  const source = deps.workspacesSource()
  if (source === undefined) return null
  // canonical 化单点前置（bug 9d2905a4）：仅依赖输入，不随快照逐读——host canonical 通道
  // 对账一次；官方 createWorkspace 落 canonical path（realpath），判据 = canonical 已在 items。
  const canonical = await deps.canonicalize(input.workspaceDir)
  // 落地判据（architect §2.2）：官方快照 ready 且 canonical path 已在 items。
  const landed = (): boolean => {
    const snapshot = source.getSnapshot()
    return (
      snapshot.phase === 'ready' &&
      Array.isArray(snapshot.items) &&
      snapshot.items.some((row) => row.path === canonical)
    )
  }
  if (landed()) {
    if (guard?.abandoned?.()) return null
    return deps.makeClient().projects.register(input)
  }
  return new Promise<RegisterResult | null>((resolve, reject) => {
    let settled = false
    const unsubscribe = source.subscribe(check)
    const cleanup = (): void => {
      if (settled) return
      settled = true
      unsubscribe()
    }
    // 放弃下降沿即结算（bug ef048e81）：退订即时，promise 以 null 收口（迟到的快照事件零注册）。
    const abandon = (): void => {
      cleanup()
      resolve(null)
    }
    guard?.onAbandon?.(abandon)
    const settle = (): void => {
      cleanup()
      if (guard?.abandoned?.()) {
        resolve(null)
        return
      }
      deps.makeClient().projects.register(input).then(resolve, reject)
    }
    function check(): void {
      if (!settled && landed()) settle()
    }
    check()
  })
}
