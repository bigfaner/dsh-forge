// domain/tasks · 跨容器/跨 spec 硬前置声明解析与核验（任务循环机械缺口六则·其三）：
// 声明载体 = 任务 context 的 `spec_gate` 键（KEY=VALUE 既有结构，零 schema 变更），
// 值 = `;` 分隔的 `slug=status` 对（status = spec 域 SpecStatus 词表值，等值比较）。
// 核验时点 = claimTask 目标解析后、转移事务前（异步缝）——未达要求状态抛 SpecGateUnmetError
// 整体拒绝零状态残留（任务保持 pending）；状态查询不可得 = fail-soft 放行 + warn 留痕
// （AGENTS §7 降级可观测，不阻断派发主链——与同缝拦截守卫降级同判据）。
import { SpecGateUnmetError } from './errors.js'
import type { DiagEventPayload } from './types.js'

/** context 声明键（KEY=VALUE 单键——多门以 `;` 分隔同居一值） */
export const SPEC_GATE_CONTEXT_KEY = 'spec_gate' as const

/** 单条前置声明（spec slug + 要求达到的状态） */
export interface SpecGateDeclaration {
  readonly specSlug: string
  readonly requiredStatus: string
}

/** spec 状态查询缝（dispatch-core 装配接线——forge/spec-anchor-query serial 现查） */
export type SpecGateStatusFace = (
  specSlug: string,
) => Promise<string | undefined>

/** 未达声明要求的清单项（错误附载——诊断面） */
export interface SpecGateUnmetItem {
  readonly specSlug: string
  readonly requiredStatus: string
  readonly actualStatus: string
}

/**
 * 声明解析（纯函数）：`spec_gate` 值按 `;` 拆分逐对 `slug=status`；
 * 空段/缺 `=`/空 slug 段跳过（声明劣形不炸派发主链）；键缺席 = 零声明（无门零拦截）。
 */
export function parseSpecGateDeclarations(
  context: Readonly<Record<string, string>>,
): readonly SpecGateDeclaration[] {
  const raw = context[SPEC_GATE_CONTEXT_KEY]
  if (raw === undefined || raw.trim() === '') return []
  const declarations: SpecGateDeclaration[] = []
  for (const segment of raw.split(';')) {
    const eq = segment.indexOf('=')
    if (eq <= 0) continue
    const specSlug = segment.slice(0, eq).trim()
    const requiredStatus = segment.slice(eq + 1).trim()
    if (specSlug === '' || requiredStatus === '') continue
    declarations.push({ specSlug, requiredStatus })
  }
  return declarations
}

/**
 * 前置核验（claim 前机械拦截核）：逐声明现查 spec 状态——
 * · 实际状态 = 要求状态 → 满足；≠ → 收集未达
 * · 查询不可得（undefined）→ fail-soft：warn 留痕（spec-gate-unresolvable）不拦截
 * 任一未达 → SpecGateUnmetError（message 带逐对 required/actual 诊断清单）。
 */
export async function assertSpecGatesMet(
  context: Readonly<Record<string, string>>,
  statusOf: SpecGateStatusFace,
  diag?: (payload: DiagEventPayload) => void,
): Promise<void> {
  const declarations = parseSpecGateDeclarations(context)
  const unmet: SpecGateUnmetItem[] = []
  for (const declaration of declarations) {
    const actual = await statusOf(declaration.specSlug)
    if (actual === undefined) {
      diag?.({
        level: 'warn',
        event: 'spec-gate-unresolvable',
        message:
          `spec 前置门状态查询不可得，fail-soft 放行（spec-gate-unresolvable）：` +
          `spec=${declaration.specSlug} required=${declaration.requiredStatus}`,
      })
      continue
    }
    if (actual !== declaration.requiredStatus) {
      unmet.push({
        specSlug: declaration.specSlug,
        requiredStatus: declaration.requiredStatus,
        actualStatus: actual,
      })
    }
  }
  if (unmet.length > 0) throw new SpecGateUnmetError({ unmet })
}
