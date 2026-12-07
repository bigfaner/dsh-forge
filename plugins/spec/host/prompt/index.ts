// forge:pipeline 系统提示段（prompt-consolidation sp1a 收窄后的终态）：
// 只剩主会话版 Spec 总纲——固定正文 = prompts/pipeline.md（构建期内联，md 为唯一正本），
// 渲染仅做 XML 标签包裹（lib/api wrapXmlBlock）与运行期判据：presetBinding 注入判据
// （缺省 = 无条件注入；有绑定 = 会话预设投影命中才注入，未命中空串过滤）+ 子会话装配
// 整段空串（官方 dsh-system-prompt 对空串 section 整体过滤，与「从未注册」逐字节一致）。
// 文档位置块、git 句、交流方式小节归 project 的 forge:tenets；forge:doc-style 段注册
// 归 project——本包零注册零 re-export。各阶段规则由 forge:spec-state 每步给出。
// 会话预设 = 事件回放投影（出生头为基 + agent-preset/selected 覆盖，沿 task-loop
// tools/session.ts 同径机械，不读裸出生头）；官方 blank-only 切预设 + 每次组装现求值
// → 回调无需自行处理中途翻转。A1 自含形态：spec 包零预设知识——presetBinding 仅作
// 不透明字符串比对，包内零预设词汇。
// forge:spec-state 的成文位置行目录事实仍由本模块 resolveSpecsDirOf 现查供
// system-prompt/assemble waterfall（design 4.4 收窄：specsDir 单值）。
import { dirname } from 'node:path'
import { normalizeFsPath } from '@dsh-forge/lib-path'
import {
  queryForgeProjectPorts,
  type PluginEventEmit,
  type ProjectPortsSnapshot,
} from '@dsh-forge/lib-api/plugin-events'
import { XML_TAGS } from '@dsh-forge/lib-api/xml-tags'
import { wrapXmlBlock } from '@dsh-forge/lib-api/tools/wrap-xml-block'
import type {
  SpecAssembleContext,
  SpecSessionEventFace,
  SpecSessionFace,
} from '../faces.js'
import { SPEC_DIR_ENTRIES } from '../forge-dir-entries.js'
import { PIPELINE_MD } from './prompts.js'

/** forge:pipeline 段名（Interface 8 定死） */
export const FORGE_PIPELINE_SECTION_NAME = 'forge:pipeline'

/** forge:pipeline 段序（order 530——段序表 prompt-consolidation：tenets 510 / doc-style 520 之后） */
export const FORGE_PIPELINE_SECTION_ORDER = 530

/** 段渲染入参（presetBinding 绑定值——不透明字符串，缺省 = 无条件注入） */
export interface SpecPipelineSectionVars {
  /**
   * presetBinding 绑定值（M5 forge 组合器经 spec 行 config 约定缝下发的预设 id——
   * 不透明字符串）：缺省/undefined = 无条件注入；有值 = 会话预设投影命中才注入。
   */
  readonly presetBinding?: string
}

/**
 * 会话预设投影（事件回放——出生头为基 + 'agent-preset/selected' 覆盖；上游
 * dsh-agent-preset-registry agentPreset 投影同径："never the header alone"）。
 * 自尾向首取最近一次 string 型 agentPreset；无事件/形状漂移/日志缺席 = 出生头回落；
 * 两者皆缺席 = undefined。防御读取零外抛。
 */
export function sessionAgentPresetOf(
  session: SpecSessionFace | undefined,
): string | undefined {
  if (typeof session?.snapshotEvents === 'function') {
    let events: readonly SpecSessionEventFace[]
    try {
      events = session.snapshotEvents()
    } catch {
      events = []
    }
    for (let i = events.length - 1; i >= 0; i--) {
      const event = events[i]
      if (event?.type !== 'agent-preset/selected') continue
      const preset = (event.data as { agentPreset?: unknown } | undefined)
        ?.agentPreset
      return typeof preset === 'string' ? preset : undefined
    }
  }
  return session?.header?.agentPreset
}

/**
 * 子会话装配单点判据（prompt-scoping-and-desc-trim/1.2 同径）：官方 SessionHeader.origin
 * === 'subagent'；缺席/异常形状 = false（主会话）。协作两段（collab/sections.ts）与本段
 * 空串裁剪共用本单点。
 */
export function isSubagentAssembly(
  context: SpecAssembleContext | undefined,
): boolean {
  return context?.agent?.session?.header?.origin === 'subagent'
}

/**
 * forge:pipeline 段主会话版全文（纯胶水）：pipeline.md 整文 + XML 标签包裹
 * （wrapXmlBlock：开标签后/闭标签前各留空行，段内 markdown 不被 HTML 块吞掉内联化）。
 */
export function renderPipelineSection(): string {
  return wrapXmlBlock(XML_TAGS.forgePipeline, PIPELINE_MD)
}

/**
 * forge:pipeline 段 text 回调体（注入判据 + 角色裁剪单点）：
 * presetBinding 缺省 = 无条件注入；有绑定 = 会话预设投影命中该绑定值才注入、未命中
 * 空串（官方整体过滤语义）；子会话装配恒空串。
 */
export function specPipelineSectionText(
  context: SpecAssembleContext | undefined,
  vars: SpecPipelineSectionVars,
): string {
  if (
    vars.presetBinding !== undefined &&
    sessionAgentPresetOf(context?.agent?.session) !== vars.presetBinding
  ) {
    return ''
  }
  if (isSubagentAssembly(context)) return ''
  return renderPipelineSection()
}

/**
 * 会话 cwd → spec 基目录单值现查（project 端口快照 forge.projectResolution + forge.projects +
 * forge.dirFacts 三端口结构消费——M2 五缝退役：经 forge/project-ports-query 查询事件现取
 * 端口快照（serial 异步——await 后再判定），每次装配现查零缓存 AGENTS 1.6）：cwd → 项目归属
 * （worktree 归拢主项目）→ 锚清单取 project.probes_dir → 工作区根 → SPEC_DIR_ENTRIES['spec.dir']
 * 解析（slug 占位写法）→ 去占位段 = specs 基目录。目录输出与 forge_dirs 工具同一注册表解析，
 * 天然同源。归属未定/查询无应答（project 缺席——降级矩阵提示段行，warn 文案含「缝缺席」）/
 * 端口缺席/锚缺席 = undefined（成文位置行整行省略）；降级一律经 diag 留痕。
 */
export async function resolveSpecsDirOf(
  ctx: unknown,
  cwd: string | undefined,
  diag?: (line: string) => void,
): Promise<string | undefined> {
  const fail = (reason: string): undefined => {
    diag?.(`[spec] 提示段目录事实未解析——成文位置行省略：${reason}`)
    return undefined
  }
  if (cwd === undefined) return fail('会话无工作区（session.header.cwd 缺席）')
  const ports = await portsOf(ctx)
  if (ports === undefined) return fail('project 端口查询无应答（缝缺席）')
  const resolution = portFaceOf(
    ports,
    'forge.projectResolution',
    'resolveProject',
  )
  if (resolution === undefined) return fail('forge.projectResolution 缝缺席')
  try {
    const resolved = await (
      resolution.resolveProject as (
        cwd: string,
      ) => Promise<{ projectId?: unknown; isGit?: unknown } | null>
    )(cwd)
    // 归属解析（git 主树/worktree 归拢主项目）；非 git 工作区恒 null——退 forge.projects
    // 清单按工作区路径直配（forge_dirs 工具路由「db 行路径直配」腿同口径）
    const byGit =
      typeof resolved?.projectId === 'string' && resolved.isGit === true
    const listed = byGit
      ? undefined
      : portFaceOf(ports, 'forge.projects', 'listProjects')
    const rows =
      listed === undefined
        ? []
        : await (
            listed.listProjects as unknown as () => Promise<
              readonly { id?: unknown; wsPath?: unknown }[]
            >
          ).call(listed)
    const direct = rows.find(
      (row) =>
        typeof row.wsPath === 'string' &&
        normalizeFsPath(row.wsPath) === normalizeFsPath(cwd),
    )
    const projectId = byGit
      ? (resolved.projectId as string)
      : typeof direct?.id === 'string'
        ? direct.id
        : undefined
    if (projectId === undefined) return fail(`工作区未归属项目（cwd=${cwd}）`)
    const dirFacts = portFaceOf(ports, 'forge.dirFacts', 'listAnchors')
    if (dirFacts === undefined) {
      return fail('forge.dirFacts 缝缺席')
    }
    const anchors = await (
      dirFacts.listAnchors as (
        projectId: string,
      ) => Promise<readonly { dirKey: string; dir: string }[]>
    )(projectId)
    const probesDir = anchors.find(
      (anchor) => anchor.dirKey === 'project.probes_dir',
    )?.dir
    if (typeof probesDir !== 'string' || probesDir === '')
      throw new Error('目录键 project.probes_dir 缺席')
    // 工作区分区键均为 {workspaceRoot}/.forge/<段>（project-entries 构造）——工作区根 =
    // probes 目录上两级；spec.dir 经本插件登记条目解析（与 forge_resolve_path 同一 resolve）。
    const workspaceRoot = dirname(dirname(probesDir))
    return dirname(
      SPEC_DIR_ENTRIES['spec.dir'].resolve(
        { workspaceRoot },
        { slug: '{slug}' },
      ),
    )
  } catch (cause) {
    return fail(cause instanceof Error ? cause.message : String(cause))
  }
}

/** cordis serial 发射面现查（M2 查询缝——ctx.serial 防御读取绑定接收者；缺席/抛错 = undefined） */
function serialEmitOf(ctx: unknown): PluginEventEmit | undefined {
  try {
    const serial = (ctx as { serial?: unknown }).serial
    if (typeof serial === 'function') return serial.bind(ctx) as PluginEventEmit
  } catch {
    // inject 门拒（名单未声明环境）= 缺席
  }
  return undefined
}

/** project 端口快照现查（forge/project-ports-query serial——查询无应答/抛错 = undefined） */
async function portsOf(
  ctx: unknown,
): Promise<ProjectPortsSnapshot | undefined> {
  try {
    const emit = serialEmitOf(ctx)
    if (emit === undefined) return undefined
    return await queryForgeProjectPorts(emit)
  } catch {
    return undefined
  }
}

/** 端口快照结构读取（端口键取 face + 方法在场校验——键缺席/劣形/非对象 = undefined） */
function portFaceOf(
  ports: ProjectPortsSnapshot,
  seamKey: 'forge.projectResolution' | 'forge.projects' | 'forge.dirFacts',
  method: string,
): Record<string, unknown> | undefined {
  try {
    const face: unknown = ports[seamKey]
    if (face === null || typeof face !== 'object') return undefined
    if (typeof (face as Record<string, unknown>)[method] !== 'function')
      return undefined
    return face as Record<string, unknown>
  } catch {
    return undefined
  }
}

/** 会话工作区根（官方 session.header.cwd——与 forge_dirs 工具路由同读取位；缺席 = undefined） */
export function sessionCwdOf(
  context: SpecAssembleContext | undefined,
): string | undefined {
  const cwd: unknown = context?.agent?.session?.header?.cwd
  return typeof cwd === 'string' && cwd !== '' ? cwd : undefined
}
