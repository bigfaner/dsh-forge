// 退役字段的契约与读取面机检（task-tools-card-query Goal #5 余项——spec「退役字段的契约
// 与读取面」「退役参数名的判读」两节）：
// ① lib/api 数据契约类型声明不变（读面取值恒定由 ②③ 承担）；
// ② 四工具（add_tasks / update_task / query_task / list_tasks）description 与参数说明
//    不含退役参数名的键位写法（判读只算反引号内、代码块内键、冒号前缀；豁免词表
//    files/reason/coverage/before；block_source 仅以 fix_of.block_source 形式在场）；
// ③ 两份技能文档同判读（to-tasks 另须写明调整依赖的做法；submit-task 不再出现 facets 入参）。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createAddTasksTool } from '../../host/tools/add-tasks.js'
import { createListTasksTool } from '../../host/tools/list-tasks.js'
import { createQueryTaskTool } from '../../host/tools/query-task.js'
import { createUpdateTaskTool } from '../../host/tools/update-task.js'
import type { TasksVerbDeps } from '../../host/domain/tasks/types.js'
import type { TasksService } from '../../host/domain/tasks/service.js'

const DTO_PATH = fileURLToPath(
  new URL('../../../../lib/api/src/dto/forge.ts', import.meta.url),
)
const TO_TASKS_SKILL = fileURLToPath(
  new URL('../../skills/to-tasks/SKILL.md', import.meta.url),
)
const SUBMIT_TASK_SKILL = fileURLToPath(
  new URL('../../skills/submit-task/SKILL.md', import.meta.url),
)

// ─────────────────────────── ① lib/api 契约声明不变 ───────────────────────────

describe('退役字段契约声明不变（lib/api/src/dto/forge.ts）', () => {
  const dto = readFileSync(DTO_PATH, 'utf8')

  it('TaskCard：estimatedTime 可选声明在场', () => {
    const card = dto.slice(
      dto.indexOf('export interface TaskCard'),
      dto.indexOf('export interface TaskRecordEntry'),
    )
    expect(card).toContain('estimatedTime?: string')
  })

  it('TaskSnapshot：estimatedTime 可选 + breaking 必有 + coverage 可选声明在场', () => {
    const snap = dto.slice(
      dto.indexOf('export interface TaskSnapshot'),
      dto.indexOf('export interface TaskPrerequisiteSummary'),
    )
    expect(snap).toContain('estimatedTime?: string')
    expect(snap).toContain('breaking: boolean')
    expect(snap).toContain('coverage?: number')
  })

  it('TaskDetail：coverage 可选 + breaking 必有声明在场', () => {
    const detail = dto.slice(
      dto.indexOf('export interface TaskDetail '),
      dto.indexOf('export type ViolationKind'),
    )
    expect(detail).toContain('coverage?: number')
    expect(detail).toContain('breaking: boolean')
  })

  it('AddTaskInput：estimatedTime / breaking / coverage 声明保留；UpdateTaskInput：estimatedTime 声明保留', () => {
    const add = dto.slice(
      dto.indexOf('export interface AddTaskInput'),
      dto.indexOf('export interface AddTaskResult'),
    )
    expect(add).toContain('estimatedTime?: string')
    expect(add).toContain('breaking?: boolean')
    expect(add).toContain('coverage?: number')
    const update = dto.slice(
      dto.indexOf('export interface UpdateTaskInput'),
      dto.indexOf('export type UpdateTaskResult'),
    )
    expect(update).toContain('estimatedTime?: string')
  })
})

// ─────────────────────────── ② 退役参数名判读（四工具） ───────────────────────────

/** 各工具退役参数名清单（spec 判读节逐条；type 随 expert 指派字段退役——task-loop-expert-carried-tasks） */
const RETIRED_BY_TOOL: Record<string, readonly string[]> = {
  add_tasks: [
    'type',
    'estimated_time',
    'breaking',
    'coverage_threshold',
    'source_task_slug',
    'source_task_local_id',
  ],
  update_task: [
    'type',
    'estimated_time',
    'coverage_threshold',
    'depends_on_append',
  ],
  query_task: [
    'include_prerequisites',
    'include_waiting_on_me',
    'include_records',
    'include_sessions',
  ],
  list_tasks: ['statusFilter', 'sort'],
}
/** 豁免词表（自然语言同名词不计） */
const EXEMPT = new Set(['files', 'reason', 'coverage', 'before'])

/** 键位写法命中：反引号包裹 或 冒号前缀（`name:` / `name: `）。其余自然语言同名词不计。 */
function keyPositionMentions(text: string, name: string): number {
  let n = 0
  // 反引号成对提取（[^`] 不跨界——内文含 name 即键位写法）
  const pairs = /`([^`]*)`/g
  let p: RegExpExecArray | null
  while ((p = pairs.exec(text)) !== null) {
    if (new RegExp(`\\b${name}\\b`).test(p[1]!)) n += 1
  }
  const colon = new RegExp('(^|[^\\w`])' + name + '\\s*:', 'g')
  while (colon.exec(text) !== null) n += 1
  return n
}

interface ToolParamNode {
  readonly description?: string
  readonly properties?: Readonly<Record<string, ToolParamNode>>
  readonly items?: ToolParamNode
}

/** 收集工具的 description 与全部参数说明文本（fix_of 子树除外——block_source 的合法参数说明位） */
function toolTexts(
  tool: { description: string; parameters: ToolParamNode },
  opts?: { excludeFixOf?: boolean },
): string[] {
  const texts: string[] = [tool.description]
  const walk = (node: ToolParamNode): void => {
    if (typeof node.description === 'string') texts.push(node.description)
    for (const [key, child] of Object.entries(node.properties ?? {})) {
      if (opts?.excludeFixOf && key === 'fix_of') continue // fix_of 子树 = block_source 合法说明位
      walk(child)
    }
    if (node.items !== undefined) walk(node.items)
  }
  walk(tool.parameters)
  return texts
}

describe('四工具 description 与参数说明不含退役参数名键位写法', () => {
  it('add_tasks（block_source 仅以 fix_of.block_source 形式出现在 fix_of 参数说明）', () => {
    const tool = createAddTasksTool({
      tasks: {} as Pick<
        TasksService,
        'batchAddTasks' | 'validateBatchAddTasks'
      >,
      resolveProjectKey: () => 'p',
    })
    // fix_of 子树外零 block_source 键位写法
    for (const text of toolTexts(tool, { excludeFixOf: true })) {
      const stripped = text.replace(/fix_of\.block_source/g, '')
      expect(keyPositionMentions(stripped, 'block_source')).toBe(0)
    }
    // fix_of 子树内 block_source 以参数说明在场（合法性锚）
    const compiled = tool.parameters as ToolParamNode
    const fixOf =
      compiled.properties?.tasks?.items?.properties?.fix_of ?? undefined
    expect(Object.keys(fixOf?.properties ?? {})).toContain('block_source')
    for (const name of RETIRED_BY_TOOL.add_tasks!) {
      for (const text of toolTexts(tool, { excludeFixOf: true })) {
        if (EXEMPT.has(name)) continue
        expect(`${name}: ${keyPositionMentions(text, name)}`).toBe(`${name}: 0`)
      }
    }
  })

  it.each([
    [
      'update_task',
      () =>
        createUpdateTaskTool({
          verbDeps: {} as TasksVerbDeps,
          resolveProjectKey: () => 'p',
        }),
    ],
    [
      'query_task',
      () =>
        createQueryTaskTool({
          verbDeps: {} as TasksVerbDeps,
          resolveProjectKey: () => 'p',
        }),
    ],
    [
      'list_tasks',
      () =>
        createListTasksTool({
          verbDeps: {} as TasksVerbDeps,
          resolveProjectKey: () => 'p',
        }),
    ],
  ] as const)('其余三工具（%s）零退役参数名键位写法', (_name, build) => {
    const tool = build()
    for (const name of RETIRED_BY_TOOL[_name]!) {
      if (EXEMPT.has(name)) continue
      for (const text of toolTexts(tool)) {
        expect(`${name}: ${keyPositionMentions(text, name)}`).toBe(`${name}: 0`)
      }
    }
  })
})

// ─────────────────────────── ③ 技能文档判读 ───────────────────────────

describe('to-tasks SKILL.md 零退役参数名引用且写明调整依赖做法', () => {
  const md = readFileSync(TO_TASKS_SKILL, 'utf8')
  it('add_tasks 退役键零键位写法；顶层 block_source 零键位写法', () => {
    for (const name of [...RETIRED_BY_TOOL.add_tasks!, 'block_source']) {
      if (EXEMPT.has(name)) continue
      expect(`${name}: ${keyPositionMentions(md, name)}`).toBe(`${name}: 0`)
    }
  })
  it('写明调整依赖的做法（建卡 depends_on + update_task 调后继，两步不原子）', () => {
    expect(md).toContain('update_task')
    expect(md).toMatch(/两步，不原子/)
  })
})

describe('submit-task SKILL.md 六档位改写后不含退役词面', () => {
  const md = readFileSync(SUBMIT_TASK_SKILL, 'utf8')
  // 旧 facets 词表取值（`ui` `docs` 与新词表共用，不在退役面）；api/cli 等以连词边界判——
  // public-api / internal-api 等新档位名内的命中不计。
  const RETIRED_TOKENS = [
    'facets',
    '*.integration.test.ts',
    'desktop',
    'mobile-app',
    'web-server',
    'browser-extension',
    'pure-logic',
    'library',
  ]
  const RETIRED_BARE = ['api', 'cli', 'mq', 'cron', 'sdk', 'tui']

  it('零 facets 引用、零旧词表取值、零集成测试命名模式', () => {
    for (const token of RETIRED_TOKENS) {
      expect(
        `${token}: ${(md.match(new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) ?? []).length}`,
      ).toBe(`${token}: 0`)
    }
    for (const bare of RETIRED_BARE) {
      const hits =
        md.match(new RegExp(`(?<![\\w-])${bare}(?![\\w-])`, 'g')) ?? []
      expect(`${bare}: ${hits.length}`).toBe(`${bare}: 0`)
    }
  })

  it('按六档位写明取证门与 evidence.tiers 属实复核要求', () => {
    for (const tier of [
      'ui',
      'public-api',
      'internal-api',
      'function',
      'chore',
      'docs',
    ]) {
      expect(md).toContain(`\`${tier}\``)
    }
    expect(md).toMatch(/evidence\.tiers.*声明须属实|声明须属实.*复核/)
    expect(md).toMatch(/会被复核|对照项目的测试文件规范核对/)
  })
})
