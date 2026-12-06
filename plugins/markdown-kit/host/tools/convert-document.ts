// convert_document tool 壳（定位：装配——经官方 defineTool 定义（AGENTS §1.10：入参与输出
// schema 为唯一真源，入参类型由 parameters 推导、返回值类型由 output.schema 推导）——
// 路由到 ./convert 分派单源 + typed error 归一 + 成功/失败 emitDiag（doc-convert 前缀，
// 零静默）。壳零业务逻辑：分派/引擎/图片策略/落盘边界全在 ./convert 单源。落盘锚 =
// session.cwd（exec.agent.session.header.cwd，knowledge resolveProjectId(session.cwd)
// 同构取数位——缺席即 ERR_IO 拒绝，不落盘任何相对路径猜测根）。可选返回键 undefined
// 剔除后整值返回（lossless JSON 整值边界——判例 223ba5b3 径）。
import {
  defineTool,
  type InferArgs,
  type InferValue,
  type ParameterSchemaSpec,
  type ValueSchemaSpec,
} from '@deepseek-ai/dsh-tools'
import type { MermaidToolDefinition, TextContentBlock } from '../faces.js'
import {
  convertDocumentWorkspaceFile,
  defaultConvertFs,
  type ConvertDocumentInput,
  type ConvertDocumentSummary,
  type ConvertFsSeam,
} from '../convert/index.js'
import {
  ConvertDocumentError,
  isConvertDocumentError,
  type ConvertToolErrorCode,
} from '../convert/errors.js'
import {
  DOC_CONVERT_EVENT,
  DOC_CONVERT_FAIL_EVENT,
  emitConvertDiag,
  type DiagEmitter,
} from '../convert/diag.js'
import { sessionCwdOf } from './workspace.js'

// session.cwd 锚解析单源在 tools/workspace.ts（F-2 DRY 收口）——此处 re-export 保持既有取数路径
export { sessionCwdOf }

/** 工具名（字面量单源导出） */
export const CONVERT_TOOL_NAME = 'convert_document' as const

/** 本 tool typed 错误码闭集（re-export convert/errors 闭集——壳层命名同源） */
export type ConvertDocumentToolErrorCode = ConvertToolErrorCode

export { ConvertDocumentError, isConvertDocumentError }

/** images 受控词表（assets 缺省抽取改写 / discard 零落盘） */
const IMAGES_VOCABULARY = ['assets', 'discard'] as const

/** format 受控词表（auto = 按扩展名机械分派不经 LLM） */
const FORMAT_VOCABULARY = ['auto', 'docx', 'pdf'] as const

/**
 * 入参作者方言（defineTool 唯一真源——形状收窄由官方前置校验承担；词表/空白等
 * 方言外约束留在 parseConvertDocumentArgs / 执行点）。
 */
const CONVERT_DOCUMENT_PARAMETERS = {
  docRel: {
    type: 'string',
    required: true,
    description:
      'Document path relative to the workspace root (.docx or .pdf; required).',
  },
  outRel: {
    type: 'string',
    description:
      'Output markdown path relative to the workspace root; defaults to the same directory with a .md extension.',
  },
  images: {
    type: 'string',
    description: `Image strategy: [${IMAGES_VOCABULARY.join(', ')}]; defaults to assets.`,
  },
  format: {
    type: 'string',
    description: `Engine override: [${FORMAT_VOCABULARY.join(', ')}]; auto dispatches mechanically by file extension.`,
  },
} as const satisfies ParameterSchemaSpec

/** agent 面参数（parameters 推导——手写接口退役为推导别名） */
export type ConvertDocumentToolArgs = InferArgs<
  typeof CONVERT_DOCUMENT_PARAMETERS
>

/** 方言外约束收窄（docRel 去空白非空 + 词表 + outRel 空串缺省——形状归官方前置校验） */
export function parseConvertDocumentArgs(
  args: ConvertDocumentToolArgs,
): ConvertDocumentToolArgs {
  const tool = CONVERT_TOOL_NAME
  if (args.docRel.trim() === '') {
    throw new ConvertDocumentError(
      'ERR_INVALID_ARGS',
      `${tool}: docRel must be a non-empty string (path relative to the workspace root)`,
    )
  }
  const optionalVocabulary = (
    value: string | undefined,
    key: string,
    vocabulary: readonly string[],
  ): string | undefined => {
    if (value === undefined || value === '') return undefined
    if (!vocabulary.includes(value)) {
      throw new ConvertDocumentError(
        'ERR_INVALID_ARGS',
        `${tool}: ${key} must be one of [${vocabulary.join(', ')}]`,
      )
    }
    return value
  }
  const outRel = args.outRel === '' ? undefined : args.outRel
  const images = optionalVocabulary(args.images, 'images', IMAGES_VOCABULARY)
  const format = optionalVocabulary(args.format, 'format', FORMAT_VOCABULARY)
  return {
    docRel: args.docRel,
    ...(outRel !== undefined ? { outRel } : {}),
    ...(images !== undefined ? { images } : {}),
    ...(format !== undefined ? { format } : {}),
  }
}

/** 摘要 → 模型可见文本（纯投影——可选键按在场呈现） */
export function renderConvertSummary(
  value: ConvertDocumentSummary,
): readonly TextContentBlock[] {
  const lines = [`✓ converted → ${value.outRel} (engine: ${value.engine}`]
  const extras: string[] = []
  if (value.extractedImages !== undefined)
    extras.push(`images extracted: ${value.extractedImages}`)
  if (value.discardedImages !== undefined)
    extras.push(`images discarded: ${value.discardedImages}`)
  if (value.pages !== undefined) extras.push(`pages: ${value.pages}`)
  lines[0] = `${lines[0]}${extras.length > 0 ? `, ${extras.join(', ')}` : ''})`
  return [{ type: 'text', text: lines.join('\n') }]
}

/**
 * 注册面输出 schema（ValueSchemaSpec 方言——defineTool 唯一真源；成功摘要单支——
 * 失败走 tool-error，不进 schema 值域。顶层严格 additionalProperties:false；
 * 输出全标量属性，无嵌套 object 节点）。
 */
const CONVERT_DOCUMENT_OUTPUT_SPEC = {
  type: 'object',
  additionalProperties: false,
  properties: {
    ok: {
      type: 'boolean',
      required: true,
      description: 'Always true on success (failures are tool errors).',
    },
    outRel: {
      type: 'string',
      required: true,
      description: 'Workspace-relative path of the written markdown file.',
    },
    engine: { type: 'string', required: true, description: 'docx | pdf' },
    extractedImages: {
      type: 'integer',
      description:
        'assets strategy: number of images extracted next to the output.',
    },
    discardedImages: {
      type: 'integer',
      description: 'discard strategy: number of images dropped.',
    },
    pages: { type: 'integer', description: 'pdf: number of pages extracted.' },
  },
} satisfies ValueSchemaSpec

/** 输出值类型（output.schema 推导——execute 返回值与 render 入参同源） */
type ConvertDocumentValue = InferValue<typeof CONVERT_DOCUMENT_OUTPUT_SPEC>

/** 注册面依赖（注入点——fs 缝与诊断发射面；缺省 node:fs + console 按级兜底） */
export interface ConvertDocumentToolDeps {
  readonly fs?: ConvertFsSeam
  readonly emit?: DiagEmitter
}

/** 可选键 undefined 剔除（lossless JSON 整值边界——判例 223ba5b3 同径；泛型单断言，零强转） */
function stripUndefined<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as T
}

/** tool 定义工厂 */
export function createConvertDocumentTool(
  deps: ConvertDocumentToolDeps = {},
): MermaidToolDefinition {
  const emit = deps.emit
  const failDiag = (
    message: string,
    extra: { docRel?: string; outRel?: string; stack?: string },
  ): void => {
    emitConvertDiag(emit, {
      level: 'error',
      event: DOC_CONVERT_FAIL_EVENT,
      message,
      process: 'main',
      ...extra,
    })
  }
  return defineTool({
    name: CONVERT_TOOL_NAME,
    description:
      'Convert a Word (.docx) or PDF document in the workspace to markdown and write the .md file next to it (or to outRel). Legacy .doc files and scanned PDFs (no extractable text) are explicitly rejected. Images: assets (default) extracts embedded images next to the output under assets/ and rewrites references; discard drops them. Returns a summary (output path, engine, image/page counts); failures are typed tool errors with no partial output.',
    parameters: CONVERT_DOCUMENT_PARAMETERS,
    output: {
      schema: CONVERT_DOCUMENT_OUTPUT_SPEC,
      render: (_args, value) => [
        ...renderConvertSummary(value as ConvertDocumentSummary),
      ],
    },
    // 官方 defineTool 先 validate(args)：形状不合法抛 ToolArgsError；以下只承载方言外约束
    async execute(
      args: ConvertDocumentToolArgs,
      exec?,
    ): Promise<ConvertDocumentValue> {
      const parsed = parseConvertDocumentArgs(args)
      const cwd = sessionCwdOf(exec)
      if (cwd === undefined || cwd.trim() === '') {
        failDiag(
          `${CONVERT_TOOL_NAME}: no session workspace in this call context — the conversion target cannot be anchored`,
          { docRel: parsed.docRel },
        )
        throw new ConvertDocumentError(
          'ERR_IO',
          `${CONVERT_TOOL_NAME}: no session workspace in this call context — the conversion target cannot be anchored to a workspace root`,
        )
      }
      try {
        // images/format 词表已由 parse 收窄（推导类型 only string——窄化不拷贝）
        const summary = await convertDocumentWorkspaceFile(
          parsed as ConvertDocumentInput,
          { cwd, fs: deps.fs ?? defaultConvertFs },
        )
        emitConvertDiag(emit, {
          level: 'info',
          event: DOC_CONVERT_EVENT,
          message: `converted ${parsed.docRel} → ${summary.outRel} (engine: ${summary.engine})`,
          process: 'main',
          cwd,
          docRel: parsed.docRel,
          outRel: summary.outRel,
        })
        return stripUndefined(summary)
      } catch (e) {
        if (!isConvertDocumentError(e)) {
          // typed error 归一：分派/引擎层意外错误不裸抛（tool-error 语义单点承载）
          throw new ConvertDocumentError(
            'ERR_CONVERT_ENGINE',
            `${CONVERT_TOOL_NAME}: ${e instanceof Error ? e.message : String(e)}`,
          )
        }
        failDiag(`${CONVERT_TOOL_NAME}: ${e.code} — ${e.message}`, {
          docRel: parsed.docRel,
          outRel: parsed.outRel,
          stack: e instanceof Error ? e.stack : undefined,
        })
        throw e
      }
    },
  })
}
