// @dsh-forge/project client UI —— workspaces-snapshot 族出口（1.49 sidebar 迁出件：
// LedgerWorkspacesSnapshot/SnapshotSource 类型面 + useForgeProjects 数据源 + RPC 工厂——
// 旧 ./client-ui/sidebar 出口退役前壳侧消费的同形窄面）。形状 = 迁移前 sidebar/index.ts
// 存活子集：壳侧经 exports['./client-ui/workspaces-snapshot'] 窄子路径直供。
// 断环纪律：anchored-projects.tsx 只深文件 import 本目录两个具体文件（不经本桶），
// 本桶单向 import '../anchored-projects.js'——环消失为 DAG。
export * from './types.js'
export {
  useForgeProjects,
  fetchProjectsPhase,
  type ProjectsPhase,
} from './use-forge-projects.js'
export {
  useWorkspaceProjectMap,
  resolveWorkspaceProjectMap,
  type WorktreeResolveClientFactory,
} from '../anchored-projects.js'
export { createTypertRpcClient, type RpcClientFactory } from '../rpc.js'
