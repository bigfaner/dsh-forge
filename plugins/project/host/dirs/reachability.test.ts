import { mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DirAnchorFact } from '@dsh-forge/lib-api/ports'
import { describe, expect, it } from 'vitest'
import { createDirReachabilityPort } from './reachability.js'

const anchorOf = (dirKey: string, dir: string): DirAnchorFact => ({
  dirKey,
  dir,
  description: `probe-${dirKey}`,
})

function anchorsOf(facts: readonly DirAnchorFact[]) {
  return createDirReachabilityPort({
    listAnchors: (_projectId, dirKey) => {
      if (dirKey === undefined) return Promise.resolve(facts)
      const hit = facts.find((fact) => fact.dirKey === dirKey)
      return hit === undefined
        ? Promise.reject(new Error(`unknown dirKey '${dirKey}'`))
        : Promise.resolve([hit])
    },
  })
}

describe('目录可达性探测三态（D13）', () => {
  it('reachable：解析目录在盘且为目录', async () => {
    const root = await mkdtemp(join(tmpdir(), 'forge-dirs-probe-'))
    const dir = join(root, 'spec')
    await mkdir(dir)
    expect(await anchorsOf([anchorOf('spec.dir', dir)]).probe('p1')).toEqual({
      kind: 'listed',
      dirs: [{ dirKey: 'spec.dir', dir, state: 'reachable' }],
    })
  })

  it('dangling：解析成功但路径不在盘（ENOENT = 确定的缺席）', async () => {
    const root = await mkdtemp(join(tmpdir(), 'forge-dirs-probe-'))
    const missing = join(root, 'not-yet-produced')
    expect(
      await anchorsOf([anchorOf('spec.dir', missing)]).probe('p1'),
    ).toEqual({
      kind: 'listed',
      dirs: [{ dirKey: 'spec.dir', dir: missing, state: 'dangling' }],
    })
  })

  it('unreachable：磁盘探测非确定失败（ENOTDIR/EACCES 等非 ENOENT 异常）', async () => {
    const port = createDirReachabilityPort({
      listAnchors: () => Promise.resolve([anchorOf('blocked', 'C:\\blocked')]),
      statOf: () =>
        Promise.reject(
          Object.assign(new Error('not a directory'), { code: 'ENOTDIR' }),
        ),
    })
    const report = await port.probe('p1')
    expect(report.kind).toBe('listed')
    if (report.kind !== 'listed') return
    expect(report.dirs[0]).toMatchObject({
      dirKey: 'blocked',
      state: 'unreachable',
    })
    expect(report.dirs[0]!.message).not.toBeUndefined()
  })

  it('unreachable：解析层抛错（未知 dirKey）= 整体不可达报告', async () => {
    const port = createDirReachabilityPort({
      listAnchors: () => Promise.reject(new Error("unknown dirKey 'ghost'")),
    })
    expect(await port.probe('p1', 'ghost')).toEqual({
      kind: 'unreachable',
      message: "unknown dirKey 'ghost'",
    })
  })

  it('混合清单逐目录独立分类，dirKey 给定时只探单键', async () => {
    const root = await mkdtemp(join(tmpdir(), 'forge-dirs-probe-'))
    const present = join(root, 'present')
    await mkdir(present)
    const port = anchorsOf([
      anchorOf('spec.dir', present),
      anchorOf('probes.dir', join(root, 'missing')),
    ])
    const full = await port.probe('p1')
    expect(full.kind === 'listed' ? full.dirs.map((d) => d.state) : []).toEqual(
      ['reachable', 'dangling'],
    )
    const single = await port.probe('p1', 'spec.dir')
    expect(
      single.kind === 'listed' ? single.dirs.map((d) => d.dirKey) : [],
    ).toEqual(['spec.dir'])
  })
})
