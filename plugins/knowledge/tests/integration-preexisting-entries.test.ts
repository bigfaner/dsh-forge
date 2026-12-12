// 集成测试（fix-2 knowledge：存量 .knowledge 条目索引收敛——bug 984e1fc2）：
// 注册落行与装载期回填落行后，存量条目须进入 knowledge_entries（rebuildKnowledgeIndex
// 全集再生单源），worktree/主检出会话 knowledge_read / knowledge_search 即可命中。
// 替身口径（spec §5）：测试进程内组装真实 knowledge host（真实 sqlite 库文件 + 真实临时
// 目录知识文件），project 端口 serial 快照桩，官方 workspaceRegistry 投影供回填枚举。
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
import { projectKeyOf } from '@dsh-forge/lib-path'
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
      // Windows 句柄延迟释放 EPERM——tmp 清理 best-effort（integration-worktree-ownership 同型）
    }
  }
})

/** fire-and-forget 装载期回填结算等待（integration-worktree-ownership 同型） */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 30; i++)
    await new Promise((resolve) => setTimeout(resolve, 10))
}

interface MountResult {
  service: BrowseKnowledgeService
  tools: ToolDefinition[]
  diag: DiagEventPayload[]
  main: string
  knowledgeDir: string
  mainKey: string
  dbFile: string
  dispose: () => void
}

/**
 * 装配：主检出预置知识文件 + 真实 sqlite 库（行集由用例自定）+ workspaceRegistry 投影报
 * 主检出行（官方宿主注册行形态）。零手工 rebuild、零手工 scan-register——收敛只靠装配链。
 */
function mount(corpus: Record<string, string>): MountResult {
  const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-preexist-'))
  tempRoots.push(root)
  const main = join(root, 'ws-main')
  const knowledgeDir = join(main, '.knowledge')
  for (const [rel, body] of Object.entries(corpus)) {
    const target = join(knowledgeDir, rel)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, body)
  }
  const dbFile = join(root, 'knowledge.db')
  const mainKey = projectKeyOf(canonicalWsPath(main))

  const registeredTools: ToolDefinition[] = []
  const sections: KnowledgePromptSection[] = []
  const provided = new Map<string, unknown>()
  const diag: DiagEventPayload[] = []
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
        list: async () => [{ id: 'ws-1', path: main, title: 'Main' }],
        get: async (id: string) =>
          id === 'ws-1' ? { id: 'ws-1', path: main, title: 'Main' } : undefined,
      },
      emit: (event: string, payload: unknown) => {
        if (event === FORGE_PROJECT_PORTS_QUERY) {
          // project 端口 serial 快照桩：本用例主检出自答主检出（无 worktree 分支）
          return Promise.resolve({
            'forge.projects': {
              mainPathOf: (cwd: string): string | undefined =>
                cwd === main ? canonicalWsPath(main) : undefined,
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
    mainKey,
    dbFile,
    dispose,
  }
}

const toolExecOf = (cwd: string): Parameters<ToolDefinition['execute']>[1] =>
  ({
    agent: { session: { id: 'sess-main', header: { cwd } } },
  }) as unknown as Parameters<ToolDefinition['execute']>[1]

const CORPUS = {
  'lessons/preexist.md':
    '---\ntitle: 存量条目\nid: kb-preexist-a\nstatus: confirmed\nsummary: 主检出预置的存量条目（注册/装载期收敛对象）\nkeywords: [preexist, convergence]\n---\n存量正文',
}

/** 注册行只读取证（开库即关——句柄不跨断言滞留，避免 Windows 上锁文件阻塞清理） */
const registryRowOf = (
  dbFile: string,
  wsPath: string,
):
  | { wsPath: string; knowledgeDir: string; projectId: string | null }
  | undefined => {
  const db = openKnowledgeDatabase(dbFile)
  try {
    return createKnowledgeRegistry(db).findByWsPath(wsPath)
  } finally {
    db.close()
  }
}

const entriesOf = (dbFile: string): { id: string }[] => {
  const db = openKnowledgeDatabase(dbFile)
  try {
    return db
      .prepare<
        SQLInputValue | undefined,
        { id: string }
      >(`SELECT id FROM knowledge_entries ORDER BY id`)
      .all()
  } finally {
    db.close()
  }
}

describe('存量条目索引收敛（fix-2——bug 984e1fc2）', () => {
  it('AC1 注册径：主检出预置合法条目 → 装载期注册落行 → knowledge_read / knowledge_search 即命中（零手工 rebuild）', async () => {
    const m = mount(CORPUS)
    await settle()
    // 注册行已落（回填注册链——真实宿主 forgeProjects/register 后的 knowledge 侧落行同径）
    const row = registryRowOf(m.dbFile, canonicalWsPath(m.main))
    expect(row?.wsPath).toBe(canonicalWsPath(m.main))
    // 存量条目进入索引
    expect(entriesOf(m.dbFile).map((e) => e.id)).toContain('kb-preexist-a')
    // 主检出会话直接可读可搜——不经任何手工 rebuild / scan-register
    const read = m.tools.find((t) => t.name === 'knowledge_read')
    const search = m.tools.find((t) => t.name === 'knowledge_search')
    if (read === undefined || search === undefined)
      throw new Error('knowledge_read / knowledge_search 未注册')
    const readOutcome = (await read.execute(
      { id: 'kb-preexist-a' },
      toolExecOf(m.main),
    )) as { outcome: string }
    expect(readOutcome.outcome).toBe('read')
    const { hits } = (await search.execute(
      { text: '存量' },
      toolExecOf(m.main),
    )) as { hits: { frontmatterId: string }[] }
    expect(hits.map((h) => h.frontmatterId)).toContain('kb-preexist-a')
  })

  it('AC2 装载期回填既有注册行（不经 register / scan-register / 迁移）：宿主重启后存量条目进入 knowledge_entries 且可读，行字段不变', async () => {
    const m = mount(CORPUS)
    // 既有注册行：此前装载期回填落下的行（entries 未入索引的形态）——直插模拟重启前状态
    const db = openKnowledgeDatabase(m.dbFile)
    const now = new Date().toISOString()
    const wsPath = canonicalWsPath(m.main)
    db.prepare(
      `INSERT INTO knowledge_registry (ws_path, knowledge_dir, project_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
    ).run(wsPath, m.knowledgeDir, m.mainKey, now, now)
    db.close()
    expect(entriesOf(m.dbFile)).toEqual([]) // 前置：索引空
    await settle()
    // 存量条目进入 knowledge_entries 且可读
    expect(entriesOf(m.dbFile).map((e) => e.id)).toContain('kb-preexist-a')
    const read = m.tools.find((t) => t.name === 'knowledge_read')
    if (read === undefined) throw new Error('knowledge_read 未注册')
    const readOutcome = (await read.execute(
      { id: 'kb-preexist-a' },
      toolExecOf(m.main),
    )) as { outcome: string }
    expect(readOutcome.outcome).toBe('read')
    // registry 行字段不变（ws_path / knowledge_dir / project_id）
    const row = registryRowOf(m.dbFile, wsPath)
    expect(row?.wsPath).toBe(wsPath)
    expect(row?.knowledgeDir).toBe(m.knowledgeDir)
    expect(row?.projectId).toBe(m.mainKey)
  })

  it('AC3 knowledge_write 新写条目立即可读且 knowledge_entries 内 id 唯一；注册目录缺席/条目非法不抛未捕获异常并有 warn/error 诊断', async () => {
    // ① 注册目录缺席（skipMaterialize 回填径，目录未物化）——不抛、行照落、warn/error 诊断在场
    const bare = mount({})
    await settle()
    expect(existsSync(join(bare.main, '.knowledge'))).toBe(false)
    expect(registryRowOf(bare.dbFile, canonicalWsPath(bare.main))?.wsPath).toBe(
      canonicalWsPath(bare.main),
    )
    expect(
      bare.diag.some((d) => d.level === 'warn' || d.level === 'error'),
    ).toBe(true)
    // ② 条目非法（frontmatter 缺 id）——不抛、不入实体表、warn/error 诊断在场
    const illegal = mount({
      'notes/bad.md':
        '---\ntitle: 无 id 条目\nsummary: 非法样张\nkeywords: [bad]\n---\n正文',
    })
    await settle()
    expect(entriesOf(illegal.dbFile)).toEqual([])
    expect(
      illegal.diag.some((d) => d.level === 'warn' || d.level === 'error'),
    ).toBe(true)
    // ③ knowledge_write 新写条目立即可读，同一 id 在 knowledge_entries 唯一
    const m = mount(CORPUS)
    await settle()
    const write = m.tools.find((t) => t.name === 'knowledge_write')
    const read = m.tools.find((t) => t.name === 'knowledge_read')
    if (write === undefined || read === undefined)
      throw new Error('knowledge_write / knowledge_read 未注册')
    const wOutcome = (await write.execute(
      {
        title: '新写条目',
        summary: '新写立即可读取证',
        keywords: ['fresh'],
        body: '新写正文。',
        domain: 'notes',
        'necessity.stable': true,
        'necessity.non_trivial': true,
        'necessity.value': true,
        'necessity.reason': '收敛不回退取证',
      },
      toolExecOf(m.main),
    )) as { outcome: string; id: string }
    expect(wOutcome.outcome).toBe('written')
    const ids = entriesOf(m.dbFile).map((e) => e.id)
    expect(ids).toContain(wOutcome.id)
    expect(ids.filter((id) => id === wOutcome.id)).toHaveLength(1)
    const rOutcome = (await read.execute(
      { id: wOutcome.id },
      toolExecOf(m.main),
    )) as { outcome: string }
    expect(rOutcome.outcome).toBe('read')
  })
})
