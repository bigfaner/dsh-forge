// 工具回执读面夹具：输出渲染文本提取、JsonValue 往返与参数 schema 窄读（测试侧共用）。
import type { ToolSchema } from '@deepseek-ai/dsh-llm'
import type { JsonSchemaNode, ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'

/** 任意值经 JSON 往返收窄为官方 JsonValue（渲染入参面）。 */
export function jsonValueOf(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value)) as JsonValue
}

/** 工具输出渲染回执的首块文本（非文本块为空串——断言面只消费 text 块）。 */
export function toolOutputText(tool: ToolDefinition, value: unknown): string {
  const [block] = tool.output.render({}, jsonValueOf(value))
  return block?.type === 'text' ? block.text : ''
}

/** 官方 ToolSchema.parameters（Record<string, unknown>）到 JsonSchemaNode 的窄读。 */
export function toolParametersNode(tool: ToolSchema): JsonSchemaNode {
  return tool.parameters as JsonSchemaNode
}
