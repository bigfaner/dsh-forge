// host/assembly · typert-remotes.ts ——forge:* 五族 UI 数据通路（官方 Typert Remote namespace =
// 官方 UI 数据第一等通道；官方 ui-settings-* / ForgePanelController 动态插件先例同形态背书）。
//
// 形态（typert strict 迁移  落地——@Remote 装饰器源码形态，U1 消解）：
//   TypertRemoteService 子类 + @Remote 方法装饰器（namespace 经 super 第三参覆写，
//   serviceKey = 既有宿主服务键命名），gateway SRC 发现路径（api/gateway/src/index.ts:
//   891-917）从函数签名解析参数面、codec 全 src-json（JSON 安全校验），端点 =
//   `<namespace>/<method>`；`signal` 尾参 = cancellation（gateway:925-938）。
//   装饰器即 @Remote 的源码形态本体（协议 addMarkerInitializer 消费 context 四面），
//   生成器 WorkspaceAnalyzer.collectInvocations 以此为取材面——构建期 typert 工件
//   （./typert + ./remote）与运行期 gateway SRC 发现共用同一取材真源。
//
// vitest 装饰器适配：vitest 5 转换器（vite 8 oxc）不支持标准装饰器降级——
// vitest.config.ts 挂 dsh-decorators 预转换插件（ts.transpileModule 同 generator
// decoratorPlugin 形态）承担测试面装饰器降级；esbuild bundle 链同径插件见
// scripts/plugin-bundle/plugins/decorator-downlevel.mjs（经插件 scripts/bundle.config.mjs 按名引用）。
//
// 发现面铁律：gateway 只遍历根 ctx reflect.props——控制器经 rootCtx.plugin
// 注册进根 ctx（插件子 ctx 注册不可见）；生命周期归插件 fiber（dispose 级联拆卸）。
//
// 范围边界：forge:settings 族归 configForms 自有 namespace（偏好值不经本面）。
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { rootCtxOf } from '@dsh-forge/lib-util'
import { Peer } from '@deepseek-ai/dsh-client-connection'
import type { Context } from '@deepseek-ai/cordis'
import type {
  BugsServicePort,
  ProjectsServicePort,
} from '@dsh-forge/lib-api/ports'
import type {
  BugCardSummary,
  BugWorkbenchPage,
  BugWorkbenchQuery,
  GetBugQuery,
  GetBugResponse,
  ListBugsQuery,
} from '@dsh-forge/lib-api/dto/bugs'
import { summaryOfCard } from '../bugs/recurrence.js'
import type { DeriveTaskStoreDirResult } from '@dsh-forge/lib-api/dto/forge'
import type {
  DirFactRow,
  DirFactsQuery,
  Project,
  ProjectPatch,
  RegisterProjectInput,
  RegisterResult,
  ProjectSummary,
} from '@dsh-forge/lib-api/dto/project'
import type { DirListing } from '@dsh-forge/lib-api/dto/fs'
import type {
  WorktreeAheadBehindRequest,
  WorktreeAheadBehindResult,
  WorktreeBranchesRequest,
  WorktreeBranchesResult,
  WorktreeChecksRequest,
  WorktreeChecksResult,
  WorktreeCreateRequest,
  WorktreeCreateResult,
  WorktreeDeleteRequest,
  WorktreeDeleteResult,
  WorktreeEnsureWorkspaceRequest,
  WorktreeEnsureWorkspaceResult,
  WorktreeListRequest,
  WorktreeListResult,
  WorktreeResolveRequest,
  WorktreeResolveResult,
  WorktreeSealRequest,
  WorktreeSealResult,
  WorktreeSelectRequest,
  WorktreeSelectResult,
} from '@dsh-forge/lib-api/dto/worktree'
import type { DirFactsPort } from '@dsh-forge/lib-api/ports'
import { forgeDirOfWorkspace } from '../dirs/anchors.js'
import { canonicalizePath } from '@dsh-forge/lib-path'
import { asRemoteErrorShape } from '../projects/errors.js'
import { readdir } from 'node:fs/promises'
import type { Dirent } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, resolve } from 'node:path'
import type { WorktreeRpcService } from '../worktrees/service.js'

/** 封存 follow 流重估间隔 ms（外部事实源——git/盘面无事件源，轮询收敛为快照推送） */
export const SEAL_FOLLOW_INTERVAL_MS = 3_000

type DeriveTaskStoreDirFace = (
  workspaceDir: string,
) => Promise<DeriveTaskStoreDirResult>

type WorkspaceRootFace = (projectId: string) => Promise<string | null>

export type LazyDomainService = () => DeriveTaskStoreDirFace | undefined

type LazyWorkspaceRootService = () => WorkspaceRootFace | undefined

/** 五族控制器依赖缝（工厂惰性——缺族 = 该 namespace 不注册，不空挂） */
export interface ForgeTypertDeps {
  readonly projects?: () => ProjectsServicePort | undefined
  readonly bugs?: () => BugsServicePort | undefined
  readonly worktrees?: () => WorktreeRpcService | undefined
  /** 单装态自 derivation 兜底（self-derive 缝——派生行唯一实现；tasksHome 双缺 = typed unavailable） */
  readonly selfDerive?: LazyDomainService
  /** workspaceRoot 解析缝（projectId → 工作区根插件自装配：官方宿主工作区面，零 core face），缺席 typed unavailable */
  readonly dirsWorkspaceRoot?: LazyWorkspaceRootService
  /** DirFactsPort 缝（注册表解析——project.docs_dir / project.tmp_dir / project.worktrees_dir 等无参键行事实源），缺席 typed unavailable */
  readonly dirFacts?: () => DirFactsPort | undefined
  /** followSeal 重估间隔 ms（缺省 SEAL_FOLLOW_INTERVAL_MS——单测注入收敛节拍） */
  readonly followIntervalMs?: number
  /** 诊断缝（装配/降级留痕——缺席 console 兜底，client 束豁免面同插件先例） */
  readonly diag?: (line: string) => void
  /** typed 诊断发射缝（AGENTS §7——派生失败等错误源 typed emit，event 用功能域前缀；缺席零发射） */
  readonly diagEmit?: (payload: {
    readonly level: 'warn'
    readonly event: string
    readonly message: string
  }) => void
  /**
   * 注册后自探针缝（boot 竞速根治——复核欠账 R2-竞速支 host 半）：typertGateway
   * invoke 直探（serve 层认领自证——装配序要求注册先于 gateway 首个 /api 探测，F3
   * srcClaims 记忆化规避锚）。缺席 = 跳过（非 cordis gateway 宿主/测试面）。
   */
  readonly selfProbe?: (namespace: string, method: string) => Promise<void>
}

/** 注册结果（可观测面——registered = 根 ctx 装上的 namespace；degraded = 缺族未装清单；
 *  pending = inject 生命周期绑挂起中（服务后到经重绑补入 registered）） */
export interface ForgeTypertRegistration {
  readonly registered: readonly string[]
  readonly degraded: readonly string[]
  readonly pending: readonly string[]
}

/**
 * typed unavailable message 模板（前置修显式化——message 字面量钉单源：
 * 实现与测试 pin 同引本函数，漂移在类型层可见）。
 */
export function unavailableMessage(method: string, family: string): string {
  return `forge.${family} ${method} unavailable（本宿主缺 ${family} 域服务面）`
}

/** typed unavailable（族服务缺席——调用期诚实拒绝，非注册期静默空挂） */
function unavailable(method: string, family: string): Error {
  return new Error(unavailableMessage(method, family))
}

/** 未知抛错归一（gateway SRC 对任意抛错折叠 RemoteFailure——本面保 message 可读） */
function messageOf<T>(cause: T): string {
  return cause instanceof Error ? cause.message : String(cause)
}

// ── forge:projects 族（ProjectsServicePort 读/写窄面——UI 消费切片 list/register）──

/** forgeProjects namespace 控制器（serviceKey = forgeProjectsController——官方 settingsController 同型） */
export class ForgeProjectsRemote extends TypertRemoteService {
  private readonly port: () => ProjectsServicePort | undefined
  private readonly selfDerive: LazyDomainService
  private readonly diagEmit: ForgeTypertDeps['diagEmit']

  constructor(ctx: Context, deps: ForgeTypertDeps) {
    super(ctx, 'forgeProjectsController', { namespace: 'forgeProjects' })
    this.port = deps.projects ?? (() => undefined)
    this.selfDerive = deps.selfDerive ?? (() => undefined)
    this.diagEmit = deps.diagEmit
  }

  /** 项目清单（UI 台账/选择器数据源） */
  @Remote
  async list(signal?: AbortSignal): Promise<ProjectSummary[]> {
    signal?.throwIfAborted()
    const port = this.port()
    if (port === undefined) throw unavailable('list', 'projects')
    return await port.listProjects()
  }

  /** 注册项目（add-project 流程写面）。typed 抛错经边界缝翻译官方 RemoteError 形过网关 */
  @Remote
  async register(
    input: RegisterProjectInput,
    signal?: AbortSignal,
  ): Promise<RegisterResult> {
    signal?.throwIfAborted()
    const port = this.port()
    if (port === undefined) throw unavailable('register', 'projects')
    try {
      return await port.registerProject(input)
    } catch (cause) {
      throw asRemoteErrorShape(cause)
    }
  }

  /**
   * 任务库派生行（lib-path 单源真派生端点——唯一实现 self-derive 缝）：selfDerive
   * 插件自链（tasksHome 两级解析与官方 forge.project_home 锚同口径：
   * config.tasksHome > forge 根派生 {forgeHome}/projects）；缺席 = typed unavailable
   * 诚实拒绝。零 core 委托缝——core 服务键在场也不读。
   * 派生失败 fail-soft 观测面（AGENTS §7）：typed 错误原样上抛（UI 派生行降级「—」）+
   * diagEmit event=project-derive-store-dir 留痕——失败不静默，成功路径零发射。
   */
  @Remote
  async deriveTaskStoreDir(
    workspaceDir: string,
    signal?: AbortSignal,
  ): Promise<DeriveTaskStoreDirResult> {
    signal?.throwIfAborted()
    try {
      const fallback = this.selfDerive()
      if (fallback === undefined)
        throw unavailable('deriveTaskStoreDir', 'projects')
      return await fallback(workspaceDir)
    } catch (cause) {
      this.diagEmit?.({
        level: 'warn',
        event: 'project-derive-store-dir',
        message: `deriveTaskStoreDir 派生失败（typed 上抛，UI 派生行降级）：${messageOf(cause)}`,
      })
      throw asRemoteErrorShape(cause)
    }
  }

  /** 项目行变更（sidebar 五功能写面：rename/archived/sortOrders patch——host 权威 registry 写入）。typed 抛错同径翻译 */
  @Remote
  async update(
    id: string,
    patch: ProjectPatch,
    signal?: AbortSignal,
  ): Promise<Project> {
    signal?.throwIfAborted()
    const port = this.port()
    if (port === undefined) throw unavailable('update', 'projects')
    try {
      return await port.updateProject(id, patch)
    } catch (cause) {
      throw asRemoteErrorShape(cause)
    }
  }
}

// ── forge:bugs 族（BugsServicePort list 读面；变更读面归宿主 git 面）──

export class ForgeBugsRemote extends TypertRemoteService {
  private readonly port: () => BugsServicePort | undefined
  private readonly diagEmit: ForgeTypertDeps['diagEmit']

  constructor(ctx: Context, deps: ForgeTypertDeps) {
    super(ctx, 'forgeBugsController', { namespace: 'forgeBugs' })
    this.port = deps.bugs ?? (() => undefined)
    this.diagEmit = deps.diagEmit
  }

  /** Bug 台账清单（现查读面——列表轻投影：大文本字段不回，详情走 get 单条全卡） */
  @Remote
  async list(
    query: ListBugsQuery,
    signal?: AbortSignal,
  ): Promise<BugCardSummary[]> {
    signal?.throwIfAborted()
    const port = this.port()
    if (port === undefined) throw unavailable('list', 'bugs')
    return (await port.listBugs(query)).map(summaryOfCard)
  }

  @Remote
  async get(query: GetBugQuery, signal?: AbortSignal): Promise<GetBugResponse> {
    signal?.throwIfAborted()
    const port = this.port()
    if (port === undefined) throw unavailable('get', 'bugs')
    return await port.getBug(query)
  }

  @Remote
  async workbenchPage(
    query: BugWorkbenchQuery,
    signal?: AbortSignal,
  ): Promise<BugWorkbenchPage> {
    signal?.throwIfAborted()
    const port = this.port()
    if (port === undefined) throw unavailable('workbenchPage', 'bugs')
    try {
      return await port.bugWorkbenchPage(query)
    } catch (cause) {
      this.diagEmit?.({
        level: 'warn',
        event: 'project-bugs-workbench-page',
        message: `workbenchPage 读失败（projectId=${query.projectId} limit=${query.limit ?? ''}）：${messageOf(cause)}`,
      })
      throw cause
    }
  }
}

// ── forge:fs 族（本机只读目录列举——node:fs 宿主自有能力，宿主 ipc 同缝）──

/**
 * 列举目录（canonical 化 = path.resolve——调用方以此为对账基准）。
 * 子目录 + 纯文件混合入列（DirEntry.kind 类型区分——符号链接目录不入列，P1 口径）；
 * 名称序（混合统一按名排序——子目录相对次序与既有契约一致）。
 * @param dirPath - 缺省 = 用户主目录（浏览器起始态）
 */
export async function listDir(
  dirPath: string | undefined,
  signal?: AbortSignal,
): Promise<DirListing> {
  signal?.throwIfAborted()
  const target =
    typeof dirPath === 'string' && dirPath !== '' ? resolve(dirPath) : homedir()
  let dirents: readonly Dirent[]
  try {
    dirents = await readdir(target, { withFileTypes: true })
  } catch (cause) {
    throw new Error(`目录不可达：${target}（${messageOf(cause)}）`)
  }
  const entries = dirents
    .filter((dirent) => dirent.isDirectory() || dirent.isFile())
    .map((dirent) => ({
      name: dirent.name,
      path: resolve(target, dirent.name),
      kind: dirent.isDirectory() ? ('dir' as const) : ('file' as const),
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  const parent = dirname(target)
  return {
    path: target,
    parentPath: parent === target ? null : parent,
    entries,
  }
}

export class ForgeFsRemote extends TypertRemoteService {
  constructor(ctx: Context) {
    super(ctx, 'forgeFsController', { namespace: 'forgeFs' })
  }

  /** 目录列举（add-project 浏览器 + spec-tab 文档列举数据源——只读，混合入列） */
  @Remote
  async listDir(
    dirPath: string | undefined,
    signal?: AbortSignal,
  ): Promise<DirListing> {
    return await listDir(dirPath, signal)
  }

  /**
   * 路径 canonical 化（官方 createWorkspace 经 fs.realpath canonical 化，
   * 落地判据须以 canonical 对账；插件自有 host 通道复用 lib-path 单源，不经 forgeProjects
   * 服务键）。realpath native 收敛 junction/subst/8.3/大小写（canonical-path.ts 同口径）；
   * 不可达 fail-soft 原样返回。
   */
  @Remote
  async canonicalize(path: string, signal?: AbortSignal): Promise<string> {
    signal?.throwIfAborted()
    return canonicalizePath(path)
  }
}

// ── forge:dirs 族（基本信息区 2026-11-13——forge 相关目录行 host 侧解析后 Typert 下发，
//    UI 面只渲染零拼接；数据源 = dirFacts 缝全量键表（ForgeDirs 声明派生——host 面零写死
//    键清单，展示/隐藏规则归界面层））──

export class ForgeDirsRemote extends TypertRemoteService {
  private readonly wsRoot: LazyWorkspaceRootService
  private readonly dirFacts: () => DirFactsPort | undefined

  constructor(ctx: Context, deps: ForgeTypertDeps) {
    super(ctx, 'forgeDirsController', { namespace: 'forgeDirs' })
    this.wsRoot = deps.dirsWorkspaceRoot ?? (() => undefined)
    this.dirFacts = deps.dirFacts ?? (() => undefined)
  }

  /** projectId → 工作区根（fail-soft——解析面缺席/抛错/空值 = null 行，UI 呈「—」不阻断） */
  private async workspaceRootOf(projectId: string): Promise<string | null> {
    const face = this.wsRoot()
    if (typeof face !== 'function') return null
    try {
      const value = await face(projectId)
      return typeof value === 'string' && value !== '' ? value : null
    } catch {
      return null
    }
  }

  /**
   * 基本信息区目录事实行（插件自装配——workspaceRoot 经插件工作区面，
   * forgeDir = workspaceRoot/.forge 插件内 joinDirSegment 派生；键表行 = dirFacts 缝
   * 全量键表（声明派生零写死清单）。逐行 fail-soft，项目行缺席 = null。
   */
  @Remote
  async facts(
    query: DirFactsQuery,
    signal?: AbortSignal,
  ): Promise<DirFactRow[]> {
    signal?.throwIfAborted()
    const dirFactsPort = this.dirFacts()
    const wsPath = await this.workspaceRootOf(query.projectId)
    if (wsPath === null && dirFactsPort === undefined) {
      throw unavailable('facts', 'dirs')
    }
    const forgeDir = wsPath === null ? null : forgeDirOfWorkspace(wsPath)
    const rows: DirFactRow[] = [
      { dirKey: 'workspaceRoot', dir: wsPath, description: '项目工作区根' },
      {
        dirKey: 'forgeDir',
        dir: forgeDir,
        description: '本工作区 .forge 目录',
      },
    ]
    if (dirFactsPort !== undefined) {
      // 键表全量行（声明派生）——查询失败 = 该段 fail-soft 留空，不阻断项目行
      try {
        const facts = await dirFactsPort.listAnchors(query.projectId)
        for (const fact of facts)
          rows.push({
            dirKey: fact.dirKey,
            dir: fact.dir,
            description: fact.description,
          })
      } catch {
        // 键表解析缺席/失败（依赖键缺席等）= 键表段零行，UI 呈项目行
      }
    }
    return rows
  }
}

// ── forge:worktree 族（WorktreeRpcService 全量委托 + 封存 follow 流）──

export class ForgeWorktreeRemote extends TypertRemoteService {
  private readonly svc: () => WorktreeRpcService | undefined
  private readonly intervalMs: number

  constructor(ctx: Context, deps: ForgeTypertDeps) {
    super(ctx, 'forgeWorktreeController', { namespace: 'forgeWorktree' })
    this.svc = deps.worktrees ?? (() => undefined)
    this.intervalMs = deps.followIntervalMs ?? SEAL_FOLLOW_INTERVAL_MS
  }

  private service(): WorktreeRpcService {
    const svc = this.svc()
    if (svc === undefined) throw unavailable('*', 'worktree')
    return svc
  }

  @Remote
  async list(
    query: WorktreeListRequest,
    signal?: AbortSignal,
  ): Promise<WorktreeListResult> {
    signal?.throwIfAborted()
    return await this.service().list(query)
  }

  @Remote
  async create(
    query: WorktreeCreateRequest,
    signal?: AbortSignal,
  ): Promise<WorktreeCreateResult> {
    signal?.throwIfAborted()
    return await this.service().create(query)
  }

  /** 删除（contracts delete 动词——域实现名 remove，exportName 别名投影） */
  @Remote('delete')
  async remove(
    query: WorktreeDeleteRequest,
    signal?: AbortSignal,
  ): Promise<WorktreeDeleteResult> {
    signal?.throwIfAborted()
    return await this.service().remove(query)
  }

  @Remote
  async aheadBehind(
    query: WorktreeAheadBehindRequest,
    signal?: AbortSignal,
  ): Promise<WorktreeAheadBehindResult> {
    signal?.throwIfAborted()
    return await this.service().aheadBehind(query)
  }

  @Remote
  async branches(
    query: WorktreeBranchesRequest,
    signal?: AbortSignal,
  ): Promise<WorktreeBranchesResult> {
    signal?.throwIfAborted()
    return await this.service().branches(query)
  }

  @Remote
  async checks(
    query: WorktreeChecksRequest,
    signal?: AbortSignal,
  ): Promise<WorktreeChecksResult> {
    signal?.throwIfAborted()
    return await this.service().checks(query)
  }

  /** 封存判定快照（单发读面——chip 重建等现查消费） */
  @Remote
  async seal(
    query: WorktreeSealRequest,
    signal?: AbortSignal,
  ): Promise<WorktreeSealResult> {
    signal?.throwIfAborted()
    return await this.service().seal(query)
  }

  /**
   * 封存态 follow 流（mode:'stream'——封存通知推流化）：先 yield 完整 baseline，
   * 后随快照变化逐帧增量（快照钩 = JSON 全量比对，变才 yield）。封存态事实源 = git/盘面
   * （无领域事件源），收敛为定时重估推送——重估间隔 SEAL_FOLLOW_INTERVAL_MS。
   */
  @Remote({ mode: 'stream' })
  async *followSeal(
    query: WorktreeSealRequest,
    signal?: AbortSignal,
  ): AsyncIterable<WorktreeSealResult> {
    const svc = this.service()
    let last = ''
    let first = true
    while (first || signal?.aborted !== true) {
      first = false
      const snapshot = await svc.seal(query)
      const json = JSON.stringify(snapshot)
      if (json !== last) {
        last = json
        yield snapshot
      }
      if (signal?.aborted === true) return
      await sealFollowDelay(signal, this.intervalMs)
    }
  }

  @Remote
  async select(
    query: WorktreeSelectRequest,
    signal?: AbortSignal,
  ): Promise<WorktreeSelectResult> {
    signal?.throwIfAborted()
    return await this.service().select(query)
  }

  @Remote
  async selected(
    query: { readonly projectRoot: string },
    signal?: AbortSignal,
  ): Promise<{ readonly path?: string }> {
    signal?.throwIfAborted()
    return await this.service().selected(query)
  }

  @Remote
  async ensureWorkspace(
    query: WorktreeEnsureWorkspaceRequest,
    signal?: AbortSignal,
  ): Promise<WorktreeEnsureWorkspaceResult> {
    signal?.throwIfAborted()
    return await this.service().ensureWorkspace(query)
  }

  /** 批量归属解析（sidebar 树分组/概览锚定——身份归并单点； Typert 正典通路） */
  @Remote
  async resolve(
    query: WorktreeResolveRequest,
    signal?: AbortSignal,
  ): Promise<WorktreeResolveResult> {
    signal?.throwIfAborted()
    return await this.service().resolve(query)
  }
}

/** follow 流节拍（abort 感知 sleep——取消即出循环，不悬空 fiber） */
function sealFollowDelay(
  signal: AbortSignal | undefined,
  intervalMs: number,
): Promise<void> {
  return new Promise((resolveDelay) => {
    if (signal?.aborted === true) {
      resolveDelay()
      return
    }
    const timer = setTimeout(finish, intervalMs)
    const onAbort = (): void => finish()
    function finish(): void {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      resolveDelay()
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

// ── 装配（根 ctx plugin 注册——gateway SRC 发现面 = 根 ctx reflect.props）──

/** 插件 ctx 窄面（根 ctx 取法走符号键 rootCtxOf：ctx.root 属性访问触发 cordis 1.1.0 inject 门控；非 ctx 形入参退自身） */
export interface TypertAssemblyCtxFace {
  plugin?(plugin: {
    name: string
    apply: (scope: Context) => void
  }): ReturnType<Context['plugin']>
  /** cordis inject 生命周期缝（官方机械——deps 在场激活 cb、后到补激活、撤回随 fiber 退） */
  inject?(
    deps: readonly string[],
    cb: (scope: Context) => void,
  ): ReturnType<Context['inject']>
  get?<T>(name: string): T | undefined
}

/** 控制器注册表（namespace → 工厂——缺族不注册，不空挂；injectKey = cordis inject
 *  生命周期绑族（core 域服务 provide 时点可晚于本装配：apply 时点
 *  absentWhen 探针冻结 degraded，迟到服务恒 404；改官方 inject 缝——在场激活/后到
 *  补激活/撤回随 fiber 退， conversation-views-face 同型）） */
const CONTROLLERS: readonly {
  readonly namespace: string
  readonly injectKey?: string
  readonly absentWhen?: (deps: ForgeTypertDeps) => boolean
  readonly mount: (scope: Context, deps: ForgeTypertDeps) => void
}[] = [
  {
    namespace: 'forgeProjects',
    absentWhen: (d) => d.projects?.() === undefined,
    mount: (s, d) => new ForgeProjectsRemote(s, d),
  },
  {
    namespace: 'forgeBugs',
    absentWhen: (d) => d.bugs?.() === undefined,
    mount: (s, d) => new ForgeBugsRemote(s, d),
  },
  { namespace: 'forgeFs', mount: (s) => new ForgeFsRemote(s) },
  {
    namespace: 'forgeWorktree',
    absentWhen: (d) => d.worktrees?.() === undefined,
    mount: (s, d) => new ForgeWorktreeRemote(s, d),
  },
  {
    namespace: 'forgeDirs',
    absentWhen: (d) =>
      d.dirsWorkspaceRoot?.() === undefined && d.dirFacts?.() === undefined,
    mount: (s, d) => new ForgeDirsRemote(s, d),
  },
]

/**
 * 五族 Typert Remote 控制器注册（根 ctx plugin——fiber 生命周期归宿主管辖，dispose
 * 级联拆卸；单族注册抛错只降本族 fail-soft 不阻载，诊断留痕不静默）。
 */
export function registerForgeTypertRemotes(
  ctx: TypertAssemblyCtxFace,
  deps: ForgeTypertDeps,
): ForgeTypertRegistration {
  const diag = deps.diag
  const host = rootCtxOf(ctx) ?? ctx
  const registered: string[] = []
  const degraded: string[] = []
  const pending: string[] = []
  if (typeof host.plugin !== 'function') {
    const line =
      '[project-typert] ctx.plugin 缺席——Typert 控制器不注册（非 cordis 宿主）'
    diag?.(line)
    degraded.push('assembly')
    return { registered, degraded, pending }
  }
  for (const controller of CONTROLLERS) {
    const inject = host.inject
    if (controller.injectKey !== undefined && typeof inject === 'function') {
      // 生命周期绑（官方 ctx.inject 缝——服务在场同步激活、后到补激活、撤回随 fiber 退；
      // 挂起期 namespace 不认领 = 官方 web 舞台真缺席诚实降级 404 语义不变）。
      pending.push(controller.namespace)
      degraded.push(controller.namespace)
      inject.call(host, [controller.injectKey], (scope) => {
        try {
          if (scope.reflect.get(controller.injectKey!) === undefined) return
          host.plugin!({
            name: `project-typert-${controller.namespace}`,
            apply: (pluginScope: Context) => {
              controller.mount(pluginScope, deps)
            },
          })
          registered.push(controller.namespace)
          diag?.(
            `[project-typert] 迟到重绑：${controller.namespace} 服务在场认领（inject 生命周期缝）`,
          )
        } catch (cause) {
          const line = `[project-typert] ${controller.namespace} 激活失败——本族降级（fail-soft 不阻载）：${messageOf(cause)}`
          diag?.(line)
        }
      })
      continue
    }
    if (controller.absentWhen?.(deps) === true) {
      degraded.push(controller.namespace)
      continue
    }
    try {
      host.plugin({
        name: `project-typert-${controller.namespace}`,
        apply: (scope: Context) => {
          controller.mount(scope, deps)
        },
      })
      registered.push(controller.namespace)
    } catch (cause) {
      const line = `[project-typert] ${controller.namespace} 注册抛错——本族降级（fail-soft 不阻载）：${messageOf(cause)}`
      diag?.(line)
      degraded.push(controller.namespace)
    }
  }
  diag?.(
    `[project-typert] Typert 遥控器注册完成：registered=[${registered.join(', ')}] degraded=[${degraded.join(', ')}] pending-inject=[${pending.join(', ')}]`,
  )
  // 注册后自探针（boot 竞速根治）：完成行后立即经 gateway invoke 直探 forgeProjects/list
  // ——serve 层认领自证（零副作用读面）；装配序判据 = 本探针时点晚于注册、早于 client
  // mount 首探。fail-soft：结果只落诊断（ok=info 形完成行、失败=失败因），不阻载。
  if (
    typeof deps.selfProbe === 'function' &&
    registered.includes('forgeProjects')
  ) {
    void Promise.resolve()
      .then(() => deps.selfProbe!('forgeProjects', 'list'))
      .then(
        () =>
          diag?.(
            '[project-typert] 注册后自探针 ok：forgeProjects/list（serve 层认领在场）',
          ),
        (cause) =>
          diag?.(
            `[project-typert] 注册后自探针失败：forgeProjects/list——${messageOf(cause)}`,
          ),
      )
  }
  return { registered, degraded, pending }
}

// 官方 typertGateway invoke 消费窄面（gateway 2.x invokePrepared 入参形状——args 无损 JSON 参数表）
interface TypertGatewayFace {
  invoke(request: {
    readonly namespace: string
    readonly method: string
    readonly args: Record<string, never>
    readonly peer: Peer
  }): Promise<void>
}

/**
 * 注册后自探针缝实现（官方 gateway 2.x `invoke` 请求必携 Peer：
 * prepareInvocation 首行 `assertPeerLive(request.peer)` 读 `peer.signal`，缺 peer 即
 * 「Cannot read properties of undefined (reading 'signal')」）。owner Peer 经官方
 * dsh-client-connection 正门构造（principal kind = owner——宿主浏览器连接同型），
 * 探针结算即 dispose（scope fiber 随 root ctx 生命周期兜底回收，零悬空 Peer）。
 */
export function selfProbeOf(
  face: TypertAssemblyCtxFace,
): NonNullable<ForgeTypertDeps['selfProbe']> {
  const root = rootCtxOf(face) as TypertAssemblyCtxFace & Context
  return async (namespace, method) => {
    let gateway: TypertGatewayFace | undefined
    try {
      gateway = root.get?.<TypertGatewayFace>('typertGateway')
    } catch {
      gateway = undefined
    }
    const invoke = gateway?.invoke
    if (invoke === undefined) {
      throw new Error('typertGateway 服务缺席——serve 层认领不可达')
    }
    const peer = new Peer(root, { principal: { kind: 'owner' } })
    try {
      // receiver 保真调用（cordis/gateway Service 方法解绑 this 即崩——原型链 invokePrepared
      // 取不到；方法调用形态判例同 task-loop reflect.provide）
      return await Reflect.apply(invoke, gateway, [
        { namespace, method, args: {}, peer },
      ])
    } finally {
      await peer.dispose()
    }
  }
}
