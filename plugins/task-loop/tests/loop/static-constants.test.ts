// loop · 主会话静态常量钉（task-loop-status-off-system-prompt 1.1）：prompts/loop-static.md
// 经构建期内联为 LOOP_STATIC_MD；协作规则块与 prompts/loop-running.md 的常驻文本逐字对照
// ——仅「循环结束不等于收口，后续指引在状态段」一句改写为指向循环结束的通知。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LOOP_STATIC_MD } from '../../host/prompt/prompts.js'

const HERE = join(import.meta.dirname, '..', '..')
/** LF 归一读文件（md-inline 构建期内联同构口径） */
const readLf = (rel: string): string => readFileSync(join(HERE, rel), 'utf8').replace(/\r\n?/g, '\n')

const RUNNING_MD = readLf(join('prompts', 'loop-running.md'))
const STATIC_MD = readLf(join('prompts', 'loop-static.md'))

/** 逐字对照的唯一允许差异：该句由「状态段」改写为指向循环结束的通知 */
const SENTENCE_OLD = '循环结束不等于收口，后续指引在状态段'
const SENTENCE_NEW = '循环结束不等于收口，后续指引在循环结束的通知里'

/** 协作规则块（自【协作规则】标记起至文本末——两份常量的对照区间） */
const collaborationBlockOf = (text: string): string => text.slice(text.indexOf('【协作规则】'))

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
