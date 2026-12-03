// forge:knowledge 系统提示词两段（定位：业务——stage③ C2 / 提案 §2.2 + §7 审核稿；
// 域细分改造 2026-11-05：静态段中文归档规则 + 动态段目录树渲染）。
// 两段函数化、独立注册（静态段无条件注入——fix-11 裁决 B 侧能力性指引；动态段无
// 域时 text 空返 ''，空段在官方
// 装配渲染期自然消失）：
//   · 静态段 forge:knowledge（order 910）：XML 标签制固定文本，零工具说明
//     （工具加载由 dsh 机械承载——renderToolUsage 退役）+ 归档规则块（rubric——
//     固定规则零 turn 态，放静态段零注入成本；动态段只做一行指认）；
//   · 动态域索引段 forge:knowledge-domains（order 911）：text 函数每 turn 实时
//     聚合域树（DomainIndexRow[]——目录树渲染：顶域主行 + 子域缩进行；简介有则
//     展示无则省略；双限截断）。
// 两段经 scoped 注册缝随会话绑定注入（service/session-prompt.ts——AssembleContext
// 无会话信息，绑定经 session-bind 时刻 scoped 注册闭包承载）。
// 契约单一来源：域层级上限取 @dsh-forge/lib-api 常量插值；本模块零工具定义引用。
// 注意：SystemPrompt 段文本默认 {{var}} 插值（未知引用会炸渲染）——两段文本禁用裸 {{。
import { FRONTMATTER_DOMAIN_MAX_DEPTH } from '@dsh-forge/lib-api/frontmatter'
import type { DomainIndexRow } from '../service/internal.js'

/** 静态段名（提案 §7 审核稿定死） */
export const KNOWLEDGE_SECTION_NAME = 'forge:knowledge'

/** 静态段序（§2.2：910——原 500 与官方 FILE_REFERENCE 900 撞位已上移队尾区） */
export const KNOWLEDGE_SECTION_ORDER = 910

/** 动态域索引段名（提案 §7 审核稿定死） */
export const KNOWLEDGE_DOMAINS_SECTION_NAME = 'forge:knowledge-domains'

/** 动态段序（静态段紧后） */
export const KNOWLEDGE_DOMAINS_SECTION_ORDER = 911

/** 动态段内容行总量上限（含顶域主行与子域行，不含首尾标签与指认行；超限附计数行） */
export const KNOWLEDGE_DOMAINS_MAX_ROWS = 28

/** 单顶域行配额（主行 1 + 子域行至多 5；超配子域按条目数截——保留条目数多者） */
export const KNOWLEDGE_DOMAINS_ROWS_PER_TOP = 6

/**
 * 静态段全文（固定文本，零工具说明）。归档规则块 = 沉淀归档 rubric（圆桌裁决
 * 2026-11-05：机制不强制归档、agent 自判按本规则执行——判据缺口靠打磨判据，
 * 不靠加深层级）。与动态段的协调：`<knowledge-domains>` 互指（同名标签互相
 * 指认）、domain_prefix 指引与动态段指认行同词、zero hits 诚实口径不承担兜底。
 */
export function renderKnowledgeStaticSection(): string {
  const depth = String(FRONTMATTER_DOMAIN_MAX_DEPTH)
  return [
    '<knowledge-base>',
    // 空行断 HTML block：轨迹面板系统提示词 tab 走 MarkdownText（CommonMark）——行首
    // 独立开标签开启 HTML block 并吞行到空行为止，无空行则列表/换行全部糊团。
    '',
    '本项目已注册知识库，收录项目的约定、决策、常见错误、事实与示例。',
    '何时检索知识库：凡涉及项目惯例与纪律、历史决策与判例、踩坑与修复经验、领域事实',
    '——动手前先检索知识库，避免凭记忆重推或复犯已知错误。',
    '何时退回原始文件：知识库只存结论与经验，不替代正本——需要实现细节（代码、接口',
    '签名、完整流程）或最新代码形态时，以仓库源码与文档正本为准回到原始文件；知识库',
    '零命中时同样退回原始文件查找。',
    '',
    '检索方法（agentic search 三步，按序遵循）：',
    // 纪律 B 硬规则（roundtable2 M3）：优先传 domain_prefix，仅域不明才全域检索——
    // 与 1.5 的 search schema 键集收敛（keywords 退役）同语义，不再教 agent 拆词产 keywords。
    '- 第 1 步 定域：先从 <knowledge-domains> 块确定最匹配的域，优先传 domain_prefix',
    '  （仅域不明确时才省略、走全域检索）。',
    '- 第 2 步 检索：调用 knowledge_search；先读 hint 再看命中——按 hint 反映的情况',
    '  决定后续动作；hint 明示不要再检索时立即停止。',
    '- 第 3 步 精读：结合摘要与 score 挑选文档，用 knowledge_read 读正文；回答内容以正文为准。',
    '',
    '已注册域及其简介列于下文 <knowledge-domains> 块，域名作为 domain_prefix 传入。',
    '',
    '子域最多 ' + depth + ' 级，写入即存在。',
    '',
    '归档规则（每次写入均须遵循）：',
    '- 归入与主题匹配的最深既有子域；仅当无父域容纳时才新建子域。',
    '- 子域名须自释义（如 lessons/windows）：无简介时选域只凭域名。',
    '- 子域分裂时机：用 knowledge_browse 查看子域篇数，篇数多且出现明显子簇才分裂；禁止预建空架子；层级上限 ' + depth + ' 级。',
    '- 两个候选域间犹豫时归父域，靠关键词区分——缺口靠打磨判据，不靠加深层级。',
    '- 新建子域后立即用域描述工具补写简介。',
    '',
    '</knowledge-base>',
  ].join('\n')
}

/** 单条索引行渲染（顶域主行 `路径 — 简介`；简介缺席降级 `<无简介>`） */
function topLineOf(row: DomainIndexRow): string {
  return row.description !== null ? `${row.domainPath} — ${row.description}` : `${row.domainPath} — <无简介>`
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
function topBlockOf(top: DomainIndexRow, descendants: readonly DomainIndexRow[]): string[] {
  const quota = KNOWLEDGE_DOMAINS_ROWS_PER_TOP - 1 // 主行占 1
  const kept = [...descendants]
    .sort((a, b) => b.entryCount - a.entryCount || (a.domainPath < b.domainPath ? -1 : 1)) // 截断先于排序：按条目数选取保留者，并列按路径字典序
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
 * 动态域索引段全文（纯函数——行集由实时聚合的 DomainIndexRow[] 供数，目录树形态）。
 * 顶域行顶格、子域两空格/层缩进（├─/└─ 按兄弟位置）；顶层域与保留子域均按域路径字典序
 * 显示；子域简介有则展示、无则省略；
 * 单顶域行配额 KNOWLEDGE_DOMAINS_ROWS_PER_TOP（超配按条目数截——保留条目数多的子域，并列按路径字典序，
 * 截断先于排序）、总量 KNOWLEDGE_DOMAINS_MAX_ROWS
 * （超总量顶域整块截并附 `… 还有 N 个域` 计数行）；段尾固定指认行（归档规则在静态段 +
 * 子域 prefix 构成规则）。count ≤ 0 域隐去；空行集 → 空串（段整体退场）。
 */
export function renderKnowledgeDomainsSection(rows: readonly DomainIndexRow[]): string {
  const active = rows.filter((r) => r.entryCount > 0)
  if (active.length === 0) return ''
  const tops = active.filter((r) => r.depth === 1).sort((a, b) => (a.domainPath < b.domainPath ? -1 : 1))
  const lines: string[] = []
  let skippedTops = 0
  for (const top of tops) {
    const descendants = active.filter((r) => r.depth > 1 && r.domainPath.startsWith(`${top.domainPath}/`))
    const block = topBlockOf(top, descendants)
    if (lines.length > 0 && lines.length + block.length > KNOWLEDGE_DOMAINS_MAX_ROWS) {
      skippedTops += 1
      continue
    }
    lines.push(...block)
  }
  if (skippedTops > 0) lines.push(`… 还有 ${skippedTops} 个域（用 domain_prefix 检索）`)
  lines.push('归档规则：见上文 knowledge-base 块。子域 domain_prefix = 父路径/名称。')
  // 树体包 fenced code block + 标签内侧空行：轨迹面板系统提示词 tab 走 MarkdownText
  // （CommonMark）——行首独立开标签开启 HTML block 吞行到空行为止，无空行连 fence 都
  // 被吞成一段；fence 内保树形换行双面可见（模型侧块结构 + 人侧目录树形态）。
  return ['<knowledge-domains>', '', '```text', ...lines, '```', '', '</knowledge-domains>'].join('\n')
}
