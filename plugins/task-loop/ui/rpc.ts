// forge RPC client 窄面（定位：装配——插件 bundle 内部面，inventory §2.4「RPC 数据源改
// 插件 bundle 内部面」）：add-project 流程与 Bug 台账 pane 的数据源单门。传输真身 =
// 官方 Typert Remote namespace（forge:* 收编 ctx.remote 第一等通道）。
// face 安装：apply 期 installForgeRemoteFace 安装解析缝（逐调用现查不缓存——AGENTS 1.6），
// 官方 remote 面缺席 = 通道不可用诚实降级（diag 留痕 + typed Error，不静默不炸壳；
// mount 终态前竞速窗口的诊断静默——FORGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY 注）。
// 信封拆装：RemoteResult → data（value 原样），failure → 抛 RpcClientError（typed error
// 反序列化），形状非法 fail-loud。descriptor/codec 由构建期生成物锁定（1.5——client 半
// 生成化：$mount 贡献 = generator 产出 ./remote TYPERT_REMOTE，手写表退役）。
import { type DirFactRow } from '@dsh-forge/lib-api/dto/project'
import { type RpcErrorPayload } from '@dsh-forge/lib-api/errors'
import { type RpcResult } from '@dsh-forge/lib-api/dto/rpc'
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

/** typed error 的客户端形态（code ∈ contracts 六码域；data = 结构化附载原样保存） */
export class RpcClientError extends Error {
  readonly code: RpcErrorPayload['code']
  readonly data: unknown

  constructor(payload: RpcErrorPayload) {
    super(payload.message)
    this.name = 'RpcClientError'
    this.code = payload.code
    this.data = payload.data
  }
}

/** 官方 Typert Remote namespace 窄面（结构切片——ctx.remote.<ns> 结构同型，测试替身同型） */
export interface ForgeRemoteNamespaceFace {
  readonly [method: string]: ((...args: never[]) => unknown) | undefined
}

/** 官方 ctx.remote 消费切片（apply 期 installForgeRemoteFace 安装的解析目标；
 *  必选族 + 可选族集见 FORGE_REMOTE_NAMESPACES / FORGE_REMOTE_OPTIONAL_NAMESPACES 单源——
 *  可选族缺席 = 对应通道 typed 拒绝，不阻断其余族解析）。
 *  1.13 task-loop 迁包扩展：forgeTasks = 本包自有 Typert namespace（八方法——另一 worker
 *  落 host 半 generate-typert 工件后对账；face 缺席 = typed 降级，消费面错误相位收敛）；
 *  docs/knowledge/settings 族 = 可选边（官方宿主 registry 全局注册，各包贡献同场），
 *  缺席族 = dock tab 族对应数据通道 typed 拒绝——零槽渲染崩溃（typert-transport 同口径）。
 *  2.9 死依赖拔除（用户裁决 2026-11-25：feature/proposal 已移除）：forgeFeatures 出归一集
 *  （task-loop ui 侧零 features.list 消费——仅类型声明与 rpc 切片定义，同径移除）；
 *  forgeProjects/forgeFs/forgeBugs 逐族核销零消费同径移除（消费方=project 包侧，本包无）。
 *  必选族仅存 forgeWorktree（self-anchor 归属解析 resolve 消费方）。 */
export interface ForgeRemoteFace {
  readonly forgeWorktree: ForgeRemoteNamespaceFace
  readonly forgeDirs?: ForgeRemoteNamespaceFace
  readonly forgeTasks?: ForgeRemoteNamespaceFace
  readonly forgeDocs?: ForgeRemoteNamespaceFace
  readonly forgeKnowledge?: ForgeRemoteNamespaceFace
  readonly forgeSettings?: ForgeRemoteNamespaceFace
}

/** 降级诊断钩子（apply 期可选安装——缺席 console 兜底，client 束豁免面） */
let rpcDiag: ((line: string) => void) | undefined

// ── 页内跨 bundle 单例锚 ──
// rpc.ts 的解析缝是模块级状态，页面同时存在两份本模块实例（plugins/project bundle +
// 壳 bundle 经 client-ui/add-project 内联的副本）：壳侧副本从不调用 installForgeRemote-
// Face → resolver 恒缺席反复诚实降级。收口 = 安装面同步发布页内全局锚
// （KEY 契约先例：__dshForgeOpenWorkspace/__dshForgeWorktreeSwitchGate 双注同型），
// 缺本地缝的副本回退读锚——页内单例状态。

/** 页内锚键（写读双注：写入器 = @dsh-forge/project bundle apply；读取器 = 壳侧同源副本） */
export const FORGE_REMOTE_FACE_ANCHOR_KEY = '__dsh-forge-task-loop-remote-face'

/**
 * 页内 mount 终态锚键（fix-2 消费面 warn 门控——竞速分类钉）：写入器 = projectClient.apply
 * 的 remote.$mount promise settle（成功/失败/缺席均视为 mount 终态——mount 后面缺席 =
 * 真缺席，诚实 warn）；读取器 = 页内全部 rpc.ts 副本（壳侧同源副本含）。
 * 竞速窗口（键缺席 = contribution mount 未落座）的面缺席/404 属装配时序竞速——降级
 * 静默（typed Error 照抛，仅 console warn 门控）；mount 终态后的面缺席保持诚实 warn。
 */
export const FORGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY =
  '__dsh-forge-task-loop-remote-mount-settled'

/** mount 终态发布（projectClient.apply 的 $mount settle 三分支各调用一次——页内全局单点） */
export function markForgeRemoteMountSettled(): void {
  globalScopeOf()[FORGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY] = true
}

/** mount 终态现查（纯锚读——零模块级缓存，页内全部副本同源判定；face 解析缝锚在场 =
 * installForgeRemoteFace 已装配（mount 后 inject fiber 激活）→ 同视为 mount 终态） */
function remoteMountSettled(): boolean {
  if (globalScopeOf()[FORGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY] === true)
    return true
  return faceAnchorOf() !== undefined
}

/** 页内锚形态（解析缝 + 诊断钩——与 installForgeRemoteFace 实参同型） */
interface ForgeRemoteFaceAnchor {
  readonly resolver: () => ForgeRemoteFace | undefined
  readonly diag?: (line: string) => void
}

/** 宿主全局对象（browser 束 = window；vitest/node = globalThis——测试面同键直写） */
function globalScopeOf(): Record<string, unknown> {
  return globalThis as unknown as Record<string, unknown>
}

/** 锚读取（缺副本本地缝时回退；缺席 = undefined 继续本地诚实降级） */
function faceAnchorOf(): ForgeRemoteFaceAnchor | undefined {
  const anchor = globalScopeOf()[FORGE_REMOTE_FACE_ANCHOR_KEY] as
    | ForgeRemoteFaceAnchor
    | undefined
  if (anchor === undefined || anchor === null || typeof anchor !== 'object')
    return undefined
  if (typeof anchor.resolver !== 'function') return undefined
  return anchor
}

/** 生效缝（本地 install 优先——bundle 内行为不变；缺席回退页内锚） */
function faceSeamOf(): ForgeRemoteFaceAnchor {
  if (forgeRemoteResolver !== undefined)
    return { resolver: forgeRemoteResolver, diag: rpcDiag }
  return faceAnchorOf() ?? { resolver: () => undefined }
}

/**
 * 安装官方 Typert remote 解析缝（projectClient.apply 装配期调用一次）：
 * resolver 逐调用现查 ctx.remote 六族面（reflect 防御读取，缺席宿主 = undefined 诚实降级）。
 */
export function installForgeRemoteFace(
  resolver: () => ForgeRemoteFace | undefined,
  onDiag?: (line: string) => void,
): void {
  forgeRemoteResolver = resolver
  if (onDiag !== undefined) rpcDiag = onDiag
  // 页内锚同步发布（跨 bundle 副本单例——见 FORGE_REMOTE_FACE_ANCHOR_KEY 注）
  globalScopeOf()[FORGE_REMOTE_FACE_ANCHOR_KEY] = { resolver, diag: onDiag }
}

/** face 解析缝（apply 期安装——每调用现查不缓存） */
let forgeRemoteResolver: (() => ForgeRemoteFace | undefined) | undefined

/**
 * 现查 forge remote face（fix-15 传输适配消费面）：apply 装配的解析缝 + 页内锚回退
 * （faceSeamOf 同口径）逐调用现查，缺席 = undefined（调用方 typed 降级）。
 */
export function forgeRemoteFaceOf(): ForgeRemoteFace | undefined {
  return faceSeamOf().resolver()
}

/**
 * namespace face 归一取法（导出面——fix-15 dock tab 族 Typert 传输适配同用此取法，
 * 零形状漂移副本；归一规则与 namespaceOf 同：Map → namespaces 对象 → 顶层三形态回退）。
 */
export function namespaceFaceOf(
  face: ForgeRemoteFace,
  namespace: keyof ForgeRemoteFace,
): ForgeRemoteNamespaceFace | undefined {
  const rawNamespaces = (face as unknown as Record<string, unknown>)[
    'namespaces'
  ]
  if (
    rawNamespaces !== undefined &&
    rawNamespaces !== null &&
    typeof rawNamespaces === 'object' &&
    typeof (rawNamespaces as { get?: unknown })['get'] === 'function'
  ) {
    const entry = (rawNamespaces as Map<string, { service?: unknown }>).get(
      namespace as string,
    ) as { service?: unknown } | undefined
    const service = entry?.service
    if (
      service === undefined ||
      service === null ||
      typeof service !== 'object'
    )
      return undefined
    return service as ForgeRemoteNamespaceFace
  }
  const holder =
    rawNamespaces !== undefined &&
    rawNamespaces !== null &&
    typeof rawNamespaces === 'object'
      ? (rawNamespaces as Record<string, unknown>)
      : (face as unknown as Record<string, unknown>)
  const ns = holder[namespace] as unknown
  if (ns === undefined || ns === null || typeof ns !== 'object')
    return undefined
  return ns as ForgeRemoteNamespaceFace
}

/** 必选族 forge:* namespace 键单源（forgeFaceOf 形状归一 + apply 期 inject 边声明共用）。
 *  2.9 逐族核销：forgeWorktree = self-anchor 归属解析消费（保留）；forgeProjects/forgeFs/
 *  forgeBugs/forgeFeatures = task-loop ui 侧零消费同径移除（去向列任务结算）。 */
export const FORGE_REMOTE_NAMESPACES = ['forgeWorktree'] as const

/**
 * 可选族 forge:* namespace 键单源（project 包 FORGE_REMOTE_OPTIONAL_NAMESPACES 同型——
 * f3 先例承袭）：在场即并入 forgeFaceOf 归一面、缺席不参与门控不阻断其余族解析。
 * forgeTasks = 本包自供族（任务 tab 数据单门——「仅 forgeTasks 在场」可达，永不为外族
 * 门控条件）；forgeDirs/forgeDocs/forgeKnowledge/forgeSettings = dock tab 族可选数据通道
 * （typert-transport SEG_NAMESPACE 消费）。可选族不得入 apply 期 inject 边声明（外插件
 * 缺席 = 子 fiber 挂死红线）。
 */
export const FORGE_REMOTE_OPTIONAL_NAMESPACES = [
  'forgeTasks',
  'forgeDirs',
  'forgeDocs',
  'forgeKnowledge',
  'forgeSettings',
] as const

/**
 * forge remote face 归一解析（apply 期 inject 子 fiber 解析缝消费——bug 145b3d3b 同型 +
 * 2.9 forgeTasks 解析缝修口）：官方 gateway client 半 rc.2 形态 = ClientRemoteService，
 * namespace 面物化为 remote.namespaces Map（entry {service}）+ remote.<ns> 平铺 cordis
 * 服务。归一取法复用 namespaceFaceOf 三形态回退（Map → namespaces 对象 → 顶层属性）。
 * 2.9 改型（project f3 可选族归一先例承袭 + 外族门控解除）：必选族（FORGE_REMOTE_
 * NAMESPACES）+ 可选族（FORGE_REMOTE_OPTIONAL_NAMESPACES——forgeTasks 自供族含）在场
 * 即并入归一面，任一族缺席不再门控其余族（AC②「仅 forgeTasks 在场」可达）；全族缺席
 * = undefined 诚实降级。逐调用现查（AGENTS 1.6——不缓存不 memoize）。
 */
export function forgeFaceOf(fiberCtx: unknown): ForgeRemoteFace | undefined {
  try {
    const face = (fiberCtx as { remote?: unknown })['remote']
    if (face === undefined || face === null || typeof face !== 'object')
      return undefined
    const normalized: Record<string, unknown> = {}
    for (const ns of [
      ...FORGE_REMOTE_NAMESPACES,
      ...FORGE_REMOTE_OPTIONAL_NAMESPACES,
    ]) {
      const nsFace = namespaceFaceOf(face as ForgeRemoteFace, ns)
      if (nsFace !== undefined) normalized[ns] = nsFace
    }
    if (Object.keys(normalized).length === 0) return undefined
    return normalized as unknown as ForgeRemoteFace
  } catch {
    return undefined
  }
}

/** 方法取法（缺席/非函数 = undefined——typed unavailable 信封投影） */
function methodOf(
  ns: ForgeRemoteNamespaceFace | undefined,
  method: string,
): ((...args: never[]) => unknown) | undefined {
  const fn = ns?.[method] as unknown
  return typeof fn === 'function'
    ? (fn as (...args: never[]) => unknown)
    : undefined
}

/** RemoteResult 信封投影（ok → data；failure {code,message,details} → RpcErrorPayload 形） */
function remoteResultOf(raw: unknown, channel: string): unknown {
  if (raw === null || typeof raw !== 'object' || !('ok' in raw)) {
    throw new Error(
      `dsh-forge project client: forge remote 响应形状非法（channel=${channel}）——期望 RemoteResult 信封，实得 ${raw === null ? 'null' : typeof raw}`,
    )
  }
  const result = raw as {
    ok: boolean
    value?: unknown
    error?: { code?: unknown; message?: unknown; details?: unknown }
  }
  if (result.ok) return { ok: true, data: result.value }
  return {
    ok: false,
    error: {
      code:
        typeof result.error?.code === 'string' ? result.error.code : 'internal',
      message:
        typeof result.error?.message === 'string'
          ? result.error.message
          : 'forge remote failure',
      data: result.error?.details,
    },
  }
}

/**
 * typert face 方法解析 + 缺席降级块单源（clean-code-review P1-7——invokeRemote/streamRemote
 * 逐字双份收敛）：faceSeamOf → resolver → namespaceFaceOf → methodOf 取法 + 消费面 warn 门控
 * 诊断 + typed Error 抛出。返回方法引用；面缺席抛 Error（调用方降级语义不变）。
 */
function remoteFaceMethodOf(
  namespace: keyof ForgeRemoteFace,
  method: string,
): (...args: unknown[]) => unknown {
  const seam = faceSeamOf()
  const face = seam.resolver()
  const ns = face === undefined ? undefined : namespaceFaceOf(face, namespace)
  const fn = methodOf(ns, method)
  if (fn === undefined) {
    const line = `dsh-forge project client: 官方 forge remote 面缺席（${String(namespace)}.${method}）——通道不可用（诚实降级）`
    // 消费面 warn 门控（fix-2 竞速分类钉）：contribution mount 终态前的面缺席属装配时序
    // 竞速窗口——typed Error 照抛（调用方降级语义不变），console 诊断静默（boot 窗口零
    // 「面缺席」降级记录）；mount 终态后的真缺席保持诚实 warn/diag。
    if (remoteMountSettled()) {
      const diag = seam.diag ?? rpcDiag
      if (diag !== undefined) diag(line)
      else console.warn(`[forge-rpc-transport] ${line}`)
    }
    throw new Error(line)
  }
  return fn as (...args: unknown[]) => unknown
}

/** typert 调用（一元——位置参直透 + RemoteResult 信封投影 + typed error 抛出） */
async function invokeRemote<T>(
  namespace: keyof ForgeRemoteFace,
  method: string,
  args: readonly unknown[],
): Promise<T> {
  const fn = remoteFaceMethodOf(namespace, method)
  return invokeEnvelope(
    await (fn as (...args: unknown[]) => unknown)(...args),
    `${String(namespace)}/${method}`,
  )
}

async function invokeEnvelope<T>(raw: unknown, channel: string): Promise<T> {
  const result = remoteResultOf(raw, channel) as RpcResult<T>
  if (result.ok) return result.data
  throw new RpcClientError(result.error)
}

/** typert 流调用（mode:'stream'——AsyncIterable 帧直透，缺席 face = 诚实降级 throw；
 *  缺席降级块与 invokeRemote 单源（remoteFaceMethodOf——P1-7 收敛） */
function streamRemote<T>(
  namespace: keyof ForgeRemoteFace,
  method: string,
  args: readonly unknown[],
): AsyncIterable<T> {
  const fn = remoteFaceMethodOf(namespace, method)
  const handle = (fn as (...args: unknown[]) => unknown)(
    ...args,
  ) as AsyncIterable<T>
  return (async function* () {
    for await (const frame of handle) yield frame
  })()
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
  /** 封存态 follow 流（mode:'stream'——baseline + 增量快照帧，AC② 推流化） */
  followSeal(q: WorktreeSealRequest): AsyncIterable<WorktreeSealResult>
  select(q: WorktreeSelectRequest): Promise<WorktreeSelectResult>
  selected(q: {
    readonly projectRoot: string
  }): Promise<{ readonly path?: string }>
  ensureWorkspace(
    q: WorktreeEnsureWorkspaceRequest,
  ): Promise<WorktreeEnsureWorkspaceResult>
  /** 批量归属解析（sidebar 树分组/概览锚定——身份归并单点；1.6 Typert 正典通路） */
  resolve(q: WorktreeResolveRequest): Promise<WorktreeResolveResult>
}

/** forge:dirs/* 面方法集（基本信息区五行目录事实——host 侧锚注册表解析下发，UI 只渲染） */
export interface ForgeDirsRpc {
  facts(projectId: string): Promise<DirFactRow[]>
}

/**
 * forge RPC client（传输 = 官方 Typert remote face，installForgeRemoteFace 注入真身）。
 * 2.9 逐族核销收窄：projects/fs/bugs/features 面 = task-loop ui 侧零消费同径移除（消费
 * 方在 project 包侧副本）；本包消费面 = worktree（self-anchor 归属解析）+ dirs（可选边）。
 */
export interface ForgeRpcClient {
  readonly worktree: ForgeWorktreeRpc
  readonly dirs: ForgeDirsRpc
}

export function createForgeRpcClient(): ForgeRpcClient {
  return {
    worktree: {
      list: (q) =>
        invokeRemote<WorktreeListResult>('forgeWorktree', 'list', [q]),
      create: (q) =>
        invokeRemote<WorktreeCreateResult>('forgeWorktree', 'create', [q]),
      delete: (q) =>
        invokeRemote<WorktreeDeleteResult>('forgeWorktree', 'delete', [q]),
      aheadBehind: (q) =>
        invokeRemote<WorktreeAheadBehindResult>(
          'forgeWorktree',
          'aheadBehind',
          [q],
        ),
      branches: (q) =>
        invokeRemote<WorktreeBranchesResult>('forgeWorktree', 'branches', [q]),
      checks: (q) =>
        invokeRemote<WorktreeChecksResult>('forgeWorktree', 'checks', [q]),
      seal: (q) =>
        invokeRemote<WorktreeSealResult>('forgeWorktree', 'seal', [q]),
      followSeal: (q) =>
        streamRemote<WorktreeSealResult>('forgeWorktree', 'followSeal', [q]),
      select: (q) =>
        invokeRemote<WorktreeSelectResult>('forgeWorktree', 'select', [q]),
      selected: (q) =>
        invokeRemote<{ readonly path?: string }>('forgeWorktree', 'selected', [
          q,
        ]),
      ensureWorkspace: (q) =>
        invokeRemote<WorktreeEnsureWorkspaceResult>(
          'forgeWorktree',
          'ensureWorkspace',
          [q],
        ),
      resolve: (q) =>
        invokeRemote<WorktreeResolveResult>('forgeWorktree', 'resolve', [q]),
    },
    dirs: {
      facts: (projectId) =>
        invokeRemote<DirFactRow[]>('forgeDirs', 'facts', [{ projectId }]),
    },
  }
}

/** RPC client 构造器（缺省 = typert 真身；注入 = 测试面覆写 installForgeRemoteFace） */
export type RpcClientFactory = () => ForgeRpcClient

/** 缺省构造：官方 Typert remote 真身（face 缺席构造期不抛——调用期诚实降级） */
export function preloadRpcClientFactory(): ForgeRpcClient {
  return createForgeRpcClient()
}
