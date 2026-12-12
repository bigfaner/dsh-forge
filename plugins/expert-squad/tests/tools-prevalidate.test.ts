// 九员前置校验用例（tool-contract-m5 任务 9）：每员一条「已声明键的形状违规入参 →
// defineTool 官方前置校验以 ToolArgsError 拒绝、执行体未触达」。
// 边界（spec 裁决）：只断言已声明键的形状违规（必填字符串给数字 / 必填键缺席 /
// 无参工具的非对象根——根 object 类型属前置校验面，与「未知键被拒」无关）；
// 方言外约束（专家 key 正则、非空串、tools 至少 1 项）不在此列——那些由执行体
// ExpertToolError 拒收，tools.test.ts / dispatch.test.ts 已覆盖。
// 执行体未触达的证明 = 依赖缝 spy 零调用：写路径 spy registry.refresh/setEnabled，
// 取数路径 spy registry.list / toolsSchemas / skills.list（委派路径 spy
// startActivation，dispatch.test.ts 同型 fake 正门）。
// 独立文件不碰 tools.test.ts（并行任务 8 在改它的镜像断言段）。

import { describe, expect, it, vi } from 'vitest'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import type {
  SubagentActivation,
  SubagentActivationSpec,
  SubagentResult,
} from '@deepseek-ai/dsh-subagent'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { ToolsSchemasReader } from '@dsh-forge/lib-api/tool-projection'
import {
  createExpertTools,
  type ExpertToolDefinition,
  type ExpertToolsDeps,
} from '../host/tools.js'
import {
  createDelegateExpertTool,
  ExpertRunPanelState,
  type SubagentsStartFace,
} from '../host/dispatch/dispatch.js'
import type {
  ExpertEntry,
  ExpertsRegistry,
  ExpertsService,
} from '../host/registry.js'
import type { SkillsListFace } from '../host/tools.js'

// ---------------------------------------------------------------------------
// 夹具：依赖缝 spy（前置校验拒绝 ⇒ 内层依赖零触达）
// ---------------------------------------------------------------------------

const FAKE_RESULT: SubagentResult = {
  output: [],
  stopReason: 'completed',
}

/** registry 依赖缝 spy：refresh/list/setEnabled 全 vi.fn（取数返回空册——若被触达即暴露）。 */
function makeRegistrySpy(): Pick<
  ExpertsRegistry,
  'refresh' | 'list' | 'setEnabled'
> {
  return {
    refresh: vi.fn(async (): Promise<void> => {}),
    list: vi.fn((): ExpertEntry[] => []),
    setEnabled: vi.fn(async (): Promise<void> => {}),
  }
}

/** tools.ts 八员夹具（registry 全 spy；toolsSchemas/skills 同 spy——任一被触达即暴露）。 */
function makeToolsSpy() {
  const registry = makeRegistrySpy()
  const toolsSchemas = vi.fn(
    (_scope?: Parameters<ToolsSchemasReader>[0]) => undefined,
  )
  const skillsList = vi.fn(async () => [])
  const deps: ExpertToolsDeps = {
    registry: registry as ExpertsRegistry,
    userRoot: () => 'Z:\\unused-prevalidate',
    toolsSchemas,
    skills: () => ({ list: skillsList }) satisfies SkillsListFace,
    agentPresets: () => ({
      list: async () => [],
      acquireScope: async (): Promise<never> => {
        throw new Error('agentPresets scope not exercised in this test')
      },
    }),
  }
  const tools = Object.fromEntries(
    createExpertTools(deps).map((t) => [t.name, t]),
  )
  return { tools, registry, toolsSchemas, skillsList }
}

/** 委派路径 fake 正门（dispatch.test.ts 同型——startActivation spy 零调用即未触达）。 */
function makeDelegateSpy() {
  const registry: ExpertsService = {
    get: () => {
      throw new Error('registry.get not exercised in this test')
    },
    list: () => [],
    registerRoot: () => {},
    setEnabled: async () => {},
  }
  const startActivation = vi.fn(async (spec: SubagentActivationSpec) => {
    void spec
    const messageId = 'msg-1' as NonNullable<SubagentActivation['messageId']>
    const activation: SubagentActivation & { messageId: typeof messageId } = {
      childId: SessionId('child-1'),
      name: 'child-1',
      messageId,
      result: Promise.resolve(FAKE_RESULT),
      dispose: async () => undefined,
    }
    return activation
  })
  const subagents: SubagentsStartFace = { startActivation }
  const tool = createDelegateExpertTool({
    registry,
    subagents,
    panel: new ExpertRunPanelState(),
    provider: 'spawn',
  })
  const exec = {
    agent: { session: { id: 'parent-session' } },
    signal: new AbortController().signal,
  } as ToolRunContext
  return { tool, startActivation, exec }
}

// ---------------------------------------------------------------------------
// 九员用例：形状违规 → ToolArgsError，依赖缝零调用
// ---------------------------------------------------------------------------

describe('九员 defineTool 前置校验：已声明键形状违规 → ToolArgsError、执行体未触达', () => {
  /** 具名工具守卫收窄（替代非空断言 !——守卫失败即测试失败） */
  function toolOf(
    tools: Record<string, ExpertToolDefinition>,
    name: string,
  ): ExpertToolDefinition {
    const t = tools[name]
    if (t === undefined) throw new Error(`expected tool registered: ${name}`)
    return t
  }

  it('recruit_expert：必填字符串 title 给数字 → ToolArgsError，registry 零触达（不落盘）', async () => {
    const { tools, registry } = makeToolsSpy()
    await expect(
      toolOf(tools, 'recruit_expert').execute({
        name: 'code-reviewer',
        title: 123,
        description: 'Runs code review on diffs.',
        tools: ['read'],
        target: 'user',
        personaMd: '## 职责\nreview code\n',
      }),
    ).rejects.toThrow(ToolArgsError)
    expect(registry.refresh).not.toHaveBeenCalled()
    expect(registry.list).not.toHaveBeenCalled()
    expect(registry.setEnabled).not.toHaveBeenCalled()
  })

  it('update_expert：必填数组 tools 给数字 → ToolArgsError，registry 零触达', async () => {
    const { tools, registry } = makeToolsSpy()
    await expect(
      toolOf(tools, 'update_expert').execute({
        name: 'code-reviewer',
        title: '资深评审',
        description: 'Runs code review on diffs.',
        tools: 123,
        personaMd: '## 职责\nreview code\n',
      }),
    ).rejects.toThrow(ToolArgsError)
    expect(registry.refresh).not.toHaveBeenCalled()
    expect(registry.list).not.toHaveBeenCalled()
    expect(registry.setEnabled).not.toHaveBeenCalled()
  })

  it('rename_expert：必填字符串 from 给数字 → ToolArgsError，registry 零触达', async () => {
    const { tools, registry } = makeToolsSpy()
    await expect(
      toolOf(tools, 'rename_expert').execute({
        from: 123,
        to: 'renamed-reviewer',
      }),
    ).rejects.toThrow(ToolArgsError)
    expect(registry.refresh).not.toHaveBeenCalled()
    expect(registry.list).not.toHaveBeenCalled()
    expect(registry.setEnabled).not.toHaveBeenCalled()
  })

  it('enable_expert：必填键 name 缺席 → ToolArgsError，setEnabled 零调用', async () => {
    const { tools, registry } = makeToolsSpy()
    await expect(toolOf(tools, 'enable_expert').execute({})).rejects.toThrow(
      ToolArgsError,
    )
    expect(registry.setEnabled).not.toHaveBeenCalled()
    expect(registry.refresh).not.toHaveBeenCalled()
  })

  it('disable_expert：必填键 name 缺席 → ToolArgsError，setEnabled 零调用', async () => {
    const { tools, registry } = makeToolsSpy()
    await expect(toolOf(tools, 'disable_expert').execute({})).rejects.toThrow(
      ToolArgsError,
    )
    expect(registry.setEnabled).not.toHaveBeenCalled()
    expect(registry.refresh).not.toHaveBeenCalled()
  })

  // list 三员无已声明键（parameters 空映射）：入参根 object 类型属前置校验面
  // （非对象根原样透传给官方校验，ToolArgsError 由 defineTool 抛——tools.ts
  // withUnknownKeyDrop 注释裁决），与「未知键被拒」无关。
  it('list_experts：非对象根入参 → ToolArgsError，registry.list 零调用', async () => {
    const { tools, registry } = makeToolsSpy()
    await expect(
      toolOf(tools, 'list_experts').execute('not-an-object'),
    ).rejects.toThrow(ToolArgsError)
    expect(registry.list).not.toHaveBeenCalled()
  })

  it('list_tools：非对象根入参 → ToolArgsError，toolsSchemas 零调用', async () => {
    const { tools, toolsSchemas } = makeToolsSpy()
    await expect(
      toolOf(tools, 'list_tools').execute(['not', 'an', 'object']),
    ).rejects.toThrow(ToolArgsError)
    expect(toolsSchemas).not.toHaveBeenCalled()
  })

  it('list_skills：非对象根入参 → ToolArgsError，skills.list 零调用', async () => {
    const { tools, skillsList } = makeToolsSpy()
    await expect(toolOf(tools, 'list_skills').execute(123)).rejects.toThrow(
      ToolArgsError,
    )
    expect(skillsList).not.toHaveBeenCalled()
  })

  it('delegate_expert：必填字符串 expert 给数字 → ToolArgsError，startActivation 零调用（零派发）', async () => {
    const { tool, startActivation, exec } = makeDelegateSpy()
    await expect(
      tool.execute({ expert: 123, task: '评审 dispatch.ts' }, exec),
    ).rejects.toThrow(ToolArgsError)
    expect(startActivation).not.toHaveBeenCalled()
  })
})
