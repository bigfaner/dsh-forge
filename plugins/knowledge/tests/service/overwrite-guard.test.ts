// 覆写保护集成测试（knowledge-worktree-multi-checkout §3.2 / test-strategy §5 AC 4.5/4.6）：
// 真实 sqlite 上的三个网关（write.confirm / supersede.supersede+reinstate / review.confirmBatch
// + updateEntry）在覆写已跟踪文件前经 git status 探针缝检查主检出未提交改动——
// 脏 → 抛 typed 错误 ERR_KNOWLEDGE_DIRTY_WORKTREE 且零写入；git 不可用（探针抛错）
// → 放行 + 一条 warn 埋点。生产探针（spawnSync git）不在被测面——缝注入替身。
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type Database from '@dsh-forge/lib-db'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import { afterEach, describe, expect, it } from 'vitest'
import { openKnowledgeDatabase } from '../../host/storage/open.js'
import { createReviewGateway } from '../../host/service/review.js'
import { createSupersedeGateway } from '../../host/service/supersede.js'
import {
  createWriteGateway,
  KnowledgeDirtyWorktreeError,
  type GitStatusProbe,
} from '../../host/service/write.js'

const roots: string[] = []
const dbs: Database.Database[] = []
function tmpRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'knowledge-overwrite-guard-'))
  roots.push(root)
  return root
}
function openDb(root: string): Database.Database {
  const db = openKnowledgeDatabase(join(root, 'knowledge.db'))
  dbs.push(db)
  return db
}
afterEach(() => {
  for (const db of dbs.splice(0)) db.close()
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true })
})

function collector(): {
  emit: (p: DiagEventPayload) => void
  events: DiagEventPayload[]
} {
  const events: DiagEventPayload[] = []
  return { events, emit: (p) => events.push(p) }
}

/** 版本文件夹具（frontmatter 正本形态——matter 解析可达） */
function entryFile(dir: string, id: string, status: string): string {
  mkdirSync(dir, { recursive: true })
  const filePath = join(dir, `${id}-v1.md`)
  writeFileSync(
    filePath,
    `---\nid: ${id}\ntitle: ${id}\nsummary: 覆写守卫夹具\nkeywords: [guard]\nstatus: ${status}\nversion_ts: 2026-01-01T00:00:00.000Z\n---\n\n正文。\n`,
    'utf8',
  )
  return filePath
}

/** 手种条目（entries 投影 + 版本行——真实 sqlite） */
function seedEntry(
  db: Database.Database,
  id: string,
  filePath: string,
  status = 'unconfirmed',
): void {
  db.prepare(
    `INSERT INTO knowledge_entries (id, title, title_norm, type, procedure_tag, status, effective_rank, confirmed_version_id, merged_into, domain, updated_at)
     VALUES (?, ?, ?, NULL, 0, ?, 0.6, NULL, NULL, '', '2026-01-01T00:00:00.000Z')`,
  ).run(id, id, id.toLowerCase(), status)
  db.prepare(
    `INSERT INTO knowledge_entry_versions (id, version_ts, file_path, content_hash, recorded_at)
     VALUES (?, '2026-01-01T00:00:00.000Z', ?, 'hash', '2026-01-01T00:00:00.000Z')`,
  ).run(id, filePath)
}

/** 捕获拒绝值（typed 错误断言面——reject 型回执收口） */
async function catchError<T>(run: () => Promise<T>): Promise<Error> {
  try {
    await run()
    throw new Error('expected rejection but call succeeded')
  } catch (cause) {
    if (cause instanceof Error) return cause
    throw new Error(`non-Error rejection: ${String(cause)}`)
  }
}

const dirtyProbe: GitStatusProbe = () => ' M docs/knowledge/x.md\n'
const brokenProbe: GitStatusProbe = () => {
  throw new Error('git not found')
}

describe('覆写保护：脏工作区拒绝（ERR_KNOWLEDGE_DIRTY_WORKTREE）', () => {
  it('confirm：目标版本文件脏 → 抛 typed 错误，文件与 DB 零改动', async () => {
    const root = tmpRoot()
    const db = openDb(root)
    const file = entryFile(join(root, '.knowledge'), 'guard-1', 'unconfirmed')
    seedEntry(db, 'guard-1', file)
    const { events, emit } = collector()
    const gateway = createWriteGateway({ db, emit, gitStatusProbe: dirtyProbe })
    const before = readFileSync(file, 'utf8')
    const err = await catchError(() =>
      gateway.confirm({ id: 'guard-1', projectId: 'p1' }),
    )
    expect(err instanceof KnowledgeDirtyWorktreeError).toBe(true)
    if (!(err instanceof KnowledgeDirtyWorktreeError)) return
    expect(err.code).toBe('ERR_KNOWLEDGE_DIRTY_WORKTREE')
    expect(err.data.filePath).toBe(file)
    expect(readFileSync(file, 'utf8')).toBe(before)
    expect(
      db
        .prepare(`SELECT status FROM knowledge_entries WHERE id = ?`)
        .get('guard-1'),
    ).toMatchObject({ status: 'unconfirmed' })
    expect(events.some((e) => e.level === 'warn')).toBe(true)
  })

  it('supersede：loser 权威文件脏 → 抛 typed 错误，merged_into 零回写', async () => {
    const root = tmpRoot()
    const db = openDb(root)
    const file = entryFile(join(root, '.knowledge'), 'loser-1', 'confirmed')
    seedEntry(db, 'loser-1', file, 'confirmed')
    seedEntry(
      db,
      'winner-1',
      entryFile(join(root, '.knowledge'), 'winner-1', 'unconfirmed'),
    )
    const gateway = createSupersedeGateway({
      db,
      emit: () => {},
      gitStatusProbe: dirtyProbe,
    })
    const err = await catchError(() =>
      gateway.supersede({
        loserId: 'loser-1',
        winnerId: 'winner-1',
        projectId: 'p1',
      }),
    )
    expect(err instanceof KnowledgeDirtyWorktreeError).toBe(true)
    expect(readFileSync(file, 'utf8')).toContain('status: confirmed')
    expect(readFileSync(file, 'utf8')).not.toContain('merged_into')
    expect(
      db
        .prepare(`SELECT merged_into FROM knowledge_entries WHERE id = ?`)
        .get('loser-1'),
    ).toMatchObject({ merged_into: null })
  })

  it('reinstate：loser 权威文件脏 → 抛 typed 错误，redirect 零解除', async () => {
    const root = tmpRoot()
    const db = openDb(root)
    const file = entryFile(join(root, '.knowledge'), 'loser-2', 'superseded')
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(
        'status: superseded',
        'status: superseded\nmerged_into: winner-1\nconfirmed_at: 2026-01-02T00:00:00.000Z',
      ),
      'utf8',
    )
    seedEntry(db, 'loser-2', file, 'superseded')
    db.prepare(
      `UPDATE knowledge_entries SET merged_into = 'winner-1' WHERE id = 'loser-2'`,
    ).run()
    db.prepare(
      `INSERT INTO knowledge_supersede_ledger (winner_id, loser_id, reason, actor, merged_at) VALUES ('winner-1', 'loser-2', NULL, 'agent', '2026-01-02T00:00:00.000Z')`,
    ).run()
    const gateway = createSupersedeGateway({
      db,
      emit: () => {},
      gitStatusProbe: dirtyProbe,
    })
    const err = await catchError(() =>
      gateway.reinstate({ loserId: 'loser-2', projectId: 'p1' }),
    )
    expect(err instanceof KnowledgeDirtyWorktreeError).toBe(true)
    expect(readFileSync(file, 'utf8')).toContain('merged_into: winner-1')
  })

  it('review confirmBatch：版本文件脏 → 抛 typed 错误，升格零落盘', async () => {
    const root = tmpRoot()
    const db = openDb(root)
    const file = entryFile(join(root, '.knowledge'), 'batch-1', 'unconfirmed')
    seedEntry(db, 'batch-1', file)
    const gateway = createReviewGateway({
      db,
      emit: () => {},
      gitStatusProbe: dirtyProbe,
    })
    const err = await catchError(() => gateway.confirmBatch(['batch-1']))
    expect(err instanceof KnowledgeDirtyWorktreeError).toBe(true)
    expect(readFileSync(file, 'utf8')).toContain('status: unconfirmed')
    expect(
      db
        .prepare(`SELECT status FROM knowledge_entries WHERE id = ?`)
        .get('batch-1'),
    ).toMatchObject({ status: 'unconfirmed' })
  })

  it('review updateEntry：authority 脏 → 抛 typed 错误，新版本文件零落盘残留', async () => {
    const root = tmpRoot()
    const db = openDb(root)
    const dir = join(root, '.knowledge')
    entryFile(dir, 'meta-1', 'confirmed')
    const file = join(dir, 'meta-1-v1.md')
    seedEntry(db, 'meta-1', file, 'confirmed')
    db.prepare(
      `UPDATE knowledge_entries SET confirmed_version_id = '2026-01-01T00:00:00.000Z' WHERE id = 'meta-1'`,
    ).run()
    const gateway = createReviewGateway({
      db,
      emit: () => {},
      gitStatusProbe: dirtyProbe,
    })
    const err = await catchError(() =>
      gateway.updateEntry({
        id: 'meta-1',
        title: '新题',
        keywords: ['new'],
        summary: '新概要',
        body: '新正文。',
        knowledgeDir: dir,
      }),
    )
    expect(err instanceof KnowledgeDirtyWorktreeError).toBe(true)
    // 守卫先于新版本文件落盘：域目录零新增文件
    expect(readdirSync(dir)).toEqual(['meta-1-v1.md'])
    expect(readFileSync(file, 'utf8')).toContain('status: confirmed')
    expect(
      db
        .prepare(
          `SELECT confirmed_version_id FROM knowledge_entries WHERE id = ?`,
        )
        .get('meta-1'),
    ).toMatchObject({ confirmed_version_id: '2026-01-01T00:00:00.000Z' })
  })
})

describe('覆写保护：git 不可用放行 + warn', () => {
  it('confirm：探针抛错 → 升格放行 + 一条 warn', async () => {
    const root = tmpRoot()
    const db = openDb(root)
    const file = entryFile(join(root, '.knowledge'), 'ok-1', 'unconfirmed')
    seedEntry(db, 'ok-1', file)
    const { events, emit } = collector()
    const gateway = createWriteGateway({
      db,
      emit,
      gitStatusProbe: brokenProbe,
    })
    const outcome = await gateway.confirm({ id: 'ok-1', projectId: 'p1' })
    expect(outcome.outcome).toBe('confirmed')
    expect(readFileSync(file, 'utf8')).toContain('status: confirmed')
    const warns = events.filter((e) => e.level === 'warn')
    expect(warns).toHaveLength(1)
    expect(warns[0]!.message).toContain('放行覆写')
  })

  it('supersede：探针抛错 → 归并放行 + 一条 warn', async () => {
    const root = tmpRoot()
    const db = openDb(root)
    entryFile(join(root, '.knowledge'), 'loser-3', 'unconfirmed')
    seedEntry(db, 'loser-3', join(root, '.knowledge', 'loser-3-v1.md'))
    entryFile(join(root, '.knowledge'), 'winner-3', 'unconfirmed')
    seedEntry(db, 'winner-3', join(root, '.knowledge', 'winner-3-v1.md'))
    const { events, emit } = collector()
    const gateway = createSupersedeGateway({
      db,
      emit,
      gitStatusProbe: brokenProbe,
    })
    const outcome = await gateway.supersede({
      loserId: 'loser-3',
      winnerId: 'winner-3',
      projectId: 'p1',
    })
    expect(outcome.outcome).toBe('merged')
    expect(
      db
        .prepare(`SELECT merged_into FROM knowledge_entries WHERE id = ?`)
        .get('loser-3'),
    ).toMatchObject({ merged_into: 'winner-3' })
    expect(events.filter((e) => e.level === 'warn')).toHaveLength(1)
  })

  it('updateEntry：探针抛错 → 元数据编辑放行 + 一条 warn', async () => {
    const root = tmpRoot()
    const db = openDb(root)
    const dir = join(root, '.knowledge')
    entryFile(dir, 'meta-2', 'unconfirmed')
    seedEntry(db, 'meta-2', join(dir, 'meta-2-v1.md'))
    const { events, emit } = collector()
    const gateway = createReviewGateway({
      db,
      emit,
      gitStatusProbe: brokenProbe,
    })
    const result = await gateway.updateEntry({
      id: 'meta-2',
      title: '新题',
      keywords: ['new'],
      summary: '新概要',
      body: '新正文。',
      knowledgeDir: dir,
    })
    expect(result.outcome).toBe('success')
    expect(events.filter((e) => e.level === 'warn')).toHaveLength(1)
  })
})

describe('覆写保护：干净工作区正常路径不受影响', () => {
  it('confirm：探针返回空 → 正常升格（既有行为零回归）', async () => {
    const root = tmpRoot()
    const db = openDb(root)
    const file = entryFile(join(root, '.knowledge'), 'clean-1', 'unconfirmed')
    seedEntry(db, 'clean-1', file)
    const gateway = createWriteGateway({
      db,
      emit: () => {},
      gitStatusProbe: () => '',
    })
    const outcome = await gateway.confirm({ id: 'clean-1', projectId: 'p1' })
    expect(outcome.outcome).toBe('confirmed')
    expect(readFileSync(file, 'utf8')).toContain('status: confirmed')
  })
})
