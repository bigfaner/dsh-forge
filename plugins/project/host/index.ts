// @dsh-forge/project —— host 装配入口（plugin-project 1.17 五缝合拢；M2 起五缝跨插件
// 注入面退役——provider 表经 forge/project-ports-query 查询事件应答，包内消费直调）。
// 定位（AC「host/index.ts 只装配零域逻辑」）：本文件只做五缝 provider 表装配
// （forge.projects / forge.worktrees / forge.projectResolution / forge.bugs / forge.dirFacts
// ——常驻 + 兜底 + 覆写位装配期择优，code-design §6）；域逻辑零内联——全部归属
// host/{projects,worktrees,bugs,dirs} 域本体与 assembly/ 组装面。
//   ① loader 装载面：default 导出 Plugin.Function（cordis loader 只认 default 导出函数，
//     组合层 cordis.patch.yml 单行 insert 挂载）；
//   ② bundle 管线验证锚：消费 @dsh-forge/lib-* devDependencies（根 scripts/plugin-bundle.mjs
//     host 步构建期内联进 dist——产物自含），self-containment 测试据此外置/内联两侧断言。
import type {
  BugsServicePort,
  DirFactsPort,
  ProjectResolutionPort,
  ProjectsServicePort,
  WorktreeServicePort,
} from '@dsh-forge/lib-api/ports'
import { WorkspaceId, type WorkspaceRegistry } from '@deepseek-ai/dsh-workspace'
import type { OfficialRegistryFace } from './projects/registry-adapter.js'
import { createRegistryAdapter } from './projects/registry-adapter.js'
import {
  resolveProjectSeamProviders,
  type ProjectSeamDeps,
  type SeamDiag,
} from './assembly/seams.js'
import {
  createProjectsServicePort,
  openProjectsDomainDb,
} from './assembly/projects-port.js'
import { rootCtxOf } from '@dsh-forge/lib-util'
import { canonicalizePath, normalizeFsPath } from '@dsh-forge/lib-path'
import {
  resolveMainCheckoutRoot,
  spawnGitWorktreePorcelain,
} from '@dsh-forge/lib-path/project-root'
import {
  createDiagGitIdentityPort,
  createWorktreeIdentity,
  type ForgeProjectsIdentityFace,
  type WorktreeIdentityAssembly,
} from './assembly/worktree-identity.js'
import { createBugsService } from './bugs/service.js'
import { createProjectKeyResolver } from './assembly/project-key.js'
import { minimalDirFactsPort } from './dirs/dir-facts.js'
import { createSelfAnchorsOf, resolveForgeHome } from './dirs/self-anchors.js'
import { createSelfDeriveOf } from './dirs/self-derive.js'
// 单行装载 = 五缝注册 + worktree 域插件（gitWorktree 能力服务 provide）——能力面在此
// 组合保持外部行为不变（git 缺席 fail-soft 不生效语义归插件启动检测）。
import worktreePlugin, {
  GIT_WORKTREE_IDENTITY_SERVICE,
  GIT_WORKTREE_SERVICE,
  closeAllWorktreeListWatchers,
  type GitWorktreeServiceFace,
  type WorkspaceRegistryFace,
} from './worktrees/index.js'
import {
  assembleProjectHostSide,
  type ProjectHostSideAssembly,
  type ProjectHostSideDeps,
} from './assembly/host-side.js'
import {
  WORKTREE_RPC_METHODS,
  invalidateResolveCaches,
  type WorktreeRpcService,
  type WorktreeRowsFace,
} from './worktrees/rpc-service.js'
// forge:* 六族收编 Typert namespace（官方 UI 数据第一等通道——控制器注册进根 ctx，
// gateway SRC 发现面 = 根 ctx reflect.props）；forge:settings 族归 configForms 自有 namespace。
import {
  registerForgeTypertRemotes,
  selfProbeOf,
  type ForgeTypertDeps,
  type TypertAssemblyCtxFace,
} from './assembly/typert-remotes.js'
import {
  isGitWorktreeServiceFace,
  createWorktreesResident,
  type WorktreesRegistryFace,
} from './assembly/worktrees-port.js'
import {
  registerBugTools,
  createBugProjectIdResolver,
} from './tools/register.js'
import {
  createForgePathsToolFace,
  registerForgePathsTools,
} from './tools/forge-paths.js'
import { dirKeyEntryShapeError } from './dirs/anchors.js'
import {
  consoleDiagFallback,
  DIAG_EVENT,
  emitDiagOrFallback,
  type DiagEventPayload,
} from '@dsh-forge/lib-diag'
import {
  attachWorkspaceFollow,
  type SessionIdleProbeFace,
  type WorktreeCascadeFace,
  type WorktreePathResolverFace,
} from './projects/workspace-follow.js'
import { attachWorkspaceStreamDiag } from './projects/workspace-stream-diag.js'
import { deleteWorktree } from './worktrees/worktree-ops.js'
import { existsSync } from 'node:fs'
import { assertInstallMutex } from '@dsh-forge/lib-util/install-mutex'
import {
  answerForgePluginPresenceQueries,
  emitForgeDirKeysRequest,
  forgePresenceProbeOf,
  onForgeDirKeysDeclared,
  onForgeDirKeysWithdrawn,
  onForgeProjectPortsQuery,
  type DirKeysEntryLocal,
  type PluginEventOn,
  type ProjectPortsSnapshot,
} from '@dsh-forge/lib-api/plugin-events'
import { installProjectPromptSections } from './prompt/index.js'
import { createDirKeysTable, type DirKeysTable } from './dirs/dir-keys-table.js'

/** cordis 插件装载形态（loader 只认 default 导出函数）。 */
interface ProjectPlugin {
  (ctx: unknown, config?: ProjectHostConfig): () => void
  inject: readonly string[]
}

/** 插件 ctx 窄面：workspaceRegistry 按官方类型消费（@deepseek-ai/dsh-workspace Context
 * 登记正源——inject 声明后 cordis 门内可达）。RegistryFace = 官方 registry 向域端口的
 * 双投影交集（projects 域 OfficialRegistryFace + worktrees 域 WorkspaceRegistryFace）。 */
type RegistryFace = OfficialRegistryFace & WorkspaceRegistryFace
/** cordis ctx 反射窄面（官方反射缝——dshHomePath / gitWorktree 能力 / dirKeys 声明拉取
 *  的防御读取位；五缝 provide/inject 面已随 M2 查询事件退役，不再经反射注册或消费） */
interface CtxReflectFace {
  readonly reflect?: {
    readonly get?: (name: string) => unknown
  }
}
type ProjectPluginCtx = CtxReflectFace &
  TypertAssemblyCtxFace & { readonly workspaceRegistry: WorkspaceRegistry }

/** bugs 常驻 provider 依赖缝（归属键派生 + git cwd——装配期由宿主/组合器注入） */
export interface BugsResidentDeps {
  /** b5707fe4：支持异步派生——归属键经 registry 官方锚兜底链（project-key.ts） */
  readonly resolveProjectKey: (
    projectId: string,
  ) => Promise<string | null> | string | null
  readonly resolveMainPath: (projectId: string) => string
}

/** host 装配 config（全部可选——缺席面 = 对应缝退兜底，fail-soft 不阻载） */
export interface ProjectHostConfig {
  /** DSH home（projects/bugs 兜底根；缺席 = projects/bugs 退兜底） */
  readonly home?: string
  /**
   * forge 根（官方 dshHomePath('forge') 下发——forge patch 成员行注入；缺席 = tasksHome
   * dirname 派生 > 运行期现查官方 dshHomePath 服务 > 降级 ~/.dsh/forge + warn 诊断）。
   */
  readonly forgeHome?: string
  /**
   * 库文件覆盖（共库集成形态——forge patch 下发 {DSH_HOME}/forge/db/forge/forge.db，
   * project_ 前缀分表；bug ad14e904：patch 下发即生效，不再自派生
   * {home}/forge/db/project/project.db 分库。缺席 = 单装缺省落点）。
   */
  readonly dbFile?: string
  /** tasksHome（注册三态分类器消费目录） */
  readonly tasksHome?: string
  /** 官方 workspaceRegistry face（registry-adapter 适配缝） */
  readonly registry?: OfficialRegistryFace
  /** bugs 常驻依赖（缺席 = bugs 退兜底空实现） */
  readonly bugsDeps?: BugsResidentDeps
  /** dirFacts 常驻工厂（缺省 = host/dirs minimalDirFactsPort 仅内置键集——设计 §6 兜底即常驻缺省） */
  readonly dirFacts?: () => DirFactsPort
  /** 覆写位（宿主/组合器注入——在场即覆写常驻） */
  readonly overrides?: {
    readonly projects?: ProjectsServicePort
    readonly worktrees?: WorktreeServicePort
    readonly projectResolution?: ProjectResolutionPort
    readonly bugs?: BugsServicePort
    readonly dirFacts?: DirFactsPort
  }
  /** 诊断缝（缺省 console 兜底——diag-emit 纪律 console 豁免面同插件先例） */
  readonly diag?: SeamDiag
  /** aheadBehind 缓存有效期毫秒（project-git-read-caching 2.2——缺省 60 秒；两条装配路径均下发） */
  readonly aheadBehindTtlMs?: number
  /** INV-3 组合装载标记（forge patch 成员行下发 comboMark: true——solo patch 行越装缺此键） */
  readonly comboMark?: boolean
}

const projectPlugin: ProjectPlugin = (
  ctx: unknown,
  config: ProjectHostConfig = {},
): (() => void) => {
  // INV-3 安装互斥 loud-fail 守卫（bug ef3e92ea）——任何装配副作用之前首查。
  // 守卫段同步完成（M2 在场问询双向）：先挂本件应答监听（按被问名字自证在场），
  // 再经 bail 问询 forge 裁决——全程不跨 await。
  const presenceOn = (ctx as { on?: unknown }).on
  if (typeof presenceOn === 'function') {
    answerForgePluginPresenceQueries(
      (presenceOn as PluginEventOn).bind(ctx),
      'project',
    )
  }
  assertInstallMutex(
    ctx,
    config,
    '@dsh-forge/project',
    forgePresenceProbeOf(ctx),
  )
  const face = ctx as ProjectPluginCtx
  // 诊断兜底按级分流（clean-code-review P1-5——对齐 worktrees/index.ts consoleDiagFallback 正典，
  // bug 7ba48c55 判例：error → console.error、其余 → console.warn；禁直落 console 单行兜底）
  const diag: SeamDiag = config.diag ?? consoleDiagFallback

  // 诊断 emit 桥接（ctx.emit 在场即 typed emit，缺席 emitDiagOrFallback console 兜底）——
  // forge 根降级 warn、Typert 遥控器与 forge-paths 双工具（声明拉取缝降级 warn）共消费。
  // 插件域进程位恒 main——errors.ts 既有先例同径。
  const faceEmit = (face as { emit?: unknown }).emit
  const diagEmit =
    typeof faceEmit === 'function'
      ? (payload: Omit<DiagEventPayload, 'process'>): void =>
          emitDiagOrFallback(
            (p) =>
              (faceEmit as (e: string, p: unknown) => unknown).call(
                face,
                DIAG_EVENT,
                { ...p, process: 'main' },
              ),
            payload,
          )
      : undefined
  // bug 5a9568c8：清单缓存诊断发射面（常驻路径 + worktreePlugin 能力缝共源）——基于
  // diagEmit 按级别构造；emit 缺席 = undefined（debug 保持零发射，info 退 warn 缝带级别）。
  const worktreeCacheDiagOf = (
    level: 'debug' | 'info',
  ): ((message: string) => void) | undefined =>
    diagEmit === undefined
      ? undefined
      : (message: string): void =>
          diagEmit({ event: 'worktree-cache', level, message })
  const worktreeCacheDebugDiag = worktreeCacheDiagOf('debug')
  const worktreeCacheInfoDiag = worktreeCacheDiagOf('info')
  // forge 根解析（§2.4 单点）：patch 下发 config.forgeHome > tasksHome dirname > 运行期
  // 现查官方 dshHomePath 服务（防御读取，AGENTS 1.6）> 降级 ~/.dsh/forge + warn（含
  // 「dshHomePath 缺席」字样，经诊断发射面——不直落 console）。
  const dshHomePathOf = (): string | undefined => {
    try {
      const svc: unknown = face.reflect?.get?.('dshHomePath')
      if (typeof svc !== 'function') return undefined
      const p = (svc as (segment: string) => unknown).call(svc, 'forge')
      return typeof p === 'string' ? p : undefined
    } catch {
      return undefined
    }
  }
  const forgeHome = resolveForgeHome(
    { forgeHome: config.forgeHome, tasksHome: config.tasksHome, dshHomePathOf },
    (message) => {
      diag(message, 'warn')
      diagEmit?.({ event: 'forge-home-fallback', level: 'warn', message })
    },
  )
  // 声明拉取降级诊断（forge-paths 双工具与 dirFacts 声明缝共消费同一桥接）
  const declareDiag = (p: {
    readonly level: 'warn'
    readonly event: string
    readonly message: string
  }): void => {
    diag(`[project-forge-paths] ${p.message}`, p.level)
    diagEmit?.({ event: p.event, level: p.level, message: p.message })
  }

  // dirKeys 声明表（M2 dirKeys 握手——declared/withdrawn 事件维护，dirKeys.* 反射枚举
  // 退役；表实例归插件闭包，fiber 卸载级联销毁，重建靠双方重载各发一轮）。
  // forge-paths refresh 钩子后接线（工具注册晚于监听挂接——装配序上先置 no-op 缺省）。
  const dirKeysTable = createDirKeysTable()
  let refreshForgePaths: () => boolean = () => false
  const dirKeysChanged = (): void => {
    if (refreshForgePaths()) {
      diag(
        '[project] 目录键声明变化——forge_dirs/forge_resolve_path 已按当次声明集重注册',
        'info',
      )
    }
  }
  mountDirKeysConsumers(face, dirKeysTable, diag, declareDiag, dirKeysChanged)

  // project.db 打开（装配期一次；I4 拒开/文件异常 = fail-soft 退兜底——设计 §6 劣形②同径）。
  // 显式 config > 缺省值两级解析——home 缺省 = env DSH_HOME（官方宿主注行无 config 时
  // 插件自装配，不再恒退 ErrUnavailable 兜底）；库落点 = config.dbFile 显式覆盖（共库
  // 集成形态单一路径，bug ad14e904）> {home}/forge/db/project/project.db 缺省派生。
  // 链后规范化（forge-home-path-canonicalization，dsh home 层级）——库落点派生在真实路径上。
  const rawHome = config.home ?? process.env.DSH_HOME
  const home = rawHome === undefined ? undefined : canonicalizePath(rawHome)
  let domainDb: ReturnType<typeof openProjectsDomainDb> | undefined
  if (home !== undefined) {
    try {
      domainDb = openProjectsDomainDb(home, config.dbFile, (line) => diag(line))
      diag(
        `[project-seams] project.db 已打开：${home === config.home ? 'config.home' : '缺省 DSH_HOME'} → ${config.dbFile ?? home}`,
      )
    } catch (cause) {
      diag(
        `[project-seams] project.db 打开失败——projects/bugs 退兜底：${String(cause)}`,
        'error',
      )
    }
  }

  // registry 缺省 = ctx.workspaceRegistry 具名服务取法——必要依赖直取（inject 声明后
  // cordis 门内可达，缺席不可达；劣形即崩）。官方原语（list/get 同步、WorkspaceId 品牌
  // id）→ 域端口 RegistryFace 投影（Promise 形状；string 入参经官方品牌工厂恒等过桥）。
  const defaultRegistry = (): RegistryFace => {
    const registry = face.workspaceRegistry
    return {
      list: () => Promise.resolve(registry.list()),
      get: (id) => Promise.resolve(registry.get(WorkspaceId(id))),
      create: (path, title) => registry.create(path, title),
      delete: async (id) => {
        await registry.delete(WorkspaceId(id))
      },
      resolveByPath: (path) => registry.resolveByPath(path),
    }
  }

  // gitWorktree 能力服务惰性取法（git 在场性异步探测后由 worktreePlugin provide——
  // 注入缝 reflect 防御读取，worktrees/index.ts 同配方）。
  const readGitWorktreeCapability = (): GitWorktreeServiceFace | undefined => {
    try {
      const raw: unknown = face.reflect?.get?.(GIT_WORKTREE_SERVICE)
      return isGitWorktreeServiceFace(raw) ? raw : undefined
    } catch {
      return undefined
    }
  }

  // identity 扩展点装配（单源——「宿主注入 provider」的注入者即包自身装配，读
  // 自身 project.db 关系表）。worktrees 域扩展点解析链（resolveExtensionPoints）消费
  // forgeWorktreeIdentity 服务缝——单装无 boot/child.ts 注入装配时恒退默认 provider
  // （resolveProject 恒 null → list isGit:false）。
  // db 缺席 = 零装配零 provide（worktrees 退独立模式默认扩展点）。
  const identityResolution = provideWorktreeIdentity(
    face,
    domainDb,
    config,
    defaultRegistry(),
    diag,
  )

  // workspace 域 domain/changed 事件跟随（sidebar-official Goal 4——官方删除 → 级联删
  // projects 行；与官方插件同 cordis 事件总线，随插件 fiber 级联卸载）。db 缺席 = 零订阅。
  // 删行善后 fail-soft（B12）+ emitDiag 留痕整行——域逻辑归 workspace-follow.ts，此处只装配。
  // registry 惰性现查闭包——改名回写快照基线源 / 事件诊断摘要源共用（每个消费点调用期求值，
  // 禁 memoize；必要依赖直取，经 registry-adapter 适配官方 face）。
  const followRegistry = () => createRegistryAdapter(defaultRegistry())
  const disposeWorkspaceFollow =
    domainDb !== undefined
      ? attachWorkspaceFollow(
          face as unknown as Parameters<typeof attachWorkspaceFollow>[0],
          {
            projects: domainDb.repos.projects,
            workspaces: domainDb.repos.workspaces,
            onDiag: (payload) => {
              diag(
                `[project-workspace-follow] ${payload.message}`,
                payload.level,
              )
              diagEmit?.(payload)
            },
            registry: followRegistry,
            // Goal 4 级联真删（bug 702f9f11）：worktree 成员 workspace 删除 → git worktree
            // remove（非 force）。Git 执行面 = worktrees 域既有 worktree-ops.deleteWorktree
            // （结构化 argv、显式 cwd、超时，禁 shell）；惰性现查闭包（AGENTS 1.6 禁 memoize）。
            worktreeCascade: createWorktreeCascadeFace({
              onDiag: (payload) => {
                diag(
                  `[project-workspace-follow] ${payload.message}`,
                  payload.level,
                )
                diagEmit?.(payload)
              },
              onRemoved: (projectRoot) => invalidateResolveCaches(projectRoot),
            }),
            // bug 7cffdf64 识别真源：worktree 路径反查面——`git worktree list --porcelain`
            // 现查（lib-path project-root 单源，spawnGitWorktreePorcelain 生产探针）。
            // 快照路径在清单内 → kind=worktree（projectRoot=主检出根=首条目）/ kind=main；
            // 非 git / 不在清单 = undefined（识别判据缺位 warn 留痕，不再静默）。
            worktreePathResolver: createWorktreePathResolver(),
            // 守卫②「非空闲」口径现证缝（主会话裁决 2026-12-05）：官方 sessionPersistence
            // 读句柄（root 锚定惰性取法，逐消费点现查——AGENTS 1.6 禁 memoize）。空会话 =
            // header-only 工件零事件 → 放行级联；有事件 = 非空闲 → 拦；读面缺席/失败 →
            // 域侧保守视为非空闲跳过删除并留痕。
            sessionIdleProbe: createSessionIdleProbe(rootServiceOf(face)),
          },
        )
      : undefined

  // 官方 workspace 域事件全量诊断留痕（纯观测面，零写入——排查「选中会话后左栏项目树
  // 少组」：既有 follow 只跟行级事件，本面把全局态一并留痕，并附事件时点注册表摘要）。
  // 不依赖 domainDb；订阅登记失败 fail-soft 不阻载（warn 留痕）。域逻辑归
  // workspace-stream-diag.ts，此处只装配。
  const disposeWorkspaceStreamDiag = attachWorkspaceStreamDiag(
    face as unknown as Parameters<typeof attachWorkspaceStreamDiag>[0],
    {
      onDiag: (payload) => {
        diag(`[project-workspace-stream] ${payload.message}`, payload.level)
        diagEmit?.(payload)
      },
      registry: followRegistry,
    },
  )

  // worktrees 常驻工厂（组装面 = assembly/worktrees-port.ts——惰性单例与 Port 投影归位）
  const worktreesResident = createWorktreesResident({
    gitWorktree: readGitWorktreeCapability,
    workspaceRegistry:
      (config.registry as WorktreesRegistryFace | undefined) ??
      defaultRegistry(),
    rootService: rootServiceOf(face),
    onDiag: diag,
    aheadBehindTtlMs: config.aheadBehindTtlMs,
    debugDiag: worktreeCacheDebugDiag,
    infoDiag: worktreeCacheInfoDiag,
    // knowledge-worktree-multi-checkout §1.1：关系表成为归属正源——创建落行/回收删行
    // 写缝（WorkspacesRepo 投影）；db 缺席 = 零行降级（启动对账补行自愈）。
    worktreeRows:
      domainDb !== undefined ? createWorktreeRowsFace(domainDb) : undefined,
  })

  // 三运行时事实自装配（forge-dirs-unification §2.4/§2.6）：workspaceRoot 经官方宿主工作区面
  //（插件 project.db main 行 + workspaceRegistry 直探），forgeHome = resolveForgeHome 单点
  //（§2.4），projectRoot = lib/path resolveProjectKey 归拢的项目主检出（规范化后）。
  const wsPathOf = async (projectId: string): Promise<string | null> => {
    const main = domainDb?.repos.workspaces.getMain(projectId)?.wsPath
    if (typeof main === 'string' && main !== '') return main
    try {
      const entry = await (config.registry ?? defaultRegistry())?.get(projectId)
      return typeof entry?.path === 'string' && entry.path !== ''
        ? entry.path
        : null
    } catch {
      return null
    }
  }
  const anchorsOf = createSelfAnchorsOf({ wsPathOf, forgeHome })

  // 五缝 provider 表 deps（常驻 + 兜底 + 覆写位择优——零域逻辑，全部委托域本体/组装面）
  const deps: ProjectSeamDeps = (() => {
    const db = domainDb
    const base = {
      ...(config.dirFacts !== undefined
        ? { dirFacts: config.dirFacts }
        : {
            dirFacts: () =>
              minimalDirFactsPort({
                sourcesOf: anchorsOf,
                // dirKeys 声明表快照（M2 数据源——声明事件维护，反射枚举退役）
                declarations: () => dirKeysTable.snapshot(),
                onDeclareDiag: declareDiag,
              }),
          }),
      worktrees: worktreesResident,
      // M2 五缝反射读取退役：归属缝常驻工厂直调 provideWorktreeIdentity 装配产物
      //（不再 reflect.get 包内 GIT_WORKTREE_IDENTITY_SERVICE 键）；产物缺席（db 未开）=
      // undefined（resolveProvider 退兜底——独立模式 resolveProject 恒 null 语义不变）。
      ...(identityResolution !== undefined
        ? { projectResolution: () => identityResolution }
        : {}),
      // projects 常驻真源（单源）：自有库投影（db 在场）；db 缺 = undefined
      // （resolveProvider 劣形②退兜底 stub——独立模式语义不变）。
      projects: (): ProjectsServicePort | undefined => {
        if (db === undefined) return undefined
        return createProjectsServicePort({
          domainDb: db,
          // bug e6351546：face 惰性取法（调用期现查——宿主 face provide 晚于装配亦可达）
          registry: () => config.registry ?? defaultRegistry(),
          tasksHome: config.tasksHome,
          onDiag: undefined,
        })
      },
      ...(config.overrides !== undefined
        ? { overrides: config.overrides }
        : {}),
      onDiag: diag,
    }
    if (db === undefined) return base
    // bugs 依赖兜底接真实现——config.bugsDeps 缺席时自 project.db 派生（归属键 = projects
    // 行 project_key；主路径 = workspaces main 行 ws_path），不退空实现。
    // b5707fe4：归属键真源解析链（assembly/project-key.ts）——本库行缺席时经 registry
    // 官方锚 get(projectId).path 派生 project_key 并惰性回写归属行；
    // registry try/catch fail-soft，派生失败 null（I5 拒写语义不变）。
    const bugsDeps = config.bugsDeps ?? {
      resolveProjectKey: createProjectKeyResolver({
        domainDb: db,
        registry: (config.registry ?? defaultRegistry()) as
          | OfficialRegistryFace
          | undefined,
        onDiag: (payload) =>
          diag(`[project-bugs] ${payload.level}: ${payload.message}`),
      }),
      resolveMainPath: (projectId: string): string =>
        db.repos.workspaces.getMain(projectId)?.wsPath ?? '',
    }
    return {
      ...base,
      bugs: (() => {
        const deps = bugsDeps
        return () =>
          createBugsService({
            bugs: db.repos.bugs,
            resolveProjectKey: deps.resolveProjectKey,
            resolveMainPath: deps.resolveMainPath,
            // P1-3：bugs 域失败路径诊断——diag 单源透传（level 随载荷分流）
            onDiag: (payload) =>
              diag(`[project-bugs] ${payload.message}`, payload.level),
          }) as BugsServicePort
      })(),
    }
  })()
  // M2：五缝 provider 表 + 查询事件应答面（forge/project-ports-query——spec/task-loop
  // 消费方查询取端口）。每次 portsOf() 现答不缓存（AGENTS 1.6 现查纪律）；单缝 provider
  // 产出失败 = 快照该键缺席。跨插件 reflect.provide/injectProjectSeam 注入面已退役。
  const { ports: portsOf } = resolveProjectSeamProviders(deps)
  const disposePortsQuery = mountPortsQueryListener(face, portsOf, diag)
  diag(
    '[project-seams] 五缝 provider 表装配完成（project-ports-query 查询应答面挂接）',
  )
  // bug 工具族注册（官方 tools 缝——fix-bug 写径挂载；db 缺席 = bugs 缝降级态，零注册）。
  // 注册名 snake_case 四员（record_bug/resolve_bug/get_bug/list_bugs——task-loop worker
  // allowlist WORKER_BUG_ESSENTIAL_TOOLS 三名词的本面兑现）。
  const bugsProvider = deps.bugs
  const disposeBugTools =
    domainDb !== undefined && typeof bugsProvider === 'function'
      ? registerBugTools(
          face,
          { db: domainDb, bugs: bugsProvider },
          (line, level) => diag(line, level),
        ).dispose
      : undefined
  // Typert 遥控器注册（官方 UI 数据第一等通道——控制器注册进根 ctx；诊断 emit 桥接
  // diagEmit 已在装配前段构建——forge 根降级/声明拉取降级/Typert 共消费）。
  try {
    const typertDeps: ForgeTypertDeps = {
      projects: deps.projects,
      bugs: deps.bugs,
      worktrees: worktreesSvcOnceOf(worktreesResident),
      // 1.32②：派生行（dsh desktop 添加项目向导）——self-derive 缝：config.tasksHome > forge 根派生 {forgeHome}/projects 两级根 +
      // lib-path 单源算法 + 碰撞三态同收口（行源 = 插件 project.db 在册 ws_path）。
      selfDerive: () =>
        createSelfDeriveOf({
          tasksHome: config.tasksHome,
          forgeHome,
          registeredWsPaths: () => {
            const db = domainDb
            if (db === undefined) return []
            return db.repos.projects
              .list()
              .map((p) => db.repos.workspaces.getMain(p.id)?.wsPath)
              .filter((ws): ws is string => typeof ws === 'string' && ws !== '')
          },
        }),
      // 基本信息区数据源（fix-1 插件自装配）：workspaceRoot 官方工作区面 + dirFacts 缝
      //（注册表三键解析——overrides.dirFacts 在场即覆写，与 forge.dirFacts 缝同源）。
      // 概览基本信息数据面零 core 服务消费（用户裁定 2026-11-13⑤）。
      dirsWorkspaceRoot: () => wsPathOf,
      dirFacts: () => config.overrides?.dirFacts ?? deps.dirFacts?.(),
      diag: (line) => {
        diag(line)
        diagEmit?.({
          event: 'typert-remote-register',
          level: 'warn',
          message: line,
        })
      },
      // 派生失败 typed 诊断发射面（AGENTS §7——event 前缀 project-derive-store-dir；
      // 与注册诊断同一 emitDiagOrFallback 桥接，缺席宿主零发射）
      diagEmit,
      // 注册后自探针缝（boot 竞速根治——1.2 复核欠账 R2-竞速支 host 半）：typertGateway
      // invoke 直探 = serve 层认领自证（注册完成行后时点即装配序判据——先于 client mount
      // 首探；gateway 缺席/调用失败 = 自探针失败诊断行，fail-soft 不阻载）。
      // bug a99a7293：官方 gateway 2.x invoke 必携 owner Peer（assertPeerLive 读 peer.signal
      // ——缺 peer 即 undefined 'signal' boot 期失败），实现归 selfProbeOf 单源。
      selfProbe: selfProbeOf(face),
    }
    registerForgeTypertRemotes(face, typertDeps)
  } catch (cause) {
    diag(
      `[project-typert] Typert 遥控器装配异常（fail-soft 不阻载）：${String(cause)}`,
    )
  }
  // forge_dirs/forge_resolve_path 双 agent 只读工具注册（官方 tools 缝——目录事实查询面；
  // 数据源 = dirs/anchors.ts 注册表单源 + dirKeys.* 反向拉取 declare merge 现查）。
  // 装配期同名守卫：tools 面已存同名定义即跳过 + diag warn（先在者胜，不缓存）。
  const pathTools = registerForgePathsTools(
    face,
    {
      face: createForgePathsToolFace({
        anchorsOf,
        // dirKeys 声明表快照（M2 数据源——声明事件维护，反射枚举退役）
        declarations: () => dirKeysTable.snapshot(),
        onDeclareDiag: declareDiag,
      }),
      resolveProjectId: createBugProjectIdResolver({ db: domainDb }),
    },
    (line, level) => diag(line, level),
  )
  // forge-paths refresh 钩子接线（声明/撤回回调 → dest 枚举重注册判据）
  refreshForgePaths = () => pathTools.refresh()
  // worktree 域插件组合装载（诊断缝透传——装配失败/能力缺席语义归插件自身 fail-soft 面）
  const disposeWorktrees = worktreePlugin(ctx, {
    diag: (line) => diag(line),
    aheadBehindTtlMs: config.aheadBehindTtlMs,
    // bug 5a9568c8：清单缓存诊断发射面随能力服务下发（宿主侧装配路径经 gitWorktree 能力消费）
    debugDiag: worktreeCacheDebugDiag,
    infoDiag: worktreeCacheInfoDiag,
  })
  // forge:tenets / forge:doc-style 两提示段安装（prompt-consolidation B3a——官方
  // systemPrompt.section 正门 + system-prompt/assemble waterfall 目录事实预渲染；
  // 注册抛 = 零注册 fail-soft 留痕）
  const disposePromptSections = installProjectPromptSections(
    face,
    (payload) => {
      diag(`[project-prompt] ${payload.message}`, payload.level)
      diagEmit?.(payload)
    },
    portsOf,
    // dirKeys 声明表快照（M2 数据源——spec.dir 条目取声明事件维护的表，反射枚举退役）
    () => dirKeysTable.snapshot(),
  )
  return () => {
    closeAllWorktreeListWatchers()
    disposeWorkspaceFollow?.()
    disposeWorkspaceStreamDiag?.()
    disposeWorktrees()
    disposeBugTools?.()
    disposePromptSections()
    disposePortsQuery()
    pathTools.dispose()
    // provider 生命周期归 scope（cordis provide 注销面由宿主管辖——本插件零自持资源）
  }
}

// ── 装配段 helper（模块级纯函数——插件工厂内零内联） ──

/**
 * dirKeys 声明表消费监听挂接（M2 dirKeys 握手——取代 watchDirKeysDeclarations 的
 * internal/service 跟随）：declared 落表（逐条形状校验单源 = lib/path dirKeyEntryShapeError
 * ——malformed/forge.* 保留名跳过 + warn，AGENTS §7 诊断面）、withdrawn 删行，变化后回调
 * （forge-paths refresh）；启动时 emitForgeDirKeysRequest 广播请求，声明方幂等补发——
 * 两种装载顺序在 apply 同步段内收敛。emit/on 缝缺席或挂接抛错 = fail-soft + warn 留痕
 * 不阻载。监听随插件 fiber 卸载级联摘除。
 */
function mountDirKeysConsumers(
  face: ProjectPluginCtx,
  table: DirKeysTable,
  diag: SeamDiag,
  onDeclareDiag: (p: {
    readonly level: 'warn'
    readonly event: string
    readonly message: string
  }) => void,
  onChanged: () => void,
): void {
  try {
    const on = (face as { on?: unknown }).on
    const emit = (face as { emit?: unknown }).emit
    const emitFace =
      typeof emit === 'function'
        ? (emit as (event: string, payload: unknown) => unknown).bind(face)
        : undefined
    if (typeof on !== 'function') {
      diag(
        '[project] ctx.on 缺席——dirKeys 声明表监听零挂接（目录声明零收敛，降级不阻载）',
        'warn',
      )
      return
    }
    const onFace: PluginEventOn = (event, handler) => {
      const off = (
        on as (this: unknown, event: string, handler: unknown) => unknown
      ).call(face, event, handler)
      return typeof off === 'function' ? () => void off() : () => {}
    }
    onForgeDirKeysDeclared(onFace, (payload) => {
      // 形状校验单源（lib/path dirKeyEntryShapeError——malformed/forge.* 保留名跳过 + warn）
      const entries: Record<string, DirKeysEntryLocal> = {}
      for (const [key, entry] of Object.entries(payload.entries)) {
        const shapeError = dirKeyEntryShapeError(key, entry)
        if (shapeError !== undefined) {
          onDeclareDiag({
            level: 'warn',
            event: 'forge-dirs-declare',
            message: `目录键声明降级：${payload.declarer} 条目 ${key} 跳过（${shapeError}）`,
          })
          continue
        }
        entries[key] = entry
      }
      table.declare(payload.declarer, entries)
      onChanged()
    })
    onForgeDirKeysWithdrawn(onFace, (payload) => {
      table.withdraw(payload.declarer)
      onChanged()
    })
    if (emitFace !== undefined) emitForgeDirKeysRequest(emitFace, {})
    else {
      diag(
        '[project] ctx.emit 缺席——dir-keys-request 广播未发出（既有声明零补收，降级不阻载）',
        'warn',
      )
    }
  } catch (cause) {
    diag(
      `[project] dirKeys 声明表监听挂接失败（fail-soft 不阻载）：${String(cause)}`,
      'warn',
    )
  }
}

/**
 * forge/project-ports-query 查询监听挂接（M2——spec/task-loop 经查询事件取五缝端口）：
 * handler 每次调用 portsOf() 现答不缓存。on 缝缺席/挂接抛错 = 零应答 fail-soft + warn
 * 留痕不阻载（消费方按查询 undefined 降级矩阵承接）。退订器随插件 disposer 级联摘除。
 */
function mountPortsQueryListener(
  face: ProjectPluginCtx,
  portsOf: () => ProjectPortsSnapshot,
  diag: SeamDiag,
): () => void {
  try {
    const on = (face as { on?: unknown }).on
    if (typeof on !== 'function') {
      diag(
        '[project-seams] ctx.on 缺席——project-ports-query 应答面零挂接（消费方查询无应答降级）',
        'warn',
      )
      return () => {}
    }
    const onFace: PluginEventOn = (event, handler) => {
      const off = (
        on as (this: unknown, event: string, handler: unknown) => unknown
      ).call(face, event, handler)
      return typeof off === 'function' ? () => void off() : () => {}
    }
    return onForgeProjectPortsQuery(onFace, () => portsOf())
  } catch (cause) {
    diag(
      `[project-seams] project-ports-query 监听挂接失败（fail-soft 不阻载）：${String(cause)}`,
      'warn',
    )
    return () => {}
  }
}

/**
 * knowledge-worktree-multi-checkout §1.1 关系表写缝工厂——WorkspacesRepo 投影成
 * WorktreeRowsFace（创建落行 / 回收删行的唯一装配位）。projectIdOfMainPath 只认
 * main 行（worktree 行不作归属锚——与 getKeyByMainPath 同判据）。
 */
function createWorktreeRowsFace(
  domainDb: ReturnType<typeof openProjectsDomainDb>,
): WorktreeRowsFace {
  const workspaces = domainDb.repos.workspaces
  return {
    projectIdOfMainPath: (mainWsPath) => {
      const row = workspaces.findByWsPath(mainWsPath)
      return row !== undefined && row.memberRole === 'main'
        ? row.projectId
        : undefined
    },
    insertWorktreeRow: (row) =>
      workspaces.insert({
        id: null,
        projectId: row.projectId,
        workspaceId: row.workspaceId,
        wsPath: row.wsPath,
        memberRole: 'worktree',
        boundAt: row.boundAt,
        createdAt: row.createdAt,
      }),
    deleteByWsPath: (wsPath) => workspaces.deleteByWsPath(wsPath),
  }
}

/**
 * Goal 4 级联删除执行面工厂（bug 702f9f11）。Git 动词唯一 = worktree-ops.deleteWorktree
 * 投影（`git worktree remove`，非 force，确认回调恒通过——删除决策归域事件跟随）；守卫②
 * 「运行中会话」判据 = 官方 durable 挂账集（put/prime 快照 sessionIds——worktrees 域
 * attachedSessionsOf 同源口径），归域侧现读；onRemoved = worktrees 域清单/解析缓存唯一
 * 失效出口。
 */
function createWorktreeCascadeFace(deps: {
  readonly onDiag: (payload: DiagEventPayload) => void
  readonly onRemoved?: ((projectRoot: string) => void) | undefined
}): () => WorktreeCascadeFace {
  return () => ({
    removeWorktree: ({ cwd, path }) =>
      deleteWorktree(cwd, path, async () => true),
    pathPresent: (wsPath) => existsSync(wsPath),
    notify: (notice) => {
      deps.onDiag({
        level: 'warn',
        event: notice.kind,
        message: notice.message,
        process: 'main',
      })
    },
    onRemoved: deps.onRemoved,
  })
}

/**
 * 会话空闲探针工厂（守卫②「非空闲」口径现证——读缝 = 官方 sessionPersistence.open
 * (id,'read') 读句柄，worktrees 域 seal/header 切片同径）：read(0,1) 取首事件切片——
 * 空会话（header-only 工件）= 零事件 false；有事件 true；读面缺席/读失败/形状劣形 =
 * undefined（域侧保守视为非空闲）。persistence 缺席 = 探针面 undefined。
 */
function createSessionIdleProbe(
  rootService: (name: string) => unknown,
): () => SessionIdleProbeFace | undefined {
  return () => {
    let persistence: unknown
    try {
      persistence = rootService('sessionPersistence')
    } catch {
      return undefined
    }
    const face = persistence as { open?: unknown } | null | undefined
    if (typeof face?.open !== 'function') return undefined
    return {
      hasEvents: async (sessionId) => {
        // 读缝 = open(id,'read') 事件切片（stat().eventCount 经实机核销不可作空判据——
        // header-only 工件亦报 1，把头行计入；0.58.6/0.58.7 实证）。方法形式调用保
        // this 接收者（0.58.9 实证：拆离调用触发后端 undefined 'ensureRootEncoding'）。
        const handle = (await (
          face as { open: (id: string, mode: string) => Promise<unknown> }
        ).open(sessionId, 'read')) as
          | {
              read?: (
                offset?: number,
                length?: number,
              ) => Promise<{ events?: readonly { type?: unknown }[] }>
              close?: () => Promise<void>
            }
          | undefined
        try {
          const page = await handle?.read?.(0, 50)
          const events = page?.events
          if (!Array.isArray(events)) return undefined
          // 非空闲判据（主会话裁决字面口径）= 已有用户/助手消息（surface message 事件）。
          // 官方自动建会话即追加 permission/preset 等预设事件（0.58.12 实机定谳）——
          // 零事件 ≠ 空会话，只认 user/message / assistant/message。
          const hasMessage = events.some((e) => {
            const t = (e as { type?: unknown } | undefined)?.type
            return t === 'user/message' || t === 'assistant/message'
          })
          return hasMessage
        } finally {
          await handle?.close?.()
        }
      },
    }
  }
}

/**
 * worktree 路径反查面工厂（bug 7cffdf64 识别真源——porcelain 现查归 lib-path project-root
 * 单源）：快照路径在 `git worktree list --porcelain` 清单内 → kind=worktree（projectRoot=
 * 主检出根=首条目，git 恒先列主检出）；路径即主检出 → kind=main（零级联）；探针失败/空
 * 清单/不在清单 = undefined（fail-soft，识别判据缺位由跟随侧 warn 留痕）。
 */
function createWorktreePathResolver(): () => WorktreePathResolverFace {
  return () => ({
    resolve: async (wsPath) => {
      const probe = resolveMainCheckoutRoot(wsPath, spawnGitWorktreePorcelain)
      if (probe.entries === undefined || probe.root === undefined)
        return undefined
      const key = normalizeFsPath(wsPath)
      if (!probe.entries.some((entry) => normalizeFsPath(entry.path) === key))
        return undefined
      return {
        kind: normalizeFsPath(probe.root) === key ? 'main' : 'worktree',
        projectRoot: probe.root,
      }
    },
  })
}

/** sessionPersistence root 锚定取法（符号键根 ?? face 双探针；缺席/异常 = undefined fail-soft——bug bf4f3851：ctx.root 属性取法触发 cordis 1.1.0 inject 门控） */
function rootServiceOf(face: ProjectPluginCtx): (name: string) => unknown {
  const typertRootFace = rootCtxOf(face) as { get?: (name: string) => unknown }
  return (name: string): unknown => {
    try {
      const value = typertRootFace.get?.(name)
      return value === undefined || value === null ? undefined : value
    } catch {
      return undefined
    }
  }
}

/** identity 扩展点装配（单源：读自身 project.db 关系表——db 缺席 = 零装配零 provide，
 *  fail-soft 退独立模式，不炸装配）。M2：装配产物返回给包内归属工厂直调（forge.projectResolution
 *  常驻工厂不再 reflect.get 包内键）；GIT_WORKTREE_IDENTITY_SERVICE 的 provide 保留给
 *  包内子插件 worktrees 域消费（包内交互）。 */
function provideWorktreeIdentity(
  face: ProjectPluginCtx,
  domainDb: ReturnType<typeof openProjectsDomainDb> | undefined,
  config: ProjectHostConfig,
  registry: RegistryFace | undefined,
  diag: SeamDiag,
): WorktreeIdentityAssembly | undefined {
  const ownPort =
    domainDb === undefined
      ? undefined
      : createProjectsServicePort({
          domainDb,
          // bug e6351546：face 惰性取法（调用期现查——同注册链口径）
          registry: () => config.registry ?? registry,
          tasksHome: config.tasksHome,
          onDiag: undefined,
        })
  if (ownPort === undefined) return undefined
  const identityFace: ForgeProjectsIdentityFace = {
    listProjects: async () => ownPort.listProjects(),
    getProject: async (id: string) => ownPort.getProject(id),
  }
  const identityProduct: WorktreeIdentityAssembly = createWorktreeIdentity(
    identityFace,
    createDiagGitIdentityPort((line) => diag(line)),
    diag,
  )
  const provide = (
    face as { provide?: (name: string, value?: unknown) => unknown }
  ).provide
  if (typeof provide !== 'function') return identityProduct
  try {
    provide.call(face, GIT_WORKTREE_IDENTITY_SERVICE, identityProduct)
  } catch (cause) {
    diag(
      `[project-seams] forgeWorktreeIdentity 自注入失败（fail-soft 退独立模式）：${String(cause)}`,
    )
  }
  return identityProduct
}

/** Typert worktrees 遥控器数据源 = 常驻 Port 投影（与 forge.worktrees 缝同实例同语义） */
function worktreesSvcOnceOf(
  resident: () => WorktreeServicePort,
): () => WorktreeRpcService {
  let cached: WorktreeRpcService | undefined
  return () => {
    if (cached !== undefined) return cached
    const port = resident() as WorktreeRpcService & WorktreeServicePort
    cached = port
    return port
  }
}

// fix-8：workspaceRegistry 具名服务 inject 声明（cordis 门内取法前置——AGENTS 1.6
// 具名服务裁决）；五缝仍经 reflect 缝注册，gitWorktree 能力缝走防御读取（异步 provide 面）。
// "tools" = 官方 dsh tools 注册缝（bug 工具族挂载正门——task-loop 同名单先例）。
// "systemPrompt" = 提示段注册缝（prompt-consolidation B3a——forge:tenets / forge:doc-style
// 两段正门，spec/knowledge/task-loop 同缝先例）。
projectPlugin.inject = ['workspaceRegistry', 'tools', 'systemPrompt'] as const

// ── host 侧装配面出口（apps/host 只留注册行，域装配符号自本包导入）──
export {
  assembleProjectHostSide,
  type ProjectHostSideAssembly,
  type ProjectHostSideDeps,
}
export {
  createWorktreeIdentity,
  type ForgeProjectsIdentityFace,
  type WorktreeIdentityAssembly,
  type WorktreeIdentityOverrides,
  type WorktreeProjectResolution,
} from './assembly/worktree-identity.js'
export {
  WORKTREE_RPC_METHODS,
  invalidateResolveCaches,
  type WorktreeRpcService,
}

export default projectPlugin
