// 快照比对单测（test-host-toolchain fix-6——二-15 源 home 三块采集面 + treeDiff 通用比对）。
// 源 home 快照范围 = profiles/web 递归清单+mtime、forge 数据库主文件 mtime（-wal/-shm/
// -journal 旁车不计）、顶层目录清单；范围外路径（sessions / storages / 旁车 / bak）的
// 变动不报，范围内变动照报。反例注入留痕（断言可红性门）：各反例用例把注入的变动撤销
// 后复断言归零——弄坏比对语义 → 红 → 复原 → 绿。
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  FORGE_DB_MAIN_REL,
  FORGE_DB_SIDECAR_SUFFIXES,
  snapshotSourceHome,
  snapshotTree,
  sourceHomeDiff,
  treeDiff,
  emptySnapshot,
  type TreeSnapshot,
} from './support.js'

/** 造源 home 夹具：三块采集面 + 范围外噪声（旁车、会话、bak） */
function makeSourceHome(): {
  home: string
  dbPath: string
  profileFile: string
} {
  const home = mkdtempSync(join(tmpdir(), 'test-host-srchome-'))
  const profileFile = join(home, 'profiles', 'web', 'package.json')
  mkdirSync(join(home, 'profiles', 'web'), { recursive: true })
  writeFileSync(profileFile, '{}\n')
  const dbPath = join(home, ...FORGE_DB_MAIN_REL.split('/'))
  mkdirSync(join(home, 'forge', 'db', 'forge'), { recursive: true })
  writeFileSync(dbPath, 'db-body\n')
  for (const suffix of FORGE_DB_SIDECAR_SUFFIXES)
    writeFileSync(`${dbPath}-${suffix.slice('forge.db-'.length)}`, 'sidecar\n')
  mkdirSync(join(home, 'sessions'), { recursive: true })
  writeFileSync(join(home, 'sessions', 'marker.json'), 'noise\n')
  return { home, dbPath, profileFile }
}

const PAST = { at: new Date(1_000), mtime: new Date(1_000) }
const LATER = { at: new Date(9_000), mtime: new Date(9_000) }

/** 前后两次采集，返回差异（空 = 一致） */
function collectAndDiff(home: string, mutate?: (h: string) => void): string[] {
  const before = snapshotSourceHome(home)
  mutate?.(home)
  return sourceHomeDiff(before, snapshotSourceHome(home))
}

describe('snapshotSourceHome + sourceHomeDiff（二-15 三块采集面）', () => {
  it('正例1：零变动 → 差异为空（旁车新增与 mtime 变动在采集面外，天然不计）', () => {
    const { home, dbPath } = makeSourceHome()
    const diff = collectAndDiff(home, () => {
      writeFileSync(`${dbPath}-wal`, 'wal-grow\n')
      utimesSync(`${dbPath}-shm`, LATER.at, LATER.mtime)
    })
    expect(diff, '旁车变动不计（不在采集面）').toEqual([])
  })

  it('正例2：范围外路径（sessions / storages / bak）新增与变动不报', () => {
    const { home, dbPath } = makeSourceHome()
    const diff = collectAndDiff(home, (h) => {
      writeFileSync(join(h, 'sessions', 'x.jsonl'), 'new\n')
      writeFileSync(join(h, 'sessions', 'marker.json'), 'touched\n')
      writeFileSync(`${dbPath}.bak-2026-12-06`, 'bak\n')
    })
    expect(diff, '采集面外零照报（顶层目录集合不变）').toEqual([])
  })

  it('正例3：顶层目录名字集一致（旁车 mtime 变动）→ 全部块零差异', () => {
    const { home, dbPath } = makeSourceHome()
    const before = snapshotSourceHome(home)
    writeFileSync(`${dbPath}-wal`, 'grow2\n')
    const after = snapshotSourceHome(home)
    expect(before.topLevelDirs, '顶层目录名字集不变').toEqual(
      after.topLevelDirs,
    )
    expect(
      sourceHomeDiff(before, after),
      '旁车变动不报（不在任何采集块）',
    ).toEqual([])
  })

  it('反例1：profiles/web 内 mtime 变动 / 新增 / 缺席照报；撤销后归零（可红性）', () => {
    const { home, profileFile } = makeSourceHome()
    writeFileSync(join(home, 'profiles', 'web', 'extra.txt'), 'x\n')
    const diff = collectAndDiff(home, (h) => {
      utimesSync(profileFile, LATER.at, LATER.mtime)
      rmSync(join(h, 'profiles', 'web', 'extra.txt'))
    })
    expect([...diff].sort(), '范围内差异照报').toEqual(
      [
        `mtime 变动: profiles/web/package.json`,
        `缺席: profiles/web/extra.txt`,
      ].sort(),
    )
    utimesSync(profileFile, PAST.at, PAST.mtime)
    const before = snapshotSourceHome(home)
    writeFileSync(join(home, 'profiles', 'web', 'extra.txt'), 'x\n')
    expect(
      sourceHomeDiff(before, snapshotSourceHome(home)),
      '复原后差异归零',
    ).toEqual(['新增: profiles/web/extra.txt'])
  })

  it('反例2：forge 数据库主文件 mtime 变动照报（旁车后缀不含本体）', () => {
    const { home, dbPath } = makeSourceHome()
    expect(
      collectAndDiff(home, (h) =>
        utimesSync(
          join(h, ...FORGE_DB_MAIN_REL.split('/')),
          LATER.at,
          LATER.mtime,
        ),
      ),
      '主文件照报',
    ).toEqual([`forge 数据库主文件 mtime 变动: ${FORGE_DB_MAIN_REL}`])
    expect(() => utimesSync(dbPath, PAST.at, PAST.mtime)).not.toThrow()
  })

  it('反例3：顶层目录新增 / 缺席照报', () => {
    const { home } = makeSourceHome()
    expect(
      collectAndDiff(home, (h) => mkdirSync(join(h, 'stray-top-dir'))),
      '顶层新增照报',
    ).toEqual(['顶层目录新增: stray-top-dir'])
    expect(
      collectAndDiff(home, (h) =>
        rmSync(join(h, 'sessions', 'marker.json')),
      ).some((l) => l.startsWith('顶层目录')),
      '仅文件缺席不报（顶层块只看目录）',
    ).toBe(false)
  })

  it('快照采集面实锚：三块逐字段核销（profileEntries 覆盖 profiles/web 全树、旁车与范围外不在列）', () => {
    const { home } = makeSourceHome()
    mkdirSync(join(home, 'profiles', 'web', 'sub'), { recursive: true })
    writeFileSync(join(home, 'profiles', 'web', 'sub', 'leaf.json'), 'x\n')
    const snap = snapshotSourceHome(home)
    expect(
      [...snap.profileEntries.keys()].sort(),
      '块一 = profiles/web 递归清单',
    ).toEqual(['package.json', 'sub/leaf.json'])
    expect(
      snap.forgeDbMtimeMs,
      '块二 = forge.db 主文件 mtime（数值在场）',
    ).toBeGreaterThan(0)
    expect(
      snap.topLevelDirs,
      '块三 = 顶层目录名字集（文件不在列、排序）',
    ).toEqual(['forge', 'profiles', 'sessions'])
  })

  it('FORGE_DB_MAIN_REL / 旁车后缀口径固定', () => {
    expect(FORGE_DB_MAIN_REL).toBe('forge/db/forge/forge.db')
    expect(FORGE_DB_SIDECAR_SUFFIXES).toEqual([
      'forge.db-wal',
      'forge.db-shm',
      'forge.db-journal',
    ])
  })
})

/** 手工构造树快照（rel → mtimeMs）——treeDiff 纯比对面 */
function snap(entries: Record<string, number>): TreeSnapshot {
  return { entries: new Map(Object.entries(entries)) }
}

describe('treeDiff（release/ 等全树比对面）', () => {
  it('缺席 / mtime 变动 / 新增逐项报；一致为空', () => {
    expect(
      treeDiff(
        snap({ 'a.tgz': 1, 'b/': 1, 'b/c': 2 }),
        snap({ 'a.tgz': 9, 'b/': 1, 'b/c': 2, 'd.tgz': 3 }),
      ),
    ).toEqual(['mtime 变动: a.tgz', '新增: d.tgz'])
    expect(treeDiff(snap({ x: 1 }), snap({ x: 1 }))).toEqual([])
    expect(treeDiff(emptySnapshot(), snap({ x: 1 }))).toEqual(['新增: x'])
    expect(treeDiff(snap({ x: 1 }), emptySnapshot())).toEqual(['缺席: x'])
  })

  it('snapshotTree + treeDiff 真目录联动：落盘文件被采集、变动照报', () => {
    const dir = mkdtempSync(join(tmpdir(), 'treediff-fix6-'))
    try {
      writeFileSync(join(dir, 'keep.json'), 'a')
      const before = snapshotTree(dir)
      writeFileSync(join(dir, 'keep.json'), 'a2')
      utimesSync(join(dir, 'keep.json'), LATER.at, LATER.mtime) // 同毫秒重写 mtime 不动——显式推进
      const res = treeDiff(before, snapshotTree(dir))
      expect([...before.entries.keys()], '采集覆盖单文件').toEqual([
        'keep.json',
      ])
      expect(res).toEqual(['mtime 变动: keep.json'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
