import { describe, expect, it } from 'vitest'
import type { RegisterBugInput } from '@dsh-forge/lib-api/dto/bugs'
import {
  openDomainDb,
  PROJECT_DB_PREFIX,
  type DomainDb,
} from '../db/connection.js'
import { createBugsService } from './service.js'

function makeFixture() {
  const domain: DomainDb = openDomainDb('.', {
    prefix: PROJECT_DB_PREFIX,
    file: ':memory:',
  })
  domain.repos.projects.insert({
    id: 'p-1',
    projectKey: 'key-1',
    title: 'p-1',
    forgeDir: 'Z:\\forge\\x',
    forgeDirExternal: false,
    worktreeDir: '',
    sortOrder: null,
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  })
  const service = createBugsService({
    bugs: domain.repos.bugs,
    resolveProjectKey: (projectId) =>
      domain.repos.projects.get(projectId)?.projectKey ?? null,
    resolveMainPath: () => 'Z:/repo/main',
  })
  const stamp = (id: string, createdAt: string): void => {
    domain.db
      .prepare(
        `UPDATE ${domain.tables.bugs} SET created_at = @createdAt WHERE id = @id`,
      )
      .run({ id, createdAt })
  }
  const register = async (input: RegisterBugInput): Promise<string> => {
    const { card } = await service.registerBug(input)
    return card.bugId
  }
  return { domain, service, stamp, register }
}

async function seed(fx: ReturnType<typeof makeFixture>) {
  const { service, stamp, register } = fx
  const a1 = await register({
    projectId: 'p-1',
    summary: '链根 A1 摘要',
    bugDesc: 'd',
    triggerDesc: 't',
    expected: 'e',
    actual: 'a',
    errorType: 'compile',
    sourceTaskId: 'task-1',
  })
  const a2 = await register({
    projectId: 'p-1',
    summary: '复发 A2 摘要',
    bugDesc: 'd',
    triggerDesc: 't',
    expected: 'e',
    actual: 'a',
    errorType: 'compile',
    sourceTaskId: 'task-1',
    recurrenceOf: a1,
  })
  const a3 = await register({
    projectId: 'p-1',
    summary: '复发 A3 摘要',
    bugDesc: 'd',
    triggerDesc: 't',
    expected: 'e',
    actual: 'a',
    errorType: 'compile',
    recurrenceOf: a2,
  })
  const e1 = await register({
    projectId: 'p-1',
    summary: '链根 E1 摘要',
    bugDesc: 'd',
    triggerDesc: 't',
    expected: 'e',
    actual: 'a',
    errorType: 'ui',
  })
  const e2 = await register({
    projectId: 'p-1',
    summary: '复发 E2 摘要',
    bugDesc: 'd',
    triggerDesc: 't',
    expected: 'e',
    actual: 'a',
    recurrenceOf: e1,
  })
  const b1 = await register({
    projectId: 'p-1',
    summary: '孤条 B1 摘要',
    bugDesc: 'd',
    triggerDesc: 't',
    expected: 'e',
    actual: 'a',
    errorType: 'compile',
    sourceTaskId: 'task-2',
  })
  const c1 = await register({
    projectId: 'p-1',
    summary: '孤条 C1 摘要',
    bugDesc: 'd',
    triggerDesc: 't',
    expected: 'e',
    actual: 'a',
    errorType: 'type',
  })
  const d1 = await register({
    projectId: 'p-1',
    summary: '孤条 D1 摘要',
    bugDesc: 'd',
    triggerDesc: 't',
    expected: 'e',
    actual: 'a',
    sourceTaskId: 'task-1',
  })
  await service.resolveBug({
    projectId: 'p-1',
    bugId: a3,
    outcome: 'closed',
    closeKind: 'wont-fix',
    closeReason: '判定不修',
  })
  await service.resolveBug({
    projectId: 'p-1',
    bugId: e1,
    outcome: 'closed',
    closeKind: 'not-a-bug',
    closeReason: '非代码问题',
  })
  await service.resolveBug({
    projectId: 'p-1',
    bugId: d1,
    outcome: 'fixed',
    commitHash: 'a'.repeat(40),
  })
  await service.resolveBug({
    projectId: 'p-1',
    bugId: b1,
    outcome: 'unresolved',
    unresolvedReason: '无法复现',
  })
  stamp(a1, '2026-01-01T00:00:00.000Z')
  stamp(a2, '2026-01-02T00:00:00.000Z')
  stamp(a3, '2026-01-03T00:00:00.000Z')
  stamp(e1, '2026-01-04T00:00:00.000Z')
  stamp(e2, '2026-01-05T00:00:00.000Z')
  stamp(b1, '2026-01-06T00:00:00.000Z')
  stamp(c1, '2026-01-07T00:00:00.000Z')
  stamp(d1, '2026-01-08T00:00:00.000Z')
  return { a1, a2, a3, e1, e2, b1, c1, d1 }
}

describe('工作台缺陷读面（D3/D9 服务端承载）', () => {
  it('列表轻投影：行卡不含 UI 卡片不用的大文本字段（详情走 getBug 单条全卡读面）', async () => {
    const fx = makeFixture()
    await seed(fx)
    const page = await fx.service.bugWorkbenchPage({
      projectId: 'p-1',
      limit: 10,
    })
    const serialized = JSON.stringify(page.rows)
    for (const field of [
      'bugDesc',
      'triggerDesc',
      'expected',
      '"actual"',
      'suspected',
      'unresolvedReason',
      'fixApproach',
      'closeReason',
    ]) {
      expect(serialized).not.toContain(field)
    }
    expect(serialized).toContain('"summary"')
    expect(serialized).toContain('"bugStatus"')
  })

  it('按链根分页整链随根返回：跨页链不截断，行携来源字段与复发/未关闭计数', async () => {
    const fx = makeFixture()
    const ids = await seed(fx)
    const page1 = await fx.service.bugWorkbenchPage({
      projectId: 'p-1',
      offset: 0,
      limit: 2,
    })
    expect(page1.total).toBe(5)
    expect(page1.unfilteredTotal).toBe(5)
    expect(page1.rows).toHaveLength(2)
    const a1Row = page1.rows[0]!
    expect(a1Row.root.bugId).toBe(ids.a1)
    expect(a1Row.chain.map((c) => c.bugId)).toEqual([ids.a1, ids.a2, ids.a3])
    expect(a1Row.recurrenceCount).toBe(2)
    expect(a1Row.unclosedCount).toBe(2)
    expect(a1Row.source).toBe('task-1')
    const c1Row = page1.rows[1]!
    expect(c1Row.chain.map((c) => c.bugId)).toEqual([ids.c1])
    expect(c1Row.recurrenceCount).toBe(0)
    expect(c1Row.source).toBeUndefined()
    const last = await fx.service.bugWorkbenchPage({
      projectId: 'p-1',
      offset: 4,
      limit: 2,
    })
    expect(last.rows.map((r) => r.root.bugId)).toEqual([ids.e1])
    const e1Page = await fx.service.bugWorkbenchPage({
      projectId: 'p-1',
      offset: 4,
      limit: 1,
    })
    expect(e1Page.rows[0]!.root.bugId).toBe(ids.e1)
    expect(e1Page.rows[0]!.chain.map((c) => c.bugId)).toEqual([ids.e1, ids.e2])
    expect(e1Page.rows[0]!.root.bugStatus).toBe('closed')
    expect(e1Page.rows[0]!.chain[1]!.bugStatus).toBe('open')
  })

  it('排序口径：状态序（待修复→无法复现→已修复→已关闭）→ 链内复发次数多者优先 → 登记时间倒序', async () => {
    const fx = makeFixture()
    await seed(fx)
    const page = await fx.service.bugWorkbenchPage({ projectId: 'p-1' })
    expect(page.rows.map((r) => r.root.summary)).toEqual([
      '链根 A1 摘要',
      '孤条 C1 摘要',
      '孤条 B1 摘要',
      '孤条 D1 摘要',
      '链根 E1 摘要',
    ])
  })

  it('筛选组合：状态多选 / 关键词 / 来源 / 类型服务端承载，命中链整链返回', async () => {
    const fx = makeFixture()
    const ids = await seed(fx)
    const openOnly = await fx.service.bugWorkbenchPage({
      projectId: 'p-1',
      status: ['open'],
    })
    expect(openOnly.total).toBe(3)
    expect(openOnly.rows.map((r) => r.root.bugId)).toEqual([
      ids.a1,
      ids.c1,
      ids.e1,
    ])
    const bySearch = await fx.service.bugWorkbenchPage({
      projectId: 'p-1',
      search: 'A2',
    })
    expect(bySearch.total).toBe(1)
    expect(bySearch.rows[0]!.chain.map((c) => c.bugId)).toEqual([
      ids.a1,
      ids.a2,
      ids.a3,
    ])
    const bySource = await fx.service.bugWorkbenchPage({
      projectId: 'p-1',
      source: 'task-1',
    })
    expect(bySource.total).toBe(2)
    expect(bySource.rows.map((r) => r.root.bugId)).toEqual([ids.a1, ids.d1])
    const bySourceAndStatus = await fx.service.bugWorkbenchPage({
      projectId: 'p-1',
      source: 'task-2',
      status: ['unresolved'],
    })
    expect(bySourceAndStatus.rows.map((r) => r.root.bugId)).toEqual([ids.b1])
    const byTypeAndStatus = await fx.service.bugWorkbenchPage({
      projectId: 'p-1',
      errorType: 'compile',
      status: ['unresolved'],
    })
    expect(byTypeAndStatus.rows.map((r) => r.root.bugId)).toEqual([ids.b1])
    const emptyStatus = await fx.service.bugWorkbenchPage({
      projectId: 'p-1',
      status: [],
    })
    expect(emptyStatus.total).toBe(5)
  })

  it('统计三面板：未根治复发链、待处理大数与状态分布（含其中复发）、未关闭类型分布', async () => {
    const fx = makeFixture()
    const ids = await seed(fx)
    const page = await fx.service.bugWorkbenchPage({ projectId: 'p-1' })
    expect(page.stats.recurrenceChains).toEqual([
      {
        rootBugId: ids.a1,
        summary: '链根 A1 摘要',
        recurrenceCount: 2,
        unclosedCount: 2,
      },
      {
        rootBugId: ids.e1,
        summary: '链根 E1 摘要',
        recurrenceCount: 1,
        unclosedCount: 1,
      },
    ])
    expect(page.stats.pending).toEqual({
      unclosed: 5,
      open: 4,
      unresolved: 1,
      recurrenceUnclosed: 3,
    })
    expect(page.stats.errorTypes).toEqual([
      { errorType: 'compile', count: 3 },
      { errorType: 'type', count: 1 },
    ])
    const openOnly = await fx.service.bugWorkbenchPage({
      projectId: 'p-1',
      status: ['open'],
    })
    expect(openOnly.stats.pending).toEqual({
      unclosed: 4,
      open: 4,
      unresolved: 0,
      recurrenceUnclosed: 3,
    })
    expect(openOnly.stats.errorTypes).toEqual([
      { errorType: 'compile', count: 2 },
      { errorType: 'type', count: 1 },
    ])
  })

  it('来源选项带计数（全项目口径，计数降序）', async () => {
    const fx = makeFixture()
    await seed(fx)
    const page = await fx.service.bugWorkbenchPage({ projectId: 'p-1' })
    expect(page.sourceOptions).toEqual([
      { source: 'task-1', count: 3 },
      { source: 'task-2', count: 1 },
    ])
    const bySource = await fx.service.bugWorkbenchPage({
      projectId: 'p-1',
      source: 'task-1',
    })
    expect(bySource.sourceOptions).toEqual([
      { source: 'task-1', count: 3 },
      { source: 'task-2', count: 1 },
    ])
  })

  it('详情复发链沿前驱指针实时推导：改向/摘链后链上下文随库内现值更新（不读存储文案）', async () => {
    const fx = makeFixture()
    const ids = await seed(fx)
    const before = await fx.service.getBug({ projectId: 'p-1', bugId: ids.a2 })
    expect(before.chain?.entries.map((e) => e.bugId)).toEqual([
      ids.a1,
      ids.a2,
      ids.a3,
    ])
    expect(before.chain?.currentIndex).toBe(1)
    await fx.service.updateBug({
      projectId: 'p-1',
      bugId: ids.e2,
      recurrenceOf: ids.a1,
      note: '链改向核销实时推导',
    })
    const after = await fx.service.getBug({ projectId: 'p-1', bugId: ids.e2 })
    expect(after.chain?.rootBugId).toBe(ids.a1)
    expect(after.chain?.currentIndex).toBe(
      after.chain?.entries.findIndex((e) => e.bugId === ids.e2),
    )
    expect(after.chain?.entries.map((e) => e.bugId)).toContain(ids.e2)
    await fx.service.updateBug({
      projectId: 'p-1',
      bugId: ids.e2,
      recurrenceOf: null,
      note: '摘链核销实时推导',
    })
    const unlinked = await fx.service.getBug({
      projectId: 'p-1',
      bugId: ids.e2,
    })
    expect(unlinked.chain).toBeUndefined()
    const a2View = await fx.service.getBug({ projectId: 'p-1', bugId: ids.a2 })
    expect(a2View.chain?.entries.map((e) => e.bugId)).toEqual([
      ids.a1,
      ids.a2,
      ids.a3,
    ])
  })
})
