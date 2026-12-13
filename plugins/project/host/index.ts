// @dsh-forge/project —— host 装配入口（plugin-project 1.17 五缝合拢；M2 起五缝跨插件
// 注入面退役——provider 表经 forge/project-ports-query 查询事件应答，包内消费直调）。
// 定位（AC「host/index.ts 只装配零域逻辑」）：本文件只做五缝 provider 表装配编排
// （forge.projects / forge.worktrees / forge.projectResolution / forge.bugs / forge.dirFacts
// ——常驻 + 兜底 + 覆写位装配期择优，code-design §6）；域逻辑零内联——全部归属
// host/{projects,worktrees,bugs,dirs} 域本体与 assembly/ 组装面，装配段拆分子模块
// （deps 显式传参，装配行为不变）：诊断桥+forge 根 = diag-bridge、project.db = domain-db、
// ctx 服务取法 = ctx-service-faces、dirKeys 表 = dir-keys-wiring、workspace 域缝合 =
// workspace-glue、五缝查询/bug 工具 = ports-query、五缝 deps = seam-deps、Typert =
// typert-wiring、工具面与组合装载 = surface-tools、worktrees 常驻 = worktrees-port。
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
import {
  answerForgePluginPresenceQueries,
  forgePresenceProbeOf,
  type PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import { consoleDiagFallback } from '@dsh-forge/lib-diag'
import { assertInstallMutex } from '@dsh-forge/lib-util/install-mutex'
import { createAssemblyBootstrap } from './assembly/diag-bridge.js'
import {
  createDefaultRegistryFace,
  createWorkspacePathOf,
  readGitWorktreeCapability,
  rootServiceOf,
  type ProjectPluginCtx,
} from './assembly/ctx-service-faces.js'
import {
  openDomainDbOrFallback,
  type ProjectsDomainDb,
} from './assembly/domain-db.js'
import { createDirKeysWiring } from './assembly/dir-keys-wiring.js'
import { attachWorkspaceFollowers } from './assembly/workspace-glue.js'
import { buildProjectSeamDeps } from './assembly/seam-deps.js'
import { mountSeamPorts, mountBugTools } from './assembly/ports-query.js'
import { mountTypertRemotes } from './assembly/typert-wiring.js'
import { mountSurfaceTools } from './assembly/surface-tools.js'
import {
  createWorktreeRowsFace,
  createWorktreesResident,
  type WorktreesRegistryFace,
} from './assembly/worktrees-port.js'
import {
  createDiagGitIdentityPort,
  createWorktreeIdentity,
  type ForgeProjectsIdentityFace,
  type WorktreeIdentityAssembly,
} from './assembly/worktree-identity.js'
import { createProjectsServicePort } from './assembly/projects-port.js'
import type { SeamDiag } from './assembly/seams.js'
import { createSelfAnchorsOf } from './dirs/self-anchors.js'
// 单行装载 = 五缝注册 + worktree 域插件（gitWorktree 能力服务 provide，组合装载归
// assembly/surface-tools.ts）——git 缺席 fail-soft 不生效语义归插件启动检测。
import {
  GIT_WORKTREE_IDENTITY_SERVICE,
  closeAllWorktreeListWatchers,
} from './worktrees/index.js'
import type { OfficialRegistryFace } from './projects/registry-adapter.js'

/** cordis 插件装载形态（loader 只认 default 导出函数）。ctx = 官方 Context + Typert 窄面交集 */
interface ProjectPlugin {
  (ctx: ProjectPluginCtx, config?: ProjectHostConfig): () => void
  inject: readonly string[]
}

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
  ctx: ProjectPluginCtx,
  config: ProjectHostConfig = {},
): (() => void) => {
  // INV-3 安装互斥 loud-fail 守卫（bug ef3e92ea）——首查；M2 在场问询双向同步完成，不跨 await。
  const presenceOn = (ctx as { readonly on?: PluginEventOn }).on
  if (presenceOn !== undefined) {
    answerForgePluginPresenceQueries(presenceOn.bind(ctx), 'project')
  }
  assertInstallMutex(
    ctx,
    config,
    '@dsh-forge/project',
    forgePresenceProbeOf(ctx),
  )
  const face = ctx
  // 诊断兜底按级分流（bug 7ba48c55 判例：error → console.error、其余 → console.warn）。
  const diag: SeamDiag = config.diag ?? consoleDiagFallback
  // 装配前段单点：诊断 emit 桥接 + 清单缓存诊断面 + 声明拉取降级诊断 + forge 根解析。
  const bootstrap = createAssemblyBootstrap(face, config, diag)

  // dirKeys 声明表装配（M2 dirKeys 握手——declared/withdrawn 事件维护 + refresh 钩子缝）
  const dirKeys = createDirKeysWiring(face, diag, bootstrap.declareDiag)
  // project.db 打开（装配期一次；I4 拒开/文件异常 = fail-soft 退兜底——domain-db.ts 单点）
  const domainDb = openDomainDbOrFallback(config, diag)
  // ctx 服务取法面（registry 官方原语投影 / workspace 主检出路径解析——faces 单点）
  const defaultRegistry = createDefaultRegistryFace(face)
  const wsPathOf = createWorkspacePathOf({
    domainDb,
    registryOf: () => config.registry ?? defaultRegistry,
  })
  // identity 扩展点装配（读自身 project.db 关系表；db 缺席 = 零装配零 provide 退独立模式）。
  const identityResolution = provideWorktreeIdentity(
    face,
    domainDb,
    config,
    defaultRegistry,
    diag,
  )

  // workspace 域事件跟随与全量诊断留痕（workspace-glue.ts 单点——域逻辑归 projects/*）。
  const { disposeWorkspaceFollow, disposeWorkspaceStreamDiag } =
    attachWorkspaceFollowers(face, {
      domainDb,
      diag,
      diagEmit: bootstrap.diagEmit,
      registryOf: () => defaultRegistry,
    })

  // worktrees 常驻工厂（worktrees-port.ts 组装面；关系表写缝 = 归属正源，db 缺席 = 零行降级）。
  const worktreesResident = createWorktreesResident({
    gitWorktree: () => readGitWorktreeCapability(face),
    workspaceRegistry:
      (config.registry as WorktreesRegistryFace | undefined) ?? defaultRegistry,
    rootService: rootServiceOf(face),
    onDiag: diag,
    aheadBehindTtlMs: config.aheadBehindTtlMs,
    debugDiag: bootstrap.worktreeCacheDebugDiag,
    infoDiag: bootstrap.worktreeCacheInfoDiag,
    worktreeRows:
      domainDb !== undefined ? createWorktreeRowsFace(domainDb) : undefined,
  })
  // 三运行时事实自装配（forge-dirs-unification §2.4/§2.6，workspaceRoot/projectRoot 归拢规范化）。
  const anchorsOf = createSelfAnchorsOf({
    wsPathOf,
    forgeHome: bootstrap.forgeHome,
  })
  // 五缝 deps + 查询应答面（portsOf() 现答不缓存——AGENTS 1.6 现查纪律）。
  const seamDeps = buildProjectSeamDeps(config, {
    domainDb,
    worktreesResident,
    identityResolution,
    anchorsOf,
    dirKeysTable: dirKeys.table,
    diag,
    declareDiag: bootstrap.declareDiag,
    registryOf: () => config.registry ?? defaultRegistry,
  })
  const { portsOf, disposePortsQuery } = mountSeamPorts(face, seamDeps, diag)
  const disposeBugTools = mountBugTools(face, {
    domainDb,
    bugsProvider: seamDeps.bugs,
    diag,
  })
  // Typert 遥控器注册（官方 UI 数据第一等通道——typert-wiring.ts 单点，fail-soft 不阻载）。
  mountTypertRemotes(face, {
    config,
    forgeHome: bootstrap.forgeHome,
    domainDb,
    wsPathOf,
    seamDeps,
    worktreesResident,
    diag,
    diagEmit: bootstrap.diagEmit,
  })
  // 工具面与组合装载（forge_dirs 双工具 + worktree 域插件 + 提示段——surface-tools.ts 单点）
  const surface = mountSurfaceTools(face, {
    config,
    domainDb,
    anchorsOf,
    dirKeysTable: dirKeys.table,
    declareDiag: bootstrap.declareDiag,
    diag,
    diagEmit: bootstrap.diagEmit,
    worktreeCacheDebugDiag: bootstrap.worktreeCacheDebugDiag,
    worktreeCacheInfoDiag: bootstrap.worktreeCacheInfoDiag,
    portsOf,
    setRefreshForgePaths: dirKeys.setRefreshForgePaths,
  })
  return () => {
    closeAllWorktreeListWatchers()
    disposeWorkspaceFollow?.()
    disposeWorkspaceStreamDiag()
    surface.disposeWorktrees()
    disposeBugTools?.()
    surface.disposePromptSections()
    disposePortsQuery()
    surface.disposePathTools()
  }
}
// ── 装配段 helper（模块级纯函数——插件工厂内零内联） ──

/** identity 扩展点装配（单源：读自身 project.db 关系表——db 缺席 = 零装配零 provide，
 *  fail-soft 退独立模式，不炸装配）。M2：装配产物返回给包内归属工厂直调（forge.projectResolution
 *  常驻工厂不再 reflect.get 包内键）；GIT_WORKTREE_IDENTITY_SERVICE 的 provide 保留给
 *  包内子插件 worktrees 域消费（包内交互）。 */
function provideWorktreeIdentity(
  face: ProjectPluginCtx,
  domainDb: ProjectsDomainDb | undefined,
  config: ProjectHostConfig,
  registry: OfficialRegistryFace | undefined,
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
  const provide = face.provide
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
} from './assembly/host-side.js'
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
} from './worktrees/rpc-service.js'

export default projectPlugin
