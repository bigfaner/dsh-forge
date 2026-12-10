// forgeKnowledge 遥控器取面缝（knowledge-typert-data-path——定位：装配，插件 bundle 内部
// 面，零 shell 副本）。传输真身 = 官方 Typert Remote namespace `forgeKnowledge`（$mount
// 贡献 = generator 产出 ./remote TYPERT_REMOTE，手写表退役）。与 plugins/project/ui/rpc.ts
// 的差异：单命名空间形态（无六族硬门控与可选族归一——门控即「此一面在场」）、mount 终态
// 锚页内键为本包自有（D1——knowledge rpc.ts 无跨 bundle 副本共享需求，共键会把两插件的
// mount 生命周期耦合）、不带 streamRemote（九法均 unary——D2）。
// face 安装：apply 期 installKnowledgeRemoteFace 安装解析缝（逐调用现查不缓存——AGENTS 1.6），
// remote.forgeKnowledge 面缺席 = 通道不可用诚实降级（diag 留痕 + typed Error，不静默不炸壳；
// mount 终态前竞速窗口的诊断静默——FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY 注）。
// 信封拆装：RemoteResult → data（value 原样），failure → 抛 RpcClientError（typed error
// 反序列化），形状非法 fail-loud。descriptor/codec 由构建期生成物锁定。
import {
  type DomainNode,
  type EntryActionReceipt,
  type EntryActionRequest,
  type EntryDetail,
  type EntryDetailQuery,
  type KnowledgeCard,
  type ListEntriesQuery,
  type RecallFeedbackOutcome,
  type RecallFeedbackRequest,
  type RecallGroup,
  type SessionRecallQuery,
} from '@dsh-forge/lib-api/dto/knowledge'
import { type ErrorCode, type RpcErrorPayload } from '@dsh-forge/lib-api/errors'
import { type RpcResult } from '@dsh-forge/lib-api/dto/rpc'
import { type ForgeRemoteNamespaceFace } from '@dsh-forge/lib-ui/forge-remote-namespaces'

// ───────────────── typed error（rpc-channels.ts 同型迁置——消费面 catch → rpcUiState 链不变） ─────────────────

/** typed error 的客户端形态（code ∈ contracts 码池保真过 wire；data = 结构化附载原样保存） */
export class RpcClientError extends Error {
  readonly code: ErrorCode
  readonly data: unknown

  constructor(payload: RpcErrorPayload) {
    super(payload.message)
    this.name = 'RpcClientError'
    this.code = payload.code
    this.data = payload.data
  }
}

// ───────────────── 命名空间窄镜像（单源 = lib-api dto/knowledge 的 Typert 线上传输类型——
// 该族类型由 spec 改动范围「lib/api dto/knowledge.ts 新增」行落地，未落地前本包先以窄镜像
// 承接消费面；迁移点：两 interface 换 lib-api 再导出即净） ─────────────────

/** 知识库归属单位（命名空间 = forge 的 project 或独立 dsh 原生工作区——本 spec 只承接，kind 值域本批只有 dsh-workspace） */
export interface KnowledgeNamespace {
  readonly id: string
  readonly kind: 'dsh-workspace'
}

/** heat 出参单行（Typert src-json codec 下 Map 不可序列化——端点出参数组形） */
export interface HeatEntry {
  readonly entryId: number
  readonly count: number
}

// ───────────────── 页内跨 bundle 单例锚（键为本包自有——D1） ─────────────────

/** 页内 face 解析缝锚键（写读双注：写入器 = knowledgeClient.apply 子 fiber 激活回调） */
export const FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY =
  '__dshForgeKnowledgeRemoteFace'

/**
 * 页内 mount 终态锚键（首拉竞速分类钉）：写入器 = knowledgeClient.apply 的子 fiber 激活
 * 回调（终态 = 缝装配完成，非 $mount resolve——bug 05c726ae 教训：$mount resolve 与 inject
 * 子 fiber 激活间有微任务隙，终态早翻会让消费方「落座后重取一次」落空）。
 * 竞速窗口（键缺席 = contribution mount 未落座）的面缺席属装配时序竞速——降级静默（typed
 * Error 照抛，仅 console warn 门控）；mount 终态后的面缺席保持诚实 warn。
 * 锚只回答「竞速窗口是否已关闭」，不作服务在场缓存——face 是否可用永远现查。
 */
export const FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY =
  '__dshForgeKnowledgeRemoteMountSettled'

/** 页内 mount 等待者锚键（mark 侧逐份唤醒——页内单例共享同一 Set） */
export const FORGE_KNOWLEDGE_REMOTE_MOUNT_WAITERS_KEY =
  '__dshForgeKnowledgeRemoteMountWaiters'

/** mount 终态发布（子 fiber 激活回调内调用一次——页内全局单点；同时唤醒全部等待者并清空） */
export function markKnowledgeRemoteMountSettled(): void {
  globalScopeOf()[FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY] = true
  const waiters = globalScopeOf()[FORGE_KNOWLEDGE_REMOTE_MOUNT_WAITERS_KEY]
  if (waiters instanceof Set) {
    for (const wake of waiters) (wake as () => void)()
    waiters.clear()
  }
}

/**
 * mount 终态锚复位（knowledgeClient.apply 每次 $mount 前调用——插件重载会重跑 $mount，
 * 上一代留下的终态锚若不清 = 新一代落座前的面缺席被误判为「落座后的真缺席」，竞速窗口
 * 失守）。FACE 锚同步清除：重载时旧代际 FACE 锚残留会让新代际首拉失败被误判为已落座
 * （bug 05c726ae 残留三同款——重载双代际交错）。
 */
export function resetKnowledgeRemoteMountSettled(): void {
  const scope = globalScopeOf()
  delete scope[FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY]
  delete scope[FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY]
}

/**
 * mount 终态现查（导出面——消费面在面缺席首拉失败后判「是否时序竞速窗口」：未落座才值得
 * 等落座重取，落座后的真缺席保持诚实降级不重试）。
 */
export function knowledgeRemoteMountSettled(): boolean {
  if (globalScopeOf()[FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY] === true)
    return true
  return faceAnchorOf() !== undefined
}

/**
 * 等 mount 终态（订阅页内 mount 终态锚，禁自造轮询/定时器）：已落座 = 即刻 resolve；
 * 未落座 = 挂起至下一次 markKnowledgeRemoteMountSettled 发布。调用方语义 = 「面缺席且
 * mount 未落座时，等落座后重取一次」。
 */
export function waitForKnowledgeRemoteMountSettled(): Promise<void> {
  if (knowledgeRemoteMountSettled()) return Promise.resolve()
  return waitForNextKnowledgeRemoteMountSettled()
}

/**
 * 等下一次 mount 终态发布（无条件版——不看现态，纯等下一次 mark 唤醒）：消费方 = error
 * 相位的代际重取常驻等待者——插件热重载 reset + $mount 后新代际落座即再发布一次，effect
 * 依赖不随代际变化的消费方靠它跨代际重取。已落座不即刻 resolve（否则常驻等待者空转）。
 */
export function waitForNextKnowledgeRemoteMountSettled(): Promise<void> {
  return new Promise<void>((resolve) => {
    const scope = globalScopeOf()
    let waiters = scope[FORGE_KNOWLEDGE_REMOTE_MOUNT_WAITERS_KEY]
    if (!(waiters instanceof Set)) {
      waiters = new Set<() => void>()
      scope[FORGE_KNOWLEDGE_REMOTE_MOUNT_WAITERS_KEY] = waiters
    }
    const wake = (): void => {
      ;(waiters as Set<() => void>).delete(wake)
      resolve()
    }
    ;(waiters as Set<() => void>).add(wake)
  })
}

/** 宿主全局对象（browser 束 = window；vitest/node = globalThis——测试面同键直写） */
function globalScopeOf(): Record<string, unknown> {
  return globalThis as unknown as Record<string, unknown>
}

/** 页内锚形态（解析缝 + 诊断钩——与 installKnowledgeRemoteFace 实参同型） */
interface KnowledgeRemoteFaceAnchor {
  readonly resolver: () => ForgeRemoteNamespaceFace | undefined
  readonly diag?: (line: string) => void
}

/** 锚读取（缺本地缝时回退；缺席/劣形 = undefined 继续本地诚实降级） */
function faceAnchorOf(): KnowledgeRemoteFaceAnchor | undefined {
  const anchor = globalScopeOf()[FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY] as
    | KnowledgeRemoteFaceAnchor
    | undefined
  if (anchor === undefined || anchor === null || typeof anchor !== 'object')
    return undefined
  if (typeof anchor.resolver !== 'function') return undefined
  return anchor
}

/** 生效缝（本地 install 优先——bundle 内行为不变；缺席回退页内锚） */
function faceSeamOf(): KnowledgeRemoteFaceAnchor {
  if (knowledgeRemoteResolver !== undefined)
    return { resolver: knowledgeRemoteResolver, diag: rpcDiag }
  return faceAnchorOf() ?? { resolver: () => undefined }
}

/**
 * 安装 forgeKnowledge 命名空间解析缝（knowledgeClient.apply 子 fiber 激活回调装配期调用
 * 一次）：resolver 持子 fiber ctx 逐调用现查（AGENTS 1.6 检测永不缓存）；fiber 撤销后
 * 缝读取抛错 = 诚实降级 undefined。
 */
export function installKnowledgeRemoteFace(
  resolver: () => ForgeRemoteNamespaceFace | undefined,
  onDiag?: (line: string) => void,
): void {
  knowledgeRemoteResolver = resolver
  if (onDiag !== undefined) rpcDiag = onDiag
  // 页内锚同步发布（跨副本单例——见 FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY 注）
  globalScopeOf()[FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY] = {
    resolver,
    diag: onDiag,
  }
}

/** face 解析缝（apply 期安装——每调用现查不缓存） */
let knowledgeRemoteResolver:
  | (() => ForgeRemoteNamespaceFace | undefined)
  | undefined

/** 降级诊断钩子（apply 期可选安装——缺席 console 兜底，client 束豁免面） */
let rpcDiag: ((line: string) => void) | undefined

/**
 * 单命名空间归一取法（官方 gateway client 半 rc.2 ClientRemoteService 三形态回退：
 * remote.namespaces Map（entry {service}）→ namespaces 普通对象 → remote 顶层属性——
 * project 侧 namespaceFaceOf 同型；lib-ui 全集与 ForgeNamespace 键域扩容 `forgeKnowledge`
 * 归 spec 改动范围 lib-ui 行，未落地前本包先落单命名空间版）。缺席/劣形 = undefined，
 * 调用方 typed 降级；零状态纯函数。
 */
function knowledgeNamespaceFaceOf(
  face: object,
): ForgeRemoteNamespaceFace | undefined {
  const rawNamespaces = (face as Record<string, unknown>)['namespaces']
  if (
    rawNamespaces !== undefined &&
    rawNamespaces !== null &&
    typeof rawNamespaces === 'object' &&
    typeof (rawNamespaces as { get?: unknown })['get'] === 'function'
  ) {
    const entry = (rawNamespaces as Map<string, { service?: unknown }>).get(
      'forgeKnowledge',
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
      : (face as Record<string, unknown>)
  const ns = holder['forgeKnowledge'] as unknown
  if (ns === undefined || ns === null || typeof ns !== 'object')
    return undefined
  return ns as ForgeRemoteNamespaceFace
}

/**
 * 现查 forgeKnowledge 命名空间面（inject 子 fiber ctx 消费）：ctx.remote 缺席/劣形 =
 * undefined 诚实降级；face 归一取法见 knowledgeNamespaceFaceOf。
 */
export function forgeKnowledgeFaceOf(
  fiberCtx: unknown,
): ForgeRemoteNamespaceFace | undefined {
  try {
    const face = (fiberCtx as { remote?: unknown })['remote']
    if (face === undefined || face === null || typeof face !== 'object')
      return undefined
    return knowledgeNamespaceFaceOf(face)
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
function remoteResultOf(raw: unknown, method: string): unknown {
  if (raw === null || typeof raw !== 'object' || !('ok' in raw)) {
    throw new Error(
      `dsh-forge knowledge client: forge remote 响应形状非法（forgeKnowledge/${method}）——期望 RemoteResult 信封，实得 ${raw === null ? 'null' : typeof raw}`,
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
 * typert face 方法解析 + 缺席降级块单源：faceSeamOf → resolver → 现查面 → methodOf 取法
 * + 消费面 warn 门控诊断 + typed Error 抛出。返回方法引用；面缺席抛 Error（调用方降级
 * 语义不变）。
 */
function remoteFaceMethodOf(method: string): (...args: unknown[]) => unknown {
  const seam = faceSeamOf()
  const fn = methodOf(seam.resolver(), method)
  if (fn === undefined) {
    const line = `dsh-forge knowledge client: 官方 forge remote 面缺席（forgeKnowledge.${method}）——通道不可用（诚实降级）`
    // 消费面 warn 门控（竞速分类钉）：contribution mount 终态前的面缺席属装配时序竞速
    // 窗口——typed Error 照抛（调用方降级语义不变），console 诊断静默（boot 窗口零
    // 「面缺席」降级记录）；mount 终态后的真缺席保持诚实 warn/diag。
    if (knowledgeRemoteMountSettled()) {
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
  method: string,
  args: readonly unknown[],
): Promise<T> {
  const fn = remoteFaceMethodOf(method)
  return invokeEnvelope(
    await (fn as (...args: unknown[]) => unknown)(...args),
    method,
  )
}

async function invokeEnvelope<T>(raw: unknown, method: string): Promise<T> {
  const result = remoteResultOf(raw, method) as RpcResult<T>
  if (result.ok) return result.data
  throw new RpcClientError(result.error)
}

// ── forgeKnowledge/* 面方法集（与 host ForgeKnowledgeRemote 九端点一一对应；出参 wire 形
//    权威 = host/assembly/typert-remotes.ts）──

/** forgeKnowledge 七法（旧 connection 面 knowledge 七法同集——签名不变，Transport 面退役） */
export interface KnowledgeMethodsRpc {
  /** 域树聚合（domainPath 派生 ≤3 层，节点计数含子域；底表 = listEntries） */
  browse(projectId: string): Promise<DomainNode[]>
  /** 浏览卡片（组合过滤：目录路径前缀 × 关键词细分 × 状态片——服务端执行） */
  listEntries(q: ListEntriesQuery): Promise<KnowledgeCard[]>
  /** 详情抽屉（含 Markdown 正文按需读取） */
  entryDetail(q: EntryDetailQuery): Promise<EntryDetail>
  /** 热度 = 使用事件按条目计数（数组形——Map 不可序列化；UI 现状零直呼消费，heat 徽标来自 listEntries join） */
  heat(projectId: string): Promise<readonly HeatEntry[]>
  /** 召回 tab 数据源（call_id 聚合分组 + 命中快照展开） */
  sessionRecall(q: SessionRecallQuery): Promise<RecallGroup[]>
  /** 人工裁决（判别联合动词；逐条回执 code 封闭码集——文案分派键） */
  entryAction(req: EntryActionRequest): Promise<EntryActionReceipt>
  /** 召回反馈动作（判别联合——行级 👍/👎/撤销 + 事件级 👎 批/批撤销） */
  recallFeedback(req: RecallFeedbackRequest): Promise<RecallFeedbackOutcome>
}

/** forgeKnowledge 命名空间两法（命名空间是知识库的归属单位，取代 projectId 归属键——spec 命名空间口径） */
export interface KnowledgeNamespacesRpc {
  listNamespaces(): Promise<readonly KnowledgeNamespace[]>
  getNamespace(id: string): Promise<KnowledgeNamespace>
}

/** knowledge RPC client（传输 = 官方 Typert remote face，installKnowledgeRemoteFace 注入真身） */
export interface KnowledgeRpcClient {
  readonly knowledge: KnowledgeMethodsRpc
  readonly namespaces: KnowledgeNamespacesRpc
}

/** 缺省构造：官方 Typert remote 真身（face 缺席构造期不抛——调用期诚实降级） */
export function createKnowledgeRpcClient(): KnowledgeRpcClient {
  return {
    knowledge: {
      browse: (projectId) =>
        invokeRemote<DomainNode[]>('browse', [{ projectId }]),
      listEntries: (q) => invokeRemote<KnowledgeCard[]>('listEntries', [q]),
      entryDetail: (q) => invokeRemote<EntryDetail>('entryDetail', [q]),
      heat: (projectId) =>
        invokeRemote<readonly HeatEntry[]>('heat', [{ projectId }]),
      sessionRecall: (q) => invokeRemote<RecallGroup[]>('sessionRecall', [q]),
      entryAction: (req) =>
        invokeRemote<EntryActionReceipt>('entryAction', [req]),
      recallFeedback: (req) =>
        invokeRemote<RecallFeedbackOutcome>('recallFeedback', [req]),
    },
    namespaces: {
      listNamespaces: () =>
        invokeRemote<readonly KnowledgeNamespace[]>('listNamespaces', []),
      getNamespace: (id) =>
        invokeRemote<KnowledgeNamespace>('getNamespace', [{ id }]),
    },
  }
}
