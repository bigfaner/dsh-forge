// bug 五 tool 单测（plugin-project bug 工具面）：参数防御收窄 + cwd→projectId 路由
// （typed ERR_WORKSPACE_NOT_REGISTERED）+ 服务缝透传（session 键注入/缺席降级）+ 返回面
// 形状（{cards}/{card} 对象包装——bug d8374afd/aac1a701 同族教训：裸值被 output schema 拒）
// + render 面投影文本 + defineTool 前置校验（已声明键形状违规——ToolArgsError 拒、执行体未触达）。
import { describe, expect, it, vi } from 'vitest'
import { agentSession, firstText } from '../../tests/support/agent-session.js'
import { normalizeFsPath } from '@dsh-forge/lib-path'
import {
  ToolArgsError,
  type ToolDefinition,
  type ToolOutputDefinition,
} from '@deepseek-ai/dsh-tools'
import { createBugTools, type BugToolsServiceFace } from './bug-tools.js'
import { WorkspaceNotRegisteredError, type BugToolExecFace } from './session.js'
import type { BugCard, RegisterBugResult } from '@dsh-forge/lib-api'

/** 注册面 tool 定义（官方 ToolDefinition 类型子面——defineTool 产物直接赋值、零强转；
 * execute 的 exec 收窄为本插件 BugToolExecFace 结构子面（官方 ToolRunContext 结构兼容），
 * args/返回值位取官方 execute 签名——经索引访问引用不落字面，方法参数双变可赋）。 */
type BugToolArgs = Parameters<ToolDefinition['execute']>[0]

type BugToolFace = Pick<
  ToolDefinition,
  'name' | 'description' | 'parameters' | 'output'
> & {
  execute(args: BugToolArgs, exec: BugToolExecFace): Promise<BugToolValue>
}

type BugToolValue =
  ReturnType<ToolDefinition['execute']> extends Promise<infer V> ? V : never

type RenderValue = Parameters<ToolOutputDefinition['render']>[1]
type JsonBugCard = BugCard & RenderValue

const must = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) throw new Error(`missing schema node: ${what}`)
  return value
}

const cardOf = (bugId: string, over: Partial<BugCard> = {}): JsonBugCard => ({
  bugId,
  summary: `bug ${bugId}`,
  bugDesc: 'desc',
  triggerDesc: 'trigger',
  expected: 'expected',
  actual: 'actual',
  bugStatus: 'open',
  reporter: 'tester',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...over,
})

/** bugs 服务替身（BugToolsServiceFace 五工具消费面全量构造——vi.fn 调用面外露供断言） */
function bugsStub(): BugToolsServiceFace & {
  registerBug: ReturnType<typeof vi.fn>
  resolveBug: ReturnType<typeof vi.fn>
  updateBug: ReturnType<typeof vi.fn>
  getBug: ReturnType<typeof vi.fn>
  listBugs: ReturnType<typeof vi.fn>
} {
  const registerBug = vi.fn().mockResolvedValue({
    card: cardOf('b1'),
    errorTypeSuggestions: ['race-condition'],
  } satisfies RegisterBugResult)
  const resolveBug = vi
    .fn()
    .mockResolvedValue(
      cardOf('b1', { bugStatus: 'fixed', commitHash: 'abc1234' }),
    )
  const updateBug = vi.fn().mockResolvedValue(
    cardOf('b1', {
      summary: 'revised',
      updatedAt: '2026-01-02T00:00:00.000Z',
    }),
  )
  const getBug = vi.fn().mockResolvedValue({ card: cardOf('b1') })
  const listBugs = vi.fn().mockResolvedValue([cardOf('b1'), cardOf('b2')])
  return { registerBug, resolveBug, updateBug, getBug, listBugs }
}

/** 装配 + 会话桩（cwd = Z:\proj ↔ projectId = p1） */
function harness() {
  const stub = bugsStub()
  const deps = {
    bugs: () => stub,
    resolveProjectId: (cwd: string) =>
      normalizeFsPath(cwd) === 'z:/proj' ? 'p1' : undefined,
  }
  const tools = Object.fromEntries(
    createBugTools(deps).map((t) => [t.name, t]),
  ) as Record<string, BugToolFace>
  const toolOf = (name: string): BugToolFace => {
    const tool = tools[name]
    if (tool === undefined) throw new Error(`bug tool not registered: ${name}`)
    return tool
  }
  const exec = (cwd = 'Z:\\proj', sessionId = 's1') => ({
    agent: agentSession(cwd, sessionId),
  })
  return { stub, toolOf, exec }
}

describe('bug 工具族装配', () => {
  it('五员注册名 = worker allowlist 四名词 + update_bug（主会话专属；snake_case 单源锚）', () => {
    expect(
      createBugTools({
        bugs: () => bugsStub(),
        resolveProjectId: () => 'p1',
      }).map((t) => t.name),
    ).toEqual([
      'record_bug',
      'resolve_bug',
      'update_bug',
      'get_bug',
      'list_bugs',
    ])
  })
})

describe('record_bug', () => {
  it('五必填 + 会话键注入 + 可选字段映射（suspected→suspected / error_type→errorType）', async () => {
    const { stub, toolOf, exec } = harness()
    const r = (await toolOf('record_bug').execute(
      {
        summary: 's',
        bug_desc: 'd',
        trigger_desc: 't',
        expected: 'e',
        actual: 'a',
        suspected: 'f.ts:1',
        error_type: 'race-condition',
        recurrence_of: 'b0',
      },
      exec('Z:\\proj', 's9'),
    )) as RegisterBugResult
    expect(r.card.bugId).toBe('b1')
    expect(stub.registerBug).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'p1',
        summary: 's',
        suspected: 'f.ts:1',
        errorType: 'race-condition',
        recurrenceOf: 'b0',
        reportSessionId: 's9',
      }),
    )
  })

  it('非 agent 会话（空 sessionId）= reportSessionId 键缺席降级', async () => {
    const { stub, toolOf, exec } = harness()
    await toolOf('record_bug').execute(
      {
        summary: 's',
        bug_desc: 'd',
        trigger_desc: 't',
        expected: 'e',
        actual: 'a',
      },
      exec('Z:\\proj', ''),
    )
    expect(stub.registerBug).toHaveBeenCalledWith(
      expect.not.objectContaining({ reportSessionId: expect.anything() }),
    )
  })

  it('cwd 无匹配项目 → typed ERR_WORKSPACE_NOT_REGISTERED；summary 空串拒', async () => {
    const { toolOf, exec } = harness()
    const base = {
      bug_desc: 'd',
      trigger_desc: 't',
      expected: 'e',
      actual: 'a',
    }
    await expect(
      toolOf('record_bug').execute(
        { summary: 's', ...base },
        exec('Z:\\other'),
      ),
    ).rejects.toBeInstanceOf(WorkspaceNotRegisteredError)
    await expect(
      toolOf('record_bug').execute({ summary: '', ...base }, exec()),
    ).rejects.toThrow(/summary/)
  })
})

describe('resolve_bug', () => {
  it('fixed 分支透传 commit_hash/fix_approach + fixSessionId；unresolved 分支透传 reason', async () => {
    const { stub, toolOf, exec } = harness()
    await toolOf('resolve_bug').execute(
      {
        bug_id: 'b1',
        outcome: 'fixed',
        commit_hash: 'abc1234',
        fix_approach: 'approach',
      },
      exec(),
    )
    expect(stub.resolveBug).toHaveBeenLastCalledWith(
      expect.objectContaining({
        projectId: 'p1',
        bugId: 'b1',
        outcome: 'fixed',
        commitHash: 'abc1234',
        fixApproach: 'approach',
        fixSessionId: 's1',
      }),
    )
    await toolOf('resolve_bug').execute(
      {
        bug_id: 'b1',
        outcome: 'unresolved',
        unresolved_reason: 'cannot repro',
      },
      exec(),
    )
    expect(stub.resolveBug).toHaveBeenLastCalledWith(
      expect.objectContaining({
        outcome: 'unresolved',
        unresolvedReason: 'cannot repro',
      }),
    )
  })

  it('output 形状 = {card} 对象包装（bug aac1a701：裸 card 与 output schema 漂移）', async () => {
    const { toolOf, exec } = harness()
    const r = (await toolOf('resolve_bug').execute(
      { bug_id: 'b1', outcome: 'fixed', commit_hash: 'abc1234' },
      exec(),
    )) as { card?: BugCard }
    expect('card' in r).toBe(true)
    expect(r.card?.bugStatus).toBe('fixed')
  })

  it('outcome 词表外拒', async () => {
    const { toolOf, exec } = harness()
    await expect(
      toolOf('resolve_bug').execute(
        { bug_id: 'b1', outcome: 'wontfix' },
        exec(),
      ),
    ).rejects.toThrow(/outcome/)
  })

  it('closed 分支透传 close_kind/close_reason/duplicate_of + fixSessionId（commit_hash 不必带——透传缺席键）', async () => {
    const { stub, toolOf, exec } = harness()
    await toolOf('resolve_bug').execute(
      {
        bug_id: 'b1',
        outcome: 'closed',
        close_kind: 'duplicate',
        close_reason: '同 b0',
        duplicate_of: 'b0',
      },
      exec('Z:\\proj', 's9'),
    )
    expect(stub.resolveBug).toHaveBeenLastCalledWith(
      expect.objectContaining({
        projectId: 'p1',
        bugId: 'b1',
        outcome: 'closed',
        closeKind: 'duplicate',
        closeReason: '同 b0',
        duplicateOf: 'b0',
        fixSessionId: 's9',
      }),
    )
    await toolOf('resolve_bug').execute(
      {
        bug_id: 'b1',
        outcome: 'closed',
        close_kind: 'not-a-bug',
        close_reason: '非代码问题',
      },
      exec('Z:\\proj', ''),
    )
    expect(stub.resolveBug).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ fixSessionId: expect.anything() }),
    )
    expect(stub.resolveBug).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ commitHash: expect.anything() }),
    )
  })
})

describe('update_bug', () => {
  it('蛇形参 → 驼峰透传 + 会话键注入（session_id 服务端解析——不手填工具参）', async () => {
    const { stub, toolOf, exec } = harness()
    await toolOf('update_bug').execute(
      {
        bug_id: 'b1',
        note: '根因改判',
        summary: 'revised',
        bug_desc: 'd2',
        trigger_desc: 't2',
        expected: 'e2',
        actual: 'a2',
        suspected: 'f.ts:2',
        error_type: 'api',
        recurrence_of: 'b0',
      },
      exec('Z:\\proj', 's9'),
    )
    expect(stub.updateBug).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'p1',
        bugId: 'b1',
        note: '根因改判',
        summary: 'revised',
        bugDesc: 'd2',
        triggerDesc: 't2',
        expected: 'e2',
        actual: 'a2',
        suspected: 'f.ts:2',
        errorType: 'api',
        recurrenceOf: 'b0',
      }),
      { sessionId: 's9' },
    )
  })

  it('缺席字段 = 键缺席（保持原值）；recurrence_of 空串 = null（摘链）；suspected 空串 = 置空；session 键缺席降级', async () => {
    const { stub, toolOf, exec } = harness()
    await toolOf('update_bug').execute(
      { bug_id: 'b1', note: '摘链', recurrence_of: '', suspected: '' },
      exec('Z:\\proj', ''),
    )
    expect(stub.updateBug).toHaveBeenCalledWith({
      projectId: 'p1',
      bugId: 'b1',
      note: '摘链',
      suspected: '',
      recurrenceOf: null,
    })
  })

  it('output 形状 = {card} 对象包装 + render 投影 updated 文本', async () => {
    const { toolOf, exec } = harness()
    const r = (await toolOf('update_bug').execute(
      { bug_id: 'b1', note: 'n' },
      exec(),
    )) as { card?: BugCard }
    expect('card' in r).toBe(true)
    const out = toolOf('update_bug').output.render(
      {},
      { card: cardOf('b1', { summary: 'revised' }) },
    )
    expect(firstText(out)).toContain('✓ Bug updated')
    expect(firstText(out)).toContain('revised')
  })

  it('cwd 无匹配项目 → typed ERR_WORKSPACE_NOT_REGISTERED；note 缺席拒', async () => {
    const { toolOf, exec } = harness()
    await expect(
      toolOf('update_bug').execute(
        { bug_id: 'b1', note: 'n' },
        exec('Z:\\other'),
      ),
    ).rejects.toBeInstanceOf(WorkspaceNotRegisteredError)
    await expect(
      toolOf('update_bug').execute({ bug_id: 'b1' }, exec()),
    ).rejects.toThrow(/note/)
  })
})

describe('get_bug / list_bugs', () => {
  it('get_bug 透传 bug_id', async () => {
    const { stub, toolOf, exec } = harness()
    await toolOf('get_bug').execute({ bug_id: 'b1' }, exec())
    expect(stub.getBug).toHaveBeenCalledWith({ projectId: 'p1', bugId: 'b1' })
  })

  it('get_bug render 含五字段与终态字段全文（bug_desc/trigger_desc/expected/actual/fix_approach/unresolved_reason/close_reason——AC 8：不止卡片头）', async () => {
    const { toolOf, exec } = harness()
    await toolOf('get_bug').execute({ bug_id: 'b1' }, exec())
    const open = toolOf('get_bug').output.render(
      {},
      {
        card: cardOf('b1', {
          bugDesc: '完整描述全文',
          triggerDesc: '复现步骤全文',
          expected: '期望行为全文',
          actual: '实际行为全文',
        }),
      },
    )
    expect(firstText(open)).toContain('bug_desc: 完整描述全文')
    expect(firstText(open)).toContain('trigger_desc: 复现步骤全文')
    expect(firstText(open)).toContain('expected: 期望行为全文')
    expect(firstText(open)).toContain('actual: 实际行为全文')
    const fixed = toolOf('get_bug').output.render(
      {},
      {
        card: cardOf('b1', { bugStatus: 'fixed', fixApproach: '修复思路全文' }),
      },
    )
    expect(firstText(fixed)).toContain('fix_approach: 修复思路全文')
    const unresolved = toolOf('get_bug').output.render(
      {},
      {
        card: cardOf('b1', {
          bugStatus: 'unresolved',
          unresolvedReason: '无法复现全文',
        }),
      },
    )
    expect(firstText(unresolved)).toContain('unresolved_reason: 无法复现全文')
    const closed = toolOf('get_bug').output.render(
      {},
      {
        card: cardOf('b1', {
          bugStatus: 'closed',
          closeKind: 'not-a-bug',
          closeReason: '非代码问题全文',
        }),
      },
    )
    expect(firstText(closed)).toContain('close_reason: 非代码问题全文')
  })

  it('get_bug render 含 revisions 修订留痕（seq 升序、revised_at、fields_changed、note 原样；零修订显式空态）', () => {
    const { toolOf } = harness()
    const withRev = toolOf('get_bug').output.render(
      {},
      {
        card: cardOf('b1'),
        revisions: [
          {
            bugId: 'b1',
            revisionSeq: 1,
            revisedAt: '2026-11-29T01:00:00.000Z',
            fieldsChangedJson: JSON.stringify({ bugDesc: '旧描述 → 新描述' }),
            note: '第一次修正',
          },
          {
            bugId: 'b1',
            revisionSeq: 2,
            revisedAt: '2026-11-29T02:00:00.000Z',
            fieldsChangedJson: JSON.stringify({ expected: '期望A → 期望B' }),
            note: '第二次修正',
            sessionId: 's-main',
          },
        ],
      },
    )
    expect(firstText(withRev)).toContain('revision_seq: 1')
    expect(firstText(withRev)).toContain('revised_at: 2026-11-29T01:00:00.000Z')
    expect(firstText(withRev)).toContain('第一次修正')
    expect(firstText(withRev)).toContain('旧描述 → 新描述')
    expect(firstText(withRev)).toContain('revision_seq: 2')
    expect(firstText(withRev)).toContain('第二次修正')
    // seq 升序：#1 行出现在 #2 行之前
    expect(firstText(withRev).indexOf('revision_seq: 1')).toBeLessThan(
      firstText(withRev).indexOf('revision_seq: 2'),
    )
    const noRev = toolOf('get_bug').output.render(
      {},
      { card: cardOf('b1'), revisions: [] },
    )
    expect(firstText(noRev)).toContain('revisions: none')
  })

  it('get_bug output schema 声明 revisions + 嵌套 chain/entries 行对象开放（bug 3e15f657——顶层严格、嵌套不剥键）', () => {
    const { toolOf } = harness()
    const schema = toolOf('get_bug').output.schema as {
      properties: Record<
        string,
        {
          type: string
          additionalProperties?: boolean
          items?: { type: string; additionalProperties?: boolean }
          properties?: {
            entries?: { items?: { additionalProperties?: boolean } }
          }
        }
      >
    }
    const revisions = must(schema.properties.revisions, 'revisions')
    expect(revisions).toMatchObject({
      type: 'array',
      items: { type: 'object', additionalProperties: true },
    })
    expect(revisions.type).toBe('array')
    expect(revisions.items?.type).toBe('object')
    expect(revisions.items?.additionalProperties).toBe(true)
    const chain = must(schema.properties.chain, 'chain')
    expect(chain.additionalProperties).toBe(true)
    const entries = must(chain.properties?.entries, 'entries')
    expect(entries.items?.additionalProperties).toBe(true)
  })

  it('get_bug closed(duplicate) 目标已 closed → 附载 duplicateTargetClosed + render 标注；目标 open / 目标读失败 → 不附载', async () => {
    const { stub, toolOf, exec } = harness()
    // 目标已 closed：主调用返回 closed(duplicate) 卡，目标现查返回 closed → 附载 + render 标注
    stub.getBug
      .mockResolvedValueOnce({
        card: cardOf('b1', {
          bugStatus: 'closed',
          closeKind: 'duplicate',
          closeReason: '同 b0',
          duplicateOf: 'b0',
        }),
      })
      .mockResolvedValueOnce({ card: cardOf('b0', { bugStatus: 'closed' }) })
    const r = (await toolOf('get_bug').execute({ bug_id: 'b1' }, exec())) as {
      duplicateTargetClosed?: string
    }
    expect(r.duplicateTargetClosed).toBe('b0')
    const out = toolOf('get_bug').output.render({}, r)
    expect(firstText(out)).toContain('目标已 closed')
    expect(firstText(out)).toContain('b0')
    // 目标仍 open：不附载
    stub.getBug
      .mockResolvedValueOnce({
        card: cardOf('b1', {
          bugStatus: 'closed',
          closeKind: 'duplicate',
          closeReason: '同 b0',
          duplicateOf: 'b0',
        }),
      })
      .mockResolvedValueOnce({ card: cardOf('b0') })
    const open = (await toolOf('get_bug').execute(
      { bug_id: 'b1' },
      exec(),
    )) as {
      duplicateTargetClosed?: string
    }
    expect(open.duplicateTargetClosed).toBeUndefined()
    // 目标读失败（悬空 fail-soft）：不附载不抛
    stub.getBug
      .mockResolvedValueOnce({
        card: cardOf('b1', {
          bugStatus: 'closed',
          closeKind: 'duplicate',
          closeReason: '同 b0',
          duplicateOf: 'b0',
        }),
      })
      .mockRejectedValueOnce(new Error('boom'))
    const failed = (await toolOf('get_bug').execute(
      { bug_id: 'b1' },
      exec(),
    )) as { duplicateTargetClosed?: string }
    expect(failed.duplicateTargetClosed).toBeUndefined()
    // 非 duplicate 行：零目标现查（getBug 恰一次）
    stub.getBug.mockClear().mockResolvedValue({ card: cardOf('b1') })
    await toolOf('get_bug').execute({ bug_id: 'b1' }, exec())
    expect(stub.getBug).toHaveBeenCalledTimes(1)
  })

  it('list_bugs 返回 {cards} 对象 + status/sort 词表与分页透传（status 接受 closed）', async () => {
    const { stub, toolOf, exec } = harness()
    const r = (await toolOf('list_bugs').execute(
      {
        status: ['open', 'fixed', 'closed'],
        sort: 'created',
        offset: 1,
        limit: 5,
      },
      exec(),
    )) as { cards: BugCard[] }
    expect(Array.isArray(r)).toBe(false)
    expect(r.cards).toHaveLength(2)
    expect(stub.listBugs).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'p1',
        status: ['open', 'fixed', 'closed'],
        sort: 'created',
        offset: 1,
        limit: 5,
      }),
    )
  })

  it('status/sort 词表外与负 offset 拒', async () => {
    const { toolOf, exec } = harness()
    await expect(
      toolOf('list_bugs').execute({ status: ['doing'] }, exec()),
    ).rejects.toThrow(/status/)
    await expect(
      toolOf('list_bugs').execute({ sort: 'newest' }, exec()),
    ).rejects.toThrow(/sort/)
    await expect(
      toolOf('list_bugs').execute({ offset: -1 }, exec()),
    ).rejects.toThrow(/offset/)
  })
})

describe('defineTool 前置校验（已声明键形状违规——七员用例之 bug 五员）', () => {
  // 只断言已声明键的形状违规（必填串给数字 / 必填键缺失），不断言未知键被拒（入参根开放）；
  // ToolArgsError 由 defineTool 官方前置校验抛出，执行体（服务缝 spy）零调用。
  it('record_bug：必填串给数字（summary: 123）→ ToolArgsError，registerBug 零调用', async () => {
    const { stub, toolOf, exec } = harness()
    await expect(
      toolOf('record_bug').execute(
        {
          summary: 123,
          bug_desc: 'd',
          trigger_desc: 't',
          expected: 'e',
          actual: 'a',
        },
        exec(),
      ),
    ).rejects.toThrow(ToolArgsError)
    expect(stub.registerBug).not.toHaveBeenCalled()
  })

  it('resolve_bug：必填键缺失（bug_id 缺席）→ ToolArgsError，resolveBug 零调用', async () => {
    const { stub, toolOf, exec } = harness()
    await expect(
      toolOf('resolve_bug').execute({ outcome: 'fixed' }, exec()),
    ).rejects.toThrow(ToolArgsError)
    expect(stub.resolveBug).not.toHaveBeenCalled()
  })

  it('update_bug：必填串给数字（note: 7）→ ToolArgsError，updateBug 零调用', async () => {
    const { stub, toolOf, exec } = harness()
    await expect(
      toolOf('update_bug').execute({ bug_id: 'b1', note: 7 }, exec()),
    ).rejects.toThrow(ToolArgsError)
    expect(stub.updateBug).not.toHaveBeenCalled()
  })

  it('get_bug：必填键缺失（bug_id 缺席）→ ToolArgsError，getBug 零调用', async () => {
    const { stub, toolOf, exec } = harness()
    await expect(toolOf('get_bug').execute({}, exec())).rejects.toThrow(
      ToolArgsError,
    )
    expect(stub.getBug).not.toHaveBeenCalled()
  })

  it('list_bugs：已声明键形状违规（offset 给字符串）→ ToolArgsError，listBugs 零调用', async () => {
    const { stub, toolOf, exec } = harness()
    await expect(
      toolOf('list_bugs').execute({ offset: '1' }, exec()),
    ).rejects.toThrow(ToolArgsError)
    expect(stub.listBugs).not.toHaveBeenCalled()
  })
})

describe('render 面', () => {
  it('成功值投影 ✓ 文本；list 空集投影 (no matching bugs)', () => {
    const { toolOf } = harness()
    const list = toolOf('list_bugs').output.render({}, { cards: [] })
    expect(firstText(list)).toContain('(no matching bugs)')
    const rec = toolOf('record_bug').output.render(
      {},
      { card: cardOf('b1'), errorTypeSuggestions: [] },
    )
    expect(firstText(rec)).toContain('✓ Bug registered (open)')
  })

  it('resolve_bug render 读 {card} 包装（bug b8d896ab）——投影 fixed 状态与 summary', () => {
    const { toolOf } = harness()
    const out = toolOf('resolve_bug').output.render(
      {},
      {
        card: cardOf('b1', {
          bugStatus: 'fixed',
          summary: 'guard rejects stale junction',
        }),
      },
    )
    expect(firstText(out)).toContain('✓ Bug backfilled (fixed)')
    expect(firstText(out)).toContain('guard rejects stale junction')
  })
})
