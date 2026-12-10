// forgeKnowledge Typert Remote 单测（knowledge-typert-data-path，进程内装配——不拉起
// 官方 gateway）：① 九端点方法集快照（remoteMethods = gateway SRC 发现面端点真源）；
// ② 每端点一次真实调用——host 返回体无 ok 键（裸值）+ serve 层单层包后 client 解得
// 原值（双层信封不可再发，task-loop typert-remotes 同径）；③ 注册装配——根 ctx
// reflect.props 可见 forgeKnowledge 控制器（符号键取根 + absentWhen 域服务门 +
// 降级留痕）。命名空间数据源注窄面替身（真实现归 knowledge-worktree-multi-checkout）。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { remoteErrorOf, remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import { Context } from '@deepseek-ai/cordis'
import {
  createKnowledgeRegistry,
  openKnowledgeDatabase,
} from '../storage/index.js'
import { createKnowledgeService } from '../service/service.js'
import type { BrowseKnowledgeService } from '../service/types.js'
import {
  ForgeKnowledgeRemote,
  registerKnowledgeTypertRemotes,
  type ForgeKnowledgeRemoteDeps,
  type KnowledgeNamespaceSource,
  type TypertAssemblyCtxFace,
} from './typert-remotes.js'

let home: string
let service: BrowseKnowledgeService
let db: import('@dsh-forge/lib-db').Database
let projectId: string
let entryId: number

beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-typert-'))
  const wsDir = join(home, 'ws')
  const knowledgeDir = join(wsDir, '.knowledge')
  mkdirSync(join(knowledgeDir, 'backend'), { recursive: true })
  writeFileSync(
    join(knowledgeDir, 'backend', 'api.md'),
    '---\ntitle: API\nid: kb-api\nstatus: confirmed\nsummary: 接口规范\nkeywords: [api]\n---\nAPI 正文全文内容',
    'utf8',
  )
  projectId = 'p-typert'
  db = openKnowledgeDatabase(join(home, 'knowledge.db'))
  createKnowledgeRegistry(db).upsert(wsDir, knowledgeDir, projectId)
  service = createKnowledgeService({ db, resolveWsPath: () => undefined })
  await service.rebuildIndex(projectId)
  entryId = (
    await service.search({ projectId, sessionId: 'seed', text: 'api' })
  ).find((hit) => hit.frontmatterId === 'kb-api')!.entryId
})

afterAll(() => {
  db.close()
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
})

/** 命名空间数据源窄面替身（真实现归 multi-checkout——形状按缝契约） */
function namespacesStub(): KnowledgeNamespaceSource {
  const row = {
    id: 'ns-1',
    name: 'main',
    workspaceDir: 'Z:\\ws\\main',
    workspaceId: 'ws-1',
    kind: 'dsh-workspace',
  } as const
  return {
    listNamespaces: async () => [row],
    getNamespace: async (id) => {
      if (id !== row.id) throw new Error(`namespace 未命中：${id}`)
      return row
    },
  }
}

/** 控制器装配（真实域服务 + 命名空间替身——每端点现查缝闭包） */
function buildRemote(): ForgeKnowledgeRemote {
  return new ForgeKnowledgeRemote(new Context(), {
    service: () => service,
    namespaces: () => namespacesStub(),
  })
}

/** marker 端点表投影（method/mode 快照——端点真源） */
function endpointsOf(remote: object): string[] {
  return remoteMethods(remote).map(
    (m) => `${m.method}${m.mode !== undefined ? `:${m.mode}` : ''}`,
  )
}

/** typed 失败断言（官方 remoteErrorOf 结构判据——RemoteError 退化普通 Error 必红） */
async function failureOf(
  run: () => Promise<unknown>,
): Promise<{ code: string; message?: string }> {
  try {
    await run()
  } catch (cause) {
    const failure = remoteErrorOf(cause)
    if (failure === undefined) {
      throw new Error(
        `期望官方 isDSHRemoteError 结构标记的 RemoteError，实得：${String(cause)}`,
      )
    }
    return { code: failure.code, message: failure.message }
  }
  throw new Error('期望 typed 失败抛出，实得成功返回')
}

describe('九端点方法集快照（gateway SRC 端点真源）', () => {
  it('@Remote 方法恰为九个，全部 unary（无 stream）', () => {
    expect(endpointsOf(buildRemote())).toEqual([
      'browse',
      'listEntries',
      'entryDetail',
      'heat',
      'sessionRecall',
      'entryAction',
      'recallFeedback',
      'listNamespaces',
      'getNamespace',
    ])
  })
})

// ── 裸值 + 单层信封往返（双层信封不可再发——host 裸值 → serve 单层 → client 解得） ──

/** 官方 gateway serve 层 ok 路径单层包（端点自返信封即双层——此处必红） */
function serveWrap(value: unknown): { ok: true; value: unknown } {
  return { ok: true, value }
}

/** client envelopeOf 投影（失败支折叠抛错） */
function clientUnwrap(raw: unknown): unknown {
  if (raw === null || typeof raw !== 'object' || !('ok' in raw)) {
    throw new Error('响应形状非法（期望 Result 信封）')
  }
  const result = raw as {
    ok: boolean
    value?: unknown
    error?: { code?: unknown }
  }
  if (result.ok) return result.value
  throw new Error(`rpc failure: ${String(result.error?.code)}`)
}

/** host 端点返回值裸值钉 + serve 单层信封 → client 解得原值 */
function expectBareValue(name: string, value: unknown): void {
  expect(
    value === null || typeof value !== 'object' || !('ok' in value),
    `端点 ${name} 不得自返 Result 信封（双层即真机形状回归根因）`,
  ).toBe(true)
  expect(clientUnwrap(serveWrap(value)), `端点 ${name} wire 往返`).toEqual(
    value,
  )
}

describe('九端点裸值与单层信封往返（每端点一次真实调用）', () => {
  it('host 返回体无 ok 键，经 serve 单层包后 client 解得原值', async () => {
    const remote = buildRemote()
    // 召回行供数：search 写 recall_logs（sessionRecall/recallFeedback 数据源）
    await service.search({ projectId, sessionId: 'seed', text: 'api' })
    const groups = await remote.sessionRecall({
      projectId,
      sessionId: 'seed',
    })
    const rowId = groups[0]?.hits[0]?.rowId
    if (rowId === undefined) throw new Error('召回行缺席（search 供数失败）')

    const values: Record<string, unknown> = {
      browse: await remote.browse({ projectId }),
      listEntries: await remote.listEntries({ projectId }),
      entryDetail: await remote.entryDetail({ projectId, entryId }),
      heat: await remote.heat({ projectId }),
      sessionRecall: groups,
      entryAction: await remote.entryAction({
        projectId,
        action: 'createDomain',
        domain: 'alpha',
      }),
      recallFeedback: await remote.recallFeedback({
        projectId,
        action: 'row',
        rowId,
        feedback: 1,
      }),
      listNamespaces: await remote.listNamespaces({}),
      getNamespace: await remote.getNamespace({ id: 'ns-1' }),
    }
    expect(Object.keys(values).sort()).toEqual([
      'browse',
      'entryAction',
      'entryDetail',
      'getNamespace',
      'heat',
      'listEntries',
      'listNamespaces',
      'recallFeedback',
      'sessionRecall',
    ])
    for (const [name, value] of Object.entries(values))
      expectBareValue(name, value)
    // 关键出参形状直断（heat 数组化 / 命名空间出参——服务层 Map 不上 wire）
    const heat = values['heat'] as { entryId: number; count: number }[]
    expect(Array.isArray(heat)).toBe(true)
    expect(heat.some((h) => h.entryId === entryId)).toBe(true)
    const namespace = values['getNamespace'] as { id: string; kind: string }
    expect(namespace).toEqual({
      id: 'ns-1',
      name: 'main',
      workspaceDir: 'Z:\\ws\\main',
      workspaceId: 'ws-1',
      kind: 'dsh-workspace',
    })
  })

  it('失败抛 RemoteError：owner 码 ∈ ERROR_CODES 保真过 wire', async () => {
    const remote = buildRemote()
    // entryId 未命中 → 域层 EntryNotFoundError（code=ERR_ENTRY_NOT_FOUND）→ 直透保真
    const failure = await failureOf(() =>
      remote.entryDetail({ projectId, entryId: 999_999 }),
    )
    expect(failure.code).toBe('ERR_ENTRY_NOT_FOUND')
  })
})

// ── 注册装配（根 ctx plugin——gateway 发现面 = 根 ctx reflect.props） ──

function depsOf(
  svc: BrowseKnowledgeService | undefined,
  diag?: (line: string) => void,
): ForgeKnowledgeRemoteDeps {
  return {
    service: () => svc,
    namespaces: () => namespacesStub(),
    ...(diag !== undefined ? { diag } : {}),
  }
}

describe('registerKnowledgeTypertRemotes（根 ctx 装配）', () => {
  it('域服务在场 → plugin 挂根 ctx，根 ctx reflect.props 可见 forgeKnowledge 控制器', async () => {
    const root = new Context()
    const result = registerKnowledgeTypertRemotes(root, depsOf(service))
    expect(result.registered).toEqual(['forgeKnowledge'])
    expect(result.degraded).toEqual([])
    expect(result.pending).toEqual([])
    // 真实 cordis plugin 走 fiber 启动——provide 落 props 待 fiber active（异步可达）
    await vi.waitFor(() => {
      expect(Object.keys(root.reflect.props)).toContain(
        'forgeKnowledgeController',
      )
    })
  })

  it('根 ctx 取法走符号键（Symbol.for("cordis.root")）——ctx.root 属性访问触发 inject 门控（bug 2801eeeb），非 ctx 形入参退自身', () => {
    const mounted: { name: string; scope: Context }[] = []
    const rootFace: TypertAssemblyCtxFace = {
      plugin(options: { name: string; apply: (scope: Context) => void }) {
        const scope = new Context()
        mounted.push({ name: options.name, scope })
        options.apply(scope)
        return scope
      },
    }
    const face = { [Symbol.for('cordis.root')]: rootFace }
    const result = registerKnowledgeTypertRemotes(
      face as TypertAssemblyCtxFace,
      depsOf(service),
    )
    expect(result.registered).toEqual(['forgeKnowledge'])
    expect(mounted.map((m) => m.name)).toEqual([
      'knowledge-typert-forgeKnowledge',
    ])
    expect(Object.keys(mounted[0]!.scope.reflect.props)).toContain(
      'forgeKnowledgeController',
    )
  })

  it('域服务缺席（absentWhen 命中）→ degraded 诚实降级不空挂 + 诊断留痕', () => {
    const diag = vi.fn()
    const root = new Context()
    const result = registerKnowledgeTypertRemotes(root, depsOf(undefined, diag))
    expect(result.registered).toEqual([])
    expect(result.degraded).toEqual(['forgeKnowledge'])
    expect(Object.keys(root.reflect.props)).not.toContain(
      'forgeKnowledgeController',
    )
    expect(diag).toHaveBeenCalledWith(
      expect.stringContaining('knowledge-typert'),
    )
    expect(diag).toHaveBeenCalledWith(expect.stringContaining('注册完成'))
  })

  it('ctx.plugin 缺席（非 cordis 宿主）→ assembly 降级 + 诊断留痕', () => {
    const diag = vi.fn()
    const result = registerKnowledgeTypertRemotes({}, depsOf(service, diag))
    expect(result.registered).toEqual([])
    expect(result.degraded).toEqual(['assembly'])
    expect(diag).toHaveBeenCalledWith(
      expect.stringContaining('ctx.plugin 缺席'),
    )
  })
})
