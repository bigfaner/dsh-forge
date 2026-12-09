// 插件装配单测（1.7 A2 服务切换后形态）：临时 Cordis runtime（结构化最小面假宿主）装配
// 插件（自持库显式 config.dbFile 指临时文件），验证 inject 面（零 core——仅 dsh 官方面）
// 与注册/provide/disposer 全生命周期。
// 假宿主语义锚定 Cordis：inject 声明的服务全部可提供才加载（service-availability）；
// register/section 各返回注销器（effect disposer 同型）。
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import knowledgePlugin, { KNOWLEDGE_SERVICE_NAME } from '../host/index.js'
import { projectKeyOf as libProjectKeyOf } from '@dsh-forge/lib-path'
import { canonicalWsPath } from '../host/storage/registry.js'
import { openKnowledgeDatabase } from '../host/storage/open.js'

// 被测口径 = knowledge 派生键（lib projectKeyOf · canonical 基准 ws_path）
const projectKeyOf = (wsPath: string): string =>
  libProjectKeyOf(canonicalWsPath(wsPath))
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
    routes: new Map<
      string,
      (request: {
        json(): Promise<unknown>
        signal: AbortSignal
      }) => Promise<Response>
    >(),
    disposed: 0,
  }

  private readonly connection = {
    fetch: {
      register: (route: {
        path: string
        fetch: (request: {
          json(): Promise<unknown>
          signal: AbortSignal
        }) => Promise<Response>
      }) => {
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
    list: async (): Promise<
      readonly { id: string; path: string; title: string }[]
    > => this.workspaceRows,
    get: async (id: string) => this.workspaceRows.find((r) => r.id === id),
  }

  /** 诊断发射捕获（DIAG_EVENT 直写——knowledge-register 留痕断言用） */
  readonly diag: Record<string, unknown>[] = []

  disposedCounts() {
    return { ...this.disposed, services: [...this.disposedServices] }
  }

  cleanup() {
    if (this.dir !== undefined)
      rmSync(this.dir, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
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
function injectSatisfied(
  plugin: { inject: readonly string[] },
  ctx: object,
): boolean {
  return plugin.inject.every(
    (name) =>
      name in ctx && (ctx as Record<string, unknown>)[name] !== undefined,
  )
}

describe('AC3 inject 面（零 core 依赖——A2 服务切换后仅 dsh 官方面）', () => {
  it("inject 声明 = ['tools', 'systemPrompt', 'connection', 'workspaceRegistry']——core 面已退役；connection/workspaceRegistry = fix-9 边", () => {
    expect([...knowledgePlugin.inject].sort()).toEqual([
      'connection',
      'systemPrompt',
      'tools',
      'workspaceRegistry',
    ])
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
    const call = async (
      endpoint: string,
      payload: unknown,
    ): Promise<Record<string, unknown>> => {
      const route = rt.connectionRpc.routes.get(`/api/${endpoint}`)
      if (route === undefined)
        throw new Error(`expected route registered: /api/${endpoint}`)
      const response = await route({
        json: async () => ({
          type: 'client-request',
          rpcId: 't1',
          method: endpoint,
          payload,
        }),
        signal: AbortSignal.abort(),
      })
      return (await response.json()) as Record<string, unknown>
    }
    // projects 数据源 = workspaceRegistry 替身投影 → 空集合法应答
    const listed = await call('projects.list', {})
    expect(listed).toMatchObject({
      type: 'server-response',
      rpcId: 't1',
      result: { ok: true, value: [] },
    })
    // registry 缺席宿主（hole ctx）：projects 数据源双缺 → typed 拒绝信封
    const bareRt = freshRt()
    const bareCtx = bareRt.ctx() as Record<string, unknown>
    delete bareCtx['workspaceRegistry']
    const bareDispose = knowledgePlugin(
      bareCtx as unknown as Parameters<typeof knowledgePlugin>[0],
      { dbFile: bareRt.dbFile() },
    )
    const bareCall = async (
      endpoint: string,
    ): Promise<Record<string, unknown>> => {
      const route = bareRt.connectionRpc.routes.get(`/api/${endpoint}`)
      if (route === undefined)
        throw new Error(`expected route registered: /api/${endpoint}`)
      return (await (
        await route({
          json: async () => ({
            type: 'client-request',
            rpcId: 't2',
            method: endpoint,
            payload: {},
          }),
          signal: AbortSignal.abort(),
        })
      ).json()) as Record<string, unknown>
    }
    const rejected = await bareCall('projects.list')
    expect(rejected.result).toMatchObject({
      ok: false,
      error: { code: 'ERR_WORKSPACE_NOT_REGISTERED' },
    })
    bareDispose()
    expect(bareRt.connectionRpc.paths.has('/api/projects.list')).toBe(false)
    // knowledge 端点不在场拒绝（未注册项目 → typed 码带内返回）
    const browse = await call('knowledge.browse', { projectId: 'p-none' })
    expect(browse.result).toMatchObject({ ok: false })
    // method↔endpoint 失配 = gateway/bad-request 信封
    const route = rt.connectionRpc.routes.get('/api/projects.list')
    if (route === undefined)
      throw new Error('expected route registered: /api/projects.list')
    const mismatch = (await (
      await route({
        json: async () => ({
          type: 'client-request',
          rpcId: 't3',
          method: 'other',
          payload: {},
        }),
        signal: AbortSignal.abort(),
      })
    ).json()) as { result?: { error?: { code?: string } } }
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
    const service = rt.provided.get(
      KNOWLEDGE_SERVICE_NAME,
    ) as BrowseKnowledgeService
    expect(service).toBeDefined()
    for (const method of [
      'rebuildIndex',
      'search',
      'readAbstract',
      'listEntries',
      'getEntryDetail',
      'heatByEntry',
      'sessionRecall',
      'browse',
      'browseDomains',
      'write',
      'read',
      'confirm',
    ]) {
      expect(
        typeof (service as unknown as Record<string, unknown>)[method],
        `knowledge.${method}`,
      ).toBe('function')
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
    expect(rt.sections.map((s) => s.name)).toEqual([
      'forge:knowledge',
      'forge:knowledge-domains',
    ])
    expect(rt.sections[0]?.order).toBe(560)
    expect(typeof rt.sections[0]?.text).toBe('string')
    const staticSection = rt.sections.at(0)
    if (staticSection === undefined || typeof staticSection.text !== 'string')
      throw new Error('expected static forge:knowledge section text')
    expect(staticSection.text).toContain('<knowledge-base>')
    expect(staticSection.text).not.toContain('knowledge_write') // 写入面零工具说明（检索面指针行豁免）
    expect(staticSection.text).not.toContain('knowledge_supersede')
    // 动态段全局注册（order 570，text 函数形态——每步按装配上下文求值）
    expect(rt.sections[1]?.order).toBe(570)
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
        registerProject(q: {
          wsPath: string
          projectId: string
        }): Promise<unknown>
      }
      await service.registerProject({ wsPath: wsDir, projectId: 'p-5' })
      const domainSection = rt.sections.find(
        (s) => s.name === 'forge:knowledge-domains',
      )
      if (
        domainSection === undefined ||
        typeof domainSection.text !== 'function'
      )
        throw new Error('expected forge:knowledge-domains section with text fn')
      const text = domainSection.text as (
        context: KnowledgeAssembleContext,
      ) => string
      const assemble = (cwd: string | undefined): string => {
        const session = {
          id: 's',
          ...(cwd === undefined ? {} : { header: { cwd } }),
        }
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
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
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
        registerProject(q: {
          wsPath: string
          projectId: string
        }): Promise<unknown>
      }
      await service.registerProject({ wsPath: wsDir, projectId: 'p-unk' })
      // 绑定会话 + 未知键：browse 正常走通（零命中诚实空回——未知键未致拒绝）
      const browse = rt.registeredTools.find(
        (t) => t.name === 'knowledge_browse',
      )
      const result = (await browse?.execute(
        { domain: 'lessons', rogue: 'x', extra: 1 },
        {
          agent: { session: { id: 's', header: { cwd: wsDir } } },
        } as unknown as Parameters<NonNullable<typeof browse>['execute']>[1],
      )) as { entries?: unknown[] }
      expect(result).toMatchObject({ entries: [] })
      // 形状违规仍由官方前置校验拒（domain 缺席——ToolArgsError），丢弃层不吞前置校验
      await expect(
        browse?.execute({ rogue: 'x' }, {
          agent: { session: { id: 's', header: { cwd: wsDir } } },
        } as unknown as Parameters<NonNullable<typeof browse>['execute']>[1]),
      ).rejects.toThrow()
      dispose()
    } finally {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })

  it('disposer 全注销（服务 provide + tool×7 + 全局段×2，各恰一次；自持库关闭）', () => {
    const rt = freshRt()
    const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
    dispose()
    expect(rt.provided.size).toBe(0)
    expect(rt.disposedCounts()).toEqual({
      tools: 7,
      sections: 2,
      services: [KNOWLEDGE_SERVICE_NAME],
    })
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
      const search = rt.registeredTools.find(
        (t) => t.name === 'knowledge_search',
      )
      // 绑定命中：解析出 p-9 注入服务 query（未注册项目 → 服务面 fail-loud，零命中面以桩路径验证）
      await expect(
        search?.execute({}, {
          agent: { session: { id: 's', header: { cwd: wsDir } } },
        } as unknown as Parameters<NonNullable<typeof search>['execute']>[1]),
      ).rejects.toThrow(/项目不存在/)
      // 绑定缺席：同表下其它 cwd 拒绝（归属解析收口三级查询后，未注册 cwd 经 lib-path
      // 兜底回退 cwd 键 → 服务面 requireProject fail-loud「项目不存在」——knowledge-
      // worktree-multi-checkout §3.1 第③级口径；工具面「not bound」口径随解析链退役）
      await expect(
        search?.execute({}, {
          agent: { session: { id: 's', header: { cwd: join(root, 'other') } } },
        } as unknown as Parameters<NonNullable<typeof search>['execute']>[1]),
      ).rejects.toThrow(/项目不存在/)
      dispose()
    } finally {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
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
        registerProject(q: {
          wsPath: string
          projectId: string
        }): Promise<unknown>
      }
      await service.registerProject({ wsPath: wsDir, projectId: 'p-reg' }) // 注册行唯一写径（host 回填径同型）
      const search = rt.registeredTools.find(
        (t) => t.name === 'knowledge_search',
      )
      // cwd 命中注册行 → 解析出 p-reg 注入服务（空知识库零命中、不抛 not bound）
      const result = (await search?.execute({}, {
        agent: { session: { id: 's', header: { cwd: wsDir } } },
      } as unknown as Parameters<
        NonNullable<typeof search>['execute']
      >[1])) as {
        content?: string
      }
      expect(result).toBeDefined()
      expect(JSON.stringify(result)).not.toContain('not bound')
      // 注册行缺席的 cwd 仍 fail-loud 拒绝（三级查询兜底回退 cwd 键 → requireProject
      // 「项目不存在」——§3.1 第③级口径；「not bound」口径随工具面解析链退役）
      await expect(
        search?.execute({}, {
          agent: { session: { id: 's', header: { cwd: join(root, 'other') } } },
        } as unknown as Parameters<NonNullable<typeof search>['execute']>[1]),
      ).rejects.toThrow(/项目不存在/)
      dispose()
    } finally {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })

  it('worktree 会话归拢（knowledge-worktree-multi-checkout §3.1）：真 git worktree cwd 经自有注册表回落 → 解析主检出键（非 not bound）', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-wtgit-'))
    try {
      // 真 git worktree 形态（spec §5 禁 mkdir 假子树——先例 task-loop worktree-rollup
      // initRepoWithWorktree）：git init + 空 commit + worktree add 保留段
      const git = (args: string[], cwd: string): string =>
        execFileSync('git', args, { cwd, encoding: 'utf8' })
      git(['init', '-b', 'main'], root)
      git(['config', 'user.email', 't@t'], root)
      git(['config', 'user.name', 't'], root)
      git(['commit', '--allow-empty', '-m', 'init'], root)
      const worktree = join(root, '.forge', 'worktrees', 'wt-a')
      git(['worktree', 'add', '-b', 'b1', worktree, 'main'], root)
      const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() }) // 零 config.projects
      const service = rt.provided.get(KNOWLEDGE_SERVICE_NAME) as {
        registerProject(q: {
          wsPath: string
          projectId: string
        }): Promise<unknown>
      }
      await service.registerProject({ wsPath: root, projectId: 'p-wt' }) // 只落主检出注册行
      const search = rt.registeredTools.find(
        (t) => t.name === 'knowledge_search',
      )
      // worktree cwd → ② 级注册表保留段子树命中主检出行 → 主检出键（requireProject
      // 派生键反查命中注册行，不抛 not bound）
      const result = (await search?.execute({}, {
        agent: { session: { id: 's', header: { cwd: worktree } } },
      } as unknown as Parameters<
        NonNullable<typeof search>['execute']
      >[1])) as unknown
      expect(result).toMatchObject({
        hint: expect.any(String),
        hits: expect.any(Array),
      })
      expect(JSON.stringify(result)).not.toContain('not bound')
      // 主检出外非 worktree 路径仍 fail-loud 拒绝（三级查询兜底回退 cwd 键 →
      // requireProject「项目不存在」——§3.1 第③级口径；「not bound」口径退役）
      await expect(
        search?.execute({}, {
          agent: { session: { id: 's', header: { cwd: join(root, 'other') } } },
        } as unknown as Parameters<NonNullable<typeof search>['execute']>[1]),
      ).rejects.toThrow(/项目不存在/)
      dispose()
    } finally {
      // 先摘 worktree（git 元数据持句柄——直接 rmSync EPERM）再清临时根（best-effort）
      try {
        execFileSync(
          'git',
          [
            'worktree',
            'remove',
            '--force',
            join(root, '.forge', 'worktrees', 'wt-a'),
          ],
          { cwd: root, stdio: 'ignore' },
        )
      } catch {
        // 已摘/未建成均忽略
      }
      try {
        rmSync(root, {
          recursive: true,
          force: true,
          maxRetries: 10,
          retryDelay: 200,
        })
      } catch {
        // Windows 句柄延迟释放 EPERM——tmp 清理 best-effort（worktree-rollup 先例同型）
      }
    }
  }, 30_000)

  it('服务面反向解析同获注册表回退径（projectId→wsPath 两级解析第二级）：config 零绑定、注册行在场 → sessionRecall 可用', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-regfb2-'))
    try {
      const wsDir = join(root, 'ws')
      mkdirSync(join(wsDir, '.knowledge'), { recursive: true })
      const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      const service = rt.provided.get(KNOWLEDGE_SERVICE_NAME) as {
        registerProject(q: {
          wsPath: string
          projectId: string
        }): Promise<unknown>
        sessionRecall(q: { projectId: string }): Promise<unknown>
      }
      await service.registerProject({ wsPath: wsDir, projectId: 'p-reg2' })
      // projectId → wsPath 解析命中注册行（回退前恒 undefined → 项目不存在）
      await expect(
        service.sessionRecall({ projectId: 'p-reg2' }),
      ).resolves.toBeDefined()
      dispose()
    } finally {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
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
    for (let i = 0; i < 20; i++)
      await new Promise((resolve) => setTimeout(resolve, 10))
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
      const route = rt.connectionRpc.routes.get('/api/knowledge.listEntries')
      if (route === undefined)
        throw new Error('expected route registered: /api/knowledge.listEntries')
      const response = await route({
        json: async () => ({
          type: 'client-request',
          rpcId: 'bf1',
          method: 'knowledge.listEntries',
          payload: { projectId: projectKeyOf(wsDir) },
        }),
        signal: AbortSignal.abort(),
      })
      const body = (await response.json()) as {
        result?: { ok?: boolean; error?: { message?: string } }
      }
      expect(body.result?.ok).toBe(true)
      expect(JSON.stringify(body)).not.toContain('项目不存在')
      // 回填落行跳过物化：.knowledge 目录不存在（物化延迟至首次条目写入）
      expect(existsSync(join(wsDir, '.knowledge'))).toBe(false)
      dispose()
    } finally {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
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
      const landings = () =>
        rt.diag.filter(
          (d) =>
            d['event'] === 'knowledge-register' &&
            String(d['message']).startsWith('注册行落表'),
        ).length
      expect(landings()).toBe(1)
      const dispose2 = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      expect(landings()).toBe(1) // 第二次 boot 回填幂等跳过
      dispose2()
    } finally {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })

  it('workspaceRegistry face 缺席：插件不阻载（fail-soft 全装配照常）+ knowledge-register error 留痕（回填枚举即抛由既有 catch 收口）', async () => {
    const rt = freshRt()
    const ctx = rt.ctx() as Record<string, unknown>
    delete ctx['workspaceRegistry']
    const dispose = knowledgePlugin(
      ctx as unknown as Parameters<typeof knowledgePlugin>[0],
      { dbFile: rt.dbFile() },
    )
    expect(rt.registeredTools).toHaveLength(7) // 不阻载
    expect(rt.provided.has(KNOWLEDGE_SERVICE_NAME)).toBe(true)
    await settle()
    expect(
      rt.diag.some(
        (d) =>
          d['event'] === 'knowledge-register' &&
          d['level'] === 'error' &&
          String(d['message']).includes('回填枚举失败'),
      ),
    ).toBe(true)
    dispose()
  })

  // ── 装载期注销孤儿注册行（spec §2.1——同次枚举反面；internal-api 档集成判据） ──

  /** 直开自持库（第二连接）做种子/断言（库 schema 由首次 boot 迁移落定） */
  const withDb = <T>(
    dbFile: string,
    fn: (db: ReturnType<typeof openKnowledgeDatabase>) => T,
  ): T => {
    const db = openKnowledgeDatabase(dbFile)
    try {
      return fn(db)
    } finally {
      db.close()
    }
  }
  /** 种注册行 + 同路径 knowledge_domains 域行（canonical 键直插——模拟既有注册态；projectId null = 全局库行） */
  const seedRow = (
    dbFile: string,
    wsPath: string,
    projectId: string | null,
  ): void =>
    withDb(dbFile, (db) => {
      const key = canonicalWsPath(wsPath)
      const now = new Date().toISOString()
      db.prepare(
        `INSERT INTO knowledge_registry (ws_path, knowledge_dir, project_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      ).run(key, join(key, '.knowledge'), projectId, now, now)
      db.prepare(
        `INSERT INTO knowledge_domains (ws_path, domain, description, updated_at) VALUES (?, 'alpha', NULL, ?)`,
      ).run(key, now)
    })
  /** 注销留痕 diag 计数（装载期孤儿注销 info 行——幂等断言用） */
  const unregisterDiags = (rt: TempRuntime): Record<string, unknown>[] =>
    rt.diag.filter(
      (d) =>
        d['event'] === 'knowledge-register' &&
        d['level'] === 'info' &&
        String(d['message']).includes('注销孤儿注册行'),
    )
  const registryKeys = (dbFile: string): string[] =>
    withDb(dbFile, (db) =>
      db
        .prepare<unknown[], { ws_path: string }>(
          `SELECT ws_path FROM knowledge_registry`,
        )
        .all()
        .map((r) => r.ws_path),
    ) as unknown as string[]
  const domainKeys = (dbFile: string): string[] =>
    withDb(dbFile, (db) =>
      db
        .prepare<unknown[], { ws_path: string }>(
          `SELECT DISTINCT ws_path FROM knowledge_domains`,
        )
        .all()
        .map((r) => r.ws_path),
    ) as unknown as string[]

  it('单次装载同时完成补注册与注销：官方在册行回填落行，官方无同路径行的孤儿注册行被注销（registry/domains 两表删、磁盘知识文件不动）', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-recon-'))
    try {
      const wsDir = join(root, 'ws')
      mkdirSync(wsDir, { recursive: true })
      // 首次 boot 只为落库 schema（官方行空集——零回填零注销）
      const dispose0 = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      dispose0()
      // 种孤儿：registry + domains 行 + 磁盘 .knowledge 条目文件（官方 registry 无此路径）
      const gone = join(root, 'gone')
      mkdirSync(join(gone, '.knowledge'), { recursive: true })
      const entryFile = join(gone, '.knowledge', 'conventions', 'note.md')
      mkdirSync(join(gone, '.knowledge', 'conventions'), { recursive: true })
      writeFileSync(entryFile, 'content', 'utf8')
      seedRow(rt.dbFile(), gone, 'p-gone')
      rt.workspaceRows.push({ id: 'w1', path: wsDir, title: 'WS' })
      const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      const keys = registryKeys(rt.dbFile())
      expect(keys).toContain(canonicalWsPath(wsDir)) // 同次装载补注册完成
      expect(keys).not.toContain(canonicalWsPath(gone)) // 孤儿注册行注销（AC：findByWsPath 语义 = 该键不在表）
      expect(domainKeys(rt.dbFile())).not.toContain(canonicalWsPath(gone)) // knowledge_domains 行删
      expect(existsSync(entryFile)).toBe(true) // 磁盘知识文件不动
      expect(
        rt.diag.some(
          (d) =>
            d['event'] === 'knowledge-register' &&
            String(d['message']).includes('注销孤儿注册行'),
        ),
      ).toBe(true)
      dispose()
    } finally {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })

  it('归一比对：官方行 path 以连接变体拼写（正斜杠）给出时，同路径注册行不被注销（两侧 canonicalWsPath 归一后同键）', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-recon-case-'))
    try {
      const wsDir = join(root, 'WS')
      mkdirSync(wsDir, { recursive: true })
      const dispose0 = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      dispose0()
      seedRow(rt.dbFile(), wsDir, 'p-case')
      const variant = wsDir.replace(/\\/g, '/') // 连接变体拼写（正斜杠）
      expect(variant).not.toBe(wsDir)
      expect(canonicalWsPath(variant)).toBe(canonicalWsPath(wsDir))
      rt.workspaceRows.push({ id: 'w1', path: variant, title: 'WS' })
      const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      expect(registryKeys(rt.dbFile())).toContain(canonicalWsPath(wsDir)) // 归一命中同键——不注销
      dispose()
    } finally {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })

  it('worktree 成员工作区被官方删除（官方 registry 只剩主项目行）后，其注册行在下次装载被注销', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-recon-wt-'))
    try {
      const wsDir = join(root, 'ws')
      const member = join(wsDir, '.forge', 'worktrees', 'plugins')
      mkdirSync(member, { recursive: true })
      const dispose0 = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      dispose0()
      seedRow(rt.dbFile(), member, 'p-wt')
      rt.workspaceRows.push({ id: 'w1', path: wsDir, title: 'WS' }) // 成员行已被官方删除
      const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      expect(registryKeys(rt.dbFile())).not.toContain(canonicalWsPath(member)) // 成员孤儿行注销
      expect(registryKeys(rt.dbFile())).toContain(canonicalWsPath(wsDir)) // 主项目行保留
      dispose()
    } finally {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })

  it('主项目与其 worktree 成员行均在官方 registry 时，两者的注册行都保留', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-recon-both-'))
    try {
      const wsDir = join(root, 'ws')
      const member = join(wsDir, '.forge', 'worktrees', 'plugins')
      mkdirSync(member, { recursive: true })
      const dispose0 = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      dispose0()
      seedRow(rt.dbFile(), wsDir, 'p-main')
      seedRow(rt.dbFile(), member, 'p-wt')
      rt.workspaceRows.push(
        { id: 'w1', path: wsDir, title: 'WS' },
        { id: 'w2', path: member, title: 'WT' },
      )
      const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      const keys = registryKeys(rt.dbFile())
      expect(keys).toContain(canonicalWsPath(wsDir))
      expect(keys).toContain(canonicalWsPath(member))
      dispose()
    } finally {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })

  it('注销前探目录：注册行路径不可达 → 跳过注销保留该行 + warn 留痕（载荷含路径），可达孤儿照常注销', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-recon-unreach-'))
    try {
      const wsDir = join(root, 'ws')
      mkdirSync(wsDir, { recursive: true })
      const dispose0 = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      dispose0()
      const gone = join(root, 'gone')
      const lost = join(root, 'lost')
      mkdirSync(gone, { recursive: true }) // gone 可达（真孤儿）
      // lost 只种行不建目录（不可达——瞬时不可达不判孤儿）
      seedRow(rt.dbFile(), gone, 'p-gone')
      seedRow(rt.dbFile(), lost, 'p-lost')
      rt.workspaceRows.push({ id: 'w1', path: wsDir, title: 'WS' })
      const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      const keys = registryKeys(rt.dbFile())
      expect(keys).not.toContain(canonicalWsPath(gone)) // 可达孤儿照常注销
      expect(keys).toContain(canonicalWsPath(lost)) // 不可达行跳过注销保留
      const warns = rt.diag.filter(
        (d) =>
          d['event'] === 'knowledge-register' &&
          d['level'] === 'warn' &&
          String(d['message']).includes('目录不可达'),
      )
      expect(warns).toHaveLength(1)
      const warnPayload = warns.at(0)
      if (warnPayload === undefined)
        throw new Error('expected exactly one warn payload')
      expect(String(warnPayload['message'])).toContain(canonicalWsPath(lost)) // 载荷含路径
      dispose()
    } finally {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })

  it('全局库注册行（project_id 空）不被注销：官方 registry 无同路径行时该行保留', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-recon-global-'))
    try {
      const wsDir = join(root, 'ws')
      const gDir = join(root, 'global')
      mkdirSync(wsDir, { recursive: true })
      mkdirSync(gDir, { recursive: true })
      const dispose0 = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      dispose0()
      seedRow(rt.dbFile(), gDir, null) // 全局库注册行
      const gone = join(root, 'gone')
      mkdirSync(gone, { recursive: true })
      seedRow(rt.dbFile(), gone, 'p-gone') // 对照组：项目孤儿行
      rt.workspaceRows.push({ id: 'w1', path: wsDir, title: 'WS' })
      const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      const keys = registryKeys(rt.dbFile())
      expect(keys).toContain(canonicalWsPath(gDir)) // 全局行保留
      expect(keys).not.toContain(canonicalWsPath(gone)) // 项目孤儿行照常注销
      dispose()
    } finally {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })

  it('官方 workspaceRegistry 面缺席或劣形（list 非函数）：回填枚举即抛（fail-soft error 留痕）——既有孤儿注册行零删除', async () => {
    for (const malform of ['absent', 'deformed'] as const) {
      const rt = freshRt()
      const root = mkdtempSync(
        join(tmpdir(), `dsh-forge-kn-recon-face-${malform}-`),
      )
      try {
        const wsDir = join(root, 'ws')
        mkdirSync(wsDir, { recursive: true })
        const dispose0 = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
        await settle()
        dispose0()
        const gone = join(root, 'gone')
        mkdirSync(gone, { recursive: true })
        seedRow(rt.dbFile(), gone, 'p-gone')
        const ctx = rt.ctx() as Record<string, unknown>
        if (malform === 'absent') delete ctx['workspaceRegistry']
        else ctx['workspaceRegistry'] = { get: async () => undefined } // 劣形：list 缺席
        const dispose = knowledgePlugin(
          ctx as unknown as Parameters<typeof knowledgePlugin>[0],
          { dbFile: rt.dbFile() },
        )
        await settle()
        expect(registryKeys(rt.dbFile())).toContain(canonicalWsPath(gone)) // 零删除
        expect(unregisterDiags(rt)).toHaveLength(0)
        expect(
          rt.diag.some(
            (d) =>
              d['event'] === 'knowledge-register' &&
              d['level'] === 'error' &&
              String(d['message']).includes('回填枚举失败'),
          ),
        ).toBe(true)
        dispose()
      } finally {
        rmSync(root, {
          recursive: true,
          force: true,
          maxRetries: 10,
          retryDelay: 50,
        })
      }
    }
  })

  it('单行注销抛错不阻断其余行：SQLite BEFORE DELETE 触发器注入单行失败，后续孤儿行仍被注销 + error 留痕', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-recon-throw-'))
    try {
      const wsDir = join(root, 'ws')
      mkdirSync(wsDir, { recursive: true })
      const dispose0 = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      dispose0()
      const a = join(root, 'a')
      const b = join(root, 'b')
      mkdirSync(a, { recursive: true })
      mkdirSync(b, { recursive: true })
      seedRow(rt.dbFile(), a, 'p-a')
      seedRow(rt.dbFile(), b, 'p-b')
      // 单行失败注入：b 行 DELETE 触发 ABORT（独立连接建触发器——插件侧 remove 命中即抛）
      withDb(rt.dbFile(), (db) => {
        const key = canonicalWsPath(b).replace(/'/g, "''") // 触发器体内不能绑参——字面量插值（单引号倍增转义）
        db.prepare(
          `CREATE TRIGGER recon_throw BEFORE DELETE ON knowledge_registry WHEN OLD.ws_path = '${key}' BEGIN SELECT RAISE(ABORT, 'injected'); END`,
        ).run()
      })
      rt.workspaceRows.push({ id: 'w1', path: wsDir, title: 'WS' })
      const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      const keys = registryKeys(rt.dbFile())
      expect(keys).not.toContain(canonicalWsPath(a)) // 其余行不阻断，照常注销
      expect(keys).toContain(canonicalWsPath(b)) // 抛错行保留（事务回滚）
      const errors = rt.diag.filter(
        (d) =>
          d['event'] === 'knowledge-register' &&
          d['level'] === 'error' &&
          String(d['message']).includes('注销失败'),
      )
      expect(errors).toHaveLength(1)
      const errorPayload = errors.at(0)
      if (errorPayload === undefined)
        throw new Error('expected exactly one error payload')
      expect(String(errorPayload['message'])).toContain(canonicalWsPath(b)) // 载荷含路径
      expect(unregisterDiags(rt).map((d) => String(d['message']))).toHaveLength(
        1,
      ) // 仅 a 成功留痕
      dispose()
    } finally {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })

  it('注销幂等：同一孤儿态连续两次装载——第一次注销一次，第二次零注销', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-recon-idem-'))
    try {
      const wsDir = join(root, 'ws')
      mkdirSync(wsDir, { recursive: true })
      const dispose0 = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      dispose0()
      const gone = join(root, 'gone')
      mkdirSync(gone, { recursive: true })
      seedRow(rt.dbFile(), gone, 'p-gone')
      rt.workspaceRows.push({ id: 'w1', path: wsDir, title: 'WS' })
      const dispose1 = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      dispose1()
      expect(unregisterDiags(rt)).toHaveLength(1) // 第一次：注销一次
      const dispose2 = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      dispose2()
      expect(unregisterDiags(rt)).toHaveLength(1) // 第二次：零注销（幂等）
      expect(registryKeys(rt.dbFile())).not.toContain(canonicalWsPath(gone))
    } finally {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })

  it('注销留痕载荷含路径：每条成功注销的 diag message 携带被注销行的归一键', async () => {
    const rt = freshRt()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-recon-diag-'))
    try {
      const wsDir = join(root, 'ws')
      mkdirSync(wsDir, { recursive: true })
      const dispose0 = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      dispose0()
      const gone = join(root, 'gone')
      mkdirSync(gone, { recursive: true })
      seedRow(rt.dbFile(), gone, 'p-gone')
      rt.workspaceRows.push({ id: 'w1', path: wsDir, title: 'WS' })
      const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
      await settle()
      const diags = unregisterDiags(rt)
      expect(diags).toHaveLength(1)
      const diagPayload = diags.at(0)
      if (diagPayload === undefined)
        throw new Error('expected exactly one unregister diag payload')
      expect(String(diagPayload['message'])).toContain(canonicalWsPath(gone))
      dispose()
    } finally {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })

  it('结构守卫：knowledge 服务面不新增注销方法——plugins/knowledge/host 源码零 unregisterProject 引用', async () => {
    const { readdirSync, readFileSync } = await import('node:fs')
    const hostRoot = join(import.meta.dirname, '..', 'host')
    const files: string[] = []
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name)
        if (e.isDirectory()) walk(p)
        else if (/\.(ts|tsx|js|mjs)$/.test(e.name)) files.push(p)
      }
    }
    walk(hostRoot)
    expect(files.length).toBeGreaterThan(0)
    for (const f of files) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/unregisterProject/)
    }
  })
})

describe('名形 pin（fix-19）：注册 tool 名全集匹配供应商工具名形', () => {
  /** 官方件占位 tool（dsh ToolRuntime 同场注册面——全集迭代断言不区分来源） */
  const placeholderTool: ToolDefinition = defineTool({
    name: 'read_file',
    description: 'official fixture placeholder',
    parameters: {},
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: () => [],
    },
    execute: async () => ({}),
  })

  it('全部注册 tool 名匹配 ^[a-zA-Z0-9_-]+$（OpenAI 兼容端点强校验名形——含官方件在场时亦然，防未来再犯）', () => {
    const rt = freshRt()
    // 官方件占位先行注册（dsh ToolRuntime 同场注册面——全集迭代断言不区分来源）
    rt.ctx().tools.register(placeholderTool)
    const dispose = knowledgePlugin(rt.ctx(), { dbFile: rt.dbFile() })
    expect(
      rt.registeredTools.length,
      '官方占位 + 产品双 tool 同场',
    ).toBeGreaterThanOrEqual(3)
    for (const tool of rt.registeredTools) {
      // 点号等违例名形 = 严格校验端点（DeepSeek）逐请求 400、会话不可用——fix-19 回归锚
      expect(tool.name, `tool 名形违规（端点 400 面）：${tool.name}`).toMatch(
        /^[a-zA-Z0-9_-]+$/,
      )
    }
    dispose()
  })
})
