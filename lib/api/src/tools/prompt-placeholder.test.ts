// prompt-consolidation 设计 3.2 —— 目录占位符替换纯函数单测（lib/api 内零 IO，
// 值表注入即全路径可测）。路径分隔符断言口径：函数对值表值原样透传、零改写——
// 输出中的路径分隔符必须与值表样本路径逐字符一致。
import { describe, expect, it } from 'vitest'
import {
  detectResidualPlaceholder,
  replacePromptPlaceholders,
} from './prompt-placeholder.js'
import { XML_TAG_SET } from '../xml-tags.js'

describe('replacePromptPlaceholders', () => {
  it('值表已知的 <名称> 占位符全部替换', () => {
    const text = '文档根 <文档根>；ADR 目录 <ADR 目录>。'
    const values = {
      文档根: 'Z:\\project\\dsh-forge\\docs\\',
      'ADR 目录': 'Z:\\project\\dsh-forge\\docs\\adr\\',
    }
    expect(replacePromptPlaceholders(text, values)).toBe(
      '文档根 Z:\\project\\dsh-forge\\docs\\；ADR 目录 Z:\\project\\dsh-forge\\docs\\adr\\。',
    )
  })

  it('输出路径分隔符与值表样本路径一致（原样透传、零改写）', () => {
    const sample = 'Z:\\project\\dsh-forge\\.forge\\specs\\'
    const output = replacePromptPlaceholders('<Spec 文档基目录>', {
      'Spec 文档基目录': sample,
    })
    expect(output).toBe(sample)
    expect(output.split('\\').length).toBe(sample.split('\\').length)
  })

  it('值表缺名的占位符原样保留（退路由调用方先行落到值表）', () => {
    const text = '<已知> 与 <未知>'
    const values = { 已知: 'X' }
    expect(replacePromptPlaceholders(text, values)).toBe('X 与 <未知>')
  })

  it('同文名多处出现全部替换；无占位符正文原样返回', () => {
    expect(replacePromptPlaceholders('<d>-<d>', { d: '/a' })).toBe('/a-/a')
    expect(replacePromptPlaceholders('无占位符', {})).toBe('无占位符')
  })
})

describe('detectResidualPlaceholder', () => {
  it('返回首个不在豁免集内的残留占位符名', () => {
    expect(detectResidualPlaceholder('A <文档根> B <slug>')).toBe('文档根')
  })

  it('XML 标签默认豁免（XML_TAG_SET 七枚均不判残留）', () => {
    const text = [...XML_TAG_SET].map((tag) => `<${tag}>`).join('')
    expect(detectResidualPlaceholder(text)).toBeUndefined()
  })

  it('自定义豁免集覆盖默认', () => {
    expect(detectResidualPlaceholder('<slug> 与 <n>', new Set(['slug']))).toBe(
      'n',
    )
  })

  it('无残留 = undefined', () => {
    expect(detectResidualPlaceholder('正文干净')).toBeUndefined()
  })
})
