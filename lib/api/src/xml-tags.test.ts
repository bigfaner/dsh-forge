// 1.1 AC5 —— XML 标签集七枚封闭 pin（tech-design §Interface 9 标签总表；dual-mode-overhaul
// 扩 doc-style；prompt-consolidation 收编 knowledge-base / knowledge-domains）。
// 标签集封闭于七枚——新增 = 契约面变更；每类型快照测试断言标签在场 + 块序（core 侧）。
// 迁入 lib/api（bug b0a1d9de——原 packages/contracts 壳删除后覆盖断链，测试随真源落地；
// 对检锚改从包内 ./tools/doc-style.js 直取——包内单源，不再绕包名导出）。
import { describe, expect, it } from 'vitest'
import { DOC_STYLE_XML_TAG } from './tools/doc-style.js'
import { XML_TAGS, XML_TAG_SET } from './xml-tags.js'

describe('AC5 XML 标签集七枚封闭（Interface 9 总表）', () => {
  it('七成员逐字 pin（forge-pipeline / constraints / task-context / type-policy / doc-style / knowledge-base / knowledge-domains）', () => {
    expect(XML_TAGS).toEqual({
      forgePipeline: 'forge-pipeline',
      constraints: 'constraints',
      taskContext: 'task-context',
      typePolicy: 'type-policy',
      docStyle: 'doc-style',
      knowledgeBase: 'knowledge-base',
      knowledgeDomains: 'knowledge-domains',
    })
  })

  it('封闭面 = 七枚、无重复、无增员（新增即契约面变更）', () => {
    expect(XML_TAG_SET).toHaveLength(7)
    expect(new Set(XML_TAG_SET).size).toBe(7)
    expect([...XML_TAG_SET].sort()).toEqual([
      'constraints',
      'doc-style',
      'forge-pipeline',
      'knowledge-base',
      'knowledge-domains',
      'task-context',
      'type-policy',
    ])
  })

  it('值为裸标签名（不含尖括号——包裹属 core prompt 合成逻辑，契约层零逻辑）', () => {
    for (const tag of XML_TAG_SET) {
      expect(tag).not.toContain('<')
      expect(tag).not.toContain('>')
      expect(tag).not.toContain('/')
    }
  })

  it('docStyle 对检锚：XML_TAGS.docStyle === tools/doc-style DOC_STYLE_XML_TAG（单源对检，漂移即红）', () => {
    expect(XML_TAGS.docStyle).toBe(DOC_STYLE_XML_TAG)
  })
})
