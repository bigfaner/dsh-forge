/**
 * forge 失败 DTO 的作者方言 spec（官方 defineTool ValueSchemaSpec 面——lib-api
 * FORGE_TOOL_FAILURE_SCHEMA 的作者面镜像：required 数组改逐属性 required:true 承载）。
 *
 * 运行期零 value import dsh-tools（tool-projection.ts 铁律）：`import type` 经 tsc
 * 直出擦除，dist 的 .js 产物不引用 dsh-tools。类型面例外：withFailureVariantSpec 以
 * ValueSchemaSpec 作泛型约束，.d.ts 产物保留一条 `import type`——消费包需能解析
 * dsh-tools 的类型（以 devDependency 精确 pin 同版即可）。
 */
import type { ValueSchemaSpec } from '@deepseek-ai/dsh-tools'

export const FORGE_TOOL_FAILURE_SPEC = {
  type: 'object',
  additionalProperties: false,
  properties: {
    ok: {
      type: 'boolean',
      required: true,
      description:
        'false = typed service error captured as the tool failure face.',
    },
    code: {
      type: 'string',
      required: true,
      description: 'One of the forge ERROR_CODES (e.g. ERR_TASK_NOT_FOUND).',
    },
    message: {
      type: 'string',
      required: true,
      description: 'Human-readable cause of the failure.',
    },
    violations: {
      type: 'array',
      items: { type: 'string' },
      required: true,
      description:
        'Offending items, one entry per line (unmet prerequisites, AC checklist, cycle path); empty when the error carries no structured payload.',
    },
  },
} satisfies ValueSchemaSpec

/** 成功支作者 spec → 双支作者 spec（defineTool ValueSchemaSpec 面的 withFailureVariant 同型） */
export function withFailureVariantSpec<S extends ValueSchemaSpec>(
  success: S,
): { oneOf: readonly [S, typeof FORGE_TOOL_FAILURE_SPEC] } {
  return { oneOf: [success, FORGE_TOOL_FAILURE_SPEC] }
}
