// register.ts 单测（bug 工具族注册缝——评审 B P1-b 覆盖真空补齐 + 审计  归拢键修口，
// 与 forge-paths.test 同族对称）：① createBugProjectIdResolver 两腿解析（projectKeyOf
// 派生——worktree cwd 归拢主根键 / main 行 normalizeFsPath 归一匹配——零 core 退路
// ；全链 miss = undefined）；② registerBugTools 的 ctx.tools.register 缺席 → warn +
// no-op 降级（在场地假 → 五员注册 + unmount 全撤回 + 单员异常隔离）。
// 替身纪律：替身落 DomainDb repos 端口缝（测试侧组合根构造——零生产口）。
import { describe, expect, it, vi } from 'vitest'
import { toolRunCtx } from '../../tests/support/agent-session.js'
import { projectKeyOf } from '@dsh-forge/lib-path'
import type { BugCard } from '@dsh-forge/lib-api'
import { createBugTools, type BugToolsServiceFace } from './bug-tools.js'
import type { BugProjectIdDbFace } from './register.js'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import {
  createBugProjectIdResolver,
  registerBugTools,
  withUnknownKeyDrop,
} from './register.js'

function fakeDb(input: {
  byKey?: Record<string, { id: string }>
  mains?: Record<string, string>
}): BugProjectIdDbFace {
  return {
    repos: {
      projects: {
        getByKey: (key: string) => input.byKey?.[key],
        list: () => [
          ...Object.values(input.byKey ?? {}),
          ...Object.keys(input.mains ?? {}).map((id) => ({ id })),
        ],
      },
      workspaces: {
        getMain: (projectId: string) => {
          const wsPath = input.mains?.[projectId]
          return wsPath === undefined ? undefined : { wsPath }
        },
      },
    },
  }
}

/** porcelain 桩：git worktree list --porcelain 输出形状（主检出行恒先列） */
const PORCELAIN_WS_FIRST =
  'worktree X:/ws\n\nworktree X:/ws/.forge/worktrees/wt\n'

function serviceFace(
  overrides: Partial<BugToolsServiceFace>,
): BugToolsServiceFace {
  return {
    registerBug: vi.fn(),
    resolveBug: vi.fn(),
    updateBug: vi.fn(),
    getBug: vi.fn(),
    listBugs: vi.fn(),
    ...overrides,
  }
}

describe('createBugProjectIdResolver（两腿解析——零 core 退路）', () => {
  it('腿①：projectKeyOf 派生键 getByKey 命中即返回', async () => {
    const db = fakeDb({
      byKey: { [projectKeyOf('X:/ws')]: { id: 'p-key' } },
      mains: { 'p-key': 'X:/nowhere' },
    })
    const resolve = createBugProjectIdResolver({ db })
    await expect(resolve('X:/ws')).resolves.toBe('p-key')
  })

  it('腿①-worktree：marker cwd 归拢主根键命中（审计 M6——porcelain 现查，主根行先列）', async () => {
    const db = fakeDb({
      byKey: { [projectKeyOf('X:\\ws')]: { id: 'p-wt' } },
    })
    const runner = vi.fn(() => PORCELAIN_WS_FIRST)
    const diag = vi.fn()
    const resolve = createBugProjectIdResolver({
      db,
      gitPorcelain: runner,
      diag,
    })
    await expect(resolve('X:\\ws\\.forge\\worktrees\\wt')).resolves.toBe('p-wt')
    expect(runner).toHaveBeenCalledTimes(1)
    expect(diag).toHaveBeenCalledWith(
      expect.stringContaining('归拢主根键'),
      'info',
    )
  })

  it('腿①-worktree fail-soft：git 探针抛错 → 回退 cwd 键（行为同修口前）+ 回退留痕', async () => {
    const db = fakeDb({
      byKey: {
        [projectKeyOf('X:\\ws\\.forge\\worktrees\\wt')]: { id: 'p-fb' },
      },
    })
    const runner = vi.fn(() => {
      throw new Error('git absent')
    })
    const diag = vi.fn()
    const resolve = createBugProjectIdResolver({
      db,
      gitPorcelain: runner,
      diag,
    })
    await expect(resolve('X:\\ws\\.forge\\worktrees\\wt')).resolves.toBe('p-fb')
    expect(diag).toHaveBeenCalledWith(
      expect.stringContaining('fail-soft'),
      'warn',
    )
  })

  it('腿①-worktree 非本仓清单（cwd 不属条目子树）→ fail-soft 回退 cwd 键', async () => {
    const db = fakeDb({
      byKey: {
        [projectKeyOf('X:\\ws\\.forge\\worktrees\\wt')]: { id: 'p-foreign' },
      },
    })
    const resolve = createBugProjectIdResolver({
      db,
      gitPorcelain: () => 'worktree Z:/other/repo\n',
    })
    await expect(resolve('X:\\ws\\.forge\\worktrees\\wt')).resolves.toBe(
      'p-foreign',
    )
  })

  it('腿②：派生键 miss → main 行 normalizeFsPath 归一匹配（主检出行直配）', async () => {
    const db = fakeDb({
      byKey: {},
      mains: { 'p-main': 'X:\\ws\\.forge\\worktrees\\wt\\' },
    })
    const resolve = createBugProjectIdResolver({ db, gitPorcelain: () => '' })
    await expect(resolve('X:/ws/.forge/worktrees/wt')).resolves.toBe('p-main')
  })

  it('AC5：db 缺席（旧 core 退路形态）→ undefined（typed 拒的解析半边——零 core 委托）', async () => {
    const resolve = createBugProjectIdResolver({ db: undefined })
    await expect(resolve('X:/ws/core/')).resolves.toBeUndefined()
  })

  it('全链 miss → undefined（db 无命中——工具面 typed 拒语义的解析半边）', async () => {
    const resolve = createBugProjectIdResolver({
      db: fakeDb({ byKey: {}, mains: {} }),
    })
    await expect(resolve('X:/unregistered')).resolves.toBeUndefined()
  })
})

describe('worktree cwd record_bug 全链（审计 M6）', () => {
  it('worktree cwd 会话 record_bug → 归拢主根键命中项目行，服务收主根 projectId（不再 ERR_WORKSPACE_NOT_REGISTERED）', async () => {
    const db = fakeDb({
      byKey: { [projectKeyOf('X:\\ws')]: { id: 'p-wt' } },
    })
    const registerBug = vi.fn().mockResolvedValue({
      card: { bugId: 'b-wt', bugStatus: 'open', summary: 's' },
      errorTypeSuggestions: [],
    })
    const tools = Object.fromEntries(
      createBugTools({
        bugs: () => serviceFace({ registerBug }),
        resolveProjectId: createBugProjectIdResolver({
          db,
          gitPorcelain: () => PORCELAIN_WS_FIRST,
        }),
      }).map((t) => [t.name, t]),
    )
    const exec = toolRunCtx('X:\\ws\\.forge\\worktrees\\wt', 's1')
    await tools['record_bug']!.execute(
      {
        summary: 's',
        bug_desc: 'd',
        trigger_desc: 't',
        expected: 'e',
        actual: 'a',
      },
      exec,
    )
    expect(registerBug).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'p-wt' }),
    )
  })
})

describe('withUnknownKeyDrop（注册缝未知键丢弃——bug 五员与 forge-paths 双员两处注册入口共用的单源包装）', () => {
  const ROGUE = '__rogue_unknown_key__'

  type SpyArgs = { bug_id?: string } | string | readonly string[]

  function spyTool(): { seen: SpyArgs[]; wrapped: ToolDefinition } {
    const seen: SpyArgs[] = []
    const inner: ToolDefinition = {
      name: 'spy_tool',
      description: 'spy',
      parameters: {
        type: 'object',
        properties: { bug_id: { type: 'string', description: 'b' } },
        required: ['bug_id'],
      },
      output: { schema: {}, render: () => [] },
      execute: async (args) => {
        seen.push(args as SpyArgs)
        return {}
      },
    }
    return { seen, wrapped: withUnknownKeyDrop(inner) }
  }

  it('对象根剥未声明键后传内层；含未知键的调用不拒绝', async () => {
    const { seen, wrapped } = spyTool()
    await expect(
      wrapped.execute(
        { bug_id: 'b-1', [ROGUE]: true },
        toolRunCtx(undefined, 's1'),
      ),
    ).resolves.toEqual({})
    expect(seen).toEqual([{ bug_id: 'b-1' }]) // 执行体收到的入参不含 parameters 未声明的键
  })

  it('非对象根（含数组）原样透传——前置校验面语义不回归（ToolArgsError 仍由工具层抛）', async () => {
    const { seen, wrapped } = spyTool()
    await wrapped.execute('nope', toolRunCtx(undefined, 's1'))
    await wrapped.execute(['x'], toolRunCtx(undefined, 's1'))
    expect(seen).toEqual(['nope', ['x']])
  })

  it('bug 五员经 registerBugTools 注册后逐员含未知键调用不被拒绝', async () => {
    const card: BugCard = {
      bugId: 'b-1',
      summary: 's',
      bugDesc: 'd',
      triggerDesc: 't',
      expected: 'e',
      actual: 'a',
      bugStatus: 'open',
      reporter: 'tester',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }
    const service = serviceFace({
      registerBug: async () => ({ card, errorTypeSuggestions: [] }),
      resolveBug: async () => card,
      updateBug: async () => card,
      getBug: async () => ({ card }),
      listBugs: async () => [card],
    })
    const registered: ToolDefinition[] = []
    const ctx = {
      tools: {
        register: (d: ToolDefinition) => {
          registered.push(d)
          return () => {}
        },
      },
    }
    const handle = registerBugTools(
      ctx,
      {
        db: fakeDb({ byKey: { [projectKeyOf('X:\\ws')]: { id: 'p-1' } } }),
        bugs: () => service,
      },
      () => {},
    )
    const exec = toolRunCtx('X:\\ws', 's1')
    const MIN_ARGS: Record<string, Record<string, string>> = {
      record_bug: {
        summary: 's',
        bug_desc: 'd',
        trigger_desc: 't',
        expected: 'e',
        actual: 'a',
      },
      resolve_bug: {
        bug_id: 'b-1',
        outcome: 'closed',
        close_kind: 'not-a-bug',
        close_reason: 'r',
      },
      update_bug: { bug_id: 'b-1', note: 'n' },
      get_bug: { bug_id: 'b-1' },
      list_bugs: {},
    }
    try {
      expect(registered).toHaveLength(5)
      for (const tool of registered) {
        await expect(
          tool.execute({ ...MIN_ARGS[tool.name]!, [ROGUE]: true }, exec),
        ).resolves.toBeInstanceOf(Object)
      }
    } finally {
      handle.dispose()
    }
  })
})

describe('registerBugTools（官方 tools 缝注册）', () => {
  it('register 缝缺席 = 零注册 + warn 留痕（no-op disposer——调用方零分支）', () => {
    const diag = vi.fn()
    const handle = registerBugTools(
      {},
      { db: undefined, bugs: () => undefined },
      diag,
    )
    expect(() => handle.dispose()).not.toThrow()
    expect(diag).toHaveBeenCalledWith(
      expect.stringContaining('ctx.tools.register 缺席'),
      'warn',
    )
  })

  it('tools 面在场 → bug 五员经 ctx.tools.register 注册 + unmount 全撤回', () => {
    const registered: string[] = []
    const ctx = {
      tools: {
        register: (d: { name: string }) => {
          registered.push(d.name)
          return () => {
            registered.splice(registered.indexOf(d.name), 1)
          }
        },
      },
    }
    const diag = vi.fn()
    const handle = registerBugTools(
      ctx,
      { db: undefined, bugs: () => undefined },
      diag,
    )
    expect(registered).toEqual([
      'record_bug',
      'resolve_bug',
      'update_bug',
      'get_bug',
      'list_bugs',
    ])
    expect(diag).toHaveBeenCalledWith(
      expect.stringContaining('bug 工具族注册完成：5 员'),
      'info',
    )
    handle.dispose()
    expect(registered).toEqual([])
  })

  it('单员 register 抛 → error diag 留痕，其余员照常注册（异常隔离）', () => {
    const registered: string[] = []
    const ctx = {
      tools: {
        register: (d: { name: string }) => {
          if (d.name === 'resolve_bug') throw new Error('gate')
          registered.push(d.name)
          return () => {}
        },
      },
    }
    const diag = vi.fn()
    const handle = registerBugTools(
      ctx,
      { db: undefined, bugs: () => undefined },
      diag,
    )
    expect(registered).toEqual([
      'record_bug',
      'update_bug',
      'get_bug',
      'list_bugs',
    ])
    expect(diag).toHaveBeenCalledWith(
      expect.stringContaining('bug tool register failed (resolve_bug)'),
      'error',
    )
    expect(() => handle.dispose()).not.toThrow()
  })
})
