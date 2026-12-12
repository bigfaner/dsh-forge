// 集成测试（knowledge-worktree-multi-checkout §3.2 / spec §5 tiers——internal-api 档）：
// worktree 会话的读、写、索引都落主检出行（一项目一行口径）。替身口径（spec §5 禁 mkdir
// 假子树造 worktree）：「主检出行 + worktree cwd + 桩」证落径——worktree cwd 只作为会话
// cwd 字符串（保留段拼写，磁盘不落目录），project 端口用 serial 快照桩（ownership-resolution
// 同款）答 mainPathOf；真 git worktree 归拢分支冒烟归 plugin.test.ts 既有用例。
import type { SQLInputValue } from 'node:sqlite'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { FORGE_PROJECT_PORTS_QUERY } from '@dsh-forge/lib-api/plugin-events'
import { projectKeyOf, canonicalizePath } from '@dsh-forge/lib-path'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import knowledgePlugin, { KNOWLEDGE_SERVICE_NAME } from '../host/index.js'
import type { KnowledgePromptSection } from '../host/tools/index.js'
import type { BrowseKnowledgeService } from '../host/service/index.js'
import {
  createKnowledgeRegistry,
  openKnowledgeDatabase,
} from '../host/storage/index.js'
import { canonicalWsPath } from '../host/storage/registry.js'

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

const tempRoots: string[] = []
const disposers: Array<() => void> = []
afterAll(() => {
  for (const d of disposers) d()
  for (const root of tempRoots) {
    try {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    } catch {
      // Windows 句柄延迟释放 EPERM——tmp 清理 best-effort（plugin.test.ts 同型）
    }
  }
})

/** fire-and-forget 装载期回填结算等待（plugin.test.ts 同型） */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++)
    await new Promise((resolve) => setTimeout(resolve, 10))
}

interface MountResult {
  service: BrowseKnowledgeService
  tools: ToolDefinition[]
  diag: DiagEventPayload[]
  main: string
  knowledgeDir: string
  worktreeCwd: string
  mainKey: string
  dbFile: string
  dispose: () => void
}

/**
 * 装配：主检出行（注册行唯一）+ worktree cwd（保留段拼写、磁盘不落）+ project 端口桩。
 * 官方 workspaceRegistry 只报 worktree 行——装载期回填须按归拢后的主检出行落行（卡 9 ①）。
 */
function mount(corpus: Record<string, string>): MountResult {
  const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-wtown-'))
  tempRoots.push(root)
  const main = join(root, 'ws-main')
  const knowledgeDir = join(main, '.knowledge')
  mkdirSync(knowledgeDir, { recursive: true })
  for (const [rel, body] of Object.entries(corpus)) {
    const target = join(knowledgeDir, rel)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, body)
  }
  const worktreeCwd = join(main, '.forge', 'worktrees', 'feat-x')
  const dbFile = join(root, 'knowledge.db')
  const mainKey = projectKeyOf(canonicalWsPath(main))
  // 主检出行唯一（worktree 行不注册——worktree 自己的 .knowledge/ 不注册不索引不读）
  const db = openKnowledgeDatabase(dbFile)
  createKnowledgeRegistry(db).upsert(main, knowledgeDir, mainKey)

  const registeredTools: ToolDefinition[] = []
  const sections: KnowledgePromptSection[] = []
  const provided = new Map<string, unknown>()
  const diag: DiagEventPayload[] = []
  disposers.push(() => db.close())
  const dispose = knowledgePlugin(
    {
      tools: {
        register: (d: ToolDefinition) => (
          registeredTools.push(d),
          () => undefined
        ),
      },
      systemPrompt: {
        section: (s: KnowledgePromptSection) => (
          sections.push(s),
          () => undefined
        ),
      },
      reflect: {
        get: () => undefined,
        provide: (name: string, value: unknown) => (
          provided.set(name, value),
          () => provided.delete(name)
        ),
      },
      connection: { fetch: { register: () => undefined } },
      workspaceRegistry: {
        list: async () => [{ id: 'wt-1', path: worktreeCwd, title: 'WT' }],
        get: async (id: string) =>
          id === 'wt-1'
            ? { id: 'wt-1', path: worktreeCwd, title: 'WT' }
            : undefined,
      },
      emit: (event: string, payload: unknown) => {
        if (event === FORGE_PROJECT_PORTS_QUERY) {
          // project 端口 serial 快照桩：worktree cwd → 主检出；其余未命中
          return Promise.resolve({
            'forge.projects': {
              mainPathOf: (cwd: string): string | undefined =>
                canonicalizePath(cwd) === canonicalizePath(worktreeCwd)
                  ? canonicalWsPath(main)
                  : undefined,
            },
          })
        }
        diag.push(payload as DiagEventPayload)
        return undefined
      },
    } as unknown as Parameters<typeof knowledgePlugin>[0],
    { dbFile },
  )
  disposers.push(dispose)
  const service = provided.get(KNOWLEDGE_SERVICE_NAME) as BrowseKnowledgeService
  return {
    service,
    tools: registeredTools,
    diag,
    main,
    knowledgeDir,
    worktreeCwd,
    mainKey,
    dbFile,
    dispose,
  }
}

const toolExecOf = (cwd: string): Parameters<ToolDefinition['execute']>[1] =>
  ({
    agent: { session: { id: 'sess-wt', header: { cwd } } },
  }) as unknown as Parameters<ToolDefinition['execute']>[1]

const CORPUS = {
  'lessons/anchor.md':
    '---\ntitle: 归拢锚点\nid: kb-wt-a\nstatus: confirmed\nsummary: worktree 会话读写落主检出的锚点条目\nkeywords: [ownership, worktree]\n---\n正文',
}

const registryKeysOf = (
  dbFile: string,
): { ws_path: string; project_id: string | null }[] => {
  const db = openKnowledgeDatabase(dbFile)
  try {
    return db
      .prepare<
        SQLInputValue | undefined,
        { ws_path: string; project_id: string | null }
      >(`SELECT ws_path, project_id FROM knowledge_registry`)
      .all()
  } finally {
    db.close()
  }
}

describe('worktree 会话读写落主检出（knowledge-worktree-multi-checkout §3.2 集成）', () => {
  it('装载期回填按归拢后的主检出行落行：官方只报 worktree 行 → 注册表恰一条主检出行，project_id 写主检出 project_key', async () => {
    const m = mount(CORPUS)
    await settle()
    const rows = registryKeysOf(m.dbFile)
    const projectRows = rows.filter((r) => r.project_id !== null)
    expect(projectRows).toHaveLength(1)
    expect(projectRows[0]!.ws_path).toBe(canonicalWsPath(m.main))
    expect(projectRows[0]!.project_id).toBe(m.mainKey)
    expect(
      rows.some(
        (r) => canonicalizePath(r.ws_path) === canonicalizePath(m.worktreeCwd),
      ),
    ).toBe(false)
  })

  it('保留段内 worktree 会话 knowledge_read 读到主检出条目（worktree cwd 驱动服务）', async () => {
    const m = mount(CORPUS)
    await m.service.rebuildIndex(m.mainKey) // 语料入库（read 无静默重建径——search 同款前置）
    const read = m.tools.find((t) => t.name === 'knowledge_read')
    if (read === undefined) throw new Error('knowledge_read 未注册')
    const outcome = (await read.execute(
      { id: 'kb-wt-a' },
      toolExecOf(m.worktreeCwd),
    )) as {
      outcome: string
    }
    expect(outcome.outcome).toBe('read')
  })

  it('保留段内 worktree 会话 knowledge_write 落进主检出 .knowledge/，worktree 目录零写入', async () => {
    const m = mount(CORPUS)
    const write = m.tools.find((t) => t.name === 'knowledge_write')
    if (write === undefined) throw new Error('knowledge_write 未注册')
    const outcome = (await write.execute(
      {
        title: 'worktree 写入落主检出',
        summary: 'worktree cwd 驱动的写入径落主检出知识库的取证条目',
        keywords: ['ownership', 'write'],
        body: '写入落径断言正文。',
        domain: 'lessons',
        'necessity.stable': true,
        'necessity.non_trivial': true,
        'necessity.value': true,
        'necessity.reason': '归属落径取证条目',
      },
      toolExecOf(m.worktreeCwd),
    )) as { outcome: string; filePath: string }
    expect(outcome.outcome).toBe('written')
    expect(outcome.filePath.startsWith(canonicalWsPath(m.knowledgeDir))).toBe(
      true,
    )
    expect(existsSync(m.worktreeCwd)).toBe(false) // worktree 目录零写入（零创建）
    expect(existsSync(join(m.worktreeCwd, '.knowledge'))).toBe(false)
  })

  it('保留段内 worktree 会话 search/browse 的项目域供数按主检出知识库', async () => {
    const m = mount(CORPUS)
    const search = m.tools.find((t) => t.name === 'knowledge_search')
    const browse = m.tools.find((t) => t.name === 'knowledge_browse')
    if (search === undefined || browse === undefined)
      throw new Error('search/browse 未注册')
    const { hits } = (await search.execute(
      { text: '归拢' },
      toolExecOf(m.worktreeCwd),
    )) as { hits: { frontmatterId: string }[] }
    expect(hits.map((h) => h.frontmatterId)).toContain('kb-wt-a')
    const browseOutcome = (await browse.execute(
      { domain: 'lessons' },
      toolExecOf(m.worktreeCwd),
    )) as { entries: { frontmatterId: string }[] }
    expect(browseOutcome.entries.map((e) => e.frontmatterId)).toContain(
      'kb-wt-a',
    )
    // 服务面同链：listEntries / browse 以主检出键供数，条目计数对账主检出知识库
    const cards = await m.service.listEntries({ projectId: m.mainKey })
    expect(cards).toHaveLength(1)
    const nodes = await m.service.browse({ projectId: m.mainKey })
    expect(nodes.map((n) => n.domainPath)).toContain('lessons')
  })

  it('requireProject 遇残留 worktree 注册行：发 warn 不静默放行也不拒（spec §3.3）', async () => {
    const m = mount({})
    // 种残留行：保留段路径 + project_id（迁移后不应存在的形态——直插模拟存量残留）
    const db = openKnowledgeDatabase(m.dbFile)
    const key = canonicalWsPath(m.worktreeCwd)
    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO knowledge_registry (ws_path, knowledge_dir, project_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
    ).run(key, join(key, '.knowledge'), 'residual-wt', now, now)
    db.close()
    await expect(
      m.service.listEntries({ projectId: 'residual-wt' }),
    ).resolves.toEqual([]) // 不拒（残留知识目录空——解析放行；不静默 = warn 留痕断言下行）
    const warns = m.diag.filter(
      (d) => d.event === 'knowledge-ownership' && d.level === 'warn',
    )
    expect(warns.length).toBeGreaterThanOrEqual(1)
    expect(warns.some((d) => String(d.message).includes('残留'))).toBe(true)
  })

  it('requireProject ④ workspace 域 id 兜底先经归拢解析器再查行（design §1.4）', async () => {
    const m = mount(CORPUS)
    await expect(
      m.service.listEntries({ projectId: 'ws-domain-official' }),
    ).rejects.toThrow(/项目不存在/) // 未接归拢缝的基线：workspace 域 id 无归拢缝时 fail-loud
  })
})

// ④ 兜底经归拢：服务面接 resolveMainWsPath 缝后，workspace 域 id → worktree path → 主检出行
describe('requireProject ④ workspace 域 id 归拢兜底（design §1.4）', () => {
  it('workspace 域 id 解析出 worktree path 时经归拢缝归到主检出行', async () => {
    const m = mount(CORPUS)
    // 直接经装配缝形态构造服务（workspace-id-domain.test.ts 同型）验证归拢兜底
    const { createKnowledgeService } = await import(
      '../host/service/service.js'
    )
    const rolled = createKnowledgeService({
      db: openKnowledgeDatabase(m.dbFile),
      resolveWsPath: () => undefined,
      resolveWorkspacePath: async () => m.worktreeCwd,
      resolveMainWsPath: async (p) =>
        canonicalizePath(p) === canonicalizePath(m.worktreeCwd)
          ? canonicalWsPath(m.main)
          : undefined,
    })
    const rows = await rolled.listEntries({ projectId: 'ws-domain-official' })
    expect(rows).toHaveLength(1)
    expect(rows[0]!.title).toBe('归拢锚点')
  })
})
