// ac-match——AC 结算聚合投影纯函数（matchAcSettlements 聚合动词的匹配单源）。
// 对齐语义（spec §2.1，按序）：① 结算项与任务定义判据归一化（trim + 全半角折叠）后
// 相等 → 对齐（相等优先于前缀）；② 否则两者互为前缀且短边长度 ≥ 长边归一化后长度的
// 60%（含等于）→ 对齐。多判据同时可对齐取前缀最长者，并列取下标与该结算项在
// ac_results 中下标相同的判据；归一化后为空的结算项不可对齐。
// 互为前缀禁用（§2.1 第 4 步）：该任务判据集内存在一条是另一条真前缀的两条时，
// 该任务整体只走相等对齐、不启用前缀对齐（任务级，不跨任务联动）。
// 聚合 OR 语义不变（任一任务最新结算行 met 即 met，fix 补结算 met=false 不覆写其它
// 任务已达成的 met）；未达成判据并入 unmatched 出参。零跨域 id——判据文本是唯一对齐键。
import type { TaskAcResult, TaskRef } from './types.js'

/**
 * 判据归一化（两步确定性纯函数）：① trim 去首尾空白；② 全半角折叠——
 * FF01–FF5E 全角 ASCII → 半角、U+3000 表意空格 → 半角空格，折叠后再次去首尾空白。
 * 不做内部空白合并/删除。对齐长度一律按归一化后计算。
 */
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

/** 前缀对齐下限（spec §2.1 已裁决）：短边 ≥ 长边的 60%（含等于）。 */
const PREFIX_RATIO = 0.6

/**
 * 判据集是否含互为前缀对（spec §2.1 第 4 步）：任两条归一化后判据中一条是另一条
 * 的真前缀（长度不等且 startsWith 成立）→ 该任务整体只启用相等对齐、不启用前缀对齐。
 * 任务级判定，不跨任务联动。
 */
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

/**
 * 单结算项 → 任务定义判据的下标对齐（spec §2.1 第 1、2 步 + 仲裁）。
 * 相等优先于前缀；前缀取匹配前缀（短边）最长者，并列取下标与结算项下标相同者；
 * 归一化后为空的结算项返回 null（不可对齐）。无候选同样返回 null。
 */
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
  const tieIdx =
    keys[itemIndex] === undefined
      ? -1
      : prefixLenOf(keys[itemIndex]!) === bestLen
        ? itemIndex
        : -1
  return tieIdx !== -1 ? tieIdx : bestIdx
}

/** 结算侧输入（每任务一条——该任务最新结算行的 AC 核销快照 + 任务定义判据）。 */
export interface AcSettledTask {
  readonly taskRef: TaskRef
  /** 任务定义判据（task_tasks.ac_json）——对齐目标；缺省回退聚合入参判据清单（service 接线前过渡）。 */
  readonly definitionCriteria?: readonly string[]
  readonly acResults: readonly TaskAcResult[]
}

/** 聚合 DTO 单项：判据原文回带 + 对齐命中聚合（evidence 取首个达成行的证据）。 */
export interface AcSettlementMatch {
  readonly criterion: string
  readonly met: boolean
  readonly evidence?: string
  readonly taskRefs: readonly TaskRef[]
}

/** 聚合 DTO：matches 与 criteria 等长同序；unmatched = 未达成判据原文清单。 */
export interface AcSettlementsAggregate {
  readonly matches: readonly AcSettlementMatch[]
  readonly unmatched: readonly string[]
}

/**
 * 对齐投影单项（任务查询 AC 进度读面单源形态）：criterion = 任务定义判据原文，
 * met = 对齐到该判据的结算项任一 met=true；不可对齐结算项不产生行。
 */
export interface AcAlignedResult {
  readonly criterion: string
  readonly met: boolean
  readonly evidence?: string
}

/** 前缀命中钩子载荷（诊断面消费——判据与结算项原文必带；taskRef 由聚合侧补齐） */
export interface AcPrefixHit {
  readonly criterion: string
  readonly settledCriterion: string
  readonly taskRef?: TaskRef
}

/** 前缀命中回调（aligned-by-prefix 诊断事件的发射缝载荷源） */
export type AcPrefixHook = (hit: AcPrefixHit) => void

/** 前缀命中判别（对齐下标已知后）：归一化不相等 = 走了前缀对齐分支 */
function isPrefixHit(item: string, criterion: string): boolean {
  return normalizeCriterion(item) !== normalizeCriterion(criterion)
}

/**
 * task_tasks.ac_json 解码（JSON 字符串数组形；畸形/非数组/null → 空判据集——
 * 降级不炸读面）。任务域对齐投影与聚合共用同一解码单点。
 */
export function parseAcCriteriaJson(raw: string | null): readonly string[] {
  if (raw === null) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) && parsed.every((v) => typeof v === 'string')
      ? (parsed as string[])
      : []
  } catch {
    return []
  }
}

/**
 * 结算项 → 任务定义判据的对齐投影（任务查询 AC 进度读面与 spec 投影同一对齐函数——
 * §2.1 全规则经 alignSettledCriterion / hasProperPrefixPair 单源复用；前缀命中经
 * onPrefixAlign 上抛诊断缝）。定义判据集为空 = 零对齐目标，结算项原文透传
 * （1.18-b 读面形态保持——无定义无可对齐，不吞原始 AC 状态）。
 */
export function alignAcResultsToDefinition(
  definition: readonly string[],
  acResults: readonly TaskAcResult[],
  onPrefixAlign?: AcPrefixHook,
): AcAlignedResult[] {
  if (definition.length === 0) {
    return acResults.map((r) => ({
      criterion: r.criterion,
      met: r.met,
      ...(r.evidence !== undefined ? { evidence: r.evidence } : {}),
    }))
  }
  const allowPrefix = !hasProperPrefixPair(definition)
  const metFlags: boolean[] = definition.map(() => false)
  const evidences: (string | undefined)[] = definition.map(() => undefined)
  acResults.forEach((result, itemIndex) => {
    const aligned = alignSettledCriterion(
      result.criterion,
      definition,
      itemIndex,
      { allowPrefix },
    )
    if (aligned === null) return
    const criterion = definition[aligned]!
    if (isPrefixHit(result.criterion, criterion)) {
      onPrefixAlign?.({ criterion, settledCriterion: result.criterion })
    }
    if (result.met === true && !metFlags[aligned]) {
      metFlags[aligned] = true
      evidences[aligned] = result.evidence
    }
  })
  return definition.map((criterion, i) => ({
    criterion,
    met: metFlags[i]!,
    ...(evidences[i] !== undefined ? { evidence: evidences[i]! } : {}),
  }))
}

/** 聚合纯函数（判据清单 + 结算快照进、聚合 DTO 出——OR 语义零状态；前缀命中经 hooks 上抛） */
export function aggregateAcSettlements(
  criteria: readonly string[],
  settled: readonly AcSettledTask[],
  hooks?: { readonly onPrefixAlign?: AcPrefixHook },
): AcSettlementsAggregate {
  const rowKeys = criteria.map(normalizeCriterion)
  const refs: TaskRef[][] = criteria.map(() => [])
  const metFlags: boolean[] = criteria.map(() => false)
  const evidences: (string | undefined)[] = criteria.map(() => undefined)
  for (const task of settled) {
    const defCriteria = task.definitionCriteria ?? criteria
    // 互为前缀禁用（spec §2.1 第 4 步）：判定按该任务自身判据集，任务级不跨任务联动
    const allowPrefix = !hasProperPrefixPair(defCriteria)
    task.acResults.forEach((result, itemIndex) => {
      const aligned = alignSettledCriterion(
        result.criterion,
        defCriteria,
        itemIndex,
        { allowPrefix },
      )
      if (aligned === null) return
      const defCriterion = defCriteria[aligned]!
      if (isPrefixHit(result.criterion, defCriterion)) {
        hooks?.onPrefixAlign?.({
          criterion: defCriterion,
          settledCriterion: result.criterion,
          taskRef: task.taskRef,
        })
      }
      const key = normalizeCriterion(defCriterion)
      const row = rowKeys.indexOf(key)
      if (row === -1) return
      if (
        !refs[row]!.some(
          (t) =>
            t.slug === task.taskRef.slug && t.localId === task.taskRef.localId,
        )
      ) {
        refs[row]!.push(task.taskRef)
      }
      if (result.met === true && !metFlags[row]) {
        metFlags[row] = true
        evidences[row] = result.evidence
      }
    })
  }
  const matches = criteria.map((criterion, i) => ({
    criterion,
    met: metFlags[i]!,
    ...(evidences[i] !== undefined ? { evidence: evidences[i] } : {}),
    taskRefs: refs[i]!,
  }))
  return {
    matches,
    unmatched: matches.filter((m) => m.met !== true).map((m) => m.criterion),
  }
}
