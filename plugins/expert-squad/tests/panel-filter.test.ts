// panel/filter 纯逻辑单测（ui-design F1）：搜索即时过滤（名称/英文标识/技能）、
// 状态过滤（全部/启用/禁用）、页脚计数文案、人设摘要降级为纯文本、更新时间标签。

import { describe, expect, it } from 'vitest'
import {
  COMPARE_FIELDS,
  diffFields,
  fieldDiffers,
  filterExperts,
  footerText,
  groupExperts,
  originBadgeLabel,
  originLabel,
  personaSummary,
  updatedLabel,
  type ExpertView,
  type StatusFilter,
} from '../ui/panel/filter.js'

function entry(overrides: Partial<ExpertView> = {}): ExpertView {
  return {
    name: 'code-reviewer',
    title: '资深评审',
    description: 'Runs code review',
    personaMd: '## 职责\n- 评审 diff',
    tools: ['read', 'edit'],
    skills: ['review', 'tsc'],
    origin: 'project',
    enabled: true,
    updatedAt: '2026-10-18T08:30:00.000Z',
    ...overrides,
  }
}

const fixtures: readonly ExpertView[] = [
  entry(),
  entry({
    name: 'arch-advisor',
    title: '方案设计',
    skills: ['design'],
    tools: ['read'],
  }),
  entry({
    name: 'test-gatekeeper',
    title: '质量门',
    skills: ['vitest'],
    enabled: false,
  }),
]

describe('originBadgeLabel（plugin 层具名「内置 · <插件名>」——sourcePath 反推）', () => {
  it('root 级树形态（批1 包归位 plugins/expert-squad）→ 具名短名', () => {
    expect(
      originBadgeLabel({
        origin: 'plugin',
        sourcePath: 'Z:/repo/plugins/expert-squad/experts/code-reviewer.md',
      }),
    ).toBe('内置 · expert-squad')
  })

  it('packages 子居所 / packages 平铺 / 安装 node_modules 三形态保持既有解析', () => {
    expect(
      originBadgeLabel({
        origin: 'plugin',
        sourcePath: 'Z:/repo/packages/plugins/md-mermaid/experts/a.md',
      }),
    ).toBe('内置 · md-mermaid')
    expect(
      originBadgeLabel({
        origin: 'plugin',
        sourcePath: 'Z:/repo/plugins/task-loop/experts/a.md',
      }),
    ).toBe('内置 · task-loop')
    expect(
      originBadgeLabel({
        origin: 'plugin',
        sourcePath: 'Z:/res/node_modules/@dsh-forge/expert-squad/experts/a.md',
      }),
    ).toBe('内置 · @dsh-forge/expert-squad')
  })

  it('不可解析回落「内置」', () => {
    expect(
      originBadgeLabel({
        origin: 'plugin',
        sourcePath: 'Z:/somewhere/experts/a.md',
      }),
    ).toBe('内置')
  })
})

describe('filterExperts（搜索 × 状态）', () => {
  it('空查询 + 全部 = 原样返回（全部条目）', () => {
    expect(filterExperts(fixtures, '', 'all')).toHaveLength(3)
  })

  it('按名称（英文键）即时过滤，大小写不敏感', () => {
    expect(filterExperts(fixtures, 'ARCH', 'all').map((e) => e.name)).toEqual([
      'arch-advisor',
    ])
  })

  it('按技能过滤：命中技能即入选', () => {
    expect(filterExperts(fixtures, 'vitest', 'all').map((e) => e.name)).toEqual(
      ['test-gatekeeper'],
    )
    expect(filterExperts(fixtures, 'review', 'all').map((e) => e.name)).toEqual(
      ['code-reviewer'],
    )
  })

  it('无命中 = 空数组（视图层落「无匹配」空态）', () => {
    expect(filterExperts(fixtures, 'nope', 'all')).toEqual([])
  })

  it('状态过滤：enabled/disabled 各自收敛，all 全量', () => {
    const names = (s: StatusFilter): string[] =>
      filterExperts(fixtures, '', s).map((e) => e.name)
    expect(names('enabled')).toEqual(['code-reviewer', 'arch-advisor'])
    expect(names('disabled')).toEqual(['test-gatekeeper'])
    expect(names('all')).toHaveLength(3)
  })

  it('搜索与状态过滤叠加（AND 语义）', () => {
    expect(
      filterExperts(fixtures, 'gate', 'disabled').map((e) => e.name),
    ).toEqual(['test-gatekeeper'])
    expect(filterExperts(fixtures, 'gate', 'enabled')).toEqual([])
  })
})

describe('footerText（面板页脚计数）', () => {
  it('N 位专家 · 显示 M（原型 F1 文案逐位）', () => {
    expect(footerText(4, 2)).toBe('4 位专家 · 显示 2')
    expect(footerText(0, 0)).toBe('0 位专家')
  })
})

describe('personaSummary（人设三行截断的输入降级）', () => {
  it('剥离 Markdown 标记为纯文本（标题、加粗、行内代码、列表符）', () => {
    const summary = personaSummary(
      '## 职责\n- 承接**代码评审**任务\n- 输出 `file:line` 级意见',
    )
    expect(summary).not.toContain('#')
    expect(summary).not.toContain('**')
    expect(summary).not.toContain('`')
    expect(summary).toContain('承接代码评审任务')
    expect(summary).toContain('file:line')
  })

  it('空人设 = 空串（视图自然塌缩，不渲染占位符）', () => {
    expect(personaSummary('')).toBe('')
  })
})

describe('updatedLabel（页脚更新时间）', () => {
  it('ISO 即取日期段（YYYY-MM-DD）', () => {
    expect(updatedLabel('2026-10-18T08:30:00.000Z')).toBe('2026-10-18')
  })

  it('缺席 = undefined（页脚时段不呈现）', () => {
    expect(updatedLabel(undefined)).toBeUndefined()
  })
})

describe('originLabel（来源角标三态文案，1.60）', () => {
  it('project/user/plugin → 项目/用户/内置；未知原值透传（载荷漂移容忍）', () => {
    expect(originLabel('project')).toBe('项目')
    expect(originLabel('user')).toBe('用户')
    expect(originLabel('plugin')).toBe('内置')
    expect(originLabel('other')).toBe('other')
  })
})

describe('groupExperts（同键全层聚组，1.60 用户裁决）', () => {
  it('同键三层数据聚为一组：effective 位胜出者为生效卡，其余为被遮蔽卡', () => {
    const groups = groupExperts([
      entry({ origin: 'plugin', effective: false, title: '内置版' }),
      entry({ origin: 'user', effective: false, title: '用户版' }),
      entry({ origin: 'project', effective: true, title: '项目版' }),
    ])
    expect(groups).toHaveLength(1)
    expect(groups[0]!.key).toBe('code-reviewer')
    expect(groups[0]!.effective.origin).toBe('project')
    expect(groups[0]!.shadows.map((s) => s.origin)).toEqual(['plugin', 'user'])
  })

  it('单来源条目聚为单卡组（生效卡无被遮蔽行——与普通卡同形）', () => {
    const groups = groupExperts([entry({ name: 'a' }), entry({ name: 'b' })])
    expect(groups.map((g) => [g.key, g.shadows.length])).toEqual([
      ['a', 0],
      ['b', 0],
    ])
    expect(groups[0]!.effective.effective).not.toBe(false)
  })

  it('effective 位缺席 = 生效（旧宿主载荷漂移容忍）', () => {
    const groups = groupExperts([entry()])
    expect(groups[0]!.effective.origin).toBe('project')
    expect(groups[0]!.shadows).toHaveLength(0)
  })

  it('组序 = 首现序（载入排序由数据面承担）', () => {
    const groups = groupExperts([
      entry({ name: 'b' }),
      entry({ name: 'a' }),
      entry({ name: 'a', origin: 'user', effective: false }),
    ])
    expect(groups.map((g) => g.key)).toEqual(['b', 'a'])
  })
})

describe('diffFields（被遮蔽卡 × 生效卡字段差异，1.60）', () => {
  const effective = entry({ origin: 'project' })
  it('同值字段不在差异清单；五字段全异 = 全键清单（序随 COMPARE_FIELDS）', () => {
    expect(diffFields(effective, entry({ origin: 'user' }))).toEqual([])
    const shadow = entry({
      origin: 'plugin',
      title: '内置评审',
      description: 'Builtin review',
      personaMd: '## 职责\n- 内置版',
      tools: ['read'],
      skills: ['review'],
    })
    expect(diffFields(effective, shadow)).toEqual(
      COMPARE_FIELDS.map(({ field }) => field),
    )
  })

  it('fieldDiffers：数组按序拼接比较（顺序敏感）', () => {
    expect(
      fieldDiffers(
        'tools',
        effective,
        entry({ origin: 'user', tools: ['edit', 'read'] }),
      ),
    ).toBe(true)
    expect(
      fieldDiffers(
        'tools',
        effective,
        entry({ origin: 'user', tools: ['read', 'edit'] }),
      ),
    ).toBe(false)
  })
})
