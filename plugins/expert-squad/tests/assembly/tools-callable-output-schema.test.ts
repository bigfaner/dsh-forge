// 装配 9 员可调用 + 返回值过各自 output.schema 官方校验：
// ① 九员经两处注册缝（registerExpertTools 八员 / registerDelegateExpertTool 一员）注册，
// 含未知键的入参调用不被拒绝（不抛），返回值通过各自 output.schema 的官方校验
// （@deepseek-ai/dsh-tools validateJsonSchemaValue）；
// ② 执行体收到的入参不含 parameters 未声明的键——丢弃包装 withUnknownKeyDrop
// （host/tools.ts 单源）内层 execute 捕获侧证（未知键移除、已声明键保留、非对象根透传）。
// 写法照 plugins/knowledge/tests/assembly/tools-callable-output-schema.test.ts（ 判例同构）；
// 夹具形态照 tests/tools.test.ts（真 ExpertsRegistry + 临时 userRoot）与 tests/dispatch.test.ts
// （fake ExpertsService + fake startActivation 正门）。exec 桩经一次断言转到官方 execute 的
// 第二参类型（Parameters<ToolDefinition["execute"]>[1]），不用 as any。
import { mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  validateJsonSchemaValue,
  type ToolDefinition,
} from '@deepseek-ai/dsh-tools'
import type { SubagentActivationSpec } from '@deepseek-ai/dsh-subagent'
import {
  ExpertRunPanelState,
  registerDelegateExpertTool,
  type SubagentsStartFace,
} from '../../host/dispatch/dispatch.js'
import {
  EXPERT_TOOLS,
  registerExpertTools,
  withUnknownKeyDrop,
  type AgentPresetsFace,
  type ExpertToolDefinition,
  type ToolRegisterFace,
} from '../../host/tools.js'
import {
  ExpertsRegistry,
  type ExpertEntry,
  type ExpertsService,
} from '../../host/registry.js'

const ROGUE = '__rogue_unknown_key__'

type ExpertToolCallArgs = {
  name?: string
  title?: string
  description?: string
  tools?: string[]
  skills?: string[]
  target?: string
  personaMd?: string
  from?: string
  to?: string
  expert?: string
  task?: string
}

type OfficialToolArgs = Parameters<ToolDefinition['execute']>[0]

// ---------------------------------------------------------------------------
// 夹具：临时 user root + 真 ExpertsRegistry（tools.test.ts 同款）
// ---------------------------------------------------------------------------

let dir: string
let userRoot: string
let registry: ExpertsRegistry

beforeEach(() => {
  dir = join(tmpdir(), `expert-squad-assembly-${Date.now()}-${Math.random()}`)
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

const RECRUIT_ARGS = {
  name: 'code-reviewer',
  title: '资深评审',
  description: 'Runs code review on diffs and files.',
  tools: ['read'],
  target: 'user',
  personaMd: '## 职责\nreview code\n',
}

/** delegate 依赖面 fake（dispatch.test.ts makeService/makeSubagents 同款窄面）。 */
function makeDelegateDeps(): {
  deps: Parameters<typeof registerDelegateExpertTool>[1]
  specs: SubagentActivationSpec[]
} {
  const entry: ExpertEntry = {
    name: 'code-reviewer',
    title: '资深评审',
    description: 'Runs code review on diffs and files.',
    personaMd: '## 职责\n评审代码。\n',
    tools: ['read'],
    skills: ['review'],
    origin: 'user',
    enabled: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    sourcePath: '/fake/experts/code-reviewer.md',
    instanceId: 'user#code-reviewer',
  }
  const byKey = new Map([entry].map((e) => [e.name, e]))
  const service: ExpertsService = {
    get(key) {
      const hit = byKey.get(key)
      if (hit === undefined) throw new Error(`expert not found: ${key}`)
      return hit
    },
    list(opts) {
      return [entry].filter((e) => e.enabled || opts?.includeDisabled === true)
    },
    registerRoot() {},
    async setEnabled() {},
  }
  const specs: SubagentActivationSpec[] = []
  const subagents: SubagentsStartFace = {
    async startActivation(spec) {
      specs.push(spec)
      return { childId: 'child-1', messageId: 'msg-1' } as Awaited<
        ReturnType<SubagentsStartFace['startActivation']>
      >
    },
  }
  return {
    deps: {
      registry: service,
      subagents,
      panel: new ExpertRunPanelState(),
      provider: 'spawn',
    },
    specs,
  }
}

/** exec 桩：一次断言转到官方 execute 第二参类型（不用 as any）。 */
const EXEC = {
  agent: { session: { id: 'parent-session' } },
  signal: new AbortController().signal,
} as Parameters<ToolDefinition['execute']>[1]

// ---------------------------------------------------------------------------

describe('装配 9 员经两处注册缝注册：含未知键调用成功 + 返回值过 output.schema 官方校验', () => {
  it('注册缝名集 = 八员 + delegate_expert；逐员含未知键调用不抛且 validateJsonSchemaValue 零违规', async () => {
    const registered: ExpertToolDefinition[] = []
    const registerFace: ToolRegisterFace = {
      register: (d) => {
        registered.push(d)
        return () => undefined
      },
    }
    registerExpertTools(registerFace, {
      registry,
      userRoot: () => userRoot,
      skills: () => ({ list: async () => [] }),
      agentPresets: () =>
        ({
          list: async () => [],
          acquireScope: async (): Promise<never> => {
            throw new Error('agentPresets scope not exercised in this test')
          },
        }) as AgentPresetsFace,
    })
    const delegate = makeDelegateDeps()
    registerDelegateExpertTool(registerFace, delegate.deps)

    expect(registered.map((t) => t.name).sort()).toEqual(
      [...EXPERT_TOOLS, 'delegate_expert'].sort(),
    )
    const toolOf = (name: string): ExpertToolDefinition => {
      const t = registered.find((x) => x.name === name)
      if (t === undefined) throw new Error(`expected tool registered: ${name}`)
      return t
    }

    // 九员逐员最小入参（顺序含依赖：recruit 先行、rename 收尾），每员都注入未知键。
    const calls: Array<{ name: string; args: ExpertToolCallArgs }> = [
      { name: 'recruit_expert', args: RECRUIT_ARGS },
      {
        name: 'update_expert',
        args: { ...RECRUIT_ARGS, title: '首席评审', target: undefined },
      },
      { name: 'enable_expert', args: { name: 'code-reviewer' } },
      { name: 'disable_expert', args: { name: 'code-reviewer' } },
      { name: 'list_experts', args: {} },
      { name: 'list_tools', args: {} },
      { name: 'list_skills', args: {} },
      {
        name: 'rename_expert',
        args: { from: 'code-reviewer', to: 'diff-keeper' },
      },
      {
        name: 'delegate_expert',
        args: { expert: 'code-reviewer', task: '评审 dispatch.ts' },
      },
    ]
    for (const { name, args } of calls) {
      const clean = Object.fromEntries(
        Object.entries(args).filter(([, v]) => v !== undefined),
      )
      const value = await toolOf(name).execute(
        { ...clean, [ROGUE]: true },
        EXEC,
      ) // 不抛 = 含未知键的调用不被拒绝
      expect(value, name).toBeDefined() // weak-assertions-exempt: 表驱动多工具回执形异——精确值断言由各自 output.schema 官方校验承担
      // 返回值过各自 output.schema 的官方校验（@deepseek-ai/dsh-tools）
      const violations = validateJsonSchemaValue(
        toolOf(name).output.schema as Parameters<
          typeof validateJsonSchemaValue
        >[0],
        value,
      )
      expect({ tool: name, violations }).toEqual({ tool: name, violations: [] })
    }

    // delegate 委派确已发布（fake 正门收到请求；task 文本不含未知键痕迹）
    expect(delegate.specs).toHaveLength(1)
    expect(JSON.stringify(delegate.specs)).not.toContain(ROGUE)
  })
})

// ---------------------------------------------------------------------------
// 丢弃包装单源行为（host/tools.ts withUnknownKeyDrop）——执行体收到的入参无未知键侧证
// ---------------------------------------------------------------------------

describe('withUnknownKeyDrop — 执行体收到的入参不含 parameters 未声明的键', () => {
  const spyDef = {
    name: 'spy_tool',
    parameters: { type: 'object', properties: { a: { type: 'string' } } },
    execute: async () => ({ ok: true }),
  }
  const seen: OfficialToolArgs[] = []
  const wrapped = withUnknownKeyDrop({
    ...spyDef,
    description: 'spy tool for unknown-key drop',
    output: { schema: { type: 'object' }, render: () => [] },
    execute: async (args: OfficialToolArgs) => {
      seen.push(args)
      return spyDef.execute()
    },
  })

  it('未知键移除、已声明键保留', async () => {
    await wrapped.execute({ a: 'x', [ROGUE]: true })
    expect(seen).toEqual([{ a: 'x' }])
  })

  it('非对象根原样透传（前置校验面语义不变）', async () => {
    await wrapped.execute('not-an-object')
    expect(seen[seen.length - 1]).toBe('not-an-object')
  })
})
