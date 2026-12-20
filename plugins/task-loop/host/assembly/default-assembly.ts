// host/assembly · default-assembly.ts——单装缺省装配（零组合器 config 自足）：
// ① db 缺省路径：{home}/forge/db/task-loop/task-loop.db（openDomainDb/domainDbFileName 单源）；
// ② 服务常驻 provider：db 打开即装配 forgeTasks/forgeCheckpoints 两域服务（无缝门控——
// 常驻形态，宿主集成态同源消费）；
// ③ 任务目录缺省约定：home 缺省 = env DSH_HOME（project 插件实况同径；显式 config.home 覆写）；
// ④ forge 事件日志链（{slug}/dispatch.jsonl 派发运营日志落盘）：tasksHome 注入
// （组合器 patch config 下发 {DSH_HOME}/forge/projects）时装配 bus→sink→监听器三件；
// 缺席（单装缺省形态）= 整链零装配零行为变化（AC4 回归锚）。
// home 缺席 / db 打开失败 = 整体降级缺席（返回 undefined——零 provide，fail-soft 诊断留痕不阻载）。
import { mkdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { z } from 'zod'
import {
  FORGE_BASE_DIR_ENTRIES,
  FORGE_DIR_SOURCE_KEYS,
  dirKeyEntryShapeError,
  forgeDirOfWorkspace,
  resolveForgeDirs,
  canonicalizePath,
  resolveProjectKey,
  type ForgeDirDeclaration,
  type ForgeDirs,
} from '@dsh-forge/lib-path'
import {
  FLYWHEEL_REVIEW_WAVE_THRESHOLD_DEFAULT,
  type ForgePluginEvent,
  type ForgeSettingsService,
} from '@dsh-forge/lib-api/dto/forge'
import {
  domainDbFileName,
  openDomainDb,
  type DomainDb,
} from '../db/connection.js'
import {
  createCheckpointsService,
  type CheckpointRow,
  type CheckpointsService,
} from '../domain/checkpoints/service.js'
import { listDistinctProjectKeys } from '../domain/tasks/query.js'
import { decodeJson } from '../domain/tasks/json-decode.js'
import { renderWorkerContext } from '../domain/tasks/worker-context.js'
import { taskLogsDirOf } from '../domain/tasks/task-logs-dir.js'
import { createGateRerunVerifier } from '../tools/gate-rerun.js'
import {
  createTasksService,
  type TasksService,
} from '../domain/tasks/service.js'
import type { TaskCard } from '../domain/tasks/types.js'
import { createForgeEventBus } from '../events/bus.js'
import {
  attachForgeLogListener,
  forgeLogFileOf,
  readForgeEventLog,
} from '../events/log-listener.js'
import { createForgeEventSink, type ForgeEventSink } from '../events/sink.js'
import {
  scanRetroMaterials,
  type RetroMaterials,
} from '../loop/retro-materials.js'
import { flywheelMetricsOf, usedFixRoundsOf } from '../loop/driver.js'
import {
  createFlywheelSource,
  flywheelRunCountsOf,
  pairRunsOf,
  type FlywheelRunCounts,
} from '../loop/flywheel-source.js'
import {
  createLoopRegistry,
  type LoopAwaitingRegistry,
  type LoopBlockedTaskInfo,
  type LoopFlywheelRecord,
  type LoopRecord,
  type LoopRebuildStateSnapshot,
} from '../loop/registry.js'
import type { DiagLevel } from '@dsh-forge/lib-api/diag'
import type { TaskEvents, TasksVerbDeps } from '../domain/tasks/types.js'

export { domainDbFileName }

/** 单装装配 config（全可选——缺省面 = DSH_HOME + 缺省 db 落点 + git 查找降级）。 */
export interface TaskLoopAssemblyConfig {
  /** DSH home（db 缺省落点根；缺席 = env DSH_HOME，双缺 = 降级缺席） */
  readonly home?: string
  /** 库文件覆盖（':memory:' 供测试；缺省 = {home}/forge/db/task-loop/task-loop.db） */
  readonly dbFile?: string
  /** projectKey → 项目检出根（taskDetail git 只读查找 cwd；缺席 = 空串降级——actualFiles 走 payload files 面） */
  readonly resolveWsPath?: (projectKey: string) => string
  /**
   * projectKey → 项目工作区根（异步缝——生产装配接线：host/index.ts 经
   * forge/project-ports-query 查询现取 'forge.projects' 端口 getProject.wsPath（五缝
   *退役），项目未注册/查询无应答 = undefined）。在场即优先于
   * 同步 resolveWsPath 消费（worker 锚点节 forgeDir 派生 + 结算回收钩子 getProject）；
   * 缺席 = 同步缝形态兼容不变。
   */
  readonly resolveWsPathAsync?: (
    projectKey: string,
  ) => Promise<string | undefined>
  /**
   * 任务目录派生根（组合器 patch config 下发 {DSH_HOME}/forge/projects，
   * 对齐「以 slug 为单位管理运行产物」）：forge 事件日志链装配门——
   * 在场（非空白）= bus→sink→监听器三件装配 + {slug}/dispatch.jsonl 落盘启用；
   * 缺席（单装缺省形态）= 整链零装配，行为零变化。容器目录 =
   * 单源派生：{tasksHome}/{projectKey}——projectKey 由 lib/path resolveProjectKey 按主检出
   * 归拢（与注册表 project.runtime_dir 对同一注入事实解析出同一路径，插件不复制派生算法）。
   */
  readonly tasksHome?: string
  /**
   * resolveProjectKey 注册表查询缝（cwd → 该项目主工作区行；缺席 = git 现查归拢——
   * lib/path 单源兜底）。生产接线归 project 插件项目注册表，task-loop 零依赖声明不 import。
   */
  readonly registryQuery?: (cwd: string) => string | undefined
  /**
   * dirKeys 声明表快照闭包（§5.3——唯一数据源；缺省 = 零声明，锚点节规格段降级省略）。
   */
  readonly declarationsOf?: () => readonly ForgeDirDeclaration[]
  /**
   * 专家档案取用面（worker persona 专家人格段缺席曾缺陷）：claim 期经
   * resolveExpertProfile(taskType, expertKey) 取档案合成人格段「你是<title>」；缺席 =
   * persona 仅程序段形态兼容（service.ts 同语义注记）。装配单源 = faces.createExpertProfileResolver
   * （tool-family.ts resolveWorkerProfile 同源——同一 resolver 两链消费：工具白名单链
   * 早已接线，persona 链此前漏接）。experts 服务缺席（单装无 expert-squad）= 不注入。
   */
  readonly resolveExpertProfile?: TasksVerbDeps['resolveExpertProfile']
  /**
   * worker 任务目录锚点节渲染（claim 期 persona 尾部追加——spec/docs 路径锚，S2a）。
   * 缺席 = persona 零追加。单源 = lib-path deriveTaskStoreDir + taskDocRelPath。
   */
  readonly resolveWorkerContext?: TasksVerbDeps['resolveWorkerContext']
  /**
   * 循环登记表注入缝（重建径的写入目标）：生产装配由
   * 插件装配面传入循环内核共用单例；缺席 = 装配自建（经 TaskLoopAssembly.registry
   * 暴露）。注入点即组合根——正式装配路径零测试配置切换。
   */
  readonly registry?: LoopAwaitingRegistry
  /**
   * settings 读缝（重建径飞轮阈值 flywheel.reviewWaveThreshold 现读——重启重建的越阈判定
   * 与驱动器径同源同口径；缺席/读故障 = 默认值 6）。
   */
  readonly settings?: Pick<ForgeSettingsService, 'get'>
  /**
   * retro-done 写点编排判定钩子（checkpoints service 通报注穿）：
   * host/index.ts 装配闭包组装 createRetroDoneJudge 传入；缺席 = 零通报（行为零变化）。
   */
  readonly onRetroDone?: (row: CheckpointRow) => void
  /**
   * 重建径异常停链通报（重启不可续跑的停链）：
   * timeout/halt 终态登记重建为等待处理登记时通报（suspend/finish-all 不接线——挂起
   * 不算结束、编排结束推导不写事件）；host/index.ts 装配闭包组装 headOnly stopChain
   * 传入（该容器是当前链头且链 open 才写 stopped，reason=restart-unresumable）；
   * 缺席 = 零通报（行为零变化）。
   */
  readonly onRebuildAbnormalEnd?: (info: {
    readonly slug: string
    readonly projectKey: string
    readonly ownerSessionId: string
  }) => void
}

export type AssemblyDiag = (line: string, level?: DiagLevel) => void

/** worker 规格目录锚点取用的目录键（归 plugins/spec 声明——未装载即缺席，不自拼路径） */
const SPEC_DIR_KEY = 'spec.dir'

/** 运行时事实键集（lib/path 单源——依赖闭包计算的「非目录键」判据） */
const RUNTIME_SOURCE_KEYS: ReadonlySet<string> = new Set(FORGE_DIR_SOURCE_KEYS)

/**
 * 规格目录注册表解析缝（task-loop 不再自行拼接规格路径）：
 * dirKeys 声明表快照闭包（唯一数据源——反射枚举缺省源已拆除）现取第三方
 * 声明，只取目标键 spec.dir 及其依赖闭包内的条目，与 lib/path 基座键合并后经
 * resolveForgeDirs 解析。
 * 声明缺席/声明拉取失败/目标键未声明/解析报错（缺依赖/撞名等）= undefined——锚点节规格段
 * 降级省略，其余锚不变（fail-soft 不阻载）。逐条形状校验 = lib/path dirKeyEntryShapeError
 * 单源（与 project 侧同一套）：坏形状跳过 + warn 诊断，forge.* 保留名拒绝。
 * 声明按声明方逐条收集（不并入单一对象静默后到者胜），撞名由注册表报错
 * 点名两方 + warn 诊断降级。
 */
function resolveSpecDirViaRegistry(input: {
  /** dirKeys 声明表快照闭包（唯一数据源——每消费点现取，AGENTS 1.6 零缓存） */
  readonly declarations?: () => readonly ForgeDirDeclaration[]
  readonly dshHome: string
  readonly workspaceRoot: string
  readonly slug: string
  readonly diag?: AssemblyDiag
}): string | undefined {
  /** 单条目录键条目（lib/path ForgeDirs 值域——声明合并后的键类型面） */
  type DirKeyEntry = ForgeDirs[keyof ForgeDirs]
  /** 目录键条目集（Partial<ForgeDirs> 的键控写面——Object.entries 迭代键为 string，写回经同值域 Record 视图） */
  const asEntries = (
    entries: Partial<ForgeDirs>,
  ): Record<string, DirKeyEntry | undefined> => entries
  const declarations: ForgeDirDeclaration[] = []
  try {
    // 唯一数据源 = 注入的声明表快照闭包（数据源；dirKeys.* 反射枚举缺省源已拆除——
    // 零声明 = 空集即规格段省略）。
    // 逐条形状校验（project 侧同源单份——lib/path dirKeyEntryShapeError）：
    // 坏形状跳过 + warn 诊断；forge.* 保留名拒绝（本体权威 = lib-path）。
    // 按声明方保留来源（不并入单一对象静默后到者胜）；零产出行留痕
    // （顺带）。撞名由 resolveForgeDirs 注册表报错点名两个声明方（下方 catch warn）。
    for (const row of input.declarations?.() ?? []) {
      const entries: Partial<ForgeDirs> = {}
      for (const [key, entry] of Object.entries(row.entries)) {
        const shapeError = dirKeyEntryShapeError(key, entry)
        if (shapeError !== undefined || entry === undefined) {
          input.diag?.(
            `[task-loop] dirKeys 声明降级：${row.source} 条目 malformed 跳过（${shapeError}）`,
            'warn',
          )
          continue
        }
        asEntries(entries)[key] = entry
      }
      if (Object.keys(entries).length > 0)
        declarations.push({ source: row.source, entries })
      else {
        input.diag?.(
          `[task-loop] dirKeys 声明零产出：${row.source} 无一条可用条目（取值非对象/malformed/保留名）`,
          'warn',
        )
      }
    }
    // 目标键及其依赖闭包（目录键依赖逐层纳入；运行时事实 dshHome/projectRoot/workspaceRoot
    // 由 sources 注入，不在声明集内）——声明集只收闭包内的条目：其它插件的键依赖不在
    // 闭包内的键（如 task_loop.* 依赖 project.runtime_dir）时不被牵连报「依赖缺席」。
    const needed = new Set<string>([SPEC_DIR_KEY])
    for (const key of needed) {
      const hit = declarations.find((d) => key in d.entries)
      const deps =
        hit !== undefined ? (asEntries(hit.entries)[key]?.deps ?? []) : []
      for (const dep of deps) {
        if (
          typeof dep === 'string' &&
          !(RUNTIME_SOURCE_KEYS as ReadonlySet<string>).has(dep)
        )
          needed.add(dep)
      }
    }
    // 闭包内条目按声明方原样保留（同名键不去重——撞名由 resolveForgeDirs 报错点名两方）
    const closure: ForgeDirDeclaration[] = []
    for (const declaration of declarations) {
      const entries: Partial<ForgeDirs> = {}
      for (const [key, entry] of Object.entries(declaration.entries)) {
        if (needed.has(key) && entry !== undefined)
          asEntries(entries)[key] = entry
      }
      if (Object.keys(entries).length > 0)
        closure.push({ source: declaration.source, entries })
    }
    if (!declarations.some((d) => SPEC_DIR_KEY in d.entries)) {
      // spec 插件未装载/未声明 = 规格目录键缺席（未装载即缺席——不自拼路径）
      input.diag?.(
        `[task-loop] 目录键 ${SPEC_DIR_KEY} 未被任何声明方提供（spec 插件未装载？）——锚点节规格段省略`,
        'warn',
      )
      return undefined
    }
    let resolved: Record<string, string>
    try {
      resolved = resolveForgeDirs(
        [{ source: 'forge.base', entries: FORGE_BASE_DIR_ENTRIES }, ...closure],
        {
          dshHome: input.dshHome,
          projectRoot: input.workspaceRoot,
          workspaceRoot: input.workspaceRoot,
        },
        { slug: input.slug },
      )
    } catch (cause) {
      // 撞名/成环/缺依赖报错不静默（撞名消息点名两个声明方，Spec §2.2 同口径）
      const message = cause instanceof Error ? cause.message : String(cause)
      input.diag?.(`[task-loop] dirKeys 声明解析降级：${message}`, 'warn')
      return undefined
    }
    return resolved[SPEC_DIR_KEY]
  } catch (cause) {
    // 外层拉取缝异常不静默（对齐 project 侧——诊断留痕后降级）
    const message = cause instanceof Error ? cause.message : String(cause)
    input.diag?.(`[task-loop] dirKeys 声明拉取缝异常降级：${message}`, 'warn')
    return undefined
  }
}

/**
 * worker 任务目录锚点节缺省真身（供给端收口）：此前 resolveWorkerContext
 * 从未在生产装配注入，worker 简报恒无任务目录锚点段、{task_loop.task_dir} 占位符无值，
 * worker 自行猜测落点（<ws>/.forge/task-logs/ 等漂移拼写）→ 回收钩子恒 runtime dir absent。
 * 缺省真身 = containerDirOf 单源容器目录 → taskLogsDirOf 派生任务日志目录（与回收钩子
 * taskLogsDir 注入、forgeResolvePath(taskLogs) 同源三口径）+ 开工前 mkdirRecursive（fail-soft
 * warn 留痕——目录在场，worker 不自建）+ renderWorkerContext 锚点节。规格目录 = 注册表
 * spec.dir 解析（resolveSpecDirViaRegistry——§2.3，不再自行拼接）。config.resolveWorkerContext
 * 显式注入时优先（组合器覆写单装缺省）。tasksHome 缺席（containerDirOf 缺席）= undefined，
 * persona 零追加形态兼容不变。
 */
export function createDefaultResolveWorkerContext(deps: {
  readonly containerDirOf: (projectKey: string) => string
  readonly resolveWsPath: (projectKey: string) => string
  readonly resolveWsPathAsync?: (
    projectKey: string,
  ) => Promise<string | undefined>
  /** dirKeys 声明表快照闭包（唯一数据源——反射枚举缺省源已拆除） */
  readonly declarationsOf?: () => readonly ForgeDirDeclaration[]
  readonly dshHome?: string
  readonly diag?: AssemblyDiag
}): NonNullable<TasksVerbDeps['resolveWorkerContext']> {
  return async (projectKey, source, localId) => {
    const containerDir = deps.containerDirOf(projectKey)
    const taskLogsDir = taskLogsDirOf(containerDir, source.slug, localId)
    try {
      mkdirSync(taskLogsDir, { recursive: true })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      deps.diag?.(
        `[task-loop] 任务日志目录创建失败（fail-soft 不阻载）：${taskLogsDir}——${message}`,
        'warn',
      )
    }
    // ws 根解析：异步缝在场即优先（生产 project-ports 查询接线——五缝
    //退役后经 forge/project-ports-query 现取），缺席退同步缝
    const ws =
      deps.resolveWsPathAsync !== undefined
        ? ((await deps.resolveWsPathAsync(projectKey)) ?? '')
        : deps.resolveWsPath(projectKey)
    const specDir =
      ws === ''
        ? undefined
        : resolveSpecDirViaRegistry({
            declarations: deps.declarationsOf,
            dshHome: deps.dshHome ?? '',
            workspaceRoot: ws,
            slug: source.slug,
            ...(deps.diag !== undefined ? { diag: deps.diag } : {}),
          })
    return renderWorkerContext({
      forgeDir: ws === '' ? '' : forgeDirOfWorkspace(ws),
      containerDir,
      localId,
      source,
      ...(specDir !== undefined ? { specDir } : {}),
    })
  }
}

/** 任务域写后事件发射器（装配单例——写动词闭包尾部 emitTasksChanged；订阅面留给 events sink/UI follow）。 */
export function createTaskEvents(): TaskEvents & {
  onTasksChanged(listener: (projectKey: string) => void): () => void
} {
  const listeners = new Set<(projectKey: string) => void>()
  return {
    emitTasksChanged(projectKey: string): void {
      for (const listener of listeners) {
        try {
          listener(projectKey)
        } catch {
          // 订阅方异常隔离（events/bus.ts 同纪律）——发射永不拖垮写动词闭包
        }
      }
    },
    onTasksChanged(listener: (projectKey: string) => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/** 单装缺省装配产物（两域服务常驻 + 库句柄生命周期）。 */
export interface TaskLoopAssembly {
  readonly db: DomainDb
  readonly tasks: TasksService
  readonly checkpoints: CheckpointsService
  /**
   * 飞轮指标取数单例（按运行配对的投影查询 + dispatch.jsonl 挂起事件计数——驱动器径与
   * 重建径共消费同一 db 句柄；driver deps 注入行即装配点）。
   */
  readonly flywheelSource: ReturnType<typeof createFlywheelSource>
  readonly events: ReturnType<typeof createTaskEvents>
  /**
   * projectKey → 项目工作区根（装配期定稿的 resolveWsPath——config 注入或空串缺省）。
   * 暴露给装配面：recurrence faces 的卷宗探测（建模报告在场判定）需要项目根解析，
   * 与 git 查找同源同值。
   */
  readonly resolveWsPath: (projectKey: string) => string
  /** projectKey → 项目工作区根（异步缝——生产接线；缺席 = 未接线形态）。 */
  readonly resolveWsPathAsync?: (
    projectKey: string,
  ) => Promise<string | undefined>
  /**
   * forge 事件发射器（tasksHome 注入时装配，emit 直通 bus；监听器唯一写者
   * 落盘 {slug}/dispatch.jsonl）。缺席 = 事件链零装配（单装缺省形态，行为零变化）。
   */
  readonly forgeEvents?: ForgeEventSink
  /**
   * projectKey → 容器库目录（循环启动时点直记 sink 记忆的解析缝：
   * 循环径不经 tool 执行点，prepare 的 cwd 缝不可达）。与 forgeEvents 同门装配/缺席。
   */
  readonly containerDirOf?: (projectKey: string) => string
  /**
   * 收口复盘事实材料面（循环收口指示段「零、事实材料」数据源）：运行时目录 =
   * {containerDirOf(projectKey)}/{slug}（与 task_loop.runtime_dir 同径——派生单点 taskLogsDirOf
   * 的上级），规格目录经注册表 spec.dir 解析（resolveSpecDirViaRegistry——未声明/读失败 =
   * 卷宗与规格正本不列）；读盘扫描归 loop/retro-materials.ts。与 containerDirOf 同门装配/缺席。
   */
  readonly retroMaterialsOf?: (
    projectKey: string,
    slug: string,
  ) => Promise<RetroMaterials | undefined>
  /**
   * 会话 cwd → 主检出归拢 projectKey（projectKeyOfCwd 单源：
   * 事件链 sink.resolveDir 与结算回收钩子 deriveTaskStoreDir 共消费同一归拢取法——bug
   * 钩子不得绕开归拢直派 worktree 键。会话目录缺席 = fail-loud 拒解析）。
   */
  readonly projectKeyOfCwd: (workspaceDir: string) => string
  /**
   * 循环登记表（双册单例——活循环册 + 等待处理册）：驱动器/工具壳消费活循环册；
   * 等待处理的登记由懒重建径（ensureRebuilt——首次消费时点）写回等待处理册。
   */
  readonly registry: LoopAwaitingRegistry
  /**
   * settings 读缝（config 注入透传——重建径与驱动器径 flywheel.reviewWaveThreshold 共消费，
   * N1″ 两径同口径；缺席 = 两径各自回落默认 6）。
   */
  readonly settings?: Pick<ForgeSettingsService, 'get'>
  /** 启动对账（reconcileInterrupted 全域——fail-soft 降级不阻载，诊断留痕）。 */
  readonly reconcile: () => Promise<void>
  /** 等待处理登记懒重建（启动期零重建）：幂等 memoized，首调扫描重建入册。
   *  消费点 = 等待处理册读数方（dispatch_task / stop_task_loop / task_stats）读前 await。 */
  readonly ensureRebuilt: () => Promise<void>
  /** 库句柄关闭（插件 disposer 透传）。 */
  readonly dispose: () => void
}

/** db 打开（dbFile 消费点规范化——':memory:' 哨兵直通；打开失败 = error 留痕 + undefined 降级） */
function openDomainDbOrUndefined(
  home: string,
  config: TaskLoopAssemblyConfig,
  diag?: AssemblyDiag,
): DomainDb | undefined {
  try {
    const dbFile =
      config.dbFile === undefined || config.dbFile === ':memory:'
        ? config.dbFile
        : canonicalizePath(config.dbFile)
    return openDomainDb(home, dbFile !== undefined ? { file: dbFile } : {})
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    diag?.(
      `[task-loop] task-loop.db 打开失败——域服务降级缺席（fail-soft 不阻载）：${message}`,
      'error',
    )
    return undefined
  }
}

/** 容器目录派生缝（{tasksHome}/{projectKey}） */
function containerDirDefaultOfOf(
  tasksHome: string | undefined,
): ((projectKey: string) => string) | undefined {
  return tasksHome === undefined
    ? undefined
    : (projectKey: string): string => {
        const home2 = tasksHome.replace(/[\\/]+$/, '')
        const sep = tasksHome.includes('\\') ? '\\' : '/'
        return `${home2}${sep}${projectKey}`
      }
}

/** 主检出归拢缝（§2.6）：cwd → resolveProjectKey 归拢主检出派生 projectKey；目录缺席 = fail-loud 拒解析 */
function projectKeyOfCwdOf(
  config: TaskLoopAssemblyConfig,
): (workspaceDir: string) => string {
  return (workspaceDir: string): string => {
    if (workspaceDir.trim() === '') {
      throw new Error(
        'project.runtime_dir 拒绝解析：会话目录缺席——缺少项目主检出，无法派生归属键',
      )
    }
    return resolveProjectKey(workspaceDir, {
      registryQuery: config.registryQuery ?? (() => undefined),
    }).key
  }
}

/** 两域服务常驻构建（tasks/checkpoints + 飞轮取数单例——装配闭包单点构造） */
function createResidentServices(
  db: DomainDb,
  config: TaskLoopAssemblyConfig,
  resolveWsPath: (projectKey: string) => string,
  containerDirDefaultOf: ((projectKey: string) => string) | undefined,
  injectedDshHome: string,
  diag?: AssemblyDiag,
): {
  events: ReturnType<typeof createTaskEvents>
  tasks: TasksService
  checkpoints: CheckpointsService
  flywheelSource: ReturnType<typeof createFlywheelSource>
} {
  const events = createTaskEvents()
  const tasks = createTasksService({
    db: db.db,
    events,
    resolveWsPath,
    // 检出根异步缝透传（欠账声明门读盘锚；生产真身 = index.ts 的 resolveWsPathAsyncOf(ctx)）
    ...(config.resolveWsPathAsync !== undefined
      ? { resolveWsPathAsync: config.resolveWsPathAsync }
      : {}),
    ...(config.resolveExpertProfile !== undefined
      ? { resolveExpertProfile: config.resolveExpertProfile }
      : {}),
    // 结算质量门复跑核验缝（缺口五——声明 gate.test=true 时循环侧定向复跑不可伪造）
    verifyGateClaim: createGateRerunVerifier({
      resolveCheckoutRoot: async (projectKey: string) =>
        (await config.resolveWsPathAsync?.(projectKey)) ??
        (resolveWsPath(projectKey) || undefined),
      onDiag: diag === undefined ? undefined : (payload) => diag(`[gate-rerun] ${payload.message}`, payload.level),
    }),
    // worker 任务目录锚点节（缺省真身接线；显式注入优先）
    ...(config.resolveWorkerContext !== undefined
      ? { resolveWorkerContext: config.resolveWorkerContext }
      : containerDirDefaultOf !== undefined
        ? {
            resolveWorkerContext: createDefaultResolveWorkerContext({
              containerDirOf: containerDirDefaultOf,
              resolveWsPath,
              ...(config.resolveWsPathAsync !== undefined
                ? { resolveWsPathAsync: config.resolveWsPathAsync }
                : {}),
              ...(config.declarationsOf !== undefined
                ? { declarationsOf: config.declarationsOf }
                : {}),
              dshHome: injectedDshHome,
              diag,
            }),
          }
        : {}),
  })
  const checkpoints = createCheckpointsService({
    db: db.db,
    events,
    // retro-done 写点编排判定通报（判定本体在 schedule/chain.ts）
    ...(config.onRetroDone !== undefined
      ? { onCheckpointAppended: config.onRetroDone }
      : {}),
  })
  // 飞轮指标取数单例（驱动器径与重建径共消费——装配闭包单点构造，零重复语句）
  return {
    events,
    tasks,
    checkpoints,
    flywheelSource: createFlywheelSource(db.db),
  }
}

/** forge 事件日志链三件装配（tasksHome 在场门——bus→sink→监听器单例；缺席 = 整链零装配） */
function forgeEventsChainOf(
  tasksHome: string | undefined,
  containerDirDefaultOf: ((projectKey: string) => string) | undefined,
  projectKeyOfCwd: (workspaceDir: string) => string,
  diag?: AssemblyDiag,
): {
  forgeEvents?: ForgeEventSink
  detachLogListener?: () => void
} {
  if (tasksHome === undefined || containerDirDefaultOf === undefined) return {}
  const bus = createForgeEventBus()
  const sink = createForgeEventSink({
    bus,
    // 会话 cwd → 主检出归拢键 → 容器目录（§2.6 同一 projectKey 派生；解析异常 = fail-soft）
    resolveDir: async (workspaceDir) =>
      containerDirDefaultOf(projectKeyOfCwd(workspaceDir)),
  })
  const detachLogListener = attachForgeLogListener(bus, {
    resolveContainerDir: (event) => sink.dirOf(event.sessionId),
    ...(diag !== undefined ? { diag } : {}), // 目录解析不出/loop-state 落盘失败告警
  })
  diag?.(
    '[task-loop] forge 事件日志链装配（tasksHome 注入）——{slug}/dispatch.jsonl 落盘启用',
    'info',
  )
  return { forgeEvents: sink, detachLogListener }
}

/** 收口复盘事实材料面（与 containerDirOf 同门）：运行时目录 + 规格目录 → 读盘扫描 */
function retroMaterialsFaceOf(
  config: TaskLoopAssemblyConfig,
  containerDirDefaultOf: (projectKey: string) => string,
  resolveWsPath: (projectKey: string) => string,
  injectedDshHome: string,
  diag?: AssemblyDiag,
): TaskLoopAssembly['retroMaterialsOf'] {
  return async (projectKey: string, slug: string): Promise<RetroMaterials> => {
    // ws 根解析：异步缝在场即优先（生产 project-ports 查询接线），缺席退同步缝——worker 锚点节同口径
    const ws =
      config.resolveWsPathAsync !== undefined
        ? ((await config.resolveWsPathAsync(projectKey)) ?? '')
        : resolveWsPath(projectKey)
    const specDir =
      ws === ''
        ? undefined
        : resolveSpecDirViaRegistry({
            declarations: config.declarationsOf,
            dshHome: injectedDshHome,
            workspaceRoot: ws,
            slug,
            ...(diag !== undefined ? { diag } : {}),
          })
    return scanRetroMaterials({
      runtimeDir: join(containerDirDefaultOf(projectKey), slug),
      slug,
      ...(specDir !== undefined ? { specDir } : {}),
      ...(ws === '' ? {} : { workspaceRoot: ws }),
    })
  }
}

/**
 * 单装缺省装配（index.ts 装配本体单点）：db 打开 + 两域服务常驻构建 + 启动对账接线。
 * home 缺席（DSH_HOME 未设且无 config.home）或 db 打开失败 → undefined（零 provide 降级）。
 */
export function assembleTaskLoopServices(
  config: TaskLoopAssemblyConfig = {},
  diag?: AssemblyDiag,
): TaskLoopAssembly | undefined {
  const home = resolveTaskLoopHome(config)
  if (home === undefined) {
    diag?.(
      '[task-loop] 缺省装配缺席：home 未注入（config.home / env DSH_HOME 双缺）——域服务零 provide（降级不阻载）',
      'warn',
    )
    return undefined
  }
  // 注入侧单点规范化：经注册表/规格目录缝注入的 dshHome
  // 用真实路径拼写；db 打开路径维持 resolveTaskLoopHome 原值不变（本任务只收注入面）。
  const injectedDshHome = canonicalizePath(home)
  const db = openDomainDbOrUndefined(home, config, diag)
  if (db === undefined) return undefined
  const resolveWsPath = config.resolveWsPath ?? ((): string => '')
  // tasksHome 在场（非空白）= 事件日志链落盘闭环；消费点规范化。
  const tasksHome =
    typeof config.tasksHome === 'string' && config.tasksHome.trim() !== ''
      ? canonicalizePath(config.tasksHome)
      : undefined
  const containerDirDefaultOf = containerDirDefaultOfOf(tasksHome)
  const projectKeyOfCwd = projectKeyOfCwdOf(config)
  const { events, tasks, checkpoints, flywheelSource } = createResidentServices(
    db,
    config,
    resolveWsPath,
    containerDirDefaultOf,
    injectedDshHome,
    diag,
  )
  const { forgeEvents, detachLogListener } = forgeEventsChainOf(
    tasksHome,
    containerDirDefaultOf,
    projectKeyOfCwd,
    diag,
  )
  const retroMaterialsOf =
    containerDirDefaultOf !== undefined
      ? retroMaterialsFaceOf(
          config,
          containerDirDefaultOf,
          resolveWsPath,
          injectedDshHome,
          diag,
        )
      : undefined
  // 循环登记表（双册单例——注入缝在场即取用，缺席自建；重建径写等待处理册的目标）
  const registry = config.registry ?? createLoopRegistry()
  const rebuildAwaiting = createAwaitingRebuild({
    db,
    tasks,
    checkpoints,
    registry,
    flywheelSource,
    ...(containerDirDefaultOf !== undefined
      ? { containerDirOf: containerDirDefaultOf }
      : {}),
    ...(forgeEvents !== undefined ? { forgeEvents } : {}),
    ...(config.settings !== undefined ? { settings: config.settings } : {}),
    ...(config.onRebuildAbnormalEnd !== undefined
      ? { onRebuildAbnormalEnd: config.onRebuildAbnormalEnd }
      : {}),
    ...(diag !== undefined ? { diag } : {}),
  })
  return {
    db,
    tasks,
    checkpoints,
    flywheelSource,
    events,
    resolveWsPath,
    ...(config.resolveWsPathAsync !== undefined
      ? { resolveWsPathAsync: config.resolveWsPathAsync }
      : {}),
    ...(config.settings !== undefined ? { settings: config.settings } : {}),
    ...(forgeEvents !== undefined ? { forgeEvents } : {}),
    ...(containerDirDefaultOf !== undefined
      ? { containerDirOf: containerDirDefaultOf }
      : {}),
    ...(retroMaterialsOf !== undefined ? { retroMaterialsOf } : {}),
    projectKeyOfCwd,
    registry,
    reconcile: reconcileOf(db, tasks, diag),
    ensureRebuilt: memoizedAwaitingRebuild(rebuildAwaiting, diag),
    dispose(): void {
      detachLogListener?.()
      db.db.close()
    },
  }
}

/** 启动对账（reconcileInterrupted 全域；重建登记已拆出为懒径 ensureRebuilt） */
function reconcileOf(
  db: DomainDb,
  tasks: TasksService,
  diag?: AssemblyDiag,
): () => Promise<void> {
  return async (): Promise<void> => {
    for (const projectKey of listDistinctProjectKeys(db.db)) {
      const result = await tasks.reconcileInterrupted({
        projectKey,
        registryEmpty: true,
      })
      if (result.reconciled.length > 0) {
        diag?.(
          `[task-loop] 启动对账：project ${projectKey} 收敛 ${result.reconciled.length} 条中断任务`,
          'info',
        )
      }
    }
  }
}

/** 懒重建 memoized 包装：首调执行、在途共享、成功后零操作；只缓存成功——失败置回待重建落诊断，下次读前重试，不永久复用 rejected promise。 */
export function memoizedAwaitingRebuild(
  rebuildAwaiting: () => Promise<void>,
  diag?: AssemblyDiag,
): () => Promise<void> {
  let done: Promise<void> | undefined
  return (): Promise<void> => {
    done ??= (async (): Promise<void> => {
      try {
        await rebuildAwaiting()
      } catch (cause) {
        done = undefined
        diag?.(
          `[task-loop] 等待处理登记懒重建失败（下次读前重试）——${cause instanceof Error ? cause.message : String(cause)}`,
          'error',
        )
        throw cause
      }
    })()
    return done
  }
}

/** 任务目录缺省约定单源：显式 config.home > env DSH_HOME（project 实况同径；双缺 = undefined）。链后规范化：最终值收敛真实路径——入口拼写（junction/subst）与真实路径同径。 */
export function resolveTaskLoopHome(
  config: Pick<TaskLoopAssemblyConfig, 'home'>,
): string | undefined {
  const raw = config.home ?? process.env.DSH_HOME
  return raw === undefined ? undefined : canonicalizePath(raw)
}

// ─────────────────────────── 重启重建等待处理的登记 ───────────────────────────

/** loop-state 事件行窄读（dispatch.jsonl payload——重建读面只取词表字段） */
interface LoopStateEventRow {
  readonly ts: number
  readonly state: LoopRebuildStateSnapshot
  readonly ownerSessionId: string
  readonly takeoverSessions: readonly string[]
}

/** 重建径收录的等待处理族 verb（写入时点表——startup/stop/无事件不重建，类型面即文档） */
const REBUILD_VERBS: ReadonlySet<string> = new Set([
  'suspend',
  'finish-all',
  'timeout',
  'halt',
])

/** 事件行 → loop-state 窄读（判别联合 type 收窄后任一 verb 皆收——排除判定归扫描截断点） */
function loopStateRowOf(
  event: ForgePluginEvent,
): LoopStateEventRow | undefined {
  if (event.type !== 'loop-state') return undefined
  const payload = event.payload
  const verb = typeof payload.verb === 'string' ? payload.verb : ''
  if (verb === '') return undefined
  if (
    typeof payload.scenario !== 'string' ||
    typeof payload.ownerSessionId !== 'string' ||
    payload.ownerSessionId === ''
  ) {
    return undefined
  }
  const takeover = Array.isArray(payload.takeoverSessions)
    ? payload.takeoverSessions.filter(
        (s): s is string => typeof s === 'string' && s !== '',
      )
    : []
  return {
    ts: typeof event.ts === 'number' ? event.ts : 0,
    state: {
      verb: verb as LoopRebuildStateSnapshot['verb'],
      scenario: payload.scenario,
      status: typeof payload.status === 'string' ? payload.status : '',
    },
    ownerSessionId: payload.ownerSessionId,
    takeoverSessions: takeover,
  }
}

/** 逐容器任务枚举（task_tasks 的 project_key × slug 去重——重建扫描面单源查询） */
function listDistinctContainers(
  db: DomainDb,
): readonly { readonly projectKey: string; readonly slug: string }[] {
  return db.db
    .prepare<[], { project_key: string; slug: string }>(
      `SELECT DISTINCT project_key, slug FROM task_tasks ORDER BY project_key, slug`,
    )
    .all()
    .map((row) => ({ projectKey: row.project_key, slug: row.slug }))
}

/** 循环来源的已挂起任务键集（'slug/localId'——最新 claim 行 loop_sourced=1 判据，reconcile.ts 同谓词单源口径） */
function leftoverSuspendedKeysOf(
  db: DomainDb,
  projectKey: string,
  slug: string,
): readonly string[] {
  return db.db
    .prepare<[string, string], { task_key: string }>(
      `SELECT t.slug || '/' || t.local_id AS task_key
         FROM task_tasks t
         WHERE t.project_key = ? AND t.slug = ? AND t.task_status = 'suspended'
           AND (SELECT r.loop_sourced FROM task_records r
                WHERE r.task_id = t.id AND r.verb = 'claim'
                ORDER BY r.created_at DESC, r.id DESC LIMIT 1) = 1
         ORDER BY t.created_at, t.id`,
    )
    .all(projectKey, slug)
    .map((row) => row.task_key)
}

/** blocked 结算 evidence 窄读形（reason 可选——blockedSettlementOf 单键投影）。 */
const BLOCKED_REASON_SCHEMA = z.object({ reason: z.string().optional() })

/** 最新 blocked 结算窄读（reason = evidence_json.reason；commitHash = commit_hash） */
function blockedSettlementOf(
  db: DomainDb,
  taskId: string,
): { readonly reason?: string; readonly commitHash?: string } {
  const row = db.db
    .prepare<
      [string],
      { commit_hash: string | null; evidence_json: string | null }
    >(
      `SELECT commit_hash, evidence_json FROM task_settlements
       WHERE task_id = ? AND result = 'blocked'
       ORDER BY created_at DESC, seq DESC LIMIT 1`,
    )
    .get(taskId)
  if (row === undefined) return {}
  let reason: string | undefined
  if (row.evidence_json !== null) {
    const evidence = decodeJson(
      row.evidence_json,
      BLOCKED_REASON_SCHEMA,
      undefined,
      'evidence_json',
    )
    if (evidence?.reason !== undefined && evidence.reason !== '')
      reason = evidence.reason
  }
  const commitHash =
    row.commit_hash !== null && row.commit_hash !== ''
      ? row.commit_hash
      : undefined
  return {
    ...(reason !== undefined ? { reason } : {}),
    ...(commitHash !== undefined ? { commitHash } : {}),
  }
}

/** fix 链深度（沿 sourceTask 链上溯计数——driver fixChainOf 同口径的容器内本地版） */
function fixChainDepthOf(
  cards: readonly TaskCard[],
  task: TaskCard,
): number | undefined {
  const byKey = new Map(
    cards.map((c) => [`${c.slug}/${c.localId}`, c] as const),
  )
  let depth = 0
  let ref: TaskCard | undefined = task
  while (ref !== undefined) {
    depth += 1
    ref =
      ref.sourceTask === undefined
        ? undefined
        : byKey.get(`${ref.sourceTask.slug}/${ref.sourceTask.localId}`)
  }
  return depth === 0 ? undefined : depth
}

/** verb → 终态标记（loopEnd——S5/S6 专用体判读；suspend 无终态标记，走挂起投影渲染 S3） */
const LOOP_END_BY_VERB: Readonly<
  Record<Exclude<LoopRebuildStateSnapshot['verb'], 'suspend'>, string>
> = {
  'finish-all': 'finished-all',
  timeout: 'timeout',
  halt: 'halted',
}

/** 重建步骤依赖（装配闭包投影——库与运行时目录的现算面全部经注入收敛） */
interface AwaitingRebuildDeps {
  readonly db: DomainDb
  readonly tasks: TasksService
  readonly checkpoints: CheckpointsService
  /** 飞轮指标取数单例（装配闭包构造——按运行配对投影查询 + dispatch.jsonl 挂起计数） */
  readonly flywheelSource: ReturnType<typeof createFlywheelSource>
  readonly registry: LoopAwaitingRegistry
  readonly containerDirOf?: (projectKey: string) => string
  /** 会话 → 容器目录记忆缝（重建时为发起与接管会话补记——认领/渲染径的落盘前提） */
  readonly forgeEvents?: ForgeEventSink
  /** settings 读缝（重建径飞轮阈值 flywheel.reviewWaveThreshold 现读——缺席/读故障 = 默认值 6） */
  readonly settings?: Pick<ForgeSettingsService, 'get'>
  /** 重建径异常停链通报缝（§6 接线点③——timeout/halt 重建时上抛装配闭包 stopChain） */
  readonly onRebuildAbnormalEnd?: (info: {
    readonly slug: string
    readonly projectKey: string
    readonly ownerSessionId: string
  }) => void
  readonly diag?: AssemblyDiag
}

/**
 * loop-rebuild 状态日志发射（启动重建逐容器一条，经事件
 * 总线由 dispatch.jsonl 唯一写者落盘；三类状态日志事件不产生诊断日志——发射失败 fail-soft
 * 静默）。发起会话缺席（空串）或发射缝缺席 = 跳过；发射前直记会话容器目录（写者归属
 * 判定的落盘前提，幂等不覆写）。
 */
function emitLoopRebuildLog(
  sink: ForgeEventSink | undefined,
  slug: string,
  ownerSessionId: string,
  containerDir: string,
  state: {
    readonly verb: string
    readonly scenario: string
    readonly rebuilt: boolean
  },
): void {
  if (sink === undefined || slug === '' || ownerSessionId === '') return
  try {
    sink.remember(ownerSessionId, containerDir)
    sink.emit({
      ts: Date.now(),
      sessionId: ownerSessionId,
      slug,
      type: 'loop-rebuild',
      payload: { ...state, contextSlug: slug },
    } as ForgePluginEvent)
  } catch {
    // fail-soft——状态日志失败径零诊断（发射链断不外溢）
  }
}

/**
 * 等待处理登记懒重建（首次消费时点执行，启动期零重建）：
 * 逐容器（task_tasks 去重枚举）读 dispatch.jsonl 取最后一条 loop-state——
 * · finish-all/timeout/halt/suspend：重建为等待处理的登记，发起会话与接管集取自事件；
 * 计数（taskStats）、阻塞信息（blocked 结算行 + 任务目录派生）与飞轮指标
 * （flywheelMetricsOf/usedFixRoundsOf）现算一次写入，之后渲染不再查库；
 * · suspend：重建为挂起投影（suspended.deadlock——按 S3 渲染），scenario 沿用原值；
 * · 容器内循环来源的已挂起任务不论 verb 一律入 rebuild.leftoverSuspended（循环级「遗留」行）；
 * · startup/stop/无事件：不重建。
 * 多条登记按事件时间先后排序入册；全径 fail-soft——单容器失败 warn 留痕不阻载。
 * loop-rebuild 状态日志逐容器一条（发射缝在场即发；不产生诊断日志）。
 */
/** 候选登记行（容器 + 事件时间 + 容器目录——入册排序键） */
interface RebuildCandidate {
  readonly record: LoopRecord
  readonly ts: number
  readonly containerDir: string
}

/** 逐容器扫描候选：读 dispatch.jsonl 末条 loop-state → 可重建容器组装登记记录 */
async function collectRebuildCandidates(
  deps: AwaitingRebuildDeps,
  containerDirOf: (projectKey: string) => string,
): Promise<RebuildCandidate[]> {
  const candidates: RebuildCandidate[] = []
  for (const container of listDistinctContainers(deps.db)) {
    try {
      const containerDir = containerDirOf(container.projectKey)
      const events = readForgeEventLog(
        forgeLogFileOf(containerDir, container.slug),
      )
      let last: LoopStateEventRow | undefined
      for (let i = events.length - 1; i >= 0; i -= 1) {
        const row = loopStateRowOf(events[i]!)
        if (row !== undefined) {
          // 截断在最后一条 loop-state（不论 verb）——startup/stop 遮蔽更早的可重建 verb
          // 时不回捞（AC1：末条 verb 为 startup/stop 或无该事件的容器不重建）
          last = row
          break
        }
      }
      if (last === undefined || !REBUILD_VERBS.has(last.state.verb)) {
        // loop-rebuild 状态日志（逐容器一条——不可重建容器也记：verb/scenario 取最后一条
        // loop-state，rebuilt=false；无 loop-state 事件或发起会话缺席 = 信封 sessionId
        // 不可填，跳过 fail-soft、零诊断）。先直记容器目录再发——写者归属判定的落盘前提。
        emitLoopRebuildLog(
          deps.forgeEvents,
          container.slug,
          last?.ownerSessionId ?? '',
          containerDir,
          {
            verb: last?.state.verb ?? '',
            scenario: last?.state.scenario ?? '',
            rebuilt: false,
          },
        )
        continue // startup/stop/无事件——不重建，无告警（常态面）
      }
      emitLoopRebuildLog(
        deps.forgeEvents,
        container.slug,
        last.ownerSessionId,
        containerDir,
        {
          verb: last.state.verb,
          scenario: last.state.scenario,
          rebuilt: true,
        },
      )
      const record = await buildRebuiltRecord({
        db: deps.db,
        tasks: deps.tasks,
        checkpoints: deps.checkpoints,
        flywheelSource: deps.flywheelSource,
        projectKey: container.projectKey,
        slug: container.slug,
        containerDir,
        last,
        ...(deps.settings !== undefined ? { settings: deps.settings } : {}),
        ...(deps.diag !== undefined ? { diag: deps.diag } : {}),
      })
      candidates.push({ record, ts: last.ts, containerDir })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      deps.diag?.(
        `[task-loop] 重建降级：容器 ${container.slug}（${container.projectKey}）——${message}`,
        'warn',
      )
    }
  }
  return candidates
}

/** 候选按事件时间先后入册（Map 保序——逐条渲染序与 spec 排序口径同源）+ 容器目录补记 + 异常停链通报 */
function awaitRebuildCandidates(
  deps: AwaitingRebuildDeps,
  candidates: RebuildCandidate[],
): void {
  for (const candidate of [...candidates].sort((a, b) => a.ts - b.ts)) {
    deps.registry.awaitHandling(candidate.record)
    // 补记容器目录（发起 + 接管集——写者归属判定的落盘前提）
    deps.forgeEvents?.remember(
      candidate.record.ownerSessionId,
      candidate.containerDir,
    )
    for (const sessionId of candidate.record.takeoverSessions) {
      deps.forgeEvents?.remember(sessionId, candidate.containerDir)
    }
    // 重建径异常停链通报（restart-unresumable）：
    // timeout/halt 终态登记重建为等待处理登记时上抛装配闭包 stopChain（suspend 挂起
    // 不算结束、finish-all 编排结束推导——两者不接线）。fire-and-forget，通报抛错
    // fail-soft warn 留痕不阻载重建。
    const rebuiltVerb = candidate.record.rebuild?.lastLoopState.verb
    if (
      deps.onRebuildAbnormalEnd !== undefined &&
      (rebuiltVerb === 'timeout' || rebuiltVerb === 'halt')
    ) {
      try {
        deps.onRebuildAbnormalEnd({
          slug: candidate.record.source.slug,
          projectKey: candidate.record.projectId,
          ownerSessionId: candidate.record.ownerSessionId,
        })
      } catch (cause) {
        deps.diag?.(
          `[task-loop] 重建径异常停链通报失败（fail-soft）：容器 ${candidate.record.source.slug}——${cause instanceof Error ? cause.message : String(cause)}`,
          'warn',
        )
      }
    }
    deps.diag?.(
      `[task-loop] 重建等待处理登记：容器 ${candidate.record.source.slug}（verb=${candidate.record.rebuild?.lastLoopState.verb ?? ''}）`,
      'info',
    )
  }
}

function createAwaitingRebuild(deps: AwaitingRebuildDeps): () => Promise<void> {
  return async (): Promise<void> => {
    const containerDirOf = deps.containerDirOf
    if (containerDirOf === undefined) {
      deps.diag?.(
        '[task-loop] 重建缺席：tasksHome 未注入（容器目录解析缝缺席）——dispatch.jsonl 读面不可达',
        'info',
      )
      return
    }
    awaitRebuildCandidates(
      deps,
      await collectRebuildCandidates(deps, containerDirOf),
    )
  }
}

/** 单容器重建记录组装（现算三件套——计数/阻塞信息/飞轮，一次写齐） */
async function buildRebuiltRecord(input: {
  readonly db: DomainDb
  readonly tasks: TasksService
  readonly checkpoints: CheckpointsService
  /** 飞轮指标取数单例（按运行配对投影查询 + dispatch.jsonl 挂起计数） */
  readonly flywheelSource: ReturnType<typeof createFlywheelSource>
  readonly projectKey: string
  readonly slug: string
  readonly containerDir: string
  readonly last: LoopStateEventRow
  /** settings 读缝（重建径飞轮阈值现读——缺席/读故障 = 默认值 6） */
  readonly settings?: Pick<ForgeSettingsService, 'get'>
  readonly diag?: AssemblyDiag
}): Promise<LoopRecord> {
  const { projectKey, slug, last } = input
  const [stats, cards] = await Promise.all([
    input.tasks.taskStats({ projectKey, slug }),
    input.tasks.listTasks({ projectKey, slug }),
  ])
  const blockedCards = cards.filter((card) => card.taskStatus === 'blocked')
  const blockedInfo: LoopBlockedTaskInfo[] = blockedCards.map((card) => {
    const taskDir = taskLogsDirOf(input.containerDir, slug, card.localId)
    const settlement = blockedSettlementOf(input.db, card.taskId)
    const fixRound = fixChainDepthOf(cards, card)
    return {
      taskKey: `${card.slug}/${card.localId}`,
      title: card.title,
      ...(card.expert !== undefined && card.expert !== ''
        ? { expert: card.expert }
        : {}),
      ...(settlement.reason !== undefined ? { reason: settlement.reason } : {}),
      ...(settlement.commitHash !== undefined
        ? { commitHash: settlement.commitHash }
        : {}),
      resumeDoc: join(taskDir, 'resume.md'),
      incidentDir: join(taskDir, '_incident'),
      ...(fixRound !== undefined ? { fixRound } : {}),
    }
  })
  // 飞轮指标（阈值读 settings flywheel.reviewWaveThreshold 当前值，缺席回落默认 6；
  // passRate/reworkRatio/waveCount = flywheelSource 按运行配对新口径，fix 密度沿快照帧，
  // 已用修复轮次 = usedFixRoundsOf 检查点口径不变）
  const checkpointRows = await input.checkpoints.listCheckpoints({
    projectKey,
    slug,
  })
  let threshold = FLYWHEEL_REVIEW_WAVE_THRESHOLD_DEFAULT
  try {
    const settings = await input.settings?.get()
    threshold =
      settings?.flywheel?.reviewWaveThreshold ??
      FLYWHEEL_REVIEW_WAVE_THRESHOLD_DEFAULT
  } catch {
    // 读故障回落默认值（阈值判定不阻载）
  }
  const flywheel = rebuiltFlywheelOf(
    input.flywheelSource,
    input.containerDir,
    projectKey,
    slug,
    checkpointRows,
    threshold,
    input.diag,
  )
  const leftover = leftoverSuspendedKeysOf(input.db, projectKey, slug)
  return {
    id: randomUUID(),
    source: { slug },
    ownerSessionId: last.ownerSessionId,
    projectId: projectKey,
    // 运行时目录（重启重建写点：{containerDir}/{slug} 与
    // task_loop.runtime_dir 同径，与启动径 driver.start 同一登记单源）
    runtimeDir: join(input.containerDir, slug),
    takeoverSessions: new Set(last.takeoverSessions),
    progress: {
      completed: stats.byStatus.completed,
      pending: stats.byStatus.pending,
      blocked: stats.byStatus.blocked,
    },
    ...(blockedInfo.length > 0 ? { blockedInfo } : {}),
    flywheel,
    ...(last.state.verb === 'suspend'
      ? {
          suspended: {
            escalation: {
              kind: 'deadlock',
              ownerSessionId: last.ownerSessionId,
              source: { slug },
              blockedItems: blockedCards.map((card) => ({
                taskKey: `${card.slug}/${card.localId}`,
                note: card.title,
              })),
            },
            since: last.ts,
          },
        }
      : {
          loopEnd:
            LOOP_END_BY_VERB[
              last.state.verb as Exclude<
                LoopRebuildStateSnapshot['verb'],
                'suspend'
              >
            ],
        }),
    rebuild: {
      lastLoopState: last.state,
      ts: last.ts,
      ...(leftover.length > 0 ? { leftoverSuspended: leftover } : {}),
    },
  }
}

/**
 * 重建径飞轮登记行（驱动器径 flywheelRecordOf 同口径——flywheelSource 按运行配对取数 +
 * 快照帧 fix 密度 + usedRounds 检查点口径）。取数抛错 = 零值计数回落 fail-soft（与阈值
 * 回落同级降级——登记行恒在，指标如实按零值口径写入），warn 留痕。
 */
function rebuiltFlywheelOf(
  source: ReturnType<typeof createFlywheelSource>,
  containerDir: string,
  projectKey: string,
  slug: string,
  checkpointRows: readonly CheckpointRow[],
  threshold: number,
  diag?: AssemblyDiag,
): LoopFlywheelRecord {
  // fix 密度快照帧（merged 缺席回落 first-pass-complete——快照口径不变）
  const frame =
    checkpointRows.find((r) => r.mark === 'merged') ??
    checkpointRows.find((r) => r.mark === 'first-pass-complete')
  const compute = (
    counts: FlywheelRunCounts,
    suspendCount: number,
  ): LoopFlywheelRecord => {
    const m = flywheelMetricsOf(
      { counts, suspendCount, ...(frame !== undefined ? { frame } : {}) },
      threshold,
    )
    return {
      passRate: m.passRate,
      reworkRatio: m.reworkRatio,
      waveCount: m.waveCount,
      fixDensity: m.fixDensity,
      threshold,
      overThreshold: m.overThreshold,
      usedRounds: usedFixRoundsOf(checkpointRows),
    }
  }
  try {
    const runs = pairRunsOf(source.recordRows(projectKey, slug))
    const counts = flywheelRunCountsOf({
      settlements: source.settlementRows(projectKey, slug),
      runs,
    })
    const suspendCount = source.suspendEventCount({
      containerDir,
      slug,
      diag: (line) => diag?.(line, 'warn'),
    })
    return compute(counts, suspendCount)
  } catch (cause) {
    diag?.(
      `[task-loop] 重建径飞轮取数失败（零值回落 fail-soft）: ${slug}: ${cause instanceof Error ? cause.message : String(cause)}`,
      'warn',
    )
    return compute(
      { settledCount: 0, firstPassCount: 0, reworkMs: 0, totalMs: 0 },
      0,
    )
  }
}
