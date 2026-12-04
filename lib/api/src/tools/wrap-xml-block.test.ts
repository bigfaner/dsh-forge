// XML 标签包裹纯函数单测（prompt-consolidation 设计第五节）：包裹形态 pin +
// 修剪等价 / 空正文 / 内部透传三类边界——纯函数零依赖，直接值断言。
import { describe, expect, it } from 'vitest'
import { wrapXmlBlock } from './wrap-xml-block.js'

describe('wrapXmlBlock（XML 标签包裹纯函数）', () => {
  it('包裹形态：开标签后紧跟空行，闭标签前紧邻空行', () => {
    expect(wrapXmlBlock('knowledge-base', '正文内容')).toBe(
      '<knowledge-base>\n\n正文内容\n\n</knowledge-base>',
    )
  })

  it('首尾带空白的正文与修剪后输出相同', () => {
    const body = '\n  首尾带空白  \n'
    expect(wrapXmlBlock('tag', body)).toBe(wrapXmlBlock('tag', body.trim()))
    expect(wrapXmlBlock('tag', body)).toBe('<tag>\n\n首尾带空白\n\n</tag>')
  })

  it('空白正文（空串/纯空白）输出空串', () => {
    expect(wrapXmlBlock('tag', '')).toBe('')
    expect(wrapXmlBlock('tag', '   \n\t  ')).toBe('')
  })

  it('正文内部原样透传：围栏、HTML 标签、内部空白均不转义不改写', () => {
    const body = [
      '```mermaid',
      'graph TD',
      '  A --> B',
      '```',
      '',
      '<b>粗体</b>  双空格',
    ].join('\n')
    expect(wrapXmlBlock('doc', body)).toBe(
      `<doc>\n\n${body}\n\n</doc>`,
    )
  })
})
