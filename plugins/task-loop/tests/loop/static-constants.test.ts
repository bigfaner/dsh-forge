// loop · 主会话静态常量钉（task-loop-status-off-system-prompt 1.1）：prompts/loop-static.md
// 经构建期内联为 LOOP_STATIC_MD；协作规则块与 prompts/loop-running.md 的常驻文本逐字对照
// ——仅「循环结束不等于收口，后续指引在状态段」一句改写为指向循环结束的通知。
// loop · 两份静态常量不变量与获知渠道断言（task-loop-status-off-system-prompt 1.2）：
// 主会话（LOOP_STATIC_MD）与子会话（LOOP_STATIC_SUBAGENT_MD）两份常量均不含随时间或循环
// 变化的值（读数 / 路径 / 日期 / 会话标识 / 场景头），均不含 `{{`；获知渠道关键两句在位；
// 子会话常量 = 主会话常量的获知渠道部分（同文），不含协作规则。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LOOP_STATIC_MD, LOOP_STATIC_SUBAGENT_MD } from '../../host/prompt/prompts.js'

const HERE = join(import.meta.dirname, '..', '..')
/** LF 归一读文件（md-inline 构建期内联同构口径） */
const readLf = (rel: string): string => readFileSync(join(HERE, rel), 'utf8').replace(/\r\n?/g, '\n')

const RUNNING_MD = readLf(join('prompts', 'loop-running.md'))
const STATIC_MD = readLf(join('prompts', 'loop-static.md'))
const STATIC_SUBAGENT_MD = readLf(join('prompts', 'loop-static-subagent.md'))

/** 逐字对照的唯一允许差异：该句由「状态段」改写为指向循环结束的通知 */
const SENTENCE_OLD = '循环结束不等于收口，后续指引在状态段'
const SENTENCE_NEW = '循环结束不等于收口，后续指引在循环结束的通知里'

/** 协作规则块（自【协作规则】标记起至文本末——两份常量的对照区间） */
const collaborationBlockOf = (text: string): string => text.slice(text.indexOf('【协作规则】'))

/** 获知渠道块（标题行起、【协作规则】标记前——子会话常量的同文区间） */
const awarenessBlockOf = (text: string): string => {
  const end = text.indexOf('【协作规则】')
  return end >= 0 ? text.slice(0, end).trimEnd() : text
}

/** 变化值正则清单：读数形 / 反引号路径形 / 会话标识 / 日期 / 场景头 */
const VARYING_PATTERNS: ReadonlyArray<{ name: string; re: RegExp }> = [
  { name: '读数（数字+已完成/待处理/已阻塞 类计数形）', re: /\d+\s*(?:·|个)?\s*(?:已完成|待处理|已阻塞)|(?:已完成|待处理|已阻塞)\s*\d+/ },
  { name: '反引号包裹的路径形', re: /`[^`\n]*[/\\][^`\n]*`/ },
  { name: 'session- 前缀会话标识', re: /session-/ },
  { name: '日期 \\d{4}-\\d{2}-\\d{2}', re: /\d{4}-\d{2}-\d{2}/ },
  { name: '【任务循环…】场景头', re: /【任务循环/ },
]

describe('主会话静态常量 prompts/loop-static.md（task-loop-status-off-system-prompt 1.1）', () => {
  it('内联同构：LOOP_STATIC_MD 常量 === prompts/loop-static.md 文件内容（LF 归一）', () => {
    expect(LOOP_STATIC_MD).toBe(STATIC_MD)
  })

  it('协作规则与现有运行中场景逐字相同，仅改写指向循环结束的通知的那一句', () => {
    // 基线取自仍在本提交中的 loop-running.md 原文：唯一差异句先按规格改写，再要求逐字相等
    const baseline = collaborationBlockOf(RUNNING_MD).replace(SENTENCE_OLD, SENTENCE_NEW)
    expect(collaborationBlockOf(STATIC_MD)).toBe(baseline)
    expect(STATIC_MD).toContain(SENTENCE_NEW)
    expect(STATIC_MD).not.toContain(SENTENCE_OLD)
  })
})

describe('两份静态常量不变量与获知渠道（task-loop-status-off-system-prompt 1.2）', () => {
  /** 两份常量的不变量统一断言体 */
  function assertInvariants(md: string, file: string): void {
    for (const { name, re } of VARYING_PATTERNS) {
      expect(re.test(md), `${file} 不含${name}`).toBe(false)
    }
    expect(md.includes('{{'), `${file} 不含 {{`).toBe(false)
    expect(md).toMatch(/需要确认循环现状时，?用 task_stats 查询/)
    expect(md).toContain('以最新一条循环通知或工具响应为准')
  }

  it('主会话常量：不含变化值、不含 {{、获知渠道两句在位', () => {
    expect(LOOP_STATIC_MD).toBe(STATIC_MD)
    assertInvariants(STATIC_MD, 'loop-static.md')
  })

  it('子会话常量：内联同构；不含变化值、不含 {{、获知渠道两句在位', () => {
    expect(LOOP_STATIC_SUBAGENT_MD).toBe(STATIC_SUBAGENT_MD)
    assertInvariants(STATIC_SUBAGENT_MD, 'loop-static-subagent.md')
  })

  it('子会话常量 = 主会话常量的获知渠道部分（同文），且不含协作规则', () => {
    expect(STATIC_SUBAGENT_MD.trimEnd()).toBe(awarenessBlockOf(STATIC_MD).trimEnd())
    expect(STATIC_SUBAGENT_MD).not.toContain('【协作规则】')
  })
})
