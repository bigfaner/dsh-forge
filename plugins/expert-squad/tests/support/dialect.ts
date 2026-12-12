// 方言钉遍历（官方 dsh-tools register 门）：顶层 additionalProperties === false、嵌套 object === true。
import { expect } from 'vitest'
import type { JsonSchemaNode } from '@deepseek-ai/dsh-tools'

export function pinDialect(
  schema: JsonSchemaNode,
  path: string,
  topLevel = true,
): void {
  if (schema.oneOf !== undefined) {
    schema.oneOf.forEach((branch, i) =>
      pinDialect(branch, `${path}.oneOf[${i}]`, topLevel),
    )
    return
  }
  if (schema.type !== 'object') return
  expect(
    schema.additionalProperties,
    `${path} ${topLevel ? '顶层' : '嵌套'}必须 additionalProperties:${topLevel ? 'false' : 'true'}`,
  ).toBe(topLevel ? false : true)
  for (const [key, child] of Object.entries(schema.properties ?? {}))
    pinDialect(child, `${path}.properties.${key}`, false)
  if (schema.items !== undefined)
    pinDialect(schema.items, `${path}.items`, false)
}
