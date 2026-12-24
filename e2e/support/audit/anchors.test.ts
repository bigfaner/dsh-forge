// 5.3 审计锚单测（Hard Rule 落 test 面）：两段——
//   ① 对当前仓零残留：技能引用零悬空锚全量跑批断言空 findings（`pnpm test` 单测门常驻
//      ——审计锚的第一落点）；锚①SC2/锚②SC8/锚③发现面随扫描载体 packages/core 退役
//      （host-and-packages-retirement 1.15）一并移除；
//   ② 规则自证（lint-selftest 同形制）：档案域悬空技能引用种植 → 拦截断言 → 清理
//      （引擎漏报 = 审计失效）。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  auditSkillReferencesResolved,
  runAllSourceAuditAnchors,
  skillTagEntries,
} from './anchors.js'
import { stripSourceComments } from './source-scan.js'

const tempRoots: string[] = []

afterEach(() => {
  for (const root of tempRoots.splice(0))
    rmSync(root, { recursive: true, force: true })
})

describe('5.3 审计锚①：当前仓零残留（技能引用零悬空）', () => {
  // 全仓同步扫描单跑 ~3s；全量套件并行负载下曾超 5s 默认限时（worker 竞争）——非回归红线，
  // 提时到 30s（findings 断言本身不受影响——零残留语义不变）
  it('技能引用锚全量跑批 → 零 findings', () => {
    const findings = runAllSourceAuditAnchors()
    expect(
      findings,
      findings.map((f) => `${f.anchor}: ${f.detail}`).join('\n'),
    ).toEqual([])
  }, 30_000)
})

describe('5.3 审计锚②：规则自证（负样例种植 → 拦截断言——引擎漏报即审计失效）', () => {
  function plantRepo(): string {
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-audit-selftest-'))
    tempRoots.push(root)
    return root
  }

  it('档案域悬空技能引用 → 拦截；挂载名与仓内文档路径解析通过（1.16 断言面迁移——裸名「X 技能」+ skills 标签）', () => {
    const root = plantRepo()
    const write = (rel: string, content: string): void => {
      mkdirSync(join(root, rel, '..'), { recursive: true })
      writeFileSync(join(root, rel), content, 'utf8')
    }
    mkdirSync(join(root, 'plugins/spec/skills/fix-bug'), { recursive: true })
    writeFileSync(
      join(root, 'plugins/spec/skills/fix-bug/SKILL.md'),
      '# fix-bug\n',
      'utf8',
    )
    write('docs/conventions/testing/core.md', '# testing core\n')
    write(
      'plugins/task-loop/experts/ok-ref.md',
      [
        '---',
        'name: ok-ref',
        'title: 合格样例',
        'description: x',
        'tools: [read]',
        'skills: [fix-bug, docs/conventions/testing/core.md]',
        '---',
        '',
        '正文委托 fix-bug 技能走 TDD 流程。',
      ].join('\n'),
    )
    write(
      'plugins/task-loop/experts/ghost-tag.md',
      [
        '---',
        'name: ghost-tag',
        'title: 标签悬空',
        'description: x',
        'tools: [read]',
        'skills: [ghost-skill]',
        '---',
        '',
        '正文。',
      ].join('\n'),
    )
    write(
      'plugins/task-loop/experts/ghost-body.md',
      [
        '---',
        'name: ghost-body',
        'title: 正文悬空',
        'description: x',
        'tools: [read]',
        'skills: []',
        '---',
        '',
        '委托 ghost-skill 技能执行。',
      ].join('\n'),
    )
    write(
      'plugins/task-loop/experts/ghost-doc.md',
      [
        '---',
        'name: ghost-doc',
        'title: 文档悬空',
        'description: x',
        'tools: [read]',
        'skills: [docs/conventions/no-such-doc.md]',
        '---',
        '',
        '正文。',
      ].join('\n'),
    )
    write(
      'plugins/task-loop/experts/ghost-list.md',
      [
        '---',
        'name: ghost-list',
        'title: 列表式标签悬空',
        'description: x',
        'tools: [read]',
        'skills:',
        '  - fix-bug',
        "  - 'ghost-listed'",
        '---',
        '',
        '正文。',
      ].join('\n'),
    )
    write(
      'plugins/task-loop/experts/ok-next-line.md',
      [
        '---',
        'name: ok-next-line',
        'title: 下一行数组',
        'description: x',
        'tools: [read]',
        'skills:',
        '  [fix-bug]',
        '---',
        '',
        '正文。',
      ].join('\n'),
    )
    const findings = auditSkillReferencesResolved(root)
    expect(findings).toHaveLength(4)
    expect(
      findings.some(
        (f) =>
          f.detail.includes('ghost-list.md:6') &&
          f.detail.includes('ghost-listed') &&
          f.detail.includes('悬空'),
      ),
    ).toBe(true)
    expect(findings.some((f) => f.detail.includes('ok-next-line.md'))).toBe(
      false,
    )
    expect(
      findings.some(
        (f) =>
          f.detail.includes('ghost-tag.md') &&
          f.detail.includes('ghost-skill') &&
          f.detail.includes('悬空'),
      ),
    ).toBe(true)
    expect(
      findings.some(
        (f) =>
          f.detail.includes('ghost-body.md') &&
          f.detail.includes('ghost-skill') &&
          f.detail.includes('悬空'),
      ),
    ).toBe(true)
    expect(
      findings.some(
        (f) =>
          f.detail.includes('ghost-doc.md') &&
          f.detail.includes('docs/conventions/no-such-doc.md') &&
          f.detail.includes('悬空'),
      ),
    ).toBe(true)
  })

  it('skills 标签三种写法解析出同一组条目（行内数组 / 下一行数组 / 列表）', () => {
    const head = ['---', 'name: x', 'tools: [read]'].join('\n')
    const forms = [
      `${head}\nskills: [a, b]\n---\n`,
      `${head}\nskills:\n  [a, b]\n---\n`,
      `${head}\nskills:\n  - a\n  - b\n---\n`,
    ]
    for (const form of forms) {
      expect(skillTagEntries(form)).toEqual([{ line: 4, entries: ['a', 'b'] }])
    }
    expect(skillTagEntries(`${head}\nskills: []\n---\n`)).toEqual([
      { line: 4, entries: [] },
    ])
  })

  it('注释剥离保行号（引擎基元——块注释空格替身）', () => {
    const stripped = stripSourceComments(
      [
        '// 注释 fs.watch(x) 不计',
        'const a = 1',
        '/* 块',
        ' 注释 */ const b = 2',
      ].join('\n'),
    )
    expect(stripped.split('\n')).toHaveLength(4) // 块注释空格替身——行号保真
    expect(stripped.split('\n')[0]!.trim()).toBe('')
    expect(stripped.split('\n')[2]!.trim()).toBe('')
    expect(stripped.split('\n')[3]!).toContain('const b = 2')
  })
})
