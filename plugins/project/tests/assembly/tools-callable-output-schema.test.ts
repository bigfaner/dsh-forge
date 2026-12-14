// 装配 7 员可调用 + 返回值过各自 output.schema 官方校验（spec tool-contract-m4-project）：
// ① bug 五员经 registerBugTools（register.ts 注册入口）、forge-paths 双员经
//    registerForgePathsTools（forge-paths.ts 注册函数）注册后逐员调用，返回值通过各自
//    output.schema 的官方校验（@deepseek-ai/dsh-tools validateJsonSchemaValue）；
// ② 含未知键的入参调用不被拒绝，且 bug 五员执行体收到的入参不含 parameters 未声明的键
//    （服务缝替身捕获侧证）；丢弃包装单源 withUnknownKeyDrop（register.ts）为两处注册
//    入口共用——spy 直证丢弃语义与非对象根透传。
// 写法照 plugins/task-loop/tests/assembly/unknown-key-drop.test.ts（M3 判例同构）。
import { describe, expect, it } from 'vitest'
import {
  validateJsonSchemaValue,
  type ToolDefinition,
  type ToolRunContext,
} from '@deepseek-ai/dsh-tools'
import type {
  GetBugQuery,
  ListBugsQuery,
  RegisterBugInput,
  ResolveBugInput,
  UpdateBugInput,
} from '@dsh-forge/lib-api/dto/bugs'
import type { BugCard } from '@dsh-forge/lib-api'
import type { ForgeDirDeclaration, ForgeDirSources } from '@dsh-forge/lib-path'
import { projectKeyOf } from '@dsh-forge/lib-path'
import { agentSession } from '../support/agent-session.js'
import {
  registerBugTools,
  withUnknownKeyDrop,
  type BugProjectIdDbFace,
  type ToolsSeamFace,
} from '../../host/tools/register.js'
import {
  registerForgePathsTools,
  type ForgePathsToolFace,
} from '../../host/tools/forge-paths.js'
import type { BugToolsServiceFace } from '../../host/tools/bug-tools.js'
import { mergeDeclarations } from '../../host/dirs/anchors.js'

const ROGUE = '__rogue_unknown_key__'

const EXEC: ToolRunContext = Object.assign(Object.create(null), {
  callId: 'test-call',
  rootCallId: 'test-call',
  name: 'test',
  signal: new AbortController().signal,
  token: Symbol('test-token'),
  deferContext: () => {},
  concludeTurn: () => {},
  agent: agentSession('X:\\ws', 's-1'),
})

const SOURCES: ForgeDirSources = {
  dshHome: 'X:\\home',
  projectRoot: 'X:\\ws\\proj-main',
  workspaceRoot: 'X:\\ws',
}

/** 带参声明替身（spec 插件同形——令 forge_resolve_path 的 dest 枚举在场且可解析） */
const SPEC_DECLARATION: ForgeDirDeclaration = {
  source: 'dirKeys.spec',
  entries: {
    'spec.dir': {
      description: '规格目录',
      deps: ['workspaceRoot'],
      params: ['slug'],
      resolve: (deps, params) =>
        `${deps.workspaceRoot}\\.forge\\specs\\${params.slug}`,
    },
    'spec.dossier_dir': {
      description: '任务卷宗目录',
      deps: ['spec.dir'],
      params: ['slug', 'localId'],
      resolve: (deps, params) =>
        `${deps['spec.dir']}\\issues\\${params.localId}`,
    },
  },
}

type BugServiceInput =
  | RegisterBugInput
  | ResolveBugInput
  | UpdateBugInput
  | ListBugsQuery
  | GetBugQuery

/** 全键 BugCard 替身（output.schema required 键全量在场——校验零违规的前置） */
function fullCard(): BugCard {
  return {
    bugId: 'b-1',
    summary: 's',
    bugDesc: 'd',
    triggerDesc: 't',
    expected: 'e',
    actual: 'a',
    bugStatus: 'open',
    reporter: 'reporter-1',
    reportSessionId: 's-1',
    createdAt: '2026-12-02T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
  }
}

/** bug 服务替身（全 card 面 + 调用捕获——执行体收到的入参经捕获侧证无未知键） */
function fakeBugService(seen: BugServiceInput[]): BugToolsServiceFace {
  const card = () => fullCard()
  return {
    registerBug: async (args) => {
      seen.push(args)
      return { card: card(), errorTypeSuggestions: ['label-a'] }
    },
    resolveBug: async (args) => {
      seen.push(args)
      return card()
    },
    updateBug: async (input) => {
      seen.push(input)
      return card()
    },
    getBug: async (args) => {
      seen.push(args)
      return { card: card() }
    },
    listBugs: async (args) => {
      seen.push(args)
      return [card()]
    },
  }
}

/** 最小 db 替身（cwd → projectId 解析腿①——getByKey 命中） */
function fakeDb(): BugProjectIdDbFace {
  return {
    repos: {
      projects: {
        getByKey: (key: string) =>
          key === projectKeyOf('X:\\ws') ? { id: 'p-1' } : undefined,
        list: () => [{ id: 'p-1' }],
      },
      workspaces: { getMain: () => undefined },
    },
  }
}

/** 捕获式注册 ctx（register + get 双子面——get 供 forge-paths 同名守卫现查） */
function captureCtx(): {
  ctx: { readonly tools?: ToolsSeamFace | undefined }
  registered: ToolDefinition[]
} {
  const registered: ToolDefinition[] = []
  const ctx = {
    tools: {
      register: (d: ToolDefinition) => {
        registered.push(d)
        return () => {}
      },
      get: () => undefined,
    },
  }
  return { ctx, registered }
}

/** 每员最小入参（前置校验必填键 + 执行点必填非空键；域级失败走 typed error 不落这里） */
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
  forge_dirs: {},
  forge_resolve_path: { dest: 'spec.dossier_dir', slug: 'alpha', localId: '7' },
}

describe('装配 7 员逐员可调用 + 返回值过各自 output.schema 官方校验（两处注册入口）', () => {
  it('bug 五员（register.ts 入口）：含未知键调用成功（不抛）且返回值过 validateJsonSchemaValue 零违规；服务收到的入参无未知键', async () => {
    const seen: BugServiceInput[] = []
    const { ctx, registered } = captureCtx()
    const handle = registerBugTools(
      ctx,
      { db: fakeDb(), bugs: () => fakeBugService(seen) },
      () => {},
    )
    try {
      expect(registered.map((t) => t.name)).toEqual([
        'record_bug',
        'resolve_bug',
        'update_bug',
        'get_bug',
        'list_bugs',
      ])
      for (const tool of registered) {
        const value = await tool.execute(
          { ...MIN_ARGS[tool.name]!, [ROGUE]: true },
          EXEC,
        ) // 不抛 = 含未知键的调用不被拒绝
        const violations = validateJsonSchemaValue(tool.output.schema, value)
        expect({ tool: tool.name, violations }).toEqual({
          tool: tool.name,
          violations: [],
        })
      }
      // 执行体收到的入参无未知键：服务缝捕获侧证（payload 序列化不含 rogue 键名）
      expect(seen.length).toBeGreaterThan(0)
      expect(JSON.stringify(seen)).not.toContain(ROGUE)
    } finally {
      handle.dispose()
    }
  })

  it('forge-paths 双员（forge-paths.ts 注册函数）：含未知键调用成功（不抛）且返回值过 validateJsonSchemaValue 零违规', async () => {
    const { ctx, registered } = captureCtx()
    const face: ForgePathsToolFace = {
      anchorsOf: async () => SOURCES,
      declarations: () => mergeDeclarations([SPEC_DECLARATION]),
    }
    const handle = registerForgePathsTools(
      ctx,
      { face, resolveProjectId: async () => 'p-1' },
      () => {},
    )
    try {
      expect(registered.map((t) => t.name)).toEqual([
        'forge_dirs',
        'forge_resolve_path',
      ])
      for (const tool of registered) {
        const value = await tool.execute(
          { ...MIN_ARGS[tool.name]!, [ROGUE]: true },
          EXEC,
        ) // 不抛 = 含未知键的调用不被拒绝
        const violations = validateJsonSchemaValue(tool.output.schema, value)
        expect({ tool: tool.name, violations }).toEqual({
          tool: tool.name,
          violations: [],
        })
      }
    } finally {
      handle.dispose()
    }
  })
})

describe('withUnknownKeyDrop 丢弃语义直证（两处注册入口共用的单源包装——register.ts）', () => {
  it('对象根剥未声明键后传内层；含未知键的调用不拒绝；非对象根原样透传', async () => {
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
    const wrapped = withUnknownKeyDrop(inner)
    await expect(
      wrapped.execute({ bug_id: 'b-1', [ROGUE]: true }, EXEC),
    ).resolves.toEqual({})
    expect(seen).toEqual([{ bug_id: 'b-1' }]) // 执行体收到的入参不含 parameters 未声明的键
    await wrapped.execute('nope', EXEC)
    await wrapped.execute(['x'], EXEC)
    expect(seen).toEqual([{ bug_id: 'b-1' }, 'nope', ['x']]) // 非对象根透传——ToolArgsError 仍由工具层前置校验抛
  })
})

type SpyArgs = { readonly bug_id?: string } | string | readonly string[]
