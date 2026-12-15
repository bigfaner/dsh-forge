// 参数防御收窄共享原语单源（plugin-spec 1.4 自 plugin-forge src/tools/args.ts 下沉）。
// 注册面不做 schema 前置校验——各 tool parseXxxArgs 在执行点自证类型与词表；本文件提供
// 无状态窄化原语（外部数据入口以手写类型守卫逐原语判别后取型；不引 zod——lib/api 契约
// 基座定位铁律：运行期零依赖），错误信息统一带 tool 可读上下文。
// 违规以 ToolArgsError（ERR_TOOL_ARGS_INVALID）抛出——tool 执行体经 callToolFace 包装时
// 归入双友好失败面（✗ code — 人话），非意外错误不炸注册链。

/** tool 入参袋的取值域（JSON 值域收窄；对象成员不深验——逐键经守卫判别后再取型） */
type ArgsValue = string | number | boolean | null | object | ArgsValue[]
type ArgsRecord = Record<string, ArgsValue | undefined>

/** tool 入参违规 typed Error（code = 唯一判据；message 携 tool 名与参数键上下文） */
export class ToolArgsError extends Error {
  readonly code = 'ERR_TOOL_ARGS_INVALID' as const
  constructor(message: string) {
    super(message)
    this.name = 'ToolArgsError'
  }
}

function readKey<A>(a: A, key: string): ArgsValue | undefined {
  return (a as ArgsRecord)[key]
}

function parsePresent<T>(
  value: ArgsValue | undefined,
  isT: (v: ArgsValue) => boolean,
  tool: string,
  key: string,
  message: string,
): T | undefined {
  if (value === undefined) return undefined
  if (!isT(value)) throw new ToolArgsError(`${tool}: ${key} ${message}`)
  return value as T
}

function isString(v: ArgsValue): boolean {
  return typeof v === 'string'
}

function isFraction(v: ArgsValue): boolean {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1
}

/** 可选字符串参数（在场即须为 string；空串视为缺省——agent 常见空串噪声） */
export function optionalString<A>(
  a: A,
  key: string,
  tool: string,
): string | undefined {
  const v = parsePresent<string>(
    readKey(a, key),
    isString,
    tool,
    key,
    'must be a string',
  )
  return v === '' ? undefined : v
}

/** 必填非空字符串参数 */
export function requiredString<A>(a: A, key: string, tool: string): string {
  const v = optionalString(a, key, tool)
  if (v === undefined)
    throw new ToolArgsError(`${tool}: ${key} must be a non-empty string`)
  return v
}

/** 可选受限词表参数（枚举值在调用方词表内——schema 面无 enum，收窄落执行点） */
function optionalEnum<T extends string, A = ArgsRecord>(
  a: A,
  key: string,
  vocabulary: readonly T[],
  tool: string,
): T | undefined {
  const v = readKey(a, key)
  if (v === undefined) return undefined
  const member = vocabulary.find((m) => m === v)
  if (member === undefined)
    throw new ToolArgsError(
      `${tool}: ${key} must be one of [${vocabulary.join(', ')}]`,
    )
  return member
}

/** 必填受限词表参数 */
export function requiredEnum<T extends string, A = ArgsRecord>(
  a: A,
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
export function optionalStringArray<A>(
  a: A,
  key: string,
  tool: string,
): string[] | undefined {
  const v = readKey(a, key)
  if (v === undefined) return undefined
  if (!Array.isArray(v))
    throw new ToolArgsError(
      `${tool}: ${key} must be an array of non-empty strings`,
    )
  const out: string[] = []
  for (const item of v) {
    if (typeof item !== 'string' || item === '')
      throw new ToolArgsError(
        `${tool}: ${key} must be an array of non-empty strings`,
      )
    out.push(item)
  }
  return out
}

/** 可选 0–1 小数参数（覆盖率口径——contracts coverage 小数） */
export function optionalFraction<A>(
  a: A,
  key: string,
  tool: string,
): number | undefined {
  return parsePresent<number>(
    readKey(a, key),
    isFraction,
    tool,
    key,
    'must be a number between 0 and 1',
  )
}
