// grilling SKILL.md 快照契约测试（plugin-spec 1.9——复刻 task-loop to-tasks 形态）：
// SKILL.md 收尾模板动词 token ↔ create_spec 工具 schema 文本级对读（只锁 token 不锁文案）
// + 单次全批调用形态断言 + 禁散调 grep + 迁移技能注册面结构 pin（skills 目录文件清单）。
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createCreateSpecTool } from '../../plugins/spec/host/tools/create-spec.js'

const ROOT = join(import.meta.dirname, '..', '..')
const SKILLS_DIR = join(ROOT, 'plugins', 'spec', 'skills')
const doc = readFileSync(join(SKILLS_DIR, 'grilling', 'SKILL.md'), 'utf8')

/** 工具 schema 必填集单源（create_spec 工具定义直读——不手抄清单）。 */
const tool = createCreateSpecTool({
  specs: {} as Parameters<typeof createCreateSpecTool>[0]['specs'],
})
const REQUIRED_PARAMS =
  (tool.parameters as { required?: readonly string[] }).required ?? []
/** 编译后参数 schema 的消费视图（官方 ToolDefinition.parameters 为宽 Record——逐键具名取型） */
const paramsProperties = tool.parameters as {
  properties: Record<string, { description?: string }>
}

describe('grilling SKILL.md 快照契约', () => {
  it('skill id = 目录名 grilling（官方 skill 面目录约定：frontmatter name 与目录名一致）', () => {
    expect(doc).toMatch(/^---\nname: grilling\n/)
    expect(doc).toMatch(/^description: /m)
  })

  it('收尾注册动词改指 create_spec（旧 proposal 域动词 token 零残留——只锁 token 不锁文案）', () => {
    expect(tool.name).toBe('create_spec')
    expect(doc).toContain('create_spec')
    expect(doc).not.toContain('createProposal')
  })

  it('收尾模板与 create_spec 工具 schema 必填参数逐项对读一致（模板覆盖每个必填参数 token）', () => {
    expect(REQUIRED_PARAMS).toEqual(['slug', 'title', 'goals'])
    for (const param of REQUIRED_PARAMS) {
      expect(doc).toContain(param)
    }
  })

  it('可选参数 token 在位（tiers / goals[].acs / doc_content——agent 面参数覆盖；doc_path 不在位）', () => {
    for (const param of ['tiers', 'acs', 'doc_content']) {
      expect(doc).toContain(param)
    }
    expect(doc).not.toContain('doc_path')
  })

  it('不含文档落点与注册路径描述，指向 Spec 状态段注入的成文位置', () => {
    expect(doc).not.toContain('.forge/specs')
    expect(doc).not.toContain('forge:pipeline')
    expect(doc).not.toContain('{{')
    expect(doc).toContain('Spec 状态段注入的「成文位置」「slug 取值」为准')
  })

  it('tiers 封闭词表 = 六值（工具描述与总纲同源，含义三要素随 specTiersDescription 派生）', async () => {
    const { SPEC_TIERS } = await import(
      '../../plugins/spec/host/domain/specs/service.js'
    )
    const tiers = paramsProperties.properties['tiers']!
    for (const tier of SPEC_TIERS) {
      expect(tiers.description).toContain(tier)
    }
    expect(tiers.description).toContain('原型走查')
    expect(doc).not.toContain('ui | api | pure-logic | docs')
  })

  it('章节契约不复述在技能里——指向 Spec 状态段成文规则（契约单源在 draft 阶段规则）', () => {
    expect(doc).toContain(
      '章节与成文门槛（缺一不成文的清单）见 Spec 状态段成文规则',
    )
    expect(doc).not.toContain('ui = 原型走查')
  })

  it('tiers 含义单源：协作总纲与 create_spec / update_spec 的 tiers 描述同源 specTiersDescription', async () => {
    const { createUpdateSpecTool } = await import(
      '../../plugins/spec/host/tools/update-spec.js'
    )
    const { specTiersDescription } = await import(
      '../../plugins/spec/host/domain/specs/service.js'
    )
    const { renderSpecCollabSection } = await import(
      '../../plugins/spec/host/collab/sections.js'
    )
    const create = paramsProperties.properties['tiers']!
    const update = createUpdateSpecTool({
      verbs: {} as Parameters<typeof createUpdateSpecTool>[0]['verbs'],
    })
    const updateTiers = (update.parameters as typeof paramsProperties)
      .properties['tiers']!
    expect(renderSpecCollabSection({ active: true, slug: null })).toContain(
      specTiersDescription(),
    )
    for (const description of [create.description, updateTiers.description]) {
      expect(description).toContain(specTiersDescription())
    }
  })

  it('成文门槛清单在 draft 阶段规则：五章 token 逐项在位', async () => {
    const { renderSpecStageSection } = await import(
      '../../plugins/spec/host/collab/sections.js'
    )
    const text = renderSpecStageSection(
      { active: true, slug: 'spec-review' },
      {
        specStatus: 'draft',
        milestone: null,
        enteredAt: '2026-11-20T09:30:00.000Z',
      },
    )
    expect(text).toContain('缺一不成文')
    for (const token of [
      '用户旅程',
      '方案',
      '改动范围',
      'tiers 交付档位',
      'Goals 与 AC 全集',
      '不分散补写',
    ]) {
      expect(text, token).toContain(token)
    }
  })

  it('单次全批调用形态断言（模板 = 单次 create_spec({ slug, title, tiers, goals: [...] })）', () => {
    expect(doc).toContain('create_spec({')
    expect(doc).toContain('goals: [')
  })
})

describe('迁移技能注册面结构 pin（skills 目录文件清单）', () => {
  it('spec 包 skills 目录 = 迁移清单四技能，逐一 SKILL.md 在场且 frontmatter name 与目录名一致', () => {
    const expected = ['fix-bug', 'grilling', 'investigate-bug', 'to-design']
    expect(readdirSync(SKILLS_DIR).sort()).toEqual([...expected].sort())
    for (const name of expected) {
      const skill = readFileSync(join(SKILLS_DIR, name, 'SKILL.md'), 'utf8')
      expect(skill).toMatch(new RegExp(`^---\\nname: ${name}\n`))
      expect(skill).toMatch(/^description: /m)
    }
  })

  it('fix-bug / investigate-bug 逐字迁入（台账两阶段 + 原子提交关键 token 与源一致）', () => {
    const fixBug = readFileSync(join(SKILLS_DIR, 'fix-bug', 'SKILL.md'), 'utf8')
    expect(fixBug).toContain('recordBug')
    expect(fixBug).toContain('resolveBug')
    expect(fixBug).toContain('原子提交')
    const investigate = readFileSync(
      join(SKILLS_DIR, 'investigate-bug', 'SKILL.md'),
      'utf8',
    )
    expect(investigate).toContain('bug-investigator')
    expect(investigate).toContain('落卷')
  })
})
