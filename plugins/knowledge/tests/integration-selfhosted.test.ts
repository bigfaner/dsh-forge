// 集成自证（1.7 A2 服务切换后形态）—— tool 调用链穿透插件自有服务（自持库供数）
// 并落 recall_logs。宿主形态：临时 runtime 装配本插件（自持库 dbFile + 注册表种子 +
// config 静态绑定表）——零 core（SC-2 结构自证由 boundaries.test 钉）；断言：
// search → hits → 日志行（sessionRecall 服务面读回：search 命中行 + read-abstract 行，
// sessionId 分组）；真实链路 e2e（dogfood 模型）归 4.2。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  createKnowledgeRegistry,
  openKnowledgeDatabase,
} from '../host/storage/index.js'
import knowledgePlugin from '../host/index.js'
import { canonicalWsPath } from '../host/storage/registry.js'
import { projectKeyOf } from '@dsh-forge/lib-path'
import type { KnowledgePromptSection } from '../host/tools/index.js'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { EntryAbstract, SearchHit } from '../host/service/index.js'
import type { BrowseKnowledgeService } from '../host/service/index.js'

// ── 测试环境 ──

const tempRoots: string[] = []
const disposers: Array<() => void> = []

afterAll(() => {
  for (const d of disposers) d()
  for (const root of tempRoots)
    rmSync(root, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 50,
    })
})

/** 临时装配：自持库 + 注册表种子（wsPath → knowledge_dir）+ 插件装配（静态绑定表） */
async function mount(corpus: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-int-'))
  tempRoots.push(root)
  const wsDir = join(root, 'ws')
  const knowledgeDir = join(wsDir, '.knowledge')
  mkdirSync(knowledgeDir, { recursive: true })
  for (const [rel, body] of Object.entries(corpus)) {
    const target = join(knowledgeDir, rel)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, body)
  }

  // ① 自持库 + 注册行（种子迁移径等价：wsPath canonical 键 → knowledge_dir）
  const db = openKnowledgeDatabase(join(root, 'knowledge.db'))
  const registry = createKnowledgeRegistry(db)
  registry.upsert(wsDir, knowledgeDir)

  // ② 插件装配（config 静态绑定表 = 两级解析第一级；tools/systemPrompt 桩捕获注册面；
  //    provide 捕获 'knowledge' 服务——host 桥面世消费面同构）
  const registeredTools: ToolDefinition[] = []
  const sections: KnowledgePromptSection[] = []
  const provided = new Map<string, unknown>()
  // 键域收敛（knowledge-worktree-multi-checkout §3：键 = project_key）：工具面三级解析
  // ② 级注册表命中返回主检出派生键——静态绑定 projectId 不再经工具链（legacyQuery 过渡
  // 径随 findByWorktreePath 退役），夹具绑定键同取派生键域。
  const projectId = projectKeyOf(canonicalWsPath(wsDir))
  disposers.push(() => db.close())
  disposers.push(
    knowledgePlugin(
      {
        tools: { register: (d) => (registeredTools.push(d), () => undefined) },
        systemPrompt: { section: (s) => (sections.push(s), () => undefined) },
        reflect: {
          get: () => undefined,
          provide: (name: string, value: unknown) => (
            provided.set(name, value),
            () => provided.delete(name)
          ),
        },
        connection: { fetch: { register: () => undefined } },
        workspaceRegistry: { list: async () => [], get: async () => undefined },
      },
      {
        dbFile: join(root, 'knowledge.db'),
        projects: [{ wsPath: wsDir, projectId }],
      },
    ),
  )
  const service = provided.get('knowledge') as BrowseKnowledgeService

  return {
    service,
    db,
    tools: registeredTools,
    sections,
    projectId,
    sessionId: 'sess-int-1',
    wsDir,
    knowledgeDir,
    exec: {
      agent: { session: { id: 'sess-int-1', header: { cwd: wsDir } } },
    } as unknown as Parameters<ToolDefinition['execute']>[1],
  }
}

// ── 用例 ──

describe('tool 调用链穿透插件自有服务并落 recall_logs（集成自证——零 core）', () => {
  const CORPUS = {
    'backend/api-spec.md':
      '---\ntitle: API 规范\nid: kb-api\nstatus: confirmed\nsummary: 接口设计规范\nkeywords: [api, backend]\n---\n正文',
    'backend/auth.md':
      '---\ntitle: 认证基线\nid: kb-auth\nstatus: confirmed\nsummary: 会话与令牌认证基线\nkeywords: [api, security]\n---\n正文',
    'frontend/theme.md':
      '---\ntitle: 主题令牌\nsummary: 设计令牌与主题联动\nkeywords: [css, frontend]\n---\n正文',
  }

  it('search → hits（域前缀 + 关键词过滤，摘要先行）→ sessionRecall 读回 search 日志行', async () => {
    const { tools, service, projectId, sessionId, exec } = await mount(CORPUS)
    const search = tools.find((t) => t.name === 'knowledge_search')
    if (search === undefined) throw new Error('knowledge_search 未注册')

    const outcome = (await search.execute(
      { domain_prefix: 'backend', text: 'api' },
      exec,
    )) as { hint: string | null; hits: SearchHit[] }
    const hits = outcome.hits
    expect(outcome.hint).toBeNull()
    expect(hits.length).toBe(2)
    expect(hits.every((h) => h.domainPath.startsWith('backend'))).toBe(true) // 域前缀过滤（场景④）
    expect(hits.map((h) => h.title).sort()).toEqual(['API 规范', '认证基线'])

    // 日志行读回（服务面单表同源）：本会话 search 分组 ≥1、命中快照展开、verb = search
    const groups = await service.sessionRecall({ projectId, sessionId })
    const searchGroups = groups.filter((g) => g.verb === 'search')
    expect(searchGroups.length).toBe(1)
    expect(searchGroups[0]?.hitCount).toBe(2)
    expect(searchGroups[0]?.hits.map((h) => h.title).sort()).toEqual([
      'API 规范',
      '认证基线',
    ])
    // keywords 退役：query_json 快照零 keywords 键（存量快照行保留 legacy 可选键——读面兼容）
    expect(searchGroups[0]?.query).toEqual({
      domainPrefix: 'backend',
      text: 'api',
    })
  })

  it('search limit 截断双层一致（1.18）：工具出参 hits = recall_logs 该 call 命中行数', async () => {
    const corpus: Record<string, string> = {}
    for (let i = 0; i < 6; i += 1) {
      corpus[`pin/e${i}.md`] =
        `---\ntitle: limitpin guide ${i}\nid: kb-pin-${i}\nstatus: confirmed\nsummary: limitpin limitpin usage note ${i}\nkeywords: [limitpin, k${i}]\n---\n正文 ${i}`
    }
    for (let i = 0; i < 8; i += 1) {
      corpus[`filler/f${i}.md`] =
        `---\ntitle: Filler ${i}\nid: kb-filler-${i}\nstatus: confirmed\nsummary: filler corpus filler${i} unrelated words\nkeywords: [filler${i}]\n---\n正文 ${i}`
    }
    const { tools, service, projectId, sessionId, exec } = await mount(corpus)
    const search = tools.find((t) => t.name === 'knowledge_search')
    if (search === undefined) throw new Error('knowledge_search 未注册')

    // 显式 limit=2：出参 2 条，落账同 call 恰 2 行
    const out2 = (await search.execute(
      { text: 'limitpin', limit: 2 },
      exec,
    )) as { hint: string | null; hits: SearchHit[] }
    expect(out2.hits).toHaveLength(2)
    const groups2 = (
      await service.sessionRecall({ projectId, sessionId })
    ).filter((g) => g.verb === 'search')
    expect(groups2).toHaveLength(1)
    expect(groups2[0]?.hitCount).toBe(2)
    expect(groups2[0]?.hits.map((h) => h.title).sort()).toEqual(
      out2.hits.map((h) => h.title).sort(),
    )

    // 缺省 limit=3：出参 3 条，落账 3 行（第二次调用 → 第二组）
    const out3 = (await search.execute({ text: 'limitpin' }, exec)) as {
      hint: string | null
      hits: SearchHit[]
    }
    expect(out3.hits).toHaveLength(3)
    const groups3 = (
      await service.sessionRecall({ projectId, sessionId })
    ).filter((g) => g.verb === 'search')
    expect(groups3).toHaveLength(2)
    // sessionRecall 组序 = 最近调用在前
    expect(groups3[0]?.hitCount).toBe(3)
    expect(groups3[0]?.hits.map((h) => h.title).sort()).toEqual(
      out3.hits.map((h) => h.title).sort(),
    )
  })

  it('read-abstract → EntryAbstract（不含正文）→ 同会话追加 read-abstract 日志行', async () => {
    const { tools, service, projectId, sessionId, exec } = await mount(CORPUS)
    const search = tools.find((t) => t.name === 'knowledge_search')
    const readAbstract = tools.find((t) => t.name === 'knowledge_read_abstract')
    if (search === undefined || readAbstract === undefined)
      throw new Error('双 tool 未注册')

    const { hits } = (await search.execute({}, exec)) as {
      hint: string | null
      hits: SearchHit[]
    }
    const target = hits.find((h) => h.frontmatterId === 'kb-api')
    if (target === undefined) throw new Error('语料命中缺失')

    const abstract = (await readAbstract.execute(
      { id: target.frontmatterId },
      exec,
    )) as EntryAbstract
    expect(abstract.title).toBe('API 规范')
    expect(abstract).not.toHaveProperty('body') // 场景⑤：不含正文

    const groups = await service.sessionRecall({ projectId, sessionId })
    const raGroup = groups.find((g) => g.verb === 'read-abstract')
    expect(raGroup).toBeDefined()
    expect(raGroup?.hitCount).toBe(1)
    expect(raGroup?.query).toMatchObject({ entryId: target.entryId })
    // agentic search 多步链留痕：同会话内 search 与 read-abstract 两组并存
    expect(groups.map((g) => g.verb).sort()).toEqual([
      'read-abstract',
      'search',
    ])
  })

  it('绑定缺席（cwd ≠ 任何绑定行）→ 可读失败，不落日志不炸链路', async () => {
    const { tools, service, projectId } = await mount(CORPUS)
    const search = tools.find((t) => t.name === 'knowledge_search')
    if (search === undefined) throw new Error('knowledge_search 未注册')
    await expect(
      search.execute({}, {
        agent: {
          session: {
            id: 'sess-x',
            header: { cwd: 'C:\\definitely\\not\\bound' },
          },
        },
      } as unknown as Parameters<ToolDefinition['execute']>[1]),
    ).rejects.toThrow(/项目不存在/) // 三级查询兜底回退 cwd 键 → requireProject fail-loud（§3.1 第③级口径）
    const groups = await service.sessionRecall({
      projectId,
      sessionId: 'sess-x',
    })
    expect(groups).toHaveLength(0) // 失败于解析点，未触服务——无日志行
  })

  it('服务面未绑定 projectId（两级解析第一级缺席）→ fail-loud 裸错', async () => {
    const { service } = await mount(CORPUS)
    await expect(
      service.listEntries({ projectId: 'p-not-bound' }),
    ).rejects.toThrow(/项目不存在/)
  })

  it('knowledge_write 未声明 type（typeFinal undefined）→ written 回执 lossless JSON 合规（typeJudged 键缺席——bug 62211111 同族：显式 undefined 整值拒绝）', async () => {
    const { tools, exec } = await mount(CORPUS)
    const write = tools.find((t) => t.name === 'knowledge_write')
    if (write === undefined) throw new Error('knowledge_write 未注册')
    const outcome = (await write.execute(
      {
        title: 'lossless json compliance probe',
        summary: '绑定链修复真机取证的输出边界合规验证条目',
        keywords: ['verification', 'lossless-json'],
        body: 'typeFinal undefined 时回执不得携带显式 undefined 属性。',
        'necessity.stable': true,
        'necessity.non_trivial': true,
        'necessity.value': true,
        'necessity.reason': '1.1 取证验证条目——蒸馏阶段清理',
      },
      exec,
    )) as Record<string, unknown>
    expect(outcome.outcome).toBe('written')
    // harness lossless JSON 同口径：Own 键值不得为 undefined
    for (const [k, v] of Object.entries(outcome))
      expect(v, `键 ${k}`).not.toBeUndefined()
  })
})
