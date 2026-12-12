// forgeKnowledge 遥控器取面缝（定位：装配，插件 bundle 内部面，零 shell 副本）。传输真身
// = 官方 Typert Remote namespace `forgeKnowledge`（$mount 贡献 = generator 产出
// ../dist/typert.remote-client.js 的 TYPERT_REMOTE）。anchor/信封/唤醒机械单源 =
// @dsh-forge/lib-ui/rpc-core（M8b 修复版：waitersAnchorKey 唤醒闭环 + logPrefix 参数化），
// 本件只承载 knowledge 域装配参数（页内三锚键为本包自有——knowledge rpc.ts 无跨 bundle
// 副本共享需求，共键会把两插件的 mount 生命周期耦合）与带类型远端面消费（wire 方法签名
// = generator 产出的 TypertRemoteNamespaceMap['forgeKnowledge'] 增广，弱类型
// ForgeRemoteNamespaceFace 消费退役）。
// face 安装：apply 期 installKnowledgeRemoteFace 安装解析缝（逐调用现查不缓存——AGENTS 1.6），
// remote.forgeKnowledge 面缺席 = 通道不可用诚实降级（diag 留痕 + typed Error，不静默不炸壳）。
import type {
  DomainNode,
  EntryActionReceipt,
  EntryActionRequest,
  EntryDetail,
  EntryDetailQuery,
  HeatEntry,
  KnowledgeCard,
  KnowledgeNamespace,
  ListEntriesQuery,
  RecallFeedbackOutcome,
  RecallFeedbackRequest,
  RecallGroup,
  SessionRecallQuery,
} from '@dsh-forge/lib-api/dto/knowledge'
import { createForgeRpcCore, RpcClientError } from '@dsh-forge/lib-ui/rpc-core'
import type { ForgeRemoteFace } from '@dsh-forge/lib-ui/forge-remote-namespaces'
import type {
  RemoteResult,
  TypertClientRemote,
  TypertRemoteNamespaceMap,
} from '@deepseek-ai/dsh-typert-protocol'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '../dist/typert.remote-client.js'

declare module '@deepseek-ai/cordis' {
  interface Context {
    remote: TypertClientRemote
  }
}

type KnowledgeRemoteFaceView = {
  [K in keyof TypertClientRemote]: K extends 'forgeKnowledge'
    ? {
        [M in keyof TypertRemoteNamespaceMap['forgeKnowledge']]: TypertRemoteNamespaceMap['forgeKnowledge'][M]
      }
    : TypertClientRemote[K]
}

export { RpcClientError }

// ───────────────── 线上传输类型再导出（单源 = lib-api dto/knowledge） ─────────────────

export type { HeatEntry, KnowledgeNamespace }

// ───────────────── 页内跨 bundle 单例锚（键为本包自有） ─────────────────

/** 页内 face 解析缝锚键（写读双注：写入器 = knowledgeClient.apply 子 fiber 激活回调） */
export const FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY =
  '__dshForgeKnowledgeRemoteFace'

/**
 * 页内 mount 终态锚键（首拉竞速分类钉）：写入器 = knowledgeClient.apply 的子 fiber 激活
 * 回调（终态 = 缝装配完成，非 $mount resolve——$mount resolve 与 inject 子 fiber 激活间
 * 有微任务隙，终态早翻会让消费方「落座后重取一次」落空）。竞速窗口（键缺席 =
 * contribution mount 未落座）的面缺席属装配时序竞速——降级静默；mount 终态后的面缺席
 * 保持诚实 warn。锚只回答「竞速窗口是否已关闭」，不作服务在场缓存——face 是否可用永远现查。
 */
export const FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY =
  '__dshForgeKnowledgeRemoteMountSettled'

/** 页内 mount 等待者锚键（mark 侧逐份唤醒——页内单例共享同一 Set） */
export const FORGE_KNOWLEDGE_REMOTE_MOUNT_WAITERS_KEY =
  '__dshForgeKnowledgeRemoteMountWaiters'

const knowledgeRpcCore = createForgeRpcCore({
  faceAnchorKey: FORGE_KNOWLEDGE_REMOTE_FACE_ANCHOR_KEY,
  mountSettledAnchorKey: FORGE_KNOWLEDGE_REMOTE_MOUNT_SETTLED_ANCHOR_KEY,
  waitersAnchorKey: FORGE_KNOWLEDGE_REMOTE_MOUNT_WAITERS_KEY,
  logPrefix: 'dsh-forge knowledge client',
})

/** mount 终态发布（子 fiber 激活回调内调用一次——页内全局单点；同时唤醒全部等待者并清空） */
export function markKnowledgeRemoteMountSettled(): void {
  knowledgeRpcCore.publishForgeRemoteMountSettled()
}

/**
 * mount 终态锚复位（knowledgeClient.apply 每次 $mount 前调用——插件重载会重跑 $mount，
 * 上一代留下的终态锚若不清 = 新一代落座前的面缺席被误判为「落座后的真缺席」，竞速窗口
 * 失守）。FACE 锚同步清除：重载时旧代际 FACE 锚残留会让新代际首拉失败被误判为已落座。
 */
export function resetKnowledgeRemoteMountSettled(): void {
  knowledgeRpcCore.resetForgeRemoteMountSettled()
}

/**
 * mount 终态现查（导出面——消费面在面缺席首拉失败后判「是否时序竞速窗口」：未落座才值得
 * 等落座重取，落座后的真缺席保持诚实降级不重试）。
 */
export function knowledgeRemoteMountSettled(): boolean {
  return knowledgeRpcCore.forgeRemoteMountSettled()
}

/**
 * 等 mount 终态（订阅页内 mount 终态锚，禁自造轮询/定时器）：已落座 = 即刻 resolve；
 * 未落座 = 挂起至下一次 markKnowledgeRemoteMountSettled 发布。调用方语义 = 「面缺席且
 * mount 未落座时，等落座后重取一次」。
 */
export function waitForKnowledgeRemoteMountSettled(): Promise<void> {
  return knowledgeRpcCore.waitForForgeRemoteMountSettled()
}

/**
 * 等下一次 mount 终态发布（无条件版——不看现态，纯等下一次 mark 唤醒）：消费方 = error
 * 相位的代际重取常驻等待者——插件热重载 reset + $mount 后新代际落座即再发布一次，effect
 * 依赖不随代际变化的消费方靠它跨代际重取。已落座不即刻 resolve（否则常驻等待者空转）。
 */
export function waitForNextKnowledgeRemoteMountSettled(): Promise<void> {
  return knowledgeRpcCore.waitForNextForgeRemoteMountSettled()
}

/**
 * 安装 remote face 解析缝（knowledgeClient.apply 子 fiber 激活回调装配期调用一次）：
 * resolver 持子 fiber ctx 逐调用现查（AGENTS 1.6 检测永不缓存）；fiber 撤销后缝读取抛错
 * = 诚实降级 undefined。
 */
export function installKnowledgeRemoteFace(
  resolver: () => ForgeRemoteFace | undefined,
  onDiag?: (line: string) => void,
): void {
  knowledgeRpcCore.installForgeRemoteFace(resolver, onDiag)
}

/**
 * 现查 remote face（inject 子 fiber ctx 消费）：ctx.remote 缺席/劣形 = undefined 诚实降级。
 * 命名空间归一取法（官方 gateway client 半三形态回退）由 rpc-core 按注入的 namespace 键
 * 现查承担，本件不再持有命名空间解析副本。
 */
export function knowledgeRemoteFaceOf(
  fiberCtx: Context,
): ForgeRemoteFace | undefined {
  try {
    const face = fiberCtx.remote
    return face === undefined ? undefined : (face as KnowledgeRemoteFaceView)
  } catch {
    return undefined
  }
}

// ───────────────── 带类型远端面消费（wire 签名 = generator 产出增广） ─────────────────

/** 官方 Typert forgeKnowledge 命名空间 wire 面（generator 产出 declare module 增广） */
type ForgeKnowledgeWireFace = TypertRemoteNamespaceMap['forgeKnowledge']

/** wire 方法出参拆信封（RemoteResult → 裸值） */
type WireOk<M extends keyof ForgeKnowledgeWireFace> =
  Awaited<ReturnType<ForgeKnowledgeWireFace[M]>> extends RemoteResult<infer T>
    ? T
    : never

/** forgeKnowledge wire 方法分发（实参与出参逐方法对账 generator 产出签名） */
function invokeKnowledge<M extends keyof ForgeKnowledgeWireFace>(
  method: M,
  ...args: Parameters<ForgeKnowledgeWireFace[M]>
): Promise<WireOk<M>> {
  return knowledgeRpcCore.invokeRemote<WireOk<M>>(
    'forgeKnowledge',
    method,
    args,
  )
}

// ── forgeKnowledge/* 面方法集（与 host ForgeKnowledgeRemote 九端点一一对应）──

/** forgeKnowledge 七法（签名不变——消费面拆装只发生在 wire 分发层） */
export interface KnowledgeMethodsRpc {
  /** 域树聚合（domainPath 派生 ≤3 层，节点计数含子域；底表 = listEntries） */
  browse(projectId: string): Promise<readonly DomainNode[]>
  /** 浏览卡片（组合过滤：目录路径前缀 × 关键词细分 × 状态片——服务端执行） */
  listEntries(q: ListEntriesQuery): Promise<readonly KnowledgeCard[]>
  /** 详情抽屉（含 Markdown 正文按需读取） */
  entryDetail(q: EntryDetailQuery): Promise<EntryDetail>
  /** 热度 = 使用事件按条目计数（数组形——Map 不可序列化；UI 现状零直呼消费，heat 徽标来自 listEntries join） */
  heat(projectId: string): Promise<readonly HeatEntry[]>
  /** 召回 tab 数据源（call_id 聚合分组 + 命中快照展开） */
  sessionRecall(q: SessionRecallQuery): Promise<readonly RecallGroup[]>
  /** 人工裁决（判别联合动词；逐条回执 code 封闭码集——文案分派键） */
  entryAction(req: EntryActionRequest): Promise<EntryActionReceipt>
  /** 召回反馈动作（判别联合——行级 👍/👎/撤销 + 事件级 👎 批/批撤销） */
  recallFeedback(req: RecallFeedbackRequest): Promise<RecallFeedbackOutcome>
}

/** forgeKnowledge 命名空间两法（命名空间是知识库的归属单位，取代 projectId 归属键） */
export interface KnowledgeNamespacesRpc {
  listNamespaces(): Promise<readonly KnowledgeNamespace[]>
  getNamespace(id: string): Promise<KnowledgeNamespace>
}

/** knowledge RPC client（传输 = 官方 Typert remote face，installKnowledgeRemoteFace 注入真身） */
export interface KnowledgeRpcClient {
  readonly knowledge: KnowledgeMethodsRpc
  readonly namespaces: KnowledgeNamespacesRpc
}

/** RPC client 构造器（client 单源 = createKnowledgeRpcClient——注入 = 显式 props） */
export type RpcClientFactory = () => KnowledgeRpcClient

/** 缺省构造：官方 Typert remote 真身（face 缺席构造期不抛——调用期诚实降级） */
export function createKnowledgeRpcClient(): KnowledgeRpcClient {
  return {
    knowledge: {
      browse: (projectId) => invokeKnowledge('browse', { projectId }),
      listEntries: (q) => invokeKnowledge('listEntries', q),
      entryDetail: (q) => invokeKnowledge('entryDetail', q),
      heat: (projectId) => invokeKnowledge('heat', { projectId }),
      sessionRecall: (q) => invokeKnowledge('sessionRecall', q),
      entryAction: (req) =>
        knowledgeRpcCore.invokeRemote<EntryActionReceipt>(
          'forgeKnowledge',
          'entryAction',
          [req],
        ),
      recallFeedback: (req) => invokeKnowledge('recallFeedback', req),
    },
    namespaces: {
      listNamespaces: () => invokeKnowledge('listNamespaces', {}),
      getNamespace: (id) => invokeKnowledge('getNamespace', { id }),
    },
  }
}
