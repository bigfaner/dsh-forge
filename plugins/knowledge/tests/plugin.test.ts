// 插件装配单测（1.7 A2 服务切换后形态）：临时 Cordis runtime（结构化最小面假宿主）装配
// 插件（自持库显式 config.dbFile 指临时文件），验证 inject 面（零 core——仅 dsh 官方面）
// 与注册/provide/disposer 全生命周期。
// 假宿主语义锚定 Cordis：inject 声明的服务全部可提供才加载（service-availability）；
// register/section 各返回注销器（effect disposer 同型）。
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import knowledgePlugin, { KNOWLEDGE_SERVICE_NAME } from '../host/index.js'
import { projectKeyOf as libProjectKeyOf } from '@dsh-forge/lib-path'
import { canonicalWsPath } from '../host/storage/registry.js'

// 被测口径 = knowledge 派生键（lib projectKeyOf · canonical 基准 ws_path）
const projectKeyOf = (wsPath: string): string => libProjectKeyOf(canonicalWsPath(wsPath))
import type { KnowledgeAssembleContext } from '../host/index.js'
import type { KnowledgePromptSection } from '../host/tools/index.js'
import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { BrowseKnowledgeService } from '../host/service/index.js'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'

// 自持存储自启的宿主环境锚摘除（hermetic）：本文件全部装配走显式 config.dbFile——
// 开发机 shell 携带 DSH_HOME/DSH_FORGE_TASKS_HOME 时避免缺省锚落盘真数据域。
const prevEnv = {
  DSH_HOME: process.env.DSH_HOME,
  DSH_FORGE_TASKS_HOME: process.env.DSH_FORGE_TASKS_HOME,
}
delete process.env.DSH_HOME
delete process.env.DSH_FORGE_TASKS_HOME
afterAll(() => {
  for (const [k, v] of Object.entries(prevEnv)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})

/** 临时 runtime：服务表 + 注册捕获 + provide 捕获 + disposer 记账（提示词两段均全局注册——section 捕获面统一） */
class TempRuntime {
  readonly registeredTools: ToolDefinition[] = []
  readonly sections: KnowledgePromptSection[] = []
  readonly provided = new Map<string, unknown>()
  private readonly disposed = { tools: 0, sections: 0 }
  private readonly disposedServices: string[] = []
  private dir: string | undefined

  /** 自持库临时文件（每 ctx 独立——storage 自启开门） */
  dbFile(): string {
    this.dir ??= mkdtempSync(join(tmpdir(), 'dsh-forge-kn-plugin-'))
    return join(this.dir, 'knowledge.db')
  }

  ctx() {
    return {
      tools: {
        register: (d: ToolDefinition) => {
          this.registeredTools.push(d)
          return () => {
            this.disposed.tools += 1
          }
        },
      },
      systemPrompt: {
        section: (s: KnowledgePromptSection) => {
          this.sections.push(s)
          return () => {
            this.disposed.sections += 1
          }
        },
      },
      reflect: {
        get: () => undefined,
        provide: (name: string, service: unknown) => {
          this.provided.set(name, service)
          return () => {
            this.provided.delete(name)
            this.disposedServices.push(name)
          }
        },
      },
      // fix-9：连接 RPC 面（/api 精确路由注册缝——path 捕获供通道断言）
      connection: this.connection,
      // fix-9：官方 workspaceRegistry 具名服务替身（inject 声明边；官方宿主 projects 投影源）
      workspaceRegistry: this.workspaceRegistry,
      // 诊断发射面捕获（host/index diagEmit 消费——fail-soft 留痕断言）
      emit: (_event: 'diag/log', payload: DiagEventPayload) => {
        this.diag.push(payload as unknown as Record<string, unknown>)
      },
    }
  }

  /** 连接 RPC 面捕获（fix-9——fetch.register(route) 注册行 + route 表记账） */
  readonly connectionRpc = {
    paths: new Set<string>(),
    routes: new Map<string, (request: { json(): Promise<unknown>; signal: AbortSignal }) => Promise<Response>>(),
    disposed: 0,
  }

  private readonly connection = {
    fetch: {
      register: (route: { path: string; fetch: (request: { json(): Promise<unknown>; signal: AbortSignal }) => Promise<Response> }) => {
        this.connectionRpc.paths.add(route.path)
        this.connectionRpc.routes.set(route.path, route.fetch)
        return () => {
          this.connectionRpc.disposed += 1
          this.connectionRpc.paths.delete(route.path)
          this.connectionRpc.routes.delete(route.path)
        }
      },
    },
  }

  /** 官方 workspaceRegistry 替身（list/get 窄面——workspaceRows 可预置注册行；投影源形状校验消费） */
  readonly workspaceRows: { id: string; path: string; title: string }[] = []
  private readonly workspaceRegistry = {
    list: async (): Promise<readonly { id: string; path: string; title: string }[]> => this.workspaceRows,
    get: async (id: string) => this.workspaceRows.find((r) => r.id === id),
  }

  /** 诊断发射捕获（DIAG_EVENT 直写——knowledge-register 留痕断言用） */
  readonly diag: Record<string, unknown>[] = []

  disposedCounts() {
    return { ...this.disposed, services: [...this.disposedServices] }
  }

  cleanup() {
    if (this.dir !== undefined) rmSync(this.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
}

const runtimes: TempRuntime[] = []
afterAll(() => {
  for (const rt of runtimes) rt.cleanup()
})

function freshRt(): TempRuntime {
  const rt = new TempRuntime()
  runtimes.push(rt)
  return rt
}

/** Cordis inject 语义模拟：inject 声明的每个服务名都在 ctx 上才可加载 */
function injectSatisfied(plugin: { inject: readonly string[] }, ctx: object): boolean {
  return plugin.inject.every((name) => name in ctx && (ctx as Record<string, unknown>)[name] !== undefined)
}

describe('AC3 inject 面（零 core 依赖——A2 服务切换后仅 dsh 官方面）', () => {
  it("inject 声明 = ['tools', 'systemPrompt', 'connection', 'workspaceRegistry']——core 面已退役；connection/workspaceRegistry = fix-9 边", () => {
    expect([...knowledgePlugin.inject].sort()).toEqual(['connection', 'systemPrompt', 'tools', 'workspaceRegistry'])
  })

  it('缺任一声明服务即不加载（Cordis service-availability 语义）；两服务齐备才装配', () => {
    const rt = freshRt()
    const full = rt.ctx()
    expect(injectSatisfied(knowledgePlugin, full)).toBe(true)
    for (const name of knowledgePlugin.inject) {
      const hole: Record<string, unknown> = { ...full }
      delete hole[name]
      expect(injectSatisfied(knowledgePlugin, hole)).toBe(false)
    }
  })

  it('fix-9 连接 RPC：/api 精确路由族注册 + route fetch 分发（registry 投影源 = 空集合法应答；registry 缺席 = typed 拒绝）+ 注销器并组', async () => {
    const rt = freshRt()
    const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
    expect(rt.connectionRpc.paths.size).toBe(9)
    expect(rt.connectionRpc.paths.has('/api/projects.list')).toBe(true)
    const call = async (endpoint: string, payload: unknown): Promise<Record<string, unknown>> => {
      const route = rt.connectionRpc.routes.get(`/api/${endpoint}`)
      expect(route, endpoint).toBeDefined()
      const response = await route!({ json: async () => ({ type: 'client-request', rpcId: 't1', method: endpoint, payload }), signal: AbortSignal.abort() })
      return await response.json() as Record<string, unknown>
    }
    // projects 数据源 = workspaceRegistry 替身（core forgeProjects 缺席回落投影）→ 空集合法应答
    const listed = await call('projects.list', {})
    expect(listed).toMatchObject({ type: 'server-response', rpcId: 't1', result: { ok: true, value: [] } })
    // registry 缺席宿主（hole ctx）：projects 数据源双缺 → typed 拒绝信封
    const bareRt = freshRt()
    const bareCtx = bareRt.ctx() as Record<string, unknown>
    delete bareCtx['workspaceRegistry']
    const bareDispose = knowledgePlugin(bareCtx as unknown as Parameters<typeof knowledgePlugin>[0], { dbFile: bareRt.dbFile() })
    const bareCall = async (endpoint: string): Promise<Record<string, unknown>> => {
      const route = bareRt.connectionRpc.routes.get(`/api/${endpoint}`)!
      return await (await route({ json: async () => ({ type: 'client-request', rpcId: 't2', method: endpoint, payload: {} }), signal: AbortSignal.abort() })).json() as Record<string, unknown>
    }
    const rejected = await bareCall('projects.list')
    expect(rejected.result).toMatchObject({ ok: false, error: { code: 'ERR_WORKSPACE_NOT_REGISTERED' } })
    bareDispose()
    expect(bareRt.connectionRpc.paths.has('/api/projects.list')).toBe(false)
    // knowledge 端点不在场拒绝（未注册项目 → typed 码带内返回）
    const browse = await call('knowledge.browse', { projectId: 'p-none' })
    expect(browse.result).toMatchObject({ ok: false })
    // method↔endpoint 失配 = gateway/bad-request 信封
    const route = rt.connectionRpc.routes.get('/api/projects.list')!
    const mismatch = await (await route({ json: async () => ({ type: 'client-request', rpcId: 't3', method: 'other', payload: {} }), signal: AbortSignal.abort() })).json() as { result?: { error?: { code?: string } } }
    expect(mismatch.result?.error?.code).toBe('gateway/bad-request')
    // 注销器并组：路由表撤销
    dispose()
    expect(rt.connectionRpc.paths.has('/api/projects.list')).toBe(false)
  })
})

describe('AC1/AC2 装配：服务 provide + 六 tool 注册 + 提示词两段全局注册', () => {
  it('默认装配（自持库 dbFile）：provide knowledge 服务（八法 + 写门三法）+ 六 tool + 静态段与动态段各全局注册一次', () => {
    const rt = freshRt()
    const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
    const service = rt.provided.get(KNOWLEDGE_SERVICE_NAME) as BrowseKnowledgeService
    expect(service).toBeDefined()
    for (const method of ['rebuildIndex', 'search', 'readAbstract', 'listEntries', 'getEntryDetail', 'heatByEntry', 'sessionRecall', 'browse', 'browseDomains', 'write', 'read', 'confirm']) {
      expect(typeof (service as unknown as Record<string, unknown>)[method], `knowledge.${method}`).toBe('function')
    }
    expect(rt.registeredTools.map((t) => t.name).sort()).toEqual([
      'knowledge_browse',
      'knowledge_read',
      'knowledge_read_abstract',
      'knowledge_reinstate',
      'knowledge_search',
      'knowledge_supersede',
      'knowledge_write',
    ])
    // 静态段全局注册（fix-11 裁决 B 侧 Interface 3 静态回归——plugin load 时点先于一切
    // 会话装配，首轮请求即在场；bug be4bac44 判例：scoped 注册晚于首轮装配）
    expect(rt.sections.map((s) => s.name)).toEqual(['forge:knowledge', 'forge:knowledge-domains'])
    expect(rt.sections[0]?.order).toBe(910)
    expect(typeof rt.sections[0]?.text).toBe('string')
    expect(rt.sections[0]!.text as string).toContain('<knowledge-base>')
    expect(rt.sections[0]!.text as string).not.toContain('knowledge_write') // 写入面零工具说明（检索面指针行豁免）
    expect(rt.sections[0]!.text as string).not.toContain('knowledge_supersede')
    // 动态段全局注册（order 911，text 函数形态——每步按装配上下文求值）
    expect(rt.sections[1]?.order).toBe(911)
    expect(typeof rt.sections[1]?.text).toBe('function')
    dispose()
  })

  it('动态段两态：绑定会话（cwd 命中绑定行 + 注册库在场）每步按 context.agent 求值得域树；未绑定会话空串', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-scoped-'))
    try {
      const wsDir = join(root, 'ws')
      mkdirSync(join(wsDir, '.knowledge'), { recursive: true })
      const dispose = knowledgePlugin(rt.ctx(), {
        dbFile: rt.dbFile(),
        projects: [{ wsPath: wsDir, projectId: 'p-5' }],
      })
      // 注册行落自持注册表（服务面写径——插件装配库同文件同连接）
      const service = rt.provided.get(KNOWLEDGE_SERVICE_NAME) as {
        registerProject(q: { wsPath: string; projectId: string }): Promise<unknown>
      }
      await service.registerProject({ wsPath: wsDir, projectId: 'p-5' })
      const text = rt.sections.find((s) => s.name === 'forge:knowledge-domains')!.text as (context: KnowledgeAssembleContext) => string
      const assemble = (cwd: string | undefined): string => {
        const session = { id: 's', ...(cwd === undefined ? {} : { header: { cwd } }) }
        return text({ agent: { session } })
      }
      // 绑定 + 注册库在场 → 域树段（空知识库零域 → 空串；求值不抛即链路通）
      expect(() => assemble(wsDir)).not.toThrow()
      // 未绑定 cwd → 空串（不触库解析失败）
      expect(assemble(join(root, 'other'))).toBe('')
      // 无 cwd / 无 agent → 空串
      expect(assemble(undefined)).toBe('')
      expect(text({})).toBe('')
      dispose()
    } finally {
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('注册缝未知键丢弃：含未知键的调用不拒绝，execute 收到的入参不含 parameters 未声明键（七员同包装）', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-unk-'))
    try {
      const wsDir = join(root, 'ws')
      const dispose = knowledgePlugin(rt.ctx(), {
        dbFile: rt.dbFile(),
        projects: [{ wsPath: wsDir, projectId: 'p-unk' }],
      })
      // 注册行落自持注册表（服务面写径——绑定解析后项目须在场，未注册 = fail-loud）
      const service = rt.provided.get(KNOWLEDGE_SERVICE_NAME) as {
        registerProject(q: { wsPath: string; projectId: string }): Promise<unknown>
      }
      await service.registerProject({ wsPath: wsDir, projectId: 'p-unk' })
      // 绑定会话 + 未知键：browse 正常走通（零命中诚实空回——未知键未致拒绝）
      const browse = rt.registeredTools.find((t) => t.name === 'knowledge_browse')
      const result = (await browse?.execute(
        { domain: 'lessons', rogue: 'x', extra: 1 },
        { agent: { session: { id: 's', header: { cwd: wsDir } } } } as unknown as Parameters<NonNullable<typeof browse>['execute']>[1],
      )) as { entries?: unknown[] }
      expect(result).toMatchObject({ entries: [] })
      // 形状违规仍由官方前置校验拒（domain 缺席——ToolArgsError），丢弃层不吞前置校验
      await expect(
        browse?.execute({ rogue: 'x' }, { agent: { session: { id: 's', header: { cwd: wsDir } } } } as unknown as Parameters<NonNullable<typeof browse>['execute']>[1]),
      ).rejects.toThrow()
      dispose()
    } finally {
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('disposer 全注销（服务 provide + tool×7 + 全局段×2，各恰一次；自持库关闭）', () => {
    const rt = freshRt()
    const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
    dispose()
    expect(rt.provided.size).toBe(0)
    expect(rt.disposedCounts()).toEqual({ tools: 7, sections: 2, services: [KNOWLEDGE_SERVICE_NAME, 'dirKeys.knowledge'] })
  })

  it('config.projects 绑定表进入解析链（装配缝消费验证——工具面 cwd→projectId）', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-bind-'))
    try {
      const wsDir = join(root, 'ws')
      const dispose = knowledgePlugin(rt.ctx(), {
        dbFile: rt.dbFile(),
        projects: [{ wsPath: wsDir, projectId: 'p-9' }],
      })
      const search = rt.registeredTools.find((t) => t.name === 'knowledge_search')
      // 绑定命中：解析出 p-9 注入服务 query（未注册项目 → 服务面 fail-loud，零命中面以桩路径验证）
      await expect(
        search?.execute({}, { agent: { session: { id: 's', header: { cwd: wsDir } } } } as unknown as Parameters<NonNullable<typeof search>['execute']>[1]),
      ).rejects.toThrow(/项目不存在/)
      // 绑定缺席：同表下其它 cwd 拒绝
      await expect(
        search?.execute({}, { agent: { session: { id: 's', header: { cwd: join(root, 'other') } } } } as unknown as Parameters<NonNullable<typeof search>['execute']>[1]),
      ).rejects.toThrow(/not bound/)
      dispose()
    } finally {
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('注册表行回退径（bug：Q19 退役 config.projects 注入后一级解析恒空）：config 零绑定、注册行在场 → 工具面 cwd→projectId 经注册表解析，非 not bound', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-regfb-'))
    try {
      const wsDir = join(root, 'ws')
      mkdirSync(wsDir, { recursive: true })
      const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() }) // 零 config.projects
      const service = rt.provided.get(KNOWLEDGE_SERVICE_NAME) as {
        registerProject(q: { wsPath: string; projectId: string }): Promise<unknown>
      }
      await service.registerProject({ wsPath: wsDir, projectId: 'p-reg' }) // 注册行唯一写径（host 回填径同型）
      const search = rt.registeredTools.find((t) => t.name === 'knowledge_search')
      // cwd 命中注册行 → 解析出 p-reg 注入服务（空知识库零命中、不抛 not bound）
      const result = (await search?.execute({}, { agent: { session: { id: 's', header: { cwd: wsDir } } } } as unknown as Parameters<NonNullable<typeof search>['execute']>[1])) as {
        content?: string
      }
      expect(result).toBeDefined()
      expect(JSON.stringify(result)).not.toContain('not bound')
      // 注册行缺席的 cwd 仍 not bound（失败口径不变）
      await expect(
        search?.execute({}, { agent: { session: { id: 's', header: { cwd: join(root, 'other') } } } } as unknown as Parameters<NonNullable<typeof search>['execute']>[1]),
      ).rejects.toThrow(/not bound/)
      dispose()
    } finally {
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('worktree 会话路由（bug b979ec34）：注册行只落主检出，cwd 在 .forge/worktrees 子树 → 解析到该 projectId 非 not bound', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-wt-'))
    try {
      const wsDir = join(root, 'ws')
      const worktree = join(wsDir, '.forge', 'worktrees', 'plugins')
      mkdirSync(worktree, { recursive: true })
      const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() }) // 零 config.projects
      const service = rt.provided.get(KNOWLEDGE_SERVICE_NAME) as {
        registerProject(q: { wsPath: string; projectId: string }): Promise<unknown>
      }
      await service.registerProject({ wsPath: wsDir, projectId: 'p-wt' }) // 只落主检出注册行
      const search = rt.registeredTools.find((t) => t.name === 'knowledge_search')
      // worktree cwd → 解析出 p-wt 注入服务（空知识库零命中，不抛 not bound）
      const result = (await search?.execute({}, { agent: { session: { id: 's', header: { cwd: worktree } } } } as unknown as Parameters<NonNullable<typeof search>['execute']>[1])) as unknown
      expect(result).toMatchObject({ hint: expect.any(String), hits: expect.any(Array) })
      expect(JSON.stringify(result)).not.toContain('not bound')
      // 主检出外非 worktree 路径失败口径不变
      await expect(
        search?.execute({}, { agent: { session: { id: 's', header: { cwd: join(root, 'other') } } } } as unknown as Parameters<NonNullable<typeof search>['execute']>[1]),
      ).rejects.toThrow(/not bound/)
      dispose()
    } finally {
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('服务面反向解析同获注册表回退径（projectId→wsPath 两级解析第二级）：config 零绑定、注册行在场 → sessionRecall 可用', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-regfb2-'))
    try {
      const wsDir = join(root, 'ws')
      mkdirSync(join(wsDir, '.knowledge'), { recursive: true })
      const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      const service = rt.provided.get(KNOWLEDGE_SERVICE_NAME) as {
        registerProject(q: { wsPath: string; projectId: string }): Promise<unknown>
        sessionRecall(q: { projectId: string }): Promise<unknown>
      }
      await service.registerProject({ wsPath: wsDir, projectId: 'p-reg2' })
      // projectId → wsPath 解析命中注册行（回退前恒 undefined → 项目不存在）
      await expect(service.sessionRecall({ projectId: 'p-reg2' })).resolves.toBeDefined()
      dispose()
    } finally {
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('裸环境降级（锚缺席且无 dbFile）：fail-soft 零注册零 provide（不向 ~/.dsh 静默落盘）', () => {
    const rt = freshRt()
    const dispose = knowledgePlugin(rt.ctx())
    expect(rt.registeredTools).toHaveLength(0)
    expect(rt.sections).toHaveLength(0)
    expect(rt.provided.size).toBe(0)
    expect(() => dispose()).not.toThrow()
  })
})

describe('装载期项目行回填（提案裁决 6——bug d927e8dc：官方宿主 registerProject 零调用方致 registry 零项目行）', () => {
  /** fire-and-forget 回填结算等待（异步枚举 + 逐行落行全微任务排空） */
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 10))
  }

  it('workspaceRegistry 在座：apply 段回填落在册项目行 + 知识页条目加载过（listEntries 投影 id 不报项目不存在）+ .knowledge 不物化', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-backfill-'))
    try {
      const wsDir = join(root, 'ws')
      mkdirSync(wsDir, { recursive: true })
      rt.workspaceRows.push({ id: 'w1', path: wsDir, title: 'WS' })
      const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      // 知识页条目加载断言：/api knowledge.listEntries 以投影行 id（projectKeyOf 同域）查询合法应答
      const route = rt.connectionRpc.routes.get('/api/knowledge.listEntries')!
      const response = await route({
        json: async () => ({ type: 'client-request', rpcId: 'bf1', method: 'knowledge.listEntries', payload: { projectId: projectKeyOf(wsDir) } }),
        signal: AbortSignal.abort(),
      })
      const body = await response.json() as { result?: { ok?: boolean; error?: { message?: string } } }
      expect(body.result?.ok).toBe(true)
      expect(JSON.stringify(body)).not.toContain('项目不存在')
      // 回填落行跳过物化：.knowledge 目录不存在（物化延迟至首次条目写入）
      expect(existsSync(join(wsDir, '.knowledge'))).toBe(false)
      dispose()
    } finally {
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('幂等钉：重复 boot 同一在册行只落一次注册行（第二次回填 wsPath 已在座跳过，knowledge_dir 不改写）', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-backfill-idem-'))
    try {
      const wsDir = join(root, 'ws')
      mkdirSync(wsDir, { recursive: true })
      rt.workspaceRows.push({ id: 'w1', path: wsDir, title: 'WS' })
      const dispose1 = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      dispose1()
      const landings = () => rt.diag.filter((d) => d['event'] === 'knowledge-register' && String(d['message']).startsWith('注册行落表')).length
      expect(landings()).toBe(1)
      const dispose2 = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      expect(landings()).toBe(1) // 第二次 boot 回填幂等跳过
      dispose2()
    } finally {
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
    }
  })

  it('workspaceRegistry face 缺席：插件不阻载（fail-soft 全装配照常）+ knowledge-register warn 留痕', async () => {
    const rt = freshRt()
    const ctx = rt.ctx() as Record<string, unknown>
    delete ctx['workspaceRegistry']
    const dispose = knowledgePlugin(ctx as unknown as Parameters<typeof knowledgePlugin>[0], { dbFile: rt.dbFile() })
    expect(rt.registeredTools).toHaveLength(7) // 不阻载
    expect(rt.provided.has(KNOWLEDGE_SERVICE_NAME)).toBe(true)
    await settle()
    expect(rt.diag.some((d) => d['event'] === 'knowledge-register' && d['level'] === 'warn')).toBe(true)
    dispose()
  })
})

describe('名形 pin（fix-19）：注册 tool 名全集匹配供应商工具名形', () => {
  /** 官方件占位 tool（dsh ToolRuntime 同场注册面——全集迭代断言不区分来源） */
  const placeholderTool: ToolDefinition = defineTool({
    name: 'read_file',
    description: 'official fixture placeholder',
    parameters: {},
    output: { schema: { type: 'object', additionalProperties: true }, render: () => [] },
    execute: async () => ({}),
  })

  it('全部注册 tool 名匹配 ^[a-zA-Z0-9_-]+$（OpenAI 兼容端点强校验名形——含官方件在场时亦然，防未来再犯）', () => {
    const rt = freshRt()
    // 官方件占位先行注册（dsh ToolRuntime 同场注册面——全集迭代断言不区分来源）
    rt.ctx().tools.register(placeholderTool)
    const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
    expect(rt.registeredTools.length, '官方占位 + 产品双 tool 同场').toBeGreaterThanOrEqual(3)
    for (const tool of rt.registeredTools) {
      // 点号等违例名形 = 严格校验端点（DeepSeek）逐请求 400、会话不可用——fix-19 回归锚
      expect(tool.name, `tool 名形违规（端点 400 面）：${tool.name}`).toMatch(/^[a-zA-Z0-9_-]+$/)
    }
    dispose()
  })
})
