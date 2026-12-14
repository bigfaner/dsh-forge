// bug 五员工具定义官方注册面契约测试（spec「方言契约测试」段——M1 判例：官方
// ctx.tools.register 用 @deepseek-ai/dsh-tools 的受限 JSON Schema 方言校验
// parameters / output.schema，违反即抛错——注册被拒、工具静默缺席，而既有单测用
// 桩注册面，桩不校验 schema，全绿放行。写法照 task-loop tools-schema-dialect.test.ts，
// forge_dirs / forge_resolve_path 两员已由 forge-paths.schema.test.ts 同法覆盖）：
//   ① parameters 过 assertObjectJsonSchema；
//   ② output.schema 过 assertSupportedJsonSchema；
//   ③ 方言钉：顶层 additionalProperties:false、嵌套 object additionalProperties:true
//     （AGENTS 1.10「顶层严格、嵌套不剥键」——行对象经变量传入时 tsc 不查多余键，
//     宿主按 false 会拒）。
// 只做定义面校验（deps 为测试桩，schema 是工具文件内的静态字面量，创建期不消费 deps）。
import { describe, expect, it } from 'vitest'
import {
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
} from '@deepseek-ai/dsh-tools'
import { createBugTools } from './bug-tools.js'

/** 五员工厂 + 最小桩 deps（schema 静态字面量，创建期不消费 bug 服务缝）。 */
const NAMES = [
  'record_bug',
  'resolve_bug',
  'update_bug',
  'get_bug',
  'list_bugs',
] as const
type BugToolEntry = ReturnType<typeof createBugTools>[number]
const tools = Object.fromEntries(
  createBugTools({ bugs: () => undefined, resolveProjectId: () => 'p1' }).map(
    (t) => [t.name, t],
  ),
) as Record<string, BugToolEntry>

const toolOf = (name: (typeof NAMES)[number]): BugToolEntry => {
  const tool = tools[name]
  if (tool === undefined) throw new Error(`bug tool not registered: ${name}`)
  return tool
}

interface SchemaDialectNode {
  readonly type?: string
  readonly additionalProperties?: boolean
  readonly properties?: Record<string, SchemaDialectNode>
  readonly items?: SchemaDialectNode
  readonly oneOf?: readonly SchemaDialectNode[]
}

function isNode(
  value: SchemaDialectNode | readonly SchemaDialectNode[],
): value is SchemaDialectNode {
  return !Array.isArray(value)
}

/** 方言钉遍历：顶层（根及其 oneOf 分支）additionalProperties 必须 === false；更深层 object 节点必须 === true。 */
function pinDialect(
  schema: SchemaDialectNode | readonly SchemaDialectNode[],
  path: string,
  topLevel = true,
): void {
  if (!isNode(schema)) {
    schema.forEach((branch, i) => pinDialect(branch, `${path}[${i}]`, topLevel))
    return
  }
  const node = schema
  if (node.oneOf !== undefined) {
    node.oneOf.forEach((branch, i) =>
      pinDialect(branch, `${path}.oneOf[${i}]`, topLevel),
    )
    return
  }
  if (node.type !== 'object') return
  expect(
    node.additionalProperties,
    `${path} ${topLevel ? '顶层' : '嵌套'}必须 additionalProperties:${topLevel ? 'false' : 'true'}`,
  ).toBe(topLevel ? false : true)
  for (const [key, child] of Object.entries(node.properties ?? {}))
    pinDialect(child, `${path}.properties.${key}`, false)
  if (node.items !== undefined) pinDialect(node.items, `${path}.items`, false)
}

describe('官方注册面契约：project bug 五员工具定义可被 ctx.tools.register 接受', () => {
  it('五员注册名齐（record_bug / resolve_bug / update_bug / get_bug / list_bugs）', () => {
    expect(Object.keys(tools).sort()).toEqual([...NAMES].sort())
  })

  for (const name of NAMES) {
    describe(name, () => {
      const tool = toolOf(name)

      it('parameters 过官方 assertObjectJsonSchema', () => {
        expect(() => assertObjectJsonSchema(tool.parameters)).not.toThrow()
      })

      it('output.schema 过官方 assertSupportedJsonSchema', () => {
        expect(() =>
          assertSupportedJsonSchema(tool.output.schema),
        ).not.toThrow()
      })

      it('方言钉：顶层 additionalProperties:false、嵌套 object additionalProperties:true', () => {
        assertSupportedJsonSchema(tool.output.schema)
        pinDialect(tool.output.schema, '$')
      })
    })
  }

  it('判例钉：type 数组与非布尔 additionalProperties 确为官方校验器所拒（防判例失效后测试空转）', () => {
    expect(() =>
      assertSupportedJsonSchema({
        type: 'object',
        additionalProperties: false,
        properties: { a: { type: ['string', 'null'] } },
      }),
    ).toThrow(/single type string/)
    expect(() =>
      assertSupportedJsonSchema({
        type: 'object',
        additionalProperties: false,
        properties: {
          a: { type: 'object', additionalProperties: { type: 'string' } },
        },
      }),
    ).toThrow(/additionalProperties must be a boolean/)
  })
})
