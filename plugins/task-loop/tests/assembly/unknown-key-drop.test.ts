// 注册缝未知键丢弃 + 装配 14 员可调用：
// ① 经 assembleTaskLoopToolFamily / registerToolFamily 装配的 14 员逐员调用，返回值通过
// 各自 output.schema 的官方校验（@deepseek-ai/dsh-tools validateJsonSchemaValue）；
// ② 含未知键的入参调用不被拒绝，执行体收到的入参不含 parameters 未声明的键；
// 注册链顺序：宿主 → 丢弃（withUnknownKeyDrop，最外层）→ 会话身份注入
// （withSessionIdentity）→ 事件准备 → 执行体。
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { validateJsonSchemaValue } from '@deepseek-ai/dsh-tools'
import { registerToolFamily, withUnknownKeyDrop } from '../../host/index.js'
import { necessarySeamsStub } from '../support/assembly-ctx.js'
import {
  assembleTaskLoopServices,
  type TaskLoopAssembly,
} from '../../host/assembly/default-assembly.js'
import {
  withSessionIdentity,
  type TaskToolDefinitionFace,
  type TaskToolExecFace,
} from '../../host/tools/faces.js'
import type { HostCtxFace } from '../../host/faces.js'
import type { ToolArgValue } from '../../host/tools/args.js'
import { agentStubOf } from '../support/assembly-ctx.js'

const ROGUE = '__rogue_unknown_key__'

type ToolArgs = Parameters<TaskToolDefinitionFace['execute']>[0]

function objectRootKeysOf(args: ToolArgs): string[] {
  if (typeof args !== 'object' || args === null)
    throw new Error('expected object root args')
  return Object.keys(args)
}

/** 每员最小入参（工具层前置校验必填键；域级拒绝走失败 DTO 返回，不抛）+ 未知键 */
const MIN_ARGS: Record<string, ToolArgs> = {
  add_tasks: {
    slug: 'alpha',
    tasks: [
      {
        local_id: '1',
        title: 'A',
        expert: 'feature-builder',
        tiers: ['function'],
        acceptance_criteria: ['验收判据'],
      },
    ],
  },
  submit_task: {
    slug: 'alpha',
    local_id: '1',
    result: 'blocked',
    blocked: { reason: 'r', kind: 'new-problem' },
    ac_results: [{ met: true, evidence: 'e' }],
  },
  review_task_ac: {
    slug: 'alpha',
    local_id: '1',
    results: [{ criterion: 'c1', met: true, evidence: 'e' }],
  },
  query_task: { slug: 'alpha', local_id: '1' },
  update_task: { slug: 'alpha', local_id: '1', priority: 'P1' },
  list_tasks: {},
  task_stats: {},
  transition_task: {
    slug: 'alpha',
    local_id: '1',
    to_status: 'suspended',
    reason: 'r',
  },
  requeue_task: { slug: 'alpha', local_id: '1', brief: '新简报', reason: 'r' },
  dispatch_task: { slug: 'gamma' },
  stop_task_loop: {},
  record_impl_checkpoint: { slug: 'alpha', mark: 'retro-done' },
  query_impl_checkpoints: { slug: 'alpha' },
  audit_efficiency: { slug: 'alpha' },
}

function execOf(home: string): TaskToolExecFace {
  return {
    agent: agentStubOf({ id: 'sess-1', cwd: home, append: () => {} }),
  }
}

function captureCtx(): {
  ctx: HostCtxFace
  registered: TaskToolDefinitionFace[]
} {
  const registered: TaskToolDefinitionFace[] = []
  const ctx: HostCtxFace = {
    ...necessarySeamsStub(),
    emit: () => {},
    tools: {
      register: (definition: TaskToolDefinitionFace) => {
        registered.push(definition)
        return () => {}
      },
    },
  }
  return { ctx, registered }
}

let home: string
let services: TaskLoopAssembly

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'task-loop-unknown-key-'))
  services = assembleTaskLoopServices({ home, dbFile: ':memory:' })!
})

describe('未知键丢弃包装语义与注册链顺序（宿主 → 丢弃 → 会话身份注入 → … → 执行体）', () => {
  it('丢弃在 withSessionIdentity 之外：内层执行体收到的入参无未知键、exec.sessionId 已注入', async () => {
    const seen: { args: ToolArgs; exec: TaskToolExecFace }[] = []
    const inner: TaskToolDefinitionFace = {
      name: 'spy_tool',
      description: 'spy',
      parameters: {
        type: 'object',
        properties: { slug: { type: 'string', description: 's' } },
      },
      output: { schema: { type: 'object' }, render: () => [] },
      execute: async (args, exec) => {
        seen.push({ args, exec })
        return {}
      },
    }
    // 与 index.ts registerToolFamily 完全同链的包装次序：丢弃最外层、身份注入其内
    const registered = withUnknownKeyDrop(withSessionIdentity(inner))
    const value = await registered.execute(
      { slug: 'alpha', [ROGUE]: true },
      { agent: agentStubOf({ id: 's9' }) },
    )
    expect(value).toEqual({})
    expect(seen).toHaveLength(1)
    expect(objectRootKeysOf(seen[0]!.args)).toEqual(['slug']) // 未知键已剥
    expect(seen[0]!.exec.sessionId).toBe('s9') // 身份注入在内层仍生效（丢弃未遮断）
  })

  it('非对象根原样透传（前置校验语义不回归——ToolArgsError 仍由工具层抛）', async () => {
    const { ctx, registered } = captureCtx()
    const family = registerToolFamily(ctx, services, () => {})
    family.dispose()
    const query = registered.find((t) => t.name === 'query_task')!
    await expect(query.execute('nope', execOf(home))).rejects.toThrow(
      /slug|object|arguments/i,
    )
  })
})

describe('装配 14 员逐员可调用 + 返回值过各自 output.schema 官方校验', () => {
  it('每员含未知键调用成功（不抛）且返回值通过 validateJsonSchemaValue 零违规', async () => {
    const { ctx, registered } = captureCtx()
    const family = registerToolFamily(ctx, services, () => {})
    try {
      expect(registered).toHaveLength(14)
      const exec = execOf(home)
      // 先落一只 in_progress 任务（submit_task 的 agent 面矩阵先验要求 in_progress）
      const addTasks = registered.find((t) => t.name === 'add_tasks')!
      const added = (await addTasks.execute(
        { ...(MIN_ARGS['add_tasks']! as { [K in string]: ToolArgValue }) },
        exec,
      )) as { ok: boolean }
      expect(added.ok).toBe(true)
      services.db.db
        .prepare(
          `UPDATE task_tasks SET task_status = 'in_progress', ac_json = ? WHERE slug = 'alpha' AND local_id = '1'`,
        )
        .run(JSON.stringify(['c1'])) // review_task_ac 判据须逐字命中任务定义判据
      for (const tool of registered) {
        const base: { [K in string]: ToolArgValue } =
          tool.name === 'add_tasks'
            ? {
                slug: 'alpha',
                tasks: [
                  {
                    local_id: '2',
                    title: 'B',
                    expert: 'feature-builder',
                    tiers: ['function'],
                    acceptance_criteria: ['验收判据'],
                  },
                ],
              }
            : (MIN_ARGS[tool.name]! as { [K in string]: ToolArgValue })
        const value = await tool.execute({ ...base, [ROGUE]: true }, exec) // 不抛 = 含未知键的调用不被拒绝
        const violations = validateJsonSchemaValue(tool.output.schema, value)
        expect({ tool: tool.name, violations }).toEqual({
          tool: tool.name,
          violations: [],
        })
      }
    } finally {
      family.dispose()
      services.dispose()
    }
  })
})
