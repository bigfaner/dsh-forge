// forge:test-discipline 段契约（prompt-consolidation tl1——产品能力常驻段，task-loop 归属：
// 主/子同一文本，零条件句零占位符；正文以 prompts/test-discipline.md 构建期内联为正本）。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  FORGE_TEST_DISCIPLINE_SECTION_NAME,
  FORGE_TEST_DISCIPLINE_SECTION_ORDER,
  registerTestDisciplineSection,
  renderTestDisciplineSection,
  testDisciplineSectionText,
  type ForgePromptSection,
} from '../../host/prompt/test-discipline.js'
import { TEST_DISCIPLINE_MD } from '../../host/prompt/prompts.js'

const HERE = join(import.meta.dirname, '..', '..')
/** LF 归一读文件（md-inline 构建期内联同构口径） */
const readLf = (rel: string): string =>
  readFileSync(join(HERE, rel), 'utf8').replace(/\r\n?/g, '\n')

describe('forge:test-discipline 段（prompt-consolidation 契约 pin）', () => {
  it('段名/段序（prompt-consolidation 段序表：order 550）', () => {
    expect(FORGE_TEST_DISCIPLINE_SECTION_NAME).toBe('forge:test-discipline')
    expect(FORGE_TEST_DISCIPLINE_SECTION_ORDER).toBe(550)
  })

  it('内联同构：TEST_DISCIPLINE_MD 常量 === prompts/test-discipline.md 文件内容（LF 归一）', () => {
    expect(TEST_DISCIPLINE_MD).toBe(
      readLf(join('prompts', 'test-discipline.md')),
    )
  })

  it('渲染结果逐字等于期望文件（tests/fixtures/prompts/test-discipline.expect.md）', () => {
    expect(renderTestDisciplineSection()).toBe(
      readLf(join('tests', 'fixtures', 'prompts', 'test-discipline.expect.md')),
    )
  })

  it('主/子同一文本：常驻段，text 回调与主会话渲染结果逐字相同（子会话装配判据不参与）', () => {
    const mainContext = { agent: { id: 's1' } }
    const subContext = {
      agent: { id: 's2', session: { header: { origin: 'subagent' } } },
    }
    expect(testDisciplineSectionText()).toBe(renderTestDisciplineSection())
    expect(TEST_DISCIPLINE_MD).toBe(renderTestDisciplineSection())
    void mainContext
    void subContext
  })

  it('注册：section 收到 name/order/text；text 求值 = 全文；dispose 透传；fail-soft 不阻载', () => {
    const seen: {
      name?: string
      order?: number
      text?: ForgePromptSection['text']
    }[] = []
    const dispose = registerTestDisciplineSection(
      {
        section: (s) => {
          seen.push(s)
          return () => {}
        },
      },
      () => {},
    )
    expect(seen).toHaveLength(1)
    const s = seen[0] as { name: string; order: number; text: () => string }
    expect(s.name).toBe('forge:test-discipline')
    expect(s.order).toBe(550)
    expect(s.text()).toBe(renderTestDisciplineSection())
    expect(typeof dispose).toBe('function')
    // 注册抛错 = 零注册 fail-soft，返回 no-op 注销器
    const noop = registerTestDisciplineSection(
      {
        section: () => {
          throw new Error('boom')
        },
      },
      () => {},
    )
    expect(() => noop()).not.toThrow()
  })

  it('段文本禁裸 {{（SystemPrompt 插值炸渲染防护——既有纪律句续用）', () => {
    expect(renderTestDisciplineSection()).not.toContain('{{')
  })
})
