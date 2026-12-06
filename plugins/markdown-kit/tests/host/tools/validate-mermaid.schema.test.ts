// validate_mermaid 官方注册面契约测试（回归钉——2026-11-27 真机判例，plugins/project
// forge-paths.schema.test.ts 同法）：官方 ctx.tools.register 用 @deepseek-ai/dsh-tools 的受限
// JSON Schema 方言校验 output.schema，违反即抛错——注册被拒、工具静默缺席，而桩注册面不校验
// schema，单测全绿放行。本测试用官方校验器本体（devDependency 精确 pin）直检工具定义：
//   ① output.schema 过 assertSupportedJsonSchema（ValueSchemaSpec 方言：两成功支 oneOf、
//      顶层 additionalProperties:false、嵌套 object additionalProperties:true）；
//   ② parameters 过 assertObjectJsonSchema（format 不声明 enum——词表校验留在 execute 内）。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
} from '@deepseek-ai/dsh-tools'
import {
  MERMAID_TOOL_NAME,
  createValidateMermaidTool,
} from '../../../host/tools/validate-mermaid.js'

function tool() {
  return createValidateMermaidTool()
}

describe('官方注册面契约：validate_mermaid 的定义可被 ctx.tools.register 接受', () => {
  it('output.schema 过官方方言校验，parameters 过对象 schema 校验', () => {
    expect(() => assertSupportedJsonSchema(tool().output.schema)).not.toThrow()
    expect(() => assertObjectJsonSchema(tool().parameters)).not.toThrow()
  })

  it('output 方言形状：两成功支 oneOf（source 裁决 | doc 裁决），顶层严格、嵌套开放、无失败 DTO 支', () => {
    assertSupportedJsonSchema(tool().output.schema)
    const schema = tool().output.schema as { oneOf: Record<string, unknown>[] }
    expect(Object.keys(schema)).toEqual(['oneOf'])
    expect(schema.oneOf).toHaveLength(2)
    expect(schema.oneOf.map((b) => b.additionalProperties)).toEqual([
      false,
      false,
    ])
    expect(Object.keys(schema.oneOf[0].properties as object).sort()).toEqual([
      'format',
      'line',
      'message',
      'ok',
      'unsupported',
    ])
    expect(schema.oneOf[0].required).toEqual(['ok', 'format'])
    expect(Object.keys(schema.oneOf[1].properties as object)).toEqual([
      'fences',
    ])
    expect(schema.oneOf[1].required).toEqual(['fences'])
    const fences = (
      schema.oneOf[1].properties as {
        fences: { items: Record<string, unknown> }
      }
    ).fences
    expect(fences.type).toBe('array')
    expect(fences.items.type).toBe('object')
    expect(fences.items.additionalProperties).toBe(true)
    expect([...(fences.items.required as string[])].sort()).toEqual([
      'format',
      'line',
      'ok',
    ])
  })

  it('parameters：三属性（source / docRel / format）均不声明 enum——词表校验留在 execute 内', () => {
    const params: unknown = tool().parameters
    assertObjectJsonSchema(params)
    expect(Object.keys(params.properties).sort()).toEqual([
      'docRel',
      'format',
      'source',
    ])
    expect(JSON.stringify(params)).not.toContain('enum')
  })

  it('方言判例钉：type 数组与 schema 值 additionalProperties 确为官方校验器所拒（防判例失效后测试空转）', () => {
    expect(() =>
      assertSupportedJsonSchema({
        type: 'object',
        additionalProperties: false,
        properties: { a: { type: ['string', 'null'] } },
      }),
    ).toThrow(/single type string/)
    expect(() =>
      assertSupportedJsonSchema({
        type: 'object',
        additionalProperties: false,
        properties: {
          a: { type: 'object', additionalProperties: { type: 'string' } },
        },
      }),
    ).toThrow(/additionalProperties must be a boolean/)
  })

  it('校验器来源 = 本包 devDependency 精确 pin（非传递依赖的偶然可达）', () => {
    const pkg = JSON.parse(
      readFileSync(
        fileURLToPath(new URL('../../../package.json', import.meta.url)),
        'utf8',
      ),
    ) as { devDependencies?: Record<string, string> }
    expect(pkg.devDependencies?.['@deepseek-ai/dsh-tools']).toMatch(
      /^\d+\.\d+\.\d+(-rc\.\d+)?$/,
    )
    expect(MERMAID_TOOL_NAME).toBe(tool().name)
  })
})
