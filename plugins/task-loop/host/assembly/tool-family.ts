// host/assembly · tool-family.ts —— 单装工具族装配（bug a033636f——fix-8）：
// 任务域 13 员工具定义组装 + 循环内核（driver/registry/narrator/spawn/triage）单装接线。
// 定位 = 装配缝合零域逻辑：工具薄封装消费本插件两域服务（tasks/checkpoints）；循环内核
// 依赖按 AGENTS 1.6 可选消费现查（agents 注册表缺席 = 叙述通道 no-op 降级 + warn 留痕，循环正确性
// 只依赖宿主事件）。返回注册清单 + 循环卸载收口（driver.dispose——活循环同步终态注销）。

/**
 * worktree 归拢主根推导（2026-11-24 用户裁决：git 命令现查，禁自造路径剥取规则——
 * f5 键族缝回退主根单键时任务 tab 空数据真因修口，诊断留痕 .forge/task-logs/）：
 * marker 段仅作触发条件，主根 = `git worktree list --porcelain` 现查首条目（lib-path resolveProjectKey
 * 单源）。git 缺席/命令失败/cwd 不属清单 = fail-soft 回退 cwd 键 + 回退原因留痕（不静默）。
 * G-F3 收口门口径限定留痕：43f92e1b 收口门「porcelain spawn/parse 复本全仓 grep 零命中」
 * **限于归拢/清单面**（本模块与 spec/project 的归拢消费点，均走 lib-path/project-root
 * 单源）；plugins/project bugs service resolveFixEvidence 的内联 porcelain 解析为先在面、
 * 用途不同（fixed 证据 HEAD==hash 锚定反查，非键归拢/清单判定），不在该口径内、不收敛。
 */

import type { TaskLoopAssembly } from './default-assembly.js'
import { createLoopDriver } from '../loop/driver.js'
import {
  LOOP_REVIEW_EXPERT_KEYS,
  renderLoopGuidance,
  type ChainHint,
} from '../loop/injection.js'
import type { LoopRecord } from '../loop/registry.js'
import type { LoopDriver } from '../loop/driver-face.js'
import type { LoopDriverDeps } from '../loop/driver.js'
import type { LoopAwaitingRegistry } from '../loop/registry.js'
import { createNarrator } from '../notify/narrator.js'
import { adaptSessionProgressAppend } from '../progress/index.js'
import { createInProcessDriverSpawn } from '../spawn/in-process-driver.js'
import { defaultWorkerTreeGuard } from '../spawn/job-tree.js'
import { createTriageHook } from '../triage/triage.js'
import {
  createRecurrenceFaces,
  type RecurrenceBugsFace,
} from '../dispatch-core/recurrence-faces.js'
import { resolveBugsFace } from './bugs-face.js'
import {
  forgeDirOfWorkspace,
  resolveProjectKey as rollupProjectKey,
} from '@dsh-forge/lib-path'
import { join } from 'node:path'
import { taskLogsDirOf } from '../domain/tasks/task-logs-dir.js'
import {
  createSettleReportRecovery,
  type LastSettlementView,
  type SettleReportRecoveryDeps,
} from '../dispatch-core/settle.js'
import {
  createSettlementRepo,
  type SettlementEvidence,
} from '../db/repositories/settlement-repo.js'
import {
  createUnionToolNamesProbe,
  type AgentPresetsFace,
  type ToolsSchemasReader,
} from '@dsh-forge/lib-api/tool-projection'
import {
  adaptAgentNarrationChannel,
  createDiagEmitter,
  createExpertProfileResolver,
  emitForgeDiag,
  resolveWorkerProfile as resolveWorkerRouteProfile,
  type AgentLookupFace,
  type ForgeDiagEmitFace,
  type ToolExecFace,
  type WorkerRouteProfile,
} from '../faces.js'
import {
  WorkspaceNotRegisteredError,
  sessionContextOf,
} from '../tools/session.js'
import type {
  TaskToolDefinitionFace,
  TaskToolExecFace,
} from '../tools/faces.js'
import { createAddTasksTool } from '../tools/add-tasks.js'
import {
  emitForgeLoopStarted,
  emitForgeTaskSettled,
  onForgeTaskSettlementsQuery,
  onForgeTaskCardsQuery,
  queryForgeExpertList,
  type LoopStartedPayload,
  type PluginEventEmit,
  type PluginEventOn,
  type TaskSettledPayload,
} from '@dsh-forge/lib-api/plugin-events'
import { createDispatchTaskTool } from '../tools/dispatch-task.js'
import type { ChainGateFace } from '../schedule/chain.js'
import { createListTasksTool } from '../tools/list-tasks.js'
import { createQueryTaskTool } from '../tools/query-task.js'
import { createRequeueTaskTool } from '../tools/requeue-task.js'
import { createReviewTaskAcTool } from '../tools/review-task-ac.js'
import { createStopTaskLoopTool } from '../tools/stop-task-loop.js'
import { createSubmitTaskTool } from '../tools/submit-task.js'
import { createTaskStatsTool } from '../tools/task-stats.js'
import { createTransitionTaskTool } from '../tools/transition-task.js'
import { createUpdateTaskTool } from '../tools/update-task.js'
import {
  createQueryImplCheckpointsTool,
  createRecordImplCheckpointTool,
} from '../tools/impl-checkpoint.js'

/** 装配入参（域服务装配产物 + 插件 ctx 结构化消费面 + 诊断线） */
export interface ToolFamilyAssemblyInput {
  readonly services: TaskLoopAssembly
  readonly ctx: unknown
  readonly diag: (line: string, level?: 'info' | 'warn' | 'error') => void
  /** dispatch_task 编排门（forge-schedule-command §4——index.ts 装配闭包注入，同步判定；缺席 = 门关闭） */
  readonly chainGate?: ChainGateFace
  /**
   * dispatch_task 编排链提示读缝（forge-schedule-command §8——index.ts 的
   * forgeScheduleChainHintOf 注入；挂起摘要经共用渲染入口 extras 消费；缺席 = 零追加）。
   */
  readonly chainHintOf?: (contextSlug: string) => ChainHint | undefined
  /** 异常停链接线（forge-schedule-command §6——index.ts 装配闭包组装 stopChain 注入；缺席 = 行为零变化） */
  readonly onLoopAbnormalEnd?: LoopDriverDeps['onLoopAbnormalEnd']
  /**
   * 开链会话锚候选通报（bug 88e9b0d3——record_impl_checkpoint 会话触点缝透传，接线
   * recaptureChainOwnerSessionIfOpen；缺席 = 零通报行为零变化）。
   */
  readonly onAnchorCandidate?: (session: unknown) => void
}

/** 装配产物：注册清单（官方 tools 缝逐枚注册）+ 循环内核卸载收口 */
export interface ToolFamilyAssembly {
  readonly tools: readonly TaskToolDefinitionFace[]
  /** 循环内核卸载收口（driver.dispose——活循环同步终态注销；插件 disposer 组成员） */
  readonly disposeLoop: () => void
  /** 循环内核驱动器（测试观测面——经 driver 驱动把守 reportRecovery 透传链；运行时消费仍走工具族） */
  readonly driver: LoopDriver
  /**
   * AC7 结算报告回收钩子（bug a31b96a2 回归锚观测面）：tasksHome 注入形态下的生产回收缝
   * （specsIssuesDir/taskLogsDir 注入单源）。装配回归锚经真实结算核消费它断言落点；
   * tasksHome 缺席（单装缺省形态）= undefined。
   */
  readonly reportRecovery?: SettleReportRecoveryDeps
  /**
   * 循环登记表（双册单例——bug 36651d84 回归锚观测面）：即 services.registry 同一实例，
   * driver 与工具壳注入面共消费。装配回归锚断言实例同一性（tests/assembly/index-assembly.test.ts）。
   */
  readonly registry: LoopAwaitingRegistry
}

/** agents 注册表现查（AGENTS 1.6——调用期求值不缓存；缺席/劣形/抛错 = undefined） */
function agentsRegistryOf(ctx: unknown): AgentLookupFace | undefined {
  try {
    const viaReflect = (
      ctx as { reflect?: { get?(name: string): unknown } }
    ).reflect?.get?.('agents') as AgentLookupFace | undefined
    return viaReflect !== undefined && typeof viaReflect.get === 'function'
      ? viaReflect
      : undefined
  } catch {
    return undefined
  }
}

/**
 * 专家查询发射面现查缝（M2 experts 事件化——experts 服务键双通道防御读取退役，档案与
 * 清单改经 forge/expert-profile-query / forge/expert-list-query 两个 serial 查询事件）：
 * 防御读 ctx.serial（specTiersEmitOf 同型配方——cordis serial 异步串行派发，方法绑定
 * 接收者调用）。inject 门拒 / 缺席 / 劣形 / 抛错 = undefined（专家池未装载档——消费侧
 * 按各自降级矩阵处理，不静默）。
 * AGENTS 1.6：检测永不缓存，每个消费点调用期求值。
 */
export function expertQueryEmitOf(
  ctx: unknown,
  diag?: ForgeDiagEmitFace,
): PluginEventEmit | undefined {
  try {
    const serial = (ctx as { serial?: unknown }).serial
    if (typeof serial === 'function') return serial.bind(ctx) as PluginEventEmit
  } catch {
    // inject 门拒（名单未声明环境）= 缺席
  }
  emitForgeDiag(diag, {
    level: 'warn',
    event: 'task-loop-expert-resolver',
    message:
      'ctx.serial 缺席（cordis serial 发射缝不在场）——专家查询事件不可达，专家档案按池未装载降级',
  })
  return undefined
}

/**
 * spec tiers 子集门发射面现查缝（bug 666fb676 装配真身）：防御读 ctx.serial（cordis
 * serial——异步串行派发取首个非空应答，官方 emit 返回 void 取不到应答，核销
 * @deepseek-ai/cordis 4.1.0 lib/types/events.d.ts :44/:54），方法绑定接收者调用。
 * inject 门拒 / 缺席 / 劣形 / 抛错 = undefined（调用侧不注入 + warn 留痕，不静默）。
 */
function specTiersEmitOf(
  ctx: unknown,
  diag: (line: string, level?: 'info' | 'warn' | 'error') => void,
): PluginEventEmit | undefined {
  try {
    const serial = (ctx as { serial?: unknown }).serial
    if (typeof serial === 'function') return serial.bind(ctx) as PluginEventEmit
  } catch {
    // inject 门拒（名单未声明环境）= 缺席
  }
  diag(
    '[task-loop] ctx.serial 缺席（cordis serial 发射缝不在场）——add_tasks 的 specTiersEmit 未注入，spec tiers 子集门降级不拦',
    'warn',
  )
  return undefined
}

/**
 * 循环收口评审指示的专家在场探测（M2——三评审键逐键 get 退役，改 forge/expert-list-query
 * 清单查询：返回清单的键集合包含 LOOP_REVIEW_EXPERT_KEYS 全员 → true）。查询 undefined
 * （池未装载/发射缝缺席）或任一评审键缺席 = false。每次调用现查不缓存（AGENTS 1.6）。
 */
export async function reviewExpertsPresent(
  ctx: unknown,
  diag?: ForgeDiagEmitFace,
): Promise<boolean> {
  const emit = expertQueryEmitOf(ctx, diag)
  if (emit === undefined) return false
  const rows = await queryForgeExpertList(emit)
  if (rows === undefined) return false
  const keys = new Set(rows.map((row) => row.key))
  return LOOP_REVIEW_EXPERT_KEYS.every((key) => keys.has(key))
}

/**
 * 单装工具族装配：12 员工具定义 + 循环内核（driver/registry/narrator/spawn/triage）单装接线。
 * projectKey 路由 = exec 会话 cwd → deriveProjectKey 本地派生（db 单源——cwd 缺席 =
 * WorkspaceNotRegisteredError typed 拒绝）。
 */
export function assembleTaskLoopToolFamily(
  input: ToolFamilyAssemblyInput,
): ToolFamilyAssembly {
  const { services } = input
  const diagEmit: ForgeDiagEmitFace | undefined = createDiagEmitter(
    (
      input.ctx as {
        emit?: (event: string, payload: Record<string, unknown>) => void
      }
    ).emit,
  )

  // ── projectKey 路由缝（cwd → 本地派生；缺席 = typed 拒绝自解释）。
  //    worktree 归拢 git 现查版（2026-11-24 用户裁决：主根由 git worktree list --porcelain
  //    推导，注册缝与 git 推导双通道并集——缝缺席 ≠ 归拢失效）。归拢发生 = 诊断留痕
  //    （event: task-cwd-rollup）；fail-soft 回退 = warn 留痕（event: task-cwd-rollup-fallback）。
  const resolveProjectKey = (exec: TaskToolExecFace): string => {
    const session = sessionContextOf(exec as ToolExecFace)
    if (session.cwd === undefined) throw new WorkspaceNotRegisteredError({})
    const rollup = rollupProjectKey(session.cwd, {
      registryQuery: () => undefined,
    })
    if (rollup.rolledUp) {
      emitForgeDiag(diagEmit, {
        level: 'info',
        event: 'task-cwd-rollup',
        message: `worktree cwd 归拢主根键（git porcelain 现查）：cwd=${session.cwd} mainRoot=${rollup.mainRoot ?? ''}`,
      })
    } else if (rollup.fallbackReason !== undefined) {
      emitForgeDiag(diagEmit, {
        level: 'warn',
        event: 'task-cwd-rollup-fallback',
        message: `worktree 归拢 fail-soft 回退 cwd 键：cwd=${session.cwd}：${rollup.fallbackReason}`,
      })
    }
    return rollup.key
  }

  const verbDeps = { db: services.db.db, events: services.events }

  // ── 循环内核单装接线（registry 双册单例 = services.registry——bug 36651d84：重建径
  //    （default-assembly reconcile）写等待处理册与工具壳门控/注入消费面必须是同一实例，
  //    此前本地 createLoopRegistry() 自建第二实例致双实例分叉；驱动器/工具壳/回归锚同此一册）──
  const registry: LoopAwaitingRegistry = services.registry
  // agents 注册表惰性取面：每个消费点现查（AGENTS 1.6）。装配期捕成常量会把装配时序上的
  // 缺席固化为永久缺席——宿主先装载插件后启动 agents 服务时，叙述通道与进度面终身 no-op
  // 且零信号（bug d77b961f，DSH Desktop 宿主判例）。
  const agentsOf = (): AgentLookupFace | undefined =>
    agentsRegistryOf(input.ctx)
  if (agentsOf() === undefined) {
    // 可降级依赖装配时缺席留痕——消费点现查，注册表到场即恢复，不是永久降级
    emitForgeDiag(diagEmit, {
      level: 'warn',
      event: 'task-loop-agents',
      message:
        'agents 注册表装配时缺席（可降级依赖）——叙述通道与循环进度面按消费点现查，注册表到场即恢复',
    })
  }
  const narrationChannel = adaptAgentNarrationChannel(
    agentsOf,
    undefined,
    diagEmit,
  )
  const spawn = createInProcessDriverSpawn({
    treeGuard: () => defaultWorkerTreeGuard(),
    ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
  })
  // 全局工具注册名探针（plugin-task-loop/1.18-a 判例）：官方 harness 的 parent/agent 形状
  // 无 ctx.tools 投影，parent 探针恒 undefined → toolFilter 未知名直落 restrict 拆一切
  // spawn。正典配方 = plugin-forge index 同径（bug a5b12254）：无参 schemas() 只是 global
  // 单层视图（官方工具全随 preset 装 preset scope 层）——必须接 contracts
  // createUnionToolNamesProbe（global ∪ 逐 preset acquireScope 租约内 scope 视图并集，
  // 含 read 金丝雀 → 可信求交）；agentPresets 经 ctx 具名属性 + reflect 双通道现查
  // （AGENTS 1.6 不缓存），缺席 fail-soft 降级 global 单层。worker/triage 两面共用。
  const hostCtx = input.ctx as {
    tools: unknown
    agentPresets?: AgentPresetsFace
    reflect?: { get?(name: string): unknown }
  }
  const toolsSchemasReaderOf = (): ToolsSchemasReader => (scope?: object) => {
    const tools = hostCtx.tools as {
      schemas: (
        this: unknown,
        scope?: object,
      ) => readonly { name: string }[] | undefined
    }
    return tools.schemas.call(hostCtx.tools, scope)
  }
  const agentPresetsOf = (): AgentPresetsFace | undefined => {
    try {
      const viaInject = hostCtx.agentPresets
      if (
        viaInject !== undefined &&
        typeof viaInject.list === 'function' &&
        typeof viaInject.acquireScope === 'function'
      ) {
        return viaInject
      }
    } catch {
      // 注入服务未就绪 = 降级到 reflect 通道
    }
    try {
      const viaReflect = hostCtx.reflect?.get?.('agentPresets') as
        | AgentPresetsFace
        | undefined
      if (
        viaReflect !== undefined &&
        typeof viaReflect.list === 'function' &&
        typeof viaReflect.acquireScope === 'function'
      ) {
        return viaReflect
      }
    } catch {
      // reflect 通道异常 = 缺席
    }
    return undefined
  }
  const globalToolNames = createUnionToolNamesProbe(
    toolsSchemasReaderOf(),
    agentPresetsOf,
  )
  // worker 路由档案解析缝（bug dc0f9de3——装配分支对齐：生产装配此前零 resolveWorkerProfile
  // 注入，循环驱动器恒走 generic 兜底档 = allow keep-only 管线必备两员，worker 无档案 tools
  // （写/执行族全滤除，真机判例 fix-12 010-final-web a1）。现按 faces.resolveWorkerProfile
  // 单源配方接线：专家档案经 forge/expert-profile-query 查询事件现查（M2——experts 服务键
  // 零读取，AGENTS 1.6 不缓存）——查询发射缝在场 = expert 档（档案 tools → allow 并集面）；
  // 发射缝缺席 = undefined（core 侧 generic 兜底档）；键不存在/禁用/池未装载 = resolver
  // 三态明确报错上抛（fail-loud——spawnClaimed 折入 spawnFailed 防线 DTO）。
  // settings/expert-squad refresh 屏障缺省不接（本链 worker profile 预设映射单源——settings
  // 读缝已接两径：重建径 + 驱动器径 createLoopDriver 注入（N1″ 两径同口径），
  // index.ts settingsReadFaceOf 装配单源；驱动器读面缺席 = 回落默认 6）。
  const resolveWorkerProfile = (
    expertKey?: string,
  ): Promise<WorkerRouteProfile | undefined> => {
    const emit = expertQueryEmitOf(input.ctx, diagEmit)
    if (emit === undefined) return Promise.resolve(undefined)
    const resolver = createExpertProfileResolver({
      emit,
      ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
    })
    return resolveWorkerRouteProfile(
      { expertsOf: () => resolver, parentAgentOptions: () => undefined },
      expertKey,
    )
  }
  // cordis serial 发射面现查（M2 查询缝——project-ports 查询与 bugs 面取法消费；绑定接收者，
  // 每次消费点调用期求值不缓存——AGENTS 1.6；缺席/劣形/抛错 = undefined）
  const serialEmitFaceOf = (): PluginEventEmit | undefined => {
    try {
      const serial = (input.ctx as { serial?: unknown }).serial
      if (typeof serial === 'function')
        return serial.bind(input.ctx) as PluginEventEmit
    } catch {
      // inject 门拒（名单未声明环境）= 缺席
    }
    return undefined
  }
  // bugs 域服务面现查：project 端口 'forge.bugs'（forge/project-ports-query 查询事件应答，
  // 工厂形态）优先，查询无应答/劣形退 core 'forgeBugs'——与宿主 child.ts forgeBugsServiceOf
  // 同序（bug 3a776ecc：旧取法 core 在前且把插件工厂当服务查方法，插件在场恒读 core 或判
  // 缺席）。取法单源 bugs-face.ts（M2——forge.bugs 服务键反射读取退役，改查询事件现取）；
  // 本插件不依赖 project 包。两个消费位同源：bugsPresent（四动词入 allow 的在场裁定）+
  // recurrenceFaces（T2/T3 两 face 的台账读面）。每次调用现查不缓存（AGENTS 1.6）；
  // serial 异步面——await 后再判定；查询无应答（project 缺席）= warn 留痕（bugs seam
  // absent，降级矩阵 bugs 面行）+ 独立模式兜底。
  const bugsFaceOf = async (): Promise<RecurrenceBugsFace | undefined> => {
    // forgeBugs 属性访问惰性入闭包（cordis inject 门对未声明具名服务属性访问即抛——
    // 装配期急切读取会炸整族装配；闭包内 try/catch 缺席兜底，与 bugs-face 取法同防）
    let forgeBugs: unknown
    try {
      forgeBugs = (input.ctx as { forgeBugs?: unknown }).forgeBugs
    } catch {
      forgeBugs = undefined
    }
    const queryPorts = serialEmitFaceOf()
    return resolveBugsFace({
      ...(forgeBugs !== undefined ? { forgeBugs } : {}),
      ...(queryPorts !== undefined ? { queryPorts } : {}),
      ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
    })
  }
  // bug 四动词在场现查缝（bug 044a310c 同族——装配漏接判例）：deriveWorkerToolFilter 的
  // bugsPresent 此前从未注入 → 四动词恒被剔除 + warn。缺席 = false（既有降级语义不变）。
  // M2：bugs 面取法改查询事件（serial 异步）——本缝透传异步布尔（DispatchCoreDeps
  // bugsPresent 消费点 await 后再判定）。
  const bugsPresent = async (): Promise<boolean> =>
    (await bugsFaceOf()) !== undefined
  // recurrence 两 face 生产接线（loop-recurrence-hardening §2.2 T2/T3——bug 0db72bcb 同族：
  // plugin-forge→task-loop 迁移时 createRecurrenceFaces 未迁，两 face 恒缺席 → T2 警示 /
  // T3 同缝拦截静默关停。建模报告探测 = probes 单轨（proposal 域已退役），probes 根派生 =
  // <ws>/.forge/probes（目录键 project.probes_dir 同径——forgeDirOfWorkspace 单源 + probes 段）；
  // projectKey → ws 根 = services.resolveWsPath
  //（装配期定稿，与 git 查找同源——空串 = 探测 false，机制惰性不拦）。
  const recurrenceFaces = createRecurrenceFaces({
    bugs: {
      findRecurrenceCandidates: async (projectId, scope) =>
        (await bugsFaceOf())?.findRecurrenceCandidates(projectId, scope) ?? [],
    },
    resolveProjectDir: (projectId) => {
      const dir = services.resolveWsPath(projectId)
      return dir === '' ? undefined : dir
    },
    probesDirOf: (ws) => join(forgeDirOfWorkspace(ws), 'probes'),
  })
  // AC7 结算报告回收钩子生产接线（bug 8dcbe845——哑钩子收口）：运行时目录 = 容器库目录
  //（containerDirOf(projectKeyOfCwd(workspaceDir))——主检出归拢取法与事件链 sink.resolveDir、
  // worker 锚点节同源单点，bug 245bacf3）+ <slug>/<localId>；specs 卷宗落点 = forgeDirOfWorkspace(wsPath)/specs/<slug>/issues/<localId>
  //（= <ws>/.forge/specs/<slug>/issues/<localId>——@dsh-forge/lib-path forgeDirOfWorkspace
  //.forge 根单源派生，与 Spec 文档 .forge/specs/{slug}/spec.md 同根；specs 替代 proposals，
  //用户裁定 2026-11-25。不碰 <slug>/ 下既有 spec.md——回收只写 issues/<localId>/ 子目录）。
  //tasksHome 未注入（单装缺省
  // 形态，containerDirOf 缺席）= 钩子不装配（机制惰性不判，行为零变化）。
  const reportRecovery =
    services.containerDirOf !== undefined
      ? createSettleReportRecovery({
          projects: {
            getProject: async (projectId) => {
              // bug 9b3c9a9b——异步缝在场即优先（生产 forge.projects 接线），缺席退同步缝
              const ws =
                services.resolveWsPathAsync !== undefined
                  ? ((await services.resolveWsPathAsync(projectId)) ?? '')
                  : services.resolveWsPath(projectId)
              return ws === '' ? null : { wsPath: ws }
            },
            deriveTaskStoreDir: async ({ workspaceDir }) => ({
              // bug 245bacf3——主检出归拢取法单源（projectKeyOfCwd ≡ 事件链 sink.resolveDir
              // 同一派生；不得绕开归拢直派 worktree 键，worktree 会话下与落盘目录分叉）
              dir: services.containerDirOf!(
                services.projectKeyOfCwd(workspaceDir),
              ),
            }),
          },
          ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
          // bug 26dff330——派生单点 taskLogsDirOf（与 worker 锚点节、事故台账同源三口径）
          taskLogsDir: (containerDir, slug, localId) =>
            taskLogsDirOf(containerDir, slug, localId),
          specsIssuesDir: (ws, slug, localId) =>
            join(forgeDirOfWorkspace(ws), 'specs', slug, 'issues', localId),
        })
      : undefined
  // 结算行读缝生产接线（bug 23507eb5——装配漏接家族：driver.ts 声明并透传 settlements，
  // 但生产装配从未赋值 → submit 载荷面整体降级「blocking reason not recorded」/ commitHash
  // 落点核验恒不执行）。settlement-repo lastByTask 末条投影（SettleSettlementsFace 形态，
  // settle.ts 结构兼容注释明示装配侧派生）；evidence_json 畸形负载降级缺席（fail-soft 不炸读面）。
  const settlements = {
    lastByTask: (taskId: string): LastSettlementView | undefined => {
      const rows = createSettlementRepo(services.db.db).listByTask(taskId)
      const last = rows[rows.length - 1]
      if (last === undefined) return undefined
      let evidence: SettlementEvidence | undefined
      try {
        const parsed = JSON.parse(
          last.evidence_json ?? '',
        ) as SettlementEvidence | null
        if (parsed !== null && typeof parsed === 'object') evidence = parsed
      } catch {
        // evidence_json 缺席/畸形 = 载荷面降级（终态判定不受影响）
      }
      // evidence 不可解析 = 整行载荷面降级（LastSettlementView.evidence 必形——返回缺席）
      if (evidence === undefined) return undefined
      return {
        result: last.result,
        ...(last.commit_hash !== null && last.commit_hash !== ''
          ? { commitHash: last.commit_hash }
          : {}),
        evidence,
      }
    },
  }
  // 指引读缝装配（task-loop-status-off-system-prompt 2.5——narrator 发送时点现查：
  // 共用渲染入口 renderLoopGuidance 直传登记与相位，不按登记册反查；chainHintOf 现查投影
  // 传入，渲染抛错兜底与 warn 告警入口内单点；缺席 = 消息不带指引块，行为零变化）
  const narrator = createNarrator({
    channel: narrationChannel,
    // 投递失败告警缝（2.7——failSoftNarrationChannel 吞发送异常时发 forge-narration warn）
    ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
    guidanceOf: (record, phase) => {
      const loopRecord = record as LoopRecord
      const chainHint = input.chainHintOf?.(loopRecord.source.slug)
      return renderLoopGuidance(
        loopRecord,
        phase,
        chainHint !== undefined ? { chainHint } : undefined,
        diagEmit,
      )
    },
  })
  const triage = createTriageHook({
    tasks: services.tasks,
    spawn,
    globalToolNames,
    // triage 两信号同源 recurrence face（T2 疑似同族——triage.ts 消费位；T3 建模在场归 claim 守卫）
    ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
    findRecurrenceCandidates: recurrenceFaces.findRecurrenceCandidates,
  })
  // forge 告知事件发射缝（plugin-interaction-contract M1——forge/loop-started 与
  // forge/task-settled）：ctx.emit 最小能力面现查绑定（specTiersEmitOf 同型；方法绑定
  // 接收者，每次消费点调用期求值不缓存——AGENTS 1.6）。缺席 = 闭包内零发射（告知事件
  // 零循环/结算正确性依赖，行为零变化）。
  const forgeEmitFaceOf = (): PluginEventEmit | undefined => {
    try {
      const emit = (input.ctx as { emit?: unknown }).emit
      if (typeof emit === 'function')
        return emit.bind(input.ctx) as PluginEventEmit
    } catch {
      // inject 门拒（名单未声明环境）= 缺席
    }
    return undefined
  }
  const emitLoopStarted = (payload: LoopStartedPayload): void => {
    const emit = forgeEmitFaceOf()
    if (emit !== undefined) emitForgeLoopStarted(emit, payload)
  }
  const emitTaskSettled = (payload: TaskSettledPayload): void => {
    const emit = forgeEmitFaceOf()
    if (emit !== undefined) emitForgeTaskSettled(emit, payload)
  }
  // forge/task-settlements-query 监听（plugin-interaction-contract M1——spec 经 serial
  // 查询回查 AC 结算聚合，本插件是唯一提供方）：经 lib onForgeTaskSettlementsQuery 类型化
  // 挂接（与告知事件 onForge* 同形），随插件卸载自动撤销。监听体不 try/catch——抛错按
  // serial 语义抛给发射方，由 lib queryForgeTaskSettlements 统一捕获降级（undefined =
  // 取数不可用唯一信号）。挂接缝缺席（非 cordis 宿主）= 不挂 + warn 留痕（查询侧按无应答降级）。
  try {
    const on = (
      input.ctx as {
        on?: (
          event: string,
          handler: (payload: unknown) => unknown,
        ) => () => void
      }
    ).on
    if (typeof on === 'function') {
      const onFace: PluginEventOn = (event, handler) => {
        const off = on.call(
          input.ctx,
          event,
          handler as (...args: unknown[]) => unknown,
        )
        return typeof off === 'function' ? () => void off() : () => {}
      }
      onForgeTaskSettlementsQuery(onFace, (q) =>
        services.tasks.matchAcSettlements(
          q.projectKey,
          q.criteria,
          q.containerSlugs,
        ),
      )
      // forge/task-cards-query 监听（spec 删除守卫取数——forgeTasks 服务键 M2 退役后的
      // 既定查询事件径）：应答 = services.tasks.listTasks 同一 projectKey/slug 口径的
      // 全状态卡行（[] = 零卡合法答复）。随 ctx.on fiber 卸载自动撤销（与上一监听同径）。
      onForgeTaskCardsQuery(onFace, (q) =>
        services.tasks.listTasks({ projectKey: q.projectKey, slug: q.slug }),
      )
    } else {
      input.diag?.(
        '[task-loop] ctx.on 缺席（非 cordis 宿主）——forge/task-settlements-query 与 forge/task-cards-query 监听未挂接，查询侧按无应答降级',
        'warn',
      )
    }
  } catch {
    // inject 门拒（名单未声明环境）= 缺席——同径降级
  }
  const driver: LoopDriver = createLoopDriver({
    registry,
    tasks: services.tasks,
    spawn,
    narrator,
    checkpoints: services.checkpoints,
    // 飞轮指标取数单例（按运行配对新口径——驱动器径与重建径共消费同一 db 句柄）
    flywheelSource: services.flywheelSource,
    triage,
    globalToolNames,
    resolveWorkerProfile,
    bugsPresent,
    // 循环收口评审指示专家版单选缝（bug 31cc76f5）：三评审键在场现查；缺席 = subagent 回落措辞。
    // 装配回归锚 tests/assembly/review-experts-wiring.test.ts。
    expertsPresent: () => reviewExpertsPresent(input.ctx, diagEmit),
    // forge/loop-started 告知事件发射缝（plugin-interaction-contract M1——每循环实例
    // 至多一次的标记与发射点在 driver 内，本装配只注入 ctx.emit 能力闭包）
    emitLoopStarted,
    // T2/T3 复发拦截两 face（生产路径的装配前提——缺席即机制静默关停）
    findRecurrenceCandidates: recurrenceFaces.findRecurrenceCandidates,
    modelingReportPresent: recurrenceFaces.modelingReportPresent,
    // AC7 结算旁挂回收缝（specs 卷宗落点生产接线——缺席 = 机制惰性不判）
    ...(reportRecovery !== undefined ? { reportRecovery } : {}),
    // 结算行读缝（bug 23507eb5 生产接线——settle submit 载荷源：blocked reason/commitHash/
    // files/evidenceDebt 全语义载荷；缺席 = 载荷面降级）
    settlements,
    // settings 读缝（N1″ 两径同口径——驱动器循环收口写回登记的飞轮阈值与重建径共消费
    // services.settings 同一读面；缺席 = 回落默认 6）
    ...(services.settings !== undefined ? { settings: services.settings } : {}),
    // 事件日志链透传（bug a93c1277）：tasksHome 注入时 forgeEvents（sink）+ containerDirOf
    // 同注——循环里程碑/台账经 bus→监听器落盘 {slug}/dispatch.jsonl；缺席 = 零透传零行为变化。
    ...(services.forgeEvents !== undefined
      ? { events: services.forgeEvents }
      : {}),
    ...(services.forgeEvents !== undefined &&
    services.containerDirOf !== undefined
      ? { containerDirOf: services.containerDirOf }
      : {}),
    // 循环进度 append 面（'forge/progress' 会话事件——chatview 进度卡唯一数据源）：agents
    // 注册表按消费点现查（惰性面）——装配时缺席不再固化为永久缺席；每一环缺席留 warn
    // 诊断（bug d77b961f）。可观测性面自身不可静默漏接——装配回归锚
    // tests/assembly/progress-wiring.test.ts。
    // Root cause: 76224990 派发内核自 plugin-forge 直迁时 progress 模块随迁、装配注入行漏迁。
    progress: adaptSessionProgressAppend(agentsOf, diagEmit),
    // 收口复盘事实材料面（机械③指示段「零、事实材料」——运行时目录扫描；缺席 = 材料节缺席）
    ...(services.retroMaterialsOf !== undefined
      ? { retroMaterialsOf: services.retroMaterialsOf }
      : {}),
    ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
    // 异常停链接线（forge-schedule-command §6——stopChain 统一出口；缺席 = 行为零变化）
    ...(input.onLoopAbnormalEnd !== undefined
      ? { onLoopAbnormalEnd: input.onLoopAbnormalEnd }
      : {}),
  })

  // ── 工具族 13 员（add_tasks + 6 任务动词 + requeue_task 修订重排 + review_task_ac 主会话复核 + impl_checkpoint 双员 + dispatch/stop）──
  const loop = {
    driver,
    registry,
    ...(services.forgeEvents !== undefined
      ? { events: services.forgeEvents }
      : {}),
    // 认领时点容器目录补记（end-of-loop-instruction 1.10）：目录来源缝随 events 同注——
    // 缺席 = 零直记零行为变化
    ...(services.forgeEvents !== undefined &&
    services.containerDirOf !== undefined
      ? { containerDirOf: services.containerDirOf }
      : {}),
    // loop-state 事件发射失败 warn 告警缝（认领/确认清除径——缺席 = emitForgeDiag console 兜底）
    ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
  }
  // spec 机械段一现查缝退役（plugin-interaction-contract M1）：specStartOf / forgeSpecs
  // 服务键现查删除——开工与 Goal 推进改经 forge/loop-started 与 forge/task-settled 事件
  // 触发（spec 侧监听），task-loop 生产代码不再调用 forgeSpecs 的 startSpec/advanceGoals。
  // spec tiers 子集门发射缝（bug 666fb676——装配 createAddTasksTool 漏传 specTiersEmit
  // 子集门恒降级）：取 ctx.serial（cordis serial 异步串行派发、取首个非空应答——emit
  // 返回 void 取不到应答，bug e7a96eb6 同源官方语义核销）。方法绑定接收者（cordis
  // Proxy 方法解绑 this 即崩）；缺席 = 不注入 + warn 留痕（不静默降级）。
  const specTiersEmit = specTiersEmitOf(input.ctx, input.diag)
  const unprepared: readonly TaskToolDefinitionFace[] = [
    createAddTasksTool({
      tasks: services.tasks,
      resolveProjectKey,
      expertQueryEmitOf: () => expertQueryEmitOf(input.ctx, diagEmit),
      ...(specTiersEmit !== undefined ? { specTiersEmit } : {}),
      ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
    }),
    createSubmitTaskTool({
      verbDeps,
      resolveProjectKey,
      emitTaskSettled,
      ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
    }),
    createReviewTaskAcTool({ tasks: services.tasks, resolveProjectKey }),
    createQueryTaskTool({ verbDeps, resolveProjectKey }),
    createUpdateTaskTool({
      verbDeps,
      resolveProjectKey,
      expertQueryEmitOf: () => expertQueryEmitOf(input.ctx, diagEmit),
    }),
    createListTasksTool({ verbDeps, resolveProjectKey }),
    // 2.4 循环清单读缝（task-loop-status-off-system-prompt——registry 双册单例 + 编排链提示
    // 与通知径同参；每次调用现查不缓存；diagEmit = 兜底 warn 缝。缺席 = loops 恒空零行为变化）
    createTaskStatsTool({
      verbDeps,
      resolveProjectKey,
      registry,
      ...(input.chainHintOf !== undefined
        ? { chainHintOf: input.chainHintOf }
        : {}),
      ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
    }),
    createTransitionTaskTool({ verbDeps, resolveProjectKey, loop }),
    createRequeueTaskTool({ verbDeps, resolveProjectKey, loop }),
    createDispatchTaskTool({
      verbDeps,
      resolveProjectKey,
      loop,
      ...(input.chainGate !== undefined ? { chainGate: input.chainGate } : {}),
      ...(input.chainHintOf !== undefined
        ? { chainHintOf: input.chainHintOf }
        : {}),
    }),
    createStopTaskLoopTool({ loop }),
    createRecordImplCheckpointTool({
      checkpoints: services.checkpoints,
      tasks: services.tasks,
      resolveProjectKey,
      ...(input.onAnchorCandidate !== undefined
        ? { onSessionTouch: input.onAnchorCandidate }
        : {}),
      ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
    }),
    createQueryImplCheckpointsTool({
      checkpoints: services.checkpoints,
      tasks: services.tasks,
      resolveProjectKey,
    }),
  ]
  // 会话 → 容器目录记忆缝（bug a93c1277）：forgeEvents 在场时逐员包 execute——执行前
  // prepare（exec 会话 cwd → deriveTaskStoreDir 派生容器目录记忆）。worker 会话继承父
  // cwd，同链命中同一容器目录（{slug}/dispatch.jsonl 归属不断流）；缺席 = 零包装零行为变化。
  const forgeEvents = services.forgeEvents
  const tools: readonly TaskToolDefinitionFace[] =
    forgeEvents === undefined
      ? unprepared
      : unprepared.map((definition) => ({
          ...definition,
          execute: async (args: unknown, exec: TaskToolExecFace) => {
            await forgeEvents.prepare(sessionContextOf(exec as ToolExecFace))
            return definition.execute(args, exec)
          },
        }))
  emitForgeDiag(diagEmit, {
    level: 'info',
    event: 'task-loop-tools',
    message: `单装工具族装配完成：${String(tools.length)} 员（add_tasks + 6 任务动词 + requeue_task 修订重排 + review_task_ac 主会话复核 + impl_checkpoint 双员 + dispatch/stop）`,
  })
  return {
    tools,
    driver,
    disposeLoop: () => driver.dispose(),
    reportRecovery,
    registry,
  }
}
