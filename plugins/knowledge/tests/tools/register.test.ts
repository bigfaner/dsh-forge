// 注册缝未知键丢弃包装单测（tool-contract-m4 §2）：含未知键的调用不拒绝，内层 execute
// 收到的入参只含 parameters.properties 已声明键；非对象根原样透传（前置校验面语义不变）。
import { describe, expect, it, vi } from 'vitest'
import { withUnknownKeyDrop } from '../../host/tools/register.js'

/** 桩定义（parameters 根带 properties 声明——手写六员同形；execute 记录收到的入参） */
function stubDefinition() {
  const inner = vi.fn(async (args: unknown) => args)
  const definition = {
    name: 'stub_tool',
    description: 'stub',
    parameters: {
      type: 'object',
      properties: { domain: { type: 'string' } },
      required: ['domain'],
    },
    output: { schema: {}, render: () => [] },
    execute: inner as (args: unknown, exec: never) => Promise<unknown>,
  }
  return { definition, inner }
}

describe('withUnknownKeyDrop', () => {
  it('未知键被丢弃：内层只收到已声明键，调用不拒绝', async () => {
    const { definition, inner } = stubDefinition()
    const wrapped = withUnknownKeyDrop(definition)
    await wrapped.execute(
      { domain: 'lessons', rogue: 'x', another: 1 } as never,
      undefined as never,
    )
    expect(inner).toHaveBeenCalledWith({ domain: 'lessons' }, undefined)
  })

  it('非对象根（含数组）原样透传——ToolArgsError 仍由官方前置校验抛', async () => {
    const { definition, inner } = stubDefinition()
    const wrapped = withUnknownKeyDrop(definition)
    await wrapped.execute('x' as never, undefined as never)
    await wrapped.execute(['a'] as never, undefined as never)
    expect(inner).toHaveBeenNthCalledWith(1, 'x', undefined)
    expect(inner).toHaveBeenNthCalledWith(2, ['a'], undefined)
  })

  it('包装不改变定义身份：name/description/parameters/output 原样保留', () => {
    const { definition } = stubDefinition()
    const wrapped = withUnknownKeyDrop(definition)
    expect(wrapped.name).toBe(definition.name)
    expect(wrapped.description).toBe(definition.description)
    expect(wrapped.parameters).toBe(definition.parameters)
    expect(wrapped.output).toBe(definition.output)
  })
})
