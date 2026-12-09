// @dsh-forge/task-loop —— host 装配入口（fix-1 域装配本体落位）。
// 定位（AC「host/index.ts 只装配零域逻辑」）：本文件只做装配缝合——
//   ① 单装缺省装配：assembleTaskLoopServices（db 缺省路径/服务常驻 provider/任务目录
//      缺省约定三件单源，assembly/default-assembly.ts）；
//   ② 具名服务 provide：forgeTasks（cordis reflect.provide 官方面）；
//   ③ Typert 通道挂载：CONTROLLERS 注册表 → 根 ctx plugin() 注册（注册三态可观测 +
//      注册后自探针，assembly/typert-remotes.ts）；
//   ④ 启动对账：reconcileInterrupted 全域接线（fail-soft 降级不阻载，诊断留痕）。
// 域逻辑零内联——全部归属 host/{domain,db,tools,loop} 域本体与 assembly/ 组装面。
//   ① loader 装载面：default 导出 Plugin.Function（cordis loader 只认 default 导出函数，
//     组合层 cordis.patch.yml 单行 insert 挂载）；
//   ② bundle 管线验证锚：消费 @dsh-forge/lib-* devDependencies（根 scripts/plugin-bundle.mjs
//     host 步构建期内联进 dist——产物自含，dist 零 @dsh-forge/lib-* 裸 import）。
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { consoleDiagFallback, type DiagLevel } from '@dsh-forge/lib-diag'
// owner Peer 类型侧引入（AGENTS 1.6 配方——bug e4aa1a5f：静态具名导入经宿主解析面落到
// 无 Peer 导出的旧版本时整 entry 拒激活；runtime ctor 由 loadOwnerPeerCtor 惰性动态加载
// + fail-soft 承担，装载期零耦合）。
import type { Peer } from '@deepseek-ai/dsh-client-connection'
import type {
  ForgeSettings,
  ForgeSettingsService,
} from '@dsh-forge/lib-api/dto/forge'
import { rootCtxOf } from '@dsh-forge/lib-util'
import {
  assembleTaskLoopServices,
  type TaskLoopAssembly,
  type TaskLoopAssemblyConfig,
} from './assembly/default-assembly.js'
import { assembleTaskLoopToolFamily } from './assembly/tool-family.js'
import type { LoopDriver } from './loop/driver-face.js'
import type { LoopDriverDeps } from './loop/driver.js'
import { createStopDagTasksHandler } from './commands/stop-dag-tasks.js'
import {
  lazyWorktreesFace,
  registerForgeTasksRemote,
  type ForgeProjectsIdentityFace,
  type ForgeTasksRemoteDeps,
  type TypertAssemblyCtxFace,
} from './assembly/typert-remotes.js'
import {
  createDiagEmitter,
  emitForgeDiag,
  createExpertProfileResolver,
  FORGE_PACKAGE_NAME,
  type ExpertProfileResolver,
  type ForgeDiagEmitFace,
  type SystemPromptSectionFace,
} from './faces.js'
import {
  FORGE_TASK_LOOP_SECTION_NAME,
  FORGE_TASK_LOOP_SECTION_ORDER,
  type ChainHint,
} from './loop/injection.js'
import { LOOP_STATIC_MD, LOOP_STATIC_SUBAGENT_MD } from './prompt/prompts.js'
import { registerTestDisciplineSection } from './prompt/test-discipline.js'
import { STOP_DAG_TASKS_NAME } from './commands/stop-dag-tasks.js'
import {
  createRunDagTasksHandler,
  RUN_DAG_TASKS_NAME,
} from './commands/run-dag-tasks.js'
import type { EscalationAskFace } from './loop/escalation-ask.js'
import { createForgeScheduleDefinition } from './commands/forge-schedule.js'
import type { MultiSelectAskFace } from './schedule/questions.js'
import type {
  PluginEventEmit,
  SpecAnchorQueryInput,
  SpecAnchorSnapshot,
  SpecListQueryInput,
  SpecListRow,
} from '@dsh-forge/lib-api/plugin-events'
import {
  queryForgeProjectPorts,
  queryForgeSpecAnchor,
  queryForgeSpecList,
} from '@dsh-forge/lib-api/plugin-events'
import { registerProgressEventVocabulary } from './progress/index.js'
import {
  registerForgeScheduleProjection,
  type ForgeScheduleProjectionHandle,
  type ForgeScheduleState,
  type SessionProjectionsFace,
} from './schedule/projection.js'
import {
  createChainGate,
  createRetroDoneJudge,
  createStopChain,
  type ChainGateFace,
  type RetroDoneRowSlice,
} from './schedule/chain.js'
import { ownerActiveLoopOf } from './dispatch-core/index.js'
import {
  withSessionIdentity,
  type TaskToolDefinitionFace,
  type TaskToolExecFace,
} from './tools/faces.js'
import {
  TASK_LOOP_DIR_DECLARER,
  TASK_LOOP_DIR_ENTRIES,
} from './forge-dir-entries.js'
import { createDirKeysTable } from './assembly/dir-keys-table.js'
import { assertInstallMutex } from '@dsh-forge/lib-util/install-mutex'
import {
  answerForgePluginPresenceQueries,
  declareDirKeysHandshake,
  emitForgeExpertRootDeclared,
  emitForgeDirKeysRequest,
  emitForgeRetroDone,
  forgePresenceProbeOf,
  onForgeDirKeysDeclared,
  onForgeDirKeysWithdrawn,
  onForgeExpertRootsRequest,
  type DirKeysEntryLocal,
  type DirKeysHandshakeDiagLine,
  type PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'

/** host 装配 config（全部可选——缺省面 = DSH_HOME + 缺省 db 落点 + git 查找降级）。 */
export interface TaskLoopHostConfig extends TaskLoopAssemblyConfig {
  /** 诊断缝（缺省 console 按级分流兜底——diag-emit 纪律 console 豁免面同插件先例）。 */
  readonly diag?: (line: string, level?: DiagLevel) => void
  /** INV-3 组合装载标记（forge patch 成员行下发 comboMark: true——solo patch 行越装缺此键）。 */
  readonly comboMark?: boolean
}

/** cordis 插件装载形态（loader 只认 default 导出函数）。 */
interface TaskLoopPlugin {
  (ctx: unknown, config?: TaskLoopHostConfig): () => void
  inject: readonly string[]
}

/** 插件 ctx 结构化消费面（真 Context 结构兼容——provide 具名服务 + 可选 emit/防御 get）。 */
interface TaskLoopPluginCtx {
  /** 服务注册官方面（cordis reflect.provide——Service 基类同径） */
  readonly reflect?: {
    provide?(name: string, value?: unknown): unknown
    get?(name: string): unknown
  }
  /** cordis 事件混入（diag/log 事件域诊断埋点；缺席 = console 兜底） */
  readonly emit?: (event: string, payload: Record<string, unknown>) => void
  /** 官方 dsh tools 注册缝（单装工具族注册正门——必要依赖硬声明，直取成员） */
  readonly tools: {
    register(definition: unknown): () => void
  }
}

/** forgeTasks 惰性读缝退役（plugin-interaction-contract M1——同包自读不再绕服务键）：
 *  typert 远端通道的取数闭包改直连本插件自持的 services.tasks（闭包传入 deps）——服务面
 *  收窄为在场标记后（2.4 收口）reflect.get 只会拿到标记对象，直连取数零运行期故障。
 */

/** forgeSettings 具名服务键（core 单门读写——packages/core index.ts `provide('forgeSettings', …)` 同值） */
const SETTINGS_SERVICE_KEY = 'forgeSettings'

/**
 * forgeSettings 读缝生产真身（飞轮阈值 flywheel.reviewWaveThreshold 现读——重建径与驱动器径
 * 共消费的设置单门，N1″ 两径同口径；读面经 TaskLoopAssembly.settings 透传两侧）：forgeSettings 是可选具名服务（缺席环境宿主组合不供），cordis 4
 * 无可选 inject 后缀，静态声明会使 fiber 在缺席环境永久 pending（expert-squad readOptionalService
 * 先例同因）——故不作静态 inject 声明，走 reflect.get 惰性现查。AGENTS 1.6：检测永不缓存，
 * 每个消费点调用期求值——get() 每调现查在场性，改设置后重建即读当前值（改完即生效同门语义）。
 * 缺席/读故障 = 结果 undefined（fail-soft 不阻载；消费侧 ?? 默认值 6 承担降级——
 * ForgeSettings 返回体键全可选，undefined 为消费侧既有降级语义内的缺席真值）。
 * 缺席诊断（依赖声明清账——可降级依赖缺席留痕）：warn 一条经既有诊断发射面（event:
 * task-loop-settings-read）；去重状态落本函数实例闭包——同一 settingsReadFaceOf 实例
 * 生命周期内多次触发仍只发这一条，实例各建各计。
 * 导出仅供装配级测试观察（forgeScheduleChainHintOf 先例同径）。
 */
export function settingsReadFaceOf(
  ctx: unknown,
): Pick<ForgeSettingsService, 'get'> {
  const diagEmit = createDiagEmitter((ctx as TaskLoopPluginCtx).emit)
  let absenceWarned = false
  return {
    get: async (): Promise<ForgeSettings> => {
      try {
        const svc = (ctx as TaskLoopPluginCtx).reflect?.get?.(
          SETTINGS_SERVICE_KEY,
        ) as { get?: unknown } | undefined
        if (svc === undefined || typeof svc.get !== 'function') {
          if (!absenceWarned) {
            absenceWarned = true
            emitForgeDiag(diagEmit, {
              level: 'warn',
              event: 'task-loop-settings-read',
              message:
                'forgeSettings 具名服务缺席（可选降级依赖不在场）——设置读面返回 undefined，消费侧回落默认值（本实例内去重，只留此一条）',
            })
          }
          return undefined as unknown as ForgeSettings
        }
        return await (svc.get as () => Promise<ForgeSettings>).call(svc)
      } catch {
        return undefined as unknown as ForgeSettings
      }
    },
  }
}

/**
 * project 端口身份解析缝（bug 9407ff29——projectId → project_key 的 host 半解析源）：
 * M2 五缝退役（plugin-interaction-contract-m2）——forge.projects 服务键读取改为
 * forge/project-ports-query 查询事件现取端口快照（serial 异步——await 后再判定），快照取
 * 'forge.projects' 端口的 getProject 行真值窄面（ForgeProjectsIdentityFace 同形）。
 * 现查永不缓存（AGENTS 1.6）；查询无应答/端口劣形/抛错 = undefined——快照族 fail-soft
 * 降级由 remote 面承担。诊断留痕单点在 lib querySerial（评审整改 1.3——diag 缝经装配
 * 传入，同一缺席只留一条 warn；消费方调用点不各自留痕）。
 */
function lazyProjectsFace(
  ctx: unknown,
  diag?: ForgeDiagEmitFace,
): ForgeTasksRemoteDeps['projects'] {
  return async () => {
    try {
      const serial = (ctx as { serial?: unknown }).serial
      if (typeof serial !== 'function') return undefined
      const ports = await queryForgeProjectPorts(
        serial.bind(ctx) as PluginEventEmit,
        diag,
      )
      const face = ports?.['forge.projects']
      if (face === null || face === undefined || typeof face !== 'object')
        return undefined
      const candidate = face as { getProject?: unknown }
      return typeof candidate.getProject === 'function'
        ? (candidate as ForgeProjectsIdentityFace)
        : undefined
    } catch {
      return undefined
    }
  }
}
/**
 * projectKey → 项目工作区根异步解析缝（bug 9b3c9a9b 生产接线真身）：project 端口现查
 * （lazyProjectsFace 同配方——查询事件现查 + try/catch，检测结果零缓存）→ getProject()
 * .wsPath；项目未注册 / 查询无应答 / 抛错 = undefined（fail-soft 不抛）。经装配 config
 * resolveWsPathAsync 下发（worker 锚点节 forgeDir 派生 + 结算回收钩子两链消费）。
 * 诊断留痕单点在 lib querySerial（diag 缝透传——同一缺席只留一条 warn）。
 */
function resolveWsPathAsyncOf(
  ctx: unknown,
  diag?: ForgeDiagEmitFace,
): (projectKey: string) => Promise<string | undefined> {
  return async (projectKey) => {
    const projects = await lazyProjectsFace(ctx, diag)?.()
    if (projects === undefined) return undefined
    try {
      const project = await projects.getProject(projectKey)
      if (project === null) return undefined
      const ws = project.wsPath
      return typeof ws === 'string' && ws.trim() !== '' ? ws : undefined
    } catch {
      return undefined
    }
  }
}

/** Typert 注册后自探针缝（gateway invoke 直探——serve 层认领自证；缺席/失败由注册面诊断）。
 *  bug a99a7293 同族修型：官方 gateway 2.x `invoke` 请求必携 Peer（assertPeerLive 读
 *  `peer.signal`——缺 peer 即 undefined 'signal'），owner Peer 经官方 dsh-client-connection
 *  正门构造（principal kind = owner），探针结算即 dispose（零悬空 Peer）。
 *  bug e4aa1a5f 修型：Peer ctor 改运行期惰性动态加载（官方包源码核销——0.2.2-rc.2 导出
 *  `Peer`，0.2.0-rc.2 仅 `OperatorPeer`；宿主解析面版本不可静态假设），导出缺席 → 探针
 *  如实降级抛错（fail-soft 归注册面），entry 装载不再被导入面炸掉。 */
/** owner Peer 构造面（类型侧引入保形——principal kind = owner）。 */
export type OwnerPeerCtor = new (
  owner: never,
  options: { principal: { kind: 'owner' } },
) => Peer

/** 官方 dsh-client-connection 导出面现查（每个消费点调用期求值——检测结果不缓存）。
 *  模块解析失败/无 Peer 导出 = undefined（降级语义由调用方承担）。 */
export async function loadOwnerPeerCtor(): Promise<OwnerPeerCtor | undefined> {
  try {
    const mod = (await import('@deepseek-ai/dsh-client-connection')) as {
      Peer?: OwnerPeerCtor
    }
    return mod.Peer
  } catch {
    return undefined
  }
}

export function selfProbeOf(
  ctx: unknown,
  deps?: { readonly peerLoader?: () => Promise<OwnerPeerCtor | undefined> },
): ForgeTasksRemoteDeps['selfProbe'] {
  // 根 ctx 取法走符号键 rootCtxOf（bug 2801eeeb 同族复发——ctx.root 属性访问触发
  // cordis 1.1.0 inject 门控；非 ctx 形入参退自身）
  const root = (rootCtxOf(ctx) ?? ctx) as {
    get?: (name: string) => unknown
  }
  const peerLoader = deps?.peerLoader ?? loadOwnerPeerCtor
  return async (namespace, method, args) => {
    let gateway: unknown
    try {
      gateway = root.get?.('typertGateway')
    } catch {
      gateway = undefined
    }
    const invoke = (
      gateway as { invoke?: (request: unknown) => Promise<unknown> } | undefined
    )?.invoke
    if (invoke === undefined) {
      throw new Error('typertGateway 服务缺席——serve 层认领不可达')
    }
    const PeerCtor = await peerLoader()
    if (PeerCtor === undefined) {
      throw new Error(
        '官方 dsh-client-connection 导出面无 Peer（宿主解析版本过旧）——owner Peer 不可构造，自探针降级',
      )
    }
    // Peer owner 须为 cordis Context（scope fiber 挂靠——root ctx 即宿主根；跨包类型双源
    // 以结构窄面通过，构造点 as never 收口）
    const peer = new PeerCtor(root as never, { principal: { kind: 'owner' } })
    try {
      // receiver 保真调用（gateway Service 方法解绑 this 即崩——invokePrepared undefined 判例）
      return await Reflect.apply(invoke, gateway, [
        { namespace, method, args: args ?? {}, peer },
      ])
    } finally {
      await peer.dispose()
    }
  }
}

/**
 * task-loop 目录键声明段诊断措辞（lib 单点帮助函数诊断缝——[task-loop] 前缀与文案归
 * 本插件，bug cbf848a4 收敛后逐条保留）。
 */
function taskLoopDirKeysDiag(
  line: DirKeysHandshakeDiagLine,
  diag: (line: string, level?: DiagLevel) => void,
): void {
  const causeMessage = (cause: unknown): string =>
    cause instanceof Error ? cause.message : String(cause)
  switch (line.kind) {
    case 'declared':
      diag(
        `[task-loop] 目录键声明广播完成（${line.phase}）：task_loop.runtime_dir / task_loop.task_dir`,
        'info',
      )
      break
    case 'emit-absent':
      diag(
        '[task-loop] ctx.emit 缺席——目录键声明广播未发出（task_loop.* 零登记，fail-soft 不阻载）',
        'warn',
      )
      break
    case 'declare-fail':
      diag(
        `[task-loop] 目录键声明广播失败（task_loop.* 零生效零抛）：${causeMessage(line.cause)}`,
        'warn',
      )
      break
    case 'on-absent':
      diag(
        '[task-loop] ctx.on 缺席——dir-keys-request 补发监听未挂接（消费方后装场景零收敛）',
        'warn',
      )
      break
    case 'withdraw-fail':
      diag(
        `[task-loop] 目录键撤回广播失败（消费方表内残留，重载收敛）：${causeMessage(line.cause)}`,
        'warn',
      )
      break
  }
}

/**
 * dirKeys 双向握手接线（M2 dirKeys 握手事件——task-loop 既是声明方也是消费方）：
 * ① 消费侧——apply 同步段挂 declared/request/withdrawn 三监听维护声明表（任务 12 的
 *    createDirKeysTable：declared 同方覆盖落行、withdrawn 删行，表实例归插件闭包，
 *    fiber 卸载级联销毁）；启动时 emitForgeDirKeysRequest 广播请求，各声明方幂等补发。
 * ② 声明侧——本件声明落声明表自记一行后，经 lib 单点帮助函数 declareDirKeysHandshake
 *    组装声明段（启动广播 declared + 请求补发监听 + 卸载撤回收口——bug cbf848a4 收敛，
 *    取代 reflect.provide('dirKeys.task_loop')）。
 * 广播与监听同在守卫放行后的同步段（声明段不跨 await——两序收敛的机械保证）。
 * 全程 fail-soft：emit/on 面缺席或广播抛错 = warn 留痕零声明，不阻载本插件。
 * @returns 声明表（default-assembly declarationsOf 消费）与撤回发射器（并入插件
 * disposer；总线 effect 面在场时帮助函数已随 fiber 卸载级联登记，撤回幂等一次）。
 */
function wireDirKeysHandshake(
  ctx: unknown,
  diag: (line: string, level?: DiagLevel) => void,
): {
  readonly table: ReturnType<typeof createDirKeysTable>
  readonly withdraw: () => void
} {
  const table = createDirKeysTable()
  const busEmit = (ctx as { emit?: unknown }).emit
  const emitOf =
    typeof busEmit === 'function'
      ? (busEmit as (event: string, payload: unknown) => unknown).bind(ctx)
      : undefined
  const warn = (message: string): void => diag(`[task-loop] ${message}`, 'warn')
  const onOf = (ctx as { readonly on?: PluginEventOn }).on
  if (onOf !== undefined) {
    // 消费侧声明表维护（声明段同步挂接——两序收敛）
    onForgeDirKeysDeclared(onOf, (payload) => {
      table.declare(payload.declarer, payload.entries)
    })
    onForgeDirKeysWithdrawn(onOf, (payload) => {
      table.withdraw(payload.declarer)
    })
  } else {
    warn('ctx.on 缺席——dirKeys 声明表监听未挂接（目录声明零收敛，降级不阻载）')
  }
  // 声明侧：本件声明自记一行（声明表不依赖自发事件回环）+ 声明段单点组装
  // （声明广播 + request 补发监听 + 卸载撤回——补发监听先于下方启动请求广播）
  table.declare(TASK_LOOP_DIR_DECLARER, TASK_LOOP_DIR_ENTRIES)
  const withdraw = declareDirKeysHandshake({
    declarer: TASK_LOOP_DIR_DECLARER,
    // 活引用宽化（条目 resolve 泛型档 → DirKeysEntryLocal 松散档——进程内活引用）
    entries: TASK_LOOP_DIR_ENTRIES as unknown as Record<
      string,
      DirKeysEntryLocal
    >,
    bus: ctx,
    diag: (line) => taskLoopDirKeysDiag(line, diag),
  })
  // 消费侧启动请求广播（声明方先装顺序的收敛径——各声明方幂等补发）
  if (emitOf === undefined) {
    warn(
      'ctx.emit 缺席——dir-keys-request 广播未发出（既有声明零补收，降级不阻载）',
    )
  } else {
    try {
      emitForgeDirKeysRequest(emitOf, {})
    } catch (cause) {
      warn(
        `dir-keys-request 广播失败（既有声明零补收）：${cause instanceof Error ? cause.message : String(cause)}`,
      )
    }
  }
  return {
    table,
    withdraw,
  }
}

/**
 * 未知键丢弃包装（注册链最外层——spec §2.2）：按工具自身 parameters.properties 已声明的
 * 属性名过滤入参对象根，未声明键移除后传内层；调用顺序固定为 宿主 → 丢弃 → 会话身份注入
 * （withSessionIdentity）→ 事件准备（tool-family.ts 的 forgeEvents.prepare）→ 执行体，
 * 即丢弃在 withSessionIdentity 之外。含未知键的调用不拒绝（入参根放开）；非对象根原样
 * 透传（前置校验面语义不变）。defineTool 产物 parameters 根为 type:object + properties，
 * 已声明属性名从其键集读出。
 */
export function withUnknownKeyDrop(
  definition: TaskToolDefinitionFace,
): TaskToolDefinitionFace {
  const declared = new Set(
    Object.keys(definition.parameters.properties as object),
  )
  return {
    ...definition,
    execute: async (
      args: unknown,
      exec: TaskToolExecFace,
    ): Promise<unknown> => {
      const filtered =
        args !== null && typeof args === 'object' && !Array.isArray(args)
          ? Object.fromEntries(
              Object.entries(args as Record<string, unknown>).filter(([key]) =>
                declared.has(key),
              ),
            )
          : args
      return definition.execute(filtered, exec)
    },
  }
}

/** forgeTasks/forgeCheckpoints 服务键已删除（plugin-interaction-contract M2——在场
 *  判据改在场问询事件、forgeCheckpoints 全仓无生产消费方）；域服务本体保留
 *  （services.tasks / services.checkpoints）。 */

/**
 * 单装工具族注册缝（bug a033636f——fix-8 修型）：官方 ctx.tools.register 正门逐枚注册
 * 工具族 12 员（add_tasks + 6 任务动词 + review_task_ac 主会话复核 + impl_checkpoint 双员 + dispatch/stop；
 * 注册 disposer 全量回收（unmount 撤回）；单枚注册抛错不再静默截断（loud 缝——plugin-forge
 * registerToolLoud 先例，失败 error 留痕其余照常）。tools 为必要依赖硬声明（cordis inject
 * 保证在场），直取成员不再有缺席径。
 */
export function registerToolFamily(
  ctx: unknown,
  services: TaskLoopAssembly,
  diag: (line: string, level?: DiagLevel) => void,
): { dispose: () => void; driver: LoopDriver } {
  const register = (ctx as TaskLoopPluginCtx).tools.register.bind(
    (ctx as TaskLoopPluginCtx).tools,
  )
  // 开链会话锚重捕获接线（bug 88e9b0d3——两读缝共用：dispatch_task 编排门 + record_impl_checkpoint
  // 会话触点；判据 = 该会话自己的投影显示有开链，单链单锚不覆盖）
  const anchorRecaptureDiag = createDiagEmitter(
    (
      ctx as {
        emit?: (event: string, payload: Record<string, unknown>) => void
      }
    ).emit,
  )
  const onAnchorCandidate = (session: unknown): void => {
    recaptureChainOwnerSessionIfOpen(session, anchorRecaptureDiag)
  }
  // dispatch_task 编排门（forge-schedule-command §4——schedule/chain.ts 工厂）：
  // 投影句柄读缝现查（forgeScheduleProjectionHandleOf——仅投影缝缺席 = 门关闭；
  // 完成标记读投影 done，检查点读面不进门）+ 诊断发射缝（ctx.emit 收窄）。
  const chainGate: ChainGateFace = createChainGate({
    chainOf: () => forgeScheduleProjectionHandleOf(),
    onOpenChainSession: onAnchorCandidate,
    ...(createDiagEmitter(
      (
        ctx as {
          emit?: (event: string, payload: Record<string, unknown>) => void
        }
      ).emit,
    ) !== undefined
      ? {
          diag: createDiagEmitter(
            (
              ctx as {
                emit?: (event: string, payload: Record<string, unknown>) => void
              }
            ).emit,
          ),
        }
      : {}),
  })
  // 异常停链统一出口 stopChain（forge-schedule-command §6——driver 三触发点经
  // onLoopAbnormalEnd 通报至此；链头由投影 done 推导，「最后节点已收口」分支已删除，
  // 检查点读面退出停链判定；会话锚循任务 1 结算 notes 待核销假设 2 结论：链创建时
  // 捕获的 owner 会话引用（chainOwnerSessionOf）；投影句柄每次现查不缓存）。
  // driver 域词汇 = projectId（LoopRecord 字段）；schedule 域取数键 = projectKey——装配闭包适配
  const onLoopAbnormalEnd: LoopDriverDeps['onLoopAbnormalEnd'] = (d) => {
    void stopChain({
      slug: d.slug,
      reason: d.reason,
      ownerSessionId: d.ownerSessionId,
      projectKey: d.projectId,
    })
  }
  const stopChain = createStopChain({
    chainOf: () => forgeScheduleProjectionHandleOf(),
    sessionAnchorOf: () => chainOwnerSessionOf(),
    ...(createDiagEmitter(
      (
        ctx as {
          emit?: (event: string, payload: Record<string, unknown>) => void
        }
      ).emit,
    ) !== undefined
      ? {
          diag: createDiagEmitter(
            (
              ctx as {
                emit?: (event: string, payload: Record<string, unknown>) => void
              }
            ).emit,
          ),
        }
      : {}),
  })
  const family = assembleTaskLoopToolFamily({
    services,
    ctx,
    diag,
    chainGate,
    onLoopAbnormalEnd,
    onAnchorCandidate,
    chainHintOf: forgeScheduleChainHintOf,
  })
  const disposers: (() => void)[] = []
  for (const definition of family.tools) {
    try {
      // 注册链包装顺序（spec §2.2）：宿主 → 未知键丢弃（withUnknownKeyDrop，最外层）→
      // 会话身份注入（withSessionIdentity，bug e7e6a3bc——官方 ToolRunContext 只携
      // agent.session.id，填 exec.sessionId 顶层子面）→ 事件准备（tool-family.ts 的
      // forgeEvents.prepare）→ 执行体；dispatch/stop 两环同缝覆盖
      disposers.push(
        register(withUnknownKeyDrop(withSessionIdentity(definition))),
      )
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      diag(
        `[task-loop] tool register failed (${definition.name}): ${message}`,
        'error',
      )
    }
  }
  diag(
    `[task-loop] 单装工具族注册完成：${String(family.tools.length)} 员经官方 ctx.tools.register（unmount 全撤回）`,
    'info',
  )
  return {
    dispose: () => {
      for (const dispose of disposers) {
        try {
          dispose()
        } catch {
          // 宿主注销面异常隔离——卸载收口不外抛
        }
      }
      family.disposeLoop()
    },
    driver: family.driver,
  }
}

/** 官方 commands 缝消费子面（dsh-commands CommandRuntime.register——零上游 import，结构兼容） */
interface CommandsRegisterFace {
  register(definition: unknown): () => void
}

/**
 * /stop-dag-tasks 指令注册（官方 ctx.commands.register 正门）：经 cordis 运行期 inject
 * 生命周期缝挂接——commands 服务在场即同步注册、后到补注册、撤回随 fiber 退；注册 disposer
 * 并入插件 disposer。服务真缺席（inject 永不激活）= 指令零注册（诚实降级，不阻载）。
 */
function registerStopDagTasksCommand(
  ctx: unknown,
  driver: LoopDriver,
  diagEmit: ForgeDiagEmitFace | undefined,
  diag: (line: string, level?: DiagLevel) => void,
): () => void {
  let disposeCommand: (() => void) | undefined
  const inject = (
    ctx as {
      inject?: (
        deps: readonly string[],
        cb: (scope: { readonly commands?: CommandsRegisterFace }) => void,
      ) => unknown
    }
  ).inject
  if (typeof inject !== 'function') {
    diag(
      '[task-loop] ctx.inject 缝缺席（非 cordis 宿主）——/stop-dag-tasks 指令零注册（降级不阻载）',
      'warn',
    )
    return () => {}
  }
  inject.call(ctx, ['commands'], (scope) => {
    const commands = scope.commands
    if (commands === undefined || typeof commands.register !== 'function') {
      diag(
        '[task-loop] commands.register 缺席（劣形）——/stop-dag-tasks 指令零注册（降级不阻载）',
        'warn',
      )
      return
    }
    // 必须以方法形态调用：官方 CommandRuntime.register 读 this.layers，脱钩调用在真宿主抛
    // TypeError 且被 inject fiber 静默吞掉（指令零注册、零留痕）。
    disposeCommand = commands.register({
      name: STOP_DAG_TASKS_NAME,
      description: '停止本会话发起的任务派发循环',
      handler: createStopDagTasksHandler({
        driver,
        ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
      }),
    })
    diag(
      '[task-loop] /stop-dag-tasks 指令经官方 ctx.commands.register 注册',
      'info',
    )
  })
  return () => {
    try {
      disposeCommand?.()
    } catch {
      // 宿主注销面异常隔离
    }
  }
}

/**
 * /run-dag-tasks 指令注册（官方 ctx.commands.register 正门——registerStopDagTasksCommand
 * 同径逐字循；bug c743c906：plugin-forge 退役直迁时 handler 模块随迁而本注册面缺失——
 * 指令零注册 → 官方 commands.execute admission miss 静默 ok:true，命令面 200 成功而派发
 * 循环永不启动，零模型回放面（e2e dogfood-sc-m3-replay）下 claims 恒 0）。问询/激活/活根
 * 三缝调用期惰性现查不缓存（AGENTS 1.6——cordis 一切皆插件可中途装卸）：userQuestions
 * 问询通道、agents 注册表活根解析、sessionController 未进入态激活面；缺席 = 对应路降级
 * （handler 回执指引，不静默）。
 */
export function registerRunDagTasksCommand(
  ctx: unknown,
  services: TaskLoopAssembly,
  driver: LoopDriver,
  diagEmit: ForgeDiagEmitFace | undefined,
  diag: (line: string, level?: DiagLevel) => void,
): () => void {
  let disposeCommand: (() => void) | undefined
  const inject = (
    ctx as {
      inject?: (
        deps: readonly string[],
        cb: (scope: { readonly commands?: CommandsRegisterFace }) => void,
      ) => unknown
    }
  ).inject
  if (typeof inject !== 'function') {
    diag(
      '[task-loop] ctx.inject 缝缺席（非 cordis 宿主）——/run-dag-tasks 指令零注册（降级不阻载）',
      'warn',
    )
    return () => {}
  }
  inject.call(ctx, ['commands'], (scope) => {
    const commands = scope.commands
    if (commands === undefined || typeof commands.register !== 'function') {
      diag(
        '[task-loop] commands.register 缺席（劣形）——/run-dag-tasks 指令零注册（降级不阻载）',
        'warn',
      )
      return
    }
    // 方法形态调用（读 this.layers——同 registerStopDagTasksCommand 注记）
    disposeCommand = commands.register({
      name: RUN_DAG_TASKS_NAME,
      description: '派发任务——自动逐个执行一个任务源里的任务直到全部完成',
      input: { hint: '[<slug>]' },
      handler: createRunDagTasksHandler({
        driver,
        tasks: services.tasks,
        resolveProjectKey: (cwd: string) => services.projectKeyOfCwd(cwd),
        ask: {
          ask: (
            request: Parameters<EscalationAskFace['ask']>[0],
          ): Promise<unknown> => {
            const face = (
              ctx as { reflect?: { get?(name: string): unknown } }
            ).reflect?.get?.('userQuestions') as { ask?: unknown } | undefined
            if (
              face === undefined ||
              face === null ||
              typeof face.ask !== 'function'
            ) {
              throw new Error('userQuestions 提问通道缺席——问询不可投递')
            }
            return face.ask(request)
          },
        },
        resolveAgent: (ownerSessionId: string) => {
          const agents = (
            ctx as { reflect?: { get?(name: string): unknown } }
          ).reflect?.get?.('agents') as
            | { get?: (id: string) => unknown }
            | undefined
          if (agents === undefined || typeof agents.get !== 'function') {
            // 可降级依赖缺席留痕（AGENTS 1.6 现查语义不变——每次消费点现查，缺席即留痕）
            emitForgeDiag(diagEmit, {
              level: 'warn',
              event: 'task-loop-agents',
              message:
                'agents 注册表缺席（可降级依赖不在场）——owner 会话叙述/进度通道降级 no-op',
            })
            return undefined
          }
          return agents.get(ownerSessionId)
        },
        enterAgent: async (ownerSessionId: string): Promise<unknown> => {
          const controller = (
            ctx as { reflect?: { get?(name: string): unknown } }
          ).reflect?.get?.('sessionController') as
            | { resolveAgent?: unknown }
            | undefined
          if (
            controller === undefined ||
            typeof controller.resolveAgent !== 'function'
          ) {
            // 可降级依赖缺席留痕（同上——现查语义不变，缺席即留痕）
            emitForgeDiag(diagEmit, {
              level: 'warn',
              event: 'task-loop-session-controller',
              message:
                'sessionController 缺席（可降级依赖不在场）——未进入态激活面降级（返回 undefined）',
            })
            return undefined
          }
          const result = await controller.resolveAgent(ownerSessionId)
          return (result as { agent?: unknown } | null)?.agent
        },
        ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
      }),
    })
    diag(
      '[task-loop] /run-dag-tasks 指令经官方 ctx.commands.register 注册',
      'info',
    )
  })
  return () => {
    try {
      disposeCommand?.()
    } catch {
      // 宿主注销面异常隔离
    }
  }
}

/**
 * /forge-schedule 指令注册（官方 ctx.commands.register 正门——registerStopDagTasksCommand
 * 同径逐字循）：inject commands 缝、注册 disposer 并入插件 disposer。 forge-schedule-command
 * 架构设计 §2——本指令 handler 不启动循环（建链主径：写 created 事件 + 回执 + agent.steer
 * 接力消息；stop 分支经投影读缝写 stopped 事件，不触达循环停止面）。问询接线
 * （forge-schedule-command/6）：specQuestions（spec 清单/锚点 serial 事件闭包 + 检查点域
 * 服务 + 任务域读面（实现中候选可续跑判定——缺席即不可用）+ projectKeyOfCwd）与 ask
 * （官方 userQuestions 提问通道现查——spec 插件 userQuestionsFaceOf
 * 同径，反射通道异常 = 缺席）随指令注入；两缝均调用期现查不缓存（AGENTS 1.6），缺席 =
 * 取数/投递路降级（handler 回执报错，不静默）。
 */
function registerForgeScheduleCommand(
  ctx: unknown,
  services: TaskLoopAssembly,
  diagEmit: ForgeDiagEmitFace | undefined,
  diag: (line: string, level?: DiagLevel) => void,
  onChainCreated?: (session: unknown) => void,
): () => void {
  let disposeCommand: (() => void) | undefined
  const inject = (
    ctx as {
      inject?: (
        deps: readonly string[],
        cb: (scope: { readonly commands?: CommandsRegisterFace }) => void,
      ) => unknown
    }
  ).inject
  // forge/spec-list-query / forge/spec-anchor-query 发射闭包（plugin-interaction-contract
  // M1——/forge-schedule 候选取数改 serial 事件，不再读 forgeSpecs 服务键）。ctx.serial
  // 最小能力面现查绑定（specTiersEmitOf 同型——方法绑定接收者，每次消费点调用期求值不
  // 缓存——AGENTS 1.6）；缝缺席/监听方抛错 = undefined，questions 消费侧按既有 unavailable
  // 口径降级并留诊断。
  const serialEmitFaceOf = (): PluginEventEmit | undefined => {
    try {
      const serial = (ctx as { serial?: unknown }).serial
      if (typeof serial === 'function')
        return serial.bind(ctx) as PluginEventEmit
    } catch {
      // inject 门拒（名单未声明环境）= 缺席
    }
    return undefined
  }
  const querySpecList = (
    input: SpecListQueryInput,
  ): Promise<readonly SpecListRow[] | undefined> => {
    const emit = serialEmitFaceOf()
    return emit === undefined
      ? Promise.resolve(undefined)
      : queryForgeSpecList(emit, input)
  }
  const querySpecAnchor = (
    input: SpecAnchorQueryInput,
  ): Promise<SpecAnchorSnapshot | undefined> => {
    const emit = serialEmitFaceOf()
    return emit === undefined
      ? Promise.resolve(undefined)
      : queryForgeSpecAnchor(emit, input)
  }
  // userQuestions 提问通道现查（spec 插件 userQuestionsFaceOf 同径——ask 方法在场才采信）
  const userQuestionsAskFaceOf = ():
    | { ask(request: unknown): Promise<unknown> }
    | undefined => {
    try {
      const face = (ctx as TaskLoopPluginCtx).reflect?.get?.(
        'userQuestions',
      ) as { ask?: unknown } | undefined
      if (
        face !== undefined &&
        face !== null &&
        typeof face.ask === 'function'
      ) {
        return face as unknown as { ask(request: unknown): Promise<unknown> }
      }
    } catch {
      // 反射通道异常 = 缺席
    }
    return undefined
  }
  if (typeof inject !== 'function') {
    diag(
      '[task-loop] ctx.inject 缝缺席（非 cordis 宿主）——/forge-schedule 指令零注册（降级不阻载）',
      'warn',
    )
    return () => {}
  }
  inject.call(ctx, ['commands'], (scope) => {
    const commands = scope.commands
    if (commands === undefined || typeof commands.register !== 'function') {
      diag(
        '[task-loop] commands.register 缺席（劣形）——/forge-schedule 指令零注册（降级不阻载）',
        'warn',
      )
      return
    }
    // 方法形态调用（读 this.layers——同 registerStopDagTasksCommand 注记）
    disposeCommand = commands.register(
      createForgeScheduleDefinition({
        ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
        ...(onChainCreated !== undefined ? { onChainCreated } : {}),
        // stop 分支读缝（forge-schedule-command/4——投影句柄 + owner 会话锚现查不缓存）
        chainOf: () => forgeScheduleProjectionHandleOf(),
        sessionAnchorOf: () => chainOwnerSessionOf(),
        // 建链拒绝门活循环读缝（forge-schedule-command/7——byOwner 现查不缓存，
        // ownerSingleActiveRejection 同源读数；活循环含挂起中）
        activeLoopOf: (ownerSessionId: string) =>
          ownerActiveLoopOf(
            (id) => services.registry.byOwner(id),
            ownerSessionId,
          ),
        // 问询接线（forge-schedule-command/6——多选建链问询；候选取数三缝 + 提问通道现查）
        specQuestions: {
          querySpecList,
          querySpecAnchor,
          checkpoints: services.checkpoints,
          // 容器任务读面（可续跑判定布尔读面——list.ts 单点函数直通；缺席 = 实现中
          // 候选不可判定 → unavailable）
          containerTasks: {
            hasResumable: (q) => services.tasks.containerHasResumableTasks(q),
          },
          resolveProjectKey: (cwd: string) => services.projectKeyOfCwd(cwd),
          ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
        },
        ask: {
          ask: (
            request: Parameters<MultiSelectAskFace['ask']>[0],
          ): Promise<unknown> => {
            const face = userQuestionsAskFaceOf()
            if (face === undefined) {
              throw new Error('userQuestions 提问通道缺席——多选问询不可投递')
            }
            return face.ask(request)
          },
        },
      }),
    )
    diag(
      '[task-loop] /forge-schedule 指令经官方 ctx.commands.register 注册',
      'info',
    )
  })
  return () => {
    try {
      disposeCommand?.()
    } catch {
      // 宿主注销面异常隔离
    }
  }
}

/**
 * S4 编排链提示读缝（forge-schedule-command §8——注入组装方现查投影传入）：投影句柄
 * 与链 owner 会话锚每次现查不缓存（AGENTS 1.6），stateOf(session) 同步读（异常
 * fail-soft = undefined）；链 open 为假 / 本容器不在编排清单 = 无未结束编排（undefined，
 * S4 体零追加）。nextSlug = 编排清单中本容器之后第一个未收口节点（跳过 done——已收口
 * 节点不接力）；其后无未收口节点 = finished（编排结束推导）。position 取原始编排位次
 * （移除节点后不重排）。渲染径零数据库调用、零检查点现查——读数只取投影状态。
 */
/** 编排链提示读缝（forge-schedule-command §8——本文件模块级单点；导出仅供装配级测试观察，
 *  段回调静态化后 S4 编排提示的装配级证据面由此承担）。 */
export function forgeScheduleChainHintOf(slug: string): ChainHint | undefined {
  const handle = forgeScheduleProjectionHandleOf()
  const session = chainOwnerSessionOf()
  if (handle === undefined || session === undefined) return undefined
  let state
  try {
    state = handle.stateOf(session)
  } catch {
    return undefined
  }
  if (!state.open || state.chainId === null) return undefined
  const index = state.slugs.indexOf(slug)
  if (index === -1) return undefined
  const position = index + 1
  const remaining = state.slugs
    .slice(index + 1)
    .find((s) => !state.done.includes(s))
  if (remaining === undefined)
    return { chainId: state.chainId, position, finished: true }
  return { chainId: state.chainId, position, nextSlug: remaining }
}

/**
 * forge:task-loop 提示段注册：
 * 官方 ctx.systemPrompt.section 正门注册（通道不引入 context/variable）；order =
 * FORGE_TASK_LOOP_SECTION_ORDER；text 函数形态按装配上下文求值——按
 * context.agent.session.header.origin 二选一返回常量（判据沿用 forge:commander 段写法：
 * origin === 'subagent' → 子会话常量 LOOP_STATIC_SUBAGENT_MD）。主会话受会话级门控
 * （用户裁决 2026-12-08，反转 task-loop-status-off-system-prompt 1.3 的无条件常驻）：
 * 该会话触达过循环（registry.isEngaged——发起即粘性，含重启重建与接管会话）才出主会话
 * 常量 LOOP_STATIC_MD，否则空串（官方对空串 section 整体过滤）。正文仍是逐字节恒定的
 * 常量，不读设置或编排链、不调用 renderInjection——门只在该会话首次发起循环时翻转一次。
 * 缝缺席/劣形/注册抛错 = 零注册 fail-soft + warn 留痕不阻载。
 * @returns 注销器（未注册时 no-op）——并入插件 disposer。
 */
function registerTaskLoopSection(
  ctx: unknown,
  services: TaskLoopAssembly,
  _diagEmit: ForgeDiagEmitFace | undefined,
  diag: (line: string, level?: DiagLevel) => void,
): () => void {
  const systemPrompt = (ctx as { systemPrompt: SystemPromptSectionFace })
    .systemPrompt
  try {
    const dispose = systemPrompt.section({
      name: FORGE_TASK_LOOP_SECTION_NAME,
      order: FORGE_TASK_LOOP_SECTION_ORDER,
      text: (context) => {
        if (context.agent?.session?.header?.origin === 'subagent')
          return LOOP_STATIC_SUBAGENT_MD
        const sessionId = context.agent?.id
        return typeof sessionId === 'string' &&
          services.registry.isEngaged(sessionId)
          ? LOOP_STATIC_MD
          : ''
      },
    })
    diag(
      '[task-loop] forge:task-loop 提示段经官方 systemPrompt.section 注册（子会话常驻；主会话按会话触达门控）',
      'info',
    )
    return typeof dispose === 'function' ? () => void dispose() : () => {}
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    diag(
      `[task-loop] forge:task-loop 段注册失败——零注册不阻载：${message}`,
      'warn',
    )
    return () => {}
  }
}

/**
 * forge:test-discipline 提示段注册（prompt-consolidation——产品能力常驻段，段序表 550）：
 * 主/子同一文本（零条件句零占位符），官方 ctx.systemPrompt.section 正门注册静态文本；
 * 缝缺席/注册抛错 = 零注册 fail-soft + warn 留痕不阻载。
 * @returns 注销器（未注册时 no-op）——并入插件 disposer。
 */
function registerTestDisciplineSectionOnCtx(
  ctx: unknown,
  diag: (line: string, level?: DiagLevel) => void,
): () => void {
  const systemPrompt = (ctx as { systemPrompt: SystemPromptSectionFace })
    .systemPrompt
  return registerTestDisciplineSection(systemPrompt, diag)
}

/** 随包 experts/ 目录解析（源 host/index.ts 深包根 1 级、dist bundle dist/host/index.js 深
 * 2 级——双候选取在场目录；均缺席 = undefined 由注册面 warn 留痕）。 */
function bundledExpertsRoot(
  moduleUrl: string = import.meta.url,
): string | undefined {
  for (const rel of ['../../experts/', '../experts/'] as const) {
    const dir = fileURLToPath(new URL(rel, moduleUrl))
    if (existsSync(dir)) return dir
  }
  return undefined
}

/**
 * 随包内置专家档案声明广播（M2 experts 事件化——声明方不再调用 experts.registerRoot）：
 * 解析随包 experts/ 目录后经 forge/expert-root-declared 广播（pluginName = 本包包名，
 * faces.FORGE_PACKAGE_NAME 单源——专家实例 ID 前缀 `@dsh-forge/task-loop#键`），登记与
 * 去重归 expert-squad 侧（其 apply 同步段挂 expert-root-declared 监听——两序均收敛，
 * 旧「expert-squad 装载序先于本插件」承重假设随双向握手事件退役）。同时挂
 * forge/expert-roots-request 监听：expert-squad 后装时启动广播请求，本面幂等补发一次。
 * 全程 fail-soft：目录/emit 面缺席或广播抛错 = warn 留痕零声明，不阻载本插件；
 * 请求监听随本插件 fiber 卸载级联摘除（cordis ctx.on 登记面）。
 */
export function declareBuiltinExpertsRoot(
  ctx: unknown,
  diag: (line: string, level?: DiagLevel) => void,
): void {
  const dir = bundledExpertsRoot()
  if (dir === undefined) {
    diag(
      '[task-loop] 随包 experts/ 目录解析缺席——内置专家档案零声明（fail-soft 不阻载）',
      'warn',
    )
    return
  }
  const busEmit = (ctx as { emit?: unknown }).emit
  if (typeof busEmit !== 'function') {
    diag(
      '[task-loop] ctx.emit 缺席——随包专家档案声明广播未发出（fail-soft 不阻载）',
      'warn',
    )
    return
  }
  const declare = (phase: string): void => {
    try {
      emitForgeExpertRootDeclared(
        (busEmit as (event: string, payload: unknown) => unknown).bind(ctx),
        { pluginName: FORGE_PACKAGE_NAME, dir },
      )
      diag(
        `[task-loop] 随包内置专家档案声明广播完成（${phase}）：${dir}（登记与换代归 expert-squad 侧）`,
        'info',
      )
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      diag(
        `[task-loop] 专家档案声明广播失败——随包专家档案零登记（fail-soft 不阻载）：${message}`,
        'warn',
      )
    }
  }
  declare('启动')
  const busOn = (ctx as { readonly on?: PluginEventOn }).on
  if (typeof busOn !== 'function') {
    diag(
      '[task-loop] ctx.on 缺席——expert-roots-request 补发监听未挂接（expert-squad 后装场景零收敛）',
      'warn',
    )
    return
  }
  onForgeExpertRootsRequest(busOn.bind(ctx), () =>
    declare('roots-request 补发'),
  )
}

/**
 * forgeSchedule 投影注册（forge-schedule-command 架构设计 §1——官方 sessionProjections
 * 缝接入）：sessionProjections 为必要依赖硬声明（cordis inject 保证在场），直取成员
 * → registerForgeScheduleProjection 注册投影定义（register 返回 Promise-like 句柄，
 * await 收口后才能取 stateOf——spec 插件 registerForgeSpecProjection 先例同径）。
 * 注册失败 = error 留痕不阻载。fire-and-forget（cordis apply 期不可 await——句柄就绪
 * 经闭包变量承载，供后续编排消费点现查）。
 */
function registerForgeScheduleProjectionSeam(
  ctx: unknown,
  diag: (line: string, level?: DiagLevel) => void,
): void {
  const sessionProjections = (
    ctx as {
      sessionProjections: SessionProjectionsFace
    }
  ).sessionProjections
  void registerForgeScheduleProjection(sessionProjections)
    .then((handle: ForgeScheduleProjectionHandle) => {
      diag(
        '[task-loop] forgeSchedule 投影经官方 sessionProjections 缝注册完成',
        'info',
      )
      scheduleProjectionHandle = handle
    })
    .catch((cause: unknown) => {
      const message = cause instanceof Error ? cause.message : String(cause)
      diag(
        `[task-loop] forgeSchedule 投影注册失败——投影读缝缺席（不阻载）：${message}`,
        'error',
      )
    })
}

/** forgeSchedule 投影句柄（装配期 fire-and-forget 就绪后承载；未就绪/缝缺席 = undefined）。
 * 消费点现查本读面——句柄未就绪即投影读缝缺席（回执报错语义归消费点）。 */
let scheduleProjectionHandle: ForgeScheduleProjectionHandle | undefined

/** forgeSchedule 投影句柄读面（编排消费点现查入口——检测不缓存，AGENTS 1.6）。 */
export function forgeScheduleProjectionHandleOf():
  | ForgeScheduleProjectionHandle
  | undefined {
  return scheduleProjectionHandle
}

// ── 链 owner 会话锚（forge-schedule-command §5 读缝形态：stateOf 强制会话参数 → 建链时
//    捕获会话引用——/forge-schedule handler 建链成功即捕获，retro-done 判定钩子径照此形态
//    取会话锚）。单链单锚：新链覆盖旧锚（一会话一活跃编排）。
let chainOwnerSession: unknown

/** 建链时捕获 owner 会话引用（handler 建链成功后调用——覆盖式单锚）。 */
export function captureChainOwnerSession(session: unknown): void {
  chainOwnerSession = session
}

/** 链 owner 会话锚读面（retro-done 判定钩子现查——未建链 = undefined）。 */
export function chainOwnerSessionOf(): unknown {
  return chainOwnerSession
}

/**
 * 链 owner 会话锚重捕获（bug 88e9b0d3——宿主重启后模块级锚回 undefined，retro-done
 * 判定钩子 / S4 编排提示 / stopChain 三处读缝失效而链静默停止推进）。单链单锚语义不变：
 *   - 锚已在 = no-op（不覆盖既有锚）；
 *   - 投影句柄未就绪 / stateOf 抛错 = fail-soft no-op；
 *   - 判据 = 「该会话自己的投影显示有开链」（state.open ∧ chainId 非 null）——多会话
 *     各有各的投影状态时不串链（不按「任意会话」取锚）；
 *   - 命中 = captureChainOwnerSession + info 诊断留痕（恢复可见，不静默）。
 * 消费点 = 手里有会话引用的读缝（dispatch_task 编排门、record_impl_checkpoint 会话触点）：
 * S4 提示组装路径本身不持会话引用（锚是其唯一会话源），无法承载重捕获——重捕获先于
 * 该路径的下游读缝发生即可（装配级测试验证 S4 推进行随重捕获重新出现）。
 */
export function recaptureChainOwnerSessionIfOpen(
  session: unknown,
  diag?: ForgeDiagEmitFace,
): void {
  if (session === undefined || session === null) return
  if (chainOwnerSession !== undefined) return
  const handle = forgeScheduleProjectionHandleOf()
  if (handle === undefined) return
  let state: ForgeScheduleState
  try {
    state = handle.stateOf(session)
  } catch {
    return
  }
  if (!state.open || state.chainId === null) return
  captureChainOwnerSession(session)
  const sessionId = (session as { id?: unknown }).id
  emitForgeDiag(diag, {
    level: 'info',
    event: 'forge-schedule',
    message: `链 owner 会话锚重捕获（宿主重启恢复）：chainId=${state.chainId}`,
    ...(typeof sessionId === 'string' ? { sessionId } : {}),
  })
}

const taskLoopPlugin: TaskLoopPlugin = (
  ctx: unknown,
  config: TaskLoopHostConfig = {},
): (() => void) => {
  // INV-3 安装互斥 loud-fail 守卫（bug ef3e92ea）——任何装配副作用之前首查。
  // 守卫段同步完成（M2 在场问询双向）：先挂本件应答监听（按被问名字自证在场），
  // 再经 bail 问询 forge 裁决——全程不跨 await。
  const presenceOn = (ctx as { readonly on?: PluginEventOn }).on
  if (typeof presenceOn === 'function') {
    answerForgePluginPresenceQueries(presenceOn.bind(ctx), 'task-loop')
  }
  assertInstallMutex(
    ctx,
    config,
    '@dsh-forge/task-loop',
    forgePresenceProbeOf(ctx),
  )
  const diag = config.diag ?? consoleDiagFallback
  // forge/progress 读侧词汇注册（#35 / bug 6772ae40）：必须先于任何会话观测——循环进度经
  // session.append 落盘且无 ignorable 标记，宿主词汇表不认识该类型即拒读整本 owner 会话日志。
  // Root cause: 直迁（76224990）只带了定义与单测，apply 期调用点未随迁；注册落点还须是
  // 宿主那份 dsh-session（bundle 对 dsh-session 内联豁免，见 scripts/bundle.config.mjs）。
  registerProgressEventVocabulary()
  // forgeSchedule 投影注册（官方 sessionProjections 缝——必要依赖硬声明直取）
  registerForgeScheduleProjectionSeam(ctx, diag)
  // forge 诊断发射面（payload 面——createExpertProfileResolver / typert 桥接共用；ctx.emit
  // 在场即 typed emit，缺席 console 兜底）。纯构造无副作用，前移到装配之前供 persona 接线消费。
  const diagEmit = createDiagEmitter((ctx as TaskLoopPluginCtx).emit)
  // 随包内置专家档案声明广播（M2 experts 事件化——fail-soft 不阻载）
  declareBuiltinExpertsRoot(ctx, diag)
  // worker persona 专家人格段取用面（bug 044a310c 判例——同一 resolver 两链消费）：
  // tool-family.ts 的 resolveWorkerProfile（工具白名单链）与 claim 链的 resolveExpertProfile
  // （persona 人格段）同源 createExpertProfileResolver。M2 experts 事件化：档案经
  // forge/expert-profile-query 查询事件现取（experts 服务键零读取）——ctx.serial 发射缝
  // 现查绑定（每次消费点经 emit 现发查询，不缓存——AGENTS 1.6）；发射缝缺席（单装无
  // expert-squad 等非 cordis serial 环境）= 不注入，claim 侧「仅程序段」形态兼容不变。
  const expertQueryEmitFaceOf = (): PluginEventEmit | undefined => {
    try {
      const serial = (ctx as { serial?: unknown }).serial
      if (typeof serial === 'function')
        return serial.bind(ctx) as PluginEventEmit
    } catch {
      // inject 门拒（名单未声明环境）= 缺席
    }
    return undefined
  }
  const expertQueryEmit = expertQueryEmitFaceOf()
  const profileResolver: ExpertProfileResolver | undefined =
    expertQueryEmit !== undefined
      ? createExpertProfileResolver({ emit: expertQueryEmit, diag: diagEmit })
      : undefined
  // dirKeys 双向握手接线（声明表维护 + 本件声明广播 + 请求应答/补发——先于服务装配；
  // 纯事件面不依赖 db，恒接线）
  const dirKeys = wireDirKeysHandshake(ctx, diag)
  // forge/retro-done 广播发射面（emitOf 配方同 wireDirKeysHandshake——ctx.emit 绑定 ctx
  // 后作 PluginEventEmit；缺席 = 非 cordis 环境，retro-done emit 段跳过发射不 warn）
  const busEmitFace = (ctx as { emit?: unknown }).emit
  const retroDoneEmitOf =
    typeof busEmitFace === 'function'
      ? (busEmitFace as (event: string, payload: unknown) => unknown).bind(ctx)
      : undefined
  // 重建径异常停链出口（forge-schedule-command §6 接线点③——重启不可续跑的停链）：
  // headOnly stopChain（链头由投影 done 推导，该容器是当前链头且链 open 才写 stopped，
  // reason=restart-unresumable；检查点读面退出停链判定）；惰性建单例，投影句柄 + 链 owner
  // 会话锚每次现查不缓存
  let rebuildStopChain: ReturnType<typeof createStopChain> | undefined
  // 单装缺省装配（三件单源——home 缺席/db 打开失败 = 整体降级零 provide）
  const services = assembleTaskLoopServices(
    {
      ...config,
      // bug 9b3c9a9b——resolveWsPath 生产真身接线（project 端口查询异步解析；显式 config
      // 注入优先，缺省即接缝——生产不再恒空串，回收钩子/worker 锚点节恢复可解析）
      resolveWsPathAsync:
        config.resolveWsPathAsync ?? resolveWsPathAsyncOf(ctx, diagEmit),
      // dirKeys 目录声明（M2 §5.3——声明表快照闭包为唯一源；显式 config 注入优先，
      // 缺省即接 wireDirKeysHandshake 维护的声明表，每次消费点现取快照）
      ...(config.reflectOf !== undefined
        ? { reflectOf: config.reflectOf }
        : {}),
      declarationsOf: config.declarationsOf ?? (() => dirKeys.table.snapshot()),
      // settings 读缝生产接线（飞轮阈值 flywheel.reviewWaveThreshold 现读——缝此前缺席
      // 两径阈值恒默认 6，N1″ 后驱动器径经 TaskLoopAssembly.settings 同面透传 createLoopDriver）：
      // 缺省即接 forgeSettings 惰性现查面（每消费点现查不缓存，AGENTS 1.6）；
      // 显式 config 注入优先（测试侧组合根），缺席/劣形/读故障 = 读面返回 undefined 回落默认
      settings: config.settings ?? settingsReadFaceOf(ctx),
      // retro-done 写点钩子（host.md §3——缺省 = 编排判定 + emit 组合闭包，同步回调：
      // 消费者① createRetroDoneJudge 现查投影句柄 + 链 owner 会话锚不缓存，判据
      // 「本容器在链内且不在 done 里」即写 node-done，自身 fail-soft 全包；消费者②
      // emitForgeRetroDone 广播 forge/retro-done 载荷 {projectKey, row.slug}，独立
      // try/catch fail-soft——抛错降级 warn 级诊断（event 'retro-done-emit'）不外溢
      // 出检查点写点；emit 缝缺席（非 cordis 环境）= 跳过发射不 warn，与「无监听方」
      // 等价；显式 config 注入优先（测试侧组合根），注入时整个闭包不构造、零 emit）
      onRetroDone:
        config.onRetroDone ??
        ((row: RetroDoneRowSlice) => {
          // 消费者①：既有编排判定（createRetroDoneJudge 内部 fail-soft 全包，不外溢）
          createRetroDoneJudge({
            chainOf: () => forgeScheduleProjectionHandleOf(),
            sessionAnchorOf: () => chainOwnerSessionOf(),
            ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
          })(row)
          // 消费者②：forge/retro-done 广播（独立 fail-soft——抛错 warn 降级不外溢）
          if (retroDoneEmitOf !== undefined) {
            try {
              emitForgeRetroDone(retroDoneEmitOf, {
                projectKey: row.projectKey,
                containerSlug: row.slug,
              })
            } catch (cause) {
              emitForgeDiag(diagEmit, {
                level: 'warn',
                event: 'retro-done-emit',
                message: `forge/retro-done 发射失败（fail-soft 不外溢出检查点写点）：${cause instanceof Error ? cause.message : String(cause)}`,
              })
            }
          }
        }),
      // 重建径异常停链通报（forge-schedule-command §6 接线点③——timeout/halt 终态登记
      // 重建为等待处理登记时经 headOnly stopChain 写 stopped（reason=restart-unresumable）；
      // 显式 config 注入优先，测试侧组合根同径；缺席 = 零通报行为零变化）
      onRebuildAbnormalEnd:
        config.onRebuildAbnormalEnd ??
        ((info) => {
          rebuildStopChain ??= createStopChain({
            chainOf: () => forgeScheduleProjectionHandleOf(),
            sessionAnchorOf: () => chainOwnerSessionOf(),
            headOnly: true,
            ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
          })
          void rebuildStopChain({
            slug: info.slug,
            reason: 'restart-unresumable',
            ownerSessionId: info.ownerSessionId,
            projectKey: info.projectKey,
          })
        }),
      ...(profileResolver !== undefined
        ? { resolveExpertProfile: profileResolver }
        : {}),
    },
    diag,
  )
  // 单装工具族注册（官方 tools 缝——apply 期注册、unmount 撤回；域服务缺席 = 零注册降级）
  let disposeToolFamily: (() => void) | undefined
  let disposeCommand: (() => void) | undefined
  let disposeRunCommand: (() => void) | undefined
  let disposeScheduleCommand: (() => void) | undefined
  let disposeSection: (() => void) | undefined
  // forge:test-discipline 常驻段（不依赖域服务——services 缺席也注册，生效条件 = 常驻）
  const disposeTestDisciplineSection = registerTestDisciplineSectionOnCtx(
    ctx,
    diag,
  )
  if (services !== undefined) {
    const toolFamily = registerToolFamily(ctx, services, diag)
    disposeToolFamily = toolFamily.dispose
    disposeCommand = registerStopDagTasksCommand(
      ctx,
      toolFamily.driver,
      diagEmit,
      diag,
    )
    disposeRunCommand = registerRunDagTasksCommand(
      ctx,
      services,
      toolFamily.driver,
      diagEmit,
      diag,
    )
    disposeScheduleCommand = registerForgeScheduleCommand(
      ctx,
      services,
      diagEmit,
      diag,
      captureChainOwnerSession,
    )
    disposeSection = registerTaskLoopSection(ctx, services, diagEmit, diag)
    // 启动对账接线（reconcile 降级——fire-and-forget，失败 warn 留痕不阻载）
    void services.reconcile().catch((cause: unknown) => {
      const message = cause instanceof Error ? cause.message : String(cause)
      emitForgeDiag(createDiagEmitter((ctx as TaskLoopPluginCtx).emit), {
        level: 'warn',
        event: 'task-loop-reconcile',
        message: `启动对账降级（fail-soft 不阻载）：${message}`,
      })
    })
  }
  // forgeTasks Typert 通道挂载（CONTROLLERS 注册表 → 根 ctx plugin 注册——注册三态可观测
  // + 自探针；诊断 emit 桥接：diagEmit 已在装配前创建，此处直接消费）。
  const remoteDeps: ForgeTasksRemoteDeps = {
    // 同包自读直连（plugin-interaction-contract M1——lazyTasksFace 服务键自读退役）；
    // services 缺席（装配降级）= namespace 诚实降级（undefined）
    tasks: services !== undefined ? () => services.tasks : () => undefined,
    projects: lazyProjectsFace(ctx, diagEmit),
    worktrees: lazyWorktreesFace(ctx),
    // 活循环登记现查（list 水化 activeLoop——概览容器下拉缺省选中依据；登记表进程内单例）
    activeLoops:
      services !== undefined ? () => services.registry.all() : () => undefined,
    diag: (line) => {
      diag(line, 'info')
      emitForgeDiag(diagEmit, {
        event: 'task-loop-typert',
        level: 'info',
        message: line,
      })
    },
    selfProbe: selfProbeOf(ctx),
  }
  registerForgeTasksRemote(ctx as TypertAssemblyCtxFace, remoteDeps)
  return () => {
    // 工具族注销（官方 tools 缝 disposer 全量回收 + 循环内核活循环终态注销）+ 目录键声明撤回
    disposeToolFamily?.()
    disposeCommand?.()
    disposeRunCommand?.()
    disposeScheduleCommand?.()
    disposeSection?.()
    disposeTestDisciplineSection?.()
    dirKeys.withdraw()
    // 库句柄关闭（cordis provide 注销面由宿主管辖——本插件自持资源仅 db 句柄）
    services?.dispose()
  }
}

// ── 类型出口（host 类型锚单源——宿主桥白名单/通道族/remote 只读切片 satisfies 锚定本面，
//    1.14 host 改指批：宿主禁再引 contracts 旧 ForgeTasksService face）──
export type { TasksService } from './domain/tasks/service.js'
export type { TaskCard, TaskSnapshot } from './domain/tasks/types.js'
export type {
  ListTasksQuery,
  TaskStats,
  TaskStatsQuery,
  TaskGraph,
  TaskGraphQuery,
  TaskSettlementRow,
  TaskSettlementsQuery,
} from './domain/tasks/list.js'
export type { TaskDetail, TaskDetailQuery } from './domain/tasks/detail.js'
export type { SessionTaskLinkCard } from './domain/tasks/types.js'
export type { SessionLinksQuery } from './domain/tasks/session-links.js'
export type { TransitionTaskInput } from './domain/tasks/transition.js'
export type {
  ValidateContainerTasksInput,
  ValidateReport,
} from './domain/tasks/validate.js'
export type { QueryTaskResult } from './domain/tasks/query.js'

// inject 名单只含官方服务（plugin-interaction-contract M2）：宿主背板服务键零消费点，
// 退出名单（名单缺席 = ctx 属性访问被 cordis inject 门拒恒 undefined，fix-8 判例）。
// M2 起 inject 名单只含官方服务（plugin-interaction-contract）：forge.projects 与 experts
// 均为跨插件服务键，退出名单——forge.projects 经 forge/project-ports-query 查询事件现取
// （lazyProjectsFace 合法径，serial 异步——缺席 fail-soft 降级「无任务数据」+ 诊断留痕）、
// experts 档案经 forge/expert-profile-query 与 forge/expert-list-query 两个查询事件现取
// （M2 任务 10——experts 服务键零读取；池未装载 = 未指定键走通用档 / 指定了键三态明确报错）。
// tools = 单装工具族注册缝显式入名单（bug a033636f 修型——官方
// ctx.tools.register 正门；必要依赖硬声明，直取成员无缺席径）。systemPrompt = 提示段注册缝
// 显式入名单（prompt-cache-stability——forge:task-loop 段装配期注册正门，bug b41a866d
// 装配缺口补回；必要依赖硬声明直取）。sessionProjections = forgeSchedule 编排
// 投影注册缝显式入名单（forge-schedule-command——必要依赖硬声明直取）。

taskLoopPlugin.inject = ['systemPrompt', 'tools', 'sessionProjections'] as const

export default taskLoopPlugin
