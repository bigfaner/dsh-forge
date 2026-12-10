// forge:spec 提示段渲染（spec-stage-handoff prompt-sections 第一至五节）：
// 协作总纲（forge:spec）——处于协作状态时非空、否则空串；正文是不含阶段参数的常量文本，只有段首行
// 随有无锚变化（无锚「当前无锚」/ 有锚「当前锚 <slug>」）；状态信息一律不进本段。
// 状态段（forge:spec-state）——待验收告知（有则前置，与协作状态无关）+ 状态段头 + 阶段规则；
// 非协作态且无告知时两段均为空串，子会话装配恒为空串。
// 段以 text(context) 函数形态注册——每步求值时经 effectiveState 叠加读（挂起意图优先，
// 否则投影折叠态）取会话的生效状态。
// 渲染本体为纯函数（renderSpecCollabSection）：输入生效状态，输出段文本；
// 求值体（makeSpecCollabSection）只做 context → 生效状态的胶水，零探测零判据。
import { SPEC_STATES, type SpecStatus } from '../domain/status-machines.js'
import {
  specTiersDescription,
  type SpecAnchorSnapshot,
} from '../domain/specs/service.js'
import {
  replacePromptPlaceholders,
  detectResidualPlaceholder,
} from '@dsh-forge/lib-api/tools/prompt-placeholder'
import { emitDiagOrFallback } from '@dsh-forge/lib-diag'
import {
  SPEC_COLLAB_MD,
  SPEC_STATE_APPROVED_MD,
  SPEC_STATE_AWAITING_ACCEPTANCE_MD,
  SPEC_STATE_AWAITING_APPROVAL_MD,
  SPEC_STATE_DRAFT_MD,
  SPEC_STATE_COMPLETED_MD,
  SPEC_STATE_DISCARDED_MD,
  SPEC_STATE_IN_PROGRESS_MD,
  SPEC_STATE_PENDING_NOTICE_MD,
  SPEC_STATE_UNLINKED_MD,
} from '../prompt/prompts.js'
import type { SpecAssembleContext, SpecPromptSection } from '../faces.js'
import {
  SPEC_STAGE_LABELS,
  handoffsOf,
  type ForgeSpecState,
} from './projection.js'
import type { PendingSpecIntents } from './pending.js'
import { effectiveState } from './effective-state.js'
import { isSubagentAssembly, sessionCwdOf } from '../prompt/index.js'

/** forge:spec 段名（协作总纲）。 */
export const SPEC_SECTION_NAME = 'forge:spec'

/** forge:spec 段序（段序表 prompt-consolidation：knowledge-domains 570 之后）。 */
export const SPEC_SECTION_ORDER = 580

/** spec 表查询缝：按锚 slug 现查该 spec 的状态——查不到返回 undefined。 */
export type SpecStatusQuery = (slug: string) => SpecStatus | undefined

/**
 * 状态段查询缝：按锚 slug 现查状态头原料（状态 / 挂链 / 进入时间）——查不到返回 undefined。
 * cwd = 会话工作区根（spec 归属键由它派生，与 forge_dirs 工具路由同一读取位）；缺席由装配方
 * 自行处理——生产桥缺 cwd 即查不到（不猜归属）。
 */
export type SpecAnchorQuery = (
  slug: string,
  cwd: string | undefined,
) => SpecAnchorSnapshot | undefined

/**
 * 状态段头渲染纯函数（prompt-sections 第二节）：三行依次为当前锚、挂链、中文阶段名与进入时间。
 * 锚查不到 → 只有「已失效」一行。文本由模板字符串现拼，不注册系统提示词变量。
 */
export function renderSpecStatusHeader(
  slug: string,
  snapshot: SpecAnchorSnapshot | undefined,
): string {
  if (snapshot === undefined) {
    return `【Spec 状态】当前锚 ${slug} 已失效（spec 表中查不到）。`
  }
  const linkLine =
    snapshot.milestone === null
      ? '独立 Spec，不隶属于任何 roadmap 或 milestone；'
      : `属于 roadmap「${snapshot.milestone.roadmapTitle}」的 milestone「${snapshot.milestone.title}」（序号 ${snapshot.milestone.seq}）；`
  const stage = SPEC_STAGE_LABELS[snapshot.specStatus]
  const stageLine =
    stage === undefined
      ? snapshot.specStatus
      : `${stage}（${snapshot.specStatus}）`
  return [
    `【Spec 状态】当前锚 ${slug}；`,
    linkLine,
    `当前阶段：${stageLine}，自 ${formatEnteredAt(snapshot.enteredAt)} 起；`,
  ].join('\n')
}

/** 进入时间按宿主本地时区呈现为「YYYY-MM-DD HH:mm」（prompt-sections 示例形态）；不可解析则原样呈现库内值。 */
function formatEnteredAt(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const pad = (n: number): string => String(n).padStart(2, '0')
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}`
  )
}

/**
 * 协作总纲四条（段首行之后的常量文本，六阶段逐字相等）——正文正本 prompts/spec-collab.md
 * （构建期内联，md 为唯一正本；本函数只做选块与拼接，不在 md 内部做切除）。
 * 「事实自己查，决策才问人」一条已抽到 forge:tenets（project），本段不再出现。
 * 唯一占位符 <交付档位说明> 注入六档含义行（specTiersDescription——单源 lib
 * DELIVERY_TIER_MEANINGS，总纲档位说明文本由程序生成不手抄）。
 * 替换后接入现成的占位符残留扫描（detectResidualPlaceholder）：未登记尖括号 = 渲染缺陷，
 * warn 诊断留痕（event spec-collab-placeholder-residual），正文原样渲染不阻载——
 * 断言面归单测（渲染结果零未登记尖括号，残留即使测试失败）。
 */
function specCollabBody(): string {
  const body = replacePromptPlaceholders(SPEC_COLLAB_MD.trim(), {
    交付档位说明: specTiersDescription(),
  })
  const residual = detectResidualPlaceholder(body)
  if (residual !== undefined) {
    emitDiagOrFallback(undefined, {
      event: 'spec-collab-placeholder-residual',
      level: 'warn',
      message: `协作总纲渲染残留占位符 <${residual}>——正文原样渲染不阻载，残留使单测失败`,
    })
  }
  return body
}

/**
 * forge:spec 段渲染纯函数。
 * 非协作态 → 空串（官方 system-prompt 对空串 section 整体过滤）；
 * 协作态 → 段首行只写当前锚的有无，其后为不随阶段变化的协作总纲。
 */
export function renderSpecCollabSection(state: ForgeSpecState): string {
  if (!state.active) return ''
  const anchorLine =
    state.slug === null
      ? '【Spec 状态】当前无锚'
      : `【Spec 状态】当前锚 ${state.slug}`
  return `${anchorLine}\n${specCollabBody()}`
}

/** text(context) 求值体的依赖切片（生产装配由 host/index.ts 接线；测试传替身）。 */
export interface SpecCollabSectionDeps {
  /** 单槽挂起意图存储（挂起意图优先读法的内存侧）。 */
  readonly pending: PendingSpecIntents
  /** 投影折叠态读取缝（await 后的就绪句柄 stateOf 同签名）。 */
  readonly stateOf: (session: object) => ForgeSpecState
  /** spec 表查询缝（每步现查零缓存——待验收告知按交接标记逐个取当前状态）。 */
  readonly querySpec: SpecStatusQuery
  /** 状态段头查询缝（每步现查零缓存——状态段按锚取状态 / 挂链 / 进入时间）。 */
  readonly queryAnchor: SpecAnchorQuery
  /** 目录查询缝：按会话 cwd 现查 Spec 文档基目录（每步现查零缓存）；缺席或返回 undefined = 不出成文位置行。 */
  readonly specsDirOf?: (cwd: string | undefined) => SpecsDir
  /**
   * validate_mermaid 工具在场性缝（官方 tools 面按名现查——每次求值期调用零缓存，AGENTS 1.6；
   * 返回/抛错按缺席处理）。缺席缝 = 按工具缺席（半句不出现）。
   */
  readonly mermaidToolPresent?: () => boolean
}

/** forge:spec-state 段名（状态段头 + 当前阶段规则）。 */
export const SPEC_STATE_SECTION_NAME = 'forge:spec-state'

/** forge:spec-state 段序（段序表 prompt-consolidation：forge:spec 580 之后）。 */
export const SPEC_STATE_SECTION_ORDER = 590

/**
 * 成文位置行原料：Spec 文档基目录（目录查询同源的绝对路径）。
 * undefined = 目录查询不可用——不出成文位置行，不退回相对路径（兜底归装配方）。
 */
export type SpecsDir = string | undefined

/** 路径分隔符随基目录拼写：Windows 反斜杠 / posix 斜杠。 */
function pathSepOf(specsDir: string): string {
  return specsDir.includes('\\') ? '\\' : '/'
}

/** spec 目录路径（基目录 + slug，行尾带分隔符）。 */
function specDirPathOf(specsDir: string, slug: string): string {
  return `${specsDir}${pathSepOf(specsDir)}${slug}${pathSepOf(specsDir)}`
}

/** spec 文档路径。 */
function specDocPathOf(specsDir: string, slug: string): string {
  return `${specDirPathOf(specsDir, slug)}spec.md`
}

/**
 * validate_mermaid 在场半句（prompt-consolidation 条件句——起草「用例图」条目尾，
 * 工具在场才追加；文本不进 md，由渲染函数按在场性拼接）。
 */
const MERMAID_PRESENT_SUFFIX = '；图写入前先过 validate_mermaid'

/** 用例图条目行前缀（draft 成文规则——半句只追加到这一行）。 */
const USE_CASE_LINE_PREFIX = '- 用例图'

/** 目录不可查时整行省略：滤除以给定前缀开头的行（成文位置行——不退回相对路径，兜底归装配方）。 */
function omitLineOf(body: string, linePrefix: string): string {
  return body
    .split('\n')
    .filter((line) => !line.startsWith(linePrefix))
    .join('\n')
}

/**
 * 无锚起步状态段（prompt-consolidation 目标文本）：正文正本 prompts/spec-state-unlinked.md
 * （构建期内联，md 为唯一正本；本函数只做整行省略与占位符替换）。
 * 占位符 <Spec 文档基目录> 取目录查询同源的绝对路径（行尾带分隔符）；<slug> 是写给 agent
 * 看的字面写法（slug 尚未生成），不在值表内即原样保留。
 * 成文位置行仅在基目录可查时输出——无锚也要有成文位置：用户随时可能说「成文吧」。
 */
function renderSpecStartSection(specsDir: SpecsDir): string {
  let body = SPEC_STATE_UNLINKED_MD.trim()
  if (specsDir === undefined) body = omitLineOf(body, '- 成文位置：')
  return replacePromptPlaceholders(body, {
    'Spec 文档基目录':
      specsDir === undefined ? '' : `${specsDir}${pathSepOf(specsDir)}`,
  })
}

/** spec 设计产物目录路径（基目录 + slug + design，行尾带分隔符）。 */
function designDirPathOf(specsDir: string, slug: string): string {
  return `${specDirPathOf(specsDir, slug)}design${pathSepOf(specsDir)}`
}

// ────────────────────────── 「接下来可做」（prompt-sections 第二节、第三节） ──────────────────────────

/** 状态机边表的全部出边键「from>to」——由 SPEC_STATES 推导，边表增边即编译失败。 */
type SpecEdgeKey = {
  [From in SpecStatus]: (typeof SPEC_STATES.states)[From]['targets'][number] extends infer To
    ? To extends SpecStatus
      ? `${From}>${To}`
      : never
    : never
}[SpecStatus]

/**
 * 废弃相关段正文（正本 prompts/spec-state-discarded.md——构建期内联，md 为唯一正本）：
 * 三行依次为废弃只读声明、废弃出边事项（五条入边共用一句，渲染时去重）、恢复边事项。
 * 本文件只做选行与拼接，不内写段正文（对账3 结构 pin：渲染源不含段正文字面量）。
 */
const [
  DISCARDED_READ_ONLY_LINE = '',
  DISCARD_EDGE_ITEM = '',
  RESTORE_EDGE_ITEM = '',
] = SPEC_STATE_DISCARDED_MD.trim().split('\n')

/**
 * 每条出边对应的事项；一条用户决定同时覆盖多条出边时共用一句，渲染时去重。
 * 边表是唯一真源：这里不另记「哪些状态有哪些出边」，只给每条边配一句。
 */
const NEXT_ITEM_BY_EDGE: Record<SpecEdgeKey, string> = {
  'draft>awaiting_approval': '继续完善文档；用户要求送审后流转到待评审',
  'awaiting_approval>approved':
    '用户审阅后批准，或显式指令驳回（驳回须附理由）',
  'awaiting_approval>draft': '用户审阅后批准，或显式指令驳回（驳回须附理由）',
  'approved>in_progress': '首次派发',
  'in_progress>awaiting_acceptance': '全部 Goal 完成后进入待验收',
  'awaiting_acceptance>completed': '用户验收通过或退回（退回须附理由）',
  'awaiting_acceptance>in_progress': '用户验收通过或退回（退回须附理由）',
  // 废弃是一个用户决定，覆盖五条入边——共用一句，渲染时去重；句正本见 DISCARD_EDGE_ITEM
  'draft>discarded': DISCARD_EDGE_ITEM,
  'awaiting_approval>discarded': DISCARD_EDGE_ITEM,
  'approved>discarded': DISCARD_EDGE_ITEM,
  'in_progress>discarded': DISCARD_EDGE_ITEM,
  'awaiting_acceptance>discarded': DISCARD_EDGE_ITEM,
  'discarded>draft': RESTORE_EDGE_ITEM,
}

/** 不落在出边上的阶段内事项：出边事项之前、之后各排一次。 */
const STAGE_LOCAL_ITEMS: Partial<
  Record<SpecStatus, { readonly before?: string; readonly after?: string }>
> = {
  awaiting_approval: {
    after:
      '需要时派专家评审，评审发现问题经 update_spec、replace_spec_goals 原地修订后重新派评审（重新派 spec-reviewer 调 review_goal，复核行只追加、读最新文档，不经状态流转）',
  },
  approved: {
    before: '做设计',
    after: '拆解后由用户指示是否执行；首次派发时转入实现中',
  },
  in_progress: { before: '继续、暂停或停止任务循环' },
}

/** 状态段收尾句：任何阶段不设默认动作。 */
const AWAIT_USER_ORDER = '等用户下令。'

/**
 * 「接下来可做」行（prompt-sections 第二节）：按状态机边表列出当前状态全部出边对应的
 * 事项，以「等用户下令。」收尾；无出边 = 无后续动作。状态不在边表内 = 不出这一行。
 */
function renderNextActions(specStatus: SpecStatus): string {
  if (!(specStatus in SPEC_STATES.states)) return ''
  const local = STAGE_LOCAL_ITEMS[specStatus]
  const targets =
    SPEC_STATES.states[specStatus as keyof typeof SPEC_STATES.states].targets
  const edgeItems = targets.map(
    (to) => NEXT_ITEM_BY_EDGE[`${specStatus}>${to}` as SpecEdgeKey],
  )
  const items = [local?.before, ...edgeItems, local?.after].filter(
    (item): item is string => item !== undefined,
  )
  return `接下来可做：${items.length === 0 ? '无后续动作' : [...new Set(items)].join('；')}。${AWAIT_USER_ORDER}`
}

/**
 * forge:spec-state 段渲染纯函数 = 待验收告知（有则前置）+ 状态段头 + 当前阶段规则 + 「接下来可做」。
 * 非协作态 → 只可能有待验收告知，否则空串；无锚（起步）→ 起步状态段；有锚 → 先出状态段头
 * （锚查不到 = 仅「已失效」一行、不接规则），再接阶段规则与「接下来可做」（prompt-sections 第三节）。
 */
export function renderSpecStageSection(
  state: ForgeSpecState,
  anchor: SpecAnchorSnapshot | undefined,
  specsDir: SpecsDir = undefined,
  pendingAcceptance: readonly string[] = [],
  mermaidToolPresent = false,
): string {
  const notice = renderPendingAcceptanceNotice(pendingAcceptance)
  if (!state.active) return notice
  const stage = renderCollabStageSection(
    state,
    anchor,
    specsDir,
    mermaidToolPresent,
  )
  return notice === '' ? stage : `${notice}\n${stage}`
}

/** 协作态的状态段（不含待验收告知）：无锚起步段，或状态段头 + 阶段规则。 */
function renderCollabStageSection(
  state: ForgeSpecState,
  anchor: SpecAnchorSnapshot | undefined,
  specsDir: SpecsDir,
  mermaidToolPresent: boolean,
): string {
  if (state.slug === null) return renderSpecStartSection(specsDir)
  // 有锚：段头恒出（查不到 = 仅失效一行）；规则部分按阶段取，拼在段头之后
  const header = renderSpecStatusHeader(state.slug, anchor)
  const body = renderSpecStageBody(
    state.slug,
    anchor?.specStatus,
    specsDir,
    mermaidToolPresent,
  )
  return body === '' ? header : `${header}\n${body}`
}

// ────────────────────────── 待验收告知（prompt-sections 第五节） ──────────────────────────

/**
 * 待验收告知纯函数（prompt-consolidation：正文正本 prompts/spec-state-pending-notice.md——
 * 首行为告知首行、其余行为告知正文；<slug> 清单行不进 md，由本函数逐行生成）：
 * slug 清单按升序排稳后以 Markdown 有序列表逐行列出（序号从 1 起、行尾无句号），
 * 清单与正文之间空一行；清单为空 → 空串（不输出这一段）。
 */
export function renderPendingAcceptanceNotice(
  slugs: readonly string[],
): string {
  if (slugs.length === 0) return ''
  const [heading, ...bodyLines] =
    SPEC_STATE_PENDING_NOTICE_MD.trim().split('\n')
  const list = [...slugs].sort().map((slug, index) => `${index + 1}. ${slug}`)
  return [heading, ...list, '', bodyLines.join('\n')].join('\n')
}

/**
 * 交接标记中当前为待验收的 slug（升序）：每个标记经 spec 表查询缝现查零缓存——
 * 日志标记只是线索，以 spec 表为准；查不到或非待验收的不列。
 */
function pendingAcceptanceOf(
  handoffs: readonly string[],
  querySpec: SpecStatusQuery,
): string[] {
  return handoffs
    .filter((slug) => querySpec(slug) === 'awaiting_acceptance')
    .sort()
}

/**
 * 阶段规则 + 「接下来可做」（纯规则部分，不含段头）——prompt-sections 第三节逐阶段：
 * draft 成文规则 / awaiting_approval 评审规则（弹框或消息中要求派评审时执行）/ approved 设计与
 * 拆解规则 / in_progress 指向任务循环 / awaiting_acceptance 验收规则 / completed 冻结规则。
 * 状态不在边表内 → 空串（只出段头）。
 */
function renderSpecStageBody(
  slug: string,
  specStatus: SpecStatus | undefined,
  specsDir: SpecsDir,
  mermaidToolPresent: boolean,
): string {
  if (specStatus === undefined || !(specStatus in SPEC_STATES.states)) return ''
  const lines = specStageRuleLines(
    slug,
    specStatus,
    specsDir,
    mermaidToolPresent,
  )
  lines.push(renderNextActions(specStatus))
  return lines.join('\n')
}

/**
 * 起草规则段：md 正本 + <Spec 文档路径> 占位符替换；基目录缺席时成文位置行整行省略。
 * validate_mermaid 在场（prompt-consolidation sp3——每次求值期经在场性缝现查的布尔给入）时，
 * 「用例图」条目尾追加半句；缺席缝/缺席 = 原行不变。
 */
function draftRuleLinesOf(
  specsDir: SpecsDir,
  slug: string,
  mermaidToolPresent: boolean,
): string {
  let body = SPEC_STATE_DRAFT_MD.trim()
  if (specsDir === undefined) body = omitLineOf(body, '- 成文位置：')
  else
    body = replacePromptPlaceholders(body, {
      'Spec 文档路径': specDocPathOf(specsDir, slug),
    })
  if (!mermaidToolPresent) return body
  return body
    .split('\n')
    .map((line: string) =>
      line.startsWith(USE_CASE_LINE_PREFIX)
        ? `${line}${MERMAID_PRESENT_SUFFIX}`
        : line,
    )
    .join('\n')
}

/** 已批准规则段：md 正本 + <设计目录> 占位符替换；基目录缺席时设计产物落点行整行省略（沿用现行为）。 */
function approvedRuleLinesOf(specsDir: SpecsDir, slug: string): string {
  let body = SPEC_STATE_APPROVED_MD.trim()
  if (specsDir === undefined) return omitLineOf(body, '- 设计产物放 ')
  return replacePromptPlaceholders(body, {
    设计目录: designDirPathOf(specsDir, slug),
  })
}

/** 各阶段规则行（不含「接下来可做」）。 */
function specStageRuleLines(
  slug: string,
  specStatus: SpecStatus,
  specsDir: SpecsDir,
  mermaidToolPresent: boolean,
): string[] {
  switch (specStatus) {
    case 'draft':
      // 正文正本 prompts/spec-state-draft.md（构建期内联）；<Spec 文档路径> 占位符取真实值；
      // validate_mermaid 在场半句按求值期现查的在场性条件追加（prompt-consolidation sp3）。
      return [draftRuleLinesOf(specsDir, slug, mermaidToolPresent)]
    case 'awaiting_approval':
      // 正文正本 prompts/spec-state-awaiting-approval.md（构建期内联，无占位符无条件句）
      return [SPEC_STATE_AWAITING_APPROVAL_MD.trim()]
    case 'approved':
      // 正文正本 prompts/spec-state-approved.md（构建期内联）；<设计目录> 占位符取真实值
      // （设计产物目录 = spec 文档目录下的 design 子目录，绝对路径）
      return [approvedRuleLinesOf(specsDir, slug)]
    case 'in_progress':
      // 正文正本 prompts/spec-state-in-progress.md（构建期内联，无占位符无条件句）
      return [SPEC_STATE_IN_PROGRESS_MD.trim()]
    case 'awaiting_acceptance':
      // 正文正本 prompts/spec-state-awaiting-acceptance.md（构建期内联，无占位符无条件句）
      return [SPEC_STATE_AWAITING_ACCEPTANCE_MD.trim()]
    case 'completed':
      // 正文正本 prompts/spec-state-completed.md（构建期内联，无占位符无条件句）
      return [SPEC_STATE_COMPLETED_MD.trim()]
    case 'discarded':
      // 已废弃：没有阶段问题，只读呈现——单行只读声明，不接任何阶段规则
      //（留档查询、恢复均由用户经 GUI 驱动；「接下来可做」由边表 discarded→draft 推出）
      return [DISCARDED_READ_ONLY_LINE]
  }
}

/**
 * forge:spec-state 段（text(context) 函数形态）：
 * 与 forge:spec 同一条叠加读缝（挂起意图优先，否则投影折叠态），有锚时先出状态段头
 * 再按阶段接规则；无锚只出起步状态段。渲染函数导出为纯函数供单测——断言一律落在其返回值上。
 */
export function makeSpecStageSection(
  deps: SpecCollabSectionDeps,
): SpecPromptSection {
  return {
    name: SPEC_STATE_SECTION_NAME,
    order: SPEC_STATE_SECTION_ORDER,
    text: (context: SpecAssembleContext | undefined): string =>
      specStageSectionText(
        deps,
        context,
        deps.specsDirOf?.(sessionCwdOf(context)),
      ),
  }
}

/**
 * forge:spec-state 段文本现算（求值体本体）：状态、状态头原料与成文位置基目录均现查零缓存。
 * specsDir 由调用方给入——同步 text 回调经注入缝取，waterfall 重渲染经已 await 的目录事实取。
 */
export function specStageSectionText(
  deps: SpecCollabSectionDeps,
  context: SpecAssembleContext | undefined,
  specsDir: SpecsDir,
): string {
  // 7.3 常驻段瘦身：子会话装配路径段名清单不含协作两段——text 恒空串，
  // 官方 system-prompt 对空串 section 整体过滤（判据单点 isSubagentAssembly）。
  if (isSubagentAssembly(context)) return ''
  const session = context?.agent?.session as object | undefined
  const logged = deps.stateOf(session ?? {})
  const pending = session !== undefined ? deps.pending.get(session) : undefined
  const state = effectiveState(pending ?? null, logged)
  // 会话 cwd 供 spec 归属键派生（与 forge_dirs 工具路由同一读取位 session.header.cwd）
  const cwd = sessionCwdOf(context)
  // 交接标记只存在于日志折叠态（挂起意图不携带）——取 logged 而非叠加读结果
  const pendingAcceptance = pendingAcceptanceOf(
    handoffsOf(logged),
    deps.querySpec,
  )
  // validate_mermaid 在场性每次求值期现查零缓存（缝抛/缺席 = 按缺席，fail-soft 不阻渲染）
  const mermaidPresent = mermaidPresentOf(deps)
  if (state.slug === null)
    return renderSpecStageSection(
      state,
      undefined,
      specsDir,
      pendingAcceptance,
      mermaidPresent,
    )
  return renderSpecStageSection(
    state,
    deps.queryAnchor(state.slug, cwd),
    specsDir,
    pendingAcceptance,
    mermaidPresent,
  )
}

/** validate_mermaid 在场性现查（缝缺席/抛错 = 按缺席——检测结果零缓存，AGENTS 1.6）。 */
function mermaidPresentOf(deps: SpecCollabSectionDeps): boolean {
  if (deps.mermaidToolPresent === undefined) return false
  try {
    return deps.mermaidToolPresent() === true
  } catch {
    return false
  }
}

/** 官方 PromptAssembly 消费子面（system-prompt/assemble waterfall 载荷——sections 可变） */
export interface SpecStageAssemblyFace {
  readonly sections: { readonly name: string; text: string }[]
}

/**
 * 装配 waterfall 改写体（纯胶水）：目录事实异步现查完成后，按注入的基目录重渲染
 * forge:spec-state 段。段缺席/空串（子会话装配整体过滤）= 原样。
 */
export function renderStageSectionInto(
  assembly: SpecStageAssemblyFace,
  deps: SpecCollabSectionDeps,
  context: SpecAssembleContext | undefined,
  specsDir: SpecsDir,
): void {
  const section = assembly.sections.find(
    (candidate) => candidate.name === SPEC_STATE_SECTION_NAME,
  )
  if (section === undefined || section.text === '') return
  section.text = specStageSectionText(deps, context, specsDir)
}

/**
 * forge:spec 段（text(context) 函数形态）：
 * 每步按 context.agent 对应会话取生效状态（经 effectiveState 叠加读）后委托纯渲染；
 * 总纲不随 spec 状态变化，故不查 spec 表。渲染函数导出为纯函数供单测——断言一律落在其返回值上。
 */
export function makeSpecCollabSection(
  deps: SpecCollabSectionDeps,
): SpecPromptSection {
  return {
    name: SPEC_SECTION_NAME,
    order: SPEC_SECTION_ORDER,
    text: (context: SpecAssembleContext | undefined): string => {
      // 7.3 常驻段瘦身：子会话装配路径段名清单不含协作两段——text 恒空串，
      // 官方 system-prompt 对空串 section 整体过滤（判据单点 isSubagentAssembly）。
      if (isSubagentAssembly(context)) return ''
      const session = context?.agent?.session as object | undefined
      const logged = deps.stateOf(session ?? {})
      const pending =
        session !== undefined ? deps.pending.get(session) : undefined
      const state = effectiveState(pending ?? null, logged)
      return renderSpecCollabSection(state)
    },
  }
}
