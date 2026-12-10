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
import type {
  EntryActionReceipt,
  HeatEntry,
  KnowledgeNamespace,
} from '@dsh-forge/lib-api/dto/knowledge'
import {
  ForgeKnowledgeRemote,
  registerKnowledgeTypertRemotes,
  type ForgeKnowledgeRemoteDeps,
  type KnowledgeEntryActionReceipt,
  type KnowledgeNamespaceSource,
  type KnowledgeTypertDiagEmit,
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
      if (id !== row.id) {
        // 缝契约：未命中抛 owner 码（端点零映射直透——generic Error 会折 internal）
        throw Object.assign(new Error(`namespace 未命中：${id}`), {
          code: 'ERR_WORKSPACE_NOT_REGISTERED',
        })
      }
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

// ── 出参形状（heat 数组形可序列化 / entryAction 显式联合两径 / 命名空间 kind） ──

describe('出参形状（heat 数组形 / entryAction 显式联合 / 命名空间 kind）', () => {
  it('heat：出参为 {entryId, count} 数组且可 JSON 序列化——UI 侧没有直接调用（卡片热度走 KnowledgeCard.heat 内联值），端点照留防后人误删', async () => {
    const heat = await buildRemote().heat({ projectId })
    expect(Array.isArray(heat)).toBe(true)
    const row: HeatEntry | undefined = heat.find((h) => h.entryId === entryId)
    expect(row === undefined).toBe(false)
    expect(typeof row!.count).toBe('number')
    // src-json codec 序列化保真：数组形往返零形变（Map 形在 codec 下不可序列化）
    expect(JSON.parse(JSON.stringify(heat))).toEqual(heat)
  })

  it('entryAction 成功径：confirm → 结果列表分支（results 逐条回执包）', async () => {
    const receipt: KnowledgeEntryActionReceipt =
      await buildRemote().entryAction({
        projectId,
        action: 'confirm',
        entryIds: [entryId],
      })
    // 已 confirmed 条目再 confirm = 幂等成功等价回执（契约码集注释锚）
    expect((receipt as EntryActionReceipt).results).toEqual([
      { entryId, outcome: 'success' },
    ])
  })

  it('entryAction 拒绝径：reject 作用于 confirmed 条目 → 逐条拒绝码 rejected-confirmed', async () => {
    const receipt: KnowledgeEntryActionReceipt =
      await buildRemote().entryAction({
        projectId,
        action: 'reject',
        entryIds: [entryId],
      })
    expect((receipt as EntryActionReceipt).results[0]).toMatchObject({
      entryId,
      outcome: 'failure',
      code: 'rejected-confirmed',
    })
  })

  it('entryAction 拒绝体分支：createDomain 域超 3 层 → 树级拒绝体（outcome failure 带 code）', async () => {
    const receipt: KnowledgeEntryActionReceipt =
      await buildRemote().entryAction({
        projectId,
        action: 'createDomain',
        domain: 'a/b/c/d',
      })
    expect(receipt).toMatchObject({ outcome: 'failure', code: 'domain-depth' })
  })

  it('命名空间出参：每行 kind 恰为 dsh-workspace（本 spec 唯一取值）', async () => {
    const remote = buildRemote()
    const rows: readonly KnowledgeNamespace[] = await remote.listNamespaces({})
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) expect(row.kind).toBe('dsh-workspace')
    const one: KnowledgeNamespace = await remote.getNamespace({ id: 'ns-1' })
    expect(one.kind).toBe('dsh-workspace')
  })
})

// ── 四码保真（端点 typed 失败 → serve 层信封折叠 → client error.code 逐字） ──

describe('四码保真（remoteErrorOf 结构标记 → serve 层折叠 → wire error.code 逐字）', () => {
  /** gateway serve 层失败折叠复刻：标记命中保真 code/message/details，未命中折 gateway/internal */
  function serveFold(cause: unknown): {
    ok: false
    error: { code: string; message: string; details: object }
  } {
    const failure = remoteErrorOf(cause)
    if (failure === undefined) {
      return {
        ok: false,
        error: {
          code: 'gateway/internal',
          message: String(cause),
          details: {},
        },
      }
    }
    return {
      ok: false,
      error: {
        code: failure.code,
        message: failure.message,
        details: failure.details,
      },
    }
  }

  /** 保真链全跑：typed 结构标记钉 → serve 折叠 → client 侧解得 wire 错误码 */
  async function wireFailureOf(
    run: () => Promise<unknown>,
  ): Promise<{ code: string; details: object }> {
    let cause: unknown
    try {
      await run()
    } catch (caught) {
      cause = caught
    }
    const failure = remoteErrorOf(cause)
    if (failure === undefined) {
      throw new Error(
        `期望官方 isDSHRemoteError 结构标记的 RemoteError，实得：${String(cause)}（退化普通 Error 在真 gateway 上折 gateway/internal）`,
      )
    }
    const envelope = serveFold(cause)
    return { code: envelope.error.code, details: envelope.error.details }
  }

  /** wire 劣形载荷注入面：wire 侧无类型防线，窄化 cast 让劣形原样到达端点（入参校验正是被测对象） */
  function wireCallOf(remote: ForgeKnowledgeRemote): {
    entryAction(req: {
      projectId: string
      action?: string
      domain?: string
      extra?: number
    }): Promise<unknown>
    recallFeedback(req: {
      projectId: string
      action?: string
      rowId?: number
      feedback?: number
    }): Promise<unknown>
  } {
    return {
      entryAction: remote.entryAction.bind(remote) as (req: {
        projectId: string
        action?: string
        domain?: string
        extra?: number
      }) => Promise<unknown>,
      recallFeedback: remote.recallFeedback.bind(remote) as (req: {
        projectId: string
        action?: string
        rowId?: number
        feedback?: number
      }) => Promise<unknown>,
    }
  }

  it('ERR_ENTRY_NOT_FOUND：域层条目未命中 → owner 码逐字过 wire', async () => {
    const wire = await wireFailureOf(() =>
      buildRemote().entryDetail({ projectId, entryId: 999_999 }),
    )
    expect(wire.code).toBe('ERR_ENTRY_NOT_FOUND')
  })

  it('ERR_WORKSPACE_NOT_REGISTERED：命名空间未命中 → owner 码逐字过 wire（不新增码）', async () => {
    const wire = await wireFailureOf(() =>
      buildRemote().getNamespace({ id: 'no-such-ns' }),
    )
    expect(wire.code).toBe('ERR_WORKSPACE_NOT_REGISTERED')
  })

  it('invalid-request：entryAction 缺 action → endpoint/field 明细逐字过 wire', async () => {
    const wire = await wireFailureOf(() =>
      wireCallOf(buildRemote()).entryAction({ projectId }),
    )
    expect(wire.code).toBe('invalid-request')
    expect(wire.details).toEqual({ endpoint: 'entryAction', field: 'action' })
  })

  it('invalid-request：entryAction 越界字段（strictObject 拒绝）→ field 报越界键', async () => {
    const wire = await wireFailureOf(() =>
      wireCallOf(buildRemote()).entryAction({
        projectId,
        action: 'createDomain',
        domain: 'alpha',
        extra: 1,
      }),
    )
    expect(wire.code).toBe('invalid-request')
    expect(wire.details).toEqual({ endpoint: 'entryAction', field: 'extra' })
  })

  it('invalid-request：recallFeedback 行级缺 rowId → 判别联合分支校验', async () => {
    const wire = await wireFailureOf(() =>
      wireCallOf(buildRemote()).recallFeedback({
        projectId,
        action: 'row',
        feedback: 1,
      }),
    )
    expect(wire.code).toBe('invalid-request')
    expect(wire.details).toEqual({ endpoint: 'recallFeedback', field: 'rowId' })
  })

  it('internal：命名空间数据源缺席兜底 → error 级诊断带 endpoint，一次不静默', async () => {
    const diag = vi.fn()
    const remote = new ForgeKnowledgeRemote(new Context(), {
      service: () => service,
      namespaces: () => undefined,
      diag,
    })
    const wire = await wireFailureOf(() => remote.getNamespace({ id: 'ns-1' }))
    expect(wire.code).toBe('internal')
    expect(diag).toHaveBeenCalledTimes(1)
    expect(diag).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'error',
        endpoint: 'getNamespace',
        message: expect.stringContaining('internal'),
      }),
    )
  })

  it('传输层 gateway/* 码不做映射：serve 层对未标记抛错折 gateway/internal，端点侧零参与', () => {
    expect(serveFold(new Error('boom')).error.code).toBe('gateway/internal')
  })
})

// ── 注册装配（根 ctx plugin——gateway 发现面 = 根 ctx reflect.props） ──

function depsOf(
  svc: BrowseKnowledgeService | undefined,
  diag?: KnowledgeTypertDiagEmit,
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
      expect.objectContaining({
        level: 'warn',
        message: expect.stringContaining('knowledge-typert'),
      }),
    )
    expect(diag).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'info',
        message: expect.stringContaining('注册完成'),
      }),
    )
  })

  it('ctx.plugin 缺席（非 cordis 宿主）→ assembly 降级 + 诊断留痕', () => {
    const diag = vi.fn()
    const result = registerKnowledgeTypertRemotes({}, depsOf(service, diag))
    expect(result.registered).toEqual([])
    expect(result.degraded).toEqual(['assembly'])
    expect(diag).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'warn',
        message: expect.stringContaining('ctx.plugin 缺席'),
      }),
    )
  })
})
