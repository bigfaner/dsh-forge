// doc-style 标签常量 pin（prompt-consolidation sp1a——段名/段序/渲染本体随注册迁入
// project 插件后，lib/api 只保留标签常量；对检锚 = XML_TAGS.docStyle 单源，漂移即红）。
import { describe, expect, it } from 'vitest'
import { DOC_STYLE_XML_TAG } from './doc-style.js'
import { XML_TAGS } from '../xml-tags.js'

describe('DOC_STYLE_XML_TAG（doc-style 标签常量）', () => {
  it('标签 pin + 对检锚：XML_TAGS.docStyle === DOC_STYLE_XML_TAG（单源）', () => {
    expect(DOC_STYLE_XML_TAG).toBe('doc-style')
    expect(XML_TAGS.docStyle).toBe(DOC_STYLE_XML_TAG)
  })
})
