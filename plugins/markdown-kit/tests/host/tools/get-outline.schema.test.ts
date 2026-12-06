// get_outline 官方注册面契约测试（validate-mermaid.schema.test.ts 同法）：官方
// ctx.tools.register 用 @deepseek-ai/dsh-tools 的受限 JSON Schema 方言校验，违反即抛错——
// 注册被拒、工具静默缺席。本测试用官方校验器本体（devDependency 精确 pin）直检工具定义：
//   ① output.schema 过 assertSupportedJsonSchema（ValueSchemaSpec 方言：单成功支、
//      顶层 additionalProperties:false、nodes/children 元素行对象开放 true——
//      行对象经变量传入时宿主按 false 会剥键拒收）；
//   ② parameters 过 assertObjectJsonSchema（depth 1-6 范围不进 schema——方言外约束留在 execute 内）。
import { describe, expect, it } from 'vitest'
import {
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
} from '@deepseek-ai/dsh-tools'
import {
  GET_MD_OUTLINE,
  createGetOutlineTool,
} from '../../../host/tools/get-outline.js'

function tool() {
  return createGetOutlineTool()
}

function nodeItemsOf(schema: unknown): {
  additionalProperties: unknown
  properties: Record<string, Record<string, unknown>>
  required: string[]
} {
  const s = schema as {
    properties: { nodes: { items: Record<string, never> } }
  }
  return s.properties.nodes.items as never
}

describe('官方注册面契约：get_outline 的定义可被 ctx.tools.register 接受', () => {
  it('output.schema 过官方方言校验，parameters 过对象 schema 校验', () => {
    expect(() => assertSupportedJsonSchema(tool().output.schema)).not.toThrow()
    expect(() => assertObjectJsonSchema(tool().parameters)).not.toThrow()
  })

  it('output 方言形状：单成功支、顶层严格、nodes 与 children 元素行对象开放 additionalProperties:true', () => {
    assertSupportedJsonSchema(tool().output.schema)
    const schema = tool().output.schema as {
      type: string
      additionalProperties: unknown
      properties: Record<
        string,
        { type: string; items?: Record<string, unknown> }
      >
      required: string[]
    }
    expect(schema.type).toBe('object')
    expect(schema.additionalProperties).toBe(false)
    expect(Object.keys(schema.properties).sort()).toEqual([
      'nodes',
      'setextUnsupportedLines',
    ])
    expect(schema.required).toEqual(['nodes'])
    const node = nodeItemsOf(schema)
    expect(node.additionalProperties).toBe(true)
    expect(Object.keys(node.properties).sort()).toEqual([
      'children',
      'level',
      'line',
      'title',
    ])
    expect(node.required).toEqual(['title', 'level', 'line', 'children'])
    const child = node.properties.children.items as {
      additionalProperties: unknown
      properties: Record<string, { type?: string }>
      required: string[]
    }
    expect(child.additionalProperties).toBe(true)
    expect(Object.keys(child.properties).sort()).toEqual([
      'children',
      'level',
      'line',
      'title',
    ])
    expect(child.required).toEqual(['title', 'level', 'line', 'children'])
    // 自引用递归：内层 children 以 json 收底——方言编译后无独立 type 键（json 叶）
    expect(child.properties.children).toEqual({
      description:
        'Deeper heading levels (same node shape, fixed one-level expansion).',
    })
  })

  it('parameters：两属性（docRel / depth），depth 无 enum/min/max——范围校验留在 execute 内', () => {
    const params: unknown = tool().parameters
    assertObjectJsonSchema(params)
    expect(
      Object.keys(
        (params as { properties: Record<string, unknown> }).properties,
      ).sort(),
    ).toEqual(['depth', 'docRel'])
    const depth = (params as { properties: { depth: Record<string, unknown> } })
      .properties.depth
    expect(depth.type).toBe('integer')
    expect(JSON.stringify(params)).not.toContain('enum')
    expect(JSON.stringify(params)).not.toContain('minimum')
    expect(JSON.stringify(params)).not.toContain('maximum')
    expect(GET_MD_OUTLINE).toBe(tool().name)
  })
})
