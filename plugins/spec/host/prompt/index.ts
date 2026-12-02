// forge:pipeline 系统提示段（plugin-spec 1.8 自 plugin-forge prompt/index.ts 迁入改写）。
// 唯一模式（用户裁决 2026-11 grilling）：四模板收编为主/子会话两份自包含模板、改写为
// Spec/Goal/AC 词汇——双模板面（mode 键与分模式分流）不迁入本包，目录树改 .forge/specs/{slug}/。
// 结构铁律沿用：不抽公共文本——主/子会话模板各自自包含；docs 块为函数内局部 const、
// 插值自占一行、尾部单换行。
// 目录口径（AGENTS 1.7）：目录真值唯一事实源 = 目录键注册表（forge_dirs / forge_resolve_path
// 工具同一解析）。注入前能确定的目录事实由程序现查后直接渲染绝对路径（SpecPromptDirs——
// 官方 system-prompt/assemble waterfall 内重渲染，与工具输出天然同源）；注册表不可达时
// 退相对根记法 + 工具查询指引。段文本零 {{var}} 依赖（官方插值严格、缺席即抛），段文本
// 禁用一切裸 {{。
// presetBinding 注入判据（核销报告 research/official-verification.md §3）：
// 缺省（spec 行 config 无 presetBinding）= 无条件注入；presetBinding=forge 绑定（M5
// 组合器经 config 约定缝下发）= 会话预设命中才注入、未命中空串过滤（官方 dsh-system-prompt
// 对空串 section 整体过滤，与「从未注册」逐字节一致）。会话预设 = 事件回放投影
// （出生头为基 + agent-preset/selected 覆盖，沿 task-loop tools/session.ts 同径机械，
// 不读裸出生头）；官方 blank-only 切预设 + 每次组装现求值 → 回调无需自行处理中途翻转。
// A1 自含形态：spec 包零预设知识——presetBinding 仅作不透明字符串比对，包内零预设词汇。
// forge:commander 段不迁（已在 plugins/task-loop/host/prompt/commander.ts——本包不承载）。
import { dirname, join } from 'node:path'
import { normalizeFsPath } from '@dsh-forge/lib-path'
import { XML_TAGS } from '@dsh-forge/lib-api/xml-tags'
import { renderDocStyleSection, FORGE_DOC_STYLE_SECTION_NAME, FORGE_DOC_STYLE_SECTION_ORDER } from '@dsh-forge/lib-api/tools/doc-style'
import type { SpecAssembleContext, SpecSessionEventFace, SpecSessionFace } from '../faces.js'
import { SPEC_DIR_ENTRIES } from '../forge-dir-entries.js'

/** forge:pipeline 段名（Interface 8 定死） */
export const FORGE_PIPELINE_SECTION_NAME = 'forge:pipeline'

/** forge:pipeline 段序（order 510——knowledge 500 之后） */
export const FORGE_PIPELINE_SECTION_ORDER = 510

// forge:doc-style 段直迁在位（名称/段序/渲染本体单源已下沉 lib/api/tools/doc-style——
// 1.18 消插件间 import 活边；此处 re-export 保持消费面零改动）。
export { FORGE_DOC_STYLE_SECTION_NAME, FORGE_DOC_STYLE_SECTION_ORDER, renderDocStyleSection }

/**
 * 提示段可预渲染的目录事实（装配期经目录键注册表现查——与 forge_dirs 工具同源；
 * 平台原生绝对路径）。缺省 = 注册表不可达，段文本退相对根记法。
 */
export interface SpecPromptDirs {
  /** 文档根（工作区 .forge 目录） */
  readonly forgeDir: string
  /** Spec 文档基目录（其下按 slug 分子目录） */
  readonly specsDir: string
  /** 探针目录 */
  readonly probesDir: string
  /** Spike 目录 */
  readonly spikesDir: string
  /** 工作区临时区 */
  readonly tmpDir: string
  /** 圆桌纪要目录 */
  readonly roundtablesDir: string
}

/** 段渲染入参（presetBinding 绑定值 + git 探测结果 + 预渲染目录事实） */
export interface SpecPipelineSectionVars {
  /**
   * presetBinding 绑定值（M5 forge 组合器经 spec 行 config 约定缝下发的预设 id——
   * 不透明字符串）：缺省/undefined = 无条件注入；有值 = 会话预设投影命中才注入。
   */
  readonly presetBinding?: string
  /** 本项目是否为 git 仓库（调用点按项目根 `.git` 在场探测注入；渲染纯函数不做探测） */
  readonly isGitRepo?: boolean
  /** 子会话装配裁剪版（isSubagentAssembly 判据；缺省 = 主会话全文） */
  readonly subagent?: boolean
  /** 预渲染目录事实（装配 waterfall 现查注入；缺省 = 相对根记法 + 工具查询指引） */
  readonly dirs?: SpecPromptDirs
}

/**
 * 会话预设投影（事件回放——出生头为基 + 'agent-preset/selected' 覆盖；上游
 * dsh-agent-preset-registry agentPreset 投影同径："never the header alone"）。
 * 自尾向首取最近一次 string 型 agentPreset；无事件/形状漂移/日志缺席 = 出生头回落；
 * 两者皆缺席 = undefined。防御读取零外抛。
 */
export function sessionAgentPresetOf(session: SpecSessionFace | undefined): string | undefined {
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
      const preset = (event.data as { agentPreset?: unknown } | undefined)?.agentPreset
      return typeof preset === 'string' ? preset : undefined
    }
  }
  return session?.header?.agentPreset
}

/**
 * 子会话装配单点判据（prompt-scoping-and-desc-trim/1.2 同径）：官方 SessionHeader.origin
 * === 'subagent'；缺席/异常形状 = false（主会话）。
 */
export function isSubagentAssembly(context: SpecAssembleContext | undefined): boolean {
  return context?.agent?.session?.header?.origin === 'subagent'
}

/**
 * forge:pipeline 段 text 回调体（注入判据 + 角色分流单点）：
 * presetBinding 缺省 = 无条件注入；有绑定 = 会话预设投影命中该绑定值才注入、未命中
 * 空串（官方整体过滤语义）。渲染本体零探测零判据（纯胶水）。
 */
export function specPipelineSectionText(
  context: SpecAssembleContext | undefined,
  vars: Omit<SpecPipelineSectionVars, 'subagent'>,
): string {
  if (vars.presetBinding !== undefined && sessionAgentPresetOf(context?.agent?.session) !== vars.presetBinding) {
    return ''
  }
  return renderSpecPipelineSection({ ...vars, subagent: isSubagentAssembly(context) })
}

/**
 * 会话 → 提示段项目事实现查（forge.projectResolution + forge.dirFacts 两缝结构消费——
 * plugins/project 五缝同值键，惰性工厂 provide；每次装配现查零缓存 AGENTS 1.6）：
 * cwd → 项目归属（worktree 归拢主项目）→ 目录键锚清单。目录输出与 forge_dirs 工具同一
 * 注册表解析，天然同源。归属未定/缝缺席 = undefined（段文本保持原样）；归属已定但目录
 * 未解析 = 只给 isGit、dirs 缺席（段文本退相对根记法）。降级一律经 diag 留痕。
 */
export interface SpecPromptProjectFacts {
  /** 会话工作区是否为已归属的 git 项目（归属解析 isGit 能力位；清单直配退路恒 false） */
  readonly isGit: boolean
  /** 预渲染目录事实（目录键注册表不可达时缺席） */
  readonly dirs?: SpecPromptDirs
}

export async function resolveSpecPromptProject(
  ctx: unknown,
  cwd: string | undefined,
  diag?: (line: string) => void,
): Promise<SpecPromptProjectFacts | undefined> {
  const fail = (reason: string): undefined => {
    diag?.(`[spec] 提示段目录事实未解析——退相对根记法：${reason}`)
    return undefined
  }
  if (cwd === undefined) return fail('会话无工作区（session.header.cwd 缺席）')
  const resolution = seamFaceOf(ctx, 'forge.projectResolution', 'resolveProject')
  if (resolution === undefined) return fail('forge.projectResolution 缝缺席')
  try {
    const resolved = await (resolution.resolveProject as (cwd: string) => Promise<{ projectId?: unknown; isGit?: unknown } | null>)(cwd)
    // 归属解析（git 主树/worktree 归拢主项目）；非 git 工作区恒 null——退 forge.projects
    // 清单按工作区路径直配（forge_dirs 工具路由「db 行路径直配」腿同口径）
    const byGit = typeof resolved?.projectId === 'string' && resolved.isGit === true
    const listed = byGit ? undefined : seamFaceOf(ctx, 'forge.projects', 'listProjects')
    const rows =
      listed === undefined
        ? []
        : await (listed.listProjects as unknown as () => Promise<readonly { id?: unknown; wsPath?: unknown }[]>).call(listed)
    const direct = rows.find((row) => typeof row.wsPath === 'string' && normalizeFsPath(row.wsPath) === normalizeFsPath(cwd))
    const projectId = byGit ? (resolved.projectId as string) : typeof direct?.id === 'string' ? direct.id : undefined
    if (projectId === undefined) return fail(`工作区未归属项目（cwd=${cwd}）`)
    const facts: { isGit: boolean; dirs?: SpecPromptDirs } = { isGit: byGit }
    const dirFacts = seamFaceOf(ctx, 'forge.dirFacts', 'listAnchors')
    if (dirFacts === undefined) {
      diag?.(`[spec] 提示段目录事实未解析——退相对根记法：forge.dirFacts 缝缺席`)
      return facts
    }
    try {
      const anchors = await (dirFacts.listAnchors as (projectId: string) => Promise<readonly { dirKey: string; dir: string }[]>)(
        projectId,
      )
      const dirOf = (dirKey: string): string => {
        const dir = anchors.find((anchor) => anchor.dirKey === dirKey)?.dir
        if (typeof dir !== 'string' || dir === '') throw new Error(`目录键 ${dirKey} 缺席`)
        return dir
      }
      // 工作区分区键均为 {workspaceRoot}/.forge/<段>（project-entries 构造）——文档根取其父目录，
      // 工作区根再取上一级；spec.dir 经本插件登记条目解析（与 forge_resolve_path 同一 resolve）。
      const probesDir = dirOf('project.probes_dir')
      const forgeDir = dirname(probesDir)
      facts.dirs = {
        forgeDir,
        specsDir: dirname(SPEC_DIR_ENTRIES['spec.dir'].resolve({ workspaceRoot: dirname(forgeDir) }, { slug: '{slug}' })),
        probesDir,
        spikesDir: dirOf('project.spikes_dir'),
        tmpDir: dirOf('project.tmp_dir'),
        roundtablesDir: join(forgeDir, 'roundtables'),
      }
    } catch (cause) {
      fail(cause instanceof Error ? cause.message : String(cause))
    }
    return facts
  } catch (cause) {
    return fail(cause instanceof Error ? cause.message : String(cause))
  }
}

/** 五缝惰性工厂结构读取（reflect.get 缝键 → 工厂调用 → 方法在场校验；缺席/劣形/抛 = undefined） */
function seamFaceOf(ctx: unknown, seamKey: string, method: string): Record<string, unknown> | undefined {
  try {
    const factory = (ctx as { reflect?: { get?(name: string): unknown } }).reflect?.get?.(seamKey)
    if (typeof factory !== 'function') return undefined
    const face = (factory as () => unknown)()
    if (face === null || typeof face !== 'object' || typeof (face as Record<string, unknown>)[method] !== 'function') {
      return undefined
    }
    return face as Record<string, unknown>
  } catch {
    return undefined
  }
}

/** git 纪律行（isGitRepo 条件注入——主/子会话两模板逐字双份） */
function gitRule(): string {
  return '\n- 项目为 git 仓库：git 纪律——提交按逻辑单元分批，不混杂无关改动。'
}

/** 路径行内代码（反引号包裹） */
function codePath(p: string): string {
  return `\`${p}\``
}

/**
 * 文档位置与存储约束块（唯一模式一套——主/子会话两模板逐字双份，不抽公共）。
 * dirs 在场 = 目录事实已现查，直接渲染绝对路径；缺席 = 退相对根记法 + 工具查询指引。
 */
function docsBlock(dirs: SpecPromptDirs | undefined): string {
  const sep = dirs?.forgeDir.includes('\\') ? '\\' : '/'
  const treeRow = (branch: string, segments: readonly string[], desc: string): string =>
    `${branch} ${(segments.join(sep) + sep).padEnd(20)}${desc}`
  const tmpRule = dirs === undefined ? '统一放临时区，用完即清' : `统一放 ${codePath(dirs.tmpDir)}，用完即清`
  const landingIntro = dirs === undefined ? '产物落点（目录经 `forge_dirs` 查询，不自行拼接）：' : '产物落点：'
  const probesLanding = dirs === undefined ? '`project.probes_dir`' : codePath(dirs.probesDir)
  const spikesLanding = dirs === undefined ? '`project.spikes_dir`' : codePath(dirs.spikesDir)
  const lookupRule =
    dirs === undefined
      ? '以上各目录的实际绝对路径一律经 forge_dirs 工具查询获取（dirKey 直接查锚目录，带参键该工具会标明所需参数；卷宗、任务目录等带参路径经 forge_resolve_path 目的地解析）——目录树承载结构规范，路径真值以工具查询为准。'
      : '带参目录（卷宗、任务目录等随 slug/localId 变化的路径）经 forge_resolve_path 目的地解析，其余目录键经 forge_dirs 查询。'
  return `### 文档位置与存储约束

文档根：${dirs === undefined ? '`.forge/`（相对项目根；实际绝对路径经 forge_dirs 工具查询）' : codePath(dirs.forgeDir + sep)}

\`\`\`text
${dirs === undefined ? '.forge/' : dirs.forgeDir + sep}
${treeRow('├─', ['specs', '{slug}'], 'Spec 文档（spec.md——用户旅程/改动范围/tiers 交付档位）')}
${treeRow('├─', ['probes'], '探针（一次性验证脚本与取证产物，按 bugId 分子目录；不入 git）')}
${treeRow('├─', ['spikes'], 'Spike（探索验证的结论与脚本，按主题分子目录；不入 git）')}
${dirs === undefined ? '' : treeRow('├─', ['tmp'], '工作区临时区（临时文件统一放此，用完即清；不入 git）') + '\n'}${treeRow('└─', ['roundtables', '{slug}'], '圆桌纪要')}
\`\`\`

存储约束：

- 入文档根仅四类：Spec 文档、探针、Spike、圆桌纪要。
- 代码与测试不入文档根——进仓库源码树。
- 过程产物只归档到对应 {slug} 子目录，不另设他处。
- Spec 文档的成文位置以 Spec 状态段注入的「成文位置」行为准；Spec 状态以管线工具查询为准。

产物管理公约（三条）：

- **放置纪律**：产物按存储地图对号入座——git 内只放交付物与活正本，过程性产物一律进文档根，不散落仓库源码树与根目录。
- **临时文件纪律**：临时文件（调试脚本、一次性探针、中间转储、临时截图）禁止丢在工作目录任意位置——${tmpRule}，绝不入 git。
- **生命周期纪律**：过程文档按「交付 → 复盘 → 知识沉淀 → 提请批准清理」时序管理，批准后删除或归档；\`probes/\`、\`spikes/\`、\`walkthrough/\` 等过程文档永不进 git。

探索（探针与 Spike）——先检索后探索：\`knowledge_search\` 已有结论即复用并引用条目 id，不重复探索。仅以下情况探索；探索只读求证，不改产品代码，结论须能追溯到产物内的证据：

| 种类 | 何时做 | 回答什么 |
|---|---|---|
| 探针 | 一次性验证或取证：复现缺陷、判别根因、核验外部或官方机械的承重假设（装载通道、注册时序、版本行为）、走查取证 | 事实是什么 |
| Spike | 方案级不确定：对接外部系统、引入第三方库或新机制之前 | 可不可行、什么形态、代价多大 |

${landingIntro}

- 探针 → ${probesLanding} 下 \`<bugId>/\`（缺陷链）或 \`<主题>/\`；顶层必须有 \`.md\` 结论——验证了什么、怎么验、结论、证据引用。排查建模报告落此顶层（同缝拦截据此放行）。
- Spike → ${spikesLanding} 下 \`<主题>/\`；必须有 \`README.md\`——问题、结论（可行 / 不可行 / 条件可行）、关键取舍、证据；脚本仅作佐证。
- 两目录均不入 git；需长期保留的结论经 learn 技能进知识库。循环收口复盘时，本次循环产出的探针与 Spike 是事实材料。

${lookupRule}
`
}

/**
 * 主会话段模板（自包含，唯一模式）。
 * 总纲 = Spec/Goal/AC 词汇（状态库/AC 对齐键/状态机逐态表 + human-only 边/流转确认两分/隐式赞同）。
 */
function mainSection(isGitRepo: boolean, dirs: SpecPromptDirs | undefined): string {
  const git = isGitRepo ? gitRule() : ''
  const sep = dirs?.forgeDir.includes('\\') ? '\\' : '/'
  const specDocDir = dirs === undefined ? '.forge/specs/{slug}/' : codePath(`${dirs.specsDir}${sep}{slug}${sep}`)
  return `## Forge 任务管线

### 总纲与核心规则

- 状态存于 spec 管线的状态库（Spec/Goal/AC/文档登记四域，按工作区注册）；一切状态判断以管线工具（forgeSpecs 查询族）的结果为准，不以盘上文件或记忆推断。
- Spec 身份 = slug；Spec 文档目录 = ${specDocDir}；Goal/AC 经 querySpec 父链追溯（spec → goals → acs）查询，不凭记忆复述。
- AC 判据 = 投影对齐键：判据文本逐字精确存储，匹配层 trim + 全半角折叠后精确相等即命中——任务侧承接面 = 自带 acceptance_criteria，拆解时与 AC 判据逐字一致（抄写漂移即投影 unmatched）。
- Spec 状态机 draft → awaiting_approval → approved → in_progress → awaiting_acceptance → completed；驳回（awaiting_approval → draft）与退回（awaiting_acceptance → in_progress）附理由留痕。各态含义与推进条件见下表；completed = 实现验收通过后的冻结快照，不是拆解前置。

| 状态 | 含义 | 进入条件 | 本环节做什么 | 输入 | 输出 |
|---|---|---|---|---|---|
| draft | 文档草稿 | create_spec 创建，或被驳回 | grilling：追问到共识，写 spec.md 与 Goal/AC | 用户想法 | spec.md、Goal、AC |
| awaiting_approval | 文档待评审 | 用户要求送审 | 不推进实现，等用户评审 | draft 终稿 | 用户裁决：通过 / 驳回 |
| approved | 文档定稿，可拆解 | 用户批准 | 拆解：to-tasks，AC 判据逐字落任务 acceptance_criteria，单次 add_tasks | 已批准 spec 的 AC 清单 | 任务清单 |
| in_progress | 实现中 | 拆解任务时由程序流转（approved → in_progress 机械边） | 派发循环执行任务，逐条结算 AC | 任务清单 | 代码、提交、AC 证据 |
| awaiting_acceptance | 实现完成，待验收 | Goals 全 completed 时链式收口进入 | 呈交证据，不做新改动，等用户验收 | AC 投影、提交清单 | 用户裁决：接受 / 退回 |
| completed | 验收通过，冻结 | 用户明示接受（agent 须有显式授权） | 不再改动、不再拆解；后续需求走新 spec | 用户接受 | 冻结快照 |

| 边 | 触发方 | 条件 |
|---|---|---|
| draft → awaiting_approval | agent | 用户要求送审 |
| awaiting_approval → draft | agent，附理由 | 用户驳回 |
| awaiting_approval → approved | agent | 用户批准（指向实现的指令如「拆解」「开做」亦算批准） |
| approved → in_progress | 程序 | 拆解任务时由程序流转；执行任务须用户明确指示 |
| in_progress → awaiting_acceptance | 链式收口 | Goals 全 completed |
| awaiting_acceptance → in_progress | agent，附理由 | 用户退回 |
| awaiting_acceptance → completed | 用户，或经用户显式授权的 agent（human-only） | 用户明示验收通过 |
| completed 之后 | 无出边 | — |

- human-only 边：spec / milestone / roadmap 的 awaiting_acceptance → completed，以及 Goal 的 finalize_goal 确认。agent 只有在人类对该边显式授权后才可代写（如「验收通过」「标 completed」并点名对象）；无显式授权不得自写，也不得以「后续步骤需要」为由推断授权。
- Goal 复核派发：Goal 处于 auto_reviewing 时，主 agent 必须经 \`delegate_expert\` 委派 \`spec-reviewer\` 执行复核，复核报告由该 review agent 调 \`review_goal\` 提交；主 agent 不自写复核报告，也不以 subagent 手写 persona 替代专家委派。仅当 expert-squad 不在场（\`delegate_expert\` 工具不可用）时才退子代理，复核职责与报告口径不变。复核属 agent 职责面，Goal 进入 auto_reviewing 即派发，不等用户指令。派发口径：一位 \`spec-reviewer\` 核查该 spec 全部 Goal，不按 Goal 分派；交叉评审另派 \`architecture-reviewer\`、\`code-reviewer\` 各一位，同时派发的子代理不超过 3 位。循环收口顺序：按循环结束指示依次执行——评审与决断、复盘与知识沉淀、呈报；复盘与知识沉淀先于呈报。
- 阶段流转确认两分——用户动作即赞同、模糊才反问：用户消息明确指向某一阶段（送审、批准、拆解、开跑、退回等）即视为赞同，调用管线工具流转并推进，不再反问；语义模糊（未明确指向阶段推进、存在多个候选下一阶段、无阶段指向词的短指令如「继续」「好」）一律归模糊，维持 ask_user_question 显式确认。
- 裁决问询顺序——先描述、后批量提问：凡需要用户裁决的事项，先在本轮响应消息正文里逐项写清背景、待裁决点与各选项的影响，再调 \`ask_user_question\` 把本轮全部待裁决项一次打包发出；不在消息里描述就直接弹问询，也不把一项裁决拆成多轮逐个提问。
- 逐边推进：一次用户指令只走它指向的那一环及其后的机械边，禁止连推多态；human-only 边只认显式授权，不适用隐式赞同。
- 隐式流转约定：隐式赞同流转后，在对话纪要与流转后回复中注明「隐式赞同：<用户动作>」；驳回态 Spec 不触发隐式翻转——该例外为提示词层软约束。${git}
- 进入指引：用户提出新想法或点名 spec 时，先调 \`enter_spec\` 进入 Spec 状态。

${docsBlock(dirs)}
### 流程

\`\`\`mermaid
flowchart LR
    A[grilling] -->|"spec.md + createSpec"| B{用户评审}
    B -->|"驳回退 draft"| A
    B -->|"approved"| E["to-tasks 拆解（approved 态）"]
    E -->|"任务清单"| F["/run-dag-tasks 派发（in_progress）"]
    F -->|"Goals 全 completed"| D["验收 awaiting_acceptance"]
    D -->|"completed（仅用户确认）"| G["冻结"]
    D -->|"退回"| F
\`\`\`
`
}

/**
 * 子会话裁剪模板（自包含）。
 * 受众判据：六条总纲/流程图为主会话职责面，不入本版；共享基底（文档位置与存储约束
 * + git 句）与主会话版逐字双份。
 */
function subagentSection(isGitRepo: boolean, dirs: SpecPromptDirs | undefined): string {
  const git = isGitRepo ? gitRule() + '\n' : ''
  return `## Forge 工作纪律（子会话）

### 测试分层纪律

- 测试层级模型：单元（白盒——可 import 内部、测内部契约，测试进程内 fake 注入）；集成（灰盒——测试进程内组装真实模块，进程外依赖接口级 fake）；e2e（黑盒——真实应用进程外只经公开接口驱动，替身仅进程外拦截）——判别锚恒为装配位置。
- 层间不降级不越级：能单元覆盖的不升集成，能集成覆盖的不升 e2e。

${docsBlock(dirs)}${git}`
}

/**
 * 管线段全文（纯胶水：角色分流 → 两模板选一 → XML 标签包裹）。
 * 段文本天然不含裸 {{ 占位——目录口径：dirs 在场渲染注册表现查的绝对路径，缺席退相对根记法
 * （AGENTS 1.7 目录真值唯一事实源 = 目录键注册表）。
 */
export function renderSpecPipelineSection(vars: SpecPipelineSectionVars = {}): string {
  const body =
    vars.subagent === true ? subagentSection(vars.isGitRepo === true, vars.dirs) : mainSection(vars.isGitRepo === true, vars.dirs)
  // 标签行独立成 HTML 块：开标签后/闭标签前各留空行，段内 markdown（标题/列表/围栏）
  // 才不被 HTML 块吞掉内联化（GUI 按 markdown 渲染系统提示词）。
  return `<${XML_TAGS.forgePipeline}>\n\n${body}\n</${XML_TAGS.forgePipeline}>`
}

/** 官方 PromptAssembly 消费子面（system-prompt/assemble waterfall 载荷——sections 可变） */
export interface SpecPromptAssemblyFace {
  readonly sections: { readonly name: string; text: string }[]
}

/**
 * 装配 waterfall 改写体（纯胶水）：对已组装的 forge:pipeline 段现查目录事实并重渲染——
 * 官方段 text 回调同步、目录事实现查异步，故绝对路径渲染落在 waterfall（官方
 * `system-prompt/assemble` 语义：waterfall 返回值权威）。段缺席/空串（预设未命中过滤）/
 * 目录事实未解析 = 原样返回（段文本保持相对根记法）。
 */
export async function renderPipelineDirsInto(
  assembly: SpecPromptAssemblyFace,
  facts: SpecPromptProjectFacts | undefined,
  vars: Omit<SpecPipelineSectionVars, 'subagent' | 'dirs' | 'isGitRepo'>,
  isSubagent: boolean,
): Promise<void> {
  const section = assembly.sections.find((candidate) => candidate.name === FORGE_PIPELINE_SECTION_NAME)
  if (section === undefined || section.text === '' || facts === undefined) return
  section.text = renderSpecPipelineSection({ ...vars, subagent: isSubagent, isGitRepo: facts.isGit, dirs: facts.dirs })
}

/** 会话工作区根（官方 session.header.cwd——与 forge_dirs 工具路由同读取位；缺席 = undefined） */
export function sessionCwdOf(context: SpecAssembleContext | undefined): string | undefined {
  const cwd: unknown = context?.agent?.session?.header?.cwd
  return typeof cwd === 'string' && cwd !== '' ? cwd : undefined
}
