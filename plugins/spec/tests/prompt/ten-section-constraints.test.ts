// 跨段约束（prompt-consolidation f5）——十个段主会话渲染结果的入库正本对账。
// 词表正本 fixtures/prompts/registry/placeholder-words.json（占位符词表 + XML 标签豁免集）、
// 迁移锚句正本 migrated-rule-anchors.json。渲染条件：目录事实与工具在场性齐备（tenets 注入
// 六目录 + git 归属、doc-style 注入 ADR 目录、spec-state 注入 specsBase + validate_mermaid
// 在场、knowledge-domains 给有条目的域行、task-loop 取 S4 全部完成且评审组专家在场）。
// 三条守卫：①渲染结果零占位符词表残留；②零「AGENTS.md」字样；③每条迁移锚句恰现一次。
// 裁决锚句与 project 金样（plugins/project/tests/fixtures/prompts/tenets-main.expect.md）同句对账
// ——tenets 有意改版时金样先行，本测试随金样同句，不另写第二份字面（防漂移）。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { FRONTMATTER_DOMAIN_MAX_DEPTH } from '@dsh-forge/lib-api/frontmatter'
import { XML_TAG_SET } from '@dsh-forge/lib-api/xml-tags'
import { detectResidualPlaceholder } from '@dsh-forge/lib-api/tools/prompt-placeholder'
import { renderDocStyleSection } from '../../../project/host/prompt/doc-style.js'
import { renderTenetsSection } from '../../../project/host/prompt/tenets.js'
import { renderCommanderSection } from '../../../expert-squad/host/prompt/commander.js'
import { renderTestDisciplineSection } from '../../../task-loop/host/prompt/test-discipline.js'
import { renderStateSection } from '../../../task-loop/host/loop/injection.js'
import type { LoopRecord } from '../../../task-loop/host/loop/registry.js'
import {
  renderKnowledgeDomainsSection,
  renderKnowledgeStaticSection,
} from '../../../knowledge/host/prompt/index.js'
import type { DomainIndexRow } from '../../../knowledge/host/service/internal.js'
import { renderPipelineSection } from '../../host/prompt/index.js'
import {
  renderSpecCollabSection,
  renderSpecStageSection,
} from '../../host/collab/sections.js'

const REGISTRY_DIR = fileURLToPath(
  new URL('../fixtures/prompts/registry/', import.meta.url),
)

const PLACEHOLDER_WORDS = JSON.parse(
  readFileSync(`${REGISTRY_DIR}placeholder-words.json`, 'utf8'),
) as { placeholders: readonly string[]; xmlTagExemptions: readonly string[] }

const ANCHORS = (
  JSON.parse(
    readFileSync(`${REGISTRY_DIR}migrated-rule-anchors.json`, 'utf8'),
  ) as {
    anchors: readonly string[]
  }
).anchors

const GOLD_TENETS_MAIN = readFileSync(
  fileURLToPath(
    new URL(
      '../../../project/tests/fixtures/prompts/tenets-main.expect.md',
      import.meta.url,
    ),
  ),
  'utf8',
)
/** 金样中裁决锚句所在行（「- 有疑问或需要裁决的事项」开头，去行首列表符） */
const GOLD_ASK_ANCHOR = GOLD_TENETS_MAIN.split('\n')
  .find((line) => line.startsWith('- 有疑问或需要裁决的事项'))
  ?.replace(/^- /, '')

// ── 渲染夹具：目录事实与工具在场性齐备的十段主会话渲染 ──

const DOCS_ROOT = 'Z:\\proj\\demo\\.forge\\'
const SPECS_BASE = `${DOCS_ROOT}specs\\`

/** 域树索引行夹具（有条目顶域 + 子域——动态段非空退场） */
const DOMAIN_ROWS: readonly DomainIndexRow[] = [
  {
    domainPath: 'lessons',
    entryCount: 3,
    depth: 1,
    description: '踩坑与修复经验',
  },
  {
    domainPath: 'lessons/windows',
    entryCount: 2,
    depth: 2,
    description: 'Windows 宿主坑',
  },
  { domainPath: 'facts', entryCount: 1, depth: 1, description: null },
]

/** S4 全部完成登记行（settleLoopRecord 写点同形；评审组专家在场） */
function finishedAllRecord(): LoopRecord {
  return {
    id: 'loop-1',
    source: { slug: 'cross-section-demo' },
    ownerSessionId: 'sess-a1',
    projectId: 'proj-1',
    takeoverSessions: new Set<string>(),
    progress: { completed: 8, pending: 0, blocked: 0 },
    // @ts-expect-error 终态标记 loopEnd 为登记运行期字段（awaitingEndOf 投影消费），LoopRecord 类型面未收录
    loopEnd: 'finished-all',
  }
}

const ANCHOR_SNAPSHOT = {
  specStatus: 'draft',
  milestone: null,
  enteredAt: '2026-12-01T02:20:00.000Z',
} as const

/** 十个段的主会话渲染结果（目录事实与工具在场性齐备条件下的形态全集） */
function tenMainSessionSections(): Readonly<Record<string, string>> {
  return {
    'forge:tenets': renderTenetsSection({
      role: 'main',
      isGit: true,
      dirs: {
        docsRoot: DOCS_ROOT,
        specsBase: SPECS_BASE,
        probes: `${DOCS_ROOT}probes\\`,
        spikes: `${DOCS_ROOT}spikes\\`,
        tmp: `${DOCS_ROOT}tmp\\`,
        roundtables: `${DOCS_ROOT}roundtables\\`,
      },
    }),
    'forge:doc-style': renderDocStyleSection({ adrDir: `${DOCS_ROOT}adr\\` }),
    'forge:pipeline': renderPipelineSection(),
    'forge:commander': renderCommanderSection(),
    'forge:test-discipline': renderTestDisciplineSection(),
    'forge:knowledge': renderKnowledgeStaticSection({
      maxDepth: FRONTMATTER_DOMAIN_MAX_DEPTH,
    }),
    'forge:knowledge-domains': renderKnowledgeDomainsSection(DOMAIN_ROWS),
    'forge:spec': renderSpecCollabSection({ active: true, slug: 'demo-spec' }),
    'forge:spec-state': renderSpecStageSection(
      { active: true, slug: 'demo-spec' },
      ANCHOR_SNAPSHOT,
      SPECS_BASE,
      [],
      true, // validate_mermaid 工具在场——起草半句在场
    ),
    'forge:task-loop': renderStateSection(finishedAllRecord(), 'awaiting', {
      progress: { completed: 8, pending: 0, blocked: 0 },
      experts: { present: true, reviewKeysPresent: true },
    }),
  }
}

/** 逐字出现次数 */
function occurrencesOf(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1
}

describe('跨段约束（prompt-consolidation f5）：十段主会话渲染零占位残留、零 AGENTS.md、锚句恰现一次', () => {
  const sections = tenMainSessionSections()
  const joined = Object.entries(sections)
    .map(([name, text]) => `<<<${name}>>>\n${text}`)
    .join('\n')

  it('守卫前置：十段齐全且各自非空（官方空串整段过滤——空段渲染不算在场）', () => {
    expect(Object.keys(sections)).toHaveLength(10)
    for (const [name, text] of Object.entries(sections)) {
      expect(text.length, `${name} 渲染为空——在场性条件未齐备`).toBeGreaterThan(
        0,
      )
    }
  })

  it('词表豁免集与 lib/api XML_TAG_SET 封闭集一致（漂移即红）', () => {
    expect(PLACEHOLDER_WORDS.xmlTagExemptions).toEqual([...XML_TAG_SET])
  })

  it('AC1：十段渲染结果不含占位符词表中的任一项', () => {
    const offenders = PLACEHOLDER_WORDS.placeholders.filter((word) =>
      joined.includes(word),
    )
    expect(offenders, `占位符残留：${offenders.join('、')}`).toEqual([])
  })

  it('AC4：forge:spec 渲染结果零未登记尖括号（detectResidualPlaceholder 扫描——残留即失败）', () => {
    expect(detectResidualPlaceholder(sections['forge:spec']!)).toBeUndefined()
  })

  it('AC2：十段渲染结果不含「AGENTS.md」字样', () => {
    expect(
      joined.includes('AGENTS.md'),
      '渲染结果出现 AGENTS.md——正文引用工作区约定文档',
    ).toBe(false)
  })

  it('AC3：迁移锚句清单每句在拼合文本中恰好出现一次', () => {
    expect(ANCHORS.length).toBe(8)
    expect(
      GOLD_ASK_ANCHOR,
      '金样中未找到裁决锚句行——tenets 改版未同步金样',
    ).toBeTypeOf('string')
    expect(
      ANCHORS,
      '锚句清单未含金样裁决句——锚句与金样漂移，随金样同句迁移',
    ).toContain(GOLD_ASK_ANCHOR)
    for (const anchor of ANCHORS) {
      expect(occurrencesOf(joined, anchor), `锚句出现次数 ≠ 1：${anchor}`).toBe(
        1,
      )
    }
  })
})
