// audit_efficiency 输出 schema——defineTool 定义、成功支顶层严格、
// 嵌套行对象开放。
import { describe, expect, it } from 'vitest'
import {
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
} from '@deepseek-ai/dsh-tools'
import { createAuditEfficiencyTool } from '../../host/tools/audit-efficiency.js'
import type { TaskToolDefinitionFace } from '../../host/tools/faces.js'
import { ReadFaceHarness } from './support/read-face-harness.js'

type SchemaNode = TaskToolDefinitionFace['output']['schema']

/** 成功支节点（withFailureVariantSpec 顶层 oneOf = 成功支 + 失败支；成功支带 sessions 行） */
function successBranchOf(schema: SchemaNode): Record<string, object> {
  const s = schema as { oneOf?: readonly SchemaNode[] }
  const branches = s.oneOf ?? [schema]
  const hit = branches.find(
    (b) =>
      (b as { properties?: Record<string, object> }).properties?.sessions !==
      undefined,
  )
  if (hit === undefined) throw new Error('成功支缺 sessions 顶层属性')
  return hit as Record<string, object>
}

const readerFace = new ReadFaceHarness()
const tool = createAuditEfficiencyTool({
  verbDeps: readerFace.tasks.verbDeps,
  resolveProjectKey: () => readerFace.tasks.projectKey,
  readerOf: () => undefined,
})

describe('audit_efficiency 工具定义', () => {
  it('以 defineTool 定义：name/parameters/output.schema/execute 四面在位', () => {
    expect(tool.name).toBe('audit_efficiency')
    expect(typeof tool.execute).toBe('function')
    expect(tool.output).toHaveProperty('schema')
    expect(tool.output).toHaveProperty('render')
  })

  it('方言契约：parameters/output.schema 经官方 enforced subset 校验在位（失败支 oneOf 包裹）', () => {
    expect(() => assertObjectJsonSchema(tool.parameters)).not.toThrow()
    expect(() => assertSupportedJsonSchema(tool.output.schema)).not.toThrow()
    expect(tool.output.schema).toHaveProperty('oneOf')
  })

  it('入参 schema：恰为 slug/session_ids/top_n 三键，均非必填（恰给其一与缺省由执行体收口）', () => {
    const params = tool.parameters as {
      properties?: Record<string, object>
      required?: readonly string[]
    }
    expect(Object.keys(params.properties ?? {}).sort()).toEqual([
      'session_ids',
      'slug',
      'top_n',
    ])
    expect(params.required ?? []).toEqual([])
  })
})

describe('audit_efficiency 输出 schema', () => {
  const success = successBranchOf(tool.output.schema)
  const props = success.properties as Record<string, Record<string, object>>

  it('成功支顶层严格：additionalProperties false，顶层键恰为 sessions/summary/unavailable', () => {
    expect(success.additionalProperties).toBe(false)
    expect(Object.keys(props).sort()).toEqual([
      'sessions',
      'summary',
      'unavailable',
    ])
  })

  it('嵌套行对象开放：sessions 行 / summary / unavailable 行均 additionalProperties true', () => {
    expect(
      (props.sessions!.items as { additionalProperties?: boolean })
        .additionalProperties,
    ).toBe(true)
    expect(
      (props.summary as { additionalProperties?: boolean })
        .additionalProperties,
    ).toBe(true)
    expect(
      (props.unavailable!.items as { additionalProperties?: boolean })
        .additionalProperties,
    ).toBe(true)
  })
})
