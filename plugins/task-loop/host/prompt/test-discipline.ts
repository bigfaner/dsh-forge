// forge:test-discipline 测试分层段（prompt-consolidation——产品能力常驻段：主/子同一
// 文本，零条件句零占位符；正文以 prompts/test-discipline.md 为正本，经构建期内联为
// TEST_DISCIPLINE_MD 字符串常量）。
// 注意：SystemPrompt 段文本默认 {{var}} 插值（未知引用会炸渲染）——文本禁用裸 {{。

import { TEST_DISCIPLINE_MD } from './prompts.js'

/** 段名（prompt-consolidation 段序表：forge:test-discipline） */
export const FORGE_TEST_DISCIPLINE_SECTION_NAME = 'forge:test-discipline'

/** 段序（prompt-consolidation 段序表：550——task-loop 归属位，避开官方 TEAM_POLICY 600） */
export const FORGE_TEST_DISCIPLINE_SECTION_ORDER = 550

/** 官方 AssembleContext 运行期子面（结构收窄——本段主/子同一文本，context 不参与求值） */
export interface ForgeAssembleContext {
  readonly agent?: { readonly id?: string }
}

/** forge:test-discipline 段形状（name/order/text；text 官方函数形态 = 按装配求值） */
export interface ForgePromptSection {
  readonly name: string
  /** 升序拼接；同 order 按名称码序 */
  readonly order: number
  /** 静态文本或按装配求值的函数（官方 PromptSection 函数形态）；文本禁用裸 {{ */
  readonly text: string | ((context: ForgeAssembleContext) => string)
}

/**
 * 段全文（构建期内联 md 常量薄接线——常驻段，主会话与子会话装配返回同一文本）。
 */
export function renderTestDisciplineSection(): string {
  return TEST_DISCIPLINE_MD
}

/**
 * forge:test-discipline 段 text 回调体（常驻段：主/子同一文本，无条件句——恒返全文）。
 */
export function testDisciplineSectionText(): string {
  return renderTestDisciplineSection()
}

/**
 * forge:test-discipline 段注册（经官方 ctx.systemPrompt.section 正门，order = 段序表
 * 550）：常驻静态文本段——注册抛错 = 零注册 fail-soft + warn 留痕不阻载。
 * @returns 注销器（未注册时 no-op）——并入插件 disposer。
 */
export function registerTestDisciplineSection(
  systemPrompt: {
    section(section: ForgePromptSection): (() => void) | undefined
  },
  diag: (line: string, level?: 'info' | 'warn') => void,
): () => void {
  try {
    const dispose = systemPrompt.section({
      name: FORGE_TEST_DISCIPLINE_SECTION_NAME,
      order: FORGE_TEST_DISCIPLINE_SECTION_ORDER,
      text: testDisciplineSectionText,
    })
    diag(
      '[task-loop] forge:test-discipline 提示段经官方 systemPrompt.section 注册（常驻静态文本）',
      'info',
    )
    return typeof dispose === 'function' ? () => void dispose() : () => {}
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    diag(
      `[task-loop] forge:test-discipline 段注册失败——零注册不阻载：${message}`,
      'warn',
    )
    return () => {}
  }
}
