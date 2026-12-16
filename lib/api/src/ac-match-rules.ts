// 判据对齐规则单源（lib 承载，task-loop 与 spec 对齐读面共用）：归一化相等优先于前缀、
// 前缀 ≥60%、空串不对齐、判据集含互为真前缀时禁用前缀对齐。
export function normalizeCriterion(text: string): string {
  let out = ''
  for (const ch of text.trim()) {
    const code = ch.codePointAt(0)
    if (code === undefined) continue
    if (code >= 0xff01 && code <= 0xff5e)
      out += String.fromCodePoint(code - 0xfee0)
    else if (code === 0x3000) out += ' '
    else out += ch
  }
  return out.trim()
}

const PREFIX_RATIO = 0.6

export function hasProperPrefixPair(criteria: readonly string[]): boolean {
  const keys = criteria.map(normalizeCriterion)
  return keys.some((a, i) =>
    keys.some(
      (b, j) =>
        i !== j &&
        a.length !== b.length &&
        (a.startsWith(b) || b.startsWith(a)),
    ),
  )
}

export function alignSettledCriterion(
  item: string,
  definitionCriteria: readonly string[],
  itemIndex: number,
  options?: { readonly allowPrefix?: boolean },
): number | null {
  const allowPrefix = options?.allowPrefix ?? true
  const ni = normalizeCriterion(item)
  if (ni === '') return null
  const keys = definitionCriteria.map(normalizeCriterion)
  const eq = keys.indexOf(ni)
  if (eq !== -1) return eq
  if (!allowPrefix) return null
  const prefixLenOf = (key: string): number => {
    const [shorter, longer] = ni.length <= key.length ? [ni, key] : [key, ni]
    return longer.startsWith(shorter) &&
      shorter.length >= PREFIX_RATIO * longer.length
      ? shorter.length
      : 0
  }
  let bestIdx = -1
  let bestLen = 0
  keys.forEach((key, i) => {
    const len = prefixLenOf(key)
    if (len > bestLen) {
      bestLen = len
      bestIdx = i
    }
  })
  if (bestIdx === -1) return null
  const tied =
    keys[itemIndex] !== undefined && prefixLenOf(keys[itemIndex]!) === bestLen
  return tied ? itemIndex : bestIdx
}

/** 集合级对齐便捷面：先按判据集判定前缀禁用，再走单点对齐（防两步口径漂移）。 */
export function alignCriterionAgainstSet(
  item: string,
  criteria: readonly string[],
  itemIndex: number,
): number | null {
  return alignSettledCriterion(item, criteria, itemIndex, {
    allowPrefix: !hasProperPrefixPair(criteria),
  })
}
