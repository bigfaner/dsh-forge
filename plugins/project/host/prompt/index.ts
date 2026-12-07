// host/prompt · forge:tenets / forge:doc-style 两段注册与目录事实现查
// （prompt-consolidation design 二/三/4.1——两段注册点归 project 插件，目录事实在 project
// 内直取：project 即 forge_dirs 汇总方，经 portsOf() 五缝端口快照（forge.projectResolution /
// forge.dirFacts——M2 起包内直调不再反射）+ 目录键声明注册表现查，替代 spec 侧
// resolveSpecPromptProject 的五缝反射链）。段 text 回调同步、目录事实现查异步——绝对路径
// 渲染落官方 `system-prompt/assemble` waterfall（spec 同款官方机械；端口缺席/现查失败 =
// 段文本保持相对根记法，降级不阻载）。在场性每次求值现查零缓存（AGENTS 1.6）。

import { dirname, join } from 'node:path'
import type { ProjectPortsSnapshot } from '@dsh-forge/lib-api/plugin-events'
import type { ForgeDirDeclaration } from '@dsh-forge/lib-path'
import {
  collectDeclaredDirKeys,
  declaredEntryOf,
  mergeDeclarations,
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

/** 官方 PromptAssembly 消费子面（system-prompt/assemble waterfall 载荷——sections 可变） */
export interface PromptAssemblyFace {
  readonly sections: { readonly name: string; text: string }[]
}

/** 会话工作区根（官方 session.header.cwd——与 forge_dirs 工具路由同读取位；缺席 = undefined） */
export function sessionCwdOf(
  context: ForgeAssembleContext | undefined,
): string | undefined {
  const cwd: unknown = context?.agent?.session?.header?.cwd
  return typeof cwd === 'string' && cwd !== '' ? cwd : undefined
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

/** 端口快照缝面结构读取（portsOf() 现取 → 方法在场校验；缺席/劣形/抛 = undefined） */
function portFaceOf(
  portsOf: (() => ProjectPortsSnapshot) | undefined,
  key: keyof ProjectPortsSnapshot,
  method: string,
): Record<string, unknown> | undefined {
  try {
    const face: unknown = portsOf?.()[key]
    if (
      face === null ||
      typeof face !== 'object' ||
      typeof (face as Record<string, unknown>)[method] !== 'function'
    ) {
      return undefined
    }
    return face as Record<string, unknown>
  } catch {
    return undefined
  }
}

/** 五缝端口快照提供方（host/index.ts 装配期注入的 portsOf 闭包——缺席 = 全缝降级） */
export type PortsOf = (() => ProjectPortsSnapshot) | undefined

/**
 * 会话 → 提示段项目事实现查（portsOf() 五缝端口快照结构消费——装配期闭包直调，每次
 * 装配现查零缓存 AGENTS 1.6）：cwd → 项目归属（worktree 归拢主项目）→ 目录键锚清单；
 * spec.dir 经当次声明注册表带参解析（slug 占位写法）后去 slug 段。
 * 归属未定/端口缺席 = undefined（段文本退相对根记法）；归属已定但目录未解析 = 只给 isGit。
 */
export async function resolveTenetsFacts(
  ctx: unknown,
  portsOf: PortsOf,
  cwd: string | undefined,
  diag?: PromptDiag,
  /** dirKeys 声明表快照闭包（M2 数据源注入——任务 13 接线；注入即取代 ctx.reflect 枚举默认源） */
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
  const resolution = portFaceOf(
    portsOf,
    'forge.projectResolution',
    'resolveProject',
  )
  if (resolution === undefined) {
    diag?.({
      level: 'warn',
      event: 'project-prompt-dirs',
      message: 'forge.projectResolution 端口缺席——段文本退相对根记法',
    })
    return undefined
  }
  try {
    const resolved = await (
      resolution.resolveProject as (
        cwd: string,
      ) => Promise<{ projectId?: unknown; isGit?: unknown } | null>
    )(cwd)
    // 归属解析（git 主树/worktree 归拢主项目）；非 git 工作区恒 null——退 forge.projects
    // 清单按工作区路径直配（forge_dirs 工具路由「db 行路径直配」腿同口径）。
    const byGit =
      typeof resolved?.projectId === 'string' && resolved.isGit === true
    const listed = byGit
      ? undefined
      : portFaceOf(portsOf, 'forge.projects', 'listProjects')
    const rows =
      listed === undefined
        ? []
        : await (
            listed.listProjects as unknown as () => Promise<
              readonly { id?: unknown; wsPath?: unknown }[]
            >
          ).call(listed)
    const projectId = byGit
      ? (resolved!.projectId as string)
      : rows.find((row) => typeof row.id === 'string' && row.wsPath === cwd)?.id
    if (typeof projectId !== 'string') {
      diag?.({
        level: 'warn',
        event: 'project-prompt-dirs',
        message: `工作区未归属项目（cwd=${cwd}）——段文本退相对根记法`,
      })
      return { isGit: byGit }
    }
    const facts: { isGit: boolean; dirs?: TenetsDirs } = { isGit: byGit }
    const dirFacts = portFaceOf(portsOf, 'forge.dirFacts', 'listAnchors')
    if (dirFacts === undefined) {
      diag?.({
        level: 'warn',
        event: 'project-prompt-dirs',
        message: 'forge.dirFacts 端口缺席——段文本退相对根记法',
      })
      return facts
    }
    try {
      const anchors = (await (
        dirFacts.listAnchors as (
          projectId: string,
        ) => Promise<readonly { dirKey: string; dir: string }[]>
      )(projectId)) as readonly { dirKey: string; dir: string }[]
      const dirOf = (dirKey: string): string => {
        const dir = anchors.find((anchor) => anchor.dirKey === dirKey)?.dir
        if (typeof dir !== 'string' || dir === '')
          throw new Error(`目录键 ${dirKey} 缺席`)
        return dir
      }
      // 工作区分区键均为 {workspaceRoot}/.forge/<段>——文档根取 project.docs_dir 父目录，
      // 工作区根再取上一级；spec.dir 经当次声明注册表取条目后直接 resolve（slug = {slug}
      // 占位写法，dirname 去 slug 段；与 forge_resolve_path 同一条目 resolve，天然同源——
      // 不走 resolveForgeDirs 整表解析：其参数合法性校验拒绝 {slug} 占位写法）。
      const docsDir = dirOf('project.docs_dir')
      const sep = sepOf(docsDir)
      const docsRootRaw = dirname(docsDir)
      const reflect = (ctx as { reflect?: unknown }).reflect as
        | ReflectDeclarePullFace
        | undefined
      const specEntry = declaredEntryOf(
        mergeDeclarations(
          declarationsOf !== undefined
            ? declarationsOf()
            : collectDeclaredDirKeys(reflect),
        ),
        'spec.dir',
      )
      if (specEntry === undefined) throw new Error('目录键 spec.dir 缺席')
      const specDir = (
        specEntry.resolve as (
          deps: Record<string, string>,
          params: Record<string, string>,
        ) => string
      )({ workspaceRoot: dirname(docsRootRaw) }, { slug: '{slug}' })
      if (typeof specDir !== 'string' || specDir === '')
        throw new Error('目录键 spec.dir 解析为空')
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
        message: `目录事实未解析（${cause instanceof Error ? cause.message : String(cause)}）——段文本退相对根记法`,
      })
    }
    return facts
  } catch (cause) {
    diag?.({
      level: 'warn',
      event: 'project-prompt-dirs',
      message: `项目归属解析抛（${cause instanceof Error ? cause.message : String(cause)}）——段文本退相对根记法`,
    })
    return undefined
  }
}

/**
 * forge:tenets + forge:doc-style 两段安装（官方 ctx.systemPrompt.section 正门 + 官方
 * `system-prompt/assemble` waterfall 目录事实预渲染）：
 * - 段注册无条件；tenets text 求值期按装配角色选块（交流方式仅主会话），git/目录事实读
 *   waterfall 快照（初始 = 未 git + 相对根记法，装配期预渲染改写为现查值）。
 * - doc-style 段常驻（主/子同一文本），ADR 目录读同一快照。
 * - systemPrompt/事件缝缺席或注册抛 = 零注册 fail-soft + warn 留痕不阻载。
 * @returns 注销器（段注销 + waterfall 退订；未安装时 no-op）。
 */
export function installProjectPromptSections(
  ctx: unknown,
  diag?: PromptDiag,
  portsOf?: PortsOf,
  /** dirKeys 声明表快照闭包（M2 数据源注入——注入即取代 ctx.reflect 枚举缺省源） */
  declarationsOf?: () => readonly ForgeDirDeclaration[],
): () => void {
  // waterfall 快照（text 回调同步读——绝对路径渲染由 waterfall 改写承担；快照只为
  // 后续装配的初始值收敛，检测永不缓存：每次装配现查改写，AGENTS 1.6）
  const snapshot: { isGit: boolean; dirs?: TenetsDirs } = { isGit: false }
  let disposeSections: (() => void) | undefined
  try {
    const systemPrompt = (
      ctx as {
        systemPrompt?: { section?(section: ForgePromptSection): unknown }
      }
    ).systemPrompt
    if (
      systemPrompt === undefined ||
      typeof systemPrompt.section !== 'function'
    ) {
      diag?.({
        level: 'warn',
        event: 'project-prompt-sections',
        message: 'ctx.systemPrompt 缝缺席——两提示段零注册（降级不阻载）',
      })
      return () => {}
    }
    const disposeOf = (raw: unknown): (() => void) =>
      typeof raw === 'function' ? () => void (raw as () => unknown)() : () => {}
    const disposeTenets = disposeOf(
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
    const disposeDocStyle = disposeOf(
      systemPrompt.section({
        name: FORGE_DOC_STYLE_SECTION_NAME,
        order: FORGE_DOC_STYLE_SECTION_ORDER,
        text: () =>
          renderDocStyleSection({
            adrDir:
              snapshot.dirs === undefined
                ? undefined
                : snapshot.dirs.docsRoot +
                  'adr' +
                  sepOf(snapshot.dirs.docsRoot),
          }),
      }),
    )
    disposeSections = () => {
      disposeTenets()
      disposeDocStyle()
    }
  } catch (cause) {
    diag?.({
      level: 'warn',
      event: 'project-prompt-sections',
      message: `提示段注册失败——零注册不阻载：${cause instanceof Error ? cause.message : String(cause)}`,
    })
    return () => {}
  }
  // waterfall 预渲染（官方 system-prompt/assemble——先过下游再改写自有段名，不截断其它监听；
  // 事件面缺席/订阅抛 = 段文本保持相对根记法，不阻载）
  const unsubscribes: (() => void)[] = []
  try {
    const on = (ctx as { on?: unknown }).on
    if (typeof on === 'function') {
      const listener = (...args: unknown[]): Promise<unknown> => {
        const [assembly, context, next] = args as [
          unknown,
          ForgeAssembleContext,
          () => Promise<unknown>,
        ]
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
            const face = assembly as PromptAssemblyFace
            if (Array.isArray(face?.sections)) {
              const tenets = face.sections.find(
                (candidate) => candidate.name === FORGE_TENETS_SECTION_NAME,
              )
              if (tenets !== undefined && tenets.text !== '') {
                tenets.text = renderTenetsSection({
                  role: isSubagentAssembly(context) ? 'subagent' : 'main',
                  isGit: facts.isGit,
                  dirs: facts.dirs,
                })
              }
              const docStyle = face.sections.find(
                (candidate) => candidate.name === FORGE_DOC_STYLE_SECTION_NAME,
              )
              if (docStyle !== undefined && docStyle.text !== '') {
                docStyle.text = renderDocStyleSection({
                  adrDir:
                    facts.dirs === undefined
                      ? undefined
                      : facts.dirs.docsRoot +
                        'adr' +
                        sepOf(facts.dirs.docsRoot),
                })
              }
            }
          } catch (cause) {
            diag?.({
              level: 'warn',
              event: 'project-prompt-dirs',
              message: `提示段目录事实渲染异常（段文本退相对根记法）：${cause instanceof Error ? cause.message : String(cause)}`,
            })
          }
          return settled
        })
      }
      const off = (on as (event: string, listener: unknown) => unknown).call(
        ctx,
        'system-prompt/assemble',
        listener,
      )
      if (typeof off === 'function') unsubscribes.push(() => off())
    }
  } catch (cause) {
    diag?.({
      level: 'warn',
      event: 'project-prompt-sections',
      message: `system-prompt/assemble 订阅抛——目录事实零预渲染：${cause instanceof Error ? cause.message : String(cause)}`,
    })
  }
  return () => {
    disposeSections?.()
    for (const off of unsubscribes) off()
  }
}

/** 目录键声明拉取降级诊断再导出形态（dir-facts 同族——保留 import 面收窄） */
export type { DirKeysPullDiagFace }
