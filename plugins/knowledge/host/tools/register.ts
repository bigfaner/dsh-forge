// 注册缝未知键丢弃包装（tool-contract-m4 §2——knowledge 7 员注册入口共用）：按工具自身
// parameters.properties 已声明的属性名过滤入参对象根，未声明键移除后传内层；含未知键的
// 调用不拒绝（入参根放开，spec 已裁决）。非对象根（含数组）原样透传（前置校验面语义
// 不变——ToolArgsError 仍由 defineTool 官方前置校验抛）。判据对七员成立：browse 经
// defineTool 定义、其余六员为手写 JSON Schema，parameters 根同形均带 properties 声明。
// 包装定义在插件内（仿 project host/tools/register.ts 同名先例）；knowledge 无其他
// execute 包装，丢弃层即注册链最外层。
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'

export function withUnknownKeyDrop(definition: ToolDefinition): ToolDefinition {
  // 官方 parameters 根 = JSON Schema object（Record<string, unknown>）——已声明属性名
  // 从 properties 键集读出（手写六员同为 JSON Schema object 根；防御读取）。
  const properties = definition.parameters['properties']
  const declared = new Set(
    properties !== null &&
      typeof properties === 'object' &&
      !Array.isArray(properties)
      ? Object.keys(properties)
      : [],
  )
  return {
    ...definition,
    execute: async (args, exec) => {
      const filtered =
        args !== null && typeof args === 'object' && !Array.isArray(args)
          ? Object.fromEntries(
              Object.entries(args).filter(([key]) => declared.has(key)),
            )
          : args
      return definition.execute(filtered, exec)
    },
  }
}
