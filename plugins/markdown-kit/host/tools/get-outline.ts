// get_outline tool 壳（定位：装配——经官方 defineTool 定义（AGENTS §1.10：入参与输出
// schema 为唯一真源，入参类型由 parameters 推导、返回值类型由 output.schema 推导）——
// schema 收窄（docRel 必填 + depth? 截断层级）+ 路由到 ./outline 纯逻辑单源 +
// typed error 归一 + 成功/失败 emitDiag（md-outline 前缀，零静默）。壳零业务逻辑：
// ATX 解析/围栏跳过/setext 标注/depth 截断全在 ./outline 单源。读取锚 = session.cwd
// （workspace.ts sessionCwdOf 单源——convert_document/validate_mermaid 同构取数位，
// 缺席即 ERR_IO 拒绝）+ 注入 fs 缝（缺省 node:fs）；读取失败按错误码统一口径映射
// ERR_IO + cannot read document 语义（读盘失败 = IO 域——三 tool 同码裁定，
// ERR_INVALID_ARGS 保留给参数形状）。可选键 undefined 剔除后整值返回
// （lossless JSON 整值边界——判例 223ba5b3 径）。
import { resolve } from 'node:path'
import {
  defineTool,
  type InferArgs,
  type InferValue,
  type ParameterSchemaSpec,
  type ValueSchemaSpec,
} from '@deepseek-ai/dsh-tools'
import type { MermaidToolDefinition, TextContentBlock } from '../faces.js'
import {
  parseMarkdownOutline,
  renderOutlineTree,
  type OutlineNode,
  type OutlineResult,
} from '../outline/index.js'
import { defaultConvertFs, type ConvertFsSeam } from '../convert/index.js'
import { emitConvertDiag, type DiagEmitter } from '../convert/diag.js'
import {
  assertRelUnderRoot,
  isRelPathError,
  sessionCwdOf,
} from '../workspace.js'

/** 工具名（字面量单源导出——MERMAID_TOOL_NAME 同法） */
export const GET_MD_OUTLINE = 'get_outline' as const

/** 本 tool typed 错误码闭集 */
export type GetOutlineToolErrorCode = 'ERR_INVALID_ARGS' | 'ERR_IO'

/** typed error（code 承载——tool-error 语义的判别锚） */
export class GetOutlineError extends Error {
  readonly code: GetOutlineToolErrorCode

  constructor(code: GetOutlineToolErrorCode, message: string) {
    super(message)
    this.name = 'GetOutlineError'
    this.code = code
  }
}

/** typed error 判别（结构面宽松自证——跨序列化附载后仍可识别） */
export function isGetOutlineError<E>(
  e: E | GetOutlineError,
): e is GetOutlineError {
  return (
    e instanceof GetOutlineError ||
    (typeof e === 'object' &&
      e !== null &&
      'name' in e &&
      'code' in e &&
      e.name === 'GetOutlineError' &&
      typeof e.code === 'string')
  )
}

/**
 * 入参作者方言（defineTool 唯一真源——形状收窄由官方前置校验承担；depth 1-6
 * 范围方言表达不了，留在执行点 parseGetOutlineArgs）。
 */
const GET_OUTLINE_PARAMETERS = {
  docRel: {
    type: 'string',
    required: true,
    description:
      'Markdown document path relative to the workspace root (required).',
  },
  depth: {
    type: 'integer',
    description:
      'Truncate the tree to this many heading levels (1-6); omit for full depth.',
  },
} as const satisfies ParameterSchemaSpec

/** agent 面参数（parameters 推导——手写接口退役为推导别名） */
export type GetOutlineToolArgs = InferArgs<typeof GET_OUTLINE_PARAMETERS>

/** 方言外约束收窄（docRel 去空白非空 + depth ∈ [1, 6]——整数性归官方前置校验） */
export function parseGetOutlineArgs(
  args: GetOutlineToolArgs,
): GetOutlineToolArgs {
  if (args.docRel.trim() === '') {
    throw new GetOutlineError(
      'ERR_INVALID_ARGS',
      `${GET_MD_OUTLINE}: docRel must be a non-empty string (path relative to the workspace root)`,
    )
  }
  const depth = args.depth
  if (depth !== undefined && (depth < 1 || depth > 6)) {
    throw new GetOutlineError(
      'ERR_INVALID_ARGS',
      `${GET_MD_OUTLINE}: depth must be an integer in [1, 6]`,
    )
  }
  return args
}

/** 结果 → 模型可见文本（纯投影——树形缩进 + setext 显式标注按在场呈现） */
export function renderOutline(
  value: OutlineResult,
): readonly TextContentBlock[] {
  const lines: string[] = []
  const tree = renderOutlineTree(value.nodes)
  if (tree !== '') lines.push(tree)
  else lines.push('(empty document — no headings)')
  if (value.setextUnsupportedLines !== undefined) {
    lines.push(
      `! setext-style headings are not supported — underline lines: ${value.setextUnsupportedLines.join(', ')}`,
    )
  }
  return [{ type: 'text', text: lines.join('\n') }]
}

/**
 * 注册面输出 schema（ValueSchemaSpec 方言——defineTool 唯一真源；成功值单支——失败走
 * tool-error，不进 schema 值域。顶层严格 additionalProperties:false；nodes 元素行对象
 * 开放 additionalProperties:true（行对象经变量传入时宿主按 false 会剥键拒收）。
 * children 自引用递归官方方言（无 $ref 的静态联合）写不出——按固定展开一层定义：
 * children 元素重复节点形状，其内层 children 以 type:'json' 收底。
 */
const GET_OUTLINE_OUTPUT_SPEC = {
  type: 'object',
  additionalProperties: false,
  properties: {
    nodes: {
      type: 'array',
      required: true,
      description: 'Nested heading tree (children in document order).',
      items: {
        type: 'object',
        additionalProperties: true,
        properties: {
          title: { type: 'string', required: true },
          level: {
            type: 'integer',
            required: true,
            description: '1-6 (ATX # level).',
          },
          line: {
            type: 'integer',
            required: true,
            description: '1-based line anchor in the source document.',
          },
          children: {
            type: 'array',
            required: true,
            description: 'Nested child headings; empty array = leaf.',
            items: {
              type: 'object',
              additionalProperties: true,
              properties: {
                title: { type: 'string', required: true },
                level: {
                  type: 'integer',
                  required: true,
                  description: '1-6 (ATX # level).',
                },
                line: {
                  type: 'integer',
                  required: true,
                  description: '1-based line anchor in the source document.',
                },
                children: {
                  type: 'json',
                  required: true,
                  description:
                    'Deeper heading levels (same node shape, fixed one-level expansion).',
                },
              },
            },
          },
        },
      },
    },
    setextUnsupportedLines: {
      type: 'array',
      description:
        'Present only when setext-style (===/--- underline) headings were detected: their 1-based underline line numbers. Setext is explicitly unsupported — not silently skipped.',
      items: { type: 'integer' },
    },
  },
} satisfies ValueSchemaSpec

/** 输出值类型（output.schema 推导——execute 返回值与 render 入参同源） */
type GetOutlineValue = InferValue<typeof GET_OUTLINE_OUTPUT_SPEC>

/** 注册面依赖（注入点——fs 缝与诊断发射面；缺省 node:fs + console 按级兜底） */
export interface GetOutlineToolDeps {
  readonly fs?: ConvertFsSeam
  readonly emit?: DiagEmitter
}

/** 可选键 undefined 剔除（lossless JSON 整值边界——判例 223ba5b3 同径；泛型单断言，零强转） */
function stripUndefined<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as T
}

/** 路径穿越守卫（workspace.ts 单源——RelPathError → GetOutlineError(ERR_IO) 转译） */
function assertRelUnderRootOf(rootAbs: string, rel: string): string {
  try {
    return assertRelUnderRoot(rootAbs, rel, {
      tool: GET_MD_OUTLINE,
      field: 'docRel',
    })
  } catch (e) {
    if (isRelPathError(e)) throw new GetOutlineError('ERR_IO', e.message)
    throw e
  }
}

/** tool 定义工厂 */
export function createGetOutlineTool(
  deps: GetOutlineToolDeps = {},
): MermaidToolDefinition {
  const emit = deps.emit
  const failDiag = (
    message: string,
    extra: { docRel?: string; stack?: string },
  ): void => {
    emitConvertDiag(emit, {
      level: 'error',
      event: MD_OUTLINE_FAIL_EVENT,
      message,
      process: 'main',
      ...extra,
    })
  }
  return defineTool({
    name: GET_MD_OUTLINE,
    description:
      'Extract the heading outline (nested tree) of a markdown document in the workspace. ATX headings (# to ######) become a tree of { title, level, line, children } with 1-based line anchors; # lines inside ``` fenced code blocks are never mistaken for headings; setext-style (===/--- underline) headings are unsupported and explicitly reported, not silently skipped. Optional depth truncates the tree to that many levels.',
    parameters: GET_OUTLINE_PARAMETERS,
    output: {
      schema: GET_OUTLINE_OUTPUT_SPEC,
      render: (_args, value) => [...renderOutline(value as OutlineResult)],
    },
    // 官方 defineTool 先 validate(args)：形状不合法抛 ToolArgsError；以下只承载方言外约束
    async execute(args: GetOutlineToolArgs, exec?): Promise<GetOutlineValue> {
      const parsed = parseGetOutlineArgs(args)
      const cwd = sessionCwdOf(exec)
      if (cwd === undefined || cwd.trim() === '') {
        failDiag(
          `${GET_MD_OUTLINE}: no session workspace in this call context — the document path cannot be anchored`,
          { docRel: parsed.docRel },
        )
        throw new GetOutlineError(
          'ERR_IO',
          `${GET_MD_OUTLINE}: no session workspace in this call context — the document path cannot be anchored to a workspace root`,
        )
      }
      try {
        const fs = deps.fs ?? defaultConvertFs
        const abs = assertRelUnderRootOf(resolve(cwd), parsed.docRel)
        let doc: string
        try {
          doc = fs.readFile(abs).toString('utf8')
        } catch (e) {
          // 读取失败不按 errno 猜在性（三 tool 同径）——如实报不可读并附 errno；
          // 错误码统一口径：读盘失败 = ERR_IO（ERR_INVALID_ARGS 保留给参数形状）
          const errno = (e as NodeJS.ErrnoException).code
          throw new GetOutlineError(
            'ERR_IO',
            `${GET_MD_OUTLINE}: cannot read document: ${parsed.docRel} — not found or not readable (check the path relative to the workspace root${errno !== undefined ? `; errno ${errno}` : ''})`,
          )
        }
        const result = parseMarkdownOutline(
          doc,
          parsed.depth !== undefined ? { depth: parsed.depth } : {},
        )
        emitConvertDiag(emit, {
          level: 'info',
          event: MD_OUTLINE_EVENT,
          message: `outline extracted: ${parsed.docRel} (${countNodes(result.nodes)} headings)`,
          process: 'main',
          cwd,
          docRel: parsed.docRel,
        })
        // 嵌套开放推导类型带索引签名（Record<string,JsonValue>），OutlineResult（interface）
        // 无隐式索引签名——外层收窄断言，逐键结构兼容、收窄不拷贝
        return stripUndefined(result) as GetOutlineValue
      } catch (e) {
        if (isGetOutlineError(e)) {
          failDiag(`${GET_MD_OUTLINE}: ${e.code} — ${e.message}`, {
            docRel: parsed.docRel,
            stack: e instanceof Error ? e.stack : undefined,
          })
          throw e
        }
        // typed error 归一：解析层意外错误不裸抛（tool-error 语义单点承载）
        throw new GetOutlineError(
          'ERR_IO',
          `${GET_MD_OUTLINE}: ${e instanceof Error ? e.message : String(e)}`,
        )
      }
    },
  })
}

/** 叶节点计数（成功埋点消息用） */
function countNodes(nodes: readonly OutlineNode[]): number {
  return nodes.reduce((sum, n) => sum + 1 + countNodes(n.children), 0)
}

/** md-outline 域埋点事件名（diag 前缀单源） */
export const MD_OUTLINE_EVENT = 'md-outline'
export const MD_OUTLINE_FAIL_EVENT = 'md-outline-fail'
