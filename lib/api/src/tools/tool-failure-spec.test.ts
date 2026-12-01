// 失败支单源契约测试（tool-contract M1 G1）——
// 类型面：FORGE_TOOL_FAILURE_SPEC 键集与 ForgeToolFailure 双向一致（红面在
// tsc -p lib/api/tsconfig.test.json；vitest 下 expectTypeOf 为空操作，绿不算证据）。
// 运行期面：作者方言经官方 valueSchemaSpecToJsonSchema 投影（registry 同径）后，
// 投影产物过 assertSupportedJsonSchema；失败 DTO 实例过 validateJsonSchemaValue
// 零违规；多一键被顶层 additionalProperties:false 拒。
import { describe, expect, expectTypeOf, it } from 'vitest'
import { assertSupportedJsonSchema, validateJsonSchemaValue, valueSchemaSpecToJsonSchema } from '@deepseek-ai/dsh-tools'
import { FORGE_TOOL_FAILURE_SPEC } from './tool-failure-spec.js'
import type { ForgeToolFailure } from './format.js'

describe('FORGE_TOOL_FAILURE_SPEC 类型一致性（红面 = tsc）', () => {
  it('spec 属性键集 ≡ ForgeToolFailure 键集（双向）', () => {
    expectTypeOf<keyof typeof FORGE_TOOL_FAILURE_SPEC.properties>().toEqualTypeOf<keyof ForgeToolFailure>()
    expectTypeOf<keyof ForgeToolFailure>().toEqualTypeOf<keyof typeof FORGE_TOOL_FAILURE_SPEC.properties>()
    expect(true).toBe(true)
  })

  it('多一键 / 少一键均编译红（@ts-expect-error 钉）', () => {
    // @ts-expect-error 多一键：spec 键集比 ForgeToolFailure 多 'extra'
    expectTypeOf<keyof typeof FORGE_TOOL_FAILURE_SPEC.properties>().toEqualTypeOf<keyof ForgeToolFailure | 'extra'>()
    // @ts-expect-error 少一键：spec 键集缺 'violations'
    expectTypeOf<keyof typeof FORGE_TOOL_FAILURE_SPEC.properties>().toEqualTypeOf<Exclude<keyof ForgeToolFailure, 'violations'>>()
    expect(true).toBe(true)
  })
})

describe('FORGE_TOOL_FAILURE_SPEC 运行期契约', () => {
  // registry 消费路径：作者方言先投影为 wire JSON Schema（required: true → required 数组），
  // 方言校验与值校验都作用在投影产物上——直喂作者方言给 assertSupportedJsonSchema 必红。
  const wireSchema = valueSchemaSpecToJsonSchema(FORGE_TOOL_FAILURE_SPEC)

  it('官方投影产物过 assertSupportedJsonSchema（不抛）', () => {
    expect(() => assertSupportedJsonSchema(wireSchema)).not.toThrow()
  })

  it('失败 DTO 实例过 validateJsonSchemaValue 零违规', () => {
    const failure: ForgeToolFailure = {
      ok: false,
      code: 'ERR_TASK_NOT_FOUND',
      message: 'task not found',
      violations: [],
    }
    expect(validateJsonSchemaValue(wireSchema, failure)).toEqual([])
  })

  it('多出一键的失败 DTO 被 validateJsonSchemaValue 拒绝（顶层 additionalProperties:false）', () => {
    const extra = { ok: false, code: 'ERR_TASK_NOT_FOUND', message: 'm', violations: [], extra: 'x' }
    expect(validateJsonSchemaValue(wireSchema, extra)).not.toEqual([])
  })
})
