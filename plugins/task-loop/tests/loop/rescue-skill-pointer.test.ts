// loop · rescue-task-loop 技能指针引用断言（spec 方案三）：处置段须含一条指向协作规则
// 「任务操作」条的引用，不复述规则内容——判据边界的正本在 prompts/loop-static.md
// （loop-running.md 已退役，协作规则迁入主会话静态段常量）。
// 纯文本断言，零替身零进程外依赖（插件包内路径读取），任一文本回退即红。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const HERE = join(import.meta.dirname, '..', '..')
const SKILL_MD = readFileSync(
  join(HERE, 'skills', 'rescue-task-loop', 'SKILL.md'),
  'utf8',
).replace(/\r\n?/g, '\n')

describe('rescue-task-loop 技能 · 协作规则「任务操作」指针引用', () => {
  it('处置段含指向协作规则「任务操作」条的引用（协作规则与「任务操作」同句在场）', () => {
    const lines = SKILL_MD.split('\n')
    const pointer = lines.find(
      (line) => line.includes('协作规则') && line.includes('任务操作'),
    )
    expect(
      pointer,
      'SKILL.md 缺指向协作规则「任务操作」条的引用行',
    ).toBeDefined()
    expect(pointer!, '引用行未写明规则正本位置').toContain('loop-static.md')
  })

  it('反向守卫：处置段不另写一份含判据改写指引的内容（不出现「验收标准」，不整段搬运规则）', () => {
    expect(SKILL_MD.includes('验收标准'), 'SKILL.md 出现「验收标准」').toBe(
      false,
    )
    expect(
      SKILL_MD.includes('调整范围或验收标准'),
      'SKILL.md 搬运旧判据改写句',
    ).toBe(false)
  })
})
