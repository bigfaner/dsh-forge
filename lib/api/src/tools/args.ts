// 参数防御收窄共享原语单源（plugin-spec 1.4 自 plugin-forge src/tools/args.ts 下沉——
// 跨插件共享契约包单源）。定位：业务——knowledge「执行点自证」形制的 tool 共用面。
// 注册面不做 schema 前置校验（无 defineTool 包装）——各 tool parseXxxArgs 在执行点
// 自证类型与词表；本文件提供无状态窄化原语（外部数据入口按 zod schema 校验后取型），
// 错误信息统一带 tool 可读上下文。
// 违规以 ToolArgsError（ERR_TOOL_ARGS_INVALID）抛出——tool 执行体经 callToolFace
// 包装时归入双友好失败面（✗ code — 人话），非意外错误不炸注册链。
import { z } from 'zod'

type ArgsRecord = Record<string, unknown>

/** tool 入参违规 typed Error（code = 唯一判据；message 携 tool 名与参数键上下文） */
export class ToolArgsError extends Error {
  readonly code = 'ERR_TOOL_ARGS_INVALID' as const
  constructor(message: string) {
    super(message)
    this.name = 'ToolArgsError'
  }
}

const argsRootSchema = z.custom<ArgsRecord>(
  (v) => typeof v === 'object' && v !== null,
)

/** 对象根检查（一切 parseXxxArgs 第一步） */
export function requireArgsObject(args: unknown, tool: string): ArgsRecord {
  const parsed = argsRootSchema.safeParse(args)
  if (!parsed.success)
    throw new ToolArgsError(`${tool}: arguments must be an object`)
  return parsed.data
}

function parsePresent<T>(
  schema: z.ZodType<T>,
  value: unknown,
  tool: string,
  key: string,
  message: string,
): T | undefined {
  const parsed = schema.safeParse(value)
  if (parsed.success) return parsed.data
  if (value === undefined) return undefined
  throw new ToolArgsError(`${tool}: ${key} ${message}`)
}

const stringSchema = z.string()
const booleanSchema = z.boolean()
const nonEmptyStringArraySchema = z.array(z.string().min(1))
const fractionSchema = z.number().finite().min(0).max(1)
const nonNegativeIntegerSchema = z.number().int().min(0)
const positiveIntegerSchema = z.number().int().min(1)

/** 可选字符串参数（在场即须为 string；空串视为缺省——agent 常见空串噪声） */
export function optionalString(
  a: ArgsRecord,
  key: string,
  tool: string,
): string | undefined {
  const v = parsePresent(stringSchema, a[key], tool, key, 'must be a string')
  return v === '' ? undefined : v
}

/** 必填非空字符串参数 */
export function requiredString(
  a: ArgsRecord,
  key: string,
  tool: string,
): string {
  const v = optionalString(a, key, tool)
  if (v === undefined)
    throw new ToolArgsError(`${tool}: ${key} must be a non-empty string`)
  return v
}

/** 可选布尔参数 */
export function optionalBoolean(
  a: ArgsRecord,
  key: string,
  tool: string,
): boolean | undefined {
  return parsePresent(booleanSchema, a[key], tool, key, 'must be a boolean')
}

/** 可选受限词表参数（枚举值在调用方词表内——schema 面无 enum，收窄落执行点） */
export function optionalEnum<T extends string>(
  a: ArgsRecord,
  key: string,
  vocabulary: readonly T[],
  tool: string,
): T | undefined {
  return parsePresent(
    z.enum(vocabulary),
    a[key],
    tool,
    key,
    `must be one of [${vocabulary.join(', ')}]`,
  )
}

/** 必填受限词表参数 */
export function requiredEnum<T extends string>(
  a: ArgsRecord,
  key: string,
  vocabulary: readonly T[],
  tool: string,
): T {
  const v = optionalEnum(a, key, vocabulary, tool)
  if (v === undefined)
    throw new ToolArgsError(
      `${tool}: ${key} must be one of [${vocabulary.join(', ')}]`,
    )
  return v
}

/** 可选字符串数组参数（元素非空） */
export function optionalStringArray(
  a: ArgsRecord,
  key: string,
  tool: string,
): string[] | undefined {
  return parsePresent(
    nonEmptyStringArraySchema,
    a[key],
    tool,
    key,
    'must be an array of non-empty strings',
  )
}

/** 可选 0–1 小数参数（覆盖率口径——contracts coverage 小数） */
export function optionalFraction(
  a: ArgsRecord,
  key: string,
  tool: string,
): number | undefined {
  return parsePresent(
    fractionSchema,
    a[key],
    tool,
    key,
    'must be a number between 0 and 1',
  )
}

/** 可选非负整数参数（分页 offset 形——负数/非整数/非 number 拒） */
export function optionalNonNegativeInteger(
  a: ArgsRecord,
  key: string,
  tool: string,
): number | undefined {
  return parsePresent(
    nonNegativeIntegerSchema,
    a[key],
    tool,
    key,
    'must be a non-negative integer',
  )
}

/** 可选正整数参数（分页 limit 形——0/负数/非整数/非 number 拒） */
export function optionalPositiveInteger(
  a: ArgsRecord,
  key: string,
  tool: string,
): number | undefined {
  const v = parsePresent(
    nonNegativeIntegerSchema,
    a[key],
    tool,
    key,
    'must be a non-negative integer',
  )
  if (v === undefined) return undefined
  if (!positiveIntegerSchema.safeParse(v).success)
    throw new ToolArgsError(`${tool}: ${key} must be a positive integer (>= 1)`)
  return v
}

/** 成对显式参数（「两显式参」纪律的完整性检查：a_key 与 b_key 同给或同缺，禁半对） */
export function optionalPair(
  a: ArgsRecord,
  aKey: string,
  bKey: string,
  tool: string,
): { first: string; second: string } | undefined {
  const first = optionalString(a, aKey, tool)
  const second = optionalString(a, bKey, tool)
  if (first === undefined && second === undefined) return undefined
  if (first === undefined || second === undefined) {
    throw new ToolArgsError(
      `${tool}: ${aKey} and ${bKey} must be given together (both or neither)`,
    )
  }
  return { first, second }
}
