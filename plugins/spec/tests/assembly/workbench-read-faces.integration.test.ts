// workbench 读面三端点进程内集成测试（D4/D10/D11 + D2 待人工裁决流转纯读面）：
// 真 in-memory db 服务端到端——milestoneDetail（里程碑唯一标识直接关联 + AC×Goal AC
// 对齐逐条判定全分支）、docTree（相对路径聚合目录树 + 磁盘悬空现查 + 计数）、
// pendingDecisions（Roadmap/里程碑待验收、Spec 待评审/待验收；未解析空集降级）。
import { afterAll, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import {
  ForgeSpecsRemote,
  type ForgeSpecRemoteDeps,
} from '../../host/assembly/typert-remotes.js'
import {
  assembleSpecServices,
  type SpecAssembly,
} from '../../host/assembly/default-assembly.js'
import { createForgeToolServices } from '../../host/domain/specs/tool-service.js'
import { projectKeyOf as deriveProjectKey } from '@dsh-forge/lib-path'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let tempRoot: string
let services: SpecAssembly
let ws: string

const lazy = (() => {
  let ready:
    | {
        deps: ForgeSpecRemoteDeps
        milestoneMain: string
        milestoneNoAcs: string
        milestonePrefixDisabled: string
      }
    | undefined
  return () => {
    if (ready !== undefined) return ready
    tempRoot = mkdtempSync(join(tmpdir(), 'spec-workbench-'))
    ws = join(tempRoot, 'ws-demo')
    mkdirSync(ws, { recursive: true })
    services = assembleSpecServices({
      home: tempRoot,
      dbFile: ':memory:',
      resolveWsPath: () => ws,
    })!
    const makeVerbs = (actor?: 'plugin-tool' | 'ui') =>
      createForgeToolServices({
        db: services.db.db,
        repos: services.db.repos,
        specs: services.specs,
        ...(actor !== undefined ? { actor } : {}),
      })
    const verbs = makeVerbs()

    // 目标域种子：roadmap rm-1 + 三个里程碑（对齐主案例 / 全无 Goal AC / 前缀禁用）
    verbs.createRoadmap({ cwd: ws, slug: 'rm-1', title: 'Roadmap One' })
    const m1 = verbs.createMilestone({
      cwd: ws,
      roadmapSlug: 'rm-1',
      title: 'M1 对齐主案例',
      acEntries: [
        { criterion: 'AC exact one' },
        { criterion: 'AC prefix shared' },
        { criterion: 'AC uncovered' },
      ],
    })
    const m2 = verbs.createMilestone({
      cwd: ws,
      roadmapSlug: 'rm-1',
      title: 'M2 全无 Goal AC',
      acEntries: [{ criterion: 'AC nobody' }],
    })
    const m3 = verbs.createMilestone({
      cwd: ws,
      roadmapSlug: 'rm-1',
      title: 'M3 前缀禁用',
      acEntries: [{ criterion: 'AC dup tw' }],
    })

    // alpha 挂 M1：G1 精确相等、G2 前缀（15 ≥ 0.6×24）；登记在盘文档
    services.specs.createSpec({
      cwd: ws,
      slug: 'alpha',
      title: 'Alpha Spec',
      tiers: [],
      goals: [
        { title: 'G1', acs: ['AC exact one'] },
        { title: 'G2', acs: ['AC prefix shared extended'] },
      ],
      milestoneId: m1.id,
      docRelPath: '.forge/specs/alpha/spec.md',
      docContent: '# alpha\n',
    })
    // beta 挂 M1：登记文档后移除文件（悬空态——db 行在文件缺失）
    services.specs.createSpec({
      cwd: ws,
      slug: 'beta',
      title: 'Beta Spec',
      tiers: [],
      goals: [{ title: 'B1', acs: ['AC exact one'] }],
      milestoneId: m1.id,
      docRelPath: '.forge/specs/beta/spec.md',
      docContent: '# beta\n',
    })
    rmSync(join(ws, '.forge', 'specs', 'beta', 'spec.md'))
    // gamma 挂 M2：有 Goal 零 AC（全无 Goal AC 分支）
    services.specs.createSpec({
      cwd: ws,
      slug: 'gamma',
      title: 'Gamma Spec',
      tiers: [],
      goals: [{ title: 'G1', acs: [] }],
      milestoneId: m2.id,
      docRelPath: '.forge/docs/guides/gamma.md',
      docContent: '# gamma\n',
    })
    // delta 挂 M3：Goal AC 集互为真前缀（前缀禁用分支）
    services.specs.createSpec({
      cwd: ws,
      slug: 'delta',
      title: 'Delta Spec',
      tiers: [],
      goals: [{ title: 'D1', acs: ['AC dup', 'AC dup two'] }],
      milestoneId: m3.id,
      docRelPath: '.forge/specs/delta/spec.md',
      docContent: '# delta\n',
    })

    // 待人工裁决种子：里程碑 M1 → 待验收；roadmap rm-2 → 待验收；spec alpha → 待评审
    verbs.transitionMilestone({
      cwd: ws,
      roadmapSlug: 'rm-1',
      milestoneId: m1.id,
      to: 'awaiting_acceptance',
    })
    verbs.createRoadmap({ cwd: ws, slug: 'rm-2', title: 'Roadmap Two' })
    verbs.transitionRoadmap({ cwd: ws, roadmapSlug: 'rm-2', to: 'in_progress' })
    verbs.transitionRoadmap({
      cwd: ws,
      roadmapSlug: 'rm-2',
      to: 'awaiting_acceptance',
    })
    services.specs.transitionSpec({
      cwd: ws,
      slug: 'alpha',
      to: 'awaiting_approval',
      actor: 'plugin-tool',
    })

    const identity = async (projectId: string) =>
      projectId === 'proj-1'
        ? { projectKey: deriveProjectKey(ws), wsPath: ws }
        : null
    ready = {
      milestoneMain: m1.id,
      milestoneNoAcs: m2.id,
      milestonePrefixDisabled: m3.id,
      deps: {
        specs: () => services.specs,
        tools: () => makeVerbs(),
        uiTools: () => makeVerbs('ui'),
        repos: () => services.db.repos,
        identity,
      },
    }
    return ready
  }
})()

afterAll(() => {
  if (tempRoot !== undefined) rmSync(tempRoot, { recursive: true, force: true })
  services?.dispose()
})

function remote(): ForgeSpecsRemote {
  return new ForgeSpecsRemote(new Context(), lazy().deps)
}

describe('milestoneDetail（D10 直接关联 + D4 判据对齐读面）', () => {
  it('出参带里程碑唯一标识（milestoneId/roadmapSlug）+ 所挂 Spec 直接关联（slug/title/status/goals 全文）', async () => {
    const detail = await remote().milestoneDetail({
      projectId: 'proj-1',
      roadmapSlug: 'rm-1',
      milestoneId: lazy().milestoneMain,
    })
    expect(detail.milestoneId).toBe(lazy().milestoneMain)
    expect(detail.roadmapSlug).toBe('rm-1')
    expect(detail.milestone.title).toBe('M1 对齐主案例')
    expect(detail.specs.map((s) => s.slug)).toEqual(['alpha', 'beta'])
    expect(detail.specs[0]).toMatchObject({
      slug: 'alpha',
      title: 'Alpha Spec',
      specStatus: 'awaiting_approval',
    })
    expect(detail.specs[0]!.goals[0]).toEqual({
      title: 'G1',
      acs: [{ criterion: 'AC exact one' }],
    })
  })

  it('对齐逐条判定全分支：精确 covered / 前缀 covered / uncovered / no-goal-acs / 前缀禁用', async () => {
    const remoteSvc = remote()
    const main = await remoteSvc.milestoneDetail({
      projectId: 'proj-1',
      roadmapSlug: 'rm-1',
      milestoneId: lazy().milestoneMain,
    })
    expect(main.acAlignment).toEqual([
      {
        criterion: 'AC exact one',
        status: 'covered',
        specSlug: 'alpha',
        goalTitle: 'G1',
      },
      {
        criterion: 'AC prefix shared',
        status: 'covered',
        specSlug: 'alpha',
        goalTitle: 'G2',
      },
      { criterion: 'AC uncovered', status: 'uncovered' },
    ])
    const noAcs = await remoteSvc.milestoneDetail({
      projectId: 'proj-1',
      roadmapSlug: 'rm-1',
      milestoneId: lazy().milestoneNoAcs,
    })
    expect(noAcs.acAlignment).toEqual([
      { criterion: 'AC nobody', status: 'no-goal-acs' },
    ])
    const disabled = await remoteSvc.milestoneDetail({
      projectId: 'proj-1',
      roadmapSlug: 'rm-1',
      milestoneId: lazy().milestonePrefixDisabled,
    })
    // delta 的 Goal AC 集互为真前缀 → 前缀对齐禁用 → uncovered（相等仍可用）
    expect(disabled.acAlignment).toEqual([
      { criterion: 'AC dup tw', status: 'uncovered' },
    ])
    expect(disabled.specs.map((s) => s.slug)).toEqual(['delta'])
  })

  it('寻径 typed NOT_FOUND：roadmap 未命中 / milestone 未命中或不属该 roadmap', async () => {
    const remoteSvc = remote()
    await expect(
      remoteSvc.milestoneDetail({
        projectId: 'proj-1',
        roadmapSlug: 'nope',
        milestoneId: 'm-x',
      }),
    ).rejects.toMatchObject({ code: 'ERR_SPEC_NOT_FOUND' })
    await expect(
      remoteSvc.milestoneDetail({
        projectId: 'proj-1',
        roadmapSlug: 'rm-1',
        milestoneId: 'm-x',
      }),
    ).rejects.toMatchObject({ code: 'ERR_SPEC_NOT_FOUND' })
  })

  it('projectId 未解析 → typed 拒绝（详情族同判型）', async () => {
    await expect(
      remote().milestoneDetail({
        projectId: 'proj-404',
        roadmapSlug: 'rm-1',
        milestoneId: 'm-x',
      }),
    ).rejects.toMatchObject({ code: 'ERR_SPEC_IDENTITY_UNRESOLVED' })
  })
})

describe('docTree（D11 关联文档目录树读面）', () => {
  it('项目域全量：相对路径聚合目录树 + 悬空现查 + 「N 篇在册 · M 篇悬空」计数', async () => {
    const tree = await remote().docTree({ projectId: 'proj-1' })
    expect(tree.registered).toBe(4)
    expect(tree.dangling).toBe(1)
    expect(tree.countLabel).toBe('3 篇在册 · 1 篇悬空')
    expect(tree.root.map((n) => `${n.kind}:${n.name}`)).toEqual(['dir:.forge'])
    const forge = tree.root[0]!
    expect(forge.children!.map((n) => `${n.kind}:${n.name}`)).toEqual([
      'dir:docs',
      'dir:specs',
    ])
    const gamma = forge.children![0]!.children![0]!.children![0]!
    expect(gamma).toMatchObject({
      name: 'gamma.md',
      kind: 'file',
      dangling: false,
      specSlug: 'gamma',
      absPath: join(ws, '.forge', 'docs', 'guides', 'gamma.md'),
    })
    expect(existsSync(gamma.absPath!), 'absPath 与磁盘文件一致').toBe(true)
    const specsLevel = forge.children![1]!
    expect(specsLevel.children!.map((n) => n.name)).toEqual([
      'alpha',
      'beta',
      'delta',
    ])
    const beta = specsLevel.children!.find((n) => n.name === 'beta')!
      .children![0]!
    expect(beta).toMatchObject({
      name: 'spec.md',
      kind: 'file',
      dangling: true,
      specSlug: 'beta',
      absPath: join(ws, '.forge', 'specs', 'beta', 'spec.md'),
    })
    expect(existsSync(beta.absPath!), '悬空登记路径磁盘缺席').toBe(false)
  })

  it('specSlug 收窄单 Spec：以登记文档所在目录为树根（spec.md 落根级）；未命中 typed NOT_FOUND', async () => {
    const tree = await remote().docTree({
      projectId: 'proj-1',
      specSlug: 'alpha',
    })
    expect(tree.registered).toBe(1)
    expect(tree.dangling).toBe(0)
    expect(tree.countLabel).toBe('1 篇在册 · 0 篇悬空')
    expect(tree.root.map((n) => `${n.kind}:${n.name}`)).toEqual([
      'file:spec.md',
    ])
    const alphaDoc = tree.root[0]!
    expect(alphaDoc.absPath).toBe(
      join(ws, '.forge', 'specs', 'alpha', 'spec.md'),
    )
    expect(existsSync(alphaDoc.absPath!)).toBe(true)
    await expect(
      remote().docTree({ projectId: 'proj-1', specSlug: 'nope' }),
    ).rejects.toMatchObject({ code: 'ERR_SPEC_NOT_FOUND' })
  })

  it('projectId 未解析 → 空树诚实降级（清单族同判型）；族缺席 → typed unavailable', async () => {
    const tree = await remote().docTree({ projectId: 'proj-404' })
    expect(tree.root).toEqual([])
    expect(tree.registered).toBe(0)
    await expect(
      new ForgeSpecsRemote(new Context(), {}).docTree({ projectId: 'proj-1' }),
    ).rejects.toMatchObject({ code: 'ERR_SPEC_UNAVAILABLE' })
  })
})

describe('pendingDecisions（D2 待人工裁决流转纯读面）', () => {
  it('Roadmap 待验收 + 里程碑待验收 + Spec 待评审逐项回带（终态/在途零混入）', async () => {
    const items = await remote().pendingDecisions({ projectId: 'proj-1' })
    expect(items).toEqual([
      {
        kind: 'milestone',
        roadmapSlug: 'rm-1',
        roadmapTitle: 'Roadmap One',
        milestoneId: lazy().milestoneMain,
        milestoneSeq: 1,
        milestoneTitle: 'M1 对齐主案例',
      },
      { kind: 'roadmap', roadmapSlug: 'rm-2', roadmapTitle: 'Roadmap Two' },
      { kind: 'spec', specSlug: 'alpha', specTitle: 'Alpha Spec' },
    ])
  })

  it('projectId 未解析 → 空集诚实降级；族缺席 → typed unavailable', async () => {
    expect(await remote().pendingDecisions({ projectId: 'proj-404' })).toEqual(
      [],
    )
    await expect(
      new ForgeSpecsRemote(new Context(), {}).pendingDecisions({
        projectId: 'proj-1',
      }),
    ).rejects.toMatchObject({ code: 'ERR_SPEC_UNAVAILABLE' })
  })
})
