// convert_document 官方注册面契约测试（validate-mermaid.schema.test.ts 同法）：官方
// ctx.tools.register 用 @deepseek-ai/dsh-tools 的受限 JSON Schema 方言校验，违反即抛错——
// 注册被拒、工具静默缺席。本测试用官方校验器本体（devDependency 精确 pin）直检工具定义：
//   ① output.schema 过 assertSupportedJsonSchema（ValueSchemaSpec 方言：单成功支、
//      顶层 additionalProperties:false——输出全标量属性，无嵌套 object 节点）；
//   ② parameters 过 assertObjectJsonSchema（format/images 不声明 enum——词表校验留在 execute 内）。
import { describe, expect, it } from 'vitest'
import {
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
} from '@deepseek-ai/dsh-tools'
import {
  CONVERT_TOOL_NAME,
  createConvertDocumentTool,
} from '../../../host/tools/convert-document.js'

function tool() {
  return createConvertDocumentTool()
}

describe('官方注册面契约：convert_document 的定义可被 ctx.tools.register 接受', () => {
  it('output.schema 过官方方言校验，parameters 过对象 schema 校验', () => {
    expect(() => assertSupportedJsonSchema(tool().output.schema)).not.toThrow()
    expect(() => assertObjectJsonSchema(tool().parameters)).not.toThrow()
  })

  it('output 方言形状：单成功支、顶层严格 additionalProperties:false、无嵌套 object 节点、无失败 DTO 支', () => {
    assertSupportedJsonSchema(tool().output.schema)
    const schema = tool().output.schema as {
      type: string
      additionalProperties: unknown
      properties: Record<string, Record<string, unknown>>
      required: string[]
    }
    expect(Object.keys(schema)).toEqual([
      'type',
      'additionalProperties',
      'properties',
      'required',
    ])
    expect(schema.type).toBe('object')
    expect(schema.additionalProperties).toBe(false)
    expect(Object.keys(schema.properties).sort()).toEqual([
      'discardedImages',
      'engine',
      'extractedImages',
      'ok',
      'outRel',
      'pages',
    ])
    expect(
      Object.values(schema.properties).every((p) => p.type !== 'object'),
    ).toBe(true)
    expect(schema.required).toEqual(['ok', 'outRel', 'engine'])
  })

  it('parameters：四属性（docRel / outRel / images / format）均不声明 enum——词表校验留在 execute 内', () => {
    const params: unknown = tool().parameters
    assertObjectJsonSchema(params)
    expect(
      Object.keys(
        (params as { properties: Record<string, unknown> }).properties,
      ).sort(),
    ).toEqual(['docRel', 'format', 'images', 'outRel'])
    expect(JSON.stringify(params)).not.toContain('enum')
    expect(CONVERT_TOOL_NAME).toBe(tool().name)
  })
})
