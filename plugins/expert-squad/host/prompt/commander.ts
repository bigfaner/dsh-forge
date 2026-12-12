// forge:commander 专家委派段（prompt-consolidation design 4.2——段归属自 task-loop 迁入
// 本插件；正文以 prompts/commander.md 为正本，经构建期内联为 COMMANDER_MD 字符串常量）。
// 条件注入语义：段注册无条件，段 text 运行期按 ctx.experts 服务在场性与子会话装配判据
// 求值——服务缺席或子会话装配 = 空串（官方 dsh-system-prompt 对空串 section 整体过滤，
// 与「从未注册」逐字节一致）；在场 = 注入委派话术。
// 注意：SystemPrompt 段文本默认 {{var}} 插值（未知引用会炸渲染）——文本禁用裸 {{。

import type { DiagEmit } from '../registry.js'
import { COMMANDER_MD } from './prompts.js'

/** 段名（expert-squad-forge-2 提案：forge:commander） */
export const FORGE_COMMANDER_SECTION_NAME = 'forge:commander'

/** 段序（prompt-consolidation 段序表：540——expert-squad 归属位） */
export const FORGE_COMMANDER_SECTION_ORDER = 540

/** 官方 AssembleContext 运行期子面（结构收窄——header.origin === 'subagent' 识别子会话装配） */
export interface ForgeAssembleContext {
  readonly agent?: {
    /** 运行期 live Agent 附带 session——header.origin === 'subagent' 识别子会话装配 */
    readonly session?: { readonly header?: { readonly origin?: string } }
  }
}

/** forge:commander 段形状（name/order/text；text 官方函数形态 = 按装配求值） */
export interface ForgePromptSection {
  readonly name: string
  /** 升序拼接；同 order 按名称码序 */
  readonly order: number
  /** 静态文本或按装配求值的函数（官方 PromptSection 函数形态）；文本禁用裸 {{ */
  readonly text: string | ((context: ForgeAssembleContext) => string)
}

/**
 * 段全文（构建期内联 md 常量薄接线——零入参，条件性由调用点的 text 函数承担）。
 */
export function renderCommanderSection(): string {
  return COMMANDER_MD
}

/**
 * forge:commander 段 text 回调体（experts 条件锚按 AGENTS 1.6 可选消费配方：
 * expertsServicePresent 为每次 text 求值期现查缝——检测结果永不缓存；子会话装配判据
 * isSubagentAssembly 同源；空串 = 官方 dsh-system-prompt 对空串 section 整体过滤）。
 */
export function commanderSectionText(
  context: ForgeAssembleContext | undefined,
  expertsServicePresent: () => boolean,
): string {
  return expertsServicePresent() && !isSubagentAssembly(context)
    ? renderCommanderSection()
    : ''
}

/**
 * experts 在场性翻转沿观察（只观察不改写现查结果——在场性仍每次求值期现查，留存的
 * 仅上一次的布尔值用于识别翻转）：在场 → 缺席 时调 onDropped（异常卸载信号留痕）；
 * 缺席 → 在场 与 初次求值不通知。
 */
export function watchExpertsPresence(
  expertsServicePresent: () => boolean,
  onDropped: () => void,
): () => boolean {
  let last: boolean | undefined
  return () => {
    const present = expertsServicePresent()
    if (last === true && !present) onDropped()
    last = present
    return present
  }
}

/**
 * 子会话装配单点判据（prompt-scoping-and-desc-trim/1.2 同源判据——随段归属迁入本插件；
 * 各插件保留本插件内单点副本，插件间不互相 import 判据——AGENTS 1.3 无插件间依赖）。
 */
export function isSubagentAssembly(
  context: ForgeAssembleContext | undefined,
): boolean {
  return context?.agent?.session?.header?.origin === 'subagent'
}

/**
 * forge:commander 段注册（经官方 ctx.systemPrompt.section 正门，order = 段序表 540）：
 * text 每次求值期经 commanderSectionText 求值——experts 在场性经 expertsPresent 缝现查
 * （惰性 + try/catch，检测结果永不缓存——AGENTS 1.6：同会话 experts 先在场后缺席 =
 * 先全文后空串）；子会话装配 = 空串。注册抛错 = 零注册 fail-soft + warn 留痕不阻载。
 * @returns 注销器（未注册时 no-op）——并入插件 disposer。
 */
export function registerCommanderSection(
  systemPrompt: {
    section(section: ForgePromptSection): (() => void) | undefined
  },
  expertsPresent: () => boolean,
  diag: DiagEmit,
): () => void {
  try {
    // 翻转沿观察器每次注册建一份（跨 text 求值留存上一次在场布尔值）
    const watchedExpertsPresent = watchExpertsPresence(expertsPresent, () =>
      diag(
        'warn',
        'expert-squad-commander-experts-dropped',
        '[expert-squad] experts 服务由在场转缺席——forge:commander 段自本次求值起注入空串（异常卸载信号）',
      ),
    )
    const dispose = systemPrompt.section({
      name: FORGE_COMMANDER_SECTION_NAME,
      order: FORGE_COMMANDER_SECTION_ORDER,
      text: (context) => commanderSectionText(context, watchedExpertsPresent),
    })
    diag(
      'info',
      'expert-squad-commander-section',
      '[expert-squad] forge:commander 提示段经官方 systemPrompt.section 注册（experts 在场性每次求值现查）',
    )
    return typeof dispose === 'function' ? () => void dispose() : () => {}
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    diag(
      'warn',
      'expert-squad-commander-section-fail',
      `[expert-squad] forge:commander 段注册失败——零注册不阻载：${message}`,
    )
    return () => {}
  }
}
