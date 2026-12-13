import type { ToolSchema } from '@deepseek-ai/dsh-llm'
import type { JsonSchemaNode, ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type { SpecAssembleContext, SpecPromptSection } from '../../host/faces.js'

export function jsonValueOf(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value)) as JsonValue
}

export function toolOutputText(tool: ToolDefinition, value: unknown): string {
  const [block] = tool.output.render({}, jsonValueOf(value))
  return block?.type === 'text' ? block.text : ''
}

export function toolParametersNode(tool: ToolSchema): JsonSchemaNode {
  return tool.parameters as JsonSchemaNode
}

export function sectionTextOf(
  section: Pick<SpecPromptSection, 'text'>,
  context?: SpecAssembleContext,
): string {
  const text = section.text
  return typeof text === 'function' ? text(context) : text
}
