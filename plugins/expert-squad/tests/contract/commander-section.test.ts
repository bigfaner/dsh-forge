// forge:commander 段契约（prompt-consolidation design 4.2 自 task-loop 迁入——注册面同体、
// 行为零变化，正文换 prompts/commander.md 构建期内联正本；experts 条件锚按 AGENTS 1.6
// 可选消费配方续用）。
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  FORGE_COMMANDER_SECTION_NAME,
  FORGE_COMMANDER_SECTION_ORDER,
  commanderSectionText,
  renderCommanderSection,
  watchExpertsPresence,
  type ForgeAssembleContext,
} from '../../host/prompt/commander.js'
import { COMMANDER_MD } from '../../host/prompt/prompts.js'

const HERE = join(import.meta.dirname, '..', '..')
/** LF 归一读文件（md-inline 构建期内联同构口径） */
const readLf = (rel: string): string =>
  readFileSync(join(HERE, rel), 'utf8').replace(/\r\n?/g, '\n')

describe('forge:commander 段（迁入契约 pin）', () => {
  it('段名/段序（prompt-consolidation 段序表：order 540）', () => {
    expect(FORGE_COMMANDER_SECTION_NAME).toBe('forge:commander')
    expect(FORGE_COMMANDER_SECTION_ORDER).toBe(540)
  })

  it('内联同构：COMMANDER_MD 常量 === prompts/commander.md 文件内容（LF 归一）', () => {
    expect(COMMANDER_MD).toBe(readLf(join('prompts', 'commander.md')))
  })

  it('渲染结果逐字等于期望文件（tests/fixtures/prompts/commander.expect.md）', () => {
    expect(renderCommanderSection()).toBe(
      readLf(join('tests', 'fixtures', 'prompts', 'commander.expect.md')),
    )
  })

  it('话术锚（spec 目标文本——文本级对读）', () => {
    const text = renderCommanderSection()
    expect(text).toContain('## 专家委派')
    expect(text).toContain('delegate_expert')
    expect(text).toContain('list_experts')
    expect(text).toContain('roundtable 技能组织')
    expect(text).not.toContain('指挥者模式')
  })

  it('experts 条件锚（1.6 配方）：服务缺席 = 空串；主会话在场 = 全文；子会话装配 = 空串', () => {
    const present = () => true
    const absent = () => false
    const mainContext: ForgeAssembleContext = {
      agent: { session: { header: { origin: 'main' } } },
    }
    const subContext: ForgeAssembleContext = {
      agent: { session: { header: { origin: 'subagent' } } },
    }
    expect(commanderSectionText(mainContext, absent)).toBe('')
    expect(commanderSectionText(mainContext, present)).toBe(
      renderCommanderSection(),
    )
    expect(commanderSectionText(subContext, present)).toBe('')
  })

  it('两次求值：experts 替身先在场后缺席——第一次全文、第二次空串（检测结果永不缓存）', () => {
    let present = true
    const mainContext: ForgeAssembleContext = {
      agent: { session: { header: { origin: 'main' } } },
    }
    const text = () => commanderSectionText(mainContext, () => present)
    expect(text()).toBe(renderCommanderSection())
    present = false
    expect(text()).toBe('')
  })

  it('在场性翻转沿：在场 → 缺席通知一次，缺席 → 在场与初次求值不通知；求值结果仍为现查值', () => {
    let present = false
    let dropped = 0
    const text = watchExpertsPresence(
      () => present,
      () => (dropped += 1),
    )
    expect(text()).toBe(false) // 初次（缺席）不通知
    expect(dropped).toBe(0)
    present = true
    expect(text()).toBe(true) // 缺席 → 在场不通知
    expect(dropped).toBe(0)
    expect(text()).toBe(true) // 持续在场不通知
    expect(dropped).toBe(0)
    present = false
    expect(text()).toBe(false) // 在场 → 缺席通知
    expect(dropped).toBe(1)
    expect(text()).toBe(false) // 持续缺席不重复通知
    expect(dropped).toBe(1)
  })

  it('段文本禁裸 {{（SystemPrompt 插值炸渲染防护——既有纪律句续用）', () => {
    const src = readFileSync(
      join(
        dirname(import.meta.filename),
        '..',
        '..',
        'host',
        'prompt',
        'commander.ts',
      ),
      'utf8',
    )
    const text = renderCommanderSection()
    expect(text).not.toContain('{{')
    expect(src).toContain('文本禁用裸 {{')
  })
})
