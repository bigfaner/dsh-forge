// forge RPC client 窄面（定位：装配——插件 bundle 内部面，inventory §2.4「RPC 数据源改
// 插件 bundle 内部面」）：add-project 流程与 Bug 台账 pane 的数据源单门。传输真身 =
// 官方 Typert Remote namespace（四硬族 forge:* 经 ctx.remote 第一等通道）。
// anchor/信封/唤醒机械单源 = @dsh-forge/lib-ui/rpc-core（页内三锚键为本包自有 +
// logPrefix 'dsh-forge project client'），本件只承载 project 域装配参数：门控策略
// FORGE_REQUIRED 四族必选与页内锚键留在本包，远端调用走带类型 wire 分发（签名 =
// generator 产出 ../dist/typert.remote-client.js 的 declare module 增广）。
// face 安装：apply 期 installForgeRemoteFace 安装解析缝（逐调用现查不缓存——AGENTS 1.6），
// 官方 remote 面缺席 = 通道不可用诚实降级（diag 留痕 + typed Error，不静默不炸壳；
// mount 终态前竞速窗口的诊断静默——FORGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY 注）。
// 冻结面兼容导出清单（installForgeRemoteFace/forgeRemoteFaceOf/RpcClientError/
// createForgeRpcClient/ForgeRpcClient/SpecCardDto/SpecDetailDto/namespaceFaceOf/
// ForgeRemoteFace/ForgeRemoteNamespaceFace）按 2026-12-12 方案 A 保留至工作台
// 整删冻结目录时清零。
import { type BugCard, type ListBugsQuery } from '@dsh-forge/lib-api/dto/bugs'
import { type DeriveTaskStoreDirResult } from '@dsh-forge/lib-api/dto/forge'
import {
  type DirFactRow,
  type Project,
  type ProjectPatch,
  type ProjectSummary,
  type RegisterProjectInput,
  type RegisterResult,
} from '@dsh-forge/lib-api/dto/project'
import { type DirListing } from '@dsh-forge/lib-api/dto/fs'
import {
  FORGE_REMOTE_NAMESPACES as FORGE_REMOTE_ALL_NAMESPACES,
  namespaceFaceOf,
  type ForgeGatewayRemoteFace,
  type ForgeNamespace,
  type ForgeRemoteFace,
  type ForgeRemoteNamespaceFace,
  type ForgeRequiredSubset,
} from '@dsh-forge/lib-ui/forge-remote-namespaces'
import { createForgeRpcCore, RpcClientError } from '@dsh-forge/lib-ui/rpc-core'
import type {
  RemoteResult,
  TypertRemoteNamespaceMap,
} from '@deepseek-ai/dsh-typert-protocol'
import {
  type WorktreeAheadBehindRequest,
  type WorktreeAheadBehindResult,
  type WorktreeBranchesRequest,
  type WorktreeBranchesResult,
  type WorktreeChecksRequest,
  type WorktreeChecksResult,
  type WorktreeCreateRequest,
  type WorktreeCreateResult,
  type WorktreeDeleteRequest,
  type WorktreeDeleteResult,
  type WorktreeEnsureWorkspaceRequest,
  type WorktreeEnsureWorkspaceResult,
  type WorktreeListRequest,
  type WorktreeListResult,
  type WorktreeResolveRequest,
  type WorktreeResolveResult,
  type WorktreeSelectRequest,
  type WorktreeSelectResult,
  type WorktreeSealRequest,
  type WorktreeSealResult,
} from '@dsh-forge/lib-api/dto/worktree'
import type {} from '../dist/typert.remote-client.js'

// typed error 的客户端形态（code ∈ contracts 六码域；data = 结构化附载原样保存）——
// 单源 = lib-ui rpc-core，本件 re-export 供冻结面与消费面沿用既有导入路径。
export { RpcClientError }

/** 官方 Typert Remote namespace 窄面（结构切片——ctx.remote.<ns> 结构同型，测试替身同型）。
 *  类型与三形态归一取法 namespaceFaceOf 单源 = lib-ui forge-remote-namespaces（本文件
 *  re-export 供 dock tab 族与测试消费——冻结面兼容导出清单成员） */
export type { ForgeRemoteFace, ForgeRemoteNamespaceFace }
export { namespaceFaceOf }

/**
 * 本插件必选子集声明（门控策略单源在 lib-ui 的全集上收窄——project 策略 = 缺任一必选族
 * 即整体缺席；全集 ∖ required = 可选族，在场并入归一面、缺席不门控）。
 */
export const FORGE_REQUIRED: ForgeRequiredSubset = {
  required: ['forgeProjects', 'forgeFs', 'forgeBugs', 'forgeWorktree'],
}

/** apply 期 inject 边声明消费的必选族清单（ui/index.ts）——FORGE_REQUIRED.required 同源别名 */
export const FORGE_REMOTE_NAMESPACES = FORGE_REQUIRED.required

// ── 页内跨 bundle 单例锚（键为本包自有） ──
// rpc.ts 的解析缝是模块级状态，页面同时存在两份本模块实例（plugins/project bundle +
// 壳 bundle 经 client-ui/add-project 内联的副本）：壳侧副本从不调用 installForgeRemote-
// Face → resolver 恒缺席反复诚实降级。收口 = 安装面同步发布页内全局锚
// （KEY 契约先例：__dshForgeOpenWorkspace/__dshForgeWorktreeSwitchGate 双注同型），
// 缺本地缝的副本回退读锚——页内单例状态（锚读写机械单源 = lib-ui rpc-core）。

/** 页内锚键（写读双注：写入器 = @dsh-forge/project bundle apply；读取器 = 壳侧同源副本） */
export const FORGE_REMOTE_FACE_ANCHOR_KEY = '__dshForgeRemoteFace'

/**
 * 页内 mount 终态锚键（消费面 warn 门控——竞速分类钉）：写入器 = projectClient.apply
 * 的 remote.$mount promise settle（成功/失败/缺席均视为 mount 终态——mount 后面缺席 =
 * 真缺席，诚实 warn）；读取器 = 页内全部 rpc.ts 副本（壳侧同源副本含）。
 * 竞速窗口（键缺席 = contribution mount 未落座）的面缺席/404 属装配时序竞速——降级
 * 静默（typed Error 照抛，仅 console warn 门控）；mount 终态后的面缺席保持诚实 warn。
 */
export const FORGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY =
  '__dshForgeRemoteMountSettled'

/** 页内 mount 等待者锚键（写读双注：mark 侧逐份唤醒——跨 bundle 副本共享同一 Set） */
export const FORGE_REMOTE_MOUNT_WAITERS_KEY = '__dshForgeRemoteMountWaiters'

const projectRpcCore = createForgeRpcCore({
  faceAnchorKey: FORGE_REMOTE_FACE_ANCHOR_KEY,
  mountSettledAnchorKey: FORGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY,
  waitersAnchorKey: FORGE_REMOTE_MOUNT_WAITERS_KEY,
  logPrefix: 'dsh-forge project client',
})

/** mount 终态发布（projectClient.apply 的 $mount settle 三分支各调用一次——页内全局单点；
 *  发布同时逐份唤醒 waitForRemoteMountSettled 等待者并清空——订阅页内 mount 终态锚，零轮询） */
export function markForgeRemoteMountSettled(): void {
  projectRpcCore.publishForgeRemoteMountSettled()
}

/**
 * mount 终态锚复位（projectClient.apply 每次 $mount 前调用——插件重载会重跑 $mount，上一代
 * 留下的终态锚若不清 = 新一代落座前的面缺席被误判为「落座后的真缺席」，竞速窗口失守）。
 * FACE 锚同步清除：重载时旧代际 FACE 锚残留会让新代际首拉失败被误判为已落座，消费方
 * 跳过落座等待直接进 error 相位。
 */
export function resetForgeRemoteMountSettled(): void {
  projectRpcCore.resetForgeRemoteMountSettled()
}

/**
 * mount 终态现查（导出面——useWorktreeSeal/ForgeSessionWorktreeChip/ForgeHeroWorkspacePicker
 * 消费：面缺席首拉失败后判「是否时序竞速窗口」——未落座才值得等落座重取，落座后的真缺席
 * 保持诚实降级不重试）。
 */
export function forgeRemoteMountSettled(): boolean {
  return projectRpcCore.forgeRemoteMountSettled()
}

/**
 * 等 mount 终态（评审 L 粘滞降级收口原语——订阅页内 mount 终态锚，禁自造轮询/定时器）：
 * 已落座 = 即刻 resolve；未落座 = 挂起至下一次 markForgeRemoteMountSettled 发布（跨 bundle
 * 副本经页内等待者锚同源唤醒）。调用方语义 = 「面缺席且 mount 未落座时，等落座后重取一次」。
 */
export function waitForRemoteMountSettled(): Promise<void> {
  return projectRpcCore.waitForForgeRemoteMountSettled()
}

/**
 * 等下一次 mount 终态发布（无条件版——不看现态，纯等下一次 markForgeRemoteMountSettled
 * 唤醒）：消费方 = useForgeProjects error 相位的代际重取常驻等待者——插件热重载 reset+
 * $mount 后新代际落座即再发布一次，effect 依赖不随代际变化的消费方靠它跨代际重取。
 * 与 waitForRemoteMountSettled 的区别 = 已落座不即刻 resolve（否则常驻等待者空转）。
 */
export function waitForNextRemoteMountSettled(): Promise<void> {
  return projectRpcCore.waitForNextForgeRemoteMountSettled()
}

/**
 * 安装官方 Typert remote 解析缝（projectClient.apply 装配期调用一次）：
 * resolver 逐调用现查 ctx.remote 各族面（reflect 防御读取，缺席宿主 = undefined 诚实降级）。
 * 冻结面兼容导出清单成员——冻结 dock tab 族经本名消费解析缝。
 */
export function installForgeRemoteFace(
  resolver: () => ForgeRemoteFace | undefined,
  onDiag?: (line: string) => void,
): void {
  projectRpcCore.installForgeRemoteFace(resolver, onDiag)
}

/**
 * 现查 forge remote face（传输适配消费面）：apply 装配的解析缝 + 页内锚回退
 * 逐调用现查，缺席 = undefined（调用方 typed 降级）。冻结面兼容导出清单成员。
 */
export function forgeRemoteFaceOf(): ForgeRemoteFace | undefined {
  return projectRpcCore.forgeRemoteFaceOf()
}

/**
 * 客户端束诊断发射面（G3 spec 子 tab——emitDiag 面消费径，禁直落 console 语义）：
 * 复用 apply 期 installForgeRemoteFace 注入的诊断缝（host 侧桥接 cordis diag/log 事件域
 * emitDiag——ui/index.ts 装配同缝），缝缺席 = console.warn 按级兜底（client 束豁免面，
 * 诊断不静默）。
 */
export function forgeDiagEmit(line: string): void {
  const diag = projectRpcCore.forgeRemoteDiagOf()
  if (diag !== undefined) diag(line)
  else console.warn(`[forge-rpc-diag] ${line}`)
}

/**
 * forgeFaceOf 实参最小形状：官方 ClientRemote 结构投影（generator 增广的带类型 namespace
 * 接口形态、gateway namespaces Map 容器 / namespaces 对象 / 顶层属性三形态——归一取法由
 * namespaceFaceOf 运行期承担）+ 宿主形状漂移的诚实降级形（null / 原始值 → undefined，不抛）。
 */
export interface ForgeRemoteFaceSource {
  readonly remote?: ForgeRemoteFaceHolder | string | null
}

/** 官方 remote 面结构投影（三形态容器 + generator 增广的带类型 namespace 接口联合） */
type ForgeRemoteFaceHolder =
  | ForgeGatewayRemoteFace
  | {
      readonly namespaces?:
        | ForgeRemoteNamespaceFace
        | ForgeRemoteNamespaceMapShape
    }
  | ForgeRemoteNamespaceView

/** generator 增广的带类型 namespace 接口 → 归一取法入参同型视图（官方 namespace 接口无
 *  字符串索引签名，经匿名映射视图获得隐式索引签名对齐 ForgeRemoteFace 形状） */
type ForgeRemoteNamespaceView = {
  [K in keyof TypertRemoteNamespaceMap & ForgeNamespace]?: {
    [M in keyof TypertRemoteNamespaceMap[K] &
      string]?: TypertRemoteNamespaceMap[K][M]
  }
}

/** namespaces Map 容器形态（官方 gateway client 半 rc.2 electron dev——entry {service}） */
type ForgeRemoteNamespaceMapShape = ReadonlyMap<
  ForgeNamespace,
  { readonly service: ForgeRemoteNamespaceFace }
>

/**
 * 硬族 forge remote face 归一解析（apply 期 inject 子 fiber 解析缝消费
 * 真根因修口）：官方 gateway client 半 rc.2 形态 = ClientRemoteService，namespace 面
 * 物化为 remote.namespaces Map（entry {service}）+ remote.<ns> 平铺 cordis 服务，
 * ctx.remote 顶层无硬族属性——归一取法复用 namespaceFaceOf 三形态回退（Map →
 * namespaces 对象 → 顶层属性），官方 web 舞台顶层形态与 electron dev Map 形态两界同源
 * 解析；缺任一必选族 = undefined 诚实降级（project 门控策略留在本包）。可选族在场即
 * 并入归一面、缺席不参与门控——可选边降级。注意可选族不得入 ui/index.ts apply 期
 * inject 边声明（外插件缺席 = 子 fiber 挂死红线）。
 */
export function forgeFaceOf(
  fiberCtx: ForgeRemoteFaceSource,
): ForgeRemoteFace | undefined {
  try {
    const face = fiberCtx.remote
    if (typeof face !== 'object' || face === null) return undefined
    const holder = face as ForgeGatewayRemoteFace
    const optionalNamespaces = FORGE_REMOTE_ALL_NAMESPACES.filter(
      (ns) => !FORGE_REQUIRED.required.includes(ns),
    )
    const normalized: { [ns in ForgeNamespace]?: ForgeRemoteNamespaceFace } = {}
    for (const ns of FORGE_REQUIRED.required) {
      const nsFace = namespaceFaceOf(holder, ns)
      if (nsFace === undefined) return undefined
      normalized[ns] = nsFace
    }
    for (const ns of optionalNamespaces) {
      const nsFace = namespaceFaceOf(holder, ns)
      if (nsFace !== undefined) normalized[ns] = nsFace
    }
    return normalized
  } catch {
    return undefined
  }
}

// ── 带类型远端面消费（wire 签名 = generator 产出增广；forgeSpecs 归 spec 插件贡献、
//    不在本生成物内，走 core 动态分发） ──

/** wire 方法出参拆信封（RemoteResult → 裸值——逐命名空间具象化以对账 generator 签名） */
type WireProjectsOk<M extends keyof TypertRemoteNamespaceMap['forgeProjects']> =
  Awaited<
    ReturnType<TypertRemoteNamespaceMap['forgeProjects'][M]>
  > extends RemoteResult<infer T>
    ? T
    : never
type WireFsOk<M extends keyof TypertRemoteNamespaceMap['forgeFs']> =
  Awaited<
    ReturnType<TypertRemoteNamespaceMap['forgeFs'][M]>
  > extends RemoteResult<infer T>
    ? T
    : never
type WireBugsOk<M extends keyof TypertRemoteNamespaceMap['forgeBugs']> =
  Awaited<
    ReturnType<TypertRemoteNamespaceMap['forgeBugs'][M]>
  > extends RemoteResult<infer T>
    ? T
    : never
type WireWorktreeOk<M extends keyof TypertRemoteNamespaceMap['forgeWorktree']> =
  Awaited<
    ReturnType<TypertRemoteNamespaceMap['forgeWorktree'][M]>
  > extends RemoteResult<infer T>
    ? T
    : never
type WireDirsOk<M extends keyof TypertRemoteNamespaceMap['forgeDirs']> =
  Awaited<
    ReturnType<TypertRemoteNamespaceMap['forgeDirs'][M]>
  > extends RemoteResult<infer T>
    ? T
    : never

/** wire 方法分发——五族各一（实参与出参逐方法对账 generator 产出签名） */
function invokeProjects<
  M extends keyof TypertRemoteNamespaceMap['forgeProjects'],
>(
  method: M,
  ...args: Parameters<TypertRemoteNamespaceMap['forgeProjects'][M]>
): Promise<WireProjectsOk<M>> {
  return projectRpcCore.invokeRemoteExplicit<WireProjectsOk<M>>(
    'forgeProjects',
    method,
    args,
  )
}

function invokeFs<M extends keyof TypertRemoteNamespaceMap['forgeFs']>(
  method: M,
  ...args: Parameters<TypertRemoteNamespaceMap['forgeFs'][M]>
): Promise<WireFsOk<M>> {
  return projectRpcCore.invokeRemoteExplicit<WireFsOk<M>>(
    'forgeFs',
    method,
    args,
  )
}

function invokeBugs<M extends keyof TypertRemoteNamespaceMap['forgeBugs']>(
  method: M,
  ...args: Parameters<TypertRemoteNamespaceMap['forgeBugs'][M]>
): Promise<WireBugsOk<M>> {
  return projectRpcCore.invokeRemoteExplicit<WireBugsOk<M>>(
    'forgeBugs',
    method,
    args,
  )
}

function invokeWorktree<
  M extends keyof TypertRemoteNamespaceMap['forgeWorktree'],
>(
  method: M,
  ...args: Parameters<TypertRemoteNamespaceMap['forgeWorktree'][M]>
): Promise<WireWorktreeOk<M>> {
  return projectRpcCore.invokeRemoteExplicit<WireWorktreeOk<M>>(
    'forgeWorktree',
    method,
    args,
  )
}

function invokeDirs<M extends keyof TypertRemoteNamespaceMap['forgeDirs']>(
  method: M,
  ...args: Parameters<TypertRemoteNamespaceMap['forgeDirs'][M]>
): Promise<WireDirsOk<M>> {
  return projectRpcCore.invokeRemoteExplicit<WireDirsOk<M>>(
    'forgeDirs',
    method,
    args,
  )
}

// ── forge:* 窄面方法集（UI 消费切片——签名不变，传输改走带类型 wire 分发） ──

/** forge:projects/* 面方法集（本插件消费切片：list/register/deriveTaskStoreDir/update） */
export interface ForgeProjectsRpc {
  list(): Promise<ProjectSummary[]>
  register(input: RegisterProjectInput): Promise<RegisterResult>
  deriveTaskStoreDir(workspaceDir: string): Promise<DeriveTaskStoreDirResult>
  /** 项目行变更（sidebar 五功能写面：rename/archived/sortOrders patch） */
  update(id: string, patch: ProjectPatch): Promise<Project>
}

/** forge:fs/* 面方法集（目录浏览器数据源——只读列举 + 路径 canonical 化对账通道） */
export interface ForgeFsRpc {
  listDir(dirPath?: string): Promise<DirListing>
  /** 路径 canonical 化（host realpath 单源；落地判据 canonical 对账用） */
  canonicalize(dirPath: string): Promise<string>
}

/** forge:bugs/* 面方法集（Bug 台账 pane 现查读面） */
export interface ForgeBugsRpc {
  list(q: ListBugsQuery): Promise<BugCard[]>
}

/** forge:worktree/* 面方法集（worktree-picker/session-badge 消费切片——十法 + followSeal 流，UI 直调） */
export interface ForgeWorktreeRpc {
  list(q: WorktreeListRequest): Promise<WorktreeListResult>
  create(q: WorktreeCreateRequest): Promise<WorktreeCreateResult>
  delete(q: WorktreeDeleteRequest): Promise<WorktreeDeleteResult>
  aheadBehind(q: WorktreeAheadBehindRequest): Promise<WorktreeAheadBehindResult>
  branches(q: WorktreeBranchesRequest): Promise<WorktreeBranchesResult>
  checks(q: WorktreeChecksRequest): Promise<WorktreeChecksResult>
  seal(q: WorktreeSealRequest): Promise<WorktreeSealResult>
  /** 封存态 follow 流（mode:'stream'——baseline + 增量快照帧， 推流化） */
  followSeal(q: WorktreeSealRequest): AsyncIterable<WorktreeSealResult>
  select(q: WorktreeSelectRequest): Promise<WorktreeSelectResult>
  selected(q: {
    readonly projectRoot: string
  }): Promise<{ readonly path?: string }>
  ensureWorkspace(
    q: WorktreeEnsureWorkspaceRequest,
  ): Promise<WorktreeEnsureWorkspaceResult>
  /** 批量归属解析（sidebar 树分组/概览锚定——身份归并单点；Typert 正典通路） */
  resolve(q: WorktreeResolveRequest): Promise<WorktreeResolveResult>
}

/** forge:dirs/* 面方法集（基本信息区五行目录事实——host 侧锚注册表解析下发，UI 只渲染） */
export interface ForgeDirsRpc {
  facts(projectId: string): Promise<DirFactRow[]>
}

// ── forgeSpecs 窄面 wire 形（G3 spec 子 tab——DTO 单点水化消费切片，零 client 拼装）──
// 形状权威 = plugins/spec host/assembly/typert-remotes.ts（SpecCardDto/SpecDetailDto——
// host 半聚合水化）；跨插件零 import 纪律（AGENTS §1.3）→ 本面窄镜像只取 UI 消费字段，
// mode/谱系/作者无等价物不映射（spec 裁定留痕）。缺席边降级语义：spec 插件缺席 = typed
// 拒绝（unavailable 信封 → RpcClientError，消费面错误条）；身份未解析（ws null）= host
// 半 ok([]) 静默空态——两支分叉由消费面（spec-tab）分别承接。

/** Spec 卡片（清单行——host 半水化出参直投镜像；冻结面兼容导出清单成员） */
export interface SpecCardDto {
  readonly slug: string
  readonly title: string
  readonly specStatus: string
  readonly tiers: readonly string[]
  readonly goalCount: number
  readonly acCount: number
  readonly updatedAt: string
  /** 所属 milestone + 所属 roadmap 标题（host 半水化；键缺席 = 未挂链的独立 Spec） */
  readonly milestone?: {
    readonly title: string
    readonly seq: number
    readonly roadmapTitle: string
  }
}

/** Spec 详情（展开元数据消费切片——goals + 文档登记悬空态；transitions 台账不在消费面） */
export interface SpecDetailDto extends SpecCardDto {
  readonly goals: readonly {
    readonly title: string
    readonly brief?: string
    readonly acs: readonly { readonly criterion: string }[]
  }[]
  readonly doc?: { readonly relPath: string; readonly dangling: boolean }
}

/** forgeSpecs/* 面方法集（spec 子 tab 读面 +  worktree-picker slug 候选拉取——
 *  list/detail 清单与展开、roadmaps/roadmapDetail 目标域、transition 状态流转） */
export interface ForgeSpecsRpc {
  list(q: {
    readonly projectId: string
    /** 状态筛选单值参（已废弃视图透传 'discarded'——服务端 listSpecs 默认过滤的显式出口；
     *  缺省 = 服务端默认视图，不含 discarded） */
    readonly statusFilter?: string
    readonly search?: string
  }): Promise<readonly SpecCardDto[]>
  detail(q: {
    readonly projectId: string
    readonly slug: string
  }): Promise<SpecDetailDto>
  /** roadmap 清单（端点族——slug 候选 roadmap 组源 + 逐行 roadmapDetail 寻址键） */
  roadmaps(q: { readonly projectId: string }): Promise<readonly RoadmapRowDto[]>
  /** roadmap 详情（milestone 内嵌——milestone 无独立列表端点，逐 roadmap 拉取聚合） */
  roadmapDetail(q: {
    readonly projectId: string
    readonly slug: string
  }): Promise<RoadmapDetailDto>
  /** 状态流转写面（spec 子 tab 行头入口；actor 缺省 'ui'——human-only 边由 UI 径承载） */
  transition(q: {
    readonly projectId: string
    readonly slug: string
    readonly to: string
    readonly note?: string
  }): Promise<{ readonly slug: string; readonly specStatus: string }>
  /** 删除写面（spec-discard-and-delete 23——GUI 专用端点，不进 agent 工具注册面）；
   *  draft/discarded 之外态与任务卡守卫拒绝均 typed 拒绝（RpcClientError.code 保真过 wire） */
  deleteSpec(q: {
    readonly projectId: string
    readonly slug: string
  }): Promise<{ readonly docRelPaths: readonly string[] }>
}

// ── Roadmap DTO 窄镜像（形状权威 = plugins/spec host/assembly/typert-remotes.ts
//    RoadmapRow / RoadmapDetailDto；跨插件零 import 纪律 → 只镜像 UI 消费字段，SpecCardDto
//    同法。milestone 无 slug 字段（领域判据：寻径 = 父 slug + seq）——候选值取 title）。

/** Roadmap 行窄镜像（slug 候选 roadmap 组——slug/title/状态/时间戳消费切片） */
export interface RoadmapRowDto {
  readonly slug: string
  readonly title: string
  readonly roadmapStatus: string
  readonly updatedAt: string
}

/** Milestone 行窄镜像（title = slug 形候选值；seq/status 备 UI 排序/徽标消费） */
export interface RoadmapMilestoneDto {
  readonly id: string
  readonly seq: number
  readonly title: string
  readonly milestoneStatus: string
}

/** Roadmap 详情窄镜像（本体 + milestones 内嵌；achievement 不在消费面不镜像） */
export interface RoadmapDetailDto {
  readonly roadmap: RoadmapRowDto
  readonly milestones: readonly RoadmapMilestoneDto[]
}

/**
 * worktree UI 两目录（worktree-picker + session-badge）makeRpc 消费切片（窄面——挂载面
 * props 类型；测试替身按本形状给值。ForgeRpcClient 结构满足本切片）。settings 族退役
 * （crossBranchRiskDismissed 归 configForms 自有 namespace，弃 forge:settings）。
 * followSeal 可选：typert 真身（ForgeRpcClient）恒在场；壳侧 legacy transport 面缺席时
 * useWorktreeSeal 退 unary seal 快照（保投影单帧——宿主形状探测现查不缓存）。
 */
export type WorktreeFacesRpc = {
  projects: ForgeRpcClient['projects']
  worktree: Omit<ForgeRpcClient['worktree'], 'followSeal'> &
    Partial<Pick<ForgeRpcClient['worktree'], 'followSeal'>>
  /** spec 族（slug 候选三组拉取——spec 插件缺席 = 调用期 typed 拒绝，消费面 fail-soft） */
  specs: ForgeRpcClient['specs']
}

/** forge RPC client（传输 = 官方 Typert remote face，installForgeRemoteFace 注入真身；
 *  冻结面兼容导出清单成员） */
export interface ForgeRpcClient {
  readonly projects: ForgeProjectsRpc
  readonly fs: ForgeFsRpc
  readonly bugs: ForgeBugsRpc
  readonly worktree: ForgeWorktreeRpc
  readonly dirs: ForgeDirsRpc
  readonly specs: ForgeSpecsRpc
}

export function createForgeRpcClient(): ForgeRpcClient {
  return {
    projects: {
      list: () => invokeProjects('list'),
      register: (input) => invokeProjects('register', input),
      deriveTaskStoreDir: (workspaceDir) =>
        invokeProjects('deriveTaskStoreDir', workspaceDir),
      update: (id, patch) => invokeProjects('update', id, patch),
    },
    fs: {
      listDir: (dirPath) => invokeFs('listDir', dirPath),
      canonicalize: (dirPath) => invokeFs('canonicalize', dirPath),
    },
    bugs: {
      list: (q) => invokeBugs('list', q),
    },
    worktree: {
      list: (q) => invokeWorktree('list', q),
      create: (q) => invokeWorktree('create', q),
      delete: (q) => invokeWorktree('delete', q),
      aheadBehind: (q) => invokeWorktree('aheadBehind', q),
      branches: (q) => invokeWorktree('branches', q),
      checks: (q) => invokeWorktree('checks', q),
      seal: (q) => invokeWorktree('seal', q),
      followSeal: (q) =>
        projectRpcCore.streamRemoteExplicit<WorktreeSealResult>(
          'forgeWorktree',
          'followSeal',
          [q],
        ),
      select: (q) => invokeWorktree('select', q),
      selected: (q) => invokeWorktree('selected', q),
      ensureWorkspace: (q) => invokeWorktree('ensureWorkspace', q),
      resolve: (q) => invokeWorktree('resolve', q),
    },
    dirs: {
      facts: (projectId) => invokeDirs('facts', { projectId }),
    },
    specs: {
      list: (q) =>
        projectRpcCore.invokeRemoteExplicit<readonly SpecCardDto[]>(
          'forgeSpecs',
          'list',
          [q],
        ),
      detail: (q) =>
        projectRpcCore.invokeRemoteExplicit<SpecDetailDto>(
          'forgeSpecs',
          'detail',
          [q],
        ),
      roadmaps: (q) =>
        projectRpcCore.invokeRemoteExplicit<readonly RoadmapRowDto[]>(
          'forgeSpecs',
          'roadmaps',
          [q],
        ),
      roadmapDetail: (q) =>
        projectRpcCore.invokeRemoteExplicit<RoadmapDetailDto>(
          'forgeSpecs',
          'roadmapDetail',
          [q],
        ),
      transition: (q) =>
        projectRpcCore.invokeRemoteExplicit<{
          readonly slug: string
          readonly specStatus: string
        }>('forgeSpecs', 'transition', [q]),
      deleteSpec: (q) =>
        projectRpcCore.invokeRemoteExplicit<{
          readonly docRelPaths: readonly string[]
        }>('forgeSpecs', 'deleteSpec', [q]),
    },
  }
}

/** RPC client 构造器（缺省 = typert 真身；注入 = 测试面覆写 installForgeRemoteFace） */
export type RpcClientFactory = () => ForgeRpcClient

/** 缺省构造：官方 Typert remote 真身（face 缺席构造期不抛——调用期诚实降级） */
export function createTypertRpcClient(): ForgeRpcClient {
  return createForgeRpcClient()
}
