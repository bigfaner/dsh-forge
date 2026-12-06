// 零 spec 感知结构 pin（ac-projection-alignment-and-review t12——复核动词与其域层对 spec
// 插件面零感知）。按既有 no-cross-plugin 类守卫测试写法：源码面机械 grep——review_task_ac
// 工具与其任务域层源码零 spec 插件面引用（import / 服务键 / 工具名 / 卷宗路径字面量）。
// 注释中的 spec 提案引用（"spec §2.3" 等）不是插件面引用，不在拦截之列。
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const HOST_DIR = join(import.meta.dirname, '..', '..', 'host')

/** 复核动词面（全判据扫描——工具 + 域动词 + 对齐函数单点） */
function reviewVerbSources(): {
  readonly file: string
  readonly text: string
}[] {
  return [
    join(HOST_DIR, 'tools', 'review-task-ac.ts'),
    join(HOST_DIR, 'domain', 'tasks', 'service.ts'),
    join(HOST_DIR, 'domain', 'tasks', 'ac-match.ts'),
  ].map((file) => ({ file, text: readFileSync(file, 'utf8') }))
}

/** 任务域层 import 面（域层全量——只查 import/reflect 面，目录锚点文档字面量不在其列） */
function taskDomainImportSources(): {
  readonly file: string
  readonly text: string
}[] {
  const files: string[] = []
  const domainDir = join(HOST_DIR, 'domain', 'tasks')
  for (const entry of readdirSync(domainDir)) {
    if (entry.endsWith('.ts')) files.push(join(domainDir, entry))
  }
  const promptDir = join(domainDir, 'prompt')
  for (const entry of readdirSync(promptDir)) {
    if (entry.endsWith('.ts')) files.push(join(promptDir, entry))
  }
  return files.map((file) => ({ file, text: readFileSync(file, 'utf8') }))
}

/** spec 插件面引用判据（import 面 / 服务键 / 动词名 / 路径面字面量——行级机械匹配） */
const SPEC_SURFACE_PATTERNS: ReadonlyMap<string, RegExp> = new Map([
  ['spec 插件 import', /from\s+["'][^"]*(plugins\/spec|@dsh-forge\/spec)/],
  ['spec 动词名引用', /\b(query_spec|create_spec|replace_spec_goals)\b/],
  ['specs 卷宗路径字面量', /["'`][^"'`]*\.forge\/specs/],
])

/** import/reflect 面（域层全量适用——目录锚点说明性文本不是插件面引用） */
const SPEC_IMPORT_PATTERNS: ReadonlyMap<string, RegExp> = new Map([
  ['spec 插件 import', /from\s+["'][^"]*(plugins\/spec|@dsh-forge\/spec)/],
  ['spec 动词名引用', /\b(query_spec|create_spec|replace_spec_goals)\b/],
  ['spec 服务键 reflect', /reflect\.(get|has)\(["'`][^"'`]*spec/],
])

describe('零 spec 感知（review_task_ac + 任务域层）', () => {
  it('复核动词面源码零 spec 插件面引用（漂移即红——跨插件读缝不开）', () => {
    const violations: string[] = []
    for (const { file, text } of reviewVerbSources()) {
      for (const line of text.split(/\r?\n/)) {
        for (const [label, re] of SPEC_SURFACE_PATTERNS) {
          if (re.test(line))
            violations.push(`${file}: ${label}: ${line.trim()}`)
        }
      }
    }
    expect(violations, violations.join('\n')).toEqual([])
  })

  it('任务域层全量零 spec 插件 import / reflect 面（目录锚点文档字面量除外）', () => {
    const violations: string[] = []
    for (const { file, text } of taskDomainImportSources()) {
      for (const line of text.split(/\r?\n/)) {
        for (const [label, re] of SPEC_IMPORT_PATTERNS) {
          if (re.test(line))
            violations.push(`${file}: ${label}: ${line.trim()}`)
        }
      }
    }
    expect(violations, violations.join('\n')).toEqual([])
  })
})
