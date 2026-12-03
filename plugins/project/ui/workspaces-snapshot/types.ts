// workspaces-snapshot 类型面（1.49 sidebar 迁出件——自 ui/sidebar/sidebar-model.ts 按消费
// 面「hero-picker / self-anchor 编译所需」最小搬迁：LedgerWorkspacesSnapshot / SnapshotSource
// 及邻接 LedgerWorkspaceRow。旧 sidebar/sidebar-model.ts 同名类型并存（任务 2 退役），
// 结构同型——TS 结构化类型，零行为差异）。
// 数据纪律（SC2 无投影——零缓存零副本）：
//   - dsh 行形状取消费切片的窄结构类型（结构同型镜像上游 WorkspaceSnapshot——插件侧
//     真身注入，禁 import dsh 运行期包，与 shell/dsh-globals.d.ts 同一镜像纪律）。

/** 快照源窄形状（dsh ObservableSnapshot 结构同型；React useSyncExternalStore 直连） */
export interface SnapshotSource<T> {
  getSnapshot(): T
  subscribe(fn: () => void): () => void
}

/** dsh workspace 行窄形状（会话归属 = workspace.sessionIds，上游 WorkspaceView 消费切片；
 *  path = 官方快照字段（client-ui-workspace 消费实证）——树工作区入项目分组的归并键） */
export interface LedgerWorkspaceRow {
  readonly workspaceId: string
  readonly sessionIds: readonly string[]
  readonly path?: string
}

/**
 * dsh workspace 归属快照窄形状（上游 WorkspaceSnapshot 消费切片）。D45 增镜像两集合
 * （上游快照恒在场——选项性 = 测试替身/面漂移缺席容忍，缺席 = 无置顶/归档标记）：
 * archivedSessionIds = registry 级归档集（宿主序）；pinnedSessionIds = registry 级置顶
 * 集（最近置顶在前——上游官方口径）。
 */
export interface LedgerWorkspacesSnapshot {
  readonly items: readonly LedgerWorkspaceRow[]
  /** 归档会话 id 集（registry 级——上游 archivedSessionIds 镜像；缺席 = 空集语义） */
  readonly archivedSessionIds?: readonly string[]
  /** 置顶会话 id 集（最近置顶在前——上游 pinnedSessionIds 镜像；缺席 = 空集语义） */
  readonly pinnedSessionIds?: readonly string[]
}
