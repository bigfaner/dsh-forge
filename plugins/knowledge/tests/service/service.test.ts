// 服务面单测（stage② 1.4 v4 形收口）：自持库供数读面 + 写门三法（write/read/confirm）
// ——幂等/静默重建联动/零命中哨兵行/热度口径/EntryNotFound 六码/两级解析 fail-loud/
// 准入（unconfirmed 拒且不露存在性）/CAS。
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import matter from 'gray-matter'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import {
  createKnowledgeRegistry,
  openKnowledgeDatabase,
} from '../../host/storage/index.js'
import { createKnowledgeService } from '../../host/service/service.js'
import { EntryNotFoundError } from '../../host/service/errors.js'
import type { BrowseKnowledgeService } from '../../host/service/types.js'

let home: string
let service: BrowseKnowledgeService
let projectId: string
let wsDir: string
let knowledgeDir: string
let db: import('@dsh-forge/lib-db').Database

beforeAll(() => {
  home = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-svc-'))
  wsDir = join(home, 'ws')
  knowledgeDir = join(wsDir, '.knowledge')
  mkdirSync(join(knowledgeDir, 'backend'), { recursive: true })
  // v4：id 缺席不入实体表——夹具全部带 id；api 为 confirmed（readAbstract/read 准入面）
  writeFileSync(
    join(knowledgeDir, 'backend', 'api.md'),
    '---\ntitle: API\nid: kb-api\nstatus: confirmed\nsummary: 接口规范\nkeywords: [api]\n---\n正文',
    'utf8',
  )
  writeFileSync(
    join(knowledgeDir, 'backend', 'auth.md'),
    '---\ntitle: AUTH\nid: kb-auth\nsummary: 认证规范\nkeywords: [api, security]\n---\n正文',
    'utf8',
  )
  projectId = 'p-svc'
  db = openKnowledgeDatabase(join(home, 'knowledge.db'))
  createKnowledgeRegistry(db).upsert(wsDir, knowledgeDir, projectId)
  service = createKnowledgeService({ db, resolveWsPath: () => undefined })
})

afterAll(() => {
  db.close()
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
})

describe('读面行为等价（v4 实体表）', () => {
  it('rebuildIndex：条目口径——索引计数 + 幂等（重跑零重复）', async () => {
    const r1 = await service.rebuildIndex(projectId)
    expect(r1).toEqual({ indexed: 2, skipped: 0, purged: 0 })
    const r2 = await service.rebuildIndex(projectId)
    expect(r2.indexed).toBe(2)
  })

  it('search：静默重建联动（索引缺失首查自动重建）+ 域前缀/关键词过滤 + 零命中哨兵行 + 四档 rank', async () => {
    const hits = await service.search({
      projectId,
      domainPrefix: 'backend',
      text: 'api',
      sessionId: 's1',
    })
    expect(hits.map((h) => h.title).sort()).toEqual(['API', 'AUTH'])
    // confirmed 1.0 / unconfirmed 0.6（纯新条目降权可见）
    expect(hits.find((h) => h.title === 'API')?.effectiveRank).toBe(1.0)
    expect(hits.find((h) => h.title === 'AUTH')?.effectiveRank).toBe(0.6)
    const zero = await service.search({
      projectId,
      text: 'nope',
      sessionId: 's1',
    })
    expect(zero).toEqual([])
    const groups = await service.sessionRecall({ projectId, sessionId: 's1' })
    expect(groups).toHaveLength(2) // 零命中调用计次（哨兵行不展开命中）
    expect(groups.find((g) => g.hitCount === 0)?.hits).toEqual([])
  })

  it('readAbstract：slug 键（与 read 同键）confirmed 可读；unconfirmed 拒且不露存在性（EntryNotFound 语义面）', async () => {
    const confirmed = (
      await service.search({ projectId, sessionId: 's1' })
    ).find((h) => h.title === 'API')!
    const abs = await service.readAbstract({
      projectId,
      id: confirmed.frontmatterId,
      sessionId: 's1',
    })
    expect(abs.title).toBe('API')
    expect(abs.frontmatterId).toBe(confirmed.frontmatterId)
    expect(abs).not.toHaveProperty('body')
    const unconfirmed = (
      await service.search({ projectId, sessionId: 's1' })
    ).find((h) => h.title === 'AUTH')!
    await expect(
      service.readAbstract({
        projectId,
        id: unconfirmed.frontmatterId,
        sessionId: 's1',
      }),
    ).rejects.toBeInstanceOf(EntryNotFoundError)
    await expect(
      service.readAbstract({ projectId, id: 'no-such-slug', sessionId: 's1' }),
    ).rejects.toBeInstanceOf(EntryNotFoundError)
  })

  it('heatByEntry：过程动词（search + read-abstract）不计热（热度终式——read 才是采纳动作）', async () => {
    const heat = await service.heatByEntry(projectId)
    const api = (
      await service.search({ projectId, text: 'api', sessionId: 's2' })
    ).find((h) => h.title === 'API')!
    await service.readAbstract({
      projectId,
      id: api.frontmatterId,
      sessionId: 's2',
    })
    const heat2 = await service.heatByEntry(projectId)
    expect((heat2.get(api.entryId) ?? 0) - (heat.get(api.entryId) ?? 0)).toBe(0)
  })

  it('browse/listEntries/getEntryDetail：域树聚合 + 正文按需读取', async () => {
    const nodes = await service.browse({ projectId })
    expect(nodes).toEqual([
      {
        domainPath: 'backend',
        label: 'backend',
        depth: 1,
        entryCount: 2,
        unconfirmedCount: 1,
      },
    ])
    const cards = await service.listEntries({ projectId, keyword: 'security' })
    expect(cards.map((c) => c.title)).toEqual(['AUTH'])
    const entryId = cards[0]!.entryId
    const detail = await service.getEntryDetail({ projectId, entryId })
    expect(detail.body).toBe('正文')
    expect(detail.title).toBe('AUTH')
  })

  it('browseEntries：域内条目清单——confirmed 优先默认序 / offset+limit 分页 / created 纯创建序 / 零命中空回', async () => {
    const all = await service.browseEntries({ projectId, domain: 'backend' })
    // confirmed（kb-api）优先于 unconfirmed（kb-auth），同状态按创建序；身份键 = slug
    expect(all.map((e) => e.frontmatterId)).toEqual(['kb-api', 'kb-auth'])
    expect(all[0]).toMatchObject({
      status: 'confirmed',
      title: 'API',
      domainPath: 'backend',
    })
    expect(Array.isArray(all[0]?.keywords)).toBe(true)
    expect(all[0]?.summary.length).toBeGreaterThan(0)
    // 分页
    const page = await service.browseEntries({
      projectId,
      domain: 'backend',
      offset: 1,
      limit: 5,
    })
    expect(page.map((e) => e.frontmatterId)).toEqual(['kb-auth'])
    // 纯创建序
    const created = await service.browseEntries({
      projectId,
      domain: 'backend',
      order: 'created',
    })
    expect(created.map((e) => e.frontmatterId)).toEqual(['kb-api', 'kb-auth'])
    // 子树前缀语义（backend 下无子域此处仅语义面）+ 未命中域空回
    expect(
      await service.browseEntries({ projectId, domain: 'no-such-domain' }),
    ).toEqual([])
  })

  it('browse 域表并集：knowledge_domains 零条目域（createDomain 径）即时在场 + 祖先前缀占位', async () => {
    await service.createDomain({ projectId, domain: '新域' })
    await service.createDomain({ projectId, domain: 'a/b' })
    const nodes = await service.browse({ projectId })
    const empty = nodes.filter((node) => node.entryCount === 0)
    expect(empty).toEqual([
      {
        domainPath: 'a',
        label: 'a',
        depth: 1,
        entryCount: 0,
        unconfirmedCount: 0,
      },
      {
        domainPath: 'a/b',
        label: 'b',
        depth: 2,
        entryCount: 0,
        unconfirmedCount: 0,
      },
      {
        domainPath: '新域',
        label: '新域',
        depth: 1,
        entryCount: 0,
        unconfirmedCount: 0,
      },
    ])
    // 既有条目聚合零漂移
    expect(nodes.find((node) => node.domainPath === 'backend')).toMatchObject({
      entryCount: 2,
      unconfirmedCount: 1,
    })
  })

  it('browse 输出序 = 段路径先序：子域紧跟父行，同级字典序（forge 与 forge-x 不被彼此子域插队）', async () => {
    await service.createDomain({ projectId, domain: 'backend/sub' })
    await service.createDomain({ projectId, domain: 'backend-x' })
    const nodes = await service.browse({ projectId })
    expect(nodes.map((node) => node.domainPath)).toEqual([
      'a',
      'a/b',
      'backend',
      'backend/sub',
      'backend-x',
      '新域',
    ])
  })

  it('browseDomains：browse 同底表同口径（计数一致）+ KNOWLEDGE_DOMAINS 简介联查 + 字典序', async () => {
    await service.setDomainDescription({
      wsPath: wsDir,
      domain: 'backend',
      description: '后端规范',
    })
    const nodes = await service.browse({ projectId })
    const rows = await service.browseDomains({ projectId })
    // 计数口径与 web browse 通道一致：同底表同计数（含零条目域）
    expect(rows.map((r) => [r.domainPath, r.entryCount])).toEqual(
      [...nodes]
        .sort((a, b) => (a.domainPath < b.domainPath ? -1 : 1))
        .map((n) => [n.domainPath, n.entryCount]),
    )
    // 简介全路径联查：有则携、无则 NULL；输出序 = 域路径字典序
    expect(rows.map((r) => r.domainPath).toSorted()).toEqual(
      rows.map((r) => r.domainPath),
    )
    expect(rows.find((r) => r.domainPath === 'backend')).toMatchObject({
      depth: 1,
      entryCount: 2,
      description: '后端规范',
    })
    expect(rows.find((r) => r.domainPath === 'a/b')).toMatchObject({
      entryCount: 0,
      description: null,
    })
  })

  it('browseDomains 零召回写入（工作面动词：knowledge_recall_logs 零增量——本文件前序检索面测试已落召回行）', async () => {
    const countOf = () =>
      (
        db.prepare('SELECT COUNT(*) AS n FROM knowledge_recall_logs').get() as {
          n: number
        }
      ).n
    const before = countOf()
    await service.browseDomains({ projectId })
    expect(countOf()).toBe(before)
  })

  it('两级解析 fail-loud：projectId 未命中静态绑定表/注册行 → 裸错（非六码）', async () => {
    await expect(service.listEntries({ projectId: 'p-other' })).rejects.toThrow(
      /项目不存在/,
    )
  })
})

describe('写门三法（stage② §2.3/§2.4）', () => {
  it('write：新条目（必要性三问通过）→ id 生成链 + 文件落盘 + frontmatter 回写 + unconfirmed 0.6', async () => {
    const out = await service.write({
      projectId,
      sessionId: 's1',
      title: 'Deploy Baseline',
      summary: '部署基线',
      keywords: ['deploy'],
      body: '部署正文',
      necessity: { stable: true, nonTrivial: true, value: true },
    })
    expect(out.outcome).toBe('written')
    if (out.outcome !== 'written') return
    expect(out.id).toMatch(/^[a-z0-9-]+$/)
    expect(out.id).toBe('deploy-baseline')
    expect(existsSync(out.filePath)).toBe(true)
    // read：unconfirmed 可读（用户裁决——search 召回链路对齐）；未知 id 仍 denied
    const readOut = await service.read({ projectId, id: out.id })
    expect(readOut.outcome).toBe('read')
    if (readOut.outcome !== 'read') return
    expect(readOut.status).toBe('unconfirmed')
    expect(readOut.body).toContain('部署正文')
    const denied = await service.read({ projectId, id: 'no-such-id' })
    expect(denied.outcome).toBe('denied')
  })

  it('write：frontmatter 白名单闭集——关键字段（id 等）必写 + 零冗余字段（源头杜绝身份缺失/字段蔓延）', async () => {
    const out = await service.write({
      projectId,
      sessionId: 's1',
      title: 'FM Whitelist Pin',
      summary: 'frontmatter 键集回归锚',
      keywords: ['frontmatter'],
      body: '正文',
      necessity: { stable: true, nonTrivial: true, value: true },
    })
    if (out.outcome !== 'written')
      throw new Error(`unexpected outcome: ${out.outcome}`)
    const fm = matter(readFileSync(out.filePath, 'utf8')).data as {
      id: string
      title: string
      summary: string
      keywords: string[]
      status: string
      version_ts: string
      updated: string
      procedure?: string
    }
    // 关键字段必写（身份键 id 恒在场——rebuild 拒收无 id 文件的源头保证）
    for (const key of [
      'id',
      'title',
      'summary',
      'keywords',
      'status',
      'version_ts',
      'updated',
    ] as const) {
      expect(key in fm, `missing key: ${key}`).toBe(true)
    }
    // 白名单闭集：无额外/冗余字段（conventions 类 procedureDefault → procedure 条件键在场；
    // type/supersedes/candidate_of/slug_hint 未触发即不写）
    expect(Object.keys(fm).sort()).toEqual([
      'id',
      'keywords',
      'procedure',
      'status',
      'summary',
      'title',
      'updated',
      'version_ts',
    ])
  })

  it('write：三问不过 → not-written 零残留；缺字段/路径非法 → rejected 逐例埋点零残留', async () => {
    const beforeFiles = existsSync(knowledgeDir)
      ? join(knowledgeDir)
      : knowledgeDir
    void beforeFiles
    const notWritten = await service.write({
      projectId,
      title: 'Common Sense',
      summary: 's',
      keywords: ['x'],
      body: 'b',
      necessity: {
        stable: false,
        nonTrivial: true,
        value: true,
        reason: '一次性上下文',
      },
    })
    expect(notWritten).toMatchObject({
      outcome: 'not-written',
      reason: 'necessity-failed',
    })
    const missingTitle = await service.write({
      projectId,
      title: '',
      summary: 's',
      keywords: ['x'],
      body: 'b',
      necessity: { stable: true, nonTrivial: true, value: true },
    })
    expect(missingTitle).toMatchObject({
      outcome: 'rejected',
      reason: 'missing-field',
      field: 'title',
    })
    const badPath = await service.write({
      projectId,
      title: 'Escape Path',
      summary: 's',
      keywords: ['x'],
      body: 'b',
      domain: '../escape',
      necessity: { stable: true, nonTrivial: true, value: true },
    })
    expect(badPath).toMatchObject({
      outcome: 'rejected',
      reason: 'illegal-path',
    })
    const dotPath = await service.write({
      projectId,
      title: 'Dot Path',
      summary: 's',
      keywords: ['x'],
      body: 'b',
      domain: '.hidden',
      necessity: { stable: true, nonTrivial: true, value: true },
    })
    expect(dotPath).toMatchObject({
      outcome: 'rejected',
      reason: 'illegal-path',
    })
    // 零残留：三例拒收后无新版本行
    const versions = (
      db.prepare('SELECT COUNT(*) c FROM knowledge_entry_versions').get() as {
        c: number
      }
    ).c
    const written = await service.write({
      projectId,
      title: 'Zero Residue Probe',
      summary: 's',
      keywords: ['probe-zero'],
      body: 'b',
      necessity: { stable: true, nonTrivial: true, value: true },
    })
    if (written.outcome !== 'written') throw new Error('probe write failed')
    const after = (
      db.prepare('SELECT COUNT(*) c FROM knowledge_entry_versions').get() as {
        c: number
      }
    ).c
    expect(after - versions).toBe(1) // 仅 probe 一行新增（三拒收 + 一 not-written 零残留）
  })

  it('write：查重命中挂 candidate_of（title_norm 精确）；版本化复用 id 不挂（互斥）', async () => {
    const dup = await service.write({
      projectId,
      title: 'Deploy Baseline', // 与首例同 title → title_norm 精确
      summary: '另一摘要',
      keywords: ['deploy'],
      body: '另一正文',
      necessity: { stable: true, nonTrivial: true, value: true },
    })
    if (dup.outcome !== 'written') throw new Error('dup write failed')
    expect(dup.candidateOf).toBe('deploy-baseline')
    expect(
      dup.mergeSuggestions.some(
        (s) => s.id === 'deploy-baseline' && s.basis === 'title-norm',
      ),
    ).toBe(true)
    expect(dup.id).not.toBe('deploy-baseline') // 撞名消歧（不同概念分支）
    // 版本化：显式 version_of → 复用 id + supersedes 锚，不挂 candidate_of
    const versioned = await service.write({
      projectId,
      title: 'Deploy Baseline v2',
      summary: '更新摘要',
      keywords: ['deploy'],
      body: '更新正文',
      versionOf: 'deploy-baseline',
      necessity: { stable: true, nonTrivial: true, value: true },
    })
    if (versioned.outcome !== 'written')
      throw new Error('versioned write failed')
    expect(versioned.id).toBe('deploy-baseline')
    expect(versioned.supersedes).toBeTypeOf('string')
    expect(versioned.candidateOf).toBeUndefined()
  })

  it('write：中文 title 生成链（slug_hint / keywords / hash 回退）', async () => {
    const withHint = await service.write({
      projectId,
      title: '部署基线文档',
      summary: 's',
      keywords: ['cn-test-1'],
      body: 'b',
      slugHint: 'Deploy Guide',
      necessity: { stable: true, nonTrivial: true, value: true },
    })
    if (withHint.outcome !== 'written') throw new Error('hint write failed')
    expect(withHint.id).toBe('deploy-guide')
    const noHint = await service.write({
      projectId,
      title: '认证基线文档',
      summary: 's',
      keywords: ['authbase'],
      body: 'b',
      necessity: { stable: true, nonTrivial: true, value: true },
    })
    if (noHint.outcome !== 'written') throw new Error('nohint write failed')
    expect(noHint.id).toBe('authbase') // keywords 英译回退
    expect(noHint.id).toMatch(/^[a-z0-9-]+$/)
  })

  it('write：混排/纯中文 title 回退域前缀短哈希 + 回执携带回退提示（slug_hint 缺席时）', async () => {
    const r1 = await service.write({
      projectId,
      title: 'e2e 真机取证配方',
      summary: 's',
      keywords: ['取证'],
      body: 'b',
      necessity: { stable: true, nonTrivial: true, value: true },
    })
    if (r1.outcome !== 'written') throw new Error('write failed')
    expect(r1.id).toMatch(/^kb-[0-9a-f]{8}$/)
    expect(r1.slugFallbackNotice).toEqual(expect.stringContaining('slug_hint'))
    const r2 = await service.write({
      projectId,
      title: 'wire 协议格式',
      summary: 's',
      keywords: ['协议'],
      body: 'b',
      necessity: { stable: true, nonTrivial: true, value: true },
    })
    if (r2.outcome !== 'written') throw new Error('write failed')
    expect(r2.id).not.toBe(r1.id)
    const withHint = await service.write({
      projectId,
      title: '部署基线文档',
      summary: 's',
      keywords: ['部署'],
      body: 'b',
      slugHint: 'Hint Baseline',
      necessity: { stable: true, nonTrivial: true, value: true },
    })
    if (withHint.outcome !== 'written') throw new Error('write failed')
    expect(withHint.id).toBe('hint-baseline')
    expect(withHint.slugFallbackNotice).toBeUndefined()
  })

  it('confirm：升格 + 旧版降 superseded（事务）+ read 全开；CAS 已归并拒', async () => {
    const written = await service.write({
      projectId,
      title: 'Confirm Target',
      summary: 's',
      keywords: ['confirm-target'],
      body: '确认正文',
      necessity: { stable: true, nonTrivial: true, value: true },
    })
    if (written.outcome !== 'written') throw new Error('write failed')
    const result = await service.confirm({ projectId, id: written.id })
    expect(result).toMatchObject({ outcome: 'confirmed', id: written.id })
    if (result.outcome !== 'confirmed') return
    // confirmed 后 read 全开（全文 = 盘上文件逐字节等值）
    const read = await service.read({ projectId, id: written.id })
    expect(read.outcome).toBe('read')
    if (read.outcome === 'read') expect(read.body).toContain('确认正文')
    // 版本化新稿 + confirm 新版 → 旧版降 superseded（曾审可读）
    const v2 = await service.write({
      projectId,
      title: 'Confirm Target v2',
      summary: 's2',
      keywords: ['confirm-target'],
      body: 'v2 正文',
      versionOf: written.id,
      necessity: { stable: true, nonTrivial: true, value: true },
    })
    if (v2.outcome !== 'written') throw new Error('v2 write failed')
    const reconfirm = await service.confirm({ projectId, id: written.id })
    if (reconfirm.outcome !== 'confirmed') throw new Error('reconfirm failed')
    expect(reconfirm.demoted).toContain(v2.supersedes)
    // CT-WG-13：同 id 有 confirmed 版时 unconfirmed 新稿不进召回（权威投影仍 confirmed）
    const rankRow = db
      .prepare(
        `SELECT status, effective_rank, confirmed_version_id FROM knowledge_entries WHERE id = ?`,
      )
      .get(written.id) as {
      status: string
      effective_rank: number
      confirmed_version_id: string
    }
    expect(rankRow.status).toBe('confirmed')
    expect(rankRow.effective_rank).toBe(1.0)
    expect(rankRow.confirmed_version_id).toBe(v2.versionTs)
    // CAS：归并态 confirm 拒（模拟 merged_into 落列）
    db.prepare(
      `UPDATE knowledge_entries SET merged_into = 'deploy-baseline' WHERE id = ?`,
    ).run(written.id)
    const cas = await service.confirm({ projectId, id: written.id })
    expect(cas).toMatchObject({ outcome: 'cas-failed', reason: 'merged' })
  })

  it('回流：0.2/0.4 档命中经滞回闸（限次后拦截 + 震荡 warn 埋点区分误判/震荡）', async () => {
    const diag: DiagEventPayload[] = []
    const svc = createKnowledgeService({
      db,
      resolveWsPath: (id) => (id === projectId ? wsDir : undefined),
      emit: (p) => diag.push(p),
      backflow: {
        maxPerPair: 1,
        cooldownMs: 60_000,
        conflictThreshold: 0.2,
        supersededThreshold: 0.2,
      },
    })
    // 构造 redirect 沉底档（merged_into → effective_rank 0.2——distill 归并 loser 形态）
    const w = await svc.write({
      projectId,
      title: 'Backflow Probe',
      summary: '回流探针',
      keywords: ['backflow-probe'],
      body: 'b',
      necessity: { stable: true, nonTrivial: true, value: true },
    })
    if (w.outcome !== 'written') throw new Error('backflow write failed')
    db.prepare(
      `UPDATE knowledge_entries SET merged_into = 'deploy-baseline', effective_rank = 0.2 WHERE id = ?`,
    ).run(w.id)
    // 第一次命中：放行（info 误判回流观测点）
    const h1 = await svc.search({
      projectId,
      text: 'backflow-probe',
      sessionId: 'bf',
    })
    expect(h1.some((h) => h.frontmatterId === w.id)).toBe(true)
    expect(
      diag.some((d) => d.event === 'knowledge-backflow' && d.level === 'info'),
    ).toBe(true)
    // 第二次起：限次 1 → 拦截 + warn 震荡埋点（diag 区分震荡/误判）
    diag.length = 0
    const h2 = await svc.search({
      projectId,
      text: 'backflow-probe',
      sessionId: 'bf',
    })
    expect(h2.some((h) => h.frontmatterId === w.id)).toBe(false)
    expect(
      diag.some((d) => d.event === 'knowledge-backflow' && d.level === 'warn'),
    ).toBe(true)
  })
})

describe('registerProject（第九法——1.15 注册链进表径）', () => {
  it('缺省派生：knowledgeDir 缺席 = <wsPath>/.knowledge，目录缺则递归建 + 注册行 upsert（幂等）', async () => {
    const ws = join(home, 'ws-new')
    const dir = join(ws, '.knowledge')
    await service.registerProject({ wsPath: ws })
    expect(existsSync(dir)).toBe(true)
    expect(createKnowledgeRegistry(db).findByWsPath(ws)?.knowledgeDir).toBe(dir)
    await expect(
      service.registerProject({ wsPath: ws }),
    ).resolves.toBeUndefined()
    const rows = createKnowledgeRegistry(db)
      .list()
      .filter((r) => r.knowledgeDir === dir)
    expect(rows).toHaveLength(1)
  })

  it('显式 knowledgeDir 透传落行（测试/e2e 预置同径）', async () => {
    const ws = join(home, 'ws-custom')
    const dir = join(home, 'kn-custom')
    await service.registerProject({ wsPath: ws, knowledgeDir: dir })
    expect(createKnowledgeRegistry(db).findByWsPath(ws)?.knowledgeDir).toBe(dir)
  })

  it('skipMaterialize（装载期回填径——bug d927e8dc）：注册行落表、.knowledge 不物化（延迟至首次条目写入）、缺省派生列照常', async () => {
    const ws = join(home, 'ws-skip')
    await service.registerProject({ wsPath: ws, skipMaterialize: true })
    expect(existsSync(join(ws, '.knowledge'))).toBe(false)
    expect(createKnowledgeRegistry(db).findByWsPath(ws)?.knowledgeDir).toBe(
      join(ws, '.knowledge'),
    )
    expect(
      createKnowledgeRegistry(db)
        .list()
        .filter((r) => r.wsPath === ws),
    ).toHaveLength(1)
  })

  it('一级解析动态化（fix-2）：config 静态表未命中 → 回查注册行 project_id 列', async () => {
    const svc = createKnowledgeService({ db, resolveWsPath: () => undefined })
    const ws = join(home, 'ws-dyn')
    const dir = join(ws, '.knowledge')
    mkdirSync(join(dir, '域'), { recursive: true })
    writeFileSync(
      join(dir, '域', 'a.md'),
      '---\ntitle: A\nid: kb-dyn-a\nsummary: s\nkeywords: [k]\n---\n正文',
      'utf8',
    )
    await svc.registerProject({ wsPath: ws, projectId: 'p-dyn' })
    // stage② rebuild = 整库再生（实体表全局无项目键）——计数含其它项目条目；项目面按域归属过滤
    const r = await svc.rebuildIndex('p-dyn')
    expect(r.indexed).toBeGreaterThanOrEqual(1)
    expect(r.skipped).toBe(0)
    const cards = await svc.listEntries({ projectId: 'p-dyn' })
    expect(cards.map((c) => c.title)).toEqual(['A'])
    await expect(svc.listEntries({ projectId: 'p-unknown' })).rejects.toThrow(
      /项目不存在/,
    )
  })

  it('建目录失败（父级为普通文件）→ 抛 + 注册行不落 + error 级埋点（SC-10 register 域）', async () => {
    const diag: DiagEventPayload[] = []
    const svc = createKnowledgeService({
      db,
      resolveWsPath: () => undefined,
      emit: (p) => diag.push(p),
    })
    const parentFile = join(home, 'parent-file')
    writeFileSync(parentFile, '占位', 'utf8')
    const ws = join(home, 'ws-fail')
    await expect(
      svc.registerProject({
        wsPath: ws,
        knowledgeDir: join(parentFile, 'sub', '.knowledge'),
      }),
    ).rejects.toThrow()
    expect(createKnowledgeRegistry(db).findByWsPath(ws)).toBeUndefined()
    expect(
      diag.some((d) => d.level === 'error' && d.event === 'knowledge-register'),
    ).toBe(true)
  })
})

describe('全域检索并集（stage④ 1.4 SC-1——search 覆盖全部注册域）', () => {
  it('多注册行：另一注册库条目经 id 集并集可检得；域前缀过滤在并集行集上原样收窄', async () => {
    const wsB = join(home, 'ws-b')
    const dirB = join(wsB, '.knowledge')
    mkdirSync(dirB, { recursive: true })
    writeFileSync(
      join(dirB, 'lib.md'),
      '---\ntitle: Global Lib Entry\nid: kb-lib\nstatus: confirmed\nsummary: 全局库条目\nkeywords: [libword]\n---\n正文',
      'utf8',
    )
    createKnowledgeRegistry(db).upsert(wsB, dirB, 'p-b')
    await service.rebuildIndex(projectId) // 整库再生——含新注册行的版本行
    const hits = await service.search({
      projectId,
      text: 'libword',
      sessionId: 'union',
    })
    expect(hits.map((h) => h.frontmatterId)).toContain('kb-lib')
    // 域前缀过滤在并集行集上原样（ws-b 无 backend 域 → 零命中）
    const scoped = await service.search({
      projectId,
      text: 'libword',
      domainPrefix: 'backend',
      sessionId: 'union',
    })
    expect(scoped).toEqual([])
  })

  it('零命中静默重建逐注册行判定（roundtable2 B1 pin）：全局库有条目不掩蔽项目库空索引信号', async () => {
    const home2 = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-union-'))
    const db2 = openKnowledgeDatabase(join(home2, 'knowledge.db'))
    try {
      const reg = createKnowledgeRegistry(db2)
      // 全局行：目录含条目（并集 id 集非空）
      const globalDir = join(home2, 'knowledge-global')
      mkdirSync(globalDir, { recursive: true })
      writeFileSync(
        join(globalDir, 'g.md'),
        '---\ntitle: G\nid: kb-g\nsummary: s\nkeywords: [kw-g]\n---\n正文',
        'utf8',
      )
      expect(reg.registerGlobalIfAbsent(globalDir)).toBe('registered')
      // 项目行：目录空（空索引信号）
      const projDir = join(home2, 'ws', '.knowledge')
      mkdirSync(projDir, { recursive: true })
      reg.upsert(join(home2, 'ws'), projDir, 'p-empty')
      let rebuilds = 0
      const svc = createKnowledgeService({
        db: db2,
        resolveWsPath: (id) =>
          id === 'p-empty' ? join(home2, 'ws') : undefined,
        rebuild: () => {
          rebuilds += 1
          return { indexed: 0, skipped: 0 }
        },
      })
      expect(
        await svc.search({ projectId: 'p-empty', sessionId: 's' }),
      ).toEqual([])
      // B1：项目行 countProjectEntries = 0 → 静默重建触发（未被子串并集掩蔽）
      expect(rebuilds).toBe(1)
    } finally {
      db2.close()
      rmSync(home2, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })
})

// ── stage④ 1.7：供数面新字段（scopeFilter 审核入口 + RecallGroup/Hit 扩字段——
//    契约正本 recall-record-channel.md §1 / scope-source.md §1 供数侧） ──

describe('stage④ 1.7 供数面：listEntries scopeFilter + sessionRecall 扩字段', () => {
  it('scopeFilter=global → 仅全局库条目卡（scope=global）；缺省 → 现役行为（项目库卡 scope=project）', async () => {
    const home3 = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-scope-'))
    const db3 = openKnowledgeDatabase(join(home3, 'knowledge.db'))
    try {
      const reg3 = createKnowledgeRegistry(db3)
      const projDir = join(home3, 'ws', '.knowledge')
      mkdirSync(projDir, { recursive: true })
      writeFileSync(
        join(projDir, 'p.md'),
        '---\ntitle: P\nid: kb-p\nsummary: s\nkeywords: [kw]\n---\n正文',
        'utf8',
      )
      const globalDir = join(home3, 'global')
      mkdirSync(globalDir, { recursive: true })
      writeFileSync(
        join(globalDir, 'g.md'),
        '---\ntitle: G\nid: kb-g\nstatus: unconfirmed\nsummary: s\nkeywords: [kw]\n---\n正文',
        'utf8',
      )
      reg3.upsert(join(home3, 'ws'), projDir, 'p-scope')
      db3
        .prepare(
          `INSERT INTO knowledge_registry (ws_path, knowledge_dir, project_id, scope, created_at, updated_at)
         VALUES (?, ?, NULL, 'global', '1', '1')`,
        )
        .run(join(home3, 'gws'), globalDir)
      const svc = createKnowledgeService({
        db: db3,
        resolveWsPath: (id) =>
          id === 'p-scope' ? join(home3, 'ws') : undefined,
      })
      await svc.rebuildIndex('p-scope')

      // 缺省/'all'：现役行为零变化（调用方项目库）
      const all = await svc.listEntries({ projectId: 'p-scope' })
      expect(all.map((c) => c.title)).toEqual(['P'])
      expect(all.every((c) => c.scope === 'project')).toBe(true)
      // 'project' 显式 = 同缺省
      expect(
        (
          await svc.listEntries({
            projectId: 'p-scope',
            scopeFilter: 'project',
          })
        ).map((c) => c.title),
      ).toEqual(['P'])
      // 'global'：仅全局库条目（unconfirmed 全局条目经待审核视图可见——审核入口承载）
      const globals = await svc.listEntries({
        projectId: 'p-scope',
        scopeFilter: 'global',
      })
      expect(globals.map((c) => c.title)).toEqual(['G'])
      expect(globals.every((c) => c.scope === 'global')).toBe(true)
      // 零 global 注册行 = 空集合法回执（J1-CT-04）
      db3.prepare(`DELETE FROM knowledge_registry WHERE scope = 'global'`).run()
      expect(
        await svc.listEntries({ projectId: 'p-scope', scopeFilter: 'global' }),
      ).toEqual([])
    } finally {
      db3.close()
      rmSync(home3, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })

  it('sessionRecall 供数：分组行 turnSeq/triggerSnap/contentSnap 显式 null 在场 + 命中行 rowId/score/scope（可空一律 null 禁 undefined——判例 7db97a7c）', async () => {
    await service.search({
      projectId,
      text: 'api',
      sessionId: 's-stage4',
      turnSeq: 3,
      triggerText: '触发输入原文',
    })
    const groups = await service.sessionRecall({
      projectId,
      sessionId: 's-stage4',
    })
    expect(groups).toHaveLength(1)
    const g = groups[0]!
    expect(g.turnSeq).toBe(3)
    expect(g.triggerSnap).toBe('触发输入原文')
    expect(g.contentSnap).toBeNull()
    for (const key of ['turnSeq', 'triggerSnap', 'contentSnap'] as const) {
      expect(g[key], `${key} 恒在场`).not.toBeUndefined()
    }
    expect(g.hits.length).toBeGreaterThan(0)
    for (const hit of g.hits) {
      expect(typeof hit.rowId).toBe('number')
      expect(typeof hit.score).toBe('number') // search 命中行有值
      expect(['project', 'global']).toContain(hit.scope)
      expect(hit.scope).toBe('project') // 单项目库语料——命中行 scope 恒 project
    }
    const serialized = JSON.parse(JSON.stringify(g)) as typeof g
    expect(serialized).toEqual(g) // lossless JSON 往返零 undefined
  })
})
