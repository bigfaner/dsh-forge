// forge:knowledge 系统提示词两段（prompt-consolidation design 二/4.6——段序表 560/570；
// 正文 md 化：静态段以 prompts/knowledge.md 为正本经构建期内联，<最大层级> 占位符取
// lib/api 常量；两段标签边界改走 lib/api wrapXmlBlock 包裹函数）。
// 两段函数化、独立注册（静态段无条件注入——fix-11 裁决 B 侧能力性指引；动态段无
// 域时 text 空返 ''，空段在官方
// 装配渲染期自然消失）：
//   · 静态段 forge:knowledge（order 560）：wrapXmlBlock 包裹 md 正本——零工具说明
//     （工具加载由 dsh 机械承载）+ 归档规则块（rubric——固定规则零 turn 态，放静态段
//     零注入成本；动态段只做一行指认）；
//   · 动态域索引段 forge:knowledge-domains（order 570）：text 函数每 turn 实时
//     聚合域树（DomainIndexRow[]——目录树渲染：顶域主行 + 子域缩进行；简介有则
//     展示无则省略；双限截断），边界同经 wrapXmlBlock（域树渲染逻辑不变）。
// 两段经 scoped 注册缝随会话绑定注入（service/session-prompt.ts——AssembleContext
// 无会话信息，绑定经 session-bind 时刻 scoped 注册闭包承载）。
// 契约单一来源：域层级上限取 @dsh-forge/lib-api 常量（由调用方经 maxDepth 注入）；
// 标签名单源 XML_TAGS；本模块零工具定义引用。
// 注意：SystemPrompt 段文本默认 {{var}} 插值（未知引用会炸渲染）——两段文本禁用裸 {{。
import { XML_TAGS } from '@dsh-forge/lib-api/xml-tags'
import { replacePromptPlaceholders } from '@dsh-forge/lib-api/tools/prompt-placeholder'
import { wrapXmlBlock } from '@dsh-forge/lib-api/tools/wrap-xml-block'
import { KNOWLEDGE_MD } from './prompts.js'
import type { DomainIndexRow } from '../service/internal.js'

/** 静态段名（prompt-consolidation 段序表定死） */
export const KNOWLEDGE_SECTION_NAME = 'forge:knowledge'

/** 静态段序（段序表：560——test-discipline 550 之后） */
export const KNOWLEDGE_SECTION_ORDER = 560

/** 动态域索引段名（prompt-consolidation 段序表定死） */
export const KNOWLEDGE_DOMAINS_SECTION_NAME = 'forge:knowledge-domains'

/** 动态段序（静态段紧后） */
export const KNOWLEDGE_DOMAINS_SECTION_ORDER = 570

/** 动态段内容行总量上限（含顶域主行与子域行，不含首尾标签与指认行；超限附计数行） */
export const KNOWLEDGE_DOMAINS_MAX_ROWS = 28

/** 单顶域行配额（主行 1 + 子域行至多 5；超配子域按条目数截——保留条目数多者） */
export const KNOWLEDGE_DOMAINS_ROWS_PER_TOP = 6

/** 静态段渲染入参（域层级上限——lib/api 常量由调用方注入） */
export interface KnowledgeStaticSectionVars {
  /** 域层级上限（@dsh-forge/lib-api FRONTMATTER_DOMAIN_MAX_DEPTH） */
  readonly maxDepth: number
}

/**
 * 静态段全文（纯胶水）：knowledge.md 整文 + <最大层级> 占位符替换 + wrapXmlBlock
 * 标签包裹（knowledge-base 标签——XML_TAGS 封闭集单源；开标签后/闭标签前各留空行，
 * 段内 markdown 不被 HTML 块吞掉内联化）。归档规则块 = 沉淀归档 rubric（圆桌裁决
 * 2026-11-05：机制不强制归档、agent 自判按本规则执行）；与动态段的协调：md 内
 * `<knowledge-domains>` 互指（XML 标签非占位符——替换表不含此名，原样透传）。
 */
export function renderKnowledgeStaticSection({
  maxDepth,
}: KnowledgeStaticSectionVars): string {
  const body = replacePromptPlaceholders(KNOWLEDGE_MD, {
    最大层级: String(maxDepth),
  })
  return wrapXmlBlock(XML_TAGS.knowledgeBase, body)
}

/** 单条索引行渲染（顶域主行 `路径 — 简介`；简介缺席降级 `<无简介>`） */
function topLineOf(row: DomainIndexRow): string {
  return row.description !== null
    ? `${row.domainPath} — ${row.description}`
    : `${row.domainPath} — <无简介>`
}

/** 子域行渲染（叶名 + 树形连接符，两空格/层缩进；简介有则附、无则省） */
function childLineOf(row: DomainIndexRow, isLast: boolean): string {
  const indent = '  '.repeat(row.depth - 1)
  const connector = isLast ? '└─ ' : '├─ '
  const leaf = row.domainPath.split('/').pop() ?? row.domainPath
  const desc = row.description !== null ? ` — ${row.description}` : ''
  return `${indent}${connector}${leaf}${desc}`
}

/** 单顶域块行集（主行 + 子域行；截断按条目数选取、显示按域路径字典序；超配额附 `… 还有 N 个子域` 行） */
function topBlockOf(
  top: DomainIndexRow,
  descendants: readonly DomainIndexRow[],
): string[] {
  const quota = KNOWLEDGE_DOMAINS_ROWS_PER_TOP - 1 // 主行占 1
  const kept = [...descendants]
    .sort(
      (a, b) =>
        b.entryCount - a.entryCount || (a.domainPath < b.domainPath ? -1 : 1),
    ) // 截断先于排序：按条目数选取保留者，并列按路径字典序
    .slice(0, quota)
    .sort((a, b) => (a.domainPath < b.domainPath ? -1 : 1)) // 显示按域路径字典序
  const hidden = descendants.length - kept.length
  const lines = [topLineOf(top)]
  kept.forEach((row, i) => {
    lines.push(childLineOf(row, i === kept.length - 1 && hidden === 0))
  })
  if (hidden > 0) {
    const indent = '  '.repeat(descendants[0]!.depth - 1)
    lines.push(`${indent}└─ … 还有 ${hidden} 个子域`)
  }
  return lines
}

/**
 * 动态域索引段全文（纯函数——行集由实时聚合的 DomainIndexRow[] 供数，目录树形态；
 * 渲染逻辑不变，仅标签边界改走 wrapXmlBlock）。顶域行顶格、子域两空格/层缩进
 * （├─/└─ 按兄弟位置）；顶层域与保留子域均按域路径字典序显示；子域简介有则展示、
 * 无则省略；单顶域行配额 KNOWLEDGE_DOMAINS_ROWS_PER_TOP（超配按条目数截——保留条目数多
 * 的子域，并列按路径字典序，截断先于排序）、总量 KNOWLEDGE_DOMAINS_MAX_ROWS
 * （超总量顶域整块截并附 `… 还有 N 个域` 计数行）；树体包 fenced code block +
 * 段尾固定指认行（归档规则在静态段 + 子域 prefix 构成规则）。
 * count ≤ 0 域隐去；空行集 → 空串（段整体退场）。
 */
export function renderKnowledgeDomainsSection(
  rows: readonly DomainIndexRow[],
): string {
  const active = rows.filter((r) => r.entryCount > 0)
  if (active.length === 0) return ''
  const tops = active
    .filter((r) => r.depth === 1)
    .sort((a, b) => (a.domainPath < b.domainPath ? -1 : 1))
  const lines: string[] = []
  let skippedTops = 0
  for (const top of tops) {
    const descendants = active.filter(
      (r) => r.depth > 1 && r.domainPath.startsWith(`${top.domainPath}/`),
    )
    const block = topBlockOf(top, descendants)
    if (
      lines.length > 0 &&
      lines.length + block.length > KNOWLEDGE_DOMAINS_MAX_ROWS
    ) {
      skippedTops += 1
      continue
    }
    lines.push(...block)
  }
  if (skippedTops > 0)
    lines.push(`… 还有 ${skippedTops} 个域（用 domain_prefix 检索）`)
  lines.push(
    '归档规则：见上文 knowledge-base 块。子域 domain_prefix = 父路径/名称。',
  )
  // 树体包 fenced code block（wrapXmlBlock 内侧空行：轨迹面板系统提示词 tab 走
  // MarkdownText（CommonMark）——标签行独立成 HTML 块；fence 内保树形换行双面可见
  // （模型侧块结构 + 人侧目录树形态）。
  const body = ['```text', ...lines, '```'].join('\n')
  return wrapXmlBlock(XML_TAGS.knowledgeDomains, body)
}
