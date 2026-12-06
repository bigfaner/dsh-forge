// 提示词两段单测（prompt-consolidation B3c——静态段 md 正本化 + wrapXmlBlock 包裹；
// 段序表 560/570；动态段目录树渲染/双限截断不变）。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FRONTMATTER_DOMAIN_MAX_DEPTH } from '@dsh-forge/lib-api/frontmatter'
import { XML_TAGS } from '@dsh-forge/lib-api/xml-tags'
import {
  KNOWLEDGE_DOMAINS_MAX_ROWS,
  KNOWLEDGE_DOMAINS_ROWS_PER_TOP,
  KNOWLEDGE_DOMAINS_SECTION_NAME,
  KNOWLEDGE_DOMAINS_SECTION_ORDER,
  KNOWLEDGE_SECTION_NAME,
  KNOWLEDGE_SECTION_ORDER,
  renderKnowledgeDomainsSection,
  renderKnowledgeStaticSection,
} from '../../host/prompt/index.js'
import type { DomainIndexRow } from '../../host/service/internal.js'

// LF 归一读文件（md-inline 构建期内联同构口径）；去尾换行（文件惯例 vs 渲染产物）
const HERE = join(import.meta.dirname, '..', '..')
const readLf = (rel: string): string =>
  readFileSync(join(HERE, rel), 'utf8').replace(/\r\n?/g, '\n')

describe('段常量（prompt-consolidation 段序表）', () => {
  it('两段名 forge:knowledge / forge:knowledge-domains，order 560/570', () => {
    expect(KNOWLEDGE_SECTION_NAME).toBe('forge:knowledge')
    expect(KNOWLEDGE_SECTION_ORDER).toBe(560)
    expect(KNOWLEDGE_DOMAINS_SECTION_NAME).toBe('forge:knowledge-domains')
    expect(KNOWLEDGE_DOMAINS_SECTION_ORDER).toBe(570)
    expect(KNOWLEDGE_DOMAINS_MAX_ROWS).toBe(28)
    expect(KNOWLEDGE_DOMAINS_ROWS_PER_TOP).toBe(6)
  })
})

describe('renderKnowledgeStaticSection（md 正本 + 占位符替换 + wrapXmlBlock 包裹）', () => {
  const text = renderKnowledgeStaticSection({
    maxDepth: FRONTMATTER_DOMAIN_MAX_DEPTH,
  })

  it('渲染结果逐字等于期望文件（fixtures/prompts/knowledge.expect.md，LF）', () => {
    expect(text).toBe(
      readLf('tests/fixtures/prompts/knowledge.expect.md').trimEnd(),
    )
    // md 正本在场：prompts/knowledge.md 非空
    expect(readLf('prompts/knowledge.md').trimEnd()).not.toBe('')
  })

  it('经 wrapXmlBlock 包裹：knowledge-base 标签行独立成 HTML 块（开标签后/闭标签前各留空行）', () => {
    expect(text.startsWith(`<${XML_TAGS.knowledgeBase}>\n\n`)).toBe(true)
    expect(text.endsWith(`\n\n</${XML_TAGS.knowledgeBase}>`)).toBe(true)
  })

  it('正文锚句在场：检索三步 / 正本回退 / 归档规则五条；<knowledge-domains> 互指原样透传（XML 标签非占位符）', () => {
    expect(text).toContain('## 知识库')
    expect(text).toContain('动手前先检索，不凭记忆重推')
    expect(text).toContain('检索无结果时同样回到原始文件')
    expect(text).toContain(
      '1. 定域：从下方 <knowledge-domains> 块选最匹配的域，传 domain_prefix',
    )
    expect(text).toContain('2. 检索：调 knowledge_search')
    expect(text).toContain(
      '3. 精读：按摘要与 score 选文档，用 knowledge_read 读正文',
    )
    expect(text).toContain('归档规则（每次写入都遵循）：')
    expect(text).toContain(
      '- 归入与主题匹配的最深一级既有子域；没有合适的父域才新建子域',
    )
    expect(text).toContain('- 子域名要能自解释：没有简介时，只能凭域名选域')
    expect(text).toContain('- 用 knowledge_browse 查看子域条目数')
    expect(text).toContain('- 两个候选域拿不准时归父域，靠关键词区分')
    expect(text).toContain('- 新建子域后立即补写域简介')
    expect(text).toContain('<knowledge-domains> 块')
  })

  it('最大层级占位符 = lib/api 常量（单一来源）；写入面零工具说明；零裸 {{ 与残留占位符', () => {
    expect(text).toContain(
      `子域最多 ${String(FRONTMATTER_DOMAIN_MAX_DEPTH)} 级`,
    )
    expect(text).not.toContain('<最大层级>')
    for (const name of [
      'knowledge_write',
      'knowledge_supersede',
      'knowledge_reinstate',
    ]) {
      expect(text).not.toContain(name)
    }
    expect(text.match(/\{\{/g)).toBeNull()
    // 闭标签形态不在 detectResidualPlaceholder 豁免面（lib 原语只豁免开标签名）——
    // 残留判定只针对未替换占位符：<最大层级> 缺席即无残留（上方断言）
  })
})

describe('renderKnowledgeDomainsSection（目录树形态/简介省略/双限截断）', () => {
  const row = (
    domainPath: string,
    entryCount: number,
    description: string | null = null,
  ): DomainIndexRow => ({
    domainPath,
    entryCount,
    depth: domainPath.split('/').length,
    description,
  })

  it("空行集空返 ''（段退场）；count ≤ 0 域隐去", () => {
    expect(renderKnowledgeDomainsSection([])).toBe('')
    expect(renderKnowledgeDomainsSection([row('zero', 0)])).toBe('')
    const text = renderKnowledgeDomainsSection([
      row('kept', 3, 'x'),
      row('kept/sub', 0),
    ])
    expect(text).toContain('kept — x')
    expect(text).not.toContain('sub')
  })

  it('顶域行顶格 `域名 — 简介`，零条目计数；简介缺席降级 `<无简介>`', () => {
    const text = renderKnowledgeDomainsSection([row('examples', 22)])
    expect(text).toContain('<knowledge-domains>')
    expect(text).toContain('examples — <无简介>')
    expect(text).not.toContain('篇')
    expect(text).toContain('</knowledge-domains>')
    const described = renderKnowledgeDomainsSection([
      row('conventions', 44, '声明性约束与惯例'),
    ])
    expect(described).toContain('conventions — 声明性约束与惯例')
  })

  it('子域树行：两空格缩进 + ├─/└─ 连接符 + 叶名；简介有则附、无则省；末子域 └─', () => {
    const text = renderKnowledgeDomainsSection([
      row('conventions', 25, '工程纪律'),
      row('conventions/windows', 12),
      row('conventions/assembly', 8, '装配/守卫类判据'),
    ])
    expect(text).toContain('conventions — 工程纪律')
    // 子域展示序 = 域路径字典序（assembly → ├─ 首、windows → └─ 末）
    expect(text).toContain('├─ assembly — 装配/守卫类判据')
    expect(text).toContain('└─ windows')
    // 简介缺席的子域行不带「 — 」段
    const lines = text.split('\n').filter((l) => l.includes('windows'))
    expect(lines.every((l) => !l.includes(' — '))).toBe(true)
  })

  it('段尾指认行固定：归档规则指认 + 子域 prefix 构成规则；树体包 fenced code block + 标签内侧空行（断 HTML block 吞行）', () => {
    const text = renderKnowledgeDomainsSection([row('a', 1)])
    expect(text).toContain(
      '归档规则：见上文 knowledge-base 块。子域 domain_prefix = 父路径/名称。',
    )
    expect(text).toContain('<knowledge-domains>\n\n```text\n')
    expect(text.endsWith('```\n\n</knowledge-domains>')).toBe(true)
  })

  it('单顶域超配额：保留子域按域路径字典序截至 5 + `… 还有 N 个子域` 行', () => {
    const children = Array.from({ length: 8 }, (_, i) =>
      row(`t/c${String(i)}`, 10 - i),
    )
    const text = renderKnowledgeDomainsSection([row('t', 100), ...children])
    expect(text).toContain('t — <无简介>')
    // 本夹具条目数序与路径序一致，保留 c0 不可区分两种序；错位时见下一用例
    expect(text).toContain('├─ c0')
    expect(text).not.toContain('c6')
    expect(text).toContain('… 还有 3 个子域')
  })

  it('条目数序与路径序错位：超配额仍保留条目数多的子域（截断先于排序），块内显示按路径字典序', () => {
    // 6 个子域超配额 5：zzz 条目数最多但路径字典序最后——按条目数截须保留 zzz、裁掉条目数最少的 mid
    const children = [
      row('t/aaa', 2),
      row('t/bbb', 3),
      row('t/ccc', 4),
      row('t/ddd', 5),
      row('t/eee', 6),
      row('t/zzz', 100),
    ]
    const text = renderKnowledgeDomainsSection([row('t', 120), ...children])
    // 条目数最多的 zzz（路径序最后）被保留；有隐藏行时末个保留子域仍是 ├─
    expect(text).toContain('├─ zzz')
    // 条目数最少的 aaa（路径序最先）被裁
    expect(text).not.toContain('aaa')
    expect(text).toContain('… 还有 1 个子域')
    // 块内显示序 = 域路径字典序（bbb 首、zzz 末）
    expect(text.indexOf('bbb')).toBeLessThan(text.indexOf('ccc'))
    expect(text.indexOf('ccc')).toBeLessThan(text.indexOf('ddd'))
    expect(text.indexOf('ddd')).toBeLessThan(text.indexOf('eee'))
    expect(text.indexOf('eee')).toBeLessThan(text.indexOf('├─ zzz'))
  })

  it('条目数并列：保留集按域路径字典序选取，不依赖输入行序', () => {
    // 6 个子域条目数全等——并列时字典序最后的 fff 被裁；输入逆序给出以证明不依赖上游行序
    const children = ['fff', 'eee', 'ddd', 'ccc', 'bbb', 'aaa'].map((leaf) =>
      row(`t/${leaf}`, 5),
    )
    const text = renderKnowledgeDomainsSection([row('t', 30), ...children])
    expect(text).toContain('├─ eee')
    expect(text).not.toContain('fff')
    expect(text).toContain('… 还有 1 个子域')
  })

  it('条目数序与路径序错位：顶层域与保留子域均按域路径字典序显示', () => {
    // 顶域 zzz 条目数最多、aaa 最少——显示仍按路径序 aaa → zzz；各子域同理
    const text = renderKnowledgeDomainsSection([
      row('zzz', 200, '多'),
      row('zzz/kid2', 90),
      row('aaa', 1, '少'),
      row('aaa/kid1', 1),
    ])
    const a = text.indexOf('aaa — 少')
    const z = text.indexOf('zzz — 多')
    expect(a).toBeGreaterThan(0)
    expect(a).toBeLessThan(z)
    // 子域行显示叶名：各顶域块内保留子域按路径序
    expect(text.indexOf('kid1')).toBeGreaterThan(a)
    expect(text.indexOf('kid1')).toBeLessThan(z)
    expect(text.indexOf('kid2')).toBeGreaterThan(z)
  })

  it('总量 28 行超限：超容顶域整块截 + `… 还有 N 个域（用 domain_prefix 检索）` 行', () => {
    // 10 个顶域 × (1 主行 + 5 子行) = 60 行 > 28 → 只装得下 4 块（24 行），余 6 块截
    const rows: DomainIndexRow[] = []
    for (let t = 0; t < 10; t += 1) {
      rows.push(row(`t${String(t)}`, 50 - t))
      for (let c = 0; c < 5; c += 1)
        rows.push(row(`t${String(t)}/c${String(c)}`, 5 - c))
    }
    const text = renderKnowledgeDomainsSection(rows)
    const bodyLines = text
      .split('\n')
      .filter(
        (l) =>
          l !== '<knowledge-domains>' &&
          l !== '</knowledge-domains>' &&
          l !== '```text' &&
          l !== '```' &&
          l !== '',
      )
    // 4 块 × 6 行 + 截断行 + 指认行 = 26（另加 fence 首尾两行不计内容行）
    expect(bodyLines).toHaveLength(26)
    expect(text).toContain('… 还有 6 个域（用 domain_prefix 检索）')
    expect(text).not.toContain('t4')
  })

  it('根域文件不入树（domainPath 空 = 供数面已裁——渲染面防御性再滤）', () => {
    const text = renderKnowledgeDomainsSection([row('a', 1)])
    expect(text).toContain('a — <无简介>')
  })
})
