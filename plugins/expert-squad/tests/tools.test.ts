// 管理 tool 面测试（tech-design §7 tool 面 / AC）：定义面经官方
// @deepseek-ai/dsh-tools 校验器（assertObjectJsonSchema / assertSupportedJsonSchema，
// bug-tools.schema.test.ts 同法），加行为面（recruit/update 写路径经 frontmatter
// 校验 fail-loud、启停工作区隔离语义经真 ExpertsRegistry + 临时目录）。

import {
  mkdirSync,
  rmSync,
  existsSync,
  writeFileSync,
  readFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  ToolArgsError,
  assertObjectJsonSchema,
  assertSupportedJsonSchema,
} from '@deepseek-ai/dsh-tools'
import {
  EXPERT_TOOLS,
  ExpertToolError,
  createExpertTools,
  createKnownToolsProbe,
  registerExpertTools,
  type AgentPresetsFace,
  type ExpertToolDefinition,
  type SkillsListFace,
} from '../host/tools.js'
import type { SkillViewOptions } from '@deepseek-ai/dsh-skill'
import {
  EXCLUDED_EXPERT_TOOL_NAMES,
  EXPERT_BUILTIN_QUERY_TOOLS,
} from '@dsh-forge/lib-api/expert-squad'
import { ExpertsRegistry } from '../host/registry.js'

/** 缺省 skills 取数面（deps.skills 类型必填后的中性替身——本用例不触达该依赖位）。 */
const ABSENT_SKILLS = () => ({ list: async () => [] }) as SkillsListFace
/** 缺省 agentPresets 取数面（deps.agentPresets 类型必填后的中性替身——本用例不触达该依赖位）。 */
const ABSENT_PRESETS = () =>
  ({
    list: async () => [],
    acquireScope: async (): Promise<never> => {
      throw new Error('agentPresets scope not exercised in this test')
    },
  }) as AgentPresetsFace

// ---------------------------------------------------------------------------
// 官方注册面契约（dsh-tools assertObjectJsonSchema / assertSupportedJsonSchema）
// ---------------------------------------------------------------------------

/** 方言钉遍历：顶层（根及其 oneOf 分支）additionalProperties 必须 === false；更深层 object 节点必须 === true。 */
function pinDialect(schema: unknown, path: string, topLevel = true): void {
  if (Array.isArray(schema)) {
    schema.forEach((branch, i) => pinDialect(branch, `${path}[${i}]`, topLevel))
    return
  }
  const node = schema as {
    type?: string
    additionalProperties?: unknown
    properties?: Record<string, unknown>
    items?: unknown
    oneOf?: unknown[]
  }
  if (node.oneOf !== undefined) {
    node.oneOf.forEach((branch, i) =>
      pinDialect(branch, `${path}.oneOf[${i}]`, topLevel),
    )
    return
  }
  if (node.type !== 'object') return
  expect(
    node.additionalProperties,
    `${path} ${topLevel ? '顶层' : '嵌套'}必须 additionalProperties:${topLevel ? 'false' : 'true'}`,
  ).toBe(topLevel ? false : true)
  for (const [key, child] of Object.entries(node.properties ?? {}))
    pinDialect(child, `${path}.properties.${key}`, false)
  if (node.items !== undefined) pinDialect(node.items, `${path}.items`, false)
}

// ---------------------------------------------------------------------------
// 夹具：临时 user root + 真 ExpertsRegistry
// ---------------------------------------------------------------------------

let dir: string
let userRoot: string
let registry: ExpertsRegistry

beforeEach(() => {
  dir = join(tmpdir(), `expert-squad-tools-${Date.now()}-${Math.random()}`)
  userRoot = join(dir, 'experts-user')
  mkdirSync(userRoot, { recursive: true })
  registry = new ExpertsRegistry({
    roots: () => [{ origin: 'user', dir: userRoot }],
    workspace: dir,
  })
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

async function refresh(): Promise<void> {
  await registry.refresh()
}

function makeTools(): Record<string, ExpertToolDefinition> {
  const tools = createExpertTools({
    skills: ABSENT_SKILLS,
    agentPresets: ABSENT_PRESETS,
    registry,
    userRoot: () => userRoot,
  })
  return Object.fromEntries(tools.map((t) => [t.name, t]))
}

/** 具名工具守卫收窄（替代非空断言 !——守卫失败即测试失败） */
function toolOf(
  tools: Record<string, ExpertToolDefinition>,
  name: string,
): ExpertToolDefinition {
  const t = tools[name]
  if (t === undefined) throw new Error(`expected tool registered: ${name}`)
  return t
}

const RECRUIT_ARGS = {
  name: 'code-reviewer',
  title: '资深评审',
  description: 'Runs code review on diffs and files.',
  tools: ['read', 'grep'],
  skills: ['review'],
  target: 'user',
  personaMd: '## 职责\nreview code\n',
}

// ---------------------------------------------------------------------------

describe('官方注册面契约：8 员工具定义可被 ctx.tools.register 接受', () => {
  it('8 工具注册名齐', () => {
    const registered: ExpertToolDefinition[] = []
    expect(() =>
      registerExpertTools(
        {
          register: (d) => {
            registered.push(d)
            return () => undefined
          },
        },
        {
          skills: ABSENT_SKILLS,
          agentPresets: ABSENT_PRESETS,
          registry,
          userRoot: () => userRoot,
        },
      ),
    ).not.toThrow()
    expect(registered.map((d) => d.name).sort()).toEqual(
      [...EXPERT_TOOLS].sort(),
    )
    expect([...EXPERT_TOOLS].sort()).toEqual([
      'disable_expert',
      'enable_expert',
      'list_experts',
      'list_skills',
      'list_tools',
      'recruit_expert',
      'rename_expert',
      'update_expert',
    ])
  })

  for (const name of EXPERT_TOOLS) {
    describe(name, () => {
      const tool = toolOf(makeTools(), name)

      it('parameters 过官方 assertObjectJsonSchema', () => {
        expect(() => assertObjectJsonSchema(tool.parameters)).not.toThrow()
      })

      it('output.schema 过官方 assertSupportedJsonSchema', () => {
        expect(() =>
          assertSupportedJsonSchema(tool.output.schema),
        ).not.toThrow()
      })

      it('方言钉：顶层 additionalProperties:false、嵌套 object additionalProperties:true', () => {
        assertSupportedJsonSchema(tool.output.schema)
        pinDialect(tool.output.schema, '$')
      })

      it('失败支钉：output.schema 只有成功支（不含失败 DTO 分支）', () => {
        const schema = tool.output.schema as { oneOf?: unknown[] }
        expect(schema.oneOf).toBeUndefined()
      })
    })
  }

  it('每工具 render 是纯投影：返回 text 内容块', async () => {
    await refresh()
    for (const def of Object.values(makeTools())) {
      expect(typeof def.output.render).toBe('function')
      let sample: Parameters<ExpertToolDefinition['output']['render']>[1]
      if (def.name === 'list_experts') {
        sample = { experts: [] }
      } else if (def.name === 'list_tools') {
        sample = { tools: [] }
      } else if (def.name === 'list_skills') {
        sample = { skills: [] }
      } else if (def.name === 'rename_expert') {
        sample = { name: 'x', path: 'p' }
      } else {
        sample = { name: 'x', path: 'p', enabled: true }
      }
      const blocks = def.output.render({}, sample)
      expect(Array.isArray(blocks)).toBe(true)
      expect(blocks.length).toBeGreaterThan(0)
      const first = blocks[0] as { type: string; text: string }
      expect(first.type).toBe('text')
      expect(typeof first.text).toBe('string')
    }
  })
})

describe('recruit_expert — 写路径经 frontmatter 校验', () => {
  it('合法建档：写盘 + 刷新后 list 可见', async () => {
    await refresh()
    const tools = makeTools()
    const result = (await toolOf(tools, 'recruit_expert').execute(
      RECRUIT_ARGS,
    )) as {
      name: string
      path: string
    }
    expect(result.name).toBe('code-reviewer')
    const file = join(userRoot, 'code-reviewer.md')
    expect(existsSync(file)).toBe(true)
    await refresh()
    expect(
      registry.list({ includeDisabled: true }).map((e) => e.name),
    ).toContain('code-reviewer')
    expect(registry.get('code-reviewer').title).toBe('资深评审')
  })

  it('撞名（同名档案已存在）→ fail-loud', async () => {
    await refresh()
    const tools = makeTools()
    await toolOf(tools, 'recruit_expert').execute(RECRUIT_ARGS)
    await expect(
      toolOf(tools, 'recruit_expert').execute(RECRUIT_ARGS),
    ).rejects.toThrow(/already exists/)
  })

  it('人设含裸 {{ → 校验拒绝', async () => {
    await refresh()
    const tools = makeTools()
    await expect(
      toolOf(tools, 'recruit_expert').execute({
        ...RECRUIT_ARGS,
        name: 'bad-one',
        personaMd: 'use {{user}} here',
      }),
    ).rejects.toThrow()
    expect(existsSync(join(userRoot, 'bad-one.md'))).toBe(false)
  })

  it('非法键名（非英文键）→ 执行点正则闸 fail-loud（ExpertToolError——方言字符串无 pattern）', async () => {
    await refresh()
    const tools = makeTools()
    await expect(
      toolOf(tools, 'recruit_expert').execute({
        ...RECRUIT_ARGS,
        name: 'bad name!',
      }),
    ).rejects.toThrow(ExpertToolError)
    expect(existsSync(join(userRoot, 'bad name!.md'))).toBe(false)
  })

  // 方言外约束在执行点（spec §2.3）：空 personaMd / 空 tools 数组形状过官方前置校验，
  // 由执行体校验拒收（ExpertToolError）。
  it('personaMd 空串 → 执行点拒收（ExpertToolError，不落盘）', async () => {
    await refresh()
    const tools = makeTools()
    await expect(
      toolOf(tools, 'recruit_expert').execute({
        ...RECRUIT_ARGS,
        personaMd: '',
      }),
    ).rejects.toThrow(ExpertToolError)
    expect(existsSync(join(userRoot, 'code-reviewer.md'))).toBe(false)
  })

  it('tools 少于 1 项 → 执行点拒收（ExpertToolError，不落盘）', async () => {
    await refresh()
    const tools = makeTools()
    await expect(
      toolOf(tools, 'recruit_expert').execute({ ...RECRUIT_ARGS, tools: [] }),
    ).rejects.toThrow(ExpertToolError)
    expect(existsSync(join(userRoot, 'code-reviewer.md'))).toBe(false)
  })

  // 归属层询问裁决（用户 2026-10-31）：target 必填——缺席 = 参数错误（逼迫调用方先问用户）
  // defineTool 前置校验（官方）：形状违规抛 ToolArgsError，执行体不触达。
  it('target 缺席 → ToolArgsError（defineTool 前置校验，执行体未触达）', async () => {
    await refresh()
    const tools = makeTools()
    const { target: _omit, ...noTarget } = RECRUIT_ARGS
    await expect(
      toolOf(tools, 'recruit_expert').execute(noTarget),
    ).rejects.toThrow(ToolArgsError)
    expect(existsSync(join(userRoot, 'code-reviewer.md'))).toBe(false)
  })

  it('target=project：写入 projectRoot 目录（非 user 根）', async () => {
    await refresh()
    const projectDir = join(dir, 'experts-project')
    mkdirSync(projectDir, { recursive: true })
    const tools = Object.fromEntries(
      createExpertTools({
        skills: ABSENT_SKILLS,
        agentPresets: ABSENT_PRESETS,
        registry,
        userRoot: () => userRoot,
        projectRoot: () => projectDir,
      }).map((t) => [t.name, t]),
    )
    const result = (await toolOf(tools, 'recruit_expert').execute({
      ...RECRUIT_ARGS,
      target: 'project',
    })) as {
      path: string
    }
    expect(result.path.startsWith(projectDir)).toBe(true)
    expect(existsSync(join(projectDir, 'code-reviewer.md'))).toBe(true)
    expect(existsSync(join(userRoot, 'code-reviewer.md'))).toBe(false)
  })

  it('目录不存在时首次 recruit（target=user）按需创建目录并落盘成功', async () => {
    await refresh()
    rmSync(userRoot, { recursive: true, force: true }) // 模拟 {forge.home}\experts 不在盘
    const tools = makeTools()
    const result = (await toolOf(tools, 'recruit_expert').execute(
      RECRUIT_ARGS,
    )) as {
      path: string
    }
    expect(result.path).toBe(join(userRoot, 'code-reviewer.md'))
    expect(existsSync(join(userRoot, 'code-reviewer.md'))).toBe(true)
  })

  it('目录不存在时首次 recruit（target=project）按需创建目录并落盘成功', async () => {
    await refresh()
    const projectDir = join(dir, 'experts-project-absent')
    const tools = Object.fromEntries(
      createExpertTools({
        skills: ABSENT_SKILLS,
        agentPresets: ABSENT_PRESETS,
        registry,
        userRoot: () => userRoot,
        projectRoot: () => projectDir,
      }).map((t) => [t.name, t]),
    )
    const result = (await toolOf(tools, 'recruit_expert').execute({
      ...RECRUIT_ARGS,
      target: 'project',
    })) as {
      path: string
    }
    expect(result.path).toBe(join(projectDir, 'code-reviewer.md'))
    expect(existsSync(join(projectDir, 'code-reviewer.md'))).toBe(true)
  })

  it('target=project 但宿主 cwd 非项目根（projectRoot=null）→ fail-loud 引导回落 user', async () => {
    await refresh()
    const tools = Object.fromEntries(
      createExpertTools({
        skills: ABSENT_SKILLS,
        agentPresets: ABSENT_PRESETS,
        registry,
        userRoot: () => userRoot,
        projectRoot: () => null,
      }).map((t) => [t.name, t]),
    )
    await expect(
      toolOf(tools, 'recruit_expert').execute({
        ...RECRUIT_ARGS,
        target: 'project',
      }),
    ).rejects.toThrow(/project layer unavailable/)
    expect(existsSync(join(userRoot, 'code-reviewer.md'))).toBe(false)
  })
})

// 工具级 description 双层口径（T4：描述须与 target 参数 user/project 双层语义一致，
// 包内断言防 plugin-forge 跨包测试依赖——圆桌 m5）
describe('recruit_expert — 工具级 description 双层口径', () => {
  it('描述为 target 双层口径（layer chosen by target），不再声称恒写 user root', () => {
    const desc = toolOf(makeTools(), 'recruit_expert').description
    expect(desc).toContain(
      'writes a validated expert .md archive into the layer chosen by target (user or project)',
    )
    expect(desc).not.toContain('into the user experts root')
  })

  it('描述含 rename_expert 迁移出路提示（key immutable + separate migration path）', () => {
    const desc = toolOf(makeTools(), 'recruit_expert').description
    expect(desc).toContain('immutable after creation')
    expect(desc).toContain('rename_expert offers a separate migration path')
  })
})

describe('recruit_expert — 档案书写体系纪律（参数 description 承载：2026-11-15 裁决四维归档案写径）', () => {
  it('description 参数要求双句口径（做什么 + 不做什么，场景唯一命中）', () => {
    const params = toolOf(makeTools(), 'recruit_expert').parameters as {
      properties: Record<string, { description?: string }>
    }
    const desc = params.properties.description?.description ?? ''
    expect(desc).toContain('what it does NOT do')
    expect(desc).toContain('exactly one expert')
  })

  it('personaMd 参数承载体系完整性纪律（职责互斥/档案自含/口径一致）', () => {
    const params = toolOf(makeTools(), 'recruit_expert').parameters as {
      properties: Record<string, { description?: string }>
    }
    const desc = params.properties.personaMd?.description ?? ''
    expect(desc).toContain('mutually exclusive')
    expect(desc).toContain('self-contained')
    expect(desc).toContain('consistent')
  })
})

describe('update_expert — name 建档后不可改 + 不存在键 fail-loud', () => {
  beforeEach(async () => {
    await refresh()
    await toolOf(makeTools(), 'recruit_expert').execute(RECRUIT_ARGS)
    await refresh()
  })

  it('改 title/description：校验通过并写盘', async () => {
    const tools = makeTools()
    const result = (await toolOf(tools, 'update_expert').execute({
      ...RECRUIT_ARGS,
      title: '首席评审',
    })) as { name: string }
    expect(result.name).toBe('code-reviewer')
    await refresh()
    expect(registry.get('code-reviewer').title).toBe('首席评审')
  })

  it('改 name（指向不存在的新键）→ fail-loud（name 建档后不可改，改键即找不到档案）', async () => {
    const tools = makeTools()
    await expect(
      toolOf(tools, 'update_expert').execute({
        ...RECRUIT_ARGS,
        name: 'renamed',
      }),
    ).rejects.toThrow(/not found/)
  })

  it('不存在的键 → fail-loud', async () => {
    const tools = makeTools()
    await expect(
      toolOf(tools, 'update_expert').execute({
        ...RECRUIT_ARGS,
        name: 'ghost',
        title: 'x',
        description: 'y',
        tools: ['read'],
        personaMd: 'p',
      }),
    ).rejects.toThrow(/not found/)
  })

  // defineTool 前置校验（官方）：形状违规抛 ToolArgsError，执行体不触达。
  it('缺必填键（title 缺席）→ ToolArgsError（defineTool 前置校验，执行体未触达）', async () => {
    const tools = makeTools()
    const { title: _omit, ...noTitle } = RECRUIT_ARGS
    await expect(
      toolOf(tools, 'update_expert').execute(noTitle),
    ).rejects.toThrow(ToolArgsError)
  })

  // 方言外约束在执行点（spec §2.3）：作者方言字符串无 minLength，空串过前置校验，
  // 由执行体拒收（ExpertToolError）。
  it('name 空串 → 执行点拒收（ExpertToolError）', async () => {
    const tools = makeTools()
    await expect(
      toolOf(tools, 'update_expert').execute({ ...RECRUIT_ARGS, name: '' }),
    ).rejects.toThrow(ExpertToolError)
  })
})

describe('rename_expert — 同层原子迁移', () => {
  beforeEach(async () => {
    await refresh()
    await toolOf(makeTools(), 'recruit_expert').execute(RECRUIT_ARGS)
    await refresh()
  })

  it('成功迁移：旧键文件消失、新键文件在场，frontmatter 字段原样继承且 name 同步新键', async () => {
    const tools = makeTools()
    const result = (await toolOf(tools, 'rename_expert').execute({
      from: 'code-reviewer',
      to: 'diff-keeper',
    })) as {
      name: string
      path: string
    }
    expect(result.name).toBe('diff-keeper')
    expect(result.path).toBe(join(userRoot, 'diff-keeper.md'))
    expect(existsSync(join(userRoot, 'code-reviewer.md'))).toBe(false)
    expect(existsSync(join(userRoot, 'diff-keeper.md'))).toBe(true)
    // registry 已 refresh：list 面新键可见、旧键消失（所见即所得）
    expect(
      registry.list({ includeDisabled: true }).map((e) => e.name),
    ).toContain('diff-keeper')
    expect(
      registry.list({ includeDisabled: true }).map((e) => e.name),
    ).not.toContain('code-reviewer')
    // 字段原样继承 + name 同步
    const fresh = registry.get('diff-keeper')
    expect(fresh.title).toBe('资深评审')
    expect(fresh.description).toBe('Runs code review on diffs and files.')
    expect(fresh.tools).toEqual(['read', 'grep', ...EXPERT_BUILTIN_QUERY_TOOLS])
    expect(fresh.skills).toEqual(['review'])
    expect(fresh.personaMd).toContain('review code')
  })

  it('撞名（新键已有档案）→ fail-loud 且不留半迁移产物', async () => {
    const tools = makeTools()
    await toolOf(tools, 'recruit_expert').execute({
      ...RECRUIT_ARGS,
      name: 'diff-keeper',
      title: '占位',
    })
    await expect(
      toolOf(tools, 'rename_expert').execute({
        from: 'code-reviewer',
        to: 'diff-keeper',
      }),
    ).rejects.toThrow(/already exists/)
    expect(existsSync(join(userRoot, 'code-reviewer.md'))).toBe(true)
  })

  // 方言外约束在执行点（spec §2.3）：作者方言字符串无 pattern，EXPERT_KEY 正则
  // 闸在执行体前置（写盘前）——正则失败仍是业务失败（ExpertToolError）。
  it('新键非法（EXPERT_KEY 正则）→ 执行点正则闸 fail-loud（ExpertToolError）', async () => {
    const tools = makeTools()
    await expect(
      toolOf(tools, 'rename_expert').execute({
        from: 'code-reviewer',
        to: 'Bad Key!',
      }),
    ).rejects.toThrow(ExpertToolError)
    expect(existsSync(join(userRoot, 'code-reviewer.md'))).toBe(true)
  })

  it('旧键非法（EXPERT_KEY 正则）→ 执行点正则闸 fail-loud（ExpertToolError）', async () => {
    const tools = makeTools()
    await expect(
      toolOf(tools, 'rename_expert').execute({
        from: 'Bad Key!',
        to: 'diff-keeper',
      }),
    ).rejects.toThrow(ExpertToolError)
    expect(existsSync(join(userRoot, 'diff-keeper.md'))).toBe(false)
  })

  // to 空串不能走错分支：existsSync(join(dir, ".md")) 会误判目录存在 → 撞名分支。
  it('to 空串 → 执行点拒收（ExpertToolError，不走撞名分支）', async () => {
    const tools = makeTools()
    await expect(
      toolOf(tools, 'rename_expert').execute({ from: 'code-reviewer', to: '' }),
    ).rejects.toThrow(ExpertToolError)
    expect(existsSync(join(userRoot, 'code-reviewer.md'))).toBe(true)
  })

  it('缺必填键（to 缺席）→ ToolArgsError（defineTool 前置校验，执行体未触达）', async () => {
    const tools = makeTools()
    await expect(
      toolOf(tools, 'rename_expert').execute({ from: 'code-reviewer' }),
    ).rejects.toThrow(ToolArgsError)
    expect(existsSync(join(userRoot, 'code-reviewer.md'))).toBe(true)
  })

  it('旧键不存在 → fail-loud 且无新文件', async () => {
    const tools = makeTools()
    await expect(
      toolOf(tools, 'rename_expert').execute({ from: 'ghost', to: 'phantom' }),
    ).rejects.toThrow(/not found/)
    expect(existsSync(join(userRoot, 'phantom.md'))).toBe(false)
  })

  // bug 0a295590：plugin 层走真遮蔽迁移——plugin 原档案为内容源、新键写 user 层、
  // 内置只读文件零触碰（对齐面板 update 来源保持裁决：plugin 层回落 user 层覆写）。
  it('plugin 层：新键落 user 层、plugin 原文件未动、刷新后新键遮蔽生效', async () => {
    const pluginDir = join(dir, 'experts-plugin')
    mkdirSync(pluginDir, { recursive: true })
    // 清除 beforeEach 铺的 user 层同名档案——保证该键唯一定位 plugin 层
    rmSync(join(userRoot, 'code-reviewer.md'))
    const pluginFile = join(pluginDir, 'code-reviewer.md')
    writeFileSync(
      pluginFile,
      [
        '---',
        'name: code-reviewer',
        'title: "内置评审"',
        'description: "Built-in reviewer."',
        'tools:',
        '  - read',
        '---',
        '## 职责\nbuilt-in review\n',
      ].join('\n'),
      'utf8',
    )
    const layeredRegistry = new ExpertsRegistry({
      roots: () => [
        { origin: 'plugin', dir: pluginDir },
        { origin: 'user', dir: userRoot },
      ],
      workspace: dir,
    })
    await layeredRegistry.refresh()
    const tools = Object.fromEntries(
      createExpertTools({
        skills: ABSENT_SKILLS,
        agentPresets: ABSENT_PRESETS,
        registry: layeredRegistry,
        userRoot: () => userRoot,
      }).map((t) => [t.name, t]),
    )
    const result = (await toolOf(tools, 'rename_expert').execute({
      from: 'code-reviewer',
      to: 'diff-keeper',
    })) as {
      name: string
      path: string
    }
    // 新键落 user 层
    expect(result.path).toBe(join(userRoot, 'diff-keeper.md'))
    expect(existsSync(join(userRoot, 'diff-keeper.md'))).toBe(true)
    // plugin 层只读原文件零触碰
    expect(existsSync(pluginFile)).toBe(true)
    expect(readFileSync(pluginFile, 'utf8')).toContain('name: code-reviewer')
    // 字段继承 + name 同步新键
    expect(readFileSync(join(userRoot, 'diff-keeper.md'), 'utf8')).toContain(
      'name: diff-keeper',
    )
    expect(readFileSync(join(userRoot, 'diff-keeper.md'), 'utf8')).toContain(
      'built-in review',
    )
    // 刷新后新键在场（user 层遮蔽落点生效）；plugin 旧键文件未删、仍在其层在场（遮蔽语义零删除）
    await layeredRegistry.refresh()
    const listed = layeredRegistry.list({ includeDisabled: true })
    expect(listed.find((e) => e.name === 'diff-keeper')?.origin).toBe('user')
    expect(listed.find((e) => e.name === 'code-reviewer')?.origin).toBe(
      'plugin',
    )
    rmSync(pluginDir, { recursive: true, force: true })
  })

  it('迁移恒在原归属层内：project 层档案迁入 projectRoot 落点（不落 user 层）', async () => {
    const projectDir = join(dir, 'experts-project')
    mkdirSync(projectDir, { recursive: true })
    const layeredRegistry = new ExpertsRegistry({
      roots: () => [
        { origin: 'project', dir: projectDir },
        { origin: 'user', dir: userRoot },
      ],
      workspace: dir,
    })
    await layeredRegistry.refresh()
    const tools = Object.fromEntries(
      createExpertTools({
        skills: ABSENT_SKILLS,
        agentPresets: ABSENT_PRESETS,
        registry: layeredRegistry,
        userRoot: () => userRoot,
        projectRoot: () => projectDir,
      }).map((t) => [t.name, t]),
    )
    await toolOf(tools, 'recruit_expert').execute({
      ...RECRUIT_ARGS,
      target: 'project',
    })
    await layeredRegistry.refresh()
    const result = (await toolOf(tools, 'rename_expert').execute({
      from: 'code-reviewer',
      to: 'diff-keeper',
    })) as {
      path: string
    }
    expect(result.path.startsWith(projectDir)).toBe(true)
    expect(existsSync(join(projectDir, 'code-reviewer.md'))).toBe(false)
    expect(existsSync(join(projectDir, 'diff-keeper.md'))).toBe(true)
    expect(existsSync(join(userRoot, 'diff-keeper.md'))).toBe(false)
    await layeredRegistry.refresh()
    const listed = layeredRegistry.list({ includeDisabled: true })
    expect(listed.find((e) => e.name === 'diff-keeper')?.origin).toBe('project')
  })
})

describe('enable_expert / disable_expert / list_experts', () => {
  beforeEach(async () => {
    await refresh()
    await toolOf(makeTools(), 'recruit_expert').execute(RECRUIT_ARGS)
    await refresh()
  })

  it('disable → list_experts 不含该项；enable 恢复可见（render 带 title+description）', async () => {
    const tools = makeTools()
    const listed0 = (await toolOf(tools, 'list_experts').execute({})) as {
      experts: { name: string; title: string; description: string }[]
    }
    expect(listed0.experts.find((e) => e.name === 'code-reviewer')).toBeTruthy()
    await toolOf(tools, 'disable_expert').execute({ name: 'code-reviewer' })
    expect(registry.list().map((e) => e.name)).not.toContain('code-reviewer')
    const listed = (await toolOf(tools, 'list_experts').execute({})) as {
      experts: { name: string }[]
    }
    expect(listed.experts.map((e) => e.name)).not.toContain('code-reviewer')
    await toolOf(tools, 'enable_expert').execute({ name: 'code-reviewer' })
    expect(registry.list().map((e) => e.name)).toContain('code-reviewer')
    // render 投影：一行一专家，name — title：description（人岗匹配零二次查询）
    const blocks = toolOf(tools, 'list_experts').output.render({}, listed0)
    const rendered = (blocks[0] as { text: string }).text
    expect(rendered).toContain('- code-reviewer — 资深评审：')
  })

  it('不存在键 disable/enable → fail-loud', async () => {
    const tools = makeTools()
    await expect(
      toolOf(tools, 'disable_expert').execute({ name: 'ghost' }),
    ).rejects.toThrow(/not found/)
    await expect(
      toolOf(tools, 'enable_expert').execute({ name: 'ghost' }),
    ).rejects.toThrow(/not found/)
  })

  // 方言外约束在执行点（spec §2.3）：作者方言字符串无 minLength，空串过前置校验，
  // 由执行体拒收（ExpertToolError）。
  it('name 空串 → 执行点拒收（ExpertToolError，enable/disable 同径）', async () => {
    const tools = makeTools()
    await expect(
      toolOf(tools, 'disable_expert').execute({ name: '' }),
    ).rejects.toThrow(ExpertToolError)
    await expect(
      toolOf(tools, 'enable_expert').execute({ name: '' }),
    ).rejects.toThrow(ExpertToolError)
    expect(
      registry.list({ includeDisabled: true }).map((e) => e.name),
    ).toContain('code-reviewer')
  })

  it('name 缺失 → ToolArgsError（defineTool 前置校验，执行体未触达）', async () => {
    const tools = makeTools()
    await expect(toolOf(tools, 'disable_expert').execute({})).rejects.toThrow(
      ToolArgsError,
    )
    await expect(toolOf(tools, 'enable_expert').execute({})).rejects.toThrow(
      ToolArgsError,
    )
  })
})

describe('list_tools / list_skills — 白名单键名取数面', () => {
  const SCHEMAS = [
    { name: 'recruit_expert', description: 'Recruit a new expert.' },
    { name: 'read', description: 'Read a file.' },
  ]

  it('list_tools 经注入 schemas face 现查返回 name+description（含 expert 管理工具自身）', async () => {
    let calls = 0
    const tools = Object.fromEntries(
      createExpertTools({
        skills: ABSENT_SKILLS,
        agentPresets: ABSENT_PRESETS,
        registry,
        userRoot: () => userRoot,
        toolsSchemas: () => {
          calls++
          return SCHEMAS
        },
      }).map((t) => [t.name, t]),
    )
    const result = (await toolOf(tools, 'list_tools').execute({})) as {
      tools: { name: string; description: string; source: string }[]
    }
    expect(result.tools).toEqual(
      SCHEMAS.map((s) => ({
        name: s.name,
        description: s.description,
        source: 'global',
      })),
    )
    // 每次调用现查（不 memoize）
    await toolOf(tools, 'list_tools').execute({})
    expect(calls).toBe(2)
    const rendered = (
      toolOf(tools, 'list_tools').output.render({}, result)[0] as {
        text: string
      }
    ).text
    expect(rendered).toContain('- recruit_expert — Recruit a new expert.')
  })

  it('list_tools 取数面缺席 → fail-soft {tools:[]} 且 render 注记', async () => {
    const tools = Object.fromEntries(
      createExpertTools({
        skills: ABSENT_SKILLS,
        agentPresets: ABSENT_PRESETS,
        registry,
        userRoot: () => userRoot,
        toolsSchemas: () => undefined,
      }).map((t) => [t.name, t]),
    )
    const result = (await toolOf(tools, 'list_tools').execute({})) as {
      tools: { name: string; description: string; source: string }[]
      note?: string
    }
    expect(result.tools).toEqual([])
    const rendered = (
      toolOf(tools, 'list_tools').output.render({}, result)[0] as {
        text: string
      }
    ).text
    expect(rendered).toContain('absent')
  })

  it('list_skills 在场：经 skills face list({cwd}) 求值（调用点现查）', async () => {
    const listed: { cwd: string }[] = []
    const face = {
      list: async (opts: SkillViewOptions) => {
        if (opts.cwd !== undefined) listed.push({ cwd: opts.cwd })
        return [{ name: 'review', description: 'Review skill.' }]
      },
    } as never
    const tools = Object.fromEntries(
      createExpertTools({
        agentPresets: ABSENT_PRESETS,
        registry,
        userRoot: () => userRoot,
        skills: () => face,
      }).map((t) => [t.name, t]),
    )
    const result = (await toolOf(tools, 'list_skills').execute({})) as {
      skills: { name: string; description: string }[]
    }
    expect(result.skills).toEqual([
      { name: 'review', description: 'Review skill.', source: 'global' },
    ])
    expect(listed).toEqual([{ cwd: process.cwd() }])
  })

  it('list_skills 调用异常 → fail-soft {skills:[]} 注记 unavailable', async () => {
    const tools = Object.fromEntries(
      createExpertTools({
        agentPresets: ABSENT_PRESETS,
        registry,
        userRoot: () => userRoot,
        skills: () => ({
          list: async () => {
            throw new Error('boom')
          },
        }),
      }).map((t) => [t.name, t]),
    )
    const result = (await toolOf(tools, 'list_skills').execute({})) as {
      skills: unknown[]
      note?: string
    }
    expect(result.skills).toEqual([])
    expect(result.note).toContain('unavailable')
  })
})

// ---------------------------------------------------------------------------
// list_tools / list_skills 全模式并集（bug 6337a936）：全局视图 + 逐 preset scope
// 视图并集去重；agentPresets 租约 try/finally dispose；缺席/形状不符降级注明。
// ---------------------------------------------------------------------------

/** agentPresets face 伪造（bug 66e1bd5d 同步官方租约形状：`{key} & AsyncDisposable`，
 *  仅 Symbol.asyncDispose、无 dispose()——记录租约 key 与 asyncDispose 释放次数）。 */
const keyOf = (id: string): object => ({ preset: id })
function makePresetFace(
  ids: string[],
  opts?: { releaseThrows?: (id: string) => boolean },
) {
  const events: { acquired: object[]; disposed: object[] } = {
    acquired: [],
    disposed: [],
  }
  const keys = Object.fromEntries(ids.map((id) => [id, keyOf(id)]))
  return {
    events,
    keys,
    face: {
      list: async () => ids.map((id) => ({ id })),
      acquireScope: async (id?: string) => {
        const presetId = id ?? 'default'
        const key = keys[presetId] ?? keyOf(presetId)
        events.acquired.push(key)
        return {
          key,
          [Symbol.asyncDispose]: async () => {
            if (opts?.releaseThrows?.(presetId) === true)
              throw new Error('release boom')
            events.disposed.push(key)
          },
        }
      },
    },
  }
}

describe('list_tools / list_skills — 全模式并集视图（bug 6337a936）', () => {
  it('list_tools 并集 = 全局视图 + 逐 preset scope 视图，按 name 去重（description 取先见者），租约用后 dispose', async () => {
    const presets = makePresetFace(['hr', 'dev'])
    const calls: (object | undefined)[] = []
    const tools = Object.fromEntries(
      createExpertTools({
        skills: ABSENT_SKILLS,
        registry,
        userRoot: () => userRoot,
        toolsSchemas: (scope?: object) => {
          calls.push(scope)
          if (scope === undefined)
            return [{ name: 'read', description: 'global read' }]
          if (scope === presets.keys.hr)
            return [
              { name: 'read', description: 'hr read' },
              { name: 'summon', description: 'hr summon' },
            ]
          return [{ name: 'shell', description: 'dev shell' }]
        },
        agentPresets: () => presets.face,
      }).map((t) => [t.name, t]),
    )
    const result = (await toolOf(tools, 'list_tools').execute({})) as {
      tools: { name: string; description: string }[]
      note?: string
    }
    // 并集去重：read 取全局（先见者）；hr 独有 summon、dev 独有 shell 均并入
    expect(result.tools).toEqual([
      { name: 'read', description: 'global read', source: 'global' },
      { name: 'summon', description: 'hr summon', source: 'hr' },
      { name: 'shell', description: 'dev shell', source: 'dev' },
    ])
    expect(result.note).toBeUndefined()
    // 每 preset 各取一次 scope 租约（schemas 携 scope key 现查）
    expect(calls).toEqual([undefined, presets.keys.hr, presets.keys.dev])
    // 租约用后 dispose（try/finally）
    expect(presets.events.disposed).toEqual([presets.keys.hr, presets.keys.dev])
  })

  it('list_tools：scope 视图读取抛错不外溢，租约仍 dispose，结果降级为已得并集 + note', async () => {
    const presets = makePresetFace(['broken'])
    const tools = Object.fromEntries(
      createExpertTools({
        skills: ABSENT_SKILLS,
        registry,
        userRoot: () => userRoot,
        toolsSchemas: (scope?: object) => {
          if (scope !== undefined) throw new Error('boom')
          return [{ name: 'read', description: 'global read' }]
        },
        agentPresets: () => presets.face,
      }).map((t) => [t.name, t]),
    )
    const result = (await toolOf(tools, 'list_tools').execute({})) as {
      tools: { name: string }[]
      note?: string
    }
    expect(result.tools).toEqual([
      { name: 'read', description: 'global read', source: 'global' },
    ])
    expect(result.note).toContain('broken')
    expect(presets.events.disposed).toEqual([presets.keys.broken])
  })

  it('list_skills 并集 = 全局层 + 逐 preset scope 层（skills.list 携 cwd+scope），租约用后 dispose', async () => {
    const presets = makePresetFace(['hr'])
    const calls: { cwd: string; scope?: object }[] = []
    const tools = Object.fromEntries(
      createExpertTools({
        registry,
        userRoot: () => userRoot,
        skills: () =>
          ({
            list: async (opts: SkillViewOptions) => {
              if (opts.cwd !== undefined)
                calls.push({
                  cwd: opts.cwd,
                  ...(opts.scope !== undefined ? { scope: opts.scope } : {}),
                })
              if (opts.scope === undefined)
                return [{ name: 'review', description: 'global review' }]
              return [
                { name: 'review', description: 'hr review' },
                { name: 'roundtable', description: 'hr roundtable' },
              ]
            },
          }) as never,
        agentPresets: () => presets.face,
      }).map((t) => [t.name, t]),
    )
    const result = (await toolOf(tools, 'list_skills').execute({})) as {
      skills: { name: string; description: string }[]
      note?: string
    }
    expect(result.skills).toEqual([
      { name: 'review', description: 'global review', source: 'global' },
      { name: 'roundtable', description: 'hr roundtable', source: 'hr' },
    ])
    expect(result.note).toBeUndefined()
    expect(calls).toEqual([
      { cwd: process.cwd() },
      { cwd: process.cwd(), scope: presets.keys.hr },
    ])
    expect(presets.events.disposed).toEqual([presets.keys.hr])
  })

  it('agentPresets 形状不符（list/acquireScope 非函数）→ 同缺席降级', async () => {
    const tools = Object.fromEntries(
      createExpertTools({
        skills: ABSENT_SKILLS,
        registry,
        userRoot: () => userRoot,
        toolsSchemas: () => [{ name: 'read', description: 'global read' }],
        agentPresets: () =>
          ({ list: 'not-a-function', acquireScope: () => {} }) as never,
      }).map((t) => [t.name, t]),
    )
    const result = (await toolOf(tools, 'list_tools').execute({})) as {
      tools: { name: string; description?: string }[]
      note?: string
    }
    expect(result.tools).toEqual([
      { name: 'read', description: 'global read', source: 'global' },
    ])
    expect(result.note).toContain('agentPresets')
  })

  it('bug 66e1bd5d: asyncDispose 抛错不影响并集——释放失败记 note，不外溢不掩盖取数结果', async () => {
    const presets = makePresetFace(['hr', 'dev'], {
      releaseThrows: (id) => id === 'hr',
    })
    const tools = Object.fromEntries(
      createExpertTools({
        skills: ABSENT_SKILLS,
        registry,
        userRoot: () => userRoot,
        toolsSchemas: (scope?: object) => {
          if (scope === undefined)
            return [{ name: 'read', description: 'global read' }]
          if (scope === presets.keys.hr)
            return [{ name: 'summon', description: 'hr summon' }]
          return [{ name: 'shell', description: 'dev shell' }]
        },
        agentPresets: () => presets.face,
      }).map((t) => [t.name, t]),
    )
    const result = (await toolOf(tools, 'list_tools').execute({})) as {
      tools: { name: string; description: string }[]
      note?: string
    }
    // hr 释放抛错不影响其取数结果——并集完整
    expect(result.tools).toEqual([
      { name: 'read', description: 'global read', source: 'global' },
      { name: 'summon', description: 'hr summon', source: 'hr' },
      { name: 'shell', description: 'dev shell', source: 'dev' },
    ])
    // 释放失败记 note（点名 hr），dev 正常释放不记
    expect(result.note).toContain('release failed')
    expect(result.note).toContain('hr')
    expect(presets.events.disposed).toEqual([presets.keys.dev])
  })
  it("并集条目透出条目级来源（bug c19eb719）：global 层 = 'global'、preset 层 = preset id；同名先见者保留来源", async () => {
    const presets = makePresetFace(['hr', 'dev'])
    const tools = Object.fromEntries(
      createExpertTools({
        skills: ABSENT_SKILLS,
        registry,
        userRoot: () => userRoot,
        toolsSchemas: (scope?: object) =>
          scope === undefined
            ? [{ name: 'read' }]
            : scope === presets.keys.hr
              ? [{ name: 'read' }, { name: 'summon' }]
              : [{ name: 'shell' }, { name: 'read' }],
        agentPresets: () => presets.face,
      }).map((t) => [t.name, t]),
    )
    const result = (await toolOf(tools, 'list_tools').execute({})) as {
      tools: { name: string; source: string }[]
    }
    expect(result.tools).toEqual([
      { name: 'read', description: '', source: 'global' }, // 同名先见者（global）保留来源
      { name: 'summon', description: '', source: 'hr' },
      { name: 'shell', description: '', source: 'dev' },
    ])
  })

  it('EXCLUDED_EXPERT_TOOL_NAMES 排除集（bug c19eb719 最终口径）：7 枚管理/取数工具；list_experts/delegate_expert 保留', () => {
    expect([...EXCLUDED_EXPERT_TOOL_NAMES].sort()).toEqual([
      'disable_expert',
      'enable_expert',
      'list_skills',
      'list_tools',
      'recruit_expert',
      'rename_expert',
      'update_expert',
    ])
    expect(EXCLUDED_EXPERT_TOOL_NAMES).not.toContain('list_experts')
    expect(EXCLUDED_EXPERT_TOOL_NAMES).not.toContain('delegate_expert')
  })
})

// ---------------------------------------------------------------------------
// createKnownToolsProbe：delegate_expert 白名单求交探针（bug e3b045dc）——
// 无参 schemas() 是 ScopedLayers global 单层投影（官方工具装在 preset scope 层，
// 恰好只剩 expert 域 10 枚）→ 探针改接全模式并集面（bug 6337a936 同径）。
// ---------------------------------------------------------------------------

describe('createKnownToolsProbe — 白名单求交探针接全模式并集（bug e3b045dc）', () => {
  it('探针返回跨 preset 并集：global 层（仅 expert 域工具）∪ preset scope 层（read/write 等官方工具），含金丝雀 read', async () => {
    const presets = makePresetFace(['expedition'])
    const probe = createKnownToolsProbe(
      (scope?: object) => {
        if (scope === undefined)
          return [{ name: 'delegate_expert' }, { name: 'list_tools' }] // global 层投影（实测形态）
        return [
          { name: 'read' },
          { name: 'write' },
          { name: 'edit' },
          { name: 'pwsh' },
        ]
      },
      () => presets.face,
    )
    const known = await probe()
    expect(known).toEqual([
      'delegate_expert',
      'list_tools',
      'read',
      'write',
      'edit',
      'pwsh',
    ])
    // 租约用后 dispose（不泄漏 preset scope 租约）
    expect(presets.events.disposed).toEqual([presets.keys.expedition])
  })

  it('agentPresets 缺席 → fail-soft 降级仅 global 层名（金丝雀防护兜底路径）', async () => {
    const probe = createKnownToolsProbe(
      () => [{ name: 'delegate_expert' }],
      () => undefined,
    )
    const known = await probe()
    expect(known).toEqual(['delegate_expert'])
  })

  it('schemas 面缺席且 agentPresets 缺席 → 空数组（compose 侧空集 = 不裁剪）', async () => {
    const probe = createKnownToolsProbe(
      () => undefined,
      () => undefined,
    )
    expect(await probe()).toEqual([])
  })

  it('消费点现查禁 memoize：每次调用重新取数（preset 装配换代后探针跟随）', async () => {
    let globalView: readonly { name: string }[] = [{ name: 'read' }]
    const probe = createKnownToolsProbe(
      () => globalView,
      () => undefined,
    )
    expect(await probe()).toEqual(['read'])
    globalView = [{ name: 'read' }, { name: 'bash' }]
    expect(await probe()).toEqual(['read', 'bash'])
  })
})
