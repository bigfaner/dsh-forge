import type { ToolSchema } from '@deepseek-ai/dsh-llm'
import type { JsonSchemaNode, ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type {
  SpecAssembleContext,
  SpecPromptSection,
} from '../../host/faces.js'

export function jsonValueOf<T>(value: T): JsonValue {
  return JSON.parse(JSON.stringify(value)) as JsonValue
}

export function toolOutputText<T>(tool: ToolDefinition, value: T): string {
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
  if (typeof text !== 'function') return text
  // 官方 section.text 形参为官方 AssembleContext——host 装配实际按 SpecAssembleContext 消费面投喂
  const textFn = text as (context?: SpecAssembleContext) => string
  return textFn(context)
}
