// 注册缝未知键丢弃包装（tool-contract-m4 §2——knowledge 7 员注册入口共用）：按工具自身
// parameters.properties 已声明的属性名过滤入参对象根，未声明键移除后传内层；含未知键的
// 调用不拒绝（入参根放开，spec 已裁决）。非对象根（含数组）原样透传（前置校验面语义
// 不变——ToolArgsError 仍由 defineTool 官方前置校验抛）。判据对七员成立：browse 经
// defineTool 定义、其余六员为手写 JSON Schema，parameters 根同形均带 properties 声明。
// 包装定义在插件内（仿 project host/tools/register.ts 同名先例）；knowledge 无其他
// execute 包装，丢弃层即注册链最外层。
export function withUnknownKeyDrop<
  D extends {
    readonly name: string
    readonly parameters: object
    execute(args: unknown, exec: never): Promise<unknown>
  },
>(definition: D): D {
  // defineTool 产物 parameters 根为 type:object + properties——已声明属性名从其键集读出
  //（手写六员同为 JSON Schema object 根；官方面 parameters 为宽类型，防御读取）
  const properties =
    (definition.parameters as { properties?: Record<string, unknown> })
      .properties ?? {}
  const declared = new Set(Object.keys(properties))
  return {
    ...definition,
    execute: async (args: unknown, exec: never): Promise<unknown> => {
      const filtered =
        args !== null && typeof args === 'object' && !Array.isArray(args)
          ? Object.fromEntries(
              Object.entries(args as Record<string, unknown>).filter(([key]) =>
                declared.has(key),
              ),
            )
          : args
      return definition.execute(filtered, exec)
    },
  } as D
}
