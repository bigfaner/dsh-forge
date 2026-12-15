// lint-type-escape 字面量掩码剥离回归测试（台账 97f11388）：模板插值 ${...} 内代码与
// 含引号正则字面量之后的代码及 @ts-* 指令必须参与逃逸计数；字符串、正则字面量内部与
// 注释里提及 any / unknown 不计。逐样本断言 typeEscapeHits 的命中数。
import { describe, expect, it } from 'vitest'
import { loadTs } from '../../lints/lint-comment-density.mjs'
import { typeEscapeHits } from '../../lints/lint-type-escape.mjs'

const ts = loadTs()

describe('lint-type-escape 字面量掩码剥离', () => {
  it('模板插值内 ${v as any} 计入逃逸', () => {
    const src = 'export const v = 1\nexport const s = `${v as any}`\n'
    const hits = typeEscapeHits(src, false, ts)
    expect(hits).toHaveLength(1)
    expect(hits[0]?.text).toContain('as any')
  })

  it('模板插值内 ${x as unknown as T} 计入逃逸（word 匹配只计一次）', () => {
    const src =
      'export const x = 1\nexport const s = `${x as unknown as string}`\n'
    expect(typeEscapeHits(src, false, ts)).toHaveLength(1)
  })

  it("含引号正则字面量 /'/ 之后的 as any 计入逃逸", () => {
    const src = "export const re = /'/\nconst swallowed = x as any\n"
    const hits = typeEscapeHits(src, false, ts)
    expect(hits).toHaveLength(1)
    expect(hits[0]?.text).toContain('as any')
  })

  it("含引号正则字面量 /'/ 之后的源码 @ts-expect-error 指令计入", () => {
    const src =
      "export const re = /'/\n// @ts-expect-error 源码文件禁止\nconst bad = 1 as never\n"
    const hits = typeEscapeHits(src, false, ts)
    // 指令命中（text 为类别字面量）+ 同一处 as never：放行只作用于指令本身
    expect(hits).toHaveLength(2)
    expect(hits.some((h) => h.text === 'expect-error')).toBe(true)
    expect(hits.some((h) => h.text.includes('as never'))).toBe(true)
  })

  it("含引号正则字面量 /'/ 之后测试文件无理由 @ts-expect-error 指令计入", () => {
    const src =
      "export const re = /'/\n// @ts-expect-error\nconst bad = 1 as never\n"
    const hits = typeEscapeHits(src, true, ts)
    // 无同行理由的指令命中 + 同一处 as never
    expect(hits).toHaveLength(2)
    expect(hits.some((h) => h.text === 'expect-error')).toBe(true)
    expect(hits.some((h) => h.text.includes('as never'))).toBe(true)
  })

  it('纯字符串、正则字面量内部与注释内提及 any / unknown 不计', () => {
    const src = [
      "export const s = 'any unknown here'",
      "export const re = /'any unknown'/",
      '// 文档性提及：as any 与 as unknown as X 属逃逸',
      'export {}',
      '',
    ].join('\n')
    expect(typeEscapeHits(src, false, ts)).toHaveLength(0)
  })
})
