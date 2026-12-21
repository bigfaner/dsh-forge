// host/assembly · tool-family.ts——单装工具族装配：
// 任务域 14 员工具定义组装 + 循环内核（driver/registry/narrator/spawn/triage）单装接线。
// 定位 = 装配缝合零域逻辑：工具薄封装消费本插件两域服务（tasks/checkpoints）；循环内核
// 依赖按 AGENTS 1.6 可选消费现查（agents 注册表缺席 = 叙述通道 no-op 降级 + warn 留痕，循环正确性
// 只依赖宿主事件）。返回注册清单 + 循环卸载收口（driver.dispose——活循环同步终态注销）。
// 装配按阶段拆分：路由缝 / 工具名探针 / worker 路由 / bugs·recurrence / 结算回收 / 循环内核 /
// 查询监听 工具清单——各阶段 deps 显式传参（本文件内单点，无循环依赖）。

/**
 * worktree 归拢主根推导（git 命令现查，禁自造路径剥取规则——
 * 键族缝回退主根单键时任务 tab 空数据真因修口，诊断留痕 .forge/task-logs）：
 * marker 段仅作触发条件，主根 = `git worktree list --porcelain` 现查首条目（lib-path resolveProjectKey
 * 单源）。git 缺席/命令失败/cwd 不属清单 = fail-soft 回退 cwd 键 + 回退原因留痕（不静默）。
 * G-F3 收口门口径限定留痕：收口门「porcelain spawn/parse 复本全仓 grep 零命中」
 * **限于归拢/清单面**（本模块与 spec/project 的归拢消费点，均走 lib-path/project-root
 * 单源）；plugins/project bugs service resolveFixEvidence 的内联 porcelain 解析为先在面、
 * 用途不同（fixed 证据 HEAD==hash 锚定反查，非键归拢/清单判定），不在该口径内、不收敛。
 */

import type { TaskLoopAssembly } from './default-assembly.js'
import { createLoopDriver } from '../loop/driver.js'
import {
  LOOP_REVIEW_EXPERT_KEYS,
  renderLoopGuidance,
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
import { taskLogsDirOf } from '../domain/tasks/task-logs-dir.js'
import {
  forgeDirOfWorkspace,
  resolveProjectKey as rollupProjectKey,
} from '@dsh-forge/lib-path'
import { join } from 'node:path'
import {
  createSettleReportRecovery,
  type LastSettlementView,
  type SettleReportRecoveryDeps,
} from '../dispatch-core/settle.js'
import { createSettlementRepo } from '../db/repositories/settlement-repo.js'
import {
  decodeJson,
  SETTLEMENT_EVIDENCE_SCHEMA,
} from '../domain/tasks/json-decode.js'
import {
  createUnionToolNamesProbe,
  type AgentPresetsFace,
  type ToolsSchemasReader,
} from '@dsh-forge/lib-api/tool-projection'
import { WORKER_TOOL_NAME_FAMILY } from '@dsh-forge/lib-api/worker-matrix'
import {
  adaptAgentNarrationChannel,
  createDiagEmitter,
  createExpertProfileResolver,
  emitForgeDiag,
  busEmitFaceOf,
  serialEmitFaceOf,
  resolveWorkerProfile as resolveWorkerRouteProfile,
  type AgentLookupFace,
  type ForgeDiagEmitFace,
  type HostCtxFace,
  type ProjectionSession,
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
import { createAuditEfficiencyTool } from '../tools/audit-efficiency.js'
import { sessionQuerySeamOf } from './session-query-seam.js'
import {
  sessionReaderOf,
  type SessionReaderFace,
} from './audit-session-reader.js'
import {
  emitForgeLoopStarted,
  emitForgeTaskSettled,
  onForgeTaskSettlementsQuery,
  onForgeTaskCardsQuery,
  queryForgeExpertList,
  queryForgeSpecAnchor,
  type LoopStartedPayload,
  type PluginEventEmit,
  type PluginEventOn,
  type SpecStatus,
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
  readonly ctx: HostCtxFace
  readonly diag: (line: string, level?: 'info' | 'warn' | 'error') => void
  /** dispatch_task 编排门（index.ts 装配闭包注入，同步判定；缺席 = 门关闭） */
  readonly chainGate?: ChainGateFace
  /** 异常停链接线（index.ts 装配闭包组装 stopChain 注入；缺席 = 行为零变化） */
  readonly onLoopAbnormalEnd?: LoopDriverDeps['onLoopAbnormalEnd']
  /**
   * 开链会话锚候选通报（record_impl_checkpoint 会话触点缝透传，接线
   * recaptureChainOwnerSessionIfOpen；缺席 = 零通报行为零变化）。
   */
  readonly onAnchorCandidate?: (session: ProjectionSession) => void
}

/** 装配产物：注册清单（官方 tools 缝逐枚注册）+ 循环内核卸载收口 */
export interface ToolFamilyAssembly {
  readonly tools: readonly TaskToolDefinitionFace[]
  /** 循环内核卸载收口（driver.dispose——活循环同步终态注销；插件 disposer 组成员） */
  readonly disposeLoop: () => void
  /** 循环内核驱动器（测试观测面——经 driver 驱动把守 reportRecovery 透传链；运行时消费仍走工具族） */
  readonly driver: LoopDriver
  /**
   * AC7 结算报告回收钩子（回归锚观测面）：tasksHome 注入形态下的生产回收缝
   * （specsIssuesDir/taskLogsDir 注入单源）。装配回归锚经真实结算核消费它断言落点；
   * tasksHome 缺席（单装缺省形态）= undefined。
   */
  readonly reportRecovery?: SettleReportRecoveryDeps
  /**
   * 循环登记表（双册单例——回归锚观测面）：即 services.registry 同一实例，
   * driver 与工具壳注入面共消费。装配回归锚断言实例同一性（tests/assembly/index-assembly.test.ts）。
   */
  readonly registry: LoopAwaitingRegistry
}

/** agents 注册表现查（官方类型化 ctx.get——AGENTS 1.6 调用期求值不缓存；缺席/劣形/抛错 = undefined） */
function agentsRegistryOf(ctx: HostCtxFace): AgentLookupFace | undefined {
  try {
    const viaGet = ctx.get?.('agents')
    return viaGet !== undefined && typeof viaGet.get === 'function'
      ? viaGet
      : undefined
  } catch {
    return undefined
  }
}

/**
 * 专家查询发射面现查缝（experts 事件化——experts 服务键双通道防御读取退役，档案与
 * 清单改经 forge/expert-profile-query / forge/expert-list-query 两个 serial 查询事件）：
 * 发射缝现查收敛 faces.serialEmitFaceOf 单源。缺席/劣形/抛错 = undefined（专家池未装载档
 * 消费侧按各自降级矩阵处理，不静默）。
 * AGENTS 1.6：检测永不缓存，每个消费点调用期求值。
 */
export function expertQueryEmitOf(
  ctx: HostCtxFace,
  diag?: ForgeDiagEmitFace,
): PluginEventEmit | undefined {
  const emit = serialEmitFaceOf(ctx)
  if (emit !== undefined) return emit
  emitForgeDiag(diag, {
    level: 'warn',
    event: 'task-loop-expert-resolver',
    message:
      'ctx.serial 缺席（cordis serial 发射缝不在场）——专家查询事件不可达，专家档案按池未装载降级',
  })
  return undefined
}

/**
 * spec tiers 子集门发射面现查缝（装配真身）：发射缝现查收敛
 * faces.serialEmitFaceOf 单源（cordis serial——异步串行派发取首个非空应答，官方 emit
 * 返回 void 取不到应答，核销 @deepseek-ai/cordis 4.1.0 lib/types/events.d.ts）。
 * 缺席/劣形/抛错 = undefined（调用侧不注入 + warn 留痕，不静默）。
 */
function specTiersEmitOf(
  ctx: HostCtxFace,
  diag: (line: string, level?: 'info' | 'warn' | 'error') => void,
): PluginEventEmit | undefined {
  const emit = serialEmitFaceOf(ctx)
  if (emit !== undefined) return emit
  diag(
    '[task-loop] ctx.serial 缺席（cordis serial 发射缝不在场）——add_tasks 的 specTiersEmit 未注入，spec tiers 子集门降级不拦',
    'warn',
  )
  return undefined
}

/**
 * 全局工具注册名探针缝（—正典配方 = plugin-forge index
 * 同径）：global 单层视图 ∪ 逐 preset acquireScope 租约内 scope 视图并集
 * （含 read 金丝雀 → 可信求交）；agentPresets 经类型化 ctx.get 现查（AGENTS 1.6 不缓存，
 * 官方服务按官方类型消费——AGENTS 1.12），缺席 fail-soft 降级 global 单层。worker/triage 两面共用。
 */
function unionToolNamesProbeOf(
  ctx: HostCtxFace,
): ReturnType<typeof createUnionToolNamesProbe> {
  const toolsSchemasReaderOf = (): ToolsSchemasReader => {
    const schemas = ctx.tools?.schemas
    return (scope?: Parameters<ToolsSchemasReader>[0]) =>
      schemas?.call(ctx.tools, scope)
  }
  const agentPresetsOf = (): AgentPresetsFace | undefined => {
    try {
      const presets: AgentPresetsFace | undefined = ctx.get?.('agentPresets')
      if (
        presets !== undefined &&
        typeof presets.list === 'function' &&
        typeof presets.acquireScope === 'function'
      ) {
        return presets
      }
    } catch {
      // 服务缺席/劣形 = 降级 global 单层（fail-soft）
    }
    return undefined
  }
  return createUnionToolNamesProbe(toolsSchemasReaderOf(), agentPresetsOf)
}

/**
 * worker 路由档案解析缝（生产装配按 faces.resolveWorkerProfile 单源接线：
 * 专家档案经 forge/expert-profile-query 查询事件现查， experts 服务键零读取）——
 * 发射缝缺席 = undefined（core 侧 generic 兜底档）；键不存在/禁用/池未装载 = resolver
 * 三态明确报错上抛（fail-loud——spawnClaimed 折入 spawnFailed 防线 DTO）。
 */
function resolveWorkerProfileOf(
  input: ToolFamilyAssemblyInput,
  diagEmit: ForgeDiagEmitFace | undefined,
): (expertKey?: string) => Promise<WorkerRouteProfile | undefined> {
  return (expertKey?: string) => {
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
}

export function expertCapableOf(tools: readonly string[] | undefined): boolean {
  if (tools === undefined) return false
  const families = new Set(
    tools
      .map((tool) => WORKER_TOOL_NAME_FAMILY[tool])
      .filter((family) => family !== undefined),
  )
  return (
    families.has('shell') && (tools.includes('write') || tools.includes('edit'))
  )
}

function selectFixExpertOf(
  input: ToolFamilyAssemblyInput,
  diagEmit: ForgeDiagEmitFace | undefined,
): NonNullable<LoopDriverDeps['selectFixExpert']> {
  return async ({ expertKey }) => {
    const emit = expertQueryEmitOf(input.ctx, diagEmit)
    if (emit === undefined) {
      emitForgeDiag(diagEmit, {
        level: 'warn',
        event: 'fix-expert-select-degraded',
        message:
          'fix 卡专家选择降级：expert 查询发射缝缺席——能力表过滤不判，fix 卡专家按源键继承旧口径（核销 expert-squad 装配面）',
      })
      return undefined
    }
    const resolver = createExpertProfileResolver({
      emit,
      ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
    })
    if (expertKey !== undefined && expertKey !== '') {
      try {
        const profile = await resolver(expertKey)
        if (profile !== undefined && expertCapableOf(profile.tools)) {
          return expertKey
        }
      } catch {
        void 0 /* 源键档案缺席/禁用 = 不沿用，转能力表选取 */
      }
    }
    const rows = await queryForgeExpertList(emit)
    if (rows !== undefined) {
      for (const row of rows) {
        try {
          const profile = await resolver(row.key)
          if (profile !== undefined && expertCapableOf(profile.tools)) {
            emitForgeDiag(diagEmit, {
              level: 'info',
              event: 'fix-expert-selected',
              message: `fix 卡专家按能力表选取：源键=${
                expertKey ?? '(无)'
              } → ${row.key}（coding-fix 卡须 shell+写能力达标）`,
            })
            return row.key
          }
        } catch {
          continue // 档案缺席/禁用行跳过
        }
      }
    }
    emitForgeDiag(diagEmit, {
      level: 'info',
      event: 'fix-expert-none-capable',
      message: `fix 卡无 shell+写能力达标的专家（源键=${
        expertKey ?? '(无)'
      }）——派发走通用 worker 档（add-fix 不沿用无执行能力的专家）`,
    })
    return undefined
  }
}

function specStatusOfOf(
  input: ToolFamilyAssemblyInput,
  diagEmit: ForgeDiagEmitFace | undefined,
): NonNullable<LoopDriverDeps['specStatusOf']> {
  return async (projectKey, specSlug) => {
    const emit = serialEmitFaceOf(input.ctx)
    if (emit === undefined) {
      emitForgeDiag(diagEmit, {
        level: 'warn',
        event: 'spec-gate-emit-absent',
        message: `spec 前置门降级：ctx.serial 发射缝缺席——spec=${specSlug} 状态不可查，门 fail-soft 放行（核销 serial 装配面）`,
      })
      return undefined
    }
    const cwd = input.services.resolveWsPath(projectKey)
    if (cwd === '') return undefined
    const snapshot = await queryForgeSpecAnchor(emit, { cwd, slug: specSlug })
    return snapshot?.specStatus
  }
}

/**
 * bugs 域服务面现查 + recurrence 两 face 生产接线（
 * 同族）：取法单源 bugs-face.ts（project-ports 查询事件现取），两消费位
 * 同源：bugsPresent（四动词入 allow 的在场裁定）+ recurrenceFaces（/ 台账读面）。
 * 每次调用现查不缓存（AGENTS 1.6）；serial 异步面——await 后再判定；probes 根派生 =
 * <ws>/.forge/probes（目录键 project.probes_dir 同径——forgeDirOfWorkspace 单源 + probes 段）。
 */
function recurrenceFacesOf(
  input: ToolFamilyAssemblyInput,
  diagEmit: ForgeDiagEmitFace | undefined,
): {
  readonly bugsPresent: () => Promise<boolean>
  readonly recurrenceFaces: ReturnType<typeof createRecurrenceFaces>
} {
  const bugsFaceOf = async (): Promise<RecurrenceBugsFace | undefined> => {
    // forgeBugs 属性访问惰性入闭包（cordis inject 门对未声明具名服务属性访问即抛——
    // 装配期急切读取会炸整族装配；闭包内 try/catch 缺席兜底，与 bugs-face 取法同防）
    let forgeBugs: BugsFaceCandidate | undefined
    try {
      forgeBugs = input.ctx.forgeBugs
    } catch {
      forgeBugs = undefined
    }
    const queryPorts = serialEmitFaceOf(input.ctx)
    return resolveBugsFace({
      ...(forgeBugs !== undefined ? { forgeBugs } : {}),
      ...(queryPorts !== undefined ? { queryPorts } : {}),
      ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
    })
  }
  // bug 四动词在场现查缝（同族——装配漏接曾缺陷）：deriveWorkerToolFilter 的
  // bugsPresent 此前从未注入 → 四动词恒被剔除 + warn。缺席 = false（既有降级语义不变）。
  // bugs 面取法改查询事件（serial 异步）——本缝透传异步布尔（DispatchCoreDeps
  // bugsPresent 消费点 await 后再判定）。
  const bugsPresent = async (): Promise<boolean> =>
    (await bugsFaceOf()) !== undefined
  const recurrenceFaces = createRecurrenceFaces({
    bugs: {
      findRecurrenceCandidates: async (projectId, scope) =>
        (await bugsFaceOf())?.findRecurrenceCandidates(projectId, scope) ?? [],
    },
    resolveProjectDir: (projectId) => {
      const dir = input.services.resolveWsPath(projectId)
      return dir === '' ? undefined : dir
    },
    probesDirOf: (ws) => join(forgeDirOfWorkspace(ws), 'probes'),
  })
  return { bugsPresent, recurrenceFaces }
}

/** bugs 面候选（faces.ts HostCtxFace.forgeBugs 同型——bugs-face.ts 单源导出） */
type BugsFaceCandidate = import('./bugs-face.js').BugsFaceCandidate

/**
 * AC7 结算报告回收钩子生产接线（哑钩子收口）：运行时目录 = 容器库目录
 *（containerDirOf(projectKeyOfCwd(workspaceDir))——主检出归拢取法与事件链 sink.resolveDir、
 * worker 锚点节同源单点）+ <slug>/<localId>；specs 卷宗落点 = forgeDirOfWorkspace(ws)/specs/<slug>/issues/<localId>
 *（= <ws>/.forge/specs/<slug>/issues/<localId>——@dsh-forge/lib-path forgeDirOfWorkspace
 *.forge 根单源派生，与 Spec 文档 .forge/specs/{slug}/spec.md 同根；不碰 <slug>/ 下既有
 * spec.md——回收只写 issues/<localId>/ 子目录）。tasksHome 未注入（单装缺省形态，
 * containerDirOf 缺席）= 钩子不装配（机制惰性不判，行为零变化）。
 */
function reportRecoveryOf(
  services: TaskLoopAssembly,
  diagEmit: ForgeDiagEmitFace | undefined,
): SettleReportRecoveryDeps | undefined {
  if (services.containerDirOf === undefined) return undefined
  return createSettleReportRecovery({
    projects: {
      getProject: async (projectId) => {
        // 异步缝在场即优先（生产 forge.projects 接线），缺席退同步缝
        const ws =
          services.resolveWsPathAsync !== undefined
            ? ((await services.resolveWsPathAsync(projectId)) ?? '')
            : services.resolveWsPath(projectId)
        return ws === '' ? null : { wsPath: ws }
      },
      deriveTaskStoreDir: async ({ workspaceDir }) => ({
        // 主检出归拢取法单源（projectKeyOfCwd ≡ 事件链 sink.resolveDir
        // 同一派生；不得绕开归拢直派 worktree 键，worktree 会话下与落盘目录分叉）
        dir: services.containerDirOf!(services.projectKeyOfCwd(workspaceDir)),
      }),
    },
    ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
    // 派生单点 taskLogsDirOf（与 worker 锚点节、事故台账同源三口径）
    taskLogsDir: (containerDir, slug, localId) =>
      taskLogsDirOf(containerDir, slug, localId),
    specsIssuesDir: (ws, slug, localId) =>
      join(forgeDirOfWorkspace(ws), 'specs', slug, 'issues', localId),
  })
}

/**
 * 结算行读缝生产接线（装配漏接家族：driver.ts 声明并透传 settlements，
 * 但生产装配从未赋值 → submit 载荷面整体降级「blocking reason not recorded」/ commitHash
 * 落点核验恒不执行）。settlement-repo lastByTask 末条投影（SettleSettlementsFace 形态，
 * settle.ts 结构兼容注释明示装配侧派生）；evidence_json 畸形负载降级缺席（fail-soft 不炸读面）。
 */
function settlementsFaceOf(
  services: TaskLoopAssembly,
  diagEmit: ForgeDiagEmitFace | undefined,
): { lastByTask: (taskId: string) => LastSettlementView | undefined } {
  return {
    lastByTask: (taskId: string): LastSettlementView | undefined => {
      const rows = createSettlementRepo(services.db.db).listByTask(taskId)
      const last = rows[rows.length - 1]
      if (last === undefined) return undefined
      // evidence_json 畸形/劣形 = 整行载荷面降级（fail-soft 不炸读面，终态判定不受影响）
      const evidence = decodeJson(
        last.evidence_json ?? '',
        SETTLEMENT_EVIDENCE_SCHEMA,
        diagEmit === undefined
          ? undefined
          : (payload) => emitForgeDiag(diagEmit, payload),
        'evidence_json',
      )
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
}

/**
 * forge 告知事件发射缝对（forge/loop-started 与
 * forge/task-settled）：busEmitFaceOf 现查绑定（faces 单源——方法绑定接收者，每次消费点
 * 调用期求值不缓存——AGENTS 1.6）。缺席 = 闭包内零发射（告知事件零循环/结算正确性依赖，
 * 行为零变化）。
 */
function forgeNotifyEmittersOf(input: ToolFamilyAssemblyInput): {
  readonly emitLoopStarted: (payload: LoopStartedPayload) => void
  readonly emitTaskSettled: (payload: TaskSettledPayload) => void
} {
  const emitLoopStarted = (payload: LoopStartedPayload): void => {
    const emit = busEmitFaceOf(input.ctx)
    if (emit !== undefined) emitForgeLoopStarted(emit, payload)
  }
  const emitTaskSettled = (payload: TaskSettledPayload): void => {
    const emit = busEmitFaceOf(input.ctx)
    if (emit !== undefined) emitForgeTaskSettled(emit, payload)
  }
  return { emitLoopStarted, emitTaskSettled }
}

/**
 * 循环内核单装接线（registry 双册单例 = services.registry——懒重建径
 * （default-assembly ensureRebuilt）写等待处理册与工具壳门控/注入消费面必须是同一实例）：
 * narrator（指引读缝装配）、triage
 * （两信号同源 recurrence face）与 createLoopDriver 全量 deps。forgeEvents 在场时逐员包
 * execute 的目录记忆缝不在本段（工具清单阶段）——本段只内核。
 */
function loopKernelOf(deps: {
  readonly services: TaskLoopAssembly
  readonly ctx: HostCtxFace
  readonly registry: LoopAwaitingRegistry
  readonly agentsOf: () => AgentLookupFace | undefined
  readonly spawn: ReturnType<typeof createInProcessDriverSpawn>
  readonly diagEmit: ForgeDiagEmitFace | undefined
  readonly globalToolNames: ReturnType<typeof createUnionToolNamesProbe>
  readonly resolveWorkerProfile: (
    expertKey?: string,
  ) => Promise<WorkerRouteProfile | undefined>
  readonly bugsPresent: () => Promise<boolean>
  readonly findRecurrenceCandidates: ReturnType<
    typeof createRecurrenceFaces
  >['findRecurrenceCandidates']
  readonly modelingReportPresent: ReturnType<
    typeof createRecurrenceFaces
  >['modelingReportPresent']
  readonly reportRecovery?: SettleReportRecoveryDeps
  readonly settlements: {
    lastByTask: (taskId: string) => LastSettlementView | undefined
  }
  readonly emitLoopStarted: (payload: LoopStartedPayload) => void
  readonly emitTaskSettled: (payload: TaskSettledPayload) => void
  readonly specStatusOf?: (
    projectKey: string,
    specSlug: string,
  ) => Promise<SpecStatus | undefined>
  readonly selectFixExpert?: (source: {
    readonly slug: string
    readonly localId: string
    readonly expertKey?: string
  }) => Promise<string | undefined>
  readonly onLoopAbnormalEnd?: LoopDriverDeps['onLoopAbnormalEnd']
}): LoopDriver {
  const { services, ctx, registry, agentsOf, spawn, diagEmit } = deps
  const narrator = createNarrator({
    channel: adaptAgentNarrationChannel(agentsOf, undefined, diagEmit),
    // 投递失败告警缝（failSoftNarrationChannel 吞发送异常时发 forge-narration warn）
    ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
    guidanceOf: (record, phase) =>
      renderLoopGuidance(record as LoopRecord, phase, undefined, diagEmit),
  })
  const triage = createTriageHook({
    tasks: services.tasks,
    spawn,
    globalToolNames: deps.globalToolNames,
    // triage 两信号同源 recurrence face（疑似同族——triage.ts 消费位； 建模在场归 claim 守卫）
    ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
    findRecurrenceCandidates: deps.findRecurrenceCandidates,
  })
  return createLoopDriver({
    registry,
    tasks: services.tasks,
    spawn,
    narrator,
    checkpoints: services.checkpoints,
    // 飞轮指标取数单例（按运行配对新口径——驱动器径与重建径共消费同一 db 句柄）
    flywheelSource: services.flywheelSource,
    triage,
    globalToolNames: deps.globalToolNames,
    resolveWorkerProfile: deps.resolveWorkerProfile,
    bugsPresent: deps.bugsPresent,
    // 循环收口评审指示专家版单选缝：三评审键在场现查；缺席 = subagent 回落措辞。
    // 装配回归锚 tests/assembly/review-experts-wiring.test.ts。
    expertsPresent: () => reviewExpertsPresent(ctx, diagEmit),
    // forge/loop-started 告知事件发射缝（每循环实例
    // 至多一次的标记与发射点在 driver 内，本装配只注入 ctx.emit 能力闭包）
    emitLoopStarted: deps.emitLoopStarted,
    // 复发拦截两 face（生产路径的装配前提——缺席即机制静默关停）
    findRecurrenceCandidates: deps.findRecurrenceCandidates,
    modelingReportPresent: deps.modelingReportPresent,
    ...(deps.specStatusOf !== undefined
      ? { specStatusOf: deps.specStatusOf }
      : {}),
    ...(deps.selectFixExpert !== undefined
      ? { selectFixExpert: deps.selectFixExpert }
      : {}),
    // AC7 结算旁挂回收缝（specs 卷宗落点生产接线——缺席 = 机制惰性不判）
    ...(deps.reportRecovery !== undefined
      ? { reportRecovery: deps.reportRecovery }
      : {}),
    // 结算行读缝（生产接线——settle submit 载荷源：blocked reason/commitHash/
    // files/evidenceDebt 全语义载荷；缺席 = 载荷面降级）
    settlements: deps.settlements,
    // settings 读缝（N1″ 两径同口径——驱动器循环收口写回登记的飞轮阈值与重建径共消费
    // services.settings 同一读面；缺席 = 回落默认 6）
    ...(services.settings !== undefined ? { settings: services.settings } : {}),
    // 事件日志链透传：tasksHome 注入时 forgeEvents（sink）+ containerDirOf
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
    // 诊断。可观测性面自身不可静默漏接——装配回归锚
    // tests/assembly/progress-wiring.test.ts。
    // Root cause：driver 声明并消费 progress append 面，生产装配漏注入装配行即整链静默。
    progress: adaptSessionProgressAppend(agentsOf, diagEmit),
    // 收口复盘事实材料面（机械③指示段「零、事实材料」——运行时目录扫描；缺席 = 材料节缺席）
    ...(services.retroMaterialsOf !== undefined
      ? { retroMaterialsOf: services.retroMaterialsOf }
      : {}),
    ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
    // 异常停链接线（stopChain 统一出口；缺席 = 行为零变化）
    ...(deps.onLoopAbnormalEnd !== undefined
      ? { onLoopAbnormalEnd: deps.onLoopAbnormalEnd }
      : {}),
  })
}

/**
 * 循环收口评审指示的专家在场探测（三评审键逐键 get退役，改 forge/expert-list-query
 * 清单查询：返回清单的键集合包含 LOOP_REVIEW_EXPERT_KEYS 全员 → true）。查询 undefined
 * （池未装载/发射缝缺席）或任一评审键缺席 = false。每次调用现查不缓存（AGENTS 1.6）。
 */
export async function reviewExpertsPresent(
  ctx: HostCtxFace,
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
 * forge/task-settlements-query 与 forge/task-cards-query 监听挂接（
 * spec 经 serial 查询回查 AC 结算聚合，本插件是唯一提供方；spec删除守卫取数）：
 * 经 lib onForge* 类型化挂接（与告知事件 onForge* 同形），随插件卸载自动撤销。监听体不
 * try/catch——抛错按 serial 语义抛给发射方，由 lib queryForgeTaskSettlements 统一捕获降级
 * （undefined = 取数不可用唯一信号）。挂接缝缺席（非 cordis 宿主）= 不挂 + warn 留痕
 * （查询侧按无应答降级）。
 */
function wireTaskQueryListeners(
  input: ToolFamilyAssemblyInput,
  diag: (line: string, level?: 'info' | 'warn' | 'error') => void,
): void {
  const { services } = input
  try {
    const on = input.ctx.on
    if (typeof on === 'function') {
      const onFace: PluginEventOn = (event, handler) => {
        const off = on.call(input.ctx, event, handler)
        return typeof off === 'function' ? () => void off() : () => {}
      }
      onForgeTaskSettlementsQuery(onFace, (q) =>
        services.tasks.matchAcSettlements(
          q.projectKey,
          q.criteria,
          q.containerSlugs,
        ),
      )
      // forge/task-cards-query 监听（spec删除守卫取数——forgeTasks 服务键退役后的
      // 既定查询事件径）：应答 = services.tasks.listTasks 同一 projectKey/slug 口径的
      // 全状态卡行（[] = 零卡合法答复）。随 ctx.on fiber 卸载自动撤销（与上一监听同径）。
      onForgeTaskCardsQuery(onFace, (q) =>
        services.tasks.listTasks({ projectKey: q.projectKey, slug: q.slug }),
      )
    } else {
      diag(
        '[task-loop] ctx.on 缺席（非 cordis 宿主）——forge/task-settlements-query 与 forge/task-cards-query 监听未挂接，查询侧按无应答降级',
        'warn',
      )
    }
  } catch {
    // inject 门拒（名单未声明环境）= 缺席——同径降级
  }
}

/** 单装工具族 14 员定义（add_tasks + 6 任务动词 + requeue_task 修订重排 + review_task_ac 主会话复核 + impl_checkpoint 双员 + dispatch/stop + audit_efficiency） */
function toolDefinitionsOf(deps: {
  readonly services: TaskLoopAssembly
  readonly resolveProjectKey: (exec: TaskToolExecFace) => string
  readonly verbDeps: {
    db: TaskLoopAssembly['db']['db']
    events: TaskLoopAssembly['events']
  }
  readonly loop: {
    driver: LoopDriver
    registry: LoopAwaitingRegistry
    /** 等待处理登记懒重建触发缝（读等待处理册前先触发） */
    ensureAwaitingRebuilt: () => Promise<void>
    events?: NonNullable<TaskLoopAssembly['forgeEvents']>
    containerDirOf?: TaskLoopAssembly['containerDirOf']
    diag?: ForgeDiagEmitFace
  }
  readonly chainGate?: ChainGateFace
  readonly onAnchorCandidate?: (session: ProjectionSession) => void
  readonly specTiersEmit?: PluginEventEmit
  readonly diagEmit: ForgeDiagEmitFace | undefined
  readonly emitTaskSettled: (payload: TaskSettledPayload) => void
  readonly expertQueryEmitOf: () => PluginEventEmit | undefined
  readonly auditReaderOf: () => SessionReaderFace | undefined
}): readonly TaskToolDefinitionFace[] {
  const { services, resolveProjectKey, verbDeps, loop } = deps
  return [
    createAddTasksTool({
      tasks: services.tasks,
      resolveProjectKey,
      expertQueryEmitOf: deps.expertQueryEmitOf,
      ...(deps.specTiersEmit !== undefined
        ? { specTiersEmit: deps.specTiersEmit }
        : {}),
      ...(deps.diagEmit !== undefined ? { diag: deps.diagEmit } : {}),
    }),
    createSubmitTaskTool({
      verbDeps,
      resolveProjectKey,
      emitTaskSettled: deps.emitTaskSettled,
      ...(deps.diagEmit !== undefined ? { diag: deps.diagEmit } : {}),
    }),
    createReviewTaskAcTool({ tasks: services.tasks, resolveProjectKey }),
    createQueryTaskTool({ verbDeps, resolveProjectKey }),
    createUpdateTaskTool({
      verbDeps,
      resolveProjectKey,
      expertQueryEmitOf: deps.expertQueryEmitOf,
    }),
    createListTasksTool({ verbDeps, resolveProjectKey }),
    // 循环清单读缝（registry 双册单例，每次现查；缺席 = loops 恒空零行为变化）
    createTaskStatsTool({
      verbDeps,
      resolveProjectKey,
      registry: loop.registry,
      ensureAwaitingRebuilt: loop.ensureAwaitingRebuilt,
      ...(deps.diagEmit !== undefined ? { diag: deps.diagEmit } : {}),
    }),
    createTransitionTaskTool({ verbDeps, resolveProjectKey, loop }),
    createRequeueTaskTool({ verbDeps, resolveProjectKey, loop }),
    createDispatchTaskTool({
      verbDeps,
      resolveProjectKey,
      loop,
      ...(deps.chainGate !== undefined ? { chainGate: deps.chainGate } : {}),
    }),
    createStopTaskLoopTool({ loop }),
    createRecordImplCheckpointTool({
      checkpoints: services.checkpoints,
      tasks: services.tasks,
      resolveProjectKey,
      ...(deps.onAnchorCandidate !== undefined
        ? { onSessionTouch: deps.onAnchorCandidate }
        : {}),
      ...(deps.diagEmit !== undefined ? { diag: deps.diagEmit } : {}),
    }),
    createQueryImplCheckpointsTool({
      checkpoints: services.checkpoints,
      tasks: services.tasks,
      resolveProjectKey,
    }),
    createAuditEfficiencyTool({
      verbDeps,
      resolveProjectKey,
      readerOf: deps.auditReaderOf,
    }),
  ]
}

/**
 * projectKey 路由缝（cwd → 本地派生；缺席 = typed 拒绝自解释）。
 * worktree 归拢 git 现查版（主根由 git worktree list --porcelain
 * 推导——缝缺席 ≠ 归拢失效）。归拢发生/回退 = 诊断留痕（task-cwd-rollup[-fallback]）。
 */
function projectKeyRouteOf(
  diagEmit: ForgeDiagEmitFace | undefined,
): (exec: TaskToolExecFace) => string {
  return (exec: TaskToolExecFace): string => {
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
}

/** 循环内核装配基建（agents 惰性取面 + spawn + 全局工具名探针——装配期缺席留痕不固化） */
function loopInfraOf(
  input: ToolFamilyAssemblyInput,
  diagEmit: ForgeDiagEmitFace | undefined,
): {
  agentsOf: () => AgentLookupFace | undefined
  spawn: ReturnType<typeof createInProcessDriverSpawn>
  globalToolNames: ReturnType<typeof createUnionToolNamesProbe>
} {
  // agents 注册表惰性取面：每个消费点现查（AGENTS 1.6）。装配期捕成常量会把装配时序上的
  // 缺席固化为永久缺席——消费点现查，到场即恢复。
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
  const spawn = createInProcessDriverSpawn({
    treeGuard: () => defaultWorkerTreeGuard(),
    ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
  })
  return { agentsOf, spawn, globalToolNames: unionToolNamesProbeOf(input.ctx) }
}

/** 工具族 14 员目录记忆缝（forgeEvents 在场时逐员包 execute 执行前 prepare） */
function withForgeEventsPrepare(
  services: TaskLoopAssembly,
  unprepared: readonly TaskToolDefinitionFace[],
): readonly TaskToolDefinitionFace[] {
  const forgeEvents = services.forgeEvents
  if (forgeEvents === undefined) return unprepared
  return unprepared.map((definition) => ({
    ...definition,
    execute: async (
      args: Parameters<TaskToolDefinitionFace['execute']>[0],
      exec: TaskToolExecFace,
    ) => {
      await forgeEvents.prepare(sessionContextOf(exec as ToolExecFace))
      return definition.execute(args, exec)
    },
  }))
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
  // forge 诊断发射面（ctx.emit 能力闭包——缺席 = undefined，消费侧 emitForgeDiag 兜底承担）
  const diagEmit = createDiagEmitter(input.ctx.emit)
  const resolveProjectKey = projectKeyRouteOf(diagEmit)
  const verbDeps = { db: services.db.db, events: services.events }
  const registry: LoopAwaitingRegistry = services.registry
  const { agentsOf, spawn, globalToolNames } = loopInfraOf(input, diagEmit)
  const resolveWorkerProfile = resolveWorkerProfileOf(input, diagEmit)
  const { bugsPresent, recurrenceFaces } = recurrenceFacesOf(input, diagEmit)
  const reportRecovery = reportRecoveryOf(services, diagEmit)
  const settlements = settlementsFaceOf(services, diagEmit)
  const { emitLoopStarted, emitTaskSettled } = forgeNotifyEmittersOf(input)

  // 循环内核驱动器（narrator/triage/driver 单装——依赖按阶段显式传参）
  const driver = loopKernelOf({
    services,
    ctx: input.ctx,
    registry,
    agentsOf,
    spawn,
    diagEmit,
    globalToolNames,
    resolveWorkerProfile,
    bugsPresent,
    findRecurrenceCandidates: recurrenceFaces.findRecurrenceCandidates,
    modelingReportPresent: recurrenceFaces.modelingReportPresent,
    ...(reportRecovery !== undefined ? { reportRecovery } : {}),
    settlements,
    emitLoopStarted,
    emitTaskSettled,
    specStatusOf: specStatusOfOf(input, diagEmit),
    selectFixExpert: selectFixExpertOf(input, diagEmit),
    ...(input.onLoopAbnormalEnd !== undefined
      ? { onLoopAbnormalEnd: input.onLoopAbnormalEnd }
      : {}),
  })

  // forge/task-settlements-query 与 forge/task-cards-query 监听挂接（serial 查询回查）
  wireTaskQueryListeners(input, input.diag)

  // ── 工具族 14 员（add_tasks + 6 任务动词 + requeue_task 修订重排 + review_task_ac 主会话复核 + impl_checkpoint 双员 + dispatch/stop + audit_efficiency）──
  const loop = {
    driver,
    registry,
    ensureAwaitingRebuilt: services.ensureRebuilt,
    ...(services.forgeEvents !== undefined
      ? { events: services.forgeEvents }
      : {}),
    // 认领时点容器目录补记：目录来源缝随 events 同注
    // 缺席 = 零直记零行为变化
    ...(services.forgeEvents !== undefined &&
    services.containerDirOf !== undefined
      ? { containerDirOf: services.containerDirOf }
      : {}),
    // loop-state 事件发射失败 warn 告警缝（认领/确认清除径——缺席 = emitForgeDiag console 兜底）
    ...(diagEmit !== undefined ? { diag: diagEmit } : {}),
  }
  // spec tiers 子集门发射缝（装配 createAddTasksTool 漏传 specTiersEmit
  // 子集门恒降级；cordis serial 异步串行派发取首个非空应答，缺席 = 不注入 + warn 留痕）
  const specTiersEmit = specTiersEmitOf(input.ctx, input.diag)
  const auditSeam = sessionQuerySeamOf(input.ctx) // 装配期持有位；消费点每次调用现查
  const auditReaders = new WeakMap<object, SessionReaderFace>()
  const auditReaderOf = (): SessionReaderFace | undefined => {
    const engine = auditSeam.sessionQueryOf()
    if (engine === undefined) return undefined
    let reader = auditReaders.get(engine)
    if (reader === undefined) {
      reader = sessionReaderOf(engine)
      auditReaders.set(engine, reader)
    }
    return reader
  }
  const unprepared: readonly TaskToolDefinitionFace[] = toolDefinitionsOf({
    services,
    resolveProjectKey,
    verbDeps,
    loop,
    ...(input.chainGate !== undefined ? { chainGate: input.chainGate } : {}),
    ...(input.onAnchorCandidate !== undefined
      ? { onAnchorCandidate: input.onAnchorCandidate }
      : {}),
    ...(specTiersEmit !== undefined ? { specTiersEmit } : {}),
    diagEmit,
    emitTaskSettled,
    expertQueryEmitOf: () => expertQueryEmitOf(input.ctx, diagEmit),
    auditReaderOf,
  })
  const tools = withForgeEventsPrepare(services, unprepared)
  emitForgeDiag(diagEmit, {
    level: 'info',
    event: 'task-loop-tools',
    message: `单装工具族装配完成：${String(tools.length)} 员（add_tasks + 6 任务动词 + requeue_task 修订重排 + review_task_ac 主会话复核 + impl_checkpoint 双员 + dispatch/stop + audit_efficiency）`,
  })
  return {
    tools,
    driver,
    disposeLoop: () => driver.dispose(),
    reportRecovery,
    registry,
  }
}
