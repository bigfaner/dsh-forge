// forgeTasks Typert namespace client 窄面（1.13——ui-slots.md §③ B2 处方：dsh web /
// desktop 正门 = task-loop 自有 Typert Remote namespace 快照方法族，键名沿用
// forge:tasks/* 读面、transport 改型；快照方法族返回聚合 DTO——TaskCard 扩展 acProgress
// 批水化在 host 半单点完成，client 零拼装）。
//
// face 安装：entry apply 期 ctx.inject(['remote', 'remote.forgeTasks']) 子 fiber 安装解析缝
// （官方 client-ui-forge mount.ts:339 同型——namespace 服务由 host 半 TypertRemoteService
// 经 gateway 下发，子 fiber 停驻至 namespace 在场后激活）；缺席宿主 = 调用期诚实降级
// （typed Error + 诊断留痕，不炸组合）。带类型远端面消费：forgeTasks wire 面 = generator
// 产出 ../dist/typert.remote-client.js 的 declare module 增广，方法分发与信封拆装逐方法
// 对账 wire 签名；泛型读取 = lib-ui typedNamespaceFaceOf（三形态归一单源）。
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { ErrorCode, RpcErrorPayload } from '@dsh-forge/lib-api/errors'
import type {
  ContainerRef,
  TasksChannelRequests,
} from '@dsh-forge/lib-api/dto/forge'
import { RpcClientError } from '@dsh-forge/lib-ui/rpc-core'
import {
  typedNamespaceFaceOf,
  type ForgeNamespaceFaceLike,
  type ForgeRemoteRaw,
} from '@dsh-forge/lib-ui/forge-remote-namespaces'
import { forgeRemoteFaceOf, type TasksWireFace } from './rpc.js'
import type {} from '../dist/typert.remote-client.js'

// ── 聚合 DTO 结构镜像（host 半 host/assembly/typert-remotes.ts 单源——client 束自含纪律：
// type-only 形态经本镜像收口；两侧同形由 tests/ui 结构赋值机检 pin）──

/** AC 核销进度（最新结算行判据核销计数——done = met 数、total = 判据总数） */
export interface AcProgress {
  readonly done: number
  readonly total: number
}

/** 任务卡（host TaskCard 同形切片——概览行渲染所需字段族） */
export interface TaskCardView {
  readonly taskId: string
  readonly slug: string
  readonly localId: string
  readonly title: string
  readonly taskType: string
  readonly taskStatus: string
  readonly containerSlug: string
  readonly acProgress?: AcProgress
}

/** 容器任务图 DTO（cards 全量水化 AC 进度 + 边三元组——边形状 = host TaskGraphEdge 同形） */
export interface TaskGraphDtoView {
  readonly tasks: readonly TaskCardView[]
  readonly edges: readonly {
    readonly taskId: string
    readonly prerequisiteId: string
    readonly origin?: string
  }[]
}

/** 任务板快照（follow 流帧载荷——cards + stats 一次取齐） */
export interface TaskBoardDtoView {
  readonly projectKey: string
  readonly cards: readonly TaskCardView[]
  readonly stats: {
    readonly total: number
    readonly byStatus: Readonly<Record<string, number>>
    readonly unmetPending?: number
    readonly gatedPending?: number
  }
}

/** follow 流全量快照信封（Envelope<T>——baseline 帧 seq=0，泛型基型实例化点） */
export interface TasksBoardEnvelope {
  readonly seq: number
  readonly snapshot: TaskBoardDtoView
}

/** list 查询参（wire 契约单源 = lib/api TasksChannelRequests["list"]——bug 553ec45a/0cb51984
 *  修型：界面侧零手拼，容器引用 = source{kind,slug}，slug 键宿主边界校验剥离即失效） */
export type TasksListQuery = TasksChannelRequests['list']

/** follow 查询参（list 同形作用域——容器限定可选 source；follow 流宿主半 wire 仍持 slug
 *  键，发送侧归一归 tasks-hub） */
export interface TasksFollowQuery {
  readonly projectId: string
  readonly source?: ContainerRef
}

/** forgeTasks namespace 方法族消费切片（host ForgeTasksRemote 同形——快照读 + follow 流；单源 = lib-ui ForgeNamespaceFaceLike 映射面） */
export type ForgeTasksNamespaceFace = ForgeNamespaceFaceLike

/** 解析缝（entry apply 期安装——逐调用现查不缓存，AGENTS 1.6） */
let forgeTasksResolver: (() => ForgeTasksNamespaceFace | undefined) | undefined
let tasksDiag: ((line: string) => void) | undefined

/**
 * 安装 forgeTasks namespace 解析缝（entry apply 期 ctx.inject 子 fiber 调用一次）；
 * onDiag = 降级诊断注入（client 束豁免面 console 兜底）。
 */
export function installForgeTasksFace(
  resolver: () => ForgeTasksNamespaceFace | undefined,
  onDiag?: (line: string) => void,
): void {
  forgeTasksResolver = resolver
  if (onDiag !== undefined) tasksDiag = onDiag
}

/**
 * forgeTasks namespace 现查（本地缝优先；缺席 = undefined——调用方诚实降级）。
 * 2.9 竞态修口（overview-dockkit-alignment/2.9）：inject 子纤维先于 $mount 落座激活时
 * 本地缝一次性装到空 ctx（激活回调只跑一次、永不重装）——回退路径经 forgeRemoteFaceOf
 * 页内锚现查 live fiberCtx：forgeFaceOf 归一面已把 forgeTasks 纳入可选族（在场并入、
 * 不被任何外族门控），typedNamespaceFaceOf 三形态回退直取。逐调用现查不缓存（AGENTS 1.6）。
 */
export function forgeTasksFaceOf(): ForgeTasksNamespaceFace | undefined {
  const local = forgeTasksResolver?.()
  if (local !== undefined) return local
  try {
    const face = forgeRemoteFaceOf()
    return face === undefined
      ? undefined
      : typedNamespaceFaceOf(face, 'forgeTasks')
  } catch {
    return undefined
  }
}

/** wire 方法出参拆信封（RemoteResult → 裸值——逐方法对账 generator 产出签名） */
type WireOk<M extends keyof TasksWireFace> =
  Awaited<ReturnType<TasksWireFace[M]>> extends RemoteResult<infer T>
    ? T
    : undefined

/** 方法取法（缺席/非函数 = typed 降级 throw——诊断留痕不静默炸装配） */
function methodOf<M extends keyof TasksWireFace>(method: M): TasksWireFace[M] {
  const ns = forgeTasksFaceOf()
  const fn = ns?.[method]
  if (typeof fn !== 'function') {
    const line = `dsh-forge task-loop client: forgeTasks namespace 缺席（${String(method)}）——快照方法族不可达（诚实降级）`
    ;(tasksDiag ?? ((l) => console.warn(`[forge-tasks-rpc] ${l}`)))(line)
    throw new Error(line)
  }
  return fn as TasksWireFace[M]
}

/** Result 信封投影（ok → data；error → RpcClientError——形状非法 fail-loud） */
async function envelopeOf<M extends keyof TasksWireFace>(
  method: M,
  raw: ForgeRemoteRaw,
): Promise<WireOk<M>> {
  if (raw === null || typeof raw !== 'object' || !('ok' in raw)) {
    throw new Error(
      `dsh-forge task-loop client: forgeTasks/${String(method)} 响应形状非法（期望 Result 信封）`,
    )
  }
  const result = raw as {
    ok: boolean
    value?: WireOk<M>
    error?: {
      code?: string
      message?: string
      details?: RpcErrorPayload['data']
    }
  }
  if (result.ok) return result.value as WireOk<M>
  throw new RpcClientError({
    code: (typeof result.error?.code === 'string'
      ? result.error.code
      : 'internal') as ErrorCode,
    message:
      typeof result.error?.message === 'string'
        ? result.error.message
        : 'forgeTasks failure',
    data: result.error?.details,
  })
}

/** forgeTasks 读面 client（概览 tab 数据单门——降级重取与降级终态由调用面编排） */
export interface ForgeTasksRpc {
  list(q: TasksListQuery): Promise<TaskCardView[]>
  graph(q: TasksListQuery): Promise<TaskGraphDtoView>
  follow(q: TasksFollowQuery): AsyncIterable<TasksBoardEnvelope>
}

export function createForgeTasksClient(): ForgeTasksRpc {
  return {
    list: async (q) =>
      (await envelopeOf('list', await methodOf('list')(q))) as TaskCardView[],
    graph: async (q) =>
      (await envelopeOf(
        'graph',
        await methodOf('graph')(q as TasksChannelRequests['graph']),
      )) as TaskGraphDtoView,
    follow: (q) => methodOf('follow')(q) as AsyncIterable<TasksBoardEnvelope>,
  }
}

/** client 构造器类型（注入 = 测试面覆写） */
export type ForgeTasksClientFactory = () => ForgeTasksRpc
