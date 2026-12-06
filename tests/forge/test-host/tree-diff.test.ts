// treeDiff 归属豁免单测（test-host-toolchain fix-3——源 home 快照比对豁免宿主自身写入）。
// 豁免口径窄且可枚举，只两类：路径含当前 DSH_SESSION_ID 的条目；forge.db 旁车
// （-wal/-shm/-journal 结尾；forge.db 本体不豁免）。豁免只作用于比对、不作用于采集——
// 被豁免条目以 exempted 清单随结果返回，不静默丢弃。release/ 比对不传豁免（照报面）。
// 反例注入留痕（断言可红性门）：见各 it 内「可红性」注记——弄坏豁免语义 → 红 → 复原 → 绿，
// 三段式输出已随本文件交付留痕于任务证据目录 fix-3/assertion-redness.md。
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FORGE_DB_SIDECAR_SUFFIXES, emptySnapshot, hostSelfWriteExempt, snapshotTree, treeDiff, type TreeSnapshot } from './support.js'

const SESSION_ID = '5773ffd6-65d6-4b5b-a15f-7b68da6b0642'

/** 手工构造快照（rel → mtimeMs）——不落盘，纯比对面 */
function snap(entries: Record<string, number>): TreeSnapshot {
  return { entries: new Map(Object.entries(entries)) }
}

describe('treeDiff 归属豁免', () => {
  it('正例1：当前会话 id 的 mtime 变动命中豁免——不报差异、进 exempted 清单', () => {
    const exempt = hostSelfWriteExempt(SESSION_ID)
    const rel = `sessions/--Z-project-dsh-dsh-forge-worktrees-plugins--/${SESSION_ID}/session.v4.jsonl.zstd`
    const res = treeDiff(snap({ [rel]: 1000 }), snap({ [rel]: 2000 }), exempt)
    expect(res.diff, '当前会话日志 mtime 变动不计入 diff').toEqual([])
    expect(res.exempted, '且以已豁免清单随结果返回').toEqual([`mtime 变动: ${rel}`])
  })

  it('正例2：forge.db 旁车（-wal/-shm/-journal）新增与 mtime 变动命中豁免——不报差异', () => {
    const exempt = hostSelfWriteExempt(SESSION_ID)
    const before = snap({
      'forge/db/forge/forge.db': 1000,
      'forge/db/forge/forge.db-wal': 1000,
    })
    const after = snap({
      'forge/db/forge/forge.db': 1000, // 本体不动
      'forge/db/forge/forge.db-wal': 5000,
      'forge/db/forge/forge.db-shm': 5000, // 新增
      'forge/db/forge/forge.db-journal': 5000, // 新增
    })
    const res = treeDiff(before, after, exempt)
    expect(res.diff, '旁车变动不计入 diff，forge.db 本体未动故零照报').toEqual([])
    expect(res.exempted.length, '三条旁车差异全部进豁免清单').toBe(3)
    expect(res.exempted.some((l) => l.includes('forge.db-shm')), '旁车新增在豁免清单').toBe(true)
  })

  it('正例补充：豁免只作用于比对——快照采集范围不变（被豁免条目仍在快照 entries 内）', () => {
    // snapshotTree 是采集原语、不受豁免影响：豁免参数只进 treeDiff。此断言 pin 接口形态——
    // snapshotTree 无豁免入口，比对层的 exempted 清单证明被豁免条目已被采集到。
    const exempt = hostSelfWriteExempt(SESSION_ID)
    const rel = `storages/session_projcache/sessions/${SESSION_ID}.json`
    const res = treeDiff(emptySnapshot(), snap({ [rel]: 1000 }), exempt)
    expect(res.diff).toEqual([])
    expect(res.exempted).toEqual([`新增: ${rel}`]) // 新增也被采集到、只是豁免于报差异
  })

  it('反例1：源 home 下其它新增文件照报（不豁免）', () => {
    const exempt = hostSelfWriteExempt(SESSION_ID)
    const res = treeDiff(snap({ 'profiles/web/package.json': 1000 }), snap({ 'profiles/web/package.json': 1000, 'attachments/v1/objects/ab/stray.bin': 2000 }), exempt)
    expect(res.diff, '无关新增照报').toEqual(['新增: attachments/v1/objects/ab/stray.bin'])
    expect(res.exempted, '豁免清单为空').toEqual([])
  })

  it('反例2：其它会话 id 的存储变动照报（只豁免当前 DSH_SESSION_ID）', () => {
    const exempt = hostSelfWriteExempt(SESSION_ID)
    const other = '00000000-1111-2222-3333-444444444444'
    const rel = `storages/session_projcache/sessions/${other}.json`
    const res = treeDiff(snap({ [rel]: 1000 }), snap({ [rel]: 9000 }), exempt)
    expect(res.diff, '其它会话存储变动照报').toEqual([`mtime 变动: ${rel}`])
    expect(res.exempted).toEqual([])
  })

  it('反例3：forge.db 本体变动照报（旁车后缀不含本体）', () => {
    const exempt = hostSelfWriteExempt(SESSION_ID)
    const res = treeDiff(snap({ 'forge/db/forge/forge.db': 1000 }), snap({ 'forge/db/forge/forge.db': 9000 }), exempt)
    expect(res.diff, 'forge.db 本体照报').toEqual(['mtime 变动: forge/db/forge/forge.db'])
    expect(res.exempted).toEqual([])
  })

  it('反例4：不传豁免时一切照报（release/ 比对形态——零行为差异）', () => {
    const rel = `forge/db/forge/forge.db-wal`
    const res = treeDiff(snap({ [rel]: 1000 }), snap({ [rel]: 9000 }))
    expect(res.diff, '无豁免参数即无豁免行为').toEqual([`mtime 变动: ${rel}`])
    expect(res.exempted).toEqual([])
  })

  it('豁免清单随结果返回：exempted 与 diff 不相交、合计覆盖全部差异', () => {
    const exempt = hostSelfWriteExempt(SESSION_ID)
    const before = snap({
      [`sessions/x/${SESSION_ID}/session.v4.jsonl.zstd`]: 1,
      'forge/db/forge/forge.db-wal': 1,
      'misc/other.bin': 1,
    })
    const after = snap({
      [`sessions/x/${SESSION_ID}/session.v4.jsonl.zstd`]: 2,
      'forge/db/forge/forge.db-wal': 2,
      'misc/other.bin': 2,
    })
    const res = treeDiff(before, after, exempt)
    expect(res.diff, '仅未豁免条目照报').toEqual(['mtime 变动: misc/other.bin'])
    expect(res.exempted, '豁免条目两条全在清单').toEqual([
      `mtime 变动: sessions/x/${SESSION_ID}/session.v4.jsonl.zstd`,
      'mtime 变动: forge/db/forge/forge.db-wal',
    ])
    expect(FORGE_DB_SIDECAR_SUFFIXES, '旁车后缀枚举固定三类').toEqual(['forge.db-wal', 'forge.db-shm', 'forge.db-journal'])
  })

  it('snapshotTree + treeDiff 真目录联动：落盘文件被采集、豁免面只作用于比对', () => {
    // 真实 snapshotTree 形态核销（tmpdir 落盘，采集范围断言）
    const dir = mkdtempSync(join(tmpdir(), 'treediff-fix3-'))
    try {
      writeFileSync(join(dir, `sessions-${SESSION_ID}.jsonl`), 'a')
      writeFileSync(join(dir, 'keep.json'), 'b')
      const exempt = hostSelfWriteExempt(SESSION_ID)
      const before = snapshotTree(dir)
      // 模拟宿主写自己：会话文件 mtime 前进（重写）
      writeFileSync(join(dir, `sessions-${SESSION_ID}.jsonl`), 'a2')
      const after = snapshotTree(dir)
      const res = treeDiff(before, after, exempt)
      expect([...before.entries.keys()].sort(), '采集范围覆盖两文件（豁免不改采集）').toEqual(['keep.json', 'sessions-' + SESSION_ID + '.jsonl'])
      expect(res.diff).toEqual([])
      expect(res.exempted.length).toBe(1)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})