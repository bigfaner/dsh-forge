// host/prompt · forge:tenets / forge:doc-style 两段注册与目录事实现查（prompt-consolidation
// design 二/三/4.1）：目录事实在 project 内直取（portsOf() 五缝端口快照 + 目录键声明注册表
// 现查），绝对路径渲染落官方 `system-prompt/assemble` waterfall；端口缺席/现查失败 = 段文本
// 保持相对根记法，降级不阻载。在场性每次求值现查零缓存（AGENTS 1.6）。

import { dirname, join } from 'node:path'
import type {
  PromptPresentation,
  SystemPrompt,
} from '@deepseek-ai/dsh-system-prompt'
import type { ProjectPortsSnapshot } from '@dsh-forge/lib-api/plugin-events'
import type {
  DirFactsPort,
  ProjectResolutionPort,
  ProjectsServicePort,
} from '@dsh-forge/lib-api/ports'
import type { ForgeDirDeclaration } from '@dsh-forge/lib-path'
import { DECLARED_DIR_KEYS_PREFIX } from '../dirs/anchors.js'
import {
  collectDeclaredDirKeys,
  declaredEntryOf,
  mergeDeclarations,
  type DirKeyDeclaredValue,
  type DirKeysPullDiagFace,
  type ReflectDeclarePullFace,
} from '../dirs/anchors.js'
import {
  FORGE_TENETS_SECTION_NAME,
  FORGE_TENETS_SECTION_ORDER,
  renderTenetsSection,
  type TenetsDirs,
  type TenetsFacts,
} from './tenets.js'
import {
  FORGE_DOC_STYLE_SECTION_NAME,
  FORGE_DOC_STYLE_SECTION_ORDER,
  renderDocStyleSection,
} from './doc-style.js'

/** 官方 AssembleContext 运行期子面（结构收窄——cwd 与子会话装配判据读取位） */
export interface ForgeAssembleContext {
  readonly agent?: {
    readonly session?: {
      readonly header?: { readonly cwd?: string; readonly origin?: string }
    }
  }
}

/** 提示段形状（name/order/text；text 官方函数形态 = 按装配求值） */
export interface ForgePromptSection {
  readonly name: string
  /** 升序拼接；同 order 按名称码序 */
  readonly order: number
  /** 静态文本或按装配求值的函数（官方 PromptSection 函数形态）；文本禁用裸 {{ */
  readonly text: string | ((context: ForgeAssembleContext) => string)
}

/** 诊断发射缝（emitDiagOrFallback 桥接——缺席 = 零发射） */
export type PromptDiag = (payload: {
  readonly level: 'warn'
  readonly event: string
  readonly message: string
}) => void

/** 官方 PromptPresentation 消费别名（system-prompt/assemble waterfall 载荷——sections 可变） */
export type PromptAssemblyFace = PromptPresentation

/** 官方 `system-prompt/assemble` waterfall 监听形态（waterfall mode——返回值权威，先过下游再改写自有段名） */
export type WaterfallListener = (
  assembly: PromptAssemblyFace,
  context: ForgeAssembleContext,
  next: () => Promise<PromptAssemblyFace>,
) => Promise<PromptAssemblyFace>

/** dirKeys 反向拉取消费子面（cordis ReflectService 结构窄面——props 键名表经 pullFaceOf 投影）。 */
export type PromptReflectFace =
  | ReflectDeclarePullFace
  | { readonly get: (name: string) => DirKeyDeclaredValue }

/** 提示段装配 ctx 消费子面（官方服务按官方类型消费；成员缺席 = 对应缝降级）。 */
export interface PromptCtxFace {
  readonly systemPrompt?: Pick<SystemPrompt, 'section'>
  readonly on?: (
    event: 'system-prompt/assemble',
    listener: WaterfallListener,
  ) => (() => void) | undefined
  readonly reflect?: PromptReflectFace
}

/** 会话工作区根（官方 session.header.cwd——与 forge_dirs 工具路由同读取位；缺席 = undefined） */
export function sessionCwdOf(
  context: ForgeAssembleContext | undefined,
): string | undefined {
  const cwd = context?.agent?.session?.header?.cwd
  return cwd !== undefined && cwd !== '' ? cwd : undefined
}

/**
 * 子会话装配单点判据（prompt-scoping-and-desc-trim/1.2 同源判据——本插件内单点副本，
 * 插件间不互相 import 判据——AGENTS 1.3）：官方 SessionHeader.origin === 'subagent'。
 */
export function isSubagentAssembly(
  context: ForgeAssembleContext | undefined,
): boolean {
  return context?.agent?.session?.header?.origin === 'subagent'
}

/** 路径分隔符（宿主平台——随基目录写法） */
function sepOf(path: string): string {
  return path.includes('\\') ? '\\' : '/'
}

function causeMessage<T>(cause: T): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function portSnapshotOf(portsOf: PortsOf): ProjectPortsSnapshot | undefined {
  try {
    return portsOf?.()
  } catch {
    return undefined
  }
}

function projectResolutionOf(
  portsOf: PortsOf,
): ProjectResolutionPort | undefined {
  const port = portSnapshotOf(portsOf)?.['forge.projectResolution']
  return typeof port?.resolveProject === 'function' ? port : undefined
}

function projectsPortOf(portsOf: PortsOf): ProjectsServicePort | undefined {
  const port = portSnapshotOf(portsOf)?.['forge.projects']
  return typeof port?.listProjects === 'function' ? port : undefined
}

function dirFactsPortOf(portsOf: PortsOf): DirFactsPort | undefined {
  const port = portSnapshotOf(portsOf)?.['forge.dirFacts']
  return typeof port?.listAnchors === 'function' ? port : undefined
}

/** dirKeys 反向拉取缝投影：props 只投影 dirKeys.* 键名表（值不读，取值恒经 get 现查）。 */
function pullFaceOf(
  reflect: PromptReflectFace | undefined,
): ReflectDeclarePullFace | undefined {
  if (reflect === undefined) return undefined
  if (!('props' in reflect) || reflect.props === undefined)
    return { get: (name) => reflect.get(name) }
  const conventionNames = Object.keys(reflect.props).filter((name) =>
    name.startsWith(DECLARED_DIR_KEYS_PREFIX),
  )
  return {
    get: (name) => reflect.get(name),
    props: Object.fromEntries(conventionNames.map((name) => [name, true])),
  }
}

/** 五缝端口快照提供方（host/index.ts 装配期注入的 portsOf 闭包——缺席 = 全缝降级） */
export type PortsOf = (() => ProjectPortsSnapshot) | undefined

/** waterfall 快照（text 回调同步读——初始 = 未 git + 相对根记法；装配期现查改写，可变收敛）。 */
type PromptFactsSnapshot = {
  isGit: boolean
  dirs?: TenetsDirs
}

/** 项目归属解析产物（归属已定带 projectId；归属未定只给 isGit 位——段文本退相对根记法）。 */
type ProjectAffiliation =
  | { readonly isGit: boolean; readonly projectId: string }
  | { readonly isGit: boolean }

/** forge.projects 清单直配归属（非 git 工作区恒走此径——forge_dirs 工具路由「db 行路径直配」腿同口径）。 */
async function listedProjectIdOf(
  portsOf: PortsOf,
  cwd: string,
): Promise<string | undefined> {
  const listed = projectsPortOf(portsOf)
  if (listed === undefined) return undefined
  const rows = await listed.listProjects()
  return rows.find((row) => row.wsPath === cwd)?.id
}

/** cwd → 项目归属解析（git 主树/worktree 归拢主项目）；端口缺席 = undefined。 */
async function projectAffiliationOf(
  portsOf: PortsOf,
  cwd: string,
  diag?: PromptDiag,
): Promise<ProjectAffiliation | undefined> {
  const resolution = projectResolutionOf(portsOf)
  if (resolution === undefined) {
    diag?.({
      level: 'warn',
      event: 'project-prompt-dirs',
      message: 'forge.projectResolution 端口缺席——段文本退相对根记法',
    })
    return undefined
  }
  // 非 git 工作区 resolveProject 恒 null——退 forge.projects 清单按工作区路径直配
  const resolved = await resolution.resolveProject(cwd)
  const byGit =
    resolved !== null &&
    resolved.isGit === true &&
    typeof resolved.projectId === 'string'
  const projectId = byGit
    ? resolved.projectId
    : await listedProjectIdOf(portsOf, cwd)
  if (projectId === undefined) {
    diag?.({
      level: 'warn',
      event: 'project-prompt-dirs',
      message: `工作区未归属项目（cwd=${cwd}）——段文本退相对根记法`,
    })
    return { isGit: byGit }
  }
  return { isGit: byGit, projectId }
}

/** 目录键锚清单 → 预渲染目录事实（spec.dir 经当次声明注册表带参解析——{slug} 占位写法，
 *  与 forge_resolve_path 同一条目 resolve；端口缺席/解析抛 = 只给 isGit 位 fail-soft）。 */
async function dirFactsFor(
  ctx: PromptCtxFace,
  portsOf: PortsOf,
  affiliation: ProjectAffiliation & { readonly projectId: string },
  declarationsOf: (() => readonly ForgeDirDeclaration[]) | undefined,
  diag?: PromptDiag,
): Promise<TenetsFacts> {
  const facts: PromptFactsSnapshot = { isGit: affiliation.isGit }
  const dirFacts = dirFactsPortOf(portsOf)
  if (dirFacts === undefined) {
    diag?.({
      level: 'warn',
      event: 'project-prompt-dirs',
      message: 'forge.dirFacts 端口缺席——段文本退相对根记法',
    })
    return facts
  }
  try {
    const anchors = await dirFacts.listAnchors(affiliation.projectId)
    const dirOf = (dirKey: string): string => {
      const dir = anchors.find((anchor) => anchor.dirKey === dirKey)?.dir
      if (dir === undefined || dir === '')
        throw new Error(`目录键 ${dirKey} 缺席`)
      return dir
    }
    // 工作区分区键均为 {workspaceRoot}/.forge/<段>——文档根取 project.docs_dir 父目录，根再上一级
    const docsDir = dirOf('project.docs_dir')
    const sep = sepOf(docsDir)
    const docsRootRaw = dirname(docsDir)
    const specEntry = declaredEntryOf(
      mergeDeclarations(
        declarationsOf !== undefined
          ? declarationsOf()
          : collectDeclaredDirKeys(pullFaceOf(ctx.reflect)),
      ),
      'spec.dir',
    )
    if (specEntry === undefined) throw new Error('目录键 spec.dir 缺席')
    const depsArg: Record<string, string> = {
      workspaceRoot: dirname(docsRootRaw),
    }
    const paramsArg: Record<string, string> = { slug: '{slug}' }
    const specDir = specEntry.resolve(depsArg, paramsArg)
    if (specDir === '') throw new Error('目录键 spec.dir 解析为空')
    facts.dirs = {
      docsRoot: docsRootRaw + sep,
      specsBase: dirname(specDir) + sep,
      probes: dirOf('project.probes_dir') + sep,
      spikes: dirOf('project.spikes_dir') + sep,
      tmp: dirOf('project.tmp_dir') + sep,
      roundtables: join(docsRootRaw, 'roundtables') + sep,
    }
  } catch (cause) {
    diag?.({
      level: 'warn',
      event: 'project-prompt-dirs',
      message: `目录事实未解析（${causeMessage(cause)}）——段文本退相对根记法`,
    })
  }
  return facts
}

/**
 * 会话 → 提示段项目事实现查（每次装配现查零缓存 AGENTS 1.6）：cwd → 项目归属 → 目录键锚
 * 清单。归属未定/端口缺席 = undefined（段文本退相对根记法）；目录未解析 = 只给 isGit。
 */
export async function resolveTenetsFacts(
  ctx: PromptCtxFace,
  portsOf: PortsOf,
  cwd: string | undefined,
  diag?: PromptDiag,
  declarationsOf?: () => readonly ForgeDirDeclaration[],
): Promise<TenetsFacts | undefined> {
  if (cwd === undefined) {
    diag?.({
      level: 'warn',
      event: 'project-prompt-dirs',
      message: '会话无工作区（session.header.cwd 缺席）——段文本退相对根记法',
    })
    return undefined
  }
  try {
    const affiliation = await projectAffiliationOf(portsOf, cwd, diag)
    if (affiliation === undefined) return undefined
    if (!('projectId' in affiliation)) return { isGit: affiliation.isGit }
    return await dirFactsFor(ctx, portsOf, affiliation, declarationsOf, diag)
  } catch (cause) {
    diag?.({
      level: 'warn',
      event: 'project-prompt-dirs',
      message: `项目归属解析抛（${causeMessage(cause)}）——段文本退相对根记法`,
    })
    return undefined
  }
}

/** doc-style 段 ADR 目录派生（docsRoot 末位追加 adr/——目录缺席 = undefined 退相对根记法）。 */
function adrDirOf(dirs: TenetsDirs | undefined): string | undefined {
  return dirs === undefined
    ? undefined
    : dirs.docsRoot + 'adr' + sepOf(dirs.docsRoot)
}

/** 两提示段注册（官方 systemPrompt.section 正门，段文本读 waterfall 快照）；注册抛 = 零注册 fail-soft。 */
function registerSections(
  ctx: PromptCtxFace,
  snapshot: PromptFactsSnapshot,
  diag?: PromptDiag,
): (() => void) | undefined {
  try {
    const systemPrompt = ctx.systemPrompt
    if (systemPrompt === undefined)
      throw new Error(
        'systemPrompt 服务缺席（劣形即崩——零注册 fail-soft 承接）',
      )
    const disposerOf = (dispose: () => void): (() => void) =>
      typeof dispose === 'function' ? dispose : () => {}
    const disposeTenets = disposerOf(
      systemPrompt.section({
        name: FORGE_TENETS_SECTION_NAME,
        order: FORGE_TENETS_SECTION_ORDER,
        text: (context) =>
          renderTenetsSection({
            role: isSubagentAssembly(context) ? 'subagent' : 'main',
            isGit: snapshot.isGit,
            dirs: snapshot.dirs,
          }),
      }),
    )
    const disposeDocStyle = disposerOf(
      systemPrompt.section({
        name: FORGE_DOC_STYLE_SECTION_NAME,
        order: FORGE_DOC_STYLE_SECTION_ORDER,
        text: () => renderDocStyleSection({ adrDir: adrDirOf(snapshot.dirs) }),
      }),
    )
    return () => {
      disposeTenets()
      disposeDocStyle()
    }
  } catch (cause) {
    diag?.({
      level: 'warn',
      event: 'project-prompt-sections',
      message: `提示段注册失败——零注册不阻载：${causeMessage(cause)}`,
    })
    return undefined
  }
}

/** waterfall 载荷改写（先过下游再改写自有段名，不截断其它监听——官方 waterfall mode 契约）。 */
function rewriteSections(
  assembly: PromptAssemblyFace,
  context: ForgeAssembleContext,
  facts: TenetsFacts,
): void {
  const tenets = assembly.sections.find(
    (candidate) => candidate.name === FORGE_TENETS_SECTION_NAME,
  )
  if (tenets !== undefined && tenets.text !== '') {
    tenets.text = renderTenetsSection({
      role: isSubagentAssembly(context) ? 'subagent' : 'main',
      isGit: facts.isGit,
      dirs: facts.dirs,
    })
  }
  const docStyle = assembly.sections.find(
    (candidate) => candidate.name === FORGE_DOC_STYLE_SECTION_NAME,
  )
  if (docStyle !== undefined && docStyle.text !== '') {
    docStyle.text = renderDocStyleSection({ adrDir: adrDirOf(facts.dirs) })
  }
}

/** waterfall 订阅：监听先过下游再改写自有段名并收敛快照（每次装配现查改写，AGENTS 1.6）。 */
function subscribeWaterfall(
  ctx: PromptCtxFace,
  snapshot: PromptFactsSnapshot,
  diag: PromptDiag | undefined,
  portsOf: PortsOf,
  declarationsOf: (() => readonly ForgeDirDeclaration[]) | undefined,
): (() => void)[] {
  const unsubscribes: (() => void)[] = []
  try {
    const on = ctx.on
    if (typeof on === 'function') {
      const listener: WaterfallListener = (assembly, context, next) => {
        const result = next()
        return result.then(async (settled) => {
          try {
            const facts = await resolveTenetsFacts(
              ctx,
              portsOf,
              sessionCwdOf(context),
              diag,
              declarationsOf,
            )
            if (facts === undefined) return settled
            snapshot.isGit = facts.isGit
            snapshot.dirs = facts.dirs
            rewriteSections(assembly, context, facts)
          } catch (cause) {
            diag?.({
              level: 'warn',
              event: 'project-prompt-dirs',
              message: `提示段目录事实渲染异常（段文本退相对根记法）：${causeMessage(cause)}`,
            })
          }
          return settled
        })
      }
      const off = on.call(ctx, 'system-prompt/assemble', listener)
      if (typeof off === 'function') unsubscribes.push(() => off())
    }
  } catch (cause) {
    diag?.({
      level: 'warn',
      event: 'project-prompt-sections',
      message: `system-prompt/assemble 订阅抛——目录事实零预渲染：${causeMessage(cause)}`,
    })
  }
  return unsubscribes
}

/**
 * forge:tenets + forge:doc-style 两段安装（官方 ctx.systemPrompt.section 正门 + 官方
 * `system-prompt/assemble` waterfall 目录事实预渲染——返回注销器；未安装时 no-op）。
 */
export function installProjectPromptSections(
  ctx: PromptCtxFace,
  diag?: PromptDiag,
  portsOf?: PortsOf,
  declarationsOf?: () => readonly ForgeDirDeclaration[],
): () => void {
  const snapshot: PromptFactsSnapshot = { isGit: false }
  const disposeSections = registerSections(ctx, snapshot, diag)
  const unsubscribes =
    disposeSections === undefined
      ? []
      : subscribeWaterfall(ctx, snapshot, diag, portsOf, declarationsOf)
  return () => {
    disposeSections?.()
    for (const off of unsubscribes) off()
  }
}

/** 目录键声明拉取降级诊断再导出形态（dir-facts 同族——保留 import 面收窄） */
export type { DirKeysPullDiagFace }
