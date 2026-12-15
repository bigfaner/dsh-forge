// 参数收窄共享原语（packages/plugin-forge/src/tools/args.ts 直迁子集——仅保留方言表达
// 不了的语义校验；形状校验——对象根/必填/类型/词表 enum/数组元素类型——已由 defineTool
// 前置校验以 ToolArgsError 承担（AGENTS §1.10），不再在此重复）。保留理由逐原语注明：
// optionalString——空串视为缺省（agent 空串噪声归 absent，schema 无此语义）；
// optionalStringArray——元素非空（schema items 只表达元素类型，非空不可表达）；
// optionalFraction——0–1 上下界（作者方言无 minimum/maximum）；
// requiredEnum——执行点词表兜底（impl_checkpoint 的 mark 因 review-wave-<n> 带序数形态
// 归一不能进 schema enum——bug 6171ecd4）；
// requiredString——必填非空（schema 保证在场与类型，非空不可表达）。
// 错误信息统一带 tool 可读上下文（英文同款）。

export type ToolArgValue =
  | string
  | number
  | boolean
  | null
  | readonly ToolArgValue[]
  | { readonly [K in string]: ToolArgValue }

export type ToolArgsRecord = { readonly [K in string]: ToolArgValue }

/** 可选字符串参数（在场即须为 string；空串视为缺省——agent 常见空串噪声） */
export function optionalString(
  a: ToolArgsRecord,
  key: string,
  tool: string,
): string | undefined {
  const v = a[key]
  if (v === undefined) return undefined
  if (typeof v !== 'string') throw new Error(`${tool}: ${key} must be a string`)
  return v === '' ? undefined : v
}

/** 必填非空字符串参数 */
export function requiredString(
  a: ToolArgsRecord,
  key: string,
  tool: string,
): string {
  const v = optionalString(a, key, tool)
  if (v === undefined)
    throw new Error(`${tool}: ${key} must be a non-empty string`)
  return v
}

/** 必填受限词表参数（执行点词表兜底——词表不在 schema enum 时的执行点承担面） */
export function requiredEnum<T extends string>(
  a: ToolArgsRecord,
  key: string,
  vocabulary: readonly T[],
  tool: string,
): T {
  const v = a[key]
  if (typeof v !== 'string' || !vocabulary.includes(v as T)) {
    throw new Error(`${tool}: ${key} must be one of [${vocabulary.join(', ')}]`)
  }
  return v as T
}

/** 可选字符串数组参数（元素非空） */
export function optionalStringArray(
  a: ToolArgsRecord,
  key: string,
  tool: string,
): string[] | undefined {
  const v = a[key]
  if (v === undefined) return undefined
  if (!Array.isArray(v) || v.some((e) => typeof e !== 'string' || e === '')) {
    throw new Error(`${tool}: ${key} must be an array of non-empty strings`)
  }
  return v as string[]
}

/** 可选 0–1 小数参数（覆盖率口径——coverage 小数） */
export function optionalFraction(
  a: ToolArgsRecord,
  key: string,
  tool: string,
): number | undefined {
  const v = a[key]
  if (v === undefined) return undefined
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) {
    throw new Error(`${tool}: ${key} must be a number between 0 and 1`)
  }
  return v
}
