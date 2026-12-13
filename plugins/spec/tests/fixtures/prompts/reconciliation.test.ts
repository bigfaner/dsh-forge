// 全量对账（prompt-consolidation f4）：md 正本清单 / 内联常量逐字 / 渲染函数边界三合一结构 pin。
// 对账1 = prompts/ 目录 md 清单与 design.md 第二节逐个一致（无缺失、无占位残留）；
// 对账2 = 每个内联常量与对应 md 文件逐字相同（LF 归一，经 vitest 挂载的 md-inline 同构读取器）；
// 对账3 = 渲染函数只含条件句与拼接——源码字符串字面量不含段正文（字面量扫描结构 pin）。
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as promptsModule from '../../../host/prompt/prompts.js'

const PKG_ROOT = join(import.meta.dirname, '..', '..', '..')
/** LF 归一读文件（md-inline 构建期内联同构口径；去 BOM） */
const readLf = (rel: string): string =>
  readFileSync(join(PKG_ROOT, rel), 'utf8')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')

// design.md 第二节 spec 清单（10 个）
const EXPECTED_MD = [
  'pipeline.md',
  'spec-collab.md',
  'spec-state-approved.md',
  'spec-state-awaiting-acceptance.md',
  'spec-state-awaiting-approval.md',
  'spec-state-completed.md',
  'spec-state-discarded.md',
  'spec-state-draft.md',
  'spec-state-in-progress.md',
  'spec-state-pending-notice.md',
  'spec-state-unlinked.md',
]

// 对账3 扫描面：渲染纯函数所在源文件 → 允许的字面量前缀（均设计明载——design.md 第二节/第三节：
// 状态头行与「接下来可做」边表机械不动（spec L596）、validate_mermaid 半句（spec L394）、
// 装配诊断（fail-soft 日志））。
const RENDER_SOURCES: Record<string, string[]> = {
  'host/prompt/index.ts': [
    '[spec] ',
    '会话无工作区',
    'project 端口查询无应答',
    'forge.projectResolution 缝缺席',
    'forge.dirFacts 缝缺席',
    '目录键 ',
  ],
  'host/collab/sections.ts': [
    '【Spec 状态】',
    '独立 Spec，不隶属于任何 roadmap',
    '属于 roadmap「',
    '；图写入前先过',
    '继续完善文档',
    '用户审阅后批准，或显式指令驳回（驳回须附理由）',
    '用户验收通过或退回',
    '全部 Goal 完成后进入待验收',
    '需要时派专家评审',
    '拆解后由用户指示是否执行；首次派发时转入实现中',
    '继续、暂停或停止任务循环',
  ],
}

/** 字面量扫描（结构 pin 核心）：提取源码字符串字面量，段正文残留即红 */
function scanLiterals(source: string): string[] {
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
  const literals: string[] = []
  const re = /(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g
  let m: RegExpExecArray | null
  while ((m = re.exec(code))) {
    const body = m[2]
    if (body === undefined || body.length < 8) continue
    literals.push(body.replace(/\\n/g, '\n').replace(/\\(['"`\\])/g, '$1'))
  }
  return literals
}

describe('全量对账（prompt-consolidation f4）：md 正本 / 内联常量 / 渲染函数边界', () => {
  it('对账1：prompts/ 目录 md 清单与 design.md 第二节逐个一致（无缺失、无占位残留）', () => {
    const actual = readdirSync(join(PKG_ROOT, 'prompts'))
      .filter((f) => f.endsWith('.md'))
      .sort()
    expect(actual).toEqual([...EXPECTED_MD].sort())
  })

  it('对账2：每个 md 常量与文件逐字相同（LF 归一，经 md-inline 同构读取器取常量）；常量集与 md 清单一一对应', () => {
    const constants: typeof promptsModule = promptsModule
    const covered = new Set<string>()
    for (const file of EXPECTED_MD) {
      const name =
        file.replace(/\.md$/, '').replace(/-/g, '_').toUpperCase() + '_MD'
      const value = constants[name as keyof typeof promptsModule]
      expect(value, `${name} 常量缺失`).toBeTypeOf('string')
      expect(value, `${name} !== prompts/${file}`).toBe(
        readLf(join('prompts', file)),
      )
      covered.add(name)
    }
    const exported = Object.keys(promptsModule).filter((k) => k.endsWith('_MD'))
    expect(exported.sort()).toEqual([...covered].sort())
  })

  it('对账3：渲染函数只含条件句与拼接——渲染源文件字符串字面量不含段正文（结构 pin）', () => {
    const mdText = EXPECTED_MD.map((f) => readLf(join('prompts', f))).join('\n')
    const offenders: string[] = []
    for (const [file, allow] of Object.entries(RENDER_SOURCES)) {
      for (const lit of scanLiterals(readLf(file))) {
        const ok =
          mdText.includes(lit) || // 正文只出自 md 正本
          !/[^\x20-\x7e]/.test(lit) || // ASCII 技术字面量（import/事件名/标识符）
          lit.includes('${') || // 条件句拼接（插值行）
          allow.some((p) => lit.startsWith(p)) // 设计明载的条件行前缀
        if (!ok) offenders.push(`${file}: ${JSON.stringify(lit.slice(0, 80))}`)
      }
    }
    expect(offenders).toEqual([])
  })
})
