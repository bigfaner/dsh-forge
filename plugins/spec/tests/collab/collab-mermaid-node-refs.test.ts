// 单测 —— prompts/spec-collab.md 判别流程图节点引用完整性（fix-of delivery-tiers-unification/2.2）。
// 背景：第三问节点曾改名 T3 而两条边仍写 Q3——mermaid 语法校验拦不住（未声明节点被隐式建出、
// 图能渲染但判别链断），本测试机械拦截此类悬空边。
// 校验对象 = md 原文的 mermaid 块（与 tests/fixtures/prompts/spec-collab.expect.md 同文，
// 同文性已由 sections-collab.test.ts pin，此处单点校验正本即可）。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const HERE = join(import.meta.dirname, '..', '..')
const MD = readFileSync(
  join(HERE, 'prompts', 'spec-collab.md'),
  'utf8',
).replace(/\r\n?/g, '\n')

/** 提取第一个 ```mermaid 围栏体。 */
function mermaidBlock(src: string): string {
  const m = /```mermaid\n([\s\S]*?)```/.exec(src)
  expect(m, 'spec-collab.md 应含一个 mermaid 围栏').not.toBeNull()
  return m![1]!
}

/** 节点声明 id 集：全图内 `id{...}` / `id[...]`（带形状标签的声明——含行内边端点同体声明）。 */
function declaredNodes(src: string): Set<string> {
  const ids = new Set<string>()
  for (const m of src.matchAll(
    /([A-Za-z][\w-]*)\s*(?:\[[^\]]*\]|\{[^}]*\})/g,
  )) {
    ids.add(m[1]!)
  }
  return ids
}

/** 边端点对：`A -->|"..."| B` 形态（端点可带行内形状标签），返回 [from, to]。 */
function edgePairs(src: string): Array<[string, string]> {
  const pairs: Array<[string, string]> = []
  const SHAPE = String.raw`(?:\{[^}]*\}|\[[^\]]*\])?`
  const re = new RegExp(
    `([A-Za-z][\\w-]*)${SHAPE}\\s*-->\\s*(?:\\|"[^"]*"\\|\\s*)?([A-Za-z][\\w-]*)`,
    'g',
  )
  for (const m of src.matchAll(re)) {
    pairs.push([m[1]!, m[2]!])
  }
  return pairs
}

describe('spec-collab.md 判别流程图节点引用完整性', () => {
  const block = mermaidBlock(MD)
  const nodes = declaredNodes(block)
  const edges = edgePairs(block)

  it('节点声明集 = 正本图十节点（Q1/Q5/Q2/Q3 + 六终点 D/C/F/U/PA/IA）', () => {
    expect([...nodes].sort()).toEqual([
      'C',
      'D',
      'F',
      'IA',
      'PA',
      'Q1',
      'Q2',
      'Q3',
      'Q5',
      'U',
    ])
  })

  it('每条边两端均在节点声明集内（任一端悬空即红）', () => {
    expect(edges.length, '应有边可解析').toBeGreaterThan(0)
    for (const [from, to] of edges) {
      expect(nodes.has(from), `边起点 ${from} 未声明`).toBe(true)
      expect(nodes.has(to), `边终点 ${to} 未声明`).toBe(true)
    }
  })

  it('判别链完整：Q3 出边覆盖三档（U/PA/IA），三问依次成链（Q1→Q5/Q2，Q2→Q3）', () => {
    const targetsOf = (id: string): string[] =>
      edges.filter(([from]) => from === id).map(([, to]) => to)
    expect(targetsOf('Q3').sort()).toEqual(['IA', 'PA', 'U'])
    expect(targetsOf('Q1').sort()).toEqual(['Q2', 'Q5'])
    expect(targetsOf('Q2')).toContain('Q3')
    expect(targetsOf('Q5').sort()).toEqual(['C', 'D'])
  })
})
