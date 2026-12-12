// @dsh-forge/expert-squad —— host 入口（Node，cordis loader 装载面）。
// 装配缝（本文件只做 wiring，功能面各居其模块——plugin-portability 装配缝归属插件域）：
//   ① ctx.storage 自有 domain → ExpertSquadState（启停状态持久层，§13 D4）；
//   ② ctx.connection.fetch 六条精确路由（list/get/update/enable/disable/run-state，
//      §6 D4；run-state = 面板运行状态读口，bug 767e7580）；
//   ③ ExpertsRegistry（三层 root：project=请求 workspace 向上解析 project root，
//      无 .git 祖先时以 workspace 本身为 project root——临时工作区等非 git 目录同径
//      可用；user/plugin 层按 scan 模块正门解析）+ 服务键 experts provide
//      （ctx.experts 正门，bug 7b1c9ed4）；
//   ④ tool 面（fix-10）：registerExpertTools（recruit/update/rename + enable/disable
//      + list_experts/list_tools/list_skills）+ registerDelegateExpertTool
//      经官方 ctx.tools.register 正门接线（D1 注册面零改动）。工具面全组合可见可用
//      （全局单实例注册即全局继承——HR preset 无专行，守卫微件态已撤销）。
// expertSquadPlugin 装配段按职责拆模块私有工厂（dir-keys 声明 / 事件面 / registry 族 /
// 路由族 / provide / tool 面）——wiring 次序保持装配语义不变：同步段事件监听先于首个
// await，fs/observed 通道与路由注册在 storage 就绪之后。

import { join, resolve, sep } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import type { SubagentRunEndInfo } from '@deepseek-ai/dsh-subagent'
import type { ToolsService } from '@deepseek-ai/dsh-tools'
import type { Context, Volatile } from '@deepseek-ai/cordis'
import type { HostConnectionHandle } from '@deepseek-ai/dsh-client-connection'
import type { ForgeDirs } from '@dsh-forge/lib-path'
import Schema from '@deepseek-ai/schemastery'
import { errMessage } from '@dsh-forge/lib-util'
import { parseExpertFile } from './store/frontmatter.js'
import {
  ExpertsRegistry,
  ExpertNotFoundError,
  ExpertDisabledError,
  type DiagEmit,
  type ExpertAgentOptionsConfig,
  type ExpertConfigEntry,
  type ExpertsConfigFace,
  type ExpertsService,
  type ExpertEntry,
} from './registry.js'
import {
  registerExpertSquadRoutes,
  type DelegateAssemblyState,
} from './routes.js'
import { ExpertSquadState, expertSquadStateDomainSpec } from './state.js'
import { ExpertPresetSync } from './preset-rows.js'
import { applyExpertToolWhitelist } from './tool-whitelist.js'
import {
  EXCLUDED_EXPERT_TOOL_NAMES,
  EXPERTS_SERVICE_KEY,
} from '@dsh-forge/lib-api/expert-squad'
import {
  createKnownToolsProbe,
  registerExpertTools,
  serializeExpertMd,
  unionSkillsCatalog,
  unionToolsCatalog,
  type ToolsSchemasReader,
} from './tools.js'
import {
  ExpertRunPanelState,
  observeSubagentEnd,
  registerDelegateExpertTool,
  type ChildSessionStoreFace,
  type SubagentEventsFace,
  type SubagentsStartFace,
} from './dispatch/dispatch.js'
import {
  INSTANCE_ID_PLUGIN_FALLBACK,
  resolveCwdProjectExpertsRoot,
  resolvePluginExpertsRoot,
  resolveProjectRootFor,
  resolveUserExpertsRoot,
  type ExpertRoot,
} from './store/scan.js'
import { registerCommanderSection } from './prompt/commander.js'
import {
  ExpertWatchManager,
  makeFsObservedInvalidator,
  type FsObservedTarget,
  type FsObservedValue,
} from './store/watch.js'

/** 包名（实例 ID 前缀——本包 experts/ 随包档案的实例 ID = `@dsh-forge/expert-squad#键`）。 */
const EXPERT_SQUAD_PACKAGE_NAME = '@dsh-forge/expert-squad' as const

// ---------------------------------------------------------------------------
// 目录键声明登记（forge-dirs-unification 3.4 / M2 dirKeys 握手事件）：启动时经
// forge/dir-keys-declared 广播声明（declarer = 本包包名），挂 forge/dir-keys-request
// 补发监听，卸载函数真实执行时广播 forge/dir-keys-withdrawn（消费方 project/task-loop
// 在声明表内维护）。条目形状受 satisfies Partial<ForgeDirs> 编译期受检，成员键与
// host/forge-dirs.d.ts 声明合并逐一相同。声明失败零生效零抛 + warn 留痕。
// ---------------------------------------------------------------------------

/** expert_squad.experts 条目：用户层专家目录（{forge.home}/experts）。 */
export const EXPERT_SQUAD_DIR_ENTRIES = {
  'expert_squad.experts': {
    description:
      '用户层专家目录（{forge.home}/experts——recruit_expert target=user 落点）',
    deps: ['forge.home'],
    resolve: (deps: Record<string, string>): string =>
      join(deps['forge.home']!, 'experts'),
  },
} as const satisfies Partial<ForgeDirs>

/** 目录键声明方标识（dir-keys-declared 载荷 declarer 实参——本包包名）。 */
export const DIR_KEYS_DECLARER = EXPERT_SQUAD_PACKAGE_NAME

/**
 * 目录键声明段诊断措辞（lib 单点帮助函数诊断缝——诊断 event 名归本插件，
 * bug cbf848a4 收敛后逐条保留）。撤回广播抛错沿用既有静默隔离（卸载收口不外抛）。
 */
function expertSquadDirKeysDiag(
  line: DirKeysHandshakeDiagLine,
  diag: DiagEmit,
): void {
  switch (line.kind) {
    case 'declared':
      diag(
        'info',
        'expert-squad-dirkeys-declare',
        `目录键声明广播完成（${line.phase}）：expert_squad.experts（登记归消费方声明表）`,
      )
      break
    case 'emit-absent':
      diag(
        'warn',
        'expert-squad-dirkeys-declare-absent',
        'ctx.emit absent——expert_squad.experts 声明广播未发出（forge_dirs 目录键零贡献，fail-soft 不阻载）',
      )
      break
    case 'declare-fail':
      diag(
        'warn',
        'expert-squad-dirkeys-declare-fail',
        `目录键声明广播失败（声明零生效零抛，不阻载）：${String(line.cause)}`,
      )
      break
    case 'on-absent':
      diag(
        'warn',
        'expert-squad-dirkeys-request-listener-absent',
        'ctx.on absent——dir-keys-request 补发监听未挂接（消费方后装场景零收敛）',
      )
      break
    case 'withdraw-fail':
      // 撤回广播抛错隔离——卸载收口不外抛（消费方表内残留由重载收敛）
      break
  }
}

// ---------------------------------------------------------------------------
// cordis Config 二字段（proposal expert-squad-default-routing 承载裁决）：
// defaultAgentOptions / experts（实例 ID 键控，条目 agentOptions/tools/skills/disabled）。
// 均 `.volatile()`——存储与持久化归官方（活动 profile 的 Cordis patch，经 dsh-settings
// 写径）；插件收到 volatile 引用，取用时 `.get()` 现读快照（热刷新零接线生效）。
// ---------------------------------------------------------------------------

const reasoningSchema = Schema.union([
  Schema.const('low'),
  Schema.const('medium'),
  Schema.const('high'),
])

// 显式注解（TS2742 声明发射收口）：Schema.dict 推断类型引用 cosmokit Dict，声明发射
// 不可移植——以官方 Schemastery 宽型注解收口（泛型位走官方默认值，Config 静态位消费，
// 运行期校验不受影响）。
const expertSquadConfig: Schemastery = Schema.object({
  /** 全局默认 Agent 选项（优先级链 ③ 基座；各字段可缺省 = 该层不生效） */
  defaultAgentOptions: Schema.object({
    provider: Schema.string(),
    model: Schema.string(),
    reasoning: reasoningSchema,
  }).volatile(),
  /** 单专家配置映射（键 = 专家实例 ID；各字段可缺省，空壳条目等价无配置） */
  experts: Schema.dict(
    Schema.object({
      agentOptions: Schema.object({
        provider: Schema.string(),
        model: Schema.string(),
        reasoning: reasoningSchema,
      }),
      tools: Schema.array(Schema.string()),
      skills: Schema.array(Schema.string()),
      disabled: Schema.boolean(),
    }),
  ).volatile(),
})

import { assertInstallMutex } from '@dsh-forge/lib-util/install-mutex'
import {
  answerForgePluginPresenceQueries,
  declareDirKeysHandshake,
  emitForgeExpertRootsRequest,
  forgePresenceProbeOf,
  onForgeExpertListQuery,
  onForgeExpertProfileQuery,
  onForgeExpertRootDeclared,
  type DirKeysHandshakeDiagLine,
  type ExpertProfileMiss,
  type PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import type { ExpertProfile } from '@dsh-forge/lib-api/expert-squad'

/** 插件收到的 volatile 配置引用形状（与 expertSquadConfig 输出对齐；官方 Volatile 协议）。 */
interface ExpertSquadPluginConfig {
  defaultAgentOptions?: Volatile<ExpertAgentOptionsConfig>
  experts?: Volatile<Readonly<Record<string, ExpertConfigEntry>>>
  /** INV-3 组合装载标记（forge patch 成员行下发 comboMark: true——solo patch 行越装缺此键）。 */
  comboMark?: boolean
}

/** Context 同形扩充（AGENTS 1.5）：dshHomePath 官方登记在未安装的 dsh-app-boot、
 *  fs/observed 在未安装的 dsh-fs——以消费切片同形扩充；其余由官方包自身承担。 */
declare module '@deepseek-ai/cordis' {
  interface Context {
    /** 官方 dshHomePath 服务（@deepseek-ai/dsh-home-paths 函数签名同形）。 */
    dshHomePath?: typeof import('@deepseek-ai/dsh-home-paths').dshHomePath
  }
  interface Events {
    /** fs/observed 三参事件窄面（官方 dsh-fs 事件域——observation 本插件不消费）。 */
    'fs/observed': (
      target: FsObservedTarget,
      observation: FsObservedValue,
      actor: FsObservedValue,
    ) => void
  }
}

/** dsh tools 服务消费窄面（Pick 自官方 ToolRuntime）。全仓联合编译下 dsh-tools 按
 *  peer 组合分裂多实例——取法走 get 的 string 键重载 + 本面注解，零跨实例类型耦合。 */
type ExpertSquadToolsFace = Pick<ToolsService, 'register' | 'schemas'>

/** 三层 root（D3/D4 + 本裁决：无 worktree 层——project 层锚项目根）：fetch 路由的
 *  workspace 参数 = 面板当前选中工作区（可为链接 worktree）；project 层经
 *  resolveProjectRootFor 解析回项目根（worktree 的 `.git` 文件 → 主检出），档案
 *  落主检出不随 worktree 生灭；user 层 = userRoot 现查（dshHomePath 消费点现查，
 *  AGENTS 1.6——闭包由装配传入）。 */
function expertRootsFor(
  workspace: string,
  userRoot: () => string,
): ExpertRoot[] {
  const projectRoot = resolveProjectRootFor(workspace)
  return [
    { origin: 'project', dir: join(projectRoot, '.dsh', 'experts') },
    { origin: 'user', dir: userRoot() },
    {
      origin: 'plugin',
      dir: resolvePluginExpertsRoot(),
      pluginName: EXPERT_SQUAD_PACKAGE_NAME,
    },
  ]
}

/**
 * cwd 兜底锚（bug a7bdf03f）：打包/无会话环境下 process.cwd() 可能解析到应用安装
 * 目录（非项目根）——直挂 project 层会让 watcher 锚定应用目录并爬升监听 Chromium
 * data（EBUSY 风暴）。cwd 形态走 resolveCwdProjectExpertsRoot 合理性校验（判据
 * 留档：.git 项目根可解析 + 排除 node_modules 特征段），非法则不产生 project 层
 * root（user/plugin 层照常）；注册工作区锚（fetch 路由显式 workspace 参数，D4
 * 钉死为注册项目根）不经此校验，维持直挂语义。
 */
function cwdExpertRoots(userRoot: () => string): ExpertRoot[] {
  const projectDir = resolveCwdProjectExpertsRoot(process.cwd())
  return [
    ...(projectDir !== null
      ? [{ origin: 'project' as const, dir: projectDir }]
      : []),
    { origin: 'user', dir: userRoot() },
    {
      origin: 'plugin',
      dir: resolvePluginExpertsRoot(),
      pluginName: EXPERT_SQUAD_PACKAGE_NAME,
    },
  ]
}

/** ExpertEntry → 线上档案投影（lib 单源 ExpertProfile——查询应答不透出 origin/state 面）。 */
function expertProfileOf(entry: ExpertEntry): ExpertProfile {
  return {
    name: entry.name,
    title: entry.title,
    description: entry.description,
    personaMd: entry.personaMd,
    tools: entry.tools,
    skills: entry.skills,
    ...(entry.model !== undefined ? { model: entry.model } : {}),
    ...(entry.provider !== undefined ? { provider: entry.provider } : {}),
    ...(entry.reasoning !== undefined ? { reasoning: entry.reasoning } : {}),
  }
}

/** forge 事件族挂接桥：官方 ctx.on 键位收窄 keyof Events——经 EventsService.on 的
 *  string 键重载落到同一事件总线；宿主形状缺席 = undefined。 */
function forgeEventOn(ctx: Context): PluginEventOn | undefined {
  const on = ctx.events?.on.bind(ctx.events)
  return typeof on === 'function' ? on : undefined
}

// ---------------------------------------------------------------------------
// 装配段工厂（expertSquadPlugin 分段——wiring 次序在 expertSquadPlugin 内保持装配语义）
// ---------------------------------------------------------------------------

/** 诊断发射面（AGENTS §7）：官方 diag/log 事件域（订阅侧零改动）；事件总线缺席
 *  → console 兜底（诊断不静默吞掉）。 */
function createDiag(ctx: Context): DiagEmit {
  return (level, event, message) => {
    if (typeof ctx.emit === 'function') {
      ctx.emit('diag/log', { level, process: 'main', event, message })
    } else if (level === 'error') {
      console.error(`[expert-squad][${event}] ${message}`)
    } else {
      console.warn(`[expert-squad][${event}] ${message}`)
    }
  }
}

/** 插件 Config 二字段现读面（volatile 引用 .get() 现读快照——registry 每次取用现取）。 */
function expertsConfigFaceOf(
  config?: ExpertSquadPluginConfig,
): ExpertsConfigFace {
  return {
    defaultAgentOptions: () => config?.defaultAgentOptions?.get(),
    // volatile 快照（深 readonly）→ 结构等值面（readonly 数组位拷贝在 registry 叠加点承担）
    experts: () =>
      config?.experts?.get() as
        | Readonly<Record<string, ExpertConfigEntry>>
        | undefined,
  }
}

/** 共享内置层 root 登记面（声明事件 + experts.registerRoot 同一登记点）：幂等键 =
 *  插件名 + 归一化目录；registry 取用与换代触发晚绑定（监听注册先于 registry 构建）。 */
interface DeclaredRootRegistry {
  readonly sharedExtraRoots: ExpertRoot[]
  registerDeclaredRoot(pluginName: string, dir: string): boolean
  registryForRef(workspace: string): Promise<ExpertsRegistry>
  bindRegistry(hooks: {
    registryFor(workspace: string): Promise<ExpertsRegistry>
    refreshAll(): void
  }): void
}

function createDeclaredRootRegistry(): DeclaredRootRegistry {
  const sharedExtraRoots: ExpertRoot[] = []
  let hooks: {
    registryFor(workspace: string): Promise<ExpertsRegistry>
    refreshAll(): void
  } = {
    // 晚绑定缺省（查询/声明事件只在 apply 完成后到达——未绑定期的 reject 交 serial
    // 分发兜底为无应答 = 池未装载口径）
    registryFor: () =>
      Promise.reject(new Error('expert registry 未就绪（装配段尚未构建）')),
    refreshAll: () => {},
  }
  const registerDeclaredRoot = (pluginName: string, dir: string): boolean => {
    const normalized = resolve(dir)
    if (
      sharedExtraRoots.some(
        (root) =>
          root.pluginName === pluginName && resolve(root.dir) === normalized,
      )
    )
      return false // 幂等短路（同声明方同目录重复声明）
    sharedExtraRoots.push({ origin: 'plugin', dir: normalized, pluginName })
    hooks.refreshAll()
    return true
  }
  return {
    sharedExtraRoots,
    registerDeclaredRoot,
    registryForRef: (workspace) => hooks.registryFor(workspace),
    bindRegistry: (next) => {
      hooks = next
    },
  }
}

/**
 * 专家档案声明事件面（M2 experts 事件化——监听注册在 apply 同步段，先于首个 await）：
 * ① onForgeExpertRootDeclared：登记声明方档案目录——幂等键 = 插件名 + resolve 归一化
 *    目录；登记后触发已建 registry 族换代（与 experts.registerRoot 服务面同语义）。
 * ② onForgeExpertProfileQuery / onForgeExpertListQuery：cwd registry 应答。键不存在
 *    → { miss:'not-found' }、已禁用 → { miss:'disabled' }；registry 未就绪/刷新失败
 *    = 抛错交 serial 分发兜（无应答 undefined = 池未装载口径）。
 */
function registerExpertEventFaces(
  ctx: Context,
  diag: DiagEmit,
  declared: DeclaredRootRegistry,
): void {
  const busOn = forgeEventOn(ctx)
  if (busOn === undefined) {
    diag(
      'warn',
      'expert-squad-roots-declared-absent',
      'ctx.on 缺席——expert-root-declared 登记监听与专家查询应答面未挂接（声明握手与查询面零收敛）',
    )
    return
  }
  const disposeDeclared = onForgeExpertRootDeclared(busOn, (payload) => {
    if (declared.registerDeclaredRoot(payload.pluginName, payload.dir))
      diag(
        'info',
        'expert-squad-roots-declared',
        `声明方专家档案目录登记：${payload.dir}（${payload.pluginName}）`,
      )
  })
  if (typeof disposeDeclared === 'function')
    ctx.effect(() => () => disposeDeclared())
  const disposeProfile = onForgeExpertProfileQuery(
    busOn,
    async (payload): Promise<ExpertProfile | ExpertProfileMiss> => {
      const registry = await declared.registryForRef(process.cwd())
      try {
        return expertProfileOf(registry.get(payload.key))
      } catch (cause) {
        if (cause instanceof ExpertNotFoundError) return { miss: 'not-found' }
        if (cause instanceof ExpertDisabledError) return { miss: 'disabled' }
        throw cause // registry 构建失败——serial 分发兜底为无应答（池未装载口径）
      }
    },
  )
  if (typeof disposeProfile === 'function')
    ctx.effect(() => () => disposeProfile())
  const disposeList = onForgeExpertListQuery(busOn, async () =>
    (await declared.registryForRef(process.cwd())).list().map((entry) => ({
      key: entry.name,
      title: entry.title,
    })),
  )
  if (typeof disposeList === 'function') ctx.effect(() => () => disposeList())
}

/** storage 启停状态持久层（可降级服务——宿主组合不供：ctx.storage 属性读被 cordis
 *  守卫拦截且声明 inject 会让 fiber 永久 pending；可选取法 ctx.get(name, false) 每消费
 *  点现查（AGENTS 1.6）。缺席 = 启停内存态、重启回全启用，warn 留痕（registry FMEA）。 */
async function openExpertState(
  ctx: Context,
  diag: DiagEmit,
): Promise<ExpertSquadState | undefined> {
  const storage = ctx.get?.('storage', false)
  if (storage === undefined) {
    diag(
      'warn',
      'expert-squad-storage-absent',
      'ctx.storage absent——启停状态降级内存态（重启回全启用，FMEA）',
    )
    return undefined
  }
  const domain = await storage.domain.open(expertSquadStateDomainSpec)
  const state = new ExpertSquadState(domain)
  // effect 回调返回值即 disposer（cordis 语义，web-client webServer.register 同款）。
  ctx.effect(() => () => state.close())
  return state
}

/** user 层 root（dshHomePath 消费点现查——AGENTS 1.6 不缓存）；服务缺席降级
 *  ~/.dsh/forge/experts + warn 留痕（scan.resolveUserExpertsRoot onDegraded）。 */
function createUserExpertsRoot(ctx: Context, diag: DiagEmit): () => string {
  const dshHomePathOf = (): string | undefined => {
    try {
      const svc = ctx.get?.('dshHomePath', false)
      return typeof svc === 'function' ? svc('forge') : undefined
    } catch {
      return undefined
    }
  }
  return () =>
    resolveUserExpertsRoot(process.env, {
      dshHomePathOf,
      onDegraded: (message) =>
        diag('warn', 'expert-squad-dsh-home-degraded', message),
    })
}

/** 每工作区 registry 族装配面（roots 判定 / 热刷新串行链 / 只读硬闸 / preset 行同步钩子）。 */
interface RegistryHub {
  registryFor(workspace: string): Promise<ExpertsRegistry>
  rootsFor(workspace: string): ExpertRoot[]
  refreshAllRegistries(): void
  assertNotBuiltinRoot(dir: string): void
  observeHostMutation(path: string): void
  runPresetSyncHook(): void
  setPresetSyncHook(hook: () => void): void
}

/** 每工作区 registry 构建 + watcher 生命周期（registryFor 每工作区单例：首刷失败逐出
 *  重试——Root cause: 首刷 rejected promise 永久缓存 = 五路由恒 400 毒化缓存，bug
 *  f9410209；逐出同步 dispose 摘除旧 manager，watcher 数与 workspace 一一对应有界，
 *  bug 31a989d2）。 */
function createRegistryFor(
  ctx: Context,
  deps: {
    rootsFor(workspace: string): ExpertRoot[]
    state: ExpertSquadState | undefined
    expertsConfigFace: ExpertsConfigFace
    diag: DiagEmit
    onInvalidated(workspace: string, registry: ExpertsRegistry): void
  },
): {
  registryFor(workspace: string): Promise<ExpertsRegistry>
  observeHostMutation(path: string): void
  eachPending(
    fn: (workspace: string, pending: Promise<ExpertsRegistry>) => void,
  ): void
} {
  const registries = new Map<string, Promise<ExpertsRegistry>>()
  const watchManagers = new Map<string, ExpertWatchManager>()
  const registryFor = (workspace: string): Promise<ExpertsRegistry> => {
    let hit = registries.get(workspace)
    if (hit === undefined) {
      const registry = new ExpertsRegistry({
        roots: () => deps.rootsFor(workspace),
        state: deps.state,
        workspace,
        config: deps.expertsConfigFace,
        diag: deps.diag,
      })
      hit = registry.refresh().then(() => registry)
      // 诊断面（bug 44e70a5f）：首刷失败此前静默逐出，host 日志零痕迹——失败原因必须留痕。
      hit.catch((error) => {
        deps.diag(
          'warn',
          'expert-squad-registry-refresh-fail',
          `registry 首刷失败（workspace=${workspace}，已逐出待重试）: ${errMessage(error)}`,
        )
        if (registries.get(workspace) === hit) {
          registries.delete(workspace)
          // 逐出时 start 可能在途/迟到（bug 38f87c0f）——close 拒绝不得成未处理 rejection
          const stale = watchManagers.get(workspace)
          if (stale !== undefined) {
            watchManagers.delete(workspace)
            void stale.dispose().catch(() => {})
          }
        }
      })
      registries.set(workspace, hit)
      const manager = new ExpertWatchManager(deps.rootsFor(workspace), {
        onInvalidated: () => deps.onInvalidated(workspace, registry),
        onWarn: (message) =>
          deps.diag('warn', 'expert-squad-watch-degraded', message),
        // onError = openWatcher 抛异常（watch 通道对 workspace 实际失败，非降级形态）
        // ——定级 error（diag-milestone-coverage 方案 8：错误径不降 warn）。
        onError: (error) =>
          deps.diag('error', 'expert-squad-watch-error', String(error)),
      })
      watchManagers.set(workspace, manager)
      ctx.effect(() => () => void manager.dispose())
      void manager.start().catch(() => {}) // openWatcher 内部已上报，start 聚合面兜底
    }
    return hit
  }
  return {
    registryFor,
    observeHostMutation: (path) => {
      for (const manager of watchManagers.values())
        manager.observeHostMutation(path)
    },
    eachPending: (fn) => {
      for (const [workspace, pending] of registries) fn(workspace, pending)
    },
  }
}

function createRegistryHub(
  ctx: Context,
  deps: {
    state: ExpertSquadState | undefined
    expertsConfigFace: ExpertsConfigFace
    diag: DiagEmit
    declared: DeclaredRootRegistry
    userExpertsRoot: () => string
  },
): RegistryHub {
  const { state, expertsConfigFace, diag, declared, userExpertsRoot } = deps
  const refreshChains = new Map<string, Promise<void>>()
  // 专家 preset 行同步钩子（fix-1 agentPreset 通道）：presetSync 建立后挂接——每代
  // refresh 完成即调和（watch 通道与显式 refresh 双径同敛于本钩子）。
  let presetSyncHook: (() => void) | undefined
  /** 注册内置层清单（本包随包 + 声明事件登记面——只读硬闸判定面）。 */
  const builtinRoots = (): string[] => [
    resolvePluginExpertsRoot(),
    ...declared.sharedExtraRoots.map((r) => r.dir),
  ]
  /** 只读硬闸：目标目录落进任一内置层 → fail-loud 拒写（内置层只读由结构保证）。 */
  const assertNotBuiltinRoot = (dir: string): void => {
    const target = resolve(dir)
    for (const root of builtinRoots()) {
      const base = resolve(root)
      if (target === base || target.startsWith(base + sep)) {
        throw new Error(
          `内置专家层只读，拒绝写入：${target}（编辑内置档案会回落 user 层覆写，键不变）`,
        )
      }
    }
  }
  // bug a7bdf03f：workspace 锚 = 进程 cwd（兜底形态）时走 cwdExpertRoots 合理性
  // 校验；显式注册工作区锚照旧。registry 扫描与 watch manager 同源，roots 一致。
  const rootsFor = (workspace: string): ExpertRoot[] => {
    const base =
      resolve(workspace) === resolve(process.cwd())
        ? cwdExpertRoots(userExpertsRoot)
        : expertRootsFor(workspace, userExpertsRoot)
    // 共享插件内置层 root（声明事件登记面）：服务键实例族（cwd registry）与面板
    // 路由实例族（workspace registry）是两族实例——共享清单随 roots() 每次刷新求值
    // （新 registry 出生即含、既有 registry 下一次 refresh 生效）。
    return [...base, ...declared.sharedExtraRoots]
  }
  const enqueueRefresh = (
    workspace: string,
    registry: ExpertsRegistry,
  ): void => {
    const prior = refreshChains.get(workspace) ?? Promise.resolve()
    const next = prior.then(
      () => registry.refresh(),
      () => registry.refresh(), // 上代刷新失败不阻塞换代
    )
    refreshChains.set(workspace, next)
    // 换代完成后调和 preset 行（专家集/内容变更增删同步——失败不阻塞刷新链）
    void next.then(
      () => presetSyncHook?.(),
      () => presetSyncHook?.(),
    )
    next.catch(() => {}) // watch 链 fire-and-forget：刷新失败不落 unhandled rejection（registryFor 侧失败逐出重试）
  }
  const tool = createRegistryFor(ctx, {
    rootsFor,
    state,
    expertsConfigFace,
    diag,
    onInvalidated: (workspace, registry) => enqueueRefresh(workspace, registry),
  })
  const refreshAllRegistries = (): void => {
    tool.eachPending((workspace, pending) => {
      void pending
        .then((registry) => enqueueRefresh(workspace, registry))
        .catch(() => {})
    })
  }
  return {
    registryFor: tool.registryFor,
    rootsFor,
    refreshAllRegistries,
    assertNotBuiltinRoot,
    observeHostMutation: tool.observeHostMutation,
    runPresetSyncHook: () => presetSyncHook?.(),
    setPresetSyncHook: (hook) => {
      presetSyncHook = hook
    },
  }
}

/** 通道二：首方（模型 edit/write）失效直呼——fs/observed 事件窄面直挂，路径按各
 *  工作区 manager 的包含判定路由；事件面缺席 = 宿主形状降级（仅 warn）。 */
function registerFsObservedChannel(
  ctx: Context,
  hub: RegistryHub,
  diag: DiagEmit,
): void {
  if (ctx.on === undefined) {
    diag(
      'warn',
      'expert-squad-fs-observed-absent',
      'ctx.on absent——fs/observed 通道未接线（仅 chokidar 通道承载热刷新）',
    )
    return
  }
  const invalidate = makeFsObservedInvalidator({
    observeHostMutation: (path: string) => hub.observeHostMutation(path),
  })
  const disposeOn = ctx.on('fs/observed', (target, observation, actor) => {
    // fs/observed 三参事件（target, observation, actor）——官方事件域窄面直挂。
    invalidate(target, observation, actor)
  })
  // 通道二监听器 disposer 消费（cordis effect 契约：cb 返回值即 disposer——卸载摘除）。
  if (typeof disposeOn === 'function') ctx.effect(() => () => disposeOn())
}

/** 面板运行状态（bug 767e7580 接线）：subagent/end 监听唯一落点（纯 UI，不进会话
 *  流），经 run-state 读口（路由族第六条）对外取数。sessions 取码缝 fail-soft（bug
 *  712278fe：可降级服务——缺席/抛错/形状不符一律按缺席处理，取码路径不接线恒走兜底
 *  文案，warn 留痕——装配绝不因本读取中断）。 */
function registerPanelRunState(
  ctx: Context,
  diag: DiagEmit,
): ExpertRunPanelState {
  const panel = new ExpertRunPanelState()
  if (ctx.on === undefined) {
    diag(
      'warn',
      'expert-squad-subagent-end-absent',
      'ctx.on absent——subagent/end 面板监听未接线（run-state 恒空）',
    )
    return panel
  }
  // subagent/end 监听经 forgeEventOn 桥挂接（dsh-subagent 增广实例全仓联合编译下
  // 可能漂移——监听器与事件载荷同源于本包 devDep 类型面）。
  const eventsFace: SubagentEventsFace = {
    // 事件面缺席 = 监听未挂接（no-op 注销器——装配降级不中断）。
    on: (event, listener) =>
      forgeEventOn(ctx)?.(event, (payload) =>
        listener(payload as SubagentRunEndInfo),
      ) ?? (() => {}),
  }
  let sessions: ChildSessionStoreFace | undefined
  try {
    // get 走 string 键重载（dsh-session 增广实例全仓联合编译下可能漂移——同上注记）。
    const raw: ChildSessionStoreFace | undefined = ctx.get?.(
      'sessions' as string,
      false,
    )
    if (raw !== undefined && typeof raw.get === 'function') {
      sessions = raw
    } else {
      diag(
        'warn',
        'expert-squad-sessions-absent',
        'ctx.sessions 缺席/形状不符（可选服务）——subagent/end 取码路径未接线，恒走兜底文案',
      )
    }
  } catch (error) {
    diag(
      'warn',
      'expert-squad-sessions-absent',
      `ctx.sessions 读取抛错（可选服务）——取码路径未接线，恒走兜底文案: ${String(error)}`,
    )
  }
  const disposeEnd = observeSubagentEnd(eventsFace, panel, {
    ...(sessions !== undefined && typeof sessions.get === 'function'
      ? { sessions }
      : {}),
    diag,
  })
  if (typeof disposeEnd === 'function') ctx.effect(() => () => disposeEnd())
  return panel
}

/** 装配段共享句柄（expertSquadPlugin 分段工厂间的传递面——wiring 单点在此聚合）。 */
interface AssemblyContext {
  readonly ctx: Context
  readonly diag: DiagEmit
  readonly hub: RegistryHub
  readonly declared: DeclaredRootRegistry
  readonly state: ExpertSquadState | undefined
  readonly expertsConfigFace: ExpertsConfigFace
  readonly panel: ExpertRunPanelState
  readonly userExpertsRoot: () => string
  readonly toolsFace: ExpertSquadToolsFace | undefined
  readonly readToolsSchemas: ToolsSchemasReader
  readonly delegateState: () => DelegateAssemblyState
  readonly onDelegateRegistered: () => void
}

type ExpertSquadRoutes = Parameters<typeof registerExpertSquadRoutes>[1]
type CandidatesResult = Awaited<
  ReturnType<NonNullable<ExpertSquadRoutes['candidates']>>
>

/** 候选目录读口（bug c19eb719：Dialog 工具/技能候选 = list_tools/list_skills 同款
 *  全模式并集条目 {name, source}——共用取数面 unionToolsCatalog/unionSkillsCatalog，
 *  不另立平行取数点）：tools 并集过滤排除集 EXCLUDED_EXPERT_TOOL_NAMES（7 枚管理/
 *  取数工具；list_experts/delegate_expert 保留）；skills 同径并集。对应官方服务缺席
 *  = 字段缺席（client 回退兜底）。 */
async function expertCandidates(a: AssemblyContext): Promise<CandidatesResult> {
  // tools 为可降级依赖（缺席 fail-soft 字段缺席）——缺席时经诊断发射面 warn 留痕。
  if (a.toolsFace === undefined) {
    a.diag(
      'warn',
      'expert-squad-candidates-tools-absent',
      'ctx.tools absent——candidates.tools 未取数（client 回退兜底）',
    )
  }
  const tools =
    a.toolsFace !== undefined
      ? (
          await unionToolsCatalog(a.readToolsSchemas, a.ctx.agentPresets)
        )?.entries
          .filter(
            (entry) =>
              !(EXCLUDED_EXPERT_TOOL_NAMES as readonly string[]).includes(
                entry.name,
              ),
          )
          .map((entry) => ({ name: entry.name, source: entry.source }))
      : undefined
  const skills = (
    await unionSkillsCatalog(a.ctx.skills, a.ctx.agentPresets)
  )?.entries.map((entry) => ({
    name: entry.name,
    source: entry.source,
  }))
  return {
    ...(tools !== undefined ? { tools } : {}),
    ...(skills !== undefined ? { skills } : {}),
  }
}

/** fetch 路由族装配（list/get/setEnabled/update/runState/delegateState/candidates）。 */
function expertSquadRouteFace(a: AssemblyContext): ExpertSquadRoutes {
  const { diag, hub, panel } = a
  return {
    // 面板 list（1.60 用户裁决）：展示层全层条目（origin + effective 位）——
    // 聚组数据源；取用/启停面（get/setEnabled/update）零改动。
    list: async (workspace, includeDisabled) =>
      (await hub.registryFor(workspace)).listLayered({ includeDisabled }),
    get: async (workspace, key) => (await hub.registryFor(workspace)).get(key),
    // 启停（bug 34a284e3）：await registry.setEnabled（键不存在 fail-loud → 400）；
    // 落盘失败仅降级告警（FMEA 内存态生效），回包 = 换新档案（含新 enabled）。
    setEnabled: async (workspace, key, enabled) => {
      const registry = await hub.registryFor(workspace)
      try {
        await registry.setEnabled(key, enabled)
        // 成功里程碑 info 埋点（AGENTS §7——落盘成功此前仅失败 warn，成功径不可见）
        diag(
          'info',
          'expert-squad-setenabled',
          `setEnabled(${key}, ${enabled}) 落盘成功`,
        )
      } catch (error) {
        if (error instanceof ExpertNotFoundError) throw error
        diag(
          'warn',
          'expert-squad-setenabled-persist-fail',
          `setEnabled(${key}, ${enabled}) 落盘失败（内存态生效）: ${String(error)}`,
        )
      }
      // 启停状态变更即调和 preset 行（禁用撤行/启用插行——refresh 链不覆盖 state 面）
      hub.runPresetSyncHook()
      const fresh = registry
        .list({ includeDisabled: true })
        .find((entry) => entry.name === key)
      if (fresh === undefined) throw new Error(`expert not found: ${key}`)
      return fresh
    },
    // 档案编辑写面（bug 4ed8549f 装配；来源保持裁决 2026-10-31 见 update 内注记）：
    // 写路径与 recruit/update_expert tool 同源：serializeExpertMd → parseExpertFile
    // 全量门（必填/裸 {{/name 不可改——文件名即建档键），不过不落盘；
    // 写后 refresh 一代换新，回包 = 换新 ExpertEntry。
    update: async (input) => {
      const registry = await hub.registryFor(input.workspace)
      // 来源保持（用户裁决 2026-10-31）：面板编辑只写回生效档案所在层——
      // · project/user 层 → 原地写（不换层、不新建档案文件）；
      // · plugin 层（随包只读）→ 回落 user 层覆写内置（键不变，遮蔽语义——仍非新建专家）。
      // 新专家的唯一创建面 = 召唤链 recruit_expert（恒写 user 层）。
      const effectiveOrigin = registry
        .list({ includeDisabled: true })
        .find((entry) => entry.name === input.name)?.origin
      // project → 项目根（worktree 感知——档案落主检出，无 worktree 层）；user → 原地；
      // plugin（随包只读）→ user 层覆写内置（键不变）
      const expertsDir =
        effectiveOrigin === 'project'
          ? join(resolveProjectRootFor(input.workspace), '.dsh', 'experts')
          : a.userExpertsRoot()
      // 只读硬闸（AGENTS 1.2 语义收口）：目标目录解析后落进任一注册内置层（本包随包
      // experts/ 或第三方 registerRoot 目录）→ fail-loud 拒写。origin 判定即便漂移，
      // 内置层也不可被写——只读由结构保证而非约定。
      hub.assertNotBuiltinRoot(expertsDir)
      const file = join(expertsDir, `${input.name}.md`)
      const content = serializeExpertMd(
        {
          name: input.name,
          title: input.title,
          description: input.description,
          tools: input.tools,
          skills: input.skills,
          ...(input.model !== undefined ? { model: input.model } : {}),
          ...(input.provider !== undefined ? { provider: input.provider } : {}),
          ...(input.reasoning !== undefined
            ? { reasoning: input.reasoning }
            : {}),
        },
        input.personaMd ?? '',
      )
      const verdict = parseExpertFile(file, content)
      if (!verdict.ok) throw new Error(verdict.reason)
      await mkdir(expertsDir, { recursive: true })
      await writeFile(file, content, 'utf8')
      await registry.refresh()
      hub.runPresetSyncHook() // 档案内容变更即调和 preset 行（update 面板写径与 tool 径同敛）
      const fresh = registry
        .list({ includeDisabled: true })
        .find((entry) => entry.name === input.name)
      if (fresh === undefined)
        throw new Error(`expert not found after update: ${input.name}`)
      return fresh
    },
    // 面板读口（bug 767e7580）：subagent/end 换代后的当前快照（纯 UI 数据）。
    runState: () => panel.list(),
    // delegate 装配状态读口：读口应答随 delegate 字段透出（观测面-only）。
    delegateState: () => a.delegateState(),
    // 候选目录读口：共用取数面（见 expertCandidates 注记）。
    candidates: () => expertCandidates(a),
  }
}

/** cwd registry 懒建（仅服务键 provide 或 tool 面需要时构建——watch manager 惰性挂
 *  目录的爬升开销不转嫁给纯路由消费方）。首刷失败不阻断装配（registry 逐出重试属读
 *  路径，f9410209 同因）——降级为未刷新实例（provide 不缺席；get/list 前经读路径换代）。 */
async function resolveCwdToolRegistry(
  a: AssemblyContext,
): Promise<ExpertsRegistry | undefined> {
  if (a.ctx.reflect?.provide === undefined && a.toolsFace === undefined)
    return undefined
  try {
    return await a.hub.registryFor(process.cwd())
  } catch (error) {
    a.diag(
      'warn',
      'expert-squad-cwd-registry-refresh-fail',
      `cwd registry 首刷失败（provide 降级为未刷新实例）: ${String(error)}`,
    )
    return new ExpertsRegistry({
      roots: () => a.hub.rootsFor(process.cwd()),
      state: a.state,
      workspace: process.cwd(),
      config: a.expertsConfigFace,
      diag: a.diag,
    })
  }
}

/** 服务键 experts provide（bug 7b1c9ed4）：官方 provide 机械（cordis reflect.ts
 *  `provide(name, value)`——经 fiber.effect 注册，服务生命周期归属插件 fiber、卸载
 *  级联注销）。registry 取 cwd 工作区一代（dsh-forge 宿主 = 单工作区进程，tool 面
 *  同径）。宿主形状缺席（无 reflect 层或无 provide 面）→ warn 降级（ctx.experts
 *  正门不可用，路由/tool 面不受影响）。 */
function provideExpertsService(
  a: AssemblyContext,
  toolRegistry: ExpertsRegistry | undefined,
): void {
  const reflectLayer = a.ctx.reflect
  if (reflectLayer?.provide === undefined) {
    a.diag(
      'warn',
      'expert-squad-experts-provide-absent',
      'ctx.reflect/provide absent——experts 服务键未 provide（ctx.experts 正门不可用）',
    )
  } else {
    // 服务门面（非裸 cwd registry 实例）：get/list/setEnabled 委派 cwd 实例；registerRoot
    // 除 cwd 实例外还记入共享清单（新 registry 出生即含）并主动换代全部已建 registry
    // （外部插件注册的内置目录即时对面板/工具/取用三面同可见——见 rootsFor 注记）。
    const expertsService: ExpertsService = {
      get: (key) => toolRegistry!.get(key),
      list: (opts) => toolRegistry!.list(opts),
      setEnabled: (key, enabled) => toolRegistry!.setEnabled(key, enabled),
      registerRoot: (_ctx: Context, dir: string, pluginName?: string): void => {
        // 幂等去重与换代触发收口到声明登记面（pluginName + 归一化目录复合键——M2 同键）
        a.declared.registerDeclaredRoot(
          pluginName ?? INSTANCE_ID_PLUGIN_FALLBACK,
          dir,
        )
      },
    }
    reflectLayer.provide(EXPERTS_SERVICE_KEY, expertsService)
  }
  // expert-roots-request 启动广播（M2 声明方先装顺序的收敛径）：ctx.emit 缺席 = 广播
  // 未发 warn 留痕，不阻载。
  if (typeof a.ctx.emit !== 'function') {
    a.diag(
      'warn',
      'expert-squad-roots-request-absent',
      'ctx.emit 缺席——expert-roots-request 启动广播未发出（声明方先装场景已由声明事件登记；本件重载前不收敛）',
    )
  } else {
    emitForgeExpertRootsRequest(a.ctx.emit.bind(a.ctx), {})
  }
}

/** tool 面接线尾段（preset 行同步器 + 子会话白名单 + 委派/管理工具注册）。
 *  registered 落态在 registerDelegateExpertTool 成功之后回调（register 抛错时不误报
 *  registered——fail-loud 透传）。 */
function setupExpertTools(
  a: AssemblyContext,
  deps: {
    toolsFace: ExpertSquadToolsFace
    readToolsSchemas: ToolsSchemasReader
    toolRegistry: ExpertsRegistry
  },
): void {
  const { ctx, diag } = a
  const registry = deps.toolRegistry
  // 专家 preset 行同步器（fix-1 agentPreset 注入通道——官方正本核销：dsh-subagent
  // Child presets 段 + agent-preset-registry README/register 正门）：装载期批量预注册
  // （每位启用专家：dsh-persona persona 段 + 模型工具行全集）+ recruit/update/rename/
  // 启停增删同步（presetSyncHook 挂 refresh 完成回调与显式同步点）。agentPresets 为
  // 必要依赖（inject 声明，宿主恒供）——直接取成员（register 失败由 preset-rows
  // reconcile 逐专家 warn 隔离，不阻载）。
  const presetSync = new ExpertPresetSync({
    presets: ctx.agentPresets,
    knownTools: createKnownToolsProbe(
      a.readToolsSchemas,
      () => ctx.agentPresets,
    ),
    diag,
  })
  a.hub.setPresetSyncHook(() => {
    void presetSync.syncFrom(registry)
  })
  ctx.effect(() => () => void presetSync.disposeAll())
  // 装载期批量预注册（首批启用专家全集；失败仅逐专家 warn，不阻载）
  a.hub.runPresetSyncHook()

  // 专家子会话工具白名单（agent/created 通道——2026-11-25 真机定谳）：
  //   preset scope 内 restrict 掩不到同层工具行（own 层豁免——dsh-tools view()），故白名单
  //   不在 preset 内落；子 agent scope 的父链指向专家 preset scope，preset 层工具对其为
  //   inherited → 可掩（真机：挂行不落 restrict = 80 个工具，落后 = 3 个）。本处对每个新建
  //   agent 判别「是否专家子会话」（header.agentPreset ∈ 台账），是则把台账 allow（reconcile
  //   已求交）落到该 agent 自己的 scope，随其生命周期回收。
  //   判据只认台账键：主会话 / task worker / 官方 subagent 的 agentPreset 是 Forge/
  //   headhunter 等非专家键 → 不在台账 → 零动作（非介入面零行为差异）。
  //   硬约束（2026-11-25 宿主崩溃判例）：agent/created 由官方 announce() 串行 await，监听器
  //   抛错 = agent 创建事务回滚 = 宿主 fatal；返回 rejected Promise 走 unhandled rejection
  //   同样 fatal。故本段：① 全同步（不返回 Promise）；② 整体 try/catch 零外抛，异常仅
  //   diag warn 留痕；③ 服务经 agent.ctx.tools（Agent 对象本体不挂服务——误用即 undefined）；
  //   ④ 逐层可选链 + 存在性现查。
  //   这是创建期的可见性声明（工具从模型可见面消失），非调用期拦截——与 2026-11-05
  //   「工具可见性边界=预设组合行进出，不靠运行期拦截」裁决同旨：包粒度（行只能整包装载）
  //   内做不到工具级区分，restrict 是该缺口的官方可见性机制。
  {
    const disposeWhitelist = ctx.on?.('agent/created', (payload) => {
      // 同步监听器：applyExpertToolWhitelist 永不抛、永不返回 Promise（见其头注硬约束）
      applyExpertToolWhitelist(
        payload,
        (key) => presetSync.allowOf(key),
        (event, message) => diag('warn', event, message),
      )
    })
    if (typeof disposeWhitelist === 'function')
      ctx.effect(() => () => disposeWhitelist())
  }
  // 委派 preset 在场探针（可用 preset id 名册，每派发现调禁 memoize——AGENTS 1.6；
  // broken 行剔除）。list 失败 = 委派径既有异常兜底留痕，不加分支。
  const presetProbe = async (): Promise<readonly string[]> => {
    const all = await ctx.agentPresets.list()
    return all.filter((p) => !p.broken).map((p) => p.id)
  }
  // subagents = 官方具名正门（inject 声明，宿主恒供）；get 走 string 键重载（同上注记）。
  const subagents: SubagentsStartFace = ctx.get?.('subagents' as string, false)
  registerDelegateExpertTool(deps.toolsFace, {
    registry,
    subagents,
    panel: a.panel,
    provider: 'spawn',
    presetProbe,
    diag,
  })
  a.onDelegateRegistered()
  registerExpertTools(deps.toolsFace, {
    registry,
    userRoot: a.userExpertsRoot,
    // 召唤 target="project" 落点：cwd 项目根（合理性校验同径——应用目录形态返 null，
    // tool 侧报错引导回落 user 层）
    projectRoot: () => resolveCwdProjectExpertsRoot(process.cwd()),
    // list_tools / list_skills 取数面（调用点现查，不 memoize）：见 tools.ts 注记；
    // agentPresets = 官方具名正门（每 preset acquireScope 租约枚举缝）。
    toolsSchemas: deps.readToolsSchemas,
    skills: () => ctx.skills,
    agentPresets: () => ctx.agentPresets,
  })
}

/** INV-3 安装互斥 loud-fail 守卫（bug ef3e92ea）——任何装配副作用之前首查。守卫段同步
 *  完成（M2 在场问询双向）：先挂本件应答监听（按被问名字自证在场），再经 bail 问询
 *  forge 裁决——全程不跨 await（async apply 的守卫段整体在首个 await 之前）。 */
function guardInstallMutex(
  ctx: Context,
  config: ExpertSquadPluginConfig | undefined,
): void {
  const presenceBridge =
    typeof ctx.on === 'function' ? forgeEventOn(ctx) : undefined
  if (presenceBridge !== undefined) {
    answerForgePluginPresenceQueries(presenceBridge, 'expert-squad')
  }
  assertInstallMutex(
    ctx,
    config,
    '@dsh-forge/expert-squad',
    forgePresenceProbeOf(ctx),
  )
}

/** forge:commander 提示段注册（prompt-consolidation design 4.2——段归属自 task-loop
 *  迁入本插件）：ctx.systemPrompt 为必要依赖（inject 声明，宿主恒供）——直接取成员
 *  注册（order 540）；experts 在场性每次 text 求值期经 ctx.get 现查（strict=false
 *  缺席返 undefined，检测结果永不缓存——AGENTS 1.6：同会话 experts 先在场后缺席 =
 *  先全文后空串）；子会话装配 = 空串。注销器经 effect 并入插件生命周期。 */
function registerCommanderSectionFace(ctx: Context, diag: DiagEmit): void {
  const disposeCommanderSection = registerCommanderSection(
    ctx.systemPrompt,
    () => ctx.get?.(EXPERTS_SERVICE_KEY, false) !== undefined,
    diag,
  )
  ctx.effect(() => () => disposeCommanderSection())
}

/** host face（Plugin.Function apply；async——state 面（可选）就绪后路由族注册）。
 *  静态 inject：cordis 守卫要求声明注入边方可读 ctx.connection / ctx.systemPrompt
 *  等具名服务。inject：connection（宿主组合恒在场）+ subagents（官方具名正门，
 *  bug 5a1e1132——非可选声明，宿主恒供）+ skills（同先例，candidates 读口）+
 *  agentPresets（同先例，list_tools/list_skills 全模式并集枚举缝，bug 6337a936）；
 *  storage/sessions/tools 为可降级服务（AGENTS 1.6：不在 inject 名单声明——缺席
 *  fail-soft 降级，消费点经 ctx.get(name, false) 现查不缓存；storage 宿主组合不供
 *  ——registry FMEA：state 缺席 = 启停内存态、重启回全启用，§AD2 降级语义）。 */
async function expertSquadPlugin(
  ctx: Context,
  config?: ExpertSquadPluginConfig,
): Promise<void> {
  const diag = createDiag(ctx)
  guardInstallMutex(ctx, config)
  const connection: HostConnectionHandle = ctx.connection

  const expertsConfigFace = expertsConfigFaceOf(config)
  // 目录键声明广播（forge-dirs-unification 3.4 / M2 dirKeys 握手事件——lib 单点帮助
  // 函数 declareDirKeysHandshake 组装，bug cbf848a4 收敛）：声明段同步——广播与请求
  // 补发监听都在守卫放行后的同步段，先于首个 await；卸载收口由帮助函数内部经
  // ctx.effect 登记（bug 83729990 教训承继：撤回广播只在卸载函数真实执行时发出）。
  declareDirKeysHandshake({
    declarer: DIR_KEYS_DECLARER,
    entries: EXPERT_SQUAD_DIR_ENTRIES,
    bus: ctx,
    diag: (line) => expertSquadDirKeysDiag(line, diag),
  })

  // 专家档案声明事件面（M2 experts 事件化——监听注册在本同步段，先于首个 await）；
  // registry 取用与换代触发晚绑定到装配段产物（registry 族在 await 后构建；查询/
  // 声明事件只在 apply 完成后到达，晚绑定不构成时序缺口）。
  const declared = createDeclaredRootRegistry()
  registerExpertEventFaces(ctx, diag, declared)

  const state = await openExpertState(ctx, diag)
  // 每工作区一 registry（首用刷新一代快照；启停态经 state 落盘——registry 内存缓存
  // 同步读）。热刷新双通道（bug 09356510 装配接线）：通道一 = 每工作区 ExpertWatchManager
  // （chokidar 深度 1，真 FS 增量）；通道二 = ctx.on("fs/observed") 首方失效（官方
  // skill-filesystem 同缝）。失效回调经串行链 refresh 整体换代——同代内竞速事件合并
  // （watch 层 microtask）+ 重扫互斥（promise 链）。
  const userExpertsRoot = createUserExpertsRoot(ctx, diag)
  const hub = createRegistryHub(ctx, {
    state,
    expertsConfigFace,
    diag,
    declared,
    userExpertsRoot,
  })
  declared.bindRegistry({
    registryFor: hub.registryFor,
    refreshAll: hub.refreshAllRegistries,
  })
  registerFsObservedChannel(ctx, hub, diag)

  const panel = registerPanelRunState(ctx, diag)
  // tool 面接线（fix-10，AGENTS 1.3 装配缝归属插件域）：tools 面缺席 fail-soft
  // （warn + 跳过 tool 注册，路由/服务面不受影响——client 侧 slots 缺席同径）；
  // get 走 string 键重载（同 ExpertSquadToolsFace 注记），类型由本面注解承担。
  const toolsFace: ExpertSquadToolsFace | undefined = ctx.get?.(
    'tools' as string,
    false,
  )
  /** 官方工具目录读取面（ToolRuntime.schemas(scope?)——无 scope 全局视图、携 preset
   *  scope key = 该 preset 装配面视图，bug 6337a936）；tools 面缺席 = 恒 undefined
   *  （调用方按目录缺席降级）。 */
  const readToolsSchemas: ToolsSchemasReader = (scope) =>
    scope === undefined ? toolsFace?.schemas?.() : toolsFace?.schemas?.(scope)
  // delegate 装配状态（观测面加固）：apply 尾部委派工具注册/降级结果——经 run-state
  // 读口透出（面板降级可见），装配降级不再依赖主进程 stdout 可观测。初始 = tools-absent
  // （tool 面缺席即委派不可用的缺省降级形态），装配尾部按实况改写。
  let delegateAssembly: DelegateAssemblyState = {
    status: 'degraded',
    reason: 'tools-absent',
  }
  const assembly: AssemblyContext = {
    ctx,
    diag,
    hub,
    declared,
    state,
    expertsConfigFace,
    panel,
    userExpertsRoot,
    toolsFace,
    readToolsSchemas,
    delegateState: () => delegateAssembly,
    onDelegateRegistered: () => {
      delegateAssembly = { status: 'registered' }
    },
  }

  registerExpertSquadRoutes(connection, expertSquadRouteFace(assembly))

  registerCommanderSectionFace(ctx, diag)

  const toolRegistry = await resolveCwdToolRegistry(assembly)
  provideExpertsService(assembly, toolRegistry)

  if (toolsFace === undefined) {
    diag(
      'warn',
      'expert-squad-tools-absent',
      'ctx.tools absent——tool 面未注册（管理/委派工具不可用）',
    )
    return
  }
  // tool 面共享 registry：apply 期无会话工作区锚（preset mount 一次、多 agent 共享），
  // 以进程 cwd 兜底（dsh-forge 宿主 = 单工作区进程，即注册工作区）；D4 tool 侧
  // 「调用 agent scope cwd」取值点需 tools.ts 面改造（execute 携 exec），超出接线
  // 边界——多工作区宿主为残余风险（fix-10 resume 留痕）。
  setupExpertTools(assembly, {
    toolsFace,
    readToolsSchemas,
    toolRegistry: toolRegistry as ExpertsRegistry,
  })
}

expertSquadPlugin.inject = [
  'connection',
  'subagents',
  'skills',
  'agentPresets',
  'systemPrompt',
]
// cordis Config schema（StandardSchemaV1 正门——loader 按此校验并解析 volatile 引用）。
expertSquadPlugin.Config = expertSquadConfig

export default expertSquadPlugin
