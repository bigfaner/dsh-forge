// 注册缝未知键丢弃包装单测（tool-contract-m4 §2）：含未知键的调用不拒绝，内层 execute
// 收到的入参只含 parameters.properties 已声明键；非对象根原样透传（前置校验面语义不变）。
import { describe, expect, it, vi } from 'vitest'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { withUnknownKeyDrop } from '../../host/tools/register.js'
import { execWithoutSession } from '../support/tool-exec.js'

/** 桩定义（ToolDefinition 全形状——官方 execute 契约：args unknown / exec ToolRunContext） */
function stubDefinition() {
  const inner = vi.fn(
    async (...callArgs: Parameters<ToolDefinition['execute']>) => callArgs[0],
  )
  const definition: ToolDefinition = {
    name: 'stub_tool',
    description: 'stub',
    parameters: {
      type: 'object',
      properties: { domain: { type: 'string' } },
      required: ['domain'],
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: () => [],
    },
    execute: inner,
  }
  return { definition, inner }
}

describe('withUnknownKeyDrop', () => {
  it('未知键被丢弃：内层只收到已声明键，调用不拒绝', async () => {
    const { definition, inner } = stubDefinition()
    const wrapped = withUnknownKeyDrop(definition)
    const exec = execWithoutSession()
    await wrapped.execute({ domain: 'lessons', rogue: 'x', another: 1 }, exec)
    expect(inner).toHaveBeenCalledWith({ domain: 'lessons' }, exec)
  })

  it('非对象根（含数组）原样透传——ToolArgsError 仍由官方前置校验抛', async () => {
    const { definition, inner } = stubDefinition()
    const wrapped = withUnknownKeyDrop(definition)
    const exec = execWithoutSession()
    await wrapped.execute('x', exec)
    await wrapped.execute(['a'], exec)
    expect(inner).toHaveBeenNthCalledWith(1, 'x', exec)
    expect(inner).toHaveBeenNthCalledWith(2, ['a'], exec)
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
