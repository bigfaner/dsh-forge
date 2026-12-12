// 管理 tool 面（tech-design §7 tool 面 / D1 全局注册）：5 管理 + list 取用，
// 动词+名词命名。八员全部经官方 defineTool 定义（AGENTS §1.10——入参作者方言 /
// 输出 ValueSchemaSpec 方言，入参类型 InferArgs、返回类型 InferValue）；
// 每工具声明 output { schema, render }（官方 dsh-tools register 门强制，
// annotutor tools.ts 先例）。
// 写路径（recruit/update）经 store/frontmatter 校验（parseExpertFile /
// validateExpertUpdate）：必填字段、禁裸 {{、name 建档后不可改、撞名 fail-loud。

import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import matter from 'gray-matter'
import {
  defineTool,
  type InferValue,
  type ToolDefinition,
  type ToolsService,
} from '@deepseek-ai/dsh-tools'
import type { SkillRegistry } from '@deepseek-ai/dsh-skill'
import {
  createUnionToolNamesProbe,
  unionAcrossPresets,
  type AgentPresetsFace,
  type CatalogEntry,
  type ToolsSchemasReader,
} from '@dsh-forge/lib-api/tool-projection'
import type { ExpertsRegistry } from './registry.js'
import {
  parseExpertFile,
  validateExpertUpdate,
  type ExpertReasoning,
} from './store/frontmatter.js'

// 工具注册面投影/求交族单源（bug a5b12254 集中化——contracts tool-projection.ts）。
export type {
  AgentPresetsFace,
  CatalogEntry,
  ToolsSchemasReader,
} from '@dsh-forge/lib-api/tool-projection'

// ---------------------------------------------------------------------------
// faces（官方 dsh-tools ToolDefinition 消费字段子面——md-mermaid faces.ts 同法）
// ---------------------------------------------------------------------------

/** 官方 ContentBlock 的文本块子面（output.render 产物——本地 render 实现统一产 text 块）。 */
export interface TextContentBlock {
  readonly type: 'text'
  readonly text: string
}

type ToolExecuteArgs = Parameters<ToolDefinition['execute']>[0]
type ToolExecuteCtx = Parameters<ToolDefinition['execute']>[1]
type ToolExecuteResult = ReturnType<ToolDefinition['execute']>

/** 官方 register 门消费的 tool 定义子面（九员 defineTool 产物——官方 ToolDefinition
 *  消费字段子面：name/description/parameters/output 收窄为官方类型，schema 不擦
 *  unknown；execute 的 exec 参数保持可选——测试面单参直调兼容）。 */
export interface ExpertToolDefinition
  extends Pick<
    ToolDefinition,
    'name' | 'description' | 'parameters' | 'output'
  > {
  execute(args: ToolExecuteArgs, exec?: ToolExecuteCtx): ToolExecuteResult
}

/** dsh tools 服务注册面（官方 ToolsService.register 正门——全局注册即用，D1）。 */
export type ToolRegisterFace = Pick<ToolsService, 'register'>

// ---------------------------------------------------------------------------
// typed error（fail-loud——非法输入一律 ExpertToolError，消息含键名/路径）
// ---------------------------------------------------------------------------

export class ExpertToolError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ExpertToolError'
  }
}

// ---------------------------------------------------------------------------
// 参数/结果 zod schemas（处理器内强制闸 + schema 声明单源）
// ---------------------------------------------------------------------------

/** 英文键正则（专家档案键的唯一正本——建档后不可改，文件名同键）。
 *  作者方言字符串无 pattern，方言外校验在执行点用 .test() 前置（写盘前）。 */
const EXPERT_KEY = /^[a-z][a-z0-9-]*$/

// ---------------------------------------------------------------------------
// recruit_expert（defineTool 迁移样板批——AGENTS §1.10）：入参作者方言、入参类型
// InferArgs；输出 ValueSchemaSpec 方言（成功支顶层严格）、返回类型 InferValue。
// 方言外约束（正则 / 非空串 / 数组 minItems）在执行点校验（fail-loud ExpertToolError）。
// ---------------------------------------------------------------------------

/** recruit 入参 schema（作者方言——defineTool 唯一真源，入参类型由此推导）。 */
const RECRUIT_PARAMETERS = {
  name: {
    type: 'string',
    required: true,
    description:
      'Expert key (lowercase english, unique, immutable after creation)',
  },
  title: {
    type: 'string',
    required: true,
    description: 'Short title shown in selection UI',
  },
  description: {
    type: 'string',
    required: true,
    description:
      'What this expert does + what it does NOT do (two-sentence selection basis; each typical scenario routes to exactly one expert, <=120 chars advised)',
  },
  tools: {
    type: 'array',
    required: true,
    items: { type: 'string' },
    description:
      'Tool whitelist keys mapped to toolFilter at dispatch (at least 1 key)',
  },
  skills: {
    type: 'array',
    items: { type: 'string' },
    description: 'Optional skill tags',
  },
  model: { type: 'string', description: 'Optional dispatch model preference' },
  provider: {
    type: 'string',
    description:
      'Optional dispatch provider preference (paired with model at dispatch)',
  },
  // 归属层必填（用户裁决：召唤建档须先询问用户放哪层）——缺席即参数错误，
  // 逼迫调用方（HR 会话）先经 ask-user 确认再建档。
  target: {
    type: 'string',
    enum: ['user', 'project'],
    required: true,
    description:
      'Archive layer. ASK THE USER which layer before calling: ' +
      '"user" = 跨项目共享（{DSH_HOME}/forge/experts，角标「用户」）；' +
      '"project" = 本项目共享（项目根 .dsh/experts，角标「项目」）',
  },
  personaMd: {
    type: 'string',
    required: true,
    description:
      'Persona markdown body (sections like 职责/边界/信条); bare {{ is not allowed. ' +
      'System integrity: duties must be mutually exclusive with other experts (no overlapping territory); ' +
      'the archive must be self-contained (no reliance on repo paths or other archives); ' +
      'criteria shared across archives must stay consistent',
  },
} as const

/** recruit 输出 schema（ValueSchemaSpec 方言——成功支唯一支，顶层严格）。 */
const RECRUIT_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: 'string', required: true },
    path: { type: 'string', required: true },
  },
} as const

/** update 入参 schema（作者方言——defineTool 唯一真源，入参类型由此推导）。
 *  update_expert 与 recruit 同形但无 target——编辑恒写回原层（来源保持），不换层。 */
const UPDATE_PARAMETERS = {
  name: {
    type: 'string',
    required: true,
    description: 'Expert key (immutable after creation)',
  },
  title: {
    type: 'string',
    required: true,
    description: 'Short title shown in selection UI',
  },
  description: {
    type: 'string',
    required: true,
    description: 'What this expert does + what it does NOT do',
  },
  tools: {
    type: 'array',
    required: true,
    items: { type: 'string' },
    description: 'Tool whitelist keys mapped to toolFilter at dispatch',
  },
  skills: {
    type: 'array',
    items: { type: 'string' },
    description: 'Optional skill tags',
  },
  model: { type: 'string', description: 'Optional dispatch model preference' },
  provider: {
    type: 'string',
    description:
      'Optional dispatch provider preference (paired with model at dispatch)',
  },
  personaMd: {
    type: 'string',
    required: true,
    description:
      'Persona markdown body (sections like 职责/边界/信条); bare {{ is not allowed. ' +
      'System integrity: duties must be mutually exclusive with other experts (no overlapping territory); ' +
      'the archive must be self-contained (no reliance on repo paths or other archives); ' +
      'criteria shared across archives must stay consistent',
  },
} as const

/** update 输出 schema（ValueSchemaSpec 方言——成功支唯一支，顶层严格）。 */
const UPDATE_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: 'string', required: true },
    path: { type: 'string', required: true },
  },
} as const

/** rename 入参 schema（作者方言）。
 *  rename_expert（同层原子迁移）：from/to 的 EXPERT_KEY 正则闸在执行点前置（写盘前）；
 *  撞名/旧键缺席在处理器内 fail-loud。 */
const RENAME_PARAMETERS = {
  from: {
    type: 'string',
    required: true,
    description: 'Existing expert key to rename',
  },
  to: {
    type: 'string',
    required: true,
    description:
      'New expert key (lowercase english, must not collide with an existing key)',
  },
} as const

/** rename 输出 schema（ValueSchemaSpec 方言——成功支唯一支，顶层严格）。 */
const RENAME_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: 'string', required: true },
    path: { type: 'string', required: true },
  },
} as const

/** enable/disable 入参 schema（作者方言——name 非空串约束在执行点）。 */
const ENABLE_PARAMETERS = {
  name: {
    type: 'string',
    required: true,
    description: 'Existing expert key to enable',
  },
} as const

const DISABLE_PARAMETERS = {
  name: {
    type: 'string',
    required: true,
    description: 'Existing expert key to disable',
  },
} as const

/** enable/disable 输出 schema（ValueSchemaSpec 方言——enabled 用 const 单值）。 */
const ENABLE_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: 'string', required: true },
    enabled: { type: 'boolean', const: true, required: true },
  },
} as const

const DISABLE_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: 'string', required: true },
    enabled: { type: 'boolean', const: false, required: true },
  },
} as const

// ---------------------------------------------------------------------------
// list 三员（取数面）——defineTool 迁移（AGENTS §1.10）：无入参（parameters 空
// 映射）；输出 ValueSchemaSpec 方言（成功支顶层严格、行对象嵌套开放 additionalProperties:
// true）；返回类型 InferValue。list_experts 返回体恒不含禁用专家（用户裁决：禁用项对
// 取用面不可见）。list_tools / list_skills（猎头核销 recruit/update 白名单键名的取数面）：
// name+description 投影；note = 数据面缺席/异常时的 fail-soft 说明位（缺席不抛错）。
// ---------------------------------------------------------------------------

/** list_experts 输出 schema（行对象嵌套开放）。 */
const LIST_EXPERTS_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    experts: {
      type: 'array',
      required: true,
      items: {
        type: 'object',
        additionalProperties: true,
        properties: {
          name: { type: 'string', required: true },
          title: { type: 'string', required: true },
          description: { type: 'string', required: true },
          tools: { type: 'array', required: true, items: { type: 'string' } },
          skills: { type: 'array', required: true, items: { type: 'string' } },
          origin: { type: 'string', required: true },
        },
      },
    },
  },
} as const

type ListExpertsValue = InferValue<typeof LIST_EXPERTS_OUTPUT_SCHEMA>

/** list_tools 输出 schema（行对象嵌套开放；source = 条目级来源，bug c19eb719 增量字段）。 */
const LIST_TOOLS_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    tools: {
      type: 'array',
      required: true,
      items: {
        type: 'object',
        additionalProperties: true,
        properties: {
          name: { type: 'string', required: true },
          description: { type: 'string', required: true },
          source: { type: 'string' },
        },
      },
    },
    note: { type: 'string' },
  },
} as const

type ListToolsValue = InferValue<typeof LIST_TOOLS_OUTPUT_SCHEMA>

/** list_skills 输出 schema（行对象嵌套开放；source 同 list_tools）。 */
const LIST_SKILLS_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    skills: {
      type: 'array',
      required: true,
      items: {
        type: 'object',
        additionalProperties: true,
        properties: {
          name: { type: 'string', required: true },
          description: { type: 'string', required: true },
          source: { type: 'string' },
        },
      },
    },
    note: { type: 'string' },
  },
} as const

type ListSkillsValue = InferValue<typeof LIST_SKILLS_OUTPUT_SCHEMA>

export type SkillsListFace = Pick<SkillRegistry, 'list'>

// ToolsSchemasReader / AgentPresetsFace / CatalogEntry / unionAcrossPresets：
// 工具注册面投影族单源（bug a5b12254 集中化——contracts tool-projection.ts；
// 此处仅保留包域富面消费壳）。

/** 白名单求交探针工厂（bug e3b045dc；薄壳——bug a5b12254 集中化）：无参 schemas()
 *  是 ScopedLayers global 单层投影——官方模型工具装在 preset scope 层，恰好只剩本插件
 *  expert 域工具 → 档案白名单求交空集炸委派。探针接全模式并集面（contracts
 *  createUnionToolNamesProbe）：global 视图先入 ∪ 逐 preset acquireScope 租约内 scope
 *  视图。消费点现查禁 memoize（AGENTS 1.6）；agentPresets/schemas 缺席 fail-soft 降级
 *  （global 层名或空数组——compose 侧空集 = 不裁剪）。 */
export function createKnownToolsProbe(
  toolsSchemas: ToolsSchemasReader,
  agentPresets: () => AgentPresetsFace | undefined,
): () => Promise<readonly string[]> {
  const probe = createUnionToolNamesProbe(toolsSchemas, agentPresets)
  return async () => (await probe()) ?? []
}

/** 工具目录全模式并集（bug c19eb719 共用取数面）：list_tools 工具与 candidates 读口
 *  同源同形；全局视图缺席（tools 面缺席）= undefined（调用方按目录缺席降级）。 */
export async function unionToolsCatalog(
  read: ToolsSchemasReader,
  agentPresets: AgentPresetsFace | undefined,
): Promise<{ entries: CatalogEntry[]; note?: string } | undefined> {
  const global = read()
  if (global === undefined) return undefined
  return unionAcrossPresets(
    () => global,
    (scope) => read(scope),
    agentPresets,
  )
}

/** 技能目录全模式并集（同 unionToolsCatalog——SkillRegistry 同为 global+preset 分层，
 *  官方源码核销 dsh-skill lib/types/index.d.ts:214-224/263-266）；全局层读取失败
 *  = undefined（调用方按目录缺席降级）。 */
export async function unionSkillsCatalog(
  face: SkillsListFace,
  agentPresets: AgentPresetsFace | undefined,
): Promise<{ entries: CatalogEntry[]; note?: string } | undefined> {
  const globalRows = await face
    .list({ cwd: process.cwd() })
    .catch(() => undefined)
  if (globalRows === undefined) return undefined
  return unionAcrossPresets(
    () => globalRows,
    async (scope) => await face.list({ cwd: process.cwd(), scope }),
    agentPresets,
  )
}

// ---------------------------------------------------------------------------
// 档案序列化（写路径——写盘前经 frontmatter 校验，校验不过不落盘）
// ---------------------------------------------------------------------------

interface ArchiveFields {
  name: string
  title: string
  description: string
  tools: string[]
  skills?: string[]
  model?: string
  provider?: string
  reasoning?: ExpertReasoning
}

export function serializeExpertMd(
  fields: ArchiveFields,
  personaMd: string,
): string {
  const data: Record<string, string | string[]> = {
    name: fields.name,
    title: fields.title,
    description: fields.description,
    tools: fields.tools,
  }
  if (fields.skills !== undefined) data.skills = fields.skills
  if (fields.model !== undefined) data.model = fields.model
  if (fields.provider !== undefined) data.provider = fields.provider
  if (fields.reasoning !== undefined) data.reasoning = fields.reasoning
  return matter.stringify(personaMd, data)
}

// ---------------------------------------------------------------------------
// 5 工具（全局注册即用——D1；定义体按工具拆独立工厂，createExpertTools 仅组合）
// ---------------------------------------------------------------------------

export const EXPERT_TOOLS = [
  'recruit_expert',
  'update_expert',
  'rename_expert',
  'enable_expert',
  'disable_expert',
  'list_experts',
  'list_tools',
  'list_skills',
] as const

export interface ExpertToolsDeps {
  /** 取用 API（服务键 experts 的 registry 实例）。 */
  readonly registry: ExpertsRegistry
  /** 可写 user 层专家目录（recruit/update 落盘点；返回绝对路径）。 */
  readonly userRoot: () => string
  /** 可写 project 层 experts 目录（recruit target="project" 落盘点；
   *  返回 null = 宿主 cwd 非项目根（打包形态）——project 目标不可用。 */
  readonly projectRoot?: () => string | null
  /** 工具目录读取函数（ToolRuntime.schemas() 全局视图；缺席 fail-soft）。 */
  readonly toolsSchemas?: ToolsSchemasReader
  /** 技能目录读取函数（每次 execute 现查返回 skills face——跨插件服务不 memoize；
   *  必要依赖硬声明，缺席判定/形状校验整支删）。 */
  readonly skills: () => SkillsListFace
  /** 官方 agentPresets 服务取数面（每次 execute 现查——全模式并集枚举缝；
   *  必要依赖硬声明，缺席判定整支删）。 */
  readonly agentPresets: () => AgentPresetsFace
}

const text = (t: string): TextContentBlock => ({ type: 'text', text: t })

/** 建档落点解析（target 必填——调用方须先询问用户归属层）。 */
function recruitRootOf(deps: ExpertToolsDeps, target: 'user' | 'project'): string {
  if (target === 'user') return deps.userRoot()
  const projectDir = deps.projectRoot?.() ?? null
  if (projectDir === null) {
    throw new ExpertToolError(
      'recruit_expert: project layer unavailable (host cwd is not a project root) — ask the user and use target "user"',
    )
  }
  return projectDir
}

function createRecruitTool(deps: ExpertToolsDeps): ExpertToolDefinition {
  const { registry } = deps
  return defineTool({
    name: 'recruit_expert',
    description:
      'Recruit (create) a new expert profile: writes a validated expert .md archive into the layer chosen by target (user or project). The key must be a lowercase english key and is immutable after creation; rename_expert offers a separate migration path. The persona body must not contain bare {{.',
    parameters: RECRUIT_PARAMETERS,
    output: {
      schema: RECRUIT_OUTPUT_SCHEMA,
      render: (_args, value) => [
        text(
          `expert recruited: ${value.name} (${value.path}) — usable now via list_experts / delegate_expert`,
        ),
      ],
    },
    async execute(args) {
      const p = args
      // 方言外约束（作者方言字符串无 minLength/pattern、数组无 minItems）——执行点 fail-loud：
      if (!EXPERT_KEY.test(p.name)) {
        throw new ExpertToolError(
          `recruit_expert: name must be a lowercase english key (a-z, 0-9, -): ${p.name}`,
        )
      }
      if (p.personaMd.length === 0) {
        throw new ExpertToolError(
          'recruit_expert: personaMd must be a non-empty string',
        )
      }
      if (p.tools.length < 1) {
        throw new ExpertToolError(
          'recruit_expert: tools must contain at least 1 key',
        )
      }
      const rootDir = recruitRootOf(deps, p.target)
      const file = join(rootDir, `${p.name}.md`)
      if (existsSync(file)) {
        throw new ExpertToolError(
          `recruit_expert: expert already exists: ${p.name} (${file}) — use update_expert to modify`,
        )
      }
      // 写路径前置校验：序列化产物经 frontmatter 全量校验（必填/裸 {{ /字段形状），
      // 不过即 fail-loud 且不落盘。
      const content = serializeExpertMd(p, p.personaMd)
      const verdict = parseExpertFile(file, content)
      if (!verdict.ok)
        throw new ExpertToolError(`recruit_expert: ${verdict.reason}`)
      // 首次使用时创建：目标 experts 目录（user/project 两分支同写点）不在盘时 recursive 建满父链。
      mkdirSync(rootDir, { recursive: true })
      writeFileSync(file, content, 'utf8')
      await registry.refresh() // 所见即所得：返回时点快照已含新档案（不等 watch 异步失效）
      return { name: p.name, path: file }
    },
  })
}

function createUpdateTool(deps: ExpertToolsDeps): ExpertToolDefinition {
  const { registry, userRoot } = deps
  return defineTool({
    name: 'update_expert',
    description:
      'Update an existing expert profile in the user experts root (only user-layer experts are writable; project-layer and plugin-layer experts are rejected). The expert key cannot be renamed after creation; content is re-validated by the same frontmatter gate (required fields, no bare {{).',
    parameters: UPDATE_PARAMETERS,
    output: {
      schema: UPDATE_OUTPUT_SCHEMA,
      render: (_args, value) => [
        text(`expert updated: ${value.name} (${value.path})`),
      ],
    },
    async execute(args) {
      const p = args
      // 方言外约束（作者方言字符串无 minLength）——执行点 fail-loud：
      if (p.name.length === 0) {
        throw new ExpertToolError(
          'update_expert: name must be a non-empty string',
        )
      }
      const file = join(userRoot(), `${p.name}.md`)
      if (!existsSync(file)) {
        throw new ExpertToolError(
          `update_expert: expert not found: ${p.name} (${file}) — only user-layer experts are writable; use recruit_expert to create`,
        )
      }
      const existing = readExistingName(file)
      const content = serializeExpertMd(p, p.personaMd)
      // 注册期 update 校验：内容照常校验 + name 不可改约束（错误含旧键/新键/路径）。
      const verdict = validateExpertUpdate(existing, file, content)
      if (!verdict.ok)
        throw new ExpertToolError(`update_expert: ${verdict.reason}`)
      writeFileSync(file, content, 'utf8')
      await registry.refresh() // 所见即所得：返回时点快照已含新内容（不等 watch 异步失效）
      return { name: p.name, path: file }
    },
  })
}

function renameProjectDirOf(
  deps: ExpertToolsDeps,
  from: string,
): string {
  const projectDir = deps.projectRoot?.() ?? null
  if (projectDir === null) {
    throw new ExpertToolError(
      `rename_expert: expert ${from} lives in the project layer but the project root is unavailable (host cwd is not a project root) — cannot migrate; consider recreating via recruit_expert`,
    )
  }
  return projectDir
}

function createRenameTool(deps: ExpertToolsDeps): ExpertToolDefinition {
  const { registry, userRoot } = deps
  return defineTool({
    name: 'rename_expert',
    description:
      'Rename an expert key by atomic migration within its layer (project/user layers: the old key file is removed and a new key file is born; plugin layer: shadowing migration — the new key file is written to the user layer while the read-only built-in file is left untouched). The immutable-after-creation rule is NOT relaxed — this is a separate migration path. All fields and the persona body are carried over unchanged except name.',
    parameters: RENAME_PARAMETERS,
    output: {
      schema: RENAME_OUTPUT_SCHEMA,
      render: (_args, value) => [
        text(`expert renamed: ${value.name} (${value.path})`),
      ],
    },
    async execute(args) {
      const p = args
      // 方言外约束（作者方言字符串无 pattern）——执行点正则闸前置（写盘前）：
      // 空串 to 尤其不能漏——existsSync(join(dir, ".md")) 会误判走撞名分支。
      if (!EXPERT_KEY.test(p.from)) {
        throw new ExpertToolError(
          `rename_expert: from must be a lowercase english key (a-z, 0-9, -): ${p.from}`,
        )
      }
      if (!EXPERT_KEY.test(p.to)) {
        throw new ExpertToolError(
          `rename_expert: to must be a lowercase english key (a-z, 0-9, -): ${p.to}`,
        )
      }
      // 迁移语义按 origin 分层（与面板 update 来源保持裁决同则）：
      // - project → projectRoot 落点（缺席报错），user → userRoot：删旧迁新（同层原子迁移）；
      // - plugin → 真遮蔽迁移：以 plugin 层原档案（registry 定位的 sourcePath，非 userRoot
      //   拼接）为内容源，新键写 user 层——内置只读文件零触碰、无删除动作，刷新后新键
      //   遮蔽 plugin 旧键（bug 0a295590）。
      const entry = registry
        .list({ includeDisabled: true })
        .find((e) => e.name === p.from)
      const rootDir =
        entry === undefined
          ? userRoot()
          : entry.origin === 'project'
            ? renameProjectDirOf(deps, p.from)
            : userRoot()
      const oldFile =
        entry?.origin === 'plugin'
          ? entry.sourcePath
          : join(rootDir, `${p.from}.md`)
      const newFile = join(rootDir, `${p.to}.md`)
      if (!existsSync(oldFile)) {
        throw new ExpertToolError(
          `rename_expert: expert not found: ${p.from} (${oldFile}) — use list_experts to inspect available keys`,
        )
      }
      if (existsSync(newFile)) {
        throw new ExpertToolError(
          `rename_expert: target key already exists: ${p.to} (${newFile}) — pick another key`,
        )
      }
      // 读旧文件原内容 → 仅 name 换新键，其余字段与 personaMd 原样。
      const oldContent = readExisting(oldFile)
      const parsed = parseExpertFile(oldFile, oldContent)
      if (!parsed.ok)
        throw new ExpertToolError(`rename_expert: ${parsed.reason}`)
      const rec = parsed.record
      const content = serializeExpertMd(
        {
          name: p.to,
          title: rec.title,
          description: rec.description,
          tools: rec.tools,
          skills: rec.skills,
          model: rec.model,
          provider: rec.provider,
          reasoning: rec.reasoning,
        },
        rec.personaMd,
      )
      // 写新文件前经 parseExpertFile 全量校验门（必填/裸 {{），不过不落盘。
      const verdict = parseExpertFile(newFile, content)
      if (!verdict.ok)
        throw new ExpertToolError(`rename_expert: ${verdict.reason}`)
      writeFileSync(newFile, content, 'utf8')
      if (entry?.origin !== 'plugin') rmSync(oldFile) // plugin 层只读不动（遮蔽迁移无删除）
      await registry.refresh() // 所见即所得：list 面新键可见、旧键被遮蔽或消失
      return { name: p.to, path: newFile }
    },
  })
}

function createEnableTool(deps: ExpertToolsDeps): ExpertToolDefinition {
  const { registry } = deps
  return defineTool({
    name: 'enable_expert',
    description:
      'Enable a previously disabled expert (workspace-scoped). Fails loudly if the key does not exist.',
    parameters: ENABLE_PARAMETERS,
    output: {
      schema: ENABLE_OUTPUT_SCHEMA,
      render: (_args, value) => [text(`expert enabled: ${value.name}`)],
    },
    async execute(args) {
      const p = args
      // 方言外约束（作者方言字符串无 minLength）——执行点 fail-loud：
      if (p.name.length === 0) {
        throw new ExpertToolError(
          'enable_expert: name must be a non-empty string',
        )
      }
      await registry.setEnabled(p.name, true)
      return { name: p.name, enabled: true }
    },
  })
}

function createDisableTool(deps: ExpertToolsDeps): ExpertToolDefinition {
  const { registry } = deps
  return defineTool({
    name: 'disable_expert',
    description:
      'Disable an expert (workspace-scoped): hidden from default list and rejected at dispatch. Fails loudly if the key does not exist.',
    parameters: DISABLE_PARAMETERS,
    output: {
      schema: DISABLE_OUTPUT_SCHEMA,
      render: (_args, value) => [text(`expert disabled: ${value.name}`)],
    },
    async execute(args) {
      const p = args
      if (p.name.length === 0) {
        throw new ExpertToolError(
          'disable_expert: name must be a non-empty string',
        )
      }
      await registry.setEnabled(p.name, false)
      return { name: p.name, enabled: false }
    },
  })
}

function createListTool(deps: ExpertToolsDeps): ExpertToolDefinition {
  const { registry } = deps
  return defineTool({
    name: 'list_experts',
    description:
      'List available experts with selection fields (title/description/tools) and origin; disabled experts are not included.',
    parameters: {},
    output: {
      schema: LIST_EXPERTS_OUTPUT_SCHEMA,
      render: (_args, value) => {
        const experts = value.experts
        if (experts.length === 0) return [text('experts: (none)')]
        const lines = experts.map(
          (e) => `- ${e.name} — ${e.title}：${e.description}`,
        )
        return [text(`experts (${experts.length}):\n${lines.join('\n')}`)]
      },
    },
    async execute(): Promise<ListExpertsValue> {
      const experts = registry.list().map((e) => ({
        name: e.name,
        title: e.title,
        description: e.description,
        tools: e.tools,
        skills: e.skills,
        origin: e.origin,
      }))
      return { experts }
    },
  })
}

function createListToolsTool(deps: ExpertToolsDeps): ExpertToolDefinition {
  return defineTool({
    name: 'list_tools',
    description:
      'List globally registered tools (name + description) usable as recruit/update tool whitelist keys.',
    parameters: {},
    output: {
      schema: LIST_TOOLS_OUTPUT_SCHEMA,
      render: (_args, value) => {
        const lines = value.tools.map(
          (t) => `- ${t.name}${t.description ? ` — ${t.description}` : ''}`,
        )
        const head =
          value.note !== undefined
            ? `tools: ${value.note}`
            : `tools (${value.tools.length}):`
        return [
          text(
            value.tools.length === 0 ? head : `${head}\n${lines.join('\n')}`,
          ),
        ]
      },
    },
    async execute(): Promise<ListToolsValue> {
      const read = deps.toolsSchemas
      if (read === undefined) {
        return { tools: [], note: 'tools catalog absent' }
      }
      // 全模式并集（bug 6337a936；共用取数面 unionToolsCatalog——candidates 读口同源，bug c19eb719）
      const union = await unionToolsCatalog(read, deps.agentPresets())
      if (union === undefined) {
        return { tools: [], note: 'tools catalog absent' }
      }
      const { entries, note } = union
      // CatalogEntry 与 output.schema 推导行形状同构（服务类型面缺宽记录索引签名——
      // 单断言收口，browse.ts 同法，不允许 as unknown as 双重强转）
      return {
        tools: entries as ListToolsValue['tools'],
        ...(note !== undefined ? { note } : {}),
      }
    },
  })
}

function createListSkillsTool(deps: ExpertToolsDeps): ExpertToolDefinition {
  return defineTool({
    name: 'list_skills',
    description:
      'List available skills (name + description) usable as recruit/update skill tags. Returns skills:[] with a note when the skills catalog cannot be read.',
    parameters: {},
    output: {
      schema: LIST_SKILLS_OUTPUT_SCHEMA,
      render: (_args, value) => {
        const lines = value.skills.map(
          (s) => `- ${s.name}${s.description ? ` — ${s.description}` : ''}`,
        )
        const head =
          value.note !== undefined
            ? `skills: ${value.note}`
            : `skills (${value.skills.length}):`
        return [
          text(
            value.skills.length === 0 ? head : `${head}\n${lines.join('\n')}`,
          ),
        ]
      },
    },
    async execute(): Promise<ListSkillsValue> {
      const face = deps.skills() // 调用点现查（AGENTS 1.6——检测结果不 memoize）
      // 全模式并集（bug 6337a936；共用取数面 unionSkillsCatalog——candidates 读口同源，bug c19eb719）
      const union = await unionSkillsCatalog(face, deps.agentPresets())
      if (union === undefined) {
        return { skills: [], note: 'skills service unavailable' }
      }
      const { entries, note } = union
      return {
        skills: entries as ListSkillsValue['skills'],
        ...(note !== undefined ? { note } : {}),
      }
    },
  })
}

/** 工厂：8 枚管理/取数 tool 定义（不注册——注册走 registerExpertTools）。 */
export function createExpertTools(
  deps: ExpertToolsDeps,
): ExpertToolDefinition[] {
  return [
    createRecruitTool(deps),
    createUpdateTool(deps),
    createRenameTool(deps),
    createEnableTool(deps),
    createDisableTool(deps),
    createListTool(deps),
    createListToolsTool(deps),
    createListSkillsTool(deps),
  ]
}

/** 读既有档案键（update/rename 的旧键锚点——解析失败如实上抛原始原因）。 */
function readExistingName(file: string): string {
  const content = readExisting(file)
  const parsed = parseExpertFile(file, content)
  if (!parsed.ok) throw new ExpertToolError(`update_expert: ${parsed.reason}`)
  return parsed.record.name
}

function readExisting(file: string): string {
  try {
    return readFileSync(file, 'utf8')
  } catch (cause) {
    throw new ExpertToolError(
      `expert archive not readable: ${file} — ${cause instanceof Error ? cause.message : String(cause)}`,
    )
  }
}

// ---------------------------------------------------------------------------
// 注册缝未知键丢弃包装（tool-contract-m5 §2——九员注册入口共用）：按工具自身
// parameters.properties 已声明的属性名过滤入参对象根，未声明键移除后传内层；含未知键的
// 调用不拒绝（入参根放开，spec 已裁决）。非对象根（含数组）原样透传（前置校验面语义
// 不变——ToolArgsError 仍由 defineTool 官方前置校验抛）。判据对九员成立：全部经
// defineTool 定义，parameters 根为 type:object + properties（官方面 parameters 为宽
// 类型，防御读取）。包装定义在插件内（仿 knowledge host/tools/register.ts 同名先例）；
// expert-squad 无其他 execute 包装，丢弃层即注册链最外层。
// ---------------------------------------------------------------------------
export function withUnknownKeyDrop<D extends ExpertToolDefinition>(
  definition: D,
): D {
  // parameters 根只消费 properties 键集（官方 ToolSchema.parameters 宽型——值位不读取）。
  const properties =
    (definition.parameters as { properties?: Record<string, never> })
      .properties ?? {}
  const declared = new Set(Object.keys(properties))
  return {
    ...definition,
    execute: async (
      args: ToolExecuteArgs,
      exec?: ToolExecuteCtx,
    ): Promise<ToolExecuteResult> => {
      const filtered =
        args !== null && typeof args === 'object' && !Array.isArray(args)
          ? Object.fromEntries(
              Object.entries(args).filter(([key]) => declared.has(key)),
            )
          : args
      return definition.execute(filtered, exec)
    },
  } as D
}

/** 注册 8 枚管理/取数 tool（官方 register 正门——插件宿主半 apply 内全局调用，D1）。
 *  注册缝套未知键丢弃包装（withUnknownKeyDrop——丢弃层即注册链最外层）。 */
export function registerExpertTools(
  registryFace: ToolRegisterFace,
  deps: ExpertToolsDeps,
): void {
  for (const tool of createExpertTools(deps)) {
    registryFace.register(withUnknownKeyDrop(tool))
  }
}
